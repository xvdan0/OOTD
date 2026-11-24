/* =============================================================
 * 登录 / 注册 — 手机号验证码
 * 时序：获取验证码(sendPhoneCode) → 提交(verifyPhoneCode)
 * challenge 保存在模块状态中，提交阶段绝不重新发送验证码
 * ============================================================= */
(function (global) {
  'use strict';

  const Cloud = global.OOTDCloud;
  if (!Cloud) { console.error('云服务封装未加载'); return; }

  const $ = function (s) { return document.querySelector(s); };
  let pendingChallenge = null; // { phone, verificationId, isExistingUser }
  let countdownTimer = null;

  function setError(sel, text) {
    const el = $(sel);
    if (el) el.textContent = text || '';
  }
  function toast(msg) {
    if (global.OOTDApp) global.OOTDApp.toast(msg);
    else alert(msg);
  }

  /* ---------- 已登录视图 ---------- */
  function showSignedIn(user) {
    const form = $('#login-form');
    const view = $('#auth-signed-in');
    if (form) form.style.display = 'none';
    if (view) view.style.display = 'block';
    const name = $('#signed-name');
    if (name) name.textContent = user && user.name ? user.name : '穿搭爱好者';
    const av = $('#signed-avatar');
    if (av && user && user.avatarUrl) {
      av.innerHTML = '';
      const im = document.createElement('img');
      im.src = user.avatarUrl; im.alt = '';
      im.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
      av.appendChild(im);
    }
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

  /* ---------- 获取验证码 ---------- */
  async function onSendCode() {
    const phone = $('#phone').value.trim();
    setError('#phone-error', '');
    setError('#code-error', '');
    const btn = $('#send-code');

    const res = await Cloud.sendPhoneCode(phone);
    if (!res.ok) {
      setError('#phone-error', res.error);
      return;
    }
    pendingChallenge = res.challenge;
    btn.textContent = '已发送';
    startCountdown(btn, 60);
    const hint = $('#code-sent-hint');
    if (hint) hint.style.display = 'block';
    toast('验证码已发送');
  }

  /* ---------- 登录 / 注册 ---------- */
  async function onSubmit(e) {
    e.preventDefault();
    const phone = $('#phone').value.trim();
    const code = $('#code').value.trim();
    setError('#phone-error', '');
    setError('#code-error', '');

    // 接收人变更或未获取验证码：本地提示，不发任何请求
    if (!Cloud.validPhone(phone)) {
      setError('#phone-error', '请输入正确的 11 位手机号');
      return;
    }
    if (!pendingChallenge || pendingChallenge.phone !== phone) {
      setError('#code-error', '请先获取当前手机号的验证码');
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setError('#code-error', '请输入 6 位数字验证码');
      return;
    }

    const btn = $('#submit-login');
    btn.disabled = true;
    btn.textContent = '登录中…';
    const res = await Cloud.verifyPhoneCode(pendingChallenge, code);
    btn.disabled = false;
    btn.textContent = '登录 / 注册';

    if (!res.ok) {
      setError('#code-error', res.error); // 验证码错误：复用原 challenge，不重新发送
      return;
    }
    pendingChallenge = null;
    showSignedIn(res.user);
    toast('登录成功');

    // 登录成功后回到来源页（如从发布页跳来）
    const back = new URLSearchParams(location.search).get('back');
    if (back && /^[^/]/.test(back)) {
      setTimeout(function () { location.href = back; }, 800);
    }
  }

  /* ---------- 退出 ---------- */
  async function onSignOut() {
    const res = await Cloud.signOut();
    if (!res.ok) { toast(res.error); return; }
    location.reload();
  }

  /* ---------- 启动 ---------- */
  async function boot() {
    const sendBtn = $('#send-code');
    if (sendBtn) sendBtn.addEventListener('click', onSendCode);
    const form = $('#login-form');
    if (form) form.addEventListener('submit', onSubmit);
    const so = $('#signout-btn');
    if (so) so.addEventListener('click', onSignOut);
    const phoneInput = $('#phone');
    if (phoneInput) phoneInput.addEventListener('input', function () { setError('#phone-error', ''); });

    // 已登录则直接显示登录态
    const { user } = await Cloud.getSession();
    if (user) showSignedIn(user);

    const year = $('#year');
    if (year) year.textContent = new Date().getFullYear();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
