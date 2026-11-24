/*
 * nav-back.js — 全站「返回上一页」按钮
 * 非首页自动在导航栏 Logo 前注入返回按钮；首页不显示（无上一页意义）。
 * 点击时：站内跳转则 history.back()，直接打开子页则回首页。
 * 独立脚本，不依赖 app.js / cloud.js，登录页与个人中心页同样生效。
 */
(function () {
  'use strict';

  var page = (document.body && document.body.getAttribute('data-page')) || '';
  if (page === 'home') return;

  function goBack() {
    var ref = document.referrer || '';
    // referrer 命中站内页面，且浏览器有历史记录 → 真正返回上一页
    var internal = /(index|explore|share|community|nearby|me|login|wardrobe|shops|shop|cart|merchant|merchant-login)\.html/.test(ref);
    if (internal && window.history.length > 1) {
      window.history.back();
    } else {
      // 直接打开子页 / 无来源 → 回首页
      window.location.href = 'index.html';
    }
  }

  function inject() {
    var inner = document.querySelector('.nav-inner');
    if (!inner || inner.querySelector('.nav-back')) return;
    var logo = inner.querySelector('.logo');

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-back';
    btn.setAttribute('aria-label', '返回上一页');
    btn.title = '返回上一页';
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>' +
      '<span class="nav-back-label">返回</span>';
    btn.addEventListener('click', goBack);

    // 用 nav-leading 包住「返回 + Logo」，维持导航三栏布局
    var leading = document.createElement('div');
    leading.className = 'nav-leading';
    leading.appendChild(btn);
    if (logo && logo.parentNode === inner) {
      inner.insertBefore(leading, logo);
      leading.appendChild(logo);
    } else {
      leading.appendChild(btn);
      inner.insertBefore(leading, inner.firstChild);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject);
  else inject();
})();
