/* =============================================================
 * OOTD STUDIO — 云服务封装层
 * 初始化 WorkBuddy Cloud（CDN 全局 WorkBuddyCloud）
 * 提供：手机号验证码登录/注册、会话管理、个人穿搭库 CRUD
 * 所有配置来自 workbuddy_cloud_service 返回的 publicConfig
 * ============================================================= */
(function (global) {
  'use strict';

  // publicConfig（来自云服务激活返回值，可安全下发到前端）
  const PUBLIC_CONFIG = {
    endpoint: 'https://ootd-studio-31996.app.workbuddy.host',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey: 'wbpk_KE2Y29GDMAmPely3eQqRY7_wf8HeeJUmSF5MT0VJzmVblrhJZCZYA7w'
  };

  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js';

  let cloud = null;

  function getCloud() {
    if (cloud) return cloud;
    if (!global.WorkBuddyCloud || typeof global.WorkBuddyCloud.createWorkBuddyCloud !== 'function') {
      throw new Error('云服务组件未加载，请检查网络后刷新');
    }
    cloud = global.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: PUBLIC_CONFIG.endpoint,
      oauthRelayBaseUrl: PUBLIC_CONFIG.oauthRelayBaseUrl,
      publishableKey: PUBLIC_CONFIG.publishableKey
    });
    return cloud;
  }

  function ok(result) {
    return !result.error;
  }
  function msg(result, fallback) {
    return (result.error && result.error.message) || fallback || '操作失败，请重试';
  }

  /* ---------- 会话 ---------- */
  async function getSession() {
    const c = getCloud();
    const res = await c.auth.getSession();
    if (res.error) return { user: null, error: res.error.message };
    return { user: (res.data && res.data.session && res.data.session.user) || null, error: null };
  }

  async function isSignedIn() {
    const { user } = await getSession();
    return !!user;
  }

  async function signOut() {
    const c = getCloud();
    const res = await c.auth.signOut();
    return { ok: ok(res), error: res.error ? res.error.message : null };
  }

  /* ---------- 账号注销（应用层销户） ----------
   * 云服务 SDK 不提供删除认证账号本身的接口，因此采用应用层销户：
   * 删除当前用户/商家在所有业务表中的数据，再退出登录。
   * RLS 保证每张表只删本人行（商家数据按 owner_id，个人数据按 user_id/owner_id/follower_id）。
   */
  async function deleteAccount() {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const uid = user.id;
    const failures = [];

    // [表名, 过滤字段, 过滤值] —— 全部由 RLS 兜底为「仅本人」
    const targets = [
      ['user_looks', 'owner_id', uid],
      ['profiles', 'user_id', uid],
      ['follows', 'follower_id', uid],
      ['tags', 'creator_id', uid],
      ['wardrobe_items', 'owner_id', uid],
      ['saved_outfits', 'owner_id', uid],
      ['vip_status', 'user_id', uid],
      ['body_profiles', 'user_id', uid],
      ['merchants', 'owner_id', uid],
      ['shop_products', 'owner_id', uid],
      ['shop_activities', 'owner_id', uid],
      ['cart_items', 'user_id', uid],
      ['orders', 'user_id', uid]
    ];
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      try {
        const res = await c.database.from(t[0]).delete().eq(t[1], t[2]);
        if (res.error) failures.push(t[0]);
      } catch (e) { failures.push(t[0]); }
    }

    // 退出登录会话
    try { await c.auth.signOut(); } catch (e) { /* 会话失效也视为注销完成 */ }
    return {
      ok: true,
      cleared: targets.length - failures.length,
      total: targets.length,
      failures: failures
    };
  }

  /* ---------- 手机号验证码 ---------- */
  // 大陆手机号校验：11 位，1 开头
  function validPhone(phone) {
    return /^1\d{10}$/.test(phone);
  }

  // 发送验证码：返回 challenge（保存在调用方），错误直接返回
  async function sendPhoneCode(phone) {
    if (!validPhone(phone)) {
      return { ok: false, error: '请输入正确的 11 位手机号' };
    }
    const c = getCloud();
    const sent = await c.auth.sendOtp({ phone: phone });
    if (!ok(sent)) return { ok: false, error: msg(sent, '验证码发送失败') };
    return {
      ok: true,
      challenge: {
        phone: phone,
        verificationId: sent.data.verificationId,
        isExistingUser: sent.data.isExistingUser
      }
    };
  }

  // 用保存的 challenge + 用户输入的验证码完成登录/注册
  async function verifyPhoneCode(challenge, code) {
    if (!challenge) return { ok: false, error: '请先获取验证码' };
    const c = getCloud();
    const done = await c.auth.verifyOtp({
      phone: challenge.phone,
      verificationId: challenge.verificationId,
      isExistingUser: challenge.isExistingUser,
      token: String(code || '').trim()
    });
    if (!ok(done)) return { ok: false, error: msg(done, '验证码错误或已过期') };
    return { ok: true, user: (done.data && done.data.user) || null };
  }

  /* ---------- 个人穿搭库 CRUD ---------- */
  // 读取当前用户的全部穿搭（公开+隐藏），RLS 保证只返回自己的
  async function listMyLooks() {
    const { user, error } = await getSession();
    if (error || !user) return { rows: [], error: '请先登录' };
    const c = getCloud();
    const res = await c.database
      .from('user_looks')
      .select('*')
      .order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '读取失败') };
    return { rows: res.data || [], error: null };
  }

  // 读取社区公开穿搭（RLS 只放行 visibility=public）
  async function listPublicLooks(limit) {
    const c = getCloud();
    let q = c.database.from('user_looks').select('*').eq('visibility', 'public').order('created_at', { ascending: false });
    if (limit) q = q.limit(limit);
    const res = await q;
    if (!ok(res)) return { rows: [], error: msg(res, '读取失败') };
    return { rows: res.data || [], error: null };
  }

  // 新增穿搭；owner_id 不传，由 DEFAULT auth.uid() 填充
  async function addLook(look) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录后再发布' };
    const c = getCloud();
    const payload = {
      title: look.title,
      image_url: look.image_url || null,
      style: look.style || null,
      occasion: look.occasion || null,
      season: look.season || null,
      city: look.city || null,
      note: look.note || null,
      items: look.items || [],
      tags: look.tags || [],
      visibility: look.visibility === 'private' ? 'private' : 'public',
      owner_name: user.name || null
    };
    const res = await c.database.from('user_looks').insert(payload).select();
    if (!ok(res)) return { ok: false, error: msg(res, '发布失败') };
    const rows = Array.isArray(res.data) ? res.data : [];
    if (rows.length === 0) return { ok: false, error: '发布未成功，请确认已登录' };
    return { ok: true, row: rows[0] };
  }

  // 切换公开/隐藏；.select() 判断是否真正影响行（空数组=RLS 拦截）
  async function setVisibility(id, visibility) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database
      .from('user_looks')
      .update({ visibility: visibility === 'private' ? 'private' : 'public' })
      .eq('id', id)
      .select();
    if (!ok(res)) return { ok: false, error: msg(res, '修改失败') };
    const rows = Array.isArray(res.data) ? res.data : [];
    if (rows.length === 0) return { ok: false, error: '无权修改这条穿搭' };
    return { ok: true, row: rows[0] };
  }

  async function deleteLook(id) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('user_looks').delete().eq('id', id).select();
    if (!ok(res)) return { ok: false, error: msg(res, '删除失败') };
    const rows = Array.isArray(res.data) ? res.data : [];
    if (rows.length === 0) return { ok: false, error: '无权删除这条穿搭' };
    return { ok: true };
  }

  /* ---------- 用户资料（profiles） ---------- */
  // 首次登录时 upsert 自己的公开资料；已存在则更新昵称/头像
  async function ensureMyProfile() {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const name = user.name || '穿搭爱好者';
    // 先查是否已存在
    const found = await c.database.from('profiles').select('id').eq('user_id', user.id);
    if (found.error) return { ok: false, error: msg(found, '读取资料失败') };
    const exists = found.data && found.data.length > 0;
    if (exists) return { ok: true, id: found.data[0].id };
    const res = await c.database.from('profiles').insert({
      display_name: name,
      handle: '@' + String(user.id).slice(-6),
      bio: '热爱穿搭，分享我的 OOTD',
      style: null,
      city: null
    }).select();
    if (!ok(res)) return { ok: false, error: msg(res, '创建资料失败') };
    const rows = Array.isArray(res.data) ? res.data : [];
    return { ok: true, id: rows.length ? rows[0].id : null };
  }

  // 搜索公开用户资料（RLS 允许所有人读）
  async function searchProfiles(q) {
    const c = getCloud();
    const res = await c.database.from('profiles').select('*').order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '搜索用户失败') };
    let rows = res.data || [];
    const key = String(q || '').trim().toLowerCase();
    if (key) {
      rows = rows.filter(function (p) {
        return [p.display_name, p.handle, p.bio, p.style, p.city].join(' ').toLowerCase().indexOf(key) > -1;
      });
    }
    return { rows: rows, error: null };
  }

  /* ---------- 关注关系（follows） ---------- */
  // 当前登录用户关注列表（followee_id 集合）
  async function listFollowingIds() {
    const { user, error } = await getSession();
    if (error || !user) return { ids: [], error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('follows').select('followee_id').eq('follower_id', user.id);
    if (!ok(res)) return { ids: [], error: msg(res, '读取关注失败') };
    return { ids: (res.data || []).map(function (r) { return r.followee_id; }), error: null };
  }

  async function isFollowing(followeeId) {
    const r = await listFollowingIds();
    return r.ids.indexOf(followeeId) > -1;
  }

  // 关注（幂等：已存在则直接成功）
  async function follow(followeeId) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录后再关注' };
    if (user.id === followeeId) return { ok: false, error: '不能关注自己' };
    const c = getCloud();
    const res = await c.database.from('follows').insert({ followee_id: followeeId }).select();
    // 唯一约束冲突视为已关注，成功处理
    if (!ok(res)) {
      const detail = String((res.error && res.error.message) || '');
      if (detail.indexOf('duplicate') > -1 || detail.indexOf('23505') > -1) return { ok: true };
      return { ok: false, error: msg(res, '关注失败') };
    }
    return { ok: true };
  }

  // 取关
  async function unfollow(followeeId) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('follows').delete().eq('follower_id', user.id).eq('followee_id', followeeId).select();
    if (!ok(res)) return { ok: false, error: msg(res, '取消关注失败') };
    return { ok: true };
  }

  /* ---------- 社区标签：用户自建 tag 的云同步 ---------- */
  // 基础风格 tag 由前端内置；这里只存用户创建的 tag
  async function listTags() {
    const c = getCloud();
    const res = await c.database.from('tags').select('*').order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '读取社区标签失败') };
    return { rows: res.data || [], error: null };
  }

  async function createTag(tag) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录后再创建社区' };
    const name = String((tag && tag.name) || '').replace(/^#+/, '').trim().slice(0, 12);
    if (!name) return { ok: false, error: '请输入标签名称' };
    const c = getCloud();
    const res = await c.database.from('tags').insert({
      name: name,
      description: String((tag && (tag.description || tag.desc)) || '').trim().slice(0, 60),
      creator_name: user.name || '社区成员'
    }).select();
    if (!ok(res)) {
      const detail = String((res.error && res.error.message) || '');
      if (detail.indexOf('duplicate') > -1 || detail.indexOf('23505') > -1) {
        return { ok: true, row: null, existed: true };
      }
      return { ok: false, error: msg(res, '创建社区失败') };
    }
    const rows = Array.isArray(res.data) ? res.data : [];
    return { ok: true, row: rows[0] || null };
  }

  async function deleteTag(id) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('tags').delete().eq('id', id).select();
    if (!ok(res)) return { ok: false, error: msg(res, '删除社区失败') };
    const rows = Array.isArray(res.data) ? res.data : [];
    if (rows.length === 0) return { ok: false, error: '无权删除这个社区' };
    return { ok: true };
  }

  /* ---------- VIP 状态：开通后衣柜与搭配库不限容量 ---------- */
  // 演示版：登录用户可自助开通，仅写入自己的 vip_status 行（RLS 限制）
  const LIMITS = { perSeasonCategory: 5, outfits: 2 };

  async function getVIPStatus() {
    const { user, error } = await getSession();
    if (error || !user) return { active: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('vip_status').select('active').eq('user_id', user.id);
    if (!ok(res)) return { active: false, error: msg(res, '读取 VIP 状态失败') };
    const row = (res.data || [])[0];
    return { active: !!(row && row.active), error: null };
  }

  async function activateVIP() {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const found = await c.database.from('vip_status').select('user_id').eq('user_id', user.id);
    if (ok(found) && (found.data || []).length) return { ok: true, active: true };
    const res = await c.database.from('vip_status').insert({ user_id: user.id, active: true }).select();
    if (!ok(res)) return { ok: false, error: msg(res, '开通 VIP 失败') };
    return { ok: true, active: true };
  }

  /* ---------- 搭配库：用户自己搭配好保存，免费 2 套，VIP 不限 ---------- */
  async function listSavedOutfits() {
    const { user, error } = await getSession();
    if (error || !user) return { rows: [], error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('saved_outfits').select('*').order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '读取搭配库失败') };
    return { rows: res.data || [], error: null };
  }

  // items：单品快照数组（含 id/name/category/color/season/image_path），单品删除后搭配仍可查看
  async function saveOutfit(payload) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const name = String((payload && payload.name) || '').trim().slice(0, 40);
    if (!name) return { ok: false, error: '请给这套搭配起个名字' };
    const items = Array.isArray(payload.items) ? payload.items.slice(0, 12).map(function (x) {
      return {
        id: x.id != null ? String(x.id) : '',
        name: String(x.name || '').slice(0, 40),
        category: String(x.category || '').slice(0, 20),
        color: String(x.color || '').slice(0, 20),
        season: String(x.season || '').slice(0, 20),
        image_path: String(x.image_path || '')
      };
    }).filter(function (x) { return x.name || x.image_path; }) : [];
    if (!items.length) return { ok: false, error: '请至少选择一件单品' };

    const c = getCloud();
    const vip = await getVIPStatus();
    if (!vip.active) {
      const current = await c.database.from('saved_outfits').select('id').eq('owner_id', user.id);
      if (!ok(current)) return { ok: false, error: msg(current, '读取搭配额度失败') };
      if ((current.data || []).length >= LIMITS.outfits) {
        return { ok: false, code: 'limit_outfits', error: '免费用户最多保存 ' + LIMITS.outfits + ' 套搭配，开通 VIP 可无限保存' };
      }
    }
    const res = await c.database.from('saved_outfits').insert({
      name: name,
      season: String((payload && payload.season) || '').slice(0, 20) || null,
      style: String((payload && payload.style) || '').slice(0, 20) || null,
      note: String((payload && payload.note) || '').slice(0, 300) || null,
      items: items
    }).select();
    if (!ok(res)) return { ok: false, error: msg(res, '保存搭配失败') };
    const rows = Array.isArray(res.data) ? res.data : [];
    return { ok: true, row: rows.length ? rows[0] : null };
  }

  async function deleteSavedOutfit(id) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('saved_outfits').delete().eq('id', Number(id)).select();
    if (!ok(res)) return { ok: false, error: msg(res, '删除搭配失败') };
    if (!(res.data || []).length) return { ok: false, error: '无权删除这套搭配' };
    return { ok: true };
  }

  /* ---------- 个人衣柜：照片存私有存储，记录存 RLS 表 ---------- */
  // 只读取当前登录用户的衣柜行（RLS 兜底）
  async function listWardrobe() {
    const { user, error } = await getSession();
    if (error || !user) return { rows: [], error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('wardrobe_items').select('*').order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '读取衣柜失败') };
    return { rows: res.data || [], error: null };
  }

  // 上传一件衣服：先存照片到 users/<uid>/wardrobe/，再写数据库；失败时回滚已上传文件
  async function addWardrobeItem(file, meta) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    if (!file || !file.type || !/^image\//.test(file.type)) {
      return { ok: false, error: '请选择图片文件' };
    }
    const exts = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
    const ext = exts[file.type];
    if (!ext) return { ok: false, error: '仅支持 JPG / PNG / WebP / GIF 图片' };
    if (file.size > 6 * 1024 * 1024) return { ok: false, error: '图片请小于 6MB' };

    const name = String((meta && meta.name) || '').trim().slice(0, 40);
    if (!name) return { ok: false, error: '请填写衣服名称' };

    const c = getCloud();
    // 容量限额：免费用户每个「季节 × 款式」最多 5 件；四季单品单独成一组
    const season = String((meta && meta.season) || '').trim().slice(0, 20) || '四季';
    const category = String((meta && meta.category) || '').trim().slice(0, 20) || '未分类';
    const vip = await getVIPStatus();
    if (!vip.active) {
      const same = await c.database.from('wardrobe_items').select('id').eq('owner_id', user.id).eq('season', season).eq('category', category);
      if (!ok(same)) return { ok: false, error: msg(same, '读取衣柜额度失败') };
      if ((same.data || []).length >= LIMITS.perSeasonCategory) {
        return { ok: false, code: 'limit_season_category', error: season + '·' + category + ' 已满 ' + LIMITS.perSeasonCategory + ' 件，开通 VIP 可无限保存' };
      }
    }

    const rand = (global.crypto && global.crypto.randomUUID)
      ? global.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
    const objectPath = c.storage.userPath(user.id, 'wardrobe/' + Date.now() + '-' + rand + '.' + ext);
    const uploaded = await c.storage.upload(objectPath, file, {
      contentType: file.type,
      cacheControl: '3600',
      upsert: false
    });
    if (!ok(uploaded)) return { ok: false, error: msg(uploaded, '照片上传失败') };

    const payload = {
      name: name,
      category: category,
      color: String((meta && meta.color) || '').trim().slice(0, 20) || null,
      style: String((meta && meta.style) || '').trim().slice(0, 20) || null,
      season: season,
      image_path: objectPath
    };
    const res = await c.database.from('wardrobe_items').insert(payload).select();
    const rows = Array.isArray(res.data) ? res.data : [];
    if (!ok(res) || !rows.length) {
      try { await c.storage.remove([objectPath]); } catch (e) { /* 回滚失败不覆盖原始错误 */ }
      return { ok: false, error: msg(res, '保存衣柜记录失败') };
    }
    return { ok: true, row: rows[0] };
  }

  async function deleteWardrobeItem(id) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const found = await c.database.from('wardrobe_items').select('image_path').eq('id', Number(id));
    if (!ok(found)) return { ok: false, error: msg(found, '读取衣柜记录失败') };
    const row = (found.data || [])[0];
    if (!row) return { ok: false, error: '找不到这件衣服，或无权删除' };
    const res = await c.database.from('wardrobe_items').delete().eq('id', Number(id)).select();
    if (!ok(res)) return { ok: false, error: msg(res, '删除失败') };
    if (!(res.data || []).length) return { ok: false, error: '无权删除这件衣服' };
    if (row.image_path) {
      try { await c.storage.remove([row.image_path]); } catch (e) { /* 数据库已删除，照片清理失败不阻断 */ }
    }
    return { ok: true };
  }

  function signedUrlOf(entry) {
    if (!entry) return '';
    if (typeof entry === 'string') return entry;
    return entry.signedUrl || entry.url || entry.publicUrl || '';
  }

  // 私有文件的临时访问链接（10 分钟），每次渲染时刷新，不长期保存
  async function wardrobeImageUrls(paths) {
    const { user, error } = await getSession();
    if (error || !user) return {};
    const c = getCloud();
    const list = (paths || []).filter(Boolean);
    if (!list.length) return {};
    const map = {};
    const res = await c.storage.createSignedUrls(list, 600);
    if (ok(res) && Array.isArray(res.data)) {
      res.data.forEach(function (entry, i) { map[list[i]] = signedUrlOf(entry); });
      return map;
    }
    for (let i = 0; i < list.length; i++) {
      try {
        const one = await c.storage.createSignedUrl(list[i], 600);
        map[list[i]] = signedUrlOf(one.data);
      } catch (e) { map[list[i]] = ''; }
    }
    return map;
  }

  /* ---------- 身材比例档案：3D 人台试穿，仅本人可读写 ---------- */
  async function getBodyProfile() {
    const { user, error } = await getSession();
    if (error || !user) return { row: null, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('body_profiles').select('*').eq('user_id', user.id);
    if (!ok(res)) return { row: null, error: msg(res, '读取身材档案失败') };
    const row = (res.data || [])[0] || null;
    return { row: row, error: null };
  }

  const BODY_KEYS = ['height', 'weight', 'shoulder', 'bust', 'waist', 'hip', 'leg'];
  async function saveBodyProfile(profile) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const payload = {
      gender: String((profile && profile.gender) === '男' ? '男' : '女'),
      preset: String((profile && profile.preset) || '标准').slice(0, 20),
      updated_at: new Date().toISOString()
    };
    BODY_KEYS.forEach(function (k) {
      const n = Number(profile && profile[k]);
      payload[k] = isFinite(n) ? Math.max(0, Math.min(300, n)) : 0;
    });
    const c = getCloud();
    // 先尝试更新（已有行），无影响行则插入（user_id 默认 auth.uid()）
    const upd = await c.database.from('body_profiles').update(payload).eq('user_id', user.id).select();
    if (ok(upd) && (upd.data || []).length) return { ok: true, row: upd.data[0] };
    const ins = await c.database.from('body_profiles').insert(payload).select();
    if (!ok(ins)) return { ok: false, error: msg(ins, '保存身材档案失败') };
    const rows = Array.isArray(ins.data) ? ins.data : [];
    return { ok: true, row: rows.length ? rows[0] : null };
  }

  /* ---------- AI 搭配建议（免密钥模型调用） ---------- */
  // 模型目录由服务端提供；空列表属于合法结果，调用方需提示，不能写死模型 ID
  async function listAIModels() {
    const c = getCloud();
    const res = await c.llm.models.list();
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.data)) return res.data;
    return [];
  }

  // 一次性结构化问答：收集流式分片后返回完整文本；system 必须是第一条消息
  async function askAI(messages, modelId, signal) {
    const c = getCloud();
    let text = '';
    const stream = c.llm.chat.completions.create({
      model: modelId,
      messages: messages,
      stream: true,
      temperature: 0.8,
      signal: signal
    });
    for await (const chunk of stream) {
      const choice = chunk.choices && chunk.choices[0];
      if (choice && choice.delta && choice.delta.content) text += choice.delta.content;
    }
    return text;
  }

  /* ---------- 店铺图片：上传到共享目录，登录用户均可读取 ---------- */
  async function uploadShopImage(c, user, file, kind) {
    if (!file || !file.type || !/^image\//.test(file.type)) {
      return { ok: false, error: '请选择图片文件' };
    }
    const exts = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
    const ext = exts[file.type];
    if (!ext) return { ok: false, error: '仅支持 JPG / PNG / WebP / GIF 图片' };
    if (file.size > 6 * 1024 * 1024) return { ok: false, error: '图片请小于 6MB' };
    const rand = Math.random().toString(36).slice(2, 10);
    const objectPath = c.storage.sharedPath(user.id, 'shops/' + kind + '/' + Date.now() + '-' + rand + '.' + ext);
    const up = await c.storage.upload(objectPath, file, {
      contentType: file.type, cacheControl: '3600', upsert: false
    });
    if (!ok(up)) return { ok: false, error: msg(up, '图片上传失败') };
    return { ok: true, path: objectPath };
  }

  // 共享目录图片同样需要临时签名链接；http(s) 链接直接透传
  async function shopImageUrls(paths) {
    const list = (paths || []).filter(function (p) { return p && !/^https?:\/\//i.test(p); });
    if (!list.length) return {};
    return wardrobeImageUrls(list);
  }

  /* ---------- 商家入驻与店铺商品：所有人可读，店主可增删改 ---------- */
  async function listMerchants() {
    const c = getCloud();
    const res = await c.database.from('merchants').select('*').order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '读取店铺失败') };
    return { rows: res.data || [], error: null };
  }

  async function getMyMerchant() {
    const { user, error } = await getSession();
    if (error || !user) return { row: null, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('merchants').select('*').eq('owner_id', user.id);
    if (!ok(res)) return { row: null, error: msg(res, '读取入驻状态失败') };
    return { row: (res.data || [])[0] || null, error: null };
  }

  async function createMerchant(payload, coverFile) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录后再申请入驻' };
    const name = String((payload && payload.name) || '').trim().slice(0, 40);
    if (!name) return { ok: false, error: '请填写店铺名称' };
    const c = getCloud();
    const found = await c.database.from('merchants').select('id').eq('owner_id', user.id);
    if (!ok(found)) return { ok: false, error: msg(found, '读取入驻状态失败') };
    if ((found.data || []).length) return { ok: false, code: 'already_merchant', error: '你已经入驻，请在商家中心管理店铺' };

    let cover = String((payload && payload.cover) || '').trim().slice(0, 500);
    let objectPath = '';
    if (coverFile) {
      const up = await uploadShopImage(c, user, coverFile, 'cover');
      if (!up.ok) return up;
      objectPath = up.path;
      cover = up.path;
    }
    const row = {
      owner_name: String((payload && payload.owner) || user.name || '主理人').slice(0, 40),
      name: name,
      tagline: String((payload && payload.tagline) || '').trim().slice(0, 80),
      description: String((payload && payload.description) || '').trim().slice(0, 500),
      style: String((payload && payload.style) || '极简').slice(0, 20),
      city: String((payload && payload.city) || '').trim().slice(0, 20),
      cover: cover,
      avatar: ''
    };
    const res = await c.database.from('merchants').insert(row).select();
    const rows = Array.isArray(res.data) ? res.data : [];
    if (!ok(res) || !rows.length) {
      if (objectPath) { try { await c.storage.remove([objectPath]); } catch (e) { /* 回滚失败不覆盖原始错误 */ } }
      return { ok: false, error: msg(res, '入驻失败，请重试') };
    }
    return { ok: true, row: rows[0] };
  }

  async function updateMerchant(id, payload) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const patch = {};
    ['name', 'tagline', 'description', 'style', 'city', 'cover'].forEach(function (k) {
      if (payload && payload[k] != null) patch[k] = String(payload[k]).slice(0, k === 'description' ? 500 : 200);
    });
    const res = await c.database.from('merchants').update(patch).eq('id', Number(id)).eq('owner_id', user.id).select();
    if (!ok(res)) return { ok: false, error: msg(res, '更新店铺失败') };
    if (!(res.data || []).length) return { ok: false, error: '无权修改这家店铺' };
    return { ok: true, row: res.data[0] };
  }

  async function listShopProducts(merchantId) {
    const c = getCloud();
    let q = c.database.from('shop_products').select('*');
    if (merchantId) q = q.eq('merchant_id', String(merchantId));
    const res = await q.order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '读取商品失败') };
    return { rows: res.data || [], error: null };
  }

  async function addShopProduct(payload, imageFile, flatFile) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const name = String((payload && payload.name) || '').trim().slice(0, 80);
    if (!name) return { ok: false, error: '请填写商品名称' };
    const price = Number((payload && payload.price) || 0);
    if (!isFinite(price) || price <= 0) return { ok: false, error: '请填写正确的商品价格' };
    const c = getCloud();
    const mine = await c.database.from('merchants').select('id').eq('owner_id', user.id);
    if (!ok(mine)) return { ok: false, error: msg(mine, '读取店铺失败') };
    const merchantId = String((payload && payload.merchant_id) || ((mine.data || [])[0] || {}).id || '');
    if (!merchantId) return { ok: false, error: '请先入驻并创建店铺' };
    const owned = (mine.data || []).some(function (m) { return String(m.id) === merchantId; });
    if (!owned) return { ok: false, error: '只能给自己的店铺上架商品' };

    let image = String((payload && payload.image) || '').trim().slice(0, 500);
    let flatImage = String((payload && payload.flat_image) || '').trim().slice(0, 500);
    const uploadedPaths = [];
    if (imageFile) {
      const up = await uploadShopImage(c, user, imageFile, 'product');
      if (!up.ok) return up;
      uploadedPaths.push(up.path);
      image = up.path;
    }
    // 平面图必填：虚拟试穿只使用这张平铺图，不用带模特/背景的商品主图
    if (!flatImage && !flatFile) return { ok: false, error: '请上传商品平面图（用于试穿）' };
    if (flatFile) {
      const up = await uploadShopImage(c, user, flatFile, 'flat');
      if (!up.ok) {
        if (uploadedPaths.length) { try { await c.storage.remove(uploadedPaths); } catch (e) {} }
        return up;
      }
      uploadedPaths.push(up.path);
      flatImage = up.path;
    }
    const row = {
      merchant_id: merchantId,
      name: name,
      brand: String((payload && payload.brand) || '').trim().slice(0, 60),
      price: price,
      original_price: Number((payload && payload.original_price) || 0) || 0,
      image: image,
      flat_image: flatImage,
      category: String((payload && payload.category) || '其他').slice(0, 20),
      style: String((payload && payload.style) || '').slice(0, 20),
      stock: Math.max(0, Math.floor(Number((payload && payload.stock) || 0))) || 0,
      sold: 0,
      description: String((payload && payload.description) || '').trim().slice(0, 300)
    };
    const res = await c.database.from('shop_products').insert(row).select();
    const rows = Array.isArray(res.data) ? res.data : [];
    if (!ok(res) || !rows.length) {
      if (uploadedPaths.length) { try { await c.storage.remove(uploadedPaths); } catch (e) { /* 回滚失败不覆盖原始错误 */ } }
      return { ok: false, error: msg(res, '上架商品失败') };
    }
    return { ok: true, row: rows[0] };
  }

  async function deleteShopProduct(id) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('shop_products').delete().eq('id', Number(id)).select();
    if (!ok(res)) return { ok: false, error: msg(res, '删除商品失败') };
    if (!(res.data || []).length) return { ok: false, error: '无权删除这件商品' };
    return { ok: true };
  }

  /* ---------- 店铺活动：所有人可读，店主可增删改 ---------- */
  async function listActivities(merchantId) {
    const c = getCloud();
    let q = c.database.from('shop_activities').select('*');
    if (merchantId) q = q.eq('merchant_id', String(merchantId));
    const res = await q.order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '读取活动失败') };
    return { rows: res.data || [], error: null };
  }

  async function addActivity(payload) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const title = String((payload && payload.title) || '').trim().slice(0, 80);
    if (!title) return { ok: false, error: '请填写活动名称' };
    const c = getCloud();
    const mine = await c.database.from('merchants').select('id').eq('owner_id', user.id);
    if (!ok(mine)) return { ok: false, error: msg(mine, '读取店铺失败') };
    const merchantId = String((payload && payload.merchant_id) || ((mine.data || [])[0] || {}).id || '');
    if (!merchantId) return { ok: false, error: '请先入驻并创建店铺' };
    const owned = (mine.data || []).some(function (m) { return String(m.id) === merchantId; });
    if (!owned) return { ok: false, error: '只能给自己的店铺创建活动' };

    const row = {
      merchant_id: merchantId,
      title: title,
      type: String((payload && payload.type) || '上新').slice(0, 20),
      badge: String((payload && payload.badge) || '').trim().slice(0, 20),
      summary: String((payload && payload.summary) || '').trim().slice(0, 300),
      start_date: String((payload && payload.start) || '').slice(0, 10),
      end_date: String((payload && payload.end) || '').slice(0, 10),
      percent: Number((payload && payload.percent) || 0) || 0,
      image: ''
    };
    const res = await c.database.from('shop_activities').insert(row).select();
    const rows = Array.isArray(res.data) ? res.data : [];
    if (!ok(res) || !rows.length) return { ok: false, error: msg(res, '创建活动失败') };
    return { ok: true, row: rows[0] };
  }

  async function updateActivity(id, patch) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const data = {};
    ['title', 'type', 'badge', 'summary', 'start_date', 'end_date'].forEach(function (k) {
      if (patch && patch[k] != null) data[k] = String(patch[k]).slice(0, k === 'summary' ? 300 : 80);
    });
    if (patch && patch.percent != null) data.percent = Number(patch.percent) || 0;
    const res = await c.database.from('shop_activities').update(data).eq('id', Number(id)).eq('owner_id', user.id).select();
    if (!ok(res)) return { ok: false, error: msg(res, '更新活动失败') };
    if (!(res.data || []).length) return { ok: false, error: '无权修改这个活动' };
    return { ok: true, row: res.data[0] };
  }

  async function deleteActivity(id) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('shop_activities').delete().eq('id', Number(id)).eq('owner_id', user.id).select();
    if (!ok(res)) return { ok: false, error: msg(res, '删除活动失败') };
    if (!(res.data || []).length) return { ok: false, error: '无权删除这个活动' };
    return { ok: true };
  }

  async function updateShopProduct(id, patch, flatFile) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const data = {};
    ['name', 'brand', 'category', 'style', 'description', 'flat_image'].forEach(function (k) {
      if (patch && patch[k] != null) data[k] = String(patch[k]).slice(0, k === 'description' ? 300 : 500);
    });
    ['price', 'original_price', 'stock'].forEach(function (k) {
      if (patch && patch[k] != null) data[k] = Number(patch[k]) || 0;
    });
    if (flatFile) {
      const up = await uploadShopImage(c, user, flatFile, 'flat');
      if (!up.ok) return up;
      data.flat_image = up.path;
    }
    if (data.flat_image === '') return { ok: false, error: '平面图不能为空，请重新上传用于试穿的平铺图' };
    const res = await c.database.from('shop_products').update(data).eq('id', Number(id)).select();
    if (!ok(res)) return { ok: false, error: msg(res, '保存商品失败') };
    if (!(res.data || []).length) return { ok: false, error: '无权修改这件商品' };
    return { ok: true, row: res.data[0] };
  }

  /* ---------- 购物车：仅本人可读写 ---------- */
  async function listCart() {
    const { user, error } = await getSession();
    if (error || !user) return { rows: [], error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('cart_items').select('*').order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '读取购物车失败') };
    return { rows: res.data || [], error: null };
  }

  async function addCartItem(product) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const id = String((product && product.id) || '');
    if (!id) return { ok: false, error: '商品信息不完整' };
    const qty = Math.max(1, Math.min(99, Math.floor(Number((product && product.qty) || 1))));
    const found = await c.database.from('cart_items').select('id,qty').eq('product_id', id);
    if (!ok(found)) return { ok: false, error: msg(found, '读取购物车失败') };
    const row = {
      product_id: id,
      merchant_id: String((product && product.shopId) || ''),
      shop_name: String((product && product.shopName) || ''),
      name: String((product && product.name) || '').slice(0, 80),
      brand: String((product && product.brand) || '').slice(0, 60),
      price: Number((product && product.price) || 0) || 0,
      image: String((product && product.image) || '').slice(0, 500),
      qty: qty,
      selected: true
    };
    const existing = (found.data || [])[0];
    if (existing) {
      const res = await c.database.from('cart_items').update({ qty: Math.min(99, Number(existing.qty || 0) + qty), selected: true }).eq('id', existing.id).select();
      if (!ok(res)) return { ok: false, error: msg(res, '更新购物车失败') };
      return { ok: true };
    }
    const res = await c.database.from('cart_items').insert(row).select();
    if (!ok(res)) return { ok: false, error: msg(res, '加入购物车失败') };
    return { ok: true };
  }

  async function setCartItemQty(id, qty) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const n = Math.floor(Number(qty));
    if (!isFinite(n) || n <= 0) return removeCartItem(id);
    const res = await c.database.from('cart_items').update({ qty: Math.min(99, n) }).eq('id', Number(id)).select();
    if (!ok(res)) return { ok: false, error: msg(res, '更新数量失败') };
    if (!(res.data || []).length) return { ok: false, error: '找不到这件商品' };
    return { ok: true };
  }

  async function toggleCartItem(id, selected) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('cart_items').update({ selected: !!selected }).eq('id', Number(id)).select();
    if (!ok(res)) return { ok: false, error: msg(res, '操作失败') };
    if (!(res.data || []).length) return { ok: false, error: '找不到这件商品' };
    return { ok: true };
  }

  async function removeCartItem(id) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('cart_items').delete().eq('id', Number(id)).select();
    if (!ok(res)) return { ok: false, error: msg(res, '移除失败') };
    if (!(res.data || []).length) return { ok: false, error: '找不到这件商品' };
    return { ok: true };
  }

  async function clearCart() {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('cart_items').delete().eq('user_id', user.id).select();
    if (!ok(res)) return { ok: false, error: msg(res, '清空购物车失败') };
    return { ok: true };
  }

  /* ---------- 订单：买家与相关商家可读 ---------- */
  // 演示支付：只生成订单记录，不接入真实资金通道
  async function createOrder(payload) {
    const { user, error } = await getSession();
    if (error || !user) return { ok: false, error: '请先登录' };
    const items = Array.isArray(payload && payload.items) ? payload.items : [];
    if (!items.length) return { ok: false, error: '购物车里没有待结算商品' };
    const c = getCloud();
    const now = Date.now();
    const orderNo = 'OOTD' + new Date(now).toISOString().slice(0, 10).replace(/-/g, '') + String(now).slice(-6);
    const row = {
      order_no: orderNo,
      buyer: String((payload && payload.buyer) || user.name || '').slice(0, 40),
      items: items,
      amount: Number((payload && payload.amount) || 0) || 0,
      shipping: Number((payload && payload.shipping) || 0) || 0,
      status: 'paid',
      payment: String((payload && payload.payment) || 'demo').slice(0, 20),
      address: (payload && payload.address) || {},
      seller_ids: Array.isArray(payload && payload.sellerIds) ? payload.sellerIds : [],
      shop_ids: Array.isArray(payload && payload.shopIds) ? payload.shopIds : []
    };
    const res = await c.database.from('orders').insert(row).select();
    const rows = Array.isArray(res.data) ? res.data : [];
    if (!ok(res) || !rows.length) return { ok: false, error: msg(res, '创建订单失败') };
    return { ok: true, row: rows[0] };
  }

  async function listOrders() {
    const { user, error } = await getSession();
    if (error || !user) return { rows: [], error: '请先登录' };
    const c = getCloud();
    const res = await c.database.from('orders').select('*').order('created_at', { ascending: false });
    if (!ok(res)) return { rows: [], error: msg(res, '读取订单失败') };
    return { rows: res.data || [], error: null };
  }

  global.OOTDCloud = {
    getCloud: getCloud,
    getSession: getSession,
    isSignedIn: isSignedIn,
    signOut: signOut,
    deleteAccount: deleteAccount,
    validPhone: validPhone,
    sendPhoneCode: sendPhoneCode,
    verifyPhoneCode: verifyPhoneCode,
    listMyLooks: listMyLooks,
    listPublicLooks: listPublicLooks,
    addLook: addLook,
    setVisibility: setVisibility,
    deleteLook: deleteLook,
    ensureMyProfile: ensureMyProfile,
    searchProfiles: searchProfiles,
    listFollowingIds: listFollowingIds,
    isFollowing: isFollowing,
    follow: follow,
    unfollow: unfollow,
    listTags: listTags,
    createTag: createTag,
    deleteTag: deleteTag,
    listWardrobe: listWardrobe,
    addWardrobeItem: addWardrobeItem,
    deleteWardrobeItem: deleteWardrobeItem,
    wardrobeImageUrls: wardrobeImageUrls,
    getBodyProfile: getBodyProfile,
    saveBodyProfile: saveBodyProfile,
    LIMITS: LIMITS,
    getVIPStatus: getVIPStatus,
    activateVIP: activateVIP,
    listSavedOutfits: listSavedOutfits,
    saveOutfit: saveOutfit,
    deleteSavedOutfit: deleteSavedOutfit,
    listMerchants: listMerchants,
    getMyMerchant: getMyMerchant,
    createMerchant: createMerchant,
    updateMerchant: updateMerchant,
    listShopProducts: listShopProducts,
    addShopProduct: addShopProduct,
    updateShopProduct: updateShopProduct,
    deleteShopProduct: deleteShopProduct,
    listActivities: listActivities,
    addActivity: addActivity,
    updateActivity: updateActivity,
    deleteActivity: deleteActivity,
    shopImageUrls: shopImageUrls,
    listCart: listCart,
    addCartItem: addCartItem,
    setCartItemQty: setCartItemQty,
    toggleCartItem: toggleCartItem,
    removeCartItem: removeCartItem,
    clearCart: clearCart,
    createOrder: createOrder,
    listOrders: listOrders,
    listAIModels: listAIModels,
    askAI: askAI
  };
})(window);
