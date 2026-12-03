/* =============================================================
 * OOTD STUDIO — 3D 虚拟试衣间
 * 自包含组件：SVG 人台按身材比例绘制，选中的衣柜单品按款式贴合到
 * 人台对应部位，可旋转视角、调节身材、保存比例档案。
 * 登录用户同步云端 body_profiles；未登录/演示模式存本机 localStorage。
 * 页面中放一个 [data-action="open-fitting"] 按钮即可触发（可带 data-source）。
 * 也可调用 OOTDFitting.open(items, onRemove)。
 * ============================================================= */
(function (global) {
  'use strict';

  const $ = function (s, root) { return (root || document).querySelector(s); };
  const $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  const Cloud = global.OOTDCloud;
  const Data = global.OOTDData;
  const App = global.OOTDApp;
  const esc = App && App.esc ? App.esc : function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function toast(m, t) {
    if (App && typeof App.toast === 'function') return App.toast(m, t);
    const box = document.createElement('div');
    box.className = 'shop-toast' + (t === 'error' ? ' is-error' : '');
    box.textContent = m;
    document.body.appendChild(box);
    setTimeout(function () { box.classList.add('show'); }, 20);
    setTimeout(function () { box.remove(); }, 2600);
  }

  // 身材滑块定义（key, 名称, 最小, 最大, 单位, 步长）
  const FIELDS = [
    { k: 'height', label: '身高', min: 145, max: 195, unit: 'cm' },
    { k: 'weight', label: '体重', min: 38, max: 100, unit: 'kg' },
    { k: 'shoulder', label: '肩宽', min: 32, max: 50, unit: 'cm' },
    { k: 'bust', label: '胸围', min: 74, max: 115, unit: 'cm' },
    { k: 'waist', label: '腰围', min: 54, max: 100, unit: 'cm' },
    { k: 'hip', label: '臀围', min: 78, max: 120, unit: 'cm' },
    { k: 'leg', label: '腿长', min: 72, max: 105, unit: 'cm' }
  ];
  // 体型预设按性别区分（男性肩更宽、腰臀差更小、腿更长）
  const PRESETS = {
    '女': {
      '娇小': { height: 155, weight: 45, shoulder: 36, bust: 80, waist: 60, hip: 85, leg: 82 },
      '标准': { height: 165, weight: 52, shoulder: 39, bust: 86, waist: 66, hip: 92, leg: 88 },
      '高挑': { height: 174, weight: 55, shoulder: 40, bust: 88, waist: 64, hip: 92, leg: 96 },
      '丰满': { height: 163, weight: 66, shoulder: 41, bust: 102, waist: 84, hip: 108, leg: 86 }
    },
    '男': {
      '清瘦': { height: 172, weight: 60, shoulder: 42, bust: 88, waist: 74, hip: 90, leg: 92 },
      '标准': { height: 176, weight: 72, shoulder: 46, bust: 98, waist: 84, hip: 96, leg: 96 },
      '高挑': { height: 184, weight: 76, shoulder: 47, bust: 100, waist: 84, hip: 98, leg: 103 },
      '健壮': { height: 179, weight: 86, shoulder: 49, bust: 108, waist: 94, hip: 102, leg: 96 }
    }
  };
  function presetNames(gender) { return Object.keys(PRESETS[gender] || PRESETS['女']); }
  function defaultPresetName(gender) {
    const names = presetNames(gender);
    return names.indexOf('标准') > -1 ? '标准' : names[0];
  }

  // 款式 → 人台图层
  const SHOE_CATS = ['鞋履', '单鞋', '靴子', '运动鞋', '凉鞋', '高跟鞋'];
  const TOP_CATS = ['上衣'];
  const COAT_CATS = ['外套'];
  const DRESS_CATS = ['连衣裙'];
  const BOTTOM_CATS = ['下装'];
  const BAG_CATS = ['包袋'];
  const NECK_CATS = ['项链', '胸针'];
  const EAR_CATS = ['耳环'];
  const HAND_CATS = ['手链', '戒指'];
  const FACE_CATS = ['底妆', '口红', '眼妆', '香水', '护肤'];
  const OTHER_ACC = ['配饰'];

  let modal = null;
  let profile = null;      // 当前身材参数
  let items = [];          // 当前试穿的单品
  let onRemove = null;     // 从试穿清单移除的回调
  let addToCartCb = null;  // 购物场景：把试穿单品加入购物车
  let angle = 0;           // 旋转角度
  let scale = 1.12;        // 默认稍微放大，让人台成为视觉中心
  let signedIn = false;
  let dirty = false;       // 身材是否被改动未保存
  let hideClothes = false; // 是否隐藏衣物，只看人台线框
  let engine3D = null;     // WebGL 3D 引擎实例（不可用时为 null，回退 SVG）
  let engineReady = false;

  /* ---------------- 几何：把身材参数换算成人台像素 ---------------- */
  function geom(p) {
    const male = p.gender === '男';
    const H = 620 * (p.height / 165);          // 身体纵向总高（脚底-头顶）
    const top = 34;                             // 头顶 y
    const y = function (r) { return top + r * H; };
    const legBase = male ? 96 : 88;
    const legDelta = (p.leg - legBase) * 0.0016; // 腿越长，裆部越高
    const crotchR = Math.max(0.46, Math.min(0.56, (male ? 0.50 : 0.51) - legDelta));
    // 写实比例（约 7 头身）：头缩小、肩线抬高、裆部抬高、腿修长，与 3D 引擎一致
    const k = male
      ? { shoulder: 2.02, neck: 19, bust: 0.80, waist: 0.80, hip: 0.64, head: 25, arm: 15 }
      : { shoulder: 1.85, neck: 17, bust: 0.77, waist: 0.70, hip: 0.70, head: 24, arm: 12 };
    const hipW = p.hip * k.hip;
    return {
      male: male, cx: 200, top: top, H: H, y: y, crotchR: crotchR, k: k,
      headHW: k.head * (p.height / 165),
      neckHW: k.neck,
      neckY: y(male ? 0.14 : 0.13), shoulderY: y(male ? 0.225 : 0.215), bustY: y(0.29),
      waistY: y(male ? 0.375 : 0.39), hipY: y(male ? 0.47 : 0.48), crotchY: y(crotchR),
      kneeY: y(0.73), ankleY: y(0.965), footY: y(1.0),
      shoulderW: p.shoulder * k.shoulder,
      bustW: p.bust * k.bust,
      waistW: p.waist * k.waist,
      hipW: hipW,
      // 腿部收在髋部轮廓内，避免胯下鼓出一块
      thighW: hipW * (male ? 0.46 : 0.42),
      kneeW: hipW * (male ? 0.30 : 0.26),
      ankleW: hipW * (male ? 0.17 : 0.15)
    };
  }

  // 由「从上到下的 [y, 半宽]」点列生成左右对称的平滑闭合 path
  function symmetricPath(cx, pts) {
    const left = pts.map(function (pt) { return [cx - pt[1], pt[0]]; });
    const right = pts.slice().reverse().map(function (pt) { return [cx + pt[1], pt[0]]; });
    let d = 'M ' + left[0][0].toFixed(1) + ' ' + left[0][1].toFixed(1);
    function seg(arr) {
      for (let i = 1; i < arr.length; i++) {
        const p0 = arr[i - 1], p1 = arr[i];
        const my = (p0[1] + p1[1]) / 2;
        d += ' C ' + p0[0].toFixed(1) + ' ' + my.toFixed(1) + ' ' + p1[0].toFixed(1) + ' ' + my.toFixed(1) + ' ' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1);
      }
    }
    seg(left);
    // 底部从左到右连到右侧起点
    d += ' L ' + right[0][0].toFixed(1) + ' ' + right[0][1].toFixed(1);
    seg(right);
    d += ' Z';
    return d;
  }

  function torsoPath(g, extendHip) {
    const hipY = extendHip ? Math.min(g.footY, g.hipY + g.H * 0.06) : g.hipY;
    const hipW = extendHip ? g.hipW * 1.04 : g.hipW;
    return symmetricPath(g.cx, [
      [g.neckY, g.neckHW || 15],
      [g.shoulderY - 6, g.shoulderW * 0.82],
      [g.shoulderY, g.shoulderW],
      [g.bustY, g.bustW],
      [g.waistY, g.waistW],
      [hipY, hipW],
      [g.crotchY, g.hipW * 0.9]
    ]);
  }

  function upperTorsoPath(g) {
    return symmetricPath(g.cx, [
      [g.neckY, 15],
      [g.shoulderY - 6, g.shoulderW * 0.82],
      [g.shoulderY, g.shoulderW],
      [g.bustY, g.bustW * 1.02],
      [g.waistY + g.H * 0.03, g.waistW * 1.04]
    ]);
  }

  // 单条腿 path：从裆部平顺过渡到大腿，再依次收膝、收踝
  function legPath(g, side) {
    const lc = g.cx + side * g.hipW * 0.46;
    return symmetricPath(lc, [
      [g.crotchY - 8, g.hipW * 0.34],
      [g.crotchY + g.H * 0.10, g.thighW],
      [g.kneeY, g.kneeW],
      [g.ankleY, g.ankleW],
      [g.footY - 2, g.ankleW * 0.92]
    ]);
  }
  function bothLegsPath(g) {
    return legPath(g, -1) + ' ' + legPath(g, 1);
  }
  function shoePath(g, side) {
    const lc = g.cx + side * g.hipW * 0.46;
    return symmetricPath(lc, [
      [g.ankleY - g.H * 0.02, g.ankleW * 1.15],
      [g.footY - g.H * 0.02, g.ankleW * 1.45],
      [g.footY, g.ankleW * 1.6]
    ]);
  }
  function dressPath(g) {
    const hemY = Math.min(g.footY - 8, g.kneeY + g.H * 0.06);
    return symmetricPath(g.cx, [
      [g.neckY + 6, 16],
      [g.shoulderY, g.shoulderW * 0.95],
      [g.bustY, g.bustW],
      [g.waistY, g.waistW * 0.95],
      [g.hipY, g.hipW * 1.15],
      [hemY, g.hipW * 1.65]
    ]);
  }

  /* ---------------- 人台 SVG（线框网格风格） ---------------- */
  // 生成经纬网格线：在身体轮廓内画横向纬线 + 纵向经线，模拟 3D 扫描线框
  function wireGrid(g, bodyParts) {
    let lines = '';
    const stroke = '#6fe6c8';
    const yTop = g.top, yBot = g.footY;
    const stepY = Math.max(16, g.H / 30); // 纬线间距，稍疏一点更干净
    // 纬线：水平横线（略带弧度，贴合圆柱感）
    for (let yy = yTop + stepY; yy < yBot; yy += stepY) {
      const sag = 5 * Math.sin((yy - yTop) / g.H * Math.PI); // 中部弧度更大
      lines += '<path d="M 40 ' + yy.toFixed(1) + ' Q 200 ' + (yy + sag).toFixed(1) + ' 360 ' + yy.toFixed(1) + '" fill="none" stroke="' + stroke + '" stroke-width="0.8" opacity="0.62"/>';
    }
    // 经线：纵向竖线，按 x 位置控制密度
    for (let xx = 70; xx <= 330; xx += 18) {
      const bend = (xx - 200) * 0.06;
      lines += '<path d="M ' + xx + ' ' + (yTop - 6) + ' Q ' + (xx + bend).toFixed(1) + ' ' + (yTop + g.H * 0.5).toFixed(1) + ' ' + xx + ' ' + (yBot + 4) + '" fill="none" stroke="' + stroke + '" stroke-width="0.8" opacity="0.62"/>';
    }
    // 用所有身体部位组合成裁剪路径，让网格只在身体内显示
    const clipId = 'fr-wireclip-' + Math.floor(Math.random() * 1e6);
    return '<clipPath id="' + clipId + '">' + bodyParts.map(function (d) { return '<path d="' + d + '"/>'; }).join('') + '</clipPath>' +
      '<g clip-path="url(#' + clipId + ')">' + lines + '</g>';
  }

  function bodySVG() {
    const g = geom(profile);
    const idb = 'fr-body-' + Math.floor(Math.random() * 1e6);
    const garmentClip = {};
    garmentClip.top = upperTorsoPath(g);
    garmentClip.coat = torsoPath(g, true);
    garmentClip.bottom = bothLegsPath(g);
    garmentClip.dress = dressPath(g);
    garmentClip.shoeL = shoePath(g, -1);
    garmentClip.shoeR = shoePath(g, 1);

    let clips = '';
    Object.keys(garmentClip).forEach(function (k) {
      clips += '<clipPath id="fr-clip-' + k + '"><path d="' + garmentClip[k] + '"/></clipPath>';
    });

    // 手臂 path（男女粗细不同）
    const armTopY = g.shoulderY + 4;
    const armBotY = g.hipY + g.H * 0.14;
    const armOut = g.k.arm + 6;
    const armL =
      'M ' + (g.cx - g.shoulderW + 2) + ' ' + armTopY +
      ' C ' + (g.cx - g.shoulderW - armOut) + ' ' + (g.shoulderY + g.H * 0.1) + ' ' + (g.cx - g.shoulderW - armOut + 2) + ' ' + (armBotY - g.H * 0.08) + ' ' + (g.cx - g.shoulderW - armOut + 8) + ' ' + armBotY +
      ' L ' + (g.cx - g.shoulderW + 8) + ' ' + armBotY +
      ' C ' + (g.cx - g.shoulderW + armOut) + ' ' + g.hipY + ' ' + (g.cx - g.shoulderW + armOut - 2) + ' ' + (g.shoulderY + g.H * 0.08) + ' ' + (g.cx - g.shoulderW + 10) + ' ' + armTopY + ' Z';
    const armR =
      'M ' + (g.cx + g.shoulderW - 2) + ' ' + armTopY +
      ' C ' + (g.cx + g.shoulderW + armOut) + ' ' + (g.shoulderY + g.H * 0.1) + ' ' + (g.cx + g.shoulderW + armOut - 2) + ' ' + (armBotY - g.H * 0.08) + ' ' + (g.cx + g.shoulderW + armOut - 8) + ' ' + armBotY +
      ' L ' + (g.cx + g.shoulderW - 8) + ' ' + armBotY +
      ' C ' + (g.cx + g.shoulderW - armOut) + ' ' + g.hipY + ' ' + (g.cx + g.shoulderW - armOut + 2) + ' ' + (g.shoulderY + g.H * 0.08) + ' ' + (g.cx + g.shoulderW - 10) + ' ' + armTopY + ' Z';

    const headRYN = g.headHW * (g.male ? 1.2 : 1.25);
    const headY = g.top + headRYN; // 头顶贴合画布顶部，写实头身比
    const headRX = g.headHW.toFixed(1), headRY = headRYN.toFixed(1);
    const neckPath = 'M ' + (g.cx - g.neckHW) + ' ' + g.neckY + ' L ' + (g.cx + g.neckHW) + ' ' + g.neckY + ' L ' + (g.cx + g.neckHW) + ' ' + (g.neckY + 16) + ' L ' + (g.cx - g.neckHW) + ' ' + (g.neckY + 16) + ' Z';
    const torsoP = torsoPath(g, false);
    const legsP = bothLegsPath(g);
    const feetL = shoePath(g, -1), feetR = shoePath(g, 1);
    const headP = 'M ' + (g.cx - g.headHW) + ' ' + headY + ' a ' + headRX + ' ' + headRY + ' 0 1 0 ' + (g.headHW * 2) + ' 0 a ' + headRX + ' ' + headRY + ' 0 1 0 -' + (g.headHW * 2) + ' 0 Z';
    // 手部：让手臂末端收口，不再像两根空管子
    const handR = Math.max(5, g.k.arm * 0.42);
    function handPath(cx) {
      return 'M ' + (cx - handR) + ' ' + (armBotY + 3) +
        ' a ' + handR + ' ' + (handR * 1.25) + ' 0 1 0 ' + (handR * 2) + ' 0' +
        ' a ' + handR + ' ' + (handR * 1.25) + ' 0 1 0 -' + (handR * 2) + ' 0 Z';
    }
    const handLP = handPath(g.cx - g.shoulderW - 1);
    const handRP = handPath(g.cx + g.shoulderW + 1);
    // 面部只给极简中线和下颌弧，保持人台的“素体”感
    const faceDetail =
      '<path d="M ' + g.cx + ' ' + (headY - headRYN * 0.55) + ' L ' + g.cx + ' ' + (headY + headRYN * 0.2) + '" fill="none" stroke="#7ff0d4" stroke-width="0.7" opacity="0.45"/>' +
      '<path d="M ' + (g.cx - g.headHW * 0.5) + ' ' + (headY + headRYN * 0.15) + ' Q ' + g.cx + ' ' + (headY + headRYN * 0.62) + ' ' + (g.cx + g.headHW * 0.5) + ' ' + (headY + headRYN * 0.15) + '" fill="none" stroke="#7ff0d4" stroke-width="0.7" opacity="0.4"/>';

    // 线框填充：渐变底 + 网格，边缘青绿描边 —— 模拟参考图的发光网格人体
    const wireFill = 'fill="url(#' + idb + '-body)"';
    const wireStroke = 'stroke="#7ff0d4" stroke-width="1"';
    function part(d) { return '<path d="' + d + '" ' + wireFill + ' ' + wireStroke + '/>'; }
    const bodyParts = [legsP, feetL, feetR, torsoP, armL, armR, handLP, handRP, neckPath, headP];
    const bodyBase = bodyParts.map(part).join('');
    const grid = wireGrid(g, bodyParts);
    // 扫描参照：左侧身高刻度 + 关键部位标记，让初始视图更像专业试衣间
    const rulerX = 64;
    const marks = [
      { y: g.shoulderY, t: '肩' }, { y: g.bustY, t: '胸' },
      { y: g.waistY, t: '腰' }, { y: g.hipY, t: '臀' }, { y: g.kneeY, t: '膝' }
    ];
    let decor = '<g stroke="#7ff0d4" fill="none" opacity="0.45">' +
      '<path d="M ' + rulerX + ' ' + g.top + ' L ' + rulerX + ' ' + g.footY + '" stroke-width="0.7" stroke-dasharray="3 5"/>';
    marks.forEach(function (m) {
      decor += '<path d="M ' + (rulerX - 4) + ' ' + m.y.toFixed(1) + ' L ' + (rulerX + 4) + ' ' + m.y.toFixed(1) + '" stroke-width="0.9"/>';
    });
    decor += '</g>';
    marks.forEach(function (m) {
      decor += '<text x="' + (rulerX - 9) + '" y="' + (m.y + 3).toFixed(1) + '" text-anchor="end" fill="#7ff0d4" font-size="9" opacity="0.7">' + m.t + '</text>';
    });
    decor += '<text x="336" y="' + (g.top + 12) + '" text-anchor="end" fill="#7ff0d4" font-size="9" letter-spacing="1.5" opacity="0.55">FRONT VIEW</text>';
    const pedestal =
      '<ellipse cx="200" cy="' + (g.footY + 10) + '" rx="' + (g.hipW + 70) + '" ry="18" fill="url(#' + idb + '-shadow)"/>' +
      '<ellipse cx="200" cy="' + (g.footY + 10) + '" rx="' + (g.hipW + 46) + '" ry="11" fill="none" stroke="#7ff0d4" stroke-width="0.8" opacity="0.3"/>' +
      '<ellipse cx="200" cy="' + (g.footY + 10) + '" rx="' + (g.hipW + 22) + '" ry="5" fill="rgba(111,230,200,.09)" stroke="#7ff0d4" stroke-width="0.6" opacity="0.4"/>';

    // 衣物图层：z 值小的先绘制（底层），大的后绘制（上层），外套最上。可整体隐藏
    let layers = '';
    if (!hideClothes) {
      const sorted = items.slice().sort(function (a, b) { return layerZ(a) - layerZ(b); });
      sorted.forEach(function (it) {
        const src = it._img || '';
        if (!src) return;
        const cat = it.category || '';
        const img = function (clip, x, y, w, h) {
          return '<g clip-path="url(#fr-clip-' + clip + ')">' +
            '<image href="' + esc(src) + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" preserveAspectRatio="xMidYMid slice" opacity="0.78"/>' +
            '<path d="' + garmentClip[clip] + '" fill="none" stroke="#7ff0d4" stroke-width="0.8" opacity="0.5"/>' +
            '</g>';
        };
        const boxX = g.cx - g.shoulderW - 40;
        const boxW = (g.shoulderW + 40) * 2;
        if (BOTTOM_CATS.indexOf(cat) > -1) {
          layers += img('bottom', g.cx - g.hipW - 20, g.hipY - 10, (g.hipW + 20) * 2, g.footY - g.hipY + 30);
        } else if (DRESS_CATS.indexOf(cat) > -1) {
          layers += img('dress', boxX, g.neckY, boxW, g.footY - g.neckY);
        } else if (TOP_CATS.indexOf(cat) > -1) {
          layers += img('top', boxX, g.shoulderY - 10, boxW, g.waistY - g.shoulderY + 40);
        } else if (COAT_CATS.indexOf(cat) > -1) {
          layers += img('coat', boxX, g.shoulderY - 12, boxW, g.crotchY - g.shoulderY + 30);
        } else if (SHOE_CATS.indexOf(cat) > -1) {
          layers += img('shoeL', g.cx - g.hipW - 20, g.ankleY - 20, g.hipW + 40, g.footY - g.ankleY + 40);
          layers += img('shoeR', g.cx + 0, g.ankleY - 20, g.hipW + 40, g.footY - g.ankleY + 40);
        }
      });
    }

    // 配饰（矢量示意）
    let acc = '';
    if (items.some(function (i) { return NECK_CATS.indexOf(i.category) > -1; })) {
      acc += '<path d="M ' + (g.cx - g.shoulderW * 0.5) + ' ' + g.shoulderY + ' Q ' + g.cx + ' ' + (g.shoulderY + 46) + ' ' + (g.cx + g.shoulderW * 0.5) + ' ' + g.shoulderY + '" fill="none" stroke="#e8cf8a" stroke-width="2.5"/>' +
        '<circle cx="' + g.cx + '" cy="' + (g.shoulderY + 44) + '" r="5" fill="#e8cf8a"/>';
    }
    if (items.some(function (i) { return EAR_CATS.indexOf(i.category) > -1; })) {
      acc += '<circle cx="' + (g.cx - g.headHW * 0.92) + '" cy="' + (headY + 6) + '" r="4" fill="#e8cf8a"/>' +
        '<circle cx="' + (g.cx + g.headHW * 0.92) + '" cy="' + (headY + 6) + '" r="4" fill="#e8cf8a"/>';
    }
    if (items.some(function (i) { return BAG_CATS.indexOf(i.category) > -1; })) {
      const bx = g.cx + g.shoulderW + 6, by = armBotY - 40;
      acc += '<rect x="' + bx + '" y="' + by + '" width="42" height="34" rx="6" fill="#3c6f66" stroke="#7ff0d4" stroke-width="1"/>' +
        '<path d="M ' + (bx + 8) + ' ' + by + ' Q ' + (bx + 21) + ' ' + (by - 22) + ' ' + (bx + 34) + ' ' + by + '" fill="none" stroke="#7ff0d4" stroke-width="2"/>';
    }

    return {
      html:
        '<svg viewBox="0 0 400 ' + Math.ceil(g.footY + 40) + '" xmlns="http://www.w3.org/2000/svg" class="fr-avatar-svg">' +
        '<defs>' +
        '<radialGradient id="' + idb + '-shadow"><stop offset="0%" stop-color="rgba(0,0,0,.5)"/><stop offset="100%" stop-color="rgba(0,0,0,0)"/></radialGradient>' +
        '<radialGradient id="' + idb + '-body" cx="46%" cy="30%" r="72%"><stop offset="0%" stop-color="#1d5b52" stop-opacity="0.78"/><stop offset="100%" stop-color="#0a201e" stop-opacity="0.62"/></radialGradient>' +
        clips +
        '</defs>' +
        pedestal + decor + bodyBase + grid + faceDetail + layers + acc +
        '</svg>',
      viewH: Math.ceil(g.footY + 40)
    };
  }

  function layerZ(it) {
    const cat = it.category || '';
    if (SHOE_CATS.indexOf(cat) > -1) return 1;
    if (BOTTOM_CATS.indexOf(cat) > -1) return 2;
    if (DRESS_CATS.indexOf(cat) > -1) return 3;
    if (TOP_CATS.indexOf(cat) > -1) return 4;
    if (COAT_CATS.indexOf(cat) > -1) return 5;
    return 0;
  }

  /* ---------------- 渲染 ---------------- */
  function renderAvatar() {
    const stage = $('#fr-stage', modal);
    if (!stage) return;
    if (engine3D) {
      // WebGL 3D：引擎自己管理画布，只在数据变化时更新
      if (!engineReady) {
        stage.innerHTML = '';
        engine3D = global.OOTDFitting3D.mount(stage, profile, items, {
          onAngle: function (deg) {
            angle = deg; // 拖拽后回写，避免下次调节身材时角度被重置
            $$('.fr-view-btn[data-fr-angle]', modal).forEach(function (b) { b.classList.remove('active'); });
          }
        });
        engineReady = !!engine3D;
      }
      if (!engine3D) { renderSVG(stage); return; }
      engine3D.update(profile, items);
      engine3D.setClothesVisible(!hideClothes);
      engine3D.setAngle(angle);
      engine3D.setScale(scale);
      return;
    }
    renderSVG(stage);
  }

  function renderSVG(stage) {
    const svg = bodySVG();
    stage.innerHTML =
      '<div class="fr-avatar-wrap" style="transform:perspective(1100px) rotateY(' + angle + 'deg) scale(' + scale + ')">' +
      svg.html +
      '</div>';
  }

  function renderChips() {
    const box = $('#fr-items', modal);
    if (!box) return;
    const cartBtn = $('#fr-add-cart', modal);
    if (cartBtn) cartBtn.hidden = !(addToCartCb && items.length);
    if (!items.length) {
      box.innerHTML = '<p class="fr-empty">还没有选择单品。在衣柜选入搭配，或在商品页点「试穿」后再来。</p>';
      return;
    }
    box.innerHTML = items.map(function (it, idx) {
      const src = it._img || '';
      return '<span class="fr-chip">' +
        (src ? '<img src="' + esc(src) + '" alt="">' : '') +
        '<span>' + esc(it.name || it.category || '单品') + '</span>' +
        (onRemove ? '<button type="button" class="fr-chip-x" data-fr-remove="' + idx + '" aria-label="移除">×</button>' : '') +
        '</span>';
    }).join('');
  }

  function renderSliders() {
    const box = $('#fr-sliders', modal);
    if (!box) return;
    box.innerHTML = FIELDS.map(function (f) {
      return '<div class="fr-field">' +
        '<div class="fr-field-head"><label for="fr-' + f.k + '">' + f.label + '</label>' +
        '<output id="fr-out-' + f.k + '">' + Math.round(profile[f.k]) + ' ' + f.unit + '</output></div>' +
        '<input type="range" id="fr-' + f.k + '" data-fr-field="' + f.k + '" min="' + f.min + '" max="' + f.max + '" step="1" value="' + Math.round(profile[f.k]) + '">' +
        '</div>';
    }).join('');
    syncPresetLabel();
  }

  function renderPresets() {
    const box = $('#fr-presets', modal);
    if (!box) return;
    const names = presetNames(profile.gender);
    box.innerHTML = names.map(function (name) {
      return '<button type="button" class="fr-preset' + (name === (profile.preset || defaultPresetName(profile.gender)) ? ' active' : '') + '" data-fr-preset="' + name + '">' + name + '</button>';
    }).join('');
  }

  function renderGender() {
    $$('.fr-gender-btn', modal).forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-fr-gender') === profile.gender);
    });
  }

  function syncPresetLabel() {
    const el = $('#fr-preset-label', modal);
    if (!el) return;
    el.textContent = profile.preset || '自定义';
  }

  function markDirty() {
    dirty = true;
    profile.preset = '自定义';
    syncPresetLabel();
    const btn = $('#fr-save', modal);
    if (btn) { btn.textContent = '保存身材比例'; btn.classList.remove('saved'); }
  }

  /* ---------------- 数据加载与保存 ---------------- */
  async function loadProfile() {
    // 先用本地
    profile = Data.getBodyProfile();
    // 登录用户尝试云端并合并
    try {
      const session = Cloud && Cloud.getSession ? await Cloud.getSession() : null;
      signedIn = !!(session && session.user);
      if (signedIn && Cloud.getBodyProfile) {
        const res = await Cloud.getBodyProfile();
        if (!res.error && res.row && Data.mergeCloudBodyProfile) {
          profile = Data.mergeCloudBodyProfile(res.row) || profile;
        }
      }
    } catch (e) { signedIn = false; }
    const hint = $('#fr-source', modal);
    if (hint) hint.textContent = signedIn ? '已登录：身材比例会同步到你的账号' : '演示模式：身材比例保存在本机浏览器';
  }

  async function saveProfile() {
    const btn = $('#fr-save', modal);
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    try {
      Data.saveBodyProfile(profile);
      if (signedIn && Cloud.saveBodyProfile) {
        const res = await Cloud.saveBodyProfile(profile);
        if (!res.ok) toast(res.error || '云端同步失败，已保存到本机', 'error');
        else toast('身材比例已保存并同步');
      } else {
        toast('身材比例已保存到本机');
      }
      dirty = false;
      if (btn) { btn.textContent = '✓ 已保存'; btn.classList.add('saved'); }
    } catch (e) {
      toast('保存失败，请重试', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------------- 弹窗 ---------------- */
  function build() {
    if (modal) return modal;
    const wrap = document.createElement('div');
    wrap.className = 'modal fitting-modal';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML =
      '<div class="modal-backdrop" data-fr-close></div>' +
      '<div class="fr-panel">' +
      '  <div class="fr-top">' +
      '    <div><span class="eyebrow">VIRTUAL FITTING ROOM</span><h3 class="h3">3D 虚拟试衣间 <span class="fr-3dbadge">WEBGL</span></h3></div>' +
      '    <button type="button" class="modal-close" data-fr-close aria-label="关闭">×</button>' +
      '  </div>' +
      '  <p class="fr-note">真 3D 试穿：真实感人体模特按你的身材比例实时生成，男款 / 女款分款，可用鼠标拖拽 360° 旋转、滚轮缩放；商家平面图的主色调会渲染成同色系织物，覆盖上衣 / 外套 / 裙装 / 下装 / 鞋履对应部位。</p>' +
      '  <div class="fr-main">' +
      '    <div class="fr-left">' +
      '      <div class="fr-stage" id="fr-stage"></div>' +
      '      <p class="fr-drag-hint">按住人台拖动即可 360° 旋转 · 滚轮缩放</p>' +
      '      <div class="fr-viewbar">' +
      '        <button type="button" class="fr-view-btn" data-fr-angle="-40">左转</button>' +
      '        <button type="button" class="fr-view-btn active" data-fr-angle="0">正面</button>' +
      '        <button type="button" class="fr-view-btn" data-fr-angle="40">右转</button>' +
      '        <span class="fr-view-divider"></span>' +
      '        <button type="button" class="fr-view-btn" data-fr-zoom="-0.1" aria-label="缩小">−</button>' +
      '        <button type="button" class="fr-view-btn" data-fr-zoom="0.1" aria-label="放大">+</button>' +
      '        <button type="button" class="fr-view-btn" data-fr-zoom="reset">复位</button>' +
      '        <span class="fr-view-divider"></span>' +
      '        <button type="button" class="fr-view-btn active" data-fr-toggle="clothes" id="fr-clothes-toggle">穿衣</button>' +
      '      </div>' +
      '      <div class="fr-items" id="fr-items"></div>' +
      '      <button type="button" class="fr-add-cart" id="fr-add-cart" hidden>把试穿单品加入购物车</button>' +
      '    </div>' +
      '    <div class="fr-right">' +
      '      <div class="fr-panel-sec">' +
      '        <div class="fr-sec-head"><h4>人台性别</h4><span class="fr-unit">切换体型基准</span></div>' +
      '        <div class="fr-gender">' +
      '          <button type="button" class="fr-gender-btn" data-fr-gender="女">♀ 女款</button>' +
      '          <button type="button" class="fr-gender-btn" data-fr-gender="男">♂ 男款</button>' +
      '        </div>' +
      '      </div>' +
      '      <div class="fr-panel-sec">' +
      '        <div class="fr-sec-head"><h4>体型预设</h4><span id="fr-preset-label">标准</span></div>' +
      '        <div class="fr-presets" id="fr-presets"></div>' +
      '      </div>' +
      '      <div class="fr-panel-sec">' +
      '        <div class="fr-sec-head"><h4>精细调节</h4><span class="fr-unit">单位 cm / kg</span></div>' +
      '        <div class="fr-sliders" id="fr-sliders"></div>' +
      '      </div>' +
      '      <div class="fr-save-row">' +
      '        <span class="fr-source" id="fr-source">演示模式：身材比例保存在本机浏览器</span>' +
      '        <button type="button" class="btn" id="fr-save">保存身材比例</button>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '  <p class="fr-disclaimer">※ 身材数据仅用于本地/本人账号生成人台，不会公开；人台为程序化三维模特，非真实人体扫描，搭配效果仅供选品参考。若设备不支持 WebGL，会自动降级为平面示意。</p>' +
      '</div>';
    document.body.appendChild(wrap);
    modal = wrap;

    $$('[data-fr-close]', wrap).forEach(function (el) { el.addEventListener('click', close); });
    $('#fr-save', wrap).addEventListener('click', saveProfile);

    $('#fr-sliders', wrap).addEventListener('input', function (e) {
      const key = e.target.getAttribute('data-fr-field');
      if (!key) return;
      profile[key] = Number(e.target.value);
      const out = $('#fr-out-' + key, wrap);
      const f = FIELDS.filter(function (x) { return x.k === key; })[0];
      if (out && f) out.textContent = Math.round(profile[key]) + ' ' + f.unit;
      markDirty();
      renderAvatar();
    });

    $('.fr-presets', wrap).addEventListener('click', function (e) {
      const btn = e.target.closest('[data-fr-preset]');
      if (!btn) return;
      const preset = btn.getAttribute('data-fr-preset');
      const vals = (PRESETS[profile.gender] || PRESETS['女'])[preset];
      if (!vals) return;
      Object.keys(vals).forEach(function (k) { profile[k] = vals[k]; });
      profile.preset = preset;
      $$('.fr-preset', wrap).forEach(function (b) { b.classList.toggle('active', b === btn); });
      renderSliders();
      renderAvatar();
      markDirtyPreset(preset);
    });

    $('.fr-gender', wrap).addEventListener('click', function (e) {
      const btn = e.target.closest('[data-fr-gender]');
      if (!btn) return;
      const g = btn.getAttribute('data-fr-gender') === '男' ? '男' : '女';
      if (g === profile.gender) return;
      profile.gender = g;
      // 切换到该性别的标准体型作为新基准
      const def = (PRESETS[g] || PRESETS['女'])[defaultPresetName(g)];
      Object.keys(def).forEach(function (k) { profile[k] = def[k]; });
      profile.preset = defaultPresetName(g);
      renderGender();
      renderPresets();
      renderSliders();
      renderAvatar();
      markDirtyPreset(profile.preset);
      toast('已切换为' + (g === '男' ? '男款' : '女款') + '人台');
    });

    $('.fr-viewbar', wrap).addEventListener('click', function (e) {
      const a = e.target.closest('[data-fr-angle]');
      const z = e.target.closest('[data-fr-zoom]');
      const tg = e.target.closest('[data-fr-toggle="clothes"]');
      if (a) {
        angle = Number(a.getAttribute('data-fr-angle'));
        $$('.fr-view-btn[data-fr-angle]', wrap).forEach(function (b) { b.classList.toggle('active', b === a); });
        renderAvatar();
      } else if (z) {
        const v = z.getAttribute('data-fr-zoom');
        if (v === 'reset') { scale = 1.12; angle = 0; }
        else scale = Math.max(0.7, Math.min(1.5, scale + Number(v)));
        renderAvatar();
      } else if (tg) {
        hideClothes = !hideClothes;
        tg.classList.toggle('active', !hideClothes);
        tg.textContent = hideClothes ? '素体' : '穿衣';
        renderAvatar();
      }
    });

    $('#fr-items', wrap).addEventListener('click', function (e) {
      const btn = e.target.closest('[data-fr-remove]');
      if (!btn || !onRemove) return;
      const idx = Number(btn.getAttribute('data-fr-remove'));
      const it = items[idx];
      if (!it) return;
      const keep = onRemove(it.id != null ? it.id : it.name);
      if (keep === false) return; // 回调返回 false 表示不移除
      items.splice(idx, 1);
      renderChips();
      renderAvatar();
    });
    $('#fr-add-cart', wrap).addEventListener('click', function () {
      if (!addToCartCb || !items.length) return;
      addToCartCb(items.slice());
      toast('试穿单品已加入购物车');
    });
    return wrap;
  }

  function markDirtyPreset(preset) {
    dirty = true;
    const btn = $('#fr-save', modal);
    if (btn) { btn.textContent = '保存身材比例'; btn.classList.remove('saved'); }
    syncPresetLabel();
  }

  async function open(list, removeCb, cartCb) {
    items = Array.isArray(list) ? list.slice() : [];
    onRemove = typeof removeCb === 'function' ? removeCb : null;
    addToCartCb = typeof cartCb === 'function' ? cartCb : null;
    dirty = false;
    angle = 0; scale = 1.12;
    // 有 WebGL 就用真 3D 引擎，否则回退 SVG 示意
    const F3 = global.OOTDFitting3D;
    engine3D = (F3 && typeof F3.supported === 'function' && F3.supported()) ? {} : null;
    engineReady = false;
    const m = build();
    m.classList.add('open');
    document.body.classList.add('fr-open');
    await loadProfile();
    if (!profile.gender) profile.gender = '女';
    hideClothes = false;
    const ct = $('#fr-clothes-toggle', m);
    if (ct) { ct.classList.add('active'); ct.textContent = '穿衣'; }
    renderGender();
    renderPresets();
    renderSliders();
    renderChips();
    renderAvatar();
    const btn = $('#fr-save', m);
    if (btn) { btn.textContent = '保存身材比例'; btn.classList.remove('saved'); }
  }

  function close() {
    if (!modal) return;
    modal.classList.remove('open');
    document.body.classList.remove('fr-open');
    if (engine3D && typeof engine3D.dispose === 'function') {
      engine3D.dispose();
    }
    engine3D = null;
    engineReady = false;
  }

  // 全局委托：任意 [data-action="open-fitting"] 触发
  document.addEventListener('click', function (e) {
    const el = e.target.closest('[data-action="open-fitting"]');
    if (!el) return;
    e.preventDefault();
    let list = [];
    const source = el.getAttribute('data-source');
    // 由页面在 open 前注入 window.OOTDFittingSource() 提供当前选择/搭配
    if (global.OOTDFittingSource && typeof global.OOTDFittingSource === 'function') {
      list = global.OOTDFittingSource(source, el) || [];
    }
    open(list, global.OOTDFittingRemove || null, global.OOTDFittingAddToCart || null);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modal && modal.classList.contains('open')) close();
  });

  global.OOTDFitting = { open: open, close: close };
})(window);
