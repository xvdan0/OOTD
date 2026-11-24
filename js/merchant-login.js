/* =============================================================
 * 商家登录 — 复用手机号验证码，登录后识别商家身份并进入商家中心
 * 与个人账号共用同一手机号；未入驻也能进入商家中心完成入驻
 * ============================================================= */
(function (global) {
  'use strict';

  const Cloud = global.OOTDCloud;
  const Data = global.OOTDData;
  const $ = function (s) { return document.querySelector(s); };
  let pendingChallenge = null;
  let countdownTimer = null;

  function setError(sel, text) {
    const el = $(sel);
    if (el) el.textContent = text || '';
  }
  function toast(msg) {
    if (global.OOTDApp) global.OOTDApp.toast(msg);
    else alert(msg);
  }
  function startCountdown(btn, seconds) {
    let left = seconds;
    btn.disabled = true;
    clearInterval(countdownTimer);
    countdownTimer = setInterval(function () {
      btn.textContent = left + ' 秒后重发';
      left -= 1;
      if (left <= 0) {
        clearInterval(countdownTimer);
        btn.disabled = false;
        btn.textContent = '重新获取';
      }
    }, 1000);
  }

  function showSignedIn(user) {
    const form = $('#merchant-login-form');
    const view = $('#merchant-signed-in');
    if (form) form.style.display = 'none';
    if (view) view.style.display = 'block';
    const name = $('#merchant-signed-name');
    if (name) name.textContent = (user && user.name ? user.name : '商家') + '，欢迎回来';
    const av = $('#merchant-signed-avatar');
    if (av && user && user.avatarUrl) {
      av.innerHTML = '';
      const im = document.createElement('img');
      im.src = user.avatarUrl; im.alt = '';
      im.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
      av.appendChild(im);
    }
    // 记住商家会话，商家中心据此显示登录态
    if (Data) Data.setMerchantSession({ userId: user && user.id, name: user && user.name || '商家', at: Date.now() });
  }

  async function onSendCode() {
    const phone = $('#merchant-phone').value.trim();
    setError('#merchant-phone-error', '');
    setError('#merchant-code-error', '');
    if (!Cloud) { toast('云服务未加载'); return; }
    const res = await Cloud.sendPhoneCode(phone);
    if (!res.ok) { setError('#merchant-phone-error', res.error); return; }
    pendingChallenge = res.challenge;
    const btn = $('#merchant-send-code');
    btn.textContent = '已发送';
    startCountdown(btn, 60);
    const hint = $('#merchant-code-sent-hint');
    if (hint) hint.style.display = 'block';
    toast('验证码已发送');
  }

  async function onSubmit(e) {
    e.preventDefault();
    const phone = $('#merchant-phone').value.trim();
    const code = $('#merchant-code').value.trim();
    setError('#merchant-phone-error', '');
    setError('#merchant-code-error', '');
    if (!Cloud) { toast('云服务未加载'); return; }
    if (!Cloud.validPhone(phone)) { setError('#merchant-phone-error', '请输入正确的 11 位手机号'); return; }
    if (!pendingChallenge || pendingChallenge.phone !== phone) {
      setError('#merchant-code-error', '请先获取当前手机号的验证码'); return;
    }
    if (!/^\d{6}$/.test(code)) { setError('#merchant-code-error', '请输入 6 位数字验证码'); return; }

    const btn = $('#merchant-submit-login');
    btn.disabled = true; btn.textContent = '登录中…';
    const res = await Cloud.verifyPhoneCode(pendingChallenge, code);
    btn.disabled = false; btn.textContent = '登录 / 入驻';
    if (!res.ok) { setError('#merchant-code-error', res.error); return; }

    pendingChallenge = null;
    showSignedIn(res.user);
    toast('登录成功');
    setTimeout(function () { location.href = 'merchant.html'; }, 700);
  }

  async function onSignOut() {
    if (Cloud) {
      const res = await Cloud.signOut();
      if (!res.ok) { toast(res.error); return; }
    }
    if (Data) Data.clearMerchantSession();
    location.reload();
  }

  async function boot() {
    const sendBtn = $('#merchant-send-code');
    if (sendBtn) sendBtn.addEventListener('click', onSendCode);
    const form = $('#merchant-login-form');
    if (form) form.addEventListener('submit', onSubmit);
    const so = $('#merchant-signout-btn');
    if (so) so.addEventListener('click', onSignOut);
    const phoneInput = $('#merchant-phone');
    if (phoneInput) phoneInput.addEventListener('input', function () { setError('#merchant-phone-error', ''); });

    const year = $('#year');
    if (year) year.textContent = new Date().getFullYear();

    if (Cloud) {
      const { user } = await Cloud.getSession();
      if (user) showSignedIn(user);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
