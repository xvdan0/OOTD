/* =============================================================
 * OOTD STUDIO — 本地资源层
 * 图片与头像全部本地化，消除对 Unsplash / pravatar / picsum 的外网依赖。
 * 断网、弱网、课堂演示均可稳定显示。
 * ============================================================= */
(function (global) {
  'use strict';

  // 空图片兜底：本地 SVG（极简米色底 + OOTD. 字样）
  const PLACEHOLDER =
    'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#f3f0ea"/><stop offset="1" stop-color="#e8e3d9"/>' +
      '</linearGradient></defs>' +
      '<rect width="100%" height="100%" fill="url(#g)"/>' +
      '<text x="50%" y="50%" fill="#b3a99a" font-family="Georgia,serif" font-size="64" ' +
      'letter-spacing="6" text-anchor="middle" dominant-baseline="middle">OOTD.</text>' +
      '</svg>'
    );

  // 柔和的头像底色（按 seed 稳定取色），与站点米金色调一致
  const AVATAR_COLORS = [
    ['#EDE6DA', '#9A7B4F'], ['#E4EAE6', '#5C7D6B'], ['#EAE4EA', '#806A8C'],
    ['#E9E6E0', '#7A6A55'], ['#E6EAF0', '#5F7391'], ['#F0E7E4', '#9C6E60'],
    ['#E4EEE9', '#4F8570'], ['#EFE9DC', '#8E7448']
  ];

  function hash(str) {
    let h = 0;
    str = String(str == null ? '' : str);
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  // 本地 SVG 首字母头像：无需网络，风格统一
  function avatarFor(seed) {
    const pair = AVATAR_COLORS[hash(seed) % AVATAR_COLORS.length];
    const name = String(seed == null || seed === '' ? 'O' : seed).trim();
    let initial = name.charAt(0).toUpperCase();
    // 中文取首字，英文取首字母
    try { initial = Array.from(name)[0].toUpperCase(); } catch (e) { /* noop */ }
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">' +
      '<rect width="100" height="100" fill="' + pair[0] + '"/>' +
      '<text x="50" y="50" fill="' + pair[1] + '" font-family="Georgia,serif" font-size="44" ' +
      'font-weight="600" text-anchor="middle" dominant-baseline="central">' +
      initial.replace(/[<>&"']/g, '') + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  // 本地图片路径（全部已下载到 images/unsplash/）
  function localImage(id) {
    return 'images/unsplash/' + id + '.jpg';
  }

  // 图片加载失败兜底：先换本地占位图，绝不请求外网
  function imgFallback(el) {
    if (!el || el.dataset.fallbackDone) return;
    el.dataset.fallbackDone = '1';
    el.onerror = null;
    el.src = PLACEHOLDER;
  }

  const api = {
    PLACEHOLDER: PLACEHOLDER,
    avatarFor: avatarFor,
    localImage: localImage,
    imgFallback: imgFallback
  };
  global.OOTDAssets = api;
  // 兼容旧调用
  global.imgFallback = imgFallback;
})(typeof window !== 'undefined' ? window : globalThis);
