/* =============================================================
 * 账号注销 — 二次确认弹窗 + 应用层销户
 * 说明：云服务不提供删除认证账号本身的接口，注销会清除该账号
 * 在所有业务表中的数据并退出登录；本机演示数据一并清除，不可恢复。
 * 页面只需引入本脚本，并在任意位置放一个 [data-action="delete-account"] 按钮。
 * ============================================================= */
(function (global) {
  'use strict';

  const $ = function (s, root) { return (root || document).querySelector(s); };
  let modal = null;

  function buildModal() {
    if (modal) return modal;
    const wrap = document.createElement('div');
    wrap.className = 'modal account-delete-modal';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML =
      '<div class="modal-backdrop" data-ad-close></div>' +
      '<div class="modal-panel" style="grid-template-columns:1fr;max-width:520px">' +
      '  <button type="button" class="modal-close" data-ad-close aria-label="关闭">×</button>' +
      '  <div class="modal-info">' +
      '    <span class="eyebrow" style="color:#c0554a">DANGER ZONE</span>' +
      '    <h3 class="h3" style="margin:10px 0 14px">注销账号</h3>' +
      '    <div class="ad-warning">' +
      '      <strong>此操作不可恢复。</strong>注销后，你的账号数据将被永久清除，无法找回。' +
      '    </div>' +
      '    <p class="ad-scope-title">将删除以下内容：</p>' +
      '    <ul class="ad-scope">' +
      '      <li>个人资料、发布的穿搭与公开/隐藏设置</li>' +
      '      <li>我的衣柜、搭配库、关注与自建标签</li>' +
      '      <li>入驻的店铺、上架商品、店铺活动与订单</li>' +
      '      <li>购物车、VIP 状态及本机保存的演示数据</li>' +
      '    </ul>' +
      '    <div class="field" style="margin-bottom:18px">' +
      '      <label for="ad-confirm-input">请输入 <b style="color:#c0554a">注销</b> 两个字以确认</label>' +
      '      <input id="ad-confirm-input" type="text" placeholder="注销" autocomplete="off" maxlength="4">' +
      '    </div>' +
      '    <div class="ad-actions">' +
      '      <button type="button" class="btn btn-outline" data-ad-close>取消</button>' +
      '      <button type="button" class="btn ad-confirm-btn" id="ad-confirm-btn" disabled>确认注销</button>' +
      '    </div>' +
      '    <p class="ad-footnote">注销即表示你已了解并同意上述数据清除说明。</p>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(wrap);
    modal = wrap;

    const input = $('#ad-confirm-input', wrap);
    const confirmBtn = $('#ad-confirm-btn', wrap);
    input.addEventListener('input', function () {
      confirmBtn.disabled = input.value.trim() !== '注销';
    });
    $$closeBindings(wrap);
    confirmBtn.addEventListener('click', doDelete);
    return wrap;
  }

  function $$closeBindings(wrap) {
    Array.prototype.forEach.call(wrap.querySelectorAll('[data-ad-close]'), function (el) {
      el.addEventListener('click', closeModal);
    });
  }

  function openModal() {
    const m = buildModal();
    m.classList.add('open');
    const input = $('#ad-confirm-input', m);
    const confirmBtn = $('#ad-confirm-btn', m);
    if (input) { input.value = ''; }
    if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.textContent = '确认注销'; }
    setTimeout(function () { if (input) input.focus(); }, 50);
  }

  function closeModal() {
    if (modal) modal.classList.remove('open');
  }

  function toast(msg, type) {
    if (global.OOTDApp && typeof global.OOTDApp.toast === 'function') {
      return global.OOTDApp.toast(msg, type);
    }
    const box = document.createElement('div');
    box.className = 'shop-toast' + (type === 'error' ? ' is-error' : '');
    box.textContent = msg;
    document.body.appendChild(box);
    setTimeout(function () { box.classList.add('show'); }, 20);
    setTimeout(function () { box.remove(); }, 2600);
  }

  function showSuccess(msg) {
    if (!modal) return;
    const panel = $('.modal-panel', modal);
    if (panel) {
      panel.innerHTML =
        '<div class="modal-info" style="text-align:center;padding:56px 32px">' +
        '  <div class="success-mark" style="margin:0 auto 20px">✓</div>' +
        '  <h3 class="h3" style="margin:0 0 12px">账号已注销</h3>' +
        '  <p class="lead" style="font-size:14px">' + esc(msg) + '</p>' +
        '  <p class="tiny" style="margin-top:24px">即将返回首页…</p>' +
        '</div>';
    }
    setTimeout(function () { global.location.href = 'index.html'; }, 2400);
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  async function doDelete() {
    const Cloud = global.OOTDCloud;
    const Data = global.OOTDData;
    const btn = $('#ad-confirm-btn', modal);
    if (btn) { btn.disabled = true; btn.textContent = '正在注销…'; }

    let note = '';
    try {
      // 云端：登录用户走应用层销户；未登录仅清本地演示数据
      if (Cloud && Cloud.deleteAccount) {
        const session = await Cloud.getSession();
        if (session && session.user) {
          const res = await Cloud.deleteAccount();
          if (!res.ok) { toast(res.error || '注销失败，请重试', 'error'); if (btn) { btn.disabled = false; btn.textContent = '确认注销'; } return; }
          const failed = res.failures && res.failures.length;
          note = failed ? ('云端部分数据清理未完成（' + res.failures.join('、') + '），其余已清除。') : '你的数据已从云端与本机清除。';
        } else {
          note = '本机演示数据已清除。';
        }
      }
      // 本地：无条件清除演示数据
      if (Data && Data.clearAllLocalData) Data.clearAllLocalData();
      if (Data && Data.clearMerchantSession) Data.clearMerchantSession();
    } catch (e) {
      if (Data && Data.clearAllLocalData) Data.clearAllLocalData();
      note = '账号已在本地注销。';
    }
    showSuccess(note || '你的数据已清除。');
  }

  // 全局委托：任意 [data-action="delete-account"] 按钮均可触发
  document.addEventListener('click', function (e) {
    const el = e.target.closest('[data-action="delete-account"]');
    if (el) { e.preventDefault(); openModal(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modal && modal.classList.contains('open')) closeModal();
  });

  global.OOTDAccountDelete = { open: openModal, close: closeModal };
})(window);
