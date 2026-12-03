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

  function torsoPts(g) {
    return [
      [g.neckY, g.neckHW || 15],
      [g.shoulderY - 6, g.shoulderW * 0.82],
      [g.shoulderY, g.shoulderW],
      [g.bustY, g.bustW],
      [g.waistY, g.waistW],
      [g.hipY, g.hipW],
      [g.crotchY, g.hipW * 0.9]
    ];
  }
  function upperTorsoPts(g) {
    return [
      [g.neckY, 15],
      [g.shoulderY - 6, g.shoulderW * 0.82],
      [g.shoulderY, g.shoulderW],
      [g.bustY, g.bustW * 1.02],
      [g.waistY + g.Hpx * 0.03, g.waistW * 1.04]
    ];
  }
  function legPts(g) {
    return [
      [g.crotchY + g.Hpx * 0.02, g.hipW * 0.34],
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
    const geo = new T.LatheGeometry(points, opts.segments || 22);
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
    addBodyPart(parent, lathePoints(g, torsoPts(g), 13), new T.Vector3(0, 0, 0));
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
    // 头与颈
    const headY2 = g.top + (g.neckY - g.top) * 0.44;
    addEllipsoid(parent, g.headHW / U, 1, 1.25, 0.95,
      new T.Vector3(0, g.y3(headY2), 0));
    const neckGeo = new T.CylinderGeometry(g.neckHW / U, g.neckHW * 1.1 / U, 16 / U, 16, 4);
    const neck = new T.Mesh(neckGeo, new T.MeshPhongMaterial({
      color: 0x0d2b27, emissive: 0x04120f, transparent: true, opacity: 0.62, side: T.DoubleSide
    }));
    neck.position.y = g.y3(g.neckY + 8);
    parent.add(neck);
    const neckWire = new T.Mesh(neckGeo, new T.MeshBasicMaterial({
      color: TEAL, wireframe: true, transparent: true, opacity: 0.34, depthWrite: false
    }));
    neckWire.position.y = neck.position.y;
    parent.add(neckWire);
    // 脚
    const footR = g.ankleW / U;
    const footY = g.y3(g.footY2 - footR * U * 0.5);
    addEllipsoid(parent, footR * 1.6, 0.85, 0.5, 1.7,
      new T.Vector3(-legOff, footY, footR * 0.9));
    addEllipsoid(parent, footR * 1.6, 0.85, 0.5, 1.7,
      new T.Vector3(legOff, footY, footR * 0.9));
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
        applyTexture(geo, src, new T.Vector3(side * legOff, g.y3(g.footY2 - 8), footR * 0.9), parent);
      });
      return;
    } else return; // 配饰沿用 SVG 示意，不在 3D 中重复

    const src = item._img || item.flatImage || '';
    if (BOTTOM_CATS.indexOf(cat) > -1) {
      const legOff = g.hipW * 0.46 / U;
      [-1, 1].forEach(function (side) {
        const geo = new T.LatheGeometry(lathePoints(g, pts, 12, inflate), seg);
        applyTexture(geo, src, new T.Vector3(side * legOff, 0, 0), parent);
      });
    } else {
      const geo = new T.LatheGeometry(lathePoints(g, pts, 13, inflate), seg);
      applyTexture(geo, src, new T.Vector3(0, 0, 0), parent);
    }
  }

  function applyTexture(geo, src, pos, parent) {
    const mat = new T.MeshPhongMaterial({
      color: 0xb9d9cf, shininess: 12, transparent: true, opacity: 0.9,
      side: T.DoubleSide, depthWrite: true
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.position.copy(pos);
    parent.add(mesh);
    if (src) {
      const loader = new T.TextureLoader();
      loader.setCrossOrigin('anonymous');
      loader.load(src, function (tex) {
        tex.wrapS = T.RepeatWrapping;
        tex.repeat.set(1, 1);
        tex.needsUpdate = true;
        mat.map = tex;
        mat.color.setHex(0xffffff);
        mat.needsUpdate = true;
      }, undefined, function () { /* 加载失败保留纯色布料 */ });
    }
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
