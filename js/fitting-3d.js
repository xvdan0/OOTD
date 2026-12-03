/* =============================================================
 * OOTD STUDIO — WebGL 3D 虚拟试衣引擎
 * 依赖本地 three.min.js（r128）。程序化生成人台，无需外部模型文件：
 *   - 躯干/腿用 LatheGeometry 旋转体，半径由身材参数驱动；线框即青绿网格
 *   - 手/脚/头用缩放几何体拼接；男女体型系数不同
 *   - 商家平面图作为纹理包裹到对应部位（上衣/外套/连衣裙/下装/鞋）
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
  const TEAL = 0x6fe6c8;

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

  /* 身材参数 → 人体各部位轮廓（沿用 SVG 版 geom 的系数，保证两版观感一致） */
  function geom(p) {
    const male = p.gender === '男';
    const Hpx = 620 * (p.height / 165);
    const top = 34;
    const footY = top + Hpx;
    const legBase = male ? 96 : 88;
    const legDelta = (p.leg - legBase) * 0.0016;
    const crotchR = Math.max(0.49, Math.min(0.62, (male ? 0.545 : 0.56) - legDelta));
    const k = male
      ? { shoulder: 2.02, neck: 20, bust: 0.80, waist: 0.83, hip: 0.64, head: 29, arm: 15 }
      : { shoulder: 1.85, neck: 15, bust: 0.77, waist: 0.72, hip: 0.70, head: 27, arm: 12 };
    const y = function (r) { return top + r * Hpx; };
    const hipW = p.hip * k.hip;
    const g = {
      male: male, Hpx: Hpx, top: top, footY: footY, cx: 200,
      y3: function (y2d) { return (footY - y2d) / U; },
      headHW: k.head * (p.height / 165), neckHW: k.neck, k: k,
      neckY: y(male ? 0.145 : 0.135), shoulderY: y(male ? 0.245 : 0.235),
      bustY: y(0.315), waistY: y(male ? 0.395 : 0.415),
      hipY: y(male ? 0.50 : 0.515), crotchY: y(crotchR),
      kneeY: y(0.75), ankleY: y(0.975), footY2: y(1.0),
      shoulderW: p.shoulder * k.shoulder, bustW: p.bust * k.bust,
      waistW: p.waist * k.waist, hipW: hipW,
      thighW: hipW * (male ? 0.46 : 0.42),
      kneeW: hipW * (male ? 0.30 : 0.26),
      ankleW: hipW * (male ? 0.17 : 0.15)
    };
    g.centerY = g.y3((top + footY) / 2);
    g.totalH = Hpx / U;
    return g;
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

  // 躯干改为"平顶桶形"：顶端直接是肩宽，消除原先把脖子拉成尖锥的问题。
  // 颈部由独立圆柱从上方插入，肩线自然衔接。
  function torsoPts(g) {
    return [
      [g.shoulderY - g.Hpx * 0.012, g.shoulderW * 0.94],
      [g.shoulderY, g.shoulderW],
      [g.shoulderY + g.Hpx * 0.035, g.shoulderW * 0.97],
      [g.bustY, g.bustW],
      [g.waistY, g.waistW],
      [g.hipY, g.hipW],
      [g.crotchY + g.Hpx * 0.02, g.hipW * 0.92]
    ];
  }
  function upperTorsoPts(g) {
    return [
      [g.shoulderY - g.Hpx * 0.012, g.shoulderW * 0.94],
      [g.shoulderY, g.shoulderW],
      [g.shoulderY + g.Hpx * 0.035, g.shoulderW * 0.97],
      [g.bustY, g.bustW * 1.02],
      [g.waistY + g.Hpx * 0.03, g.waistW * 1.04]
    ];
  }
  function legPts(g) {
    // 顶端上插到髋部内部（crotchY - 2%身高），确保与躯干重叠、不露缝
    return [
      [g.crotchY - g.Hpx * 0.02, g.hipW * 0.42],
      [g.crotchY + g.Hpx * 0.10, g.thighW],
      [g.kneeY, g.kneeW],
      [g.ankleY, g.ankleW],
      [g.footY2 - 2, g.ankleW * 0.92]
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
        mats.forEach(function (m) {
          if (m.map) m.map.dispose();
          m.dispose();
        });
      }
    });
    while (group.children.length) group.remove(group.children[0]);
  }

  /* -------- 身体：实体 + 线框叠加，形成青绿发光网格人台 -------- */
  function addBodyPart(parent, points, pos, opts) {
    opts = opts || {};
    pos = pos || new T.Vector3();
    const geo = new T.LatheGeometry(points, opts.segments || 18);
    if (opts.rotZ) geo.rotateZ(opts.rotZ);
    const solidMat = new T.MeshPhongMaterial({
      color: 0x0d2b27, emissive: 0x04120f, shininess: 24,
      transparent: true, opacity: 0.62, side: T.DoubleSide,
      depthWrite: true
    });
    const wireMat = new T.MeshBasicMaterial({
      color: TEAL, wireframe: true, transparent: true, opacity: 0.34,
      side: T.DoubleSide, depthWrite: false
    });
    const solid = new T.Mesh(geo, solidMat);
    const wire = new T.Mesh(geo, wireMat);
    solid.position.copy(pos);
    wire.position.copy(pos);
    parent.add(solid);
    parent.add(wire);
    return solid;
  }

  function addEllipsoid(parent, radius, sx, sy, sz, pos, rotZ) {
    const geo = new T.SphereGeometry(radius, 18, 14);
    geo.scale(sx, sy, sz);
    if (rotZ) geo.rotateZ(rotZ);
    const solid = new T.Mesh(geo, new T.MeshPhongMaterial({
      color: 0x0d2b27, emissive: 0x04120f, shininess: 24,
      transparent: true, opacity: 0.62, side: T.DoubleSide
    }));
    const wire = new T.Mesh(geo, new T.MeshBasicMaterial({
      color: TEAL, wireframe: true, transparent: true, opacity: 0.34,
      side: T.DoubleSide, depthWrite: false
    }));
    solid.position.copy(pos); wire.position.copy(pos);
    parent.add(solid); parent.add(wire);
  }

  function buildBody(parent, g) {
    // 躯干
    addBodyPart(parent, lathePoints(g, torsoPts(g), 20), new T.Vector3(0, 0, 0));
    // 双腿（左右各一条旋转体，中心偏移到髋部两侧）
    const legOff = g.hipW * 0.46 / U;
    const legGeoPts = lathePoints(g, legPts(g), 12);
    addBodyPart(parent, legGeoPts, new T.Vector3(-legOff, 0, 0));
    addBodyPart(parent, legGeoPts, new T.Vector3(legOff, 0, 0));
    // 手臂：斜向锥台。几何以自身中心建模，再整体平移到肩-髋之间的高度
    const armTop = g.shoulderY + 4;
    const armBot = g.hipY + g.Hpx * 0.06;
    const armH = (armBot - armTop) / U;
    const armR = g.k.arm / U;
    const armX = (g.shoulderW - 2) / U + armR * 0.5;
    const armY = g.y3((armTop + armBot) / 2);
    const armPts = [
      new T.Vector2(armR * 0.72, -armH / 2),
      new T.Vector2(armR, 0),
      new T.Vector2(armR * 0.86, armH / 2)
    ];
    addBodyPart(parent, armPts, new T.Vector3(-armX, armY, 0), { rotZ: -0.07 });
    addBodyPart(parent, armPts, new T.Vector3(armX, armY, 0), { rotZ: 0.07 });
    // 手掌：手臂末端小椭球，避免"断臂"
    const handR = armR * 0.85;
    const handY = g.y3(armBot - handR * U * 0.5);
    addEllipsoid(parent, handR, 0.9, 1.25, 0.6, new T.Vector3(-armX, handY, 0));
    addEllipsoid(parent, handR, 0.9, 1.25, 0.6, new T.Vector3(armX, handY, 0));
    // 头与颈：颈从肩线顶面上方短距离伸出，头部下沿嵌入颈顶
    const headR = g.headHW / U;
    const headCy2 = g.shoulderY - headR * U * 1.95; // 头中心：露出适度颈部
    const headCy = g.y3(headCy2);
    addEllipsoid(parent, headR, 0.94, 1.15, 0.92, new T.Vector3(0, headCy, 0));
    // 颈：从肩顶延伸到头部下沿，加粗以承接头部不留缝
    const neckTopY2 = headCy2 + headR * U * 0.92; // 伸入头部下沿内部
    const neckBotY2 = g.shoulderY + g.Hpx * 0.01; // 肩顶稍下方，插入躯干
    const neckH = Math.max(0.08, (neckTopY2 - neckBotY2) / U);
    const neckCy = g.y3((neckTopY2 + neckBotY2) / 2);
    const neckGeo = new T.CylinderGeometry(g.neckHW / U * 1.25, g.neckHW / U * 1.45, neckH, 18, 5);
    const neck = new T.Mesh(neckGeo, new T.MeshPhongMaterial({
      color: 0x0d2b27, emissive: 0x04120f, transparent: true, opacity: 0.62, side: T.DoubleSide
    }));
    neck.position.y = neckCy;
    parent.add(neck);
    const neckWire = new T.Mesh(neckGeo, new T.MeshBasicMaterial({
      color: TEAL, wireframe: true, transparent: true, opacity: 0.34, depthWrite: false
    }));
    neckWire.position.y = neckCy;
    parent.add(neckWire);
    // 脚：明显前移的椭球，脚尖朝前（+z），正面也能看到脚型
    const footR = g.ankleW / U;
    const footY = g.y3(g.footY2 - footR * U * 0.62);
    const footLen = footR * 3.4;
    addEllipsoid(parent, footR * 2.0, 0.85, 0.72, 2.4,
      new T.Vector3(-legOff, footY, footLen * 0.5));
    addEllipsoid(parent, footR * 2.0, 0.85, 0.72, 2.4,
      new T.Vector3(legOff, footY, footLen * 0.5));
  }

  /* -------- 衣物：平面图作为纹理包裹到身体曲面 -------- */
  function buildGarment(parent, g, item) {
    const cat = item.category || '';
    let pts = null, inflate = 1.06, xOff = 0, seg = 22;
    if (TOP_CATS.indexOf(cat) > -1) pts = upperTorsoPts(g);
    else if (COAT_CATS.indexOf(cat) > -1) { pts = torsoPts(g); inflate = 1.09; }
    else if (DRESS_CATS.indexOf(cat) > -1) { pts = dressPts(g); inflate = 1.04; }
    else if (BOTTOM_CATS.indexOf(cat) > -1) { pts = legPts(g); inflate = 1.08; seg = 16; }
    else if (SHOE_CATS.indexOf(cat) > -1) {
      // 鞋：小椭球贴纹理，左右各一只
      const src = item._img || item.flatImage || '';
      const footR = g.ankleW / U * 1.7;
      const legOff = g.hipW * 0.46 / U;
      [-1, 1].forEach(function (side) {
        const geo = new T.SphereGeometry(footR, 14, 10);
        geo.scale(0.9, 0.55, 1.7);
        applyTexture(geo, src, new T.Vector3(side * legOff, g.y3(g.footY2 - 8), footR * 0.9), parent, '鞋履');
      });
      return;
    } else return; // 配饰沿用 SVG 示意，不在 3D 中重复

    const src = item._img || item.flatImage || '';
    if (BOTTOM_CATS.indexOf(cat) > -1) {
      const legOff = g.hipW * 0.46 / U;
      [-1, 1].forEach(function (side) {
        const geo = new T.LatheGeometry(lathePoints(g, pts, 12, inflate), seg);
        applyTexture(geo, src, new T.Vector3(side * legOff, 0, 0), parent, cat);
      });
    } else {
      const geo = new T.LatheGeometry(lathePoints(g, pts, 13, inflate), seg);
      applyTexture(geo, src, new T.Vector3(0, 0, 0), parent, cat);
    }
  }

  // 布料基础色板（按类别给一个和谐的默认色）
  const FABRIC_COLORS = {
    '上衣': 0xc7d8d2, '外套': 0x9db5ae, '连衣裙': 0xd8c9c0,
    '下装': 0x93a9a4, '鞋履': 0x6f7f7a
  };
  function fabricColor(cat) { return FABRIC_COLORS[cat] != null ? FABRIC_COLORS[cat] : 0xb8ccc5; }

  // 从图片提取主色调：用 canvas 采样缩小图，取平均色并提亮到织物观感。
  // 不再把整张照片贴到圆柱上（必然扭曲），只取其颜色信息。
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
          // 跳过接近纯白/纯黑的背景像素
          const lum = (d[i] + d[i + 1] + d[i + 2]) / 3;
          if (lum > 245 || lum < 12) continue;
          r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
        }
        if (n < 10) { cb(fallback); return; }
        r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
        // 向青绿织物色调靠拢，保证与线框人台同一美学体系
        r = Math.round(r * 0.55 + 0x8f * 0.45);
        g = Math.round(g * 0.55 + 0xb9 * 0.45);
        b = Math.round(b * 0.55 + 0xad * 0.45);
        cb((r << 16) | (g << 8) | b);
      } catch (e) { cb(fallback); }
    };
    img.onerror = function () { cb(fallback); };
    img.src = src;
  }

  function applyTexture(geo, src, pos, parent, cat) {
    const fallback = fabricColor(cat);
    const mat = new T.MeshPhongMaterial({
      color: fallback, shininess: 10, transparent: true, opacity: 0.72,
      side: T.DoubleSide, depthWrite: true
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.position.copy(pos);
    parent.add(mesh);
    // 叠加一层稀疏线框，与人体线框呼应，强化"扫描试衣"感
    const wire = new T.Mesh(geo, new T.MeshBasicMaterial({
      color: TEAL, wireframe: true, transparent: true, opacity: 0.22, depthWrite: false
    }));
    wire.position.copy(pos);
    parent.add(wire);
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
    // 相机距离要能装下完整人台（约 6.2 单位高 × 1.12 缩放），留足上下边距
    camera.position.set(0, 3.1, 11.2);

    scene.add(new T.AmbientLight(0x9fd9cc, 0.75));
    const key = new T.DirectionalLight(0xffffff, 0.5);
    key.position.set(3, 6, 5);
    scene.add(key);
    const glow = new T.PointLight(TEAL, 0.7, 20);
    glow.position.set(0, 3, 4);
    scene.add(glow);

    // 地面网格 + 发光底座（不随人台旋转）
    const grid = new T.GridHelper(14, 28, 0x2f7d6b, 0x1b3b36);
    grid.position.y = -0.02;
    scene.add(grid);
    const baseMat = new T.MeshBasicMaterial({ color: TEAL, transparent: true, opacity: 0.16, side: T.DoubleSide });
    const base = new T.Mesh(new T.CircleGeometry(1.5, 48), baseMat);
    base.rotation.x = -Math.PI / 2;
    base.position.y = -0.015;
    scene.add(base);
    const ring = new T.Mesh(new T.RingGeometry(1.2, 1.24, 64), new T.MeshBasicMaterial({
      color: TEAL, transparent: true, opacity: 0.5, side: T.DoubleSide
    }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.01;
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
      // 身体几何 y 在 [0, totalH]；下移到以身体中心为 0，由 root 上移抵消。
      // 这样 root 的局部原点正好是身体中心，rotation.y 绕中心旋转不偏移。
      const c = g.centerY;
      bodyGroup.position.y = -c;
      clothGroup.position.y = -c;
      root.position.y = c;
      camera.position.y = c;
      camera.lookAt(0, c, 0);
    }
    function rebuildBody() {
      disposeGroup(bodyGroup);
      buildBody(bodyGroup, g);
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

    // 鼠标拖拽旋转（保留外部设置的初始角度）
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
        rebuildBody();
        rebuildClothes(list);
        applyTransform();
      },
      setProfile: function (p) { g = geom(p); rebuildBody(); rebuildClothes(items); applyTransform(); },
      setItems: function (list) { items = list; rebuildClothes(list); },
      setAngle: function (deg) { angle = deg; applyTransform(); },
      getAngle: function () { return angle; },
      setScale: function (s) { scale = s; applyTransform(); },
      getScale: function () { return scale; },
      setClothesVisible: function (b) { clothesVisible = !!b; rebuildClothes(items); },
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
