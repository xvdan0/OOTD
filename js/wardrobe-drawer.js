/* =============================================================
 * wardrobe-drawer.js — 全站「我的衣柜」右侧抽屉
 * 点击导航里的衣柜入口，从右侧滑出面板并懒加载 wardrobe.html?embed=1
 * 未登录时 iframe 内展示只读演示数据，登录后自动显示真实衣柜
 * 独立脚本，不依赖 app.js / cloud.js
 * ============================================================= */
(function () {
  'use strict';

  var DRAWER_ID = 'wardrobe-drawer';
  var loaded = false;
  var lastFocus = null;
  var pendingFocus = ''; // 需要在 iframe 内定位的目标（如 ai）

  function create() {
    if (document.getElementById(DRAWER_ID)) return;

    var root = document.createElement('div');
    root.className = 'wd-drawer';
    root.id = DRAWER_ID;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '我的衣柜');
    root.setAttribute('aria-hidden', 'true');

    var backdrop = document.createElement('div');
    backdrop.className = 'wd-backdrop';
    backdrop.setAttribute('data-wd-close', '');

    var panel = document.createElement('div');
    panel.className = 'wd-panel';
    panel.innerHTML =
      '<header class="wd-head">' +
        '<div class="wd-head-text">' +
          '<span class="eyebrow">MY WARDROBE</span>' +
          '<strong>我的衣柜 · 搭配库</strong>' +
        '</div>' +
        '<div class="wd-head-actions">' +
          '<a class="wd-head-link" href="wardrobe.html" target="_blank" rel="noopener" title="在新页面打开">新页面打开</a>' +
          '<button type="button" class="wd-close" data-wd-close aria-label="关闭衣柜面板">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>' +
          '</button>' +
        '</div>' +
      '</header>' +
      '<div class="wd-body">' +
        '<div class="wd-loading">正在打开你的衣柜…</div>' +
      '</div>';

    root.appendChild(backdrop);
    root.appendChild(panel);
    document.body.appendChild(root);

    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-wd-close]')) close();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && root.classList.contains('open')) close();
    });
  }

  function load() {
    if (loaded) return;
    loaded = true;
    var body = document.querySelector('#' + DRAWER_ID + ' .wd-body');
    if (!body) return;
    var frame = document.createElement('iframe');
    frame.className = 'wd-frame';
    frame.title = '我的衣柜';
    frame.src = 'wardrobe.html?embed=1' + (pendingFocus ? '&focus=' + encodeURIComponent(pendingFocus) : '');
    frame.setAttribute('allow', 'clipboard-write');
    frame.onload = function () { body.classList.add('loaded'); };
    body.innerHTML = '';
    body.appendChild(frame);
  }

  function open(e, focus) {
    if (e) e.preventDefault();
    pendingFocus = focus || '';
    create();
    var root = document.getElementById(DRAWER_ID);
    if (!root) return;
    lastFocus = document.activeElement;
    load();
    root.classList.add('open');
    root.setAttribute('aria-hidden', 'false');
    document.body.classList.add('wd-open');
    var closeBtn = root.querySelector('.wd-close');
    if (closeBtn) setTimeout(function () { closeBtn.focus(); }, 60);
  }

  function close() {
    var root = document.getElementById(DRAWER_ID);
    if (!root || !root.classList.contains('open')) return;
    root.classList.remove('open');
    root.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('wd-open');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function init() {
    // 已经在衣柜页内（含嵌入态）不再拦截，避免套娃
    var page = (document.body && document.body.getAttribute('data-page')) || '';
    if (page === 'wardrobe') return;
    document.addEventListener('click', function (e) {
      var link = e.target.closest('a[href*="wardrobe.html"]');
      if (!link) return;
      // 抽屉内部的「新页面打开」不拦截
      if (link.closest('#' + DRAWER_ID) || link.target === '_blank') return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      var focus = '';
      var m = String(link.getAttribute('href') || '').match(/[?&]focus=([^&]+)/);
      if (m) focus = decodeURIComponent(m[1]);
      open(e, focus);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
