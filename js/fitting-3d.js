/* =============================================================
 * OOTD STUDIO — WebGL 3D 虚拟试衣引擎（真实感人体模特）
 * 依赖本地 three.min.js（r128）。程序化生成人体模特，无需外部模型文件：
 *   - 躯干/四肢用 LatheGeometry 旋转体，半径由身材参数驱动，实体肤色材质
 *   - 头/颈/肩/手/脚用椭球拼接，含头发与极简五官，头身比接近真人
 *   - 男女分款：肩宽、曲线、发型的基准系数不同
 *   - 商家平面图提取主色，渲染成同色系织物覆盖上衣/外套/裙/下装/鞋
 *   - 鼠标拖拽或按钮旋转，角度与缩放由外部保存
 * WebGL 不可用或 three 未加载时 supported() 返回 false，调用方回退 SVG。
 * ============================================================= */
(function (global) {
  'use strict';

  const T = global.THREE;
  if (!T) {
    global.OOTDFitting3D = { supported: function () { return false; } };
    return;
  }

  const U = 100;              // 100 SVG px = 1 three.js 世界单位

  // 真实感调色：暖肤色 / 深棕发 / 深灰鞋 / 米白展台
  const C = {
    skin: 0xe0b99a,
    hair: 0x352722,
    eye: 0x241a17,
    lip: 0xb87369,
    shoe: 0x4b4139,
    stage: 0xefeae1,
    ring: 0xc9bfae
  };

  function supported() {
    try {
      const c = document.createElement('canvas');
      return !!(global.WebGLRenderingContext &&
        (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }

  const SHOE_CATS = ['鞋履', '单鞋', '靴子', '运动鞋', '凉鞋', '高跟鞋'];
  const TOP_CATS = ['上衣'];
  const COAT_CATS = ['外套'];
  const DRESS_CATS = ['连衣裙'];
  const BOTTOM_CATS = ['下装'];

  /* 身材参数 → 人体各部位轮廓（像素坐标，2D 版同源；头身比调至接近真人） */
  function geom(p) {
    const male = p.gender === '男';
    const Hpx = 620 * (p.height / 165);
    const top = 34;
    const footY = top + Hpx;
    const legBase = male ? 96 : 88;
    const legDelta = (p.leg - legBase) * 0.0016;
    // 参考图写实比例：裆部约在身高 50%，腿修长（原 56% 偏卡通）
    const crotchR = Math.max(0.46, Math.min(0.56, (male ? 0.50 : 0.51) - legDelta));
    // 头缩小到约 7 头身（原 38/40 → 32/34），肩线/腰线整体抬高
    const k = male
      ? { shoulder: 2.08, neck: 19, bust: 0.84, waist: 0.80, hip: 0.68, head: 34, arm: 16 }
      : { shoulder: 2.02, neck: 17, bust: 0.77, waist: 0.70, hip: 0.70, head: 32, arm: 13 };
    const y = function (r) { return top + r * Hpx; };
    const hipW = p.hip * k.hip;
    const g = {
      male: male, Hpx: Hpx, top: top, footY: footY, cx: 200,
      y3: function (y2d) { return (footY - y2d) / U; },
      headHW: k.head * (p.height / 165), neckHW: k.neck, k: k,
      neckY: y(male ? 0.14 : 0.13),
      shoulderY: y(male ? 0.225 : 0.215),
      bustY: y(0.29), waistY: y(male ? 0.375 : 0.39),
      hipY: y(male ? 0.47 : 0.48), crotchY: y(crotchR),
      kneeY: y(0.73), ankleY: y(0.965), footY2: y(1.0),
      shoulderW: p.shoulder * k.shoulder, bustW: p.bust * k.bust,
      waistW: p.waist * k.waist, hipW: hipW,
      thighW: hipW * (male ? 0.48 : 0.45),
      kneeW: hipW * (male ? 0.32 : 0.29),
      ankleW: hipW * (male ? 0.18 : 0.16)
    };
    g.centerY = g.y3((top + footY) / 2);
    g.totalH = Hpx / U;
    return g;
  }

  // 腿的轮廓：加大腿根、收膝、小腿肚微隆、收踝，更接近真人腿型
  function legPts(g) {
    const calfW = g.kneeW * 1.12;
    return [
      [g.crotchY - g.Hpx * 0.02, g.hipW * 0.42],
      [g.crotchY + g.Hpx * 0.10, g.thighW],
      [g.kneeY, g.kneeW],
      [g.kneeY + (g.ankleY - g.kneeY) * 0.34, calfW],
      [g.ankleY, g.ankleW],
      [g.footY2 - 2, g.ankleW * 0.92]
    ];
  }

  // 把 [y2d, 半宽] 点列插值成 LatheGeometry 需要的 Vector2（半径, y3），按高度升序
  function lathePoints(g, pts, step, inflate) {
    inflate = inflate || 1;
    step = step || 14;
    const arr = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.abs(b[0] - a[0]) / step));
      for (let j = 0; j < n; j++) {
        const t = j / n;
        const yy = a[0] + (b[0] - a[0]) * t;
        const ww = (a[1] + (b[1] - a[1]) * t) * inflate;
        arr.push(new T.Vector2(Math.max(0.02, ww / U), g.y3(yy)));
      }
    }
    const last = pts[pts.length - 1];
    arr.push(new T.Vector2(Math.max(0.02, last[1] * inflate / U), g.y3(last[0])));
    arr.sort(function (a, b) { return a.y - b.y; });
    return arr;
  }

  // 躯干：从颈根平滑过渡到肩峰、胸、腰、臀，去掉原"平顶桶"的方正感
  function torsoPts(g) {
    const nr = g.neckHW * 1.2;
    // 顶部从接近中心封顶，平滑过渡到肩峰：避免敞口圆环被照亮成"白色横条"
    return [
      [g.shoulderY - g.Hpx * 0.085, 0.02],
      [g.shoulderY - g.Hpx * 0.060, nr * 0.85],
      [g.shoulderY - g.Hpx * 0.032, nr],
      [g.shoulderY - g.Hpx * 0.006, g.shoulderW * 0.72],
      [g.shoulderY + g.Hpx * 0.022, g.shoulderW],
      [g.shoulderY + g.Hpx * 0.055, g.shoulderW * 0.93],
      [g.bustY, g.bustW],
      [g.waistY, g.waistW],
      [g.hipY, g.hipW],
      [g.crotchY + g.Hpx * 0.025, g.hipW * 0.86]
    ];
  }
  function upperTorsoPts(g) {
    return [
      [g.shoulderY - g.Hpx * 0.012, g.shoulderW * 0.82],
      [g.shoulderY, g.shoulderW],
      [g.shoulderY + g.Hpx * 0.04, g.shoulderW * 0.95],
      [g.bustY, g.bustW * 1.03],
      [g.waistY + g.Hpx * 0.03, g.waistW * 1.05]
    ];
  }
  function dressPts(g) {
    const hemY = Math.min(g.footY2 - 8, g.kneeY + g.Hpx * 0.06);
    return [
      [g.neckY + 6, 16],
      [g.shoulderY, g.shoulderW * 0.95],
      [g.bustY, g.bustW],
      [g.waistY, g.waistW * 0.95],
      [g.hipY, g.hipW * 1.15],
      [hemY, g.hipW * 1.65]
    ];
  }

  function disposeGroup(group) {
    if (!group) return;
    group.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); });
      }
    });
    while (group.children.length) group.remove(group.children[0]);
  }

  /* -------- 材质工厂 -------- */
  function skinMat() {
    return new T.MeshPhongMaterial({
      color: C.skin, shininess: 6, specular: 0x0a0806, side: T.DoubleSide
    });
  }
  function solidMat(color, shininess, specular) {
    return new T.MeshPhongMaterial({
      color: color, shininess: shininess == null ? 14 : shininess,
      specular: specular == null ? 0x222222 : specular, side: T.DoubleSide
    });
  }

  /* -------- 实体部件 -------- */
  function addLathePart(parent, points, pos, opts) {
    opts = opts || {};
    const geo = new T.LatheGeometry(points, opts.segments || 24);
    // 真人躯干/四肢横截面是椭圆（前后薄、左右宽），压扁 Z 消除"圆桶感"
    if (opts.depth && opts.depth !== 1) geo.scale(1, 1, opts.depth);
    if (opts.rotZ) geo.rotateZ(opts.rotZ);
    const mesh = new T.Mesh(geo, opts.material || skinMat());
    if (pos) mesh.position.copy(pos);
    parent.add(mesh);
    return mesh;
  }
  function addEllipsoid(parent, radius, sx, sy, sz, pos, material, rotZ) {
    const geo = new T.SphereGeometry(radius, 24, 18);
    geo.scale(sx, sy, sz);
    if (rotZ) geo.rotateZ(rotZ);
    const mesh = new T.Mesh(geo, material || skinMat());
    if (pos) mesh.position.copy(pos);
    parent.add(mesh);
    return mesh;
  }

  /* -------- 头部：椭球脸 + 头发 + 极简五官 -------- */
  function buildHead(parent, g) {
    const hr = g.headHW / U;
    const headCy = g.y3(g.top + hr * U * 1.22); // 头顶贴合画布顶部，头中心下沉一个头半高
    const skin = skinMat();

    // 脸型（女款略窄长，男款略方）
    addEllipsoid(parent, hr, g.male ? 1.0 : 0.94, 1.22, 1.0,
      new T.Vector3(0, headCy, 0), skin);
    // 耳
    [-1, 1].forEach(function (s) {
      addEllipsoid(parent, hr * 0.15, 0.7, 1.15, 0.6,
        new T.Vector3(s * hr * 0.94, headCy - hr * 0.05, 0), skin);
    });

    // 头发：顶发罩 + 后脑，女款加两侧长发到肩
    const hair = solidMat(C.hair, 30, 0x110c0a);
    const capGeo = new T.SphereGeometry(hr * 1.04, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.42);
    capGeo.scale(1.0, 1.2, 1.04);
    const cap = new T.Mesh(capGeo, hair);
    cap.position.set(0, headCy + hr * 0.06, -hr * 0.02);
    parent.add(cap);
    addEllipsoid(parent, hr * 0.92, 0.98, 1.12, 0.62,
      new T.Vector3(0, headCy + hr * 0.04, -hr * 0.5), hair);
    if (!g.male) {
      [-1, 1].forEach(function (s) {
        addEllipsoid(parent, hr * 0.5, 0.72, 1.8, 0.78,
          new T.Vector3(s * hr * 0.8, headCy - hr * 1.0, -hr * 0.18), hair);
      });
    }

    // 五官（正面朝 +z，与相机同向）
    const eye = solidMat(C.eye, 60, 0x554444);
    [-1, 1].forEach(function (s) {
      addEllipsoid(parent, hr * 0.13, 1.0, 0.55, 0.5,
        new T.Vector3(s * hr * 0.34, headCy + hr * 0.16, hr * 0.99), eye);
    });
    addEllipsoid(parent, hr * 0.10, 0.8, 1.3, 1.0,
      new T.Vector3(0, headCy - hr * 0.10, hr * 1.05), skin);
    addEllipsoid(parent, hr * 0.20, 1.0, 0.32, 0.4,
      new T.Vector3(0, headCy - hr * 0.40, hr * 0.96),
      solidMat(C.lip, 24, 0x331a18));
  }

  /* -------- 身体：躯干 / 肩 / 颈 / 头 / 手臂 / 腿 / 鞋 -------- */
  function buildBody(parent, g, hideBust) {
    const skin = skinMat();
    const male = g.male;
    // 真人躯干前后薄、左右宽：Lathe 圆截面压扁 Z 成椭圆
    const torsoDepth = 0.56;
    const limbDepth = 0.82;

    // 躯干（椭圆截面）
    addLathePart(parent, lathePoints(g, torsoPts(g), 14), null,
      { material: skin, segments: 32, depth: torsoDepth });

    // 胸部：女款两个扁椭球塑造自然胸型（贴合躯干、不过度前突）；男款平坦胸廓不加凸起
    const bustR = g.bustW / U;
    const bustY = g.y3(g.bustY);
    if (!male && !hideBust) {
      const bustZ = bustR * torsoDepth * 0.72;
      [-1, 1].forEach(function (s) {
        // 球体大部分嵌入躯干，只露出柔和弧面，避免"两个球贴上去"的观感
        addEllipsoid(parent, bustR * 0.5, 1.05, 0.95, 0.52,
          new T.Vector3(s * bustR * 0.42, bustY - 0.03, bustZ - 0.09), skin);
      });
    }
    // 臀部：补足后侧柔和曲线
    const hipR = g.hipW / U;
    addEllipsoid(parent, hipR * 0.96, 1.0, 0.6, male ? 0.58 : 0.66,
      new T.Vector3(0, g.y3(g.hipY), -hipR * torsoDepth * 0.26), skin);

    // 肩：躯干轮廓已含肩峰，不再叠加肩球，避免"垫肩"外观

    // 双腿：椭圆截面 + 大腿/膝/小腿肚曲线
    const legOff = g.hipW * 0.44 / U;
    const legGeoPts = lathePoints(g, legPts(g), 12);
    [-1, 1].forEach(function (s) {
      addLathePart(parent, legGeoPts, new T.Vector3(s * legOff, 0, 0),
        { material: skin, segments: 24, depth: limbDepth });
    });

    // 手臂：上臂粗、肘收、腕细，自然下垂至大腿中段，貼身不外张
    const armTop = g.shoulderY + g.Hpx * 0.012;
    const armBot = g.hipY + g.Hpx * 0.14;
    const armH = (armBot - armTop) / U;
    const armR = g.k.arm / U;
    const armX = g.shoulderW / U + armR * 0.28;
    const armY = g.y3((armTop + armBot) / 2);
    const armPts = [
      new T.Vector2(armR * 0.78, -armH / 2),
      new T.Vector2(armR * 1.06, -armH * 0.30),
      new T.Vector2(armR * 0.88, armH * 0.10),
      new T.Vector2(armR * 0.72, armH / 2)
    ];
    [-1, 1].forEach(function (s) {
      addLathePart(parent, armPts, new T.Vector3(s * armX, armY, 0),
        { material: skin, segments: 18, depth: limbDepth, rotZ: s * 0.02 });
    });
    // 手掌
    const handR = armR * 0.92;
    const handY = g.y3(armBot - handR * U * 0.4);
    [-1, 1].forEach(function (s) {
      addEllipsoid(parent, handR, 0.82, 1.35, 0.58,
        new T.Vector3(s * armX, handY, 0), skin);
    });

    // 颈：从肩顶伸入头部下沿（头位置按顶部定位，颈部短而自然）
    const headR = g.headHW / U;
    const headCy2 = g.top + headR * U * 1.22;
    const neckTop = headCy2 - headR * U * 0.2; // 深入头部中心区域，确保任何性别/身高下都不脱节
    const neckBot = g.shoulderY + g.Hpx * 0.012; // 插入躯干肩顶
    const neckH = Math.max(0.08, (neckTop - neckBot) / U);
    const neck = new T.Mesh(
      new T.CylinderGeometry(g.neckHW / U * 0.95, g.neckHW / U * 1.15, neckH, 20, 1),
      skin);
    neck.position.y = g.y3((neckTop + neckBot) / 2);
    parent.add(neck);

    // 头（含头发五官）
    buildHead(parent, g);

    // 鞋：前伸的椭球，深灰鞋面
    const footR = g.ankleW / U;
    const footY = g.y3(g.footY2 - footR * U * 0.9);
    const footLen = footR * 3.0;
    const shoe = solidMat(C.shoe, 26, 0x1a1614);
    [-1, 1].forEach(function (s) {
      addEllipsoid(parent, footR * 1.9, 0.85, 0.65, 2.3,
        new T.Vector3(s * legOff, footY, footLen * 0.55), shoe);
    });
  }

  /* -------- 衣物：平面图主色 → 同色系织物，覆盖对应部位 -------- */
  function buildGarment(parent, g, item) {
    const cat = item.category || '';
    let pts = null, inflate = 1.06, seg = 24;
    if (TOP_CATS.indexOf(cat) > -1) pts = upperTorsoPts(g);
    else if (COAT_CATS.indexOf(cat) > -1) { pts = torsoPts(g); inflate = 1.10; }
    else if (DRESS_CATS.indexOf(cat) > -1) { pts = dressPts(g); inflate = 1.05; }
    else if (BOTTOM_CATS.indexOf(cat) > -1) { pts = legPts(g); inflate = 1.09; seg = 18; }
    else if (SHOE_CATS.indexOf(cat) > -1) {
      const src = item._img || item.flatImage || '';
      const footR = g.ankleW / U * 2.05;
      const legOff = g.hipW * 0.44 / U;
      [-1, 1].forEach(function (side) {
        const geo = new T.SphereGeometry(footR, 18, 12);
        geo.scale(0.9, 0.65, 2.2);
        applyFabric(geo, src, new T.Vector3(side * legOff, g.y3(g.footY2 - 9), footR * 0.9), parent, '鞋履');
      });
      return;
    } else return; // 配饰沿用 2D 示意，不在 3D 中重复

    const src = item._img || item.flatImage || '';
    const torsoDepth = 0.56;
    if (BOTTOM_CATS.indexOf(cat) > -1) {
      const legOff = g.hipW * 0.44 / U;
      [-1, 1].forEach(function (side) {
        const geo = new T.LatheGeometry(lathePoints(g, pts, 12, inflate), seg);
        geo.scale(1, 1, 0.82);
        applyFabric(geo, src, new T.Vector3(side * legOff, 0, 0), parent, cat);
      });
    } else {
      const geo = new T.LatheGeometry(lathePoints(g, pts, 13, inflate), seg);
      geo.scale(1, 1, torsoDepth + 0.02); // 略比身体宽松
      applyFabric(geo, src, new T.Vector3(0, 0, 0), parent, cat);
    }
  }

  // 布料默认色板（和谐中性色）
  const FABRIC_COLORS = {
    '上衣': 0xd9d2c6, '外套': 0xb9b3a6, '连衣裙': 0xd9c4bc,
    '下装': 0x8d8f8c, '鞋履': 0x5a5049
  };
  function fabricColor(cat) { return FABRIC_COLORS[cat] != null ? FABRIC_COLORS[cat] : 0xc9c2b6; }

  // 从图片提取主色：canvas 采样取平均，轻微提亮到织物观感；失败用默认色。
  function sampleFabricColor(src, fallback, cb) {
    if (!src) { cb(fallback); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) {
          const lum = (d[i] + d[i + 1] + d[i + 2]) / 3;
          if (lum > 245 || lum < 12) continue; // 跳过纯白/纯黑背景
          r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
        }
        if (n < 10) { cb(fallback); return; }
        r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
        r = Math.round(r * 0.86 + 235 * 0.14);
        g = Math.round(g * 0.86 + 235 * 0.14);
        b = Math.round(b * 0.86 + 235 * 0.14);
        cb((r << 16) | (g << 8) | b);
      } catch (e) { cb(fallback); }
    };
    img.onerror = function () { cb(fallback); };
    img.src = src;
  }

  function applyFabric(geo, src, pos, parent, cat) {
    const fallback = fabricColor(cat);
    const mat = new T.MeshPhongMaterial({
      color: fallback, shininess: 8, specular: 0x111111, side: T.DoubleSide
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.position.copy(pos);
    parent.add(mesh);
    if (src) sampleFabricColor(src, fallback, function (col) { mat.color.setHex(col); });
  }

  /* -------- 引擎 -------- */
  function mount(container, profile, items, callbacks) {
    if (!supported()) return null;
    callbacks = callbacks || {};
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);
    const canvas = renderer.domElement;
    canvas.className = 'fr-canvas';

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(34, 1, 0.1, 100);
    // 相机距离留足上下边距，完整容纳约 6.2 单位高的人体（缩放后 ~6.9）
    camera.position.set(0, 3.1, 12);

    // 柔和影棚灯光：半球环境光 + 主光 + 补光 + 轮廓光（降低高光避免过曝）
    scene.add(new T.HemisphereLight(0xffffff, 0xe6d9cb, 1.05));
    const key = new T.DirectionalLight(0xfff6ec, 0.58);
    key.position.set(4, 6, 7);
    scene.add(key);
    const fill = new T.DirectionalLight(0xffffff, 0.28);
    fill.position.set(-5, 3, -4);
    scene.add(fill);
    const rim = new T.DirectionalLight(0xfff0e0, 0.22);
    rim.position.set(0, 5, -6);
    scene.add(rim);

    // 米白圆形展台 + 软阴影 + 细边（不随人台旋转）
    const stage = new T.Mesh(new T.CircleGeometry(1.95, 64),
      new T.MeshPhongMaterial({ color: C.stage, shininess: 6, side: T.DoubleSide }));
    stage.rotation.x = -Math.PI / 2;
    stage.position.y = -0.02;
    scene.add(stage);
    const shadow = new T.Mesh(new T.CircleGeometry(1.05, 48),
      new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12,
        side: T.DoubleSide, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -0.01;
    scene.add(shadow);
    const ring = new T.Mesh(new T.RingGeometry(1.72, 1.76, 64),
      new T.MeshBasicMaterial({ color: C.ring, transparent: true, opacity: 0.9,
        side: T.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0;
    scene.add(ring);

    const root = new T.Group();
    scene.add(root);
    const bodyGroup = new T.Group();
    const clothGroup = new T.Group();
    root.add(bodyGroup);
    root.add(clothGroup);

    let g = geom(profile);
    let angle = 0, scale = 1.12, clothesVisible = true;
    let running = true, raf = 0;
    let dragging = false, lastX = 0;

    function applyCenter() {
      const c = g.centerY;
      bodyGroup.position.y = -c;
      clothGroup.position.y = -c;
      root.position.y = c;
      camera.position.y = c;
      camera.lookAt(0, c, 0);
    }
    // 胸部是否被上身衣物覆盖（穿衣时隐藏胸球，避免穿模）
    function bustCovered() {
      if (!clothesVisible) return false;
      return (items || []).some(function (it) {
        const c = it.category || '';
        return TOP_CATS.indexOf(c) > -1 || COAT_CATS.indexOf(c) > -1 || DRESS_CATS.indexOf(c) > -1;
      });
    }
    function rebuildBody() {
      disposeGroup(bodyGroup);
      buildBody(bodyGroup, g, bustCovered());
      applyCenter();
    }
    function rebuildClothes(list) {
      disposeGroup(clothGroup);
      if (!clothesVisible) return;
      (list || []).forEach(function (it) {
        try { buildGarment(clothGroup, g, it); } catch (e) { /* 单件失败不影响整体 */ }
      });
    }
    function applyTransform() {
      root.rotation.y = angle * Math.PI / 180;
      root.scale.setScalar(scale);
    }
    function resize() {
      const w = container.clientWidth || 480;
      const h = container.clientHeight || 440;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    function loop() {
      if (!running) return;
      raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      renderer.render(scene, camera);
    }

    canvas.addEventListener('pointerdown', function (e) {
      dragging = true; lastX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add('dragging');
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      angle += (e.clientX - lastX) * 0.55;
      lastX = e.clientX;
      applyTransform();
      if (typeof callbacks.onAngle === 'function') callbacks.onAngle(angle);
    });
    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
      canvas.classList.remove('dragging');
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      scale = Math.max(0.7, Math.min(1.6, scale - e.deltaY * 0.001));
      applyTransform();
    }, { passive: false });

    const ro = (typeof ResizeObserver !== 'undefined') ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(container);
    global.addEventListener('resize', resize);

    rebuildBody();
    rebuildClothes(items);
    applyTransform();
    setTimeout(resize, 0);
    loop();

    return {
      update: function (p, list) {
        g = geom(p);
        items = list || [];
        rebuildBody();
        rebuildClothes(items);
        applyTransform();
      },
      setProfile: function (p) { g = geom(p); rebuildBody(); rebuildClothes(items); applyTransform(); },
      setItems: function (list) { items = list || []; rebuildBody(); rebuildClothes(items); },
      setAngle: function (deg) { angle = deg; applyTransform(); },
      getAngle: function () { return angle; },
      setScale: function (s) { scale = s; applyTransform(); },
      getScale: function () { return scale; },
      setClothesVisible: function (b) { clothesVisible = !!b; rebuildBody(); rebuildClothes(items); },
      resize: resize,
      dispose: function () {
        running = false;
        cancelAnimationFrame(raf);
        if (ro) ro.disconnect();
        global.removeEventListener('resize', resize);
        disposeGroup(bodyGroup);
        disposeGroup(clothGroup);
        renderer.dispose();
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      }
    };
  }

  global.OOTDFitting3D = { supported: supported, mount: mount };
})(window);
