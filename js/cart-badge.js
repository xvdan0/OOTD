/* =============================================================
 * cart-badge.js — 全站购物车角标
 * 只读取 localStorage 中的购物车数量，不依赖云服务；所有页面可引入。
 * ============================================================= */
(function (global) {
  'use strict';

  function update() {
    const Data = global.OOTDData;
    const count = Data && typeof Data.getCartCount === 'function' ? Data.getCartCount() : 0;
    const badges = document.querySelectorAll('[data-cart-badge]');
    Array.prototype.forEach.call(badges, function (el) {
      el.textContent = String(count > 99 ? 99 : count);
      el.classList.toggle('is-empty', count === 0);
    });
  }

  global.addEventListener('ootd:cart-changed', update);
  global.addEventListener('storage', update);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', update);
  else update();
})(window);
