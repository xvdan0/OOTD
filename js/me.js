/* =============================================================
 * 我的穿搭库 — Auth gate + 个人穿搭管理
 * 未登录显示引导；登录后仅能操作自己的行（RLS 兜底）
 * ============================================================= */
(function (global) {
  'use strict';

  const Cloud = global.OOTDCloud;
  if (!Cloud) { console.error('云服务封装未加载'); return; }

  const $ = function (s) { return document.querySelector(s); };
  const esc = global.OOTDApp ? global.OOTDApp.esc : function (s) { return String(s == null ? '' : s); };
  function toast(m) { if (global.OOTDApp) global.OOTDApp.toast(m); else alert(m); }

  let currentRows = [];

  function cardHTML(row) {
    const isPublic = row.visibility !== 'private';
    const safeFallback = 'this.onerror=null;this.src="data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="260"><rect width="100%" height="100%" fill="#eeece7"/></svg>') + '"';
    const img = row.image_url
      ? '<img class="manage-thumb" src="' + esc(row.image_url) + '" alt="' + esc(row.title) + '" onerror="' + safeFallback + '">'
      : '<div class="manage-thumb"></div>';
    const items = Array.isArray(row.items) ? row.items : [];
    return '<article class="manage-card" data-id="' + row.id + '">' +
      img +
      '<div class="manage-body">' +
        '<div class="manage-info">' + esc(row.style || '未分类') + ' · ' + esc(row.occasion || '日常') + ' · ' + esc(row.season || '') + (row.city ? ' · ' + esc(row.city) : '') + '</div>' +
        '<div class="manage-title">' + esc(row.title) + '</div>' +
        '<div class="manage-info">' + items.length + ' 件单品 · ' + esc(new Date(row.created_at).toLocaleDateString('zh-CN')) + '</div>' +
        '<div class="manage-actions">' +
          '<button class="visibility-toggle ' + (isPublic ? 'public' : 'private') + '" data-action="toggle-vis" data-id="' + row.id + '" data-current="' + (isPublic ? 'public' : 'private') + '">' +
            (isPublic ? '● 公开中' : '○ 已隐藏') +
          '</button>' +
          (isPublic ? '<a class="btn btn-sm btn-outline" href="explore.html">查看</a>' : '') +
          '<button class="btn btn-sm btn-outline" data-action="delete-look" data-id="' + row.id + '">删除</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  async function refresh() {
    const res = await Cloud.listMyLooks();
    if (res.error) { toast(res.error); return; }
    currentRows = res.rows;
    const list = $('#manage-list');
    if (list) {
      list.innerHTML = currentRows.length
        ? currentRows.map(cardHTML).join('')
        : '<div class="empty"><h3 class="h3">还没有穿搭</h3><p>去发布第一套 OOTD 吧</p><a href="share.html" class="btn">发布穿搭</a></div>';
    }
    const count = $('#profile-count');
    if (count) {
      const pub = currentRows.filter(function (r) { return r.visibility !== 'private'; }).length;
      count.textContent = '共 ' + currentRows.length + ' 套穿搭 · ' + pub + ' 套公开';
    }
  }

  async function toggleVis(btn) {
    const id = Number(btn.dataset.id);
    const current = btn.dataset.current;
    const next = current === 'public' ? 'private' : 'public';
    btn.disabled = true;
    const res = await Cloud.setVisibility(id, next);
    btn.disabled = false;
    if (!res.ok) { toast(res.error); return; }
    toast(next === 'public' ? '已设为公开' : '已设为隐藏');
    await refresh();
  }

  async function deleteLook(btn) {
    const id = Number(btn.dataset.id);
    if (!confirm('确定删除这套穿搭吗？此操作不可恢复。')) return;
    btn.disabled = true;
    const res = await Cloud.deleteLook(id);
    btn.disabled = false;
    if (!res.ok) { toast(res.error); return; }
    toast('已删除');
    await refresh();
  }

  async function boot() {
    const year = $('#year');
    if (year) year.textContent = new Date().getFullYear();

    // Auth gate
    const { user, error } = await Cloud.getSession();
    if (error || !user) {
      const guest = $('#guest-view');
      if (guest) guest.style.display = 'block';
      return;
    }

    const member = $('#member-view');
    if (member) member.style.display = 'block';
    const name = $('#profile-name');
    if (name) name.textContent = user.name || '穿搭爱好者';
    const av = $('#profile-avatar');
    if (av && user.avatarUrl) {
      av.innerHTML = '';
      const im = document.createElement('img');
      im.src = user.avatarUrl; im.alt = '';
      im.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
      av.appendChild(im);
    }

    const list = $('#manage-list');
    if (list) {
      list.addEventListener('click', function (e) {
        const t = e.target.closest('[data-action]');
        if (!t) return;
        if (t.dataset.action === 'toggle-vis') toggleVis(t);
        else if (t.dataset.action === 'delete-look') deleteLook(t);
      });
    }
    const so = $('#signout-btn');
    if (so) so.addEventListener('click', async function () {
      const r = await Cloud.signOut();
      if (!r.ok) { toast(r.error); return; }
      location.href = 'index.html';
    });

    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
