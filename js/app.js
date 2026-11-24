/* =============================================================
 * OOTD STUDIO — 交互逻辑
 * 统一处理：瀑布流渲染 / 筛选 / 搜索 / 收藏 / 详情弹窗 /
 *          评论 / 发布 OOTD / 社区话题
 * 所有用户输入均经转义后渲染，避免 XSS
 * ============================================================= */
(function (global) {
  'use strict';

  const Data = global.OOTDData;
  if (!Data) { console.error('OOTDData 未加载'); return; }

  // 淘宝导购工具（缺失时降级为无徽章 / 普通链接）
  const TB = global.TaobaoLink || {
    detectPlatform: function () { return ''; },
    normalizeBuyLink: function (u) { return /^https?:/i.test(u || '') ? u : ''; },
    searchSameUrl: function () { return ''; },
    platformBadge: function () { return null; }
  };

  /* ---------- 云端公开穿搭（缓存） ---------- */
  let cloudLooks = [];
  // 把云端行转换为 UI 穿搭结构，供瀑布流/详情复用
  function rowToLook(row) {
    let items = row.items;
    if (typeof items === 'string') { try { items = JSON.parse(items); } catch (e) { items = []; } }
    if (!Array.isArray(items)) items = [];
    let tags = row.tags;
    if (typeof tags === 'string') { try { tags = JSON.parse(tags); } catch (e) { tags = []; } }
    if (!Array.isArray(tags)) tags = ['#社区OOTD'];
    return {
      id: 'C' + row.id,
      title: row.title,
      author: row.owner_name || '社区穿搭者',
      handle: '@community',
      avatar: 'https://i.pravatar.cc/100?img=' + ((Number(row.id) % 70) + 1),
      image: row.image_url || '',
      style: row.style || '日常',
      occasion: row.occasion || '日常',
      season: row.season || '',
      city: row.city || '',
      likes: Number(row.likes) || 0,
      date: new Date(row.created_at).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }),
      note: row.note || '',
      tags: tags,
      items: items,
      comments: [],
      isCloud: true
    };
  }
  async function loadCloudLooks() {
    const Cloud = global.OOTDCloud;
    if (!Cloud) return [];
    const res = await Cloud.listPublicLooks();
    cloudLooks = (res.rows || []).map(rowToLook);
    return cloudLooks;
  }
  function allLooks() {
    return cloudLooks.concat(Data.getLooks());
  }

  /* ---------- 风格喜爱榜：按点赞数排名，榜首进入首页轮播 ---------- */
  function effectiveLikes(look) {
    return (Number(look && look.likes) || 0) + (Data.isLiked(look && look.id) ? 1 : 0);
  }
  function rankLooks(list, limit) {
    const ranked = (list || []).slice().sort(function (a, b) {
      return effectiveLikes(b) - effectiveLikes(a);
    });
    return typeof limit === 'number' ? ranked.slice(0, limit) : ranked;
  }
  function styleLeaderboard(style, limit) {
    return rankLooks(allLooks().filter(function (l) { return l.style === style; }), limit);
  }
  function allStyleLeaders() {
    return Object.keys(STYLE_META).map(function (style) {
      const top = styleLeaderboard(style, 1)[0];
      return top ? { style: style, look: top, likes: effectiveLikes(top) } : null;
    }).filter(Boolean).sort(function (a, b) { return b.likes - a.likes; });
  }
  let heroRefresh = null;

  /* ---------- 图标 ---------- */
  const ICONS = {
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1L12 21l7.7-7.6 1.1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>',
    external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6m0-6-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/></svg>',
    comment: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.5 9.5 0 0 1-3.4-.6L3 21l1.7-5.2A8.4 8.4 0 0 1 3 11.5a9 9 0 0 1 9-8.5 8.4 8.4 0 0 1 9 8.5z"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>'
  };

  /* ---------- 用户搜索与关注 ---------- */
  let cloudProfiles = [];
  let followingIds = [];   // 云端关注 ID 集合（登录后）
  let signedIn = false;

  // 合并演示用户 + 云端真实用户（去重）
  async function loadUserDirectory() {
    const Cloud = global.OOTDCloud;
    if (!Cloud) return;
    const session = await Cloud.getSession();
    signedIn = !!(session && session.user);
    if (signedIn) {
      // 登录后确保有自己的资料，并拉取关注列表与云端用户
      Cloud.ensureMyProfile().catch(function () {});
      const [profiles, following] = await Promise.all([
        Cloud.searchProfiles(''),
        Cloud.listFollowingIds()
      ]);
      cloudProfiles = (profiles.rows || []).map(function (p) {
        return {
          id: p.user_id,
          name: p.display_name || '穿搭者',
          handle: p.handle || '@user',
          avatar: p.avatar_url || 'https://i.pravatar.cc/100?img=5',
          bio: p.bio || '分享我的穿搭日常',
          style: p.style || '日常',
          city: p.city || '',
          looks: 0,
          isCloud: true
        };
      });
      followingIds = following.ids || [];
    } else {
      cloudProfiles = [];
      followingIds = [];
    }
  }

  function allCreators(q) {
    const demo = Data.searchCreators(q);
    // 云端用户按同样关键词过滤后，排除与演示用户同名者
    const key = String(q || '').trim().toLowerCase();
    const extra = cloudProfiles.filter(function (u) {
      const okName = !demo.some(function (d) { return d.name === u.name; });
      const okQ = !key || [u.name, u.handle, u.bio, u.style, u.city].join(' ').toLowerCase().indexOf(key) > -1;
      return okName && okQ;
    });
    return demo.concat(extra);
  }

  function isFollowingUser(id) {
    if (signedIn) return followingIds.indexOf(id) > -1;
    return Data.isFollowing(id);
  }

  async function toggleFollow(id, btn) {
    if (!signedIn) {
      // 未登录：本地关注，立即生效
      const now = Data.toggleFollowing(id);
      paintFollowBtn(btn, now);
      toast(now ? '已关注（登录后同步到账号）' : '已取消关注');
      return;
    }
    btn.disabled = true;
    const Cloud = global.OOTDCloud;
    const was = followingIds.indexOf(id) > -1;
    const res = was ? await Cloud.unfollow(id) : await Cloud.follow(id);
    btn.disabled = false;
    if (!res.ok) { toast(res.error); return; }
    if (was) followingIds = followingIds.filter(function (x) { return x !== id; });
    else followingIds.push(id);
    paintFollowBtn(btn, !was);
    toast(was ? '已取消关注' : '关注成功');
  }

  function paintFollowBtn(btn, following) {
    if (!btn) return;
    btn.classList.toggle('following', !!following);
    btn.innerHTML = following
      ? ICONS.check + '<span>已关注</span>'
      : ICONS.plus + '<span>关注</span>';
    btn.setAttribute('aria-pressed', following ? 'true' : 'false');
  }

  function creatorCardHTML(u) {
    const following = isFollowingUser(u.id);
    const avatarHtml = u.avatar
      ? '<img class="creator-avatar" src="' + esc(u.avatar) + '" alt="" onerror="this.style.display=\'none\'">'
      : '<div class="creator-avatar creator-avatar-photo">' + ICONS.user + '</div>';
    return '<article class="creator-card" data-creator="' + esc(u.id) + '">' +
      '<div class="creator-top">' + avatarHtml +
        '<div class="creator-meta"><div class="creator-name">' + esc(u.name) + '</div>' +
        '<div class="creator-handle">' + esc(u.handle) + '</div></div>' +
      '</div>' +
      '<p class="creator-bio">' + esc(u.bio) + '</p>' +
      '<div class="creator-stats">' +
        '<span><b>' + (u.looks || 0) + '</b> 套穿搭</span>' +
        '<span class="creator-style-tag">' + esc(u.style) + '</span>' +
        (u.city ? '<span>' + esc(u.city) + '</span>' : '') +
      '</div>' +
      '<button class="follow-btn' + (following ? ' following' : '') + '" data-action="follow" data-id="' + esc(u.id) + '" aria-pressed="' + (following ? 'true' : 'false') + '">' +
        (following ? ICONS.check + '<span>已关注</span>' : ICONS.plus + '<span>关注</span>') +
      '</button>' +
    '</article>';
  }

  const RATIOS = ['4 / 5', '3 / 4', '1 / 1', '2 / 3', '4 / 5', '3 / 4', '3 / 4', '1 / 1', '4 / 5', '2 / 3'];
  const PLACEHOLDER =
    'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="100%" height="100%" fill="#eeece7"/><text x="50%" y="50%" fill="#b3aea5" font-family="Georgia,serif" font-size="54" text-anchor="middle" dominant-baseline="middle">OOTD.</text></svg>'
    );

  /* ---------- 工具函数 ---------- */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtNum(n) {
    n = Number(n) || 0;
    return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n);
  }
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ---------- 淘宝导购：徽章 + 搜同款 ---------- */
  function shopBadgeHTML(link) {
    const badge = TB.platformBadge(link);
    return badge ? '<span class="shop-badge ' + badge.cls + '">' + esc(badge.name) + '</span>' : '';
  }
  function shopSearchHTML(name, brand) {
    const url = TB.searchSameUrl(name, brand);
    return url ? '<a class="shop-search" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">搜同款 ' + ICONS.external + '</a>' : '';
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  let toastTimer;
  function toast(msg) {
    let el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast'; el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }

  // 图片加载失败回退：先换占位服务，再换本地 SVG
  global.imgFallback = function (el) {
    if (!el || el.dataset.fallbackDone) return;
    el.dataset.fallbackDone = '1';
    el.onerror = function () { el.onerror = null; el.src = PLACEHOLDER; };
    el.src = 'https://picsum.photos/seed/' + encodeURIComponent(el.alt || 'ootd') + '/800/1000';
  };

  /* ---------- 穿搭卡片 ---------- */
  function lookCardHTML(look, index) {
    const liked = Data.isLiked(look.id);
    const saved = Data.isSaved(look.id);
    const ratio = RATIOS[index % RATIOS.length];
    const likeCount = (Number(look.likes) || 0) + (liked ? 1 : 0);
    const items = Array.isArray(look.items) ? look.items : [];
    return '' +
      '<div class="masonry-item">' +
        '<article class="look-card">' +
          '<div class="look-card-media" style="aspect-ratio:' + ratio + '">' +
            '<a href="#look-' + esc(look.id) + '" data-action="open-look" data-id="' + esc(look.id) + '" aria-label="查看 ' + esc(look.title) + '">' +
              '<img src="' + esc(look.image) + '" alt="' + esc(look.title) + '" loading="lazy" onerror="imgFallback(this)">' +
            '</a>' +
            '<span class="look-badge">' + esc(look.style) + '</span>' +
            '<button class="look-save' + (saved ? ' active' : '') + '" data-action="save-look" data-id="' + esc(look.id) + '" aria-label="收藏穿搭" title="收藏">' + ICONS.bookmark + '</button>' +
          '</div>' +
          '<div class="look-card-body">' +
            '<a href="#look-' + esc(look.id) + '" data-action="open-look" data-id="' + esc(look.id) + '"><h3 class="look-card-title">' + esc(look.title) + '</h3></a>' +
            '<div class="look-card-author">' +
              '<img src="' + esc(look.avatar) + '" alt="" loading="lazy" onerror="imgFallback(this)">' +
              '<span>' + esc(look.author) + ' · ' + esc(look.date) + '</span>' +
            '</div>' +
            '<div class="look-card-foot">' +
              '<button class="stat' + (liked ? ' liked' : '') + '" data-action="like-look" data-id="' + esc(look.id) + '" aria-label="点赞">' + ICONS.heart + '<span>' + fmtNum(likeCount) + '</span></button>' +
              '<span class="item-count">' + items.length + ' 件单品</span>' +
            '</div>' +
          '</div>' +
        '</article>' +
      '</div>';
  }

  function renderLooks(target, looks) {
    if (!target) return;
    if (!looks.length) {
      target.innerHTML = '<div class="empty" style="column-span:all"><h3 class="h3">没有找到相关穿搭</h3><p>换个关键词或筛选条件试试吧</p></div>';
      return;
    }
    target.innerHTML = looks.map(lookCardHTML).join('');
  }

  /* ---------- 弹窗 ---------- */
  function getModal() {
    let modal = $('#modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal';
      modal.className = 'modal';
      modal.innerHTML = '<div class="modal-backdrop" data-action="close-modal"></div><div class="modal-panel" id="modal-panel"></div>';
      document.body.appendChild(modal);
    }
    return modal;
  }
  function openModal(html) {
    const modal = getModal();
    $('#modal-panel').innerHTML = html;
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    const modal = $('#modal');
    if (modal) { modal.classList.remove('open'); document.body.style.overflow = ''; }
  }

  function commentHTML(c) {
    return '<div class="comment">' +
      '<img src="' + esc(c.avatar) + '" alt="" onerror="imgFallback(this)">' +
      '<div class="comment-body"><strong>' + esc(c.author) + '</strong>' +
      '<p>' + esc(c.text) + '</p><span class="tiny">' + esc(c.date) + '</span></div></div>';
  }

  function openLookModal(id) {
    const look = Data.getLookById(id);
    if (!look) { toast('内容不存在'); return; }
    const liked = Data.isLiked(look.id);
    const saved = Data.isSaved(look.id);
    const comments = Data.getLookComments(look.id);
    const items = Array.isArray(look.items) ? look.items : [];
    const tags = Array.isArray(look.tags) ? look.tags : [];

    const itemRows = items.map(function (it) {
      const buyHref = TB.normalizeBuyLink(it.link) || (/^https?:/i.test(it.link || '') ? it.link : '');
      return '<div class="item-row"><div class="item-row-info">' +
        '<strong>' + esc(it.name) + '</strong>' +
        '<span>' + esc(it.brand) + shopBadgeHTML(it.link) + '</span>' +
        (buyHref ? '<a class="buy-link" href="' + esc(buyHref) + '" target="_blank" rel="noopener noreferrer">前往购买 ' + ICONS.external + '</a>' : '') +
        shopSearchHTML(it.name, it.brand) +
        '</div><span class="item-row-price">' + esc(it.price) + '</span></div>';
    }).join('');

    openModal('' +
      '<button class="modal-close" data-action="close-modal" aria-label="关闭">' + ICONS.close + '</button>' +
      '<div class="modal-media"><img src="' + esc(look.image) + '" alt="' + esc(look.title) + '" onerror="imgFallback(this)"></div>' +
      '<div class="modal-info">' +
        '<div class="modal-style">' + esc(look.style) + ' · ' + esc(look.season) + '</div>' +
        '<h2 class="modal-title">' + esc(look.title) + '</h2>' +
        '<div class="modal-author"><img src="' + esc(look.avatar) + '" alt="" onerror="imgFallback(this)">' +
          '<div><strong>' + esc(look.author) + '</strong><span>' + esc(look.handle) + ' · ' + esc(look.date) + '</span></div></div>' +
        '<p class="modal-note">' + esc(look.note) + '</p>' +
        '<div class="modal-tags">' + tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<div class="items-head">单品清单 · ' + items.length + ' 件</div>' +
        (itemRows || '<p class="muted" style="font-size:13px">暂未添加单品</p>') +
        '<div class="modal-actions">' +
          '<button class="btn btn-sm ' + (liked ? '' : 'btn-outline') + '" data-action="like-look" data-id="' + esc(look.id) + '">' + ICONS.heart + ' ' + (liked ? '已喜欢' : '喜欢') + '</button>' +
          '<button class="btn btn-sm btn-outline" data-action="save-look" data-id="' + esc(look.id) + '">' + ICONS.bookmark + ' ' + (saved ? '已收藏' : '收藏') + '</button>' +
        '</div>' +
        '<div class="comments-block">' +
          '<div class="items-head">评论 · ' + comments.length + '</div>' +
          '<div id="look-comments">' + (comments.map(commentHTML).join('') || '<p class="tiny">还没有评论，来说说你的看法</p>') + '</div>' +
          '<form class="comment-form" data-form="look-comment" data-id="' + esc(look.id) + '">' +
            '<input name="text" placeholder="写下你的穿搭心得…" required maxlength="300" aria-label="评论内容">' +
            '<button class="btn btn-sm" type="submit">发送</button>' +
          '</form>' +
        '</div>' +
      '</div>');
  }

  /* ---------- 社区帖子：一个帖子可以打多个 tag ---------- */
  function postTagBadges(post, limit) {
    const tags = Data.itemTagNames(post);
    if (!tags.length) return '<span class="post-cat">' + esc(post.category || '灵感讨论') + '</span>';
    const max = limit || tags.length;
    return tags.slice(0, max).map(function (t) {
      return '<button type="button" class="post-tag post-tag-link" data-action="enter-tag" data-tag="' + esc(t) + '" title="进入 #' + esc(t) + ' 社区">#' + esc(t) + '</button>';
    }).join('') + (tags.length > max ? '<span class="post-tag post-tag-more">+' + (tags.length - max) + '</span>' : '');
  }

  function postCardHTML(post) {
    const comments = Data.getPostComments(post.id);
    return '<article class="post-card" data-action="open-post" data-id="' + esc(post.id) + '" tabindex="0" role="button">' +
      '<div class="post-tags">' + postTagBadges(post, 3) + '</div>' +
      '<h3 class="post-title">' + esc(post.title) + '</h3>' +
      '<p class="post-excerpt">' + esc(post.content) + '</p>' +
      '<div class="post-foot">' +
        '<div class="post-author"><img src="' + esc(post.avatar) + '" alt="" onerror="imgFallback(this)">' +
          '<div><strong>' + esc(post.author) + '</strong> <span>· ' + esc(post.date) + '</span></div></div>' +
        '<div class="post-stats">' +
          '<span class="stat">' + ICONS.eye + fmtNum(post.views) + '</span>' +
          '<span class="stat">' + ICONS.comment + comments.length + '</span>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function openPostModal(id) {
    const post = Data.getPosts().find(function (p) { return p.id === id; });
    if (!post) { toast('话题不存在'); return; }
    const comments = Data.getPostComments(post.id);
    openModal('' +
      '<button class="modal-close" data-action="close-modal" aria-label="关闭">' + ICONS.close + '</button>' +
      '<div class="modal-info" style="grid-column:1/-1">' +
        '<div class="post-tags">' + postTagBadges(post) + '</div>' +
        '<h2 class="modal-title" style="margin-top:14px">' + esc(post.title) + '</h2>' +
        '<div class="modal-author"><img src="' + esc(post.avatar) + '" alt="" onerror="imgFallback(this)">' +
          '<div><strong>' + esc(post.author) + '</strong><span>' + esc(post.date) + ' · ' + fmtNum(post.views) + ' 次浏览</span></div></div>' +
        '<p class="post-detail-content">' + esc(post.content) + '</p>' +
        '<div class="comments-block">' +
          '<div class="items-head">回复 · ' + comments.length + '</div>' +
          '<div id="post-comments">' + (comments.map(commentHTML).join('') || '<p class="tiny">还没有回复，来聊聊吧</p>') + '</div>' +
          '<form class="comment-form" data-form="post-comment" data-id="' + esc(post.id) + '">' +
            '<input name="text" placeholder="说说你的想法…" required maxlength="300" aria-label="回复内容">' +
            '<button class="btn btn-sm" type="submit">回复</button>' +
          '</form>' +
        '</div>' +
      '</div>');
  }

  // 标签选择器：一篇话题 / 一套穿搭可以同时选中多个社区 tag
  function tagPickerHTML(selected, id) {
    const chosen = selected || [];
    return Data.getTags().map(function (t) {
      const on = chosen.indexOf(t.name) > -1;
      return '<button type="button" class="tag-pick' + (on ? ' active' : '') +
        '" data-action="toggle-tag-pick" data-tag="' + esc(t.name) + '">' + esc(t.name) + '</button>';
    }).join('') + (id ? '<span class="tag-picker-slot" id="' + esc(id) + '"></span>' : '');
  }

  function openNewPostModal() {
    const preset = currentCommunityTag ? [currentCommunityTag] : [];
    openModal('' +
      '<button class="modal-close" data-action="close-modal" aria-label="关闭">' + ICONS.close + '</button>' +
      '<div class="modal-info" style="grid-column:1/-1">' +
        '<div class="modal-style">COMMUNITY</div>' +
        '<h2 class="modal-title">发起话题</h2>' +
        '<form data-form="new-post">' +
          '<div class="field"><label for="np-title">话题标题 <span class="req">*</span></label><input id="np-title" name="title" required maxlength="60" placeholder="例如：小个子的显高穿搭公式"></div>' +
          '<div class="field"><label for="np-cat">分类</label><select id="np-cat" name="category"><option>穿搭技巧</option><option>灵感讨论</option><option>单品测评</option><option>求推荐</option></select></div>' +
          '<div class="field"><label>发布到社区（可多选）</label>' +
            '<div class="tag-picker" id="np-tag-picker">' + tagPickerHTML(preset) + '</div>' +
            '<div class="tag-create-inline"><input id="np-new-tag" maxlength="12" placeholder="新建社区 Tag"><button type="button" class="btn btn-outline btn-sm" data-action="add-inline-tag">添加</button></div>' +
            '<div class="field-hint">一篇话题可以打多个 tag，会同时出现在对应社区。</div>' +
          '</div>' +
          '<div class="field"><label for="np-content">正文内容 <span class="req">*</span></label><textarea id="np-content" name="content" required maxlength="1200" placeholder="分享你的穿搭心得…" style="min-height:160px"></textarea></div>' +
          '<button class="btn btn-block" type="submit">发布话题</button>' +
        '</form>' +
      '</div>');
  }

  /* ---------- 发布 OOTD 表单 ---------- */
  function initShareForm() {
    const form = $('#share-form');
    if (!form) return;
    const itemsBox = $('#items-box');
    const addBtn = $('#add-item');
    const imageInput = $('#look-image');
    const imagePreview = $('#image-preview');
    let imageData = '';

    // 多 tag 选择器：默认选中当前风格，发布后这套穿搭会进入所有选中的社区
    const tagPicker = $('#share-tag-picker');
    const styleSelect = $('#s-style');
    if (tagPicker) {
      tagPicker.innerHTML = tagPickerHTML(styleSelect ? [styleSelect.value] : ['极简']);
      if (styleSelect) {
        styleSelect.addEventListener('change', function () {
          const btn = Array.prototype.find.call(tagPicker.querySelectorAll('.tag-pick'), function (b) {
            return b.dataset.tag === styleSelect.value;
          });
          if (btn) btn.classList.add('active');
        });
      }
    }

    function itemRowHTML() {
      return '<div class="item-editor">' +
        '<div class="item-editor-head"><strong>单品 <span class="item-index"></span></strong>' +
        '<button type="button" class="remove-item" data-action="remove-item">移除</button></div>' +
        '<div class="form-row">' +
          '<div class="field"><label>单品名称 <span class="req">*</span></label><input name="item-name" placeholder="例如：廓形羊毛西装" required></div>' +
          '<div class="field"><label>品牌</label><input name="item-brand" placeholder="例如：COS"></div>' +
        '</div>' +
        '<div class="form-row">' +
          '<div class="field"><label>价格</label><input name="item-price" placeholder="例如：¥1,290"></div>' +
          '<div class="field"><label>购买链接（支持淘宝 / 天猫）</label><input name="item-link" placeholder="粘贴商品链接，如 item.taobao.com/item.htm?id=…"><div class="taobao-hint" data-taobao-hint></div></div>' +
        '</div>' +
      '</div>';
    }
    function refreshIndex() {
      $$('.item-editor', itemsBox).forEach(function (row, i) {
        $('.item-index', row).textContent = i + 1;
      });
    }
    function addRow() {
      itemsBox.insertAdjacentHTML('beforeend', itemRowHTML());
      refreshIndex();
    }
    addBtn.addEventListener('click', addRow);
    if (!itemsBox.children.length) addRow();

    itemsBox.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-action="remove-item"]');
      if (!btn) return;
      if (itemsBox.children.length <= 1) { toast('至少保留一件单品'); return; }
      btn.closest('.item-editor').remove();
      refreshIndex();
    });

    // 淘宝/天猫链接实时识别提示
    itemsBox.addEventListener('input', function (e) {
      if (!e.target.matches('[name="item-link"]')) return;
      const row = e.target.closest('.item-editor');
      const hint = row && $('[data-taobao-hint]', row);
      if (!hint) return;
      const val = e.target.value.trim();
      if (!val) { hint.className = 'taobao-hint'; hint.innerHTML = ''; return; }
      if (!TB.detectPlatform || !TB.detectPlatform(val)) {
        hint.className = 'taobao-hint is-muted';
        hint.innerHTML = '普通链接 · 发布后仍会为单品生成「搜同款」淘宝入口';
        return;
      }
      const platform = TB.detectPlatform(val);
      const id = TB.extractItemId ? TB.extractItemId(val) : '';
      hint.className = 'taobao-hint is-ok';
      hint.innerHTML = '<span class="shop-badge ' + (platform === '天猫' ? 'badge-tmall' : 'badge-taobao') + '">' + esc(platform) + '</span> 已识别' +
        (id ? ' · 商品 ID ' + esc(id) : '') + ' · 发布后可一键购买';
    });

    imageInput.addEventListener('change', function () {
      const file = imageInput.files && imageInput.files[0];
      if (!file) return;
      if (file.type.indexOf('image/') !== 0) { toast('请选择图片文件'); return; }
      compressImage(file, 1100, function (dataUrl) {
        if (!dataUrl) { toast('图片读取失败'); return; }
        imageData = dataUrl;
        imagePreview.src = dataUrl;
        imagePreview.classList.add('show');
      });
    });

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      const Cloud = global.OOTDCloud;
      if (!Cloud) { toast('云服务未加载，请刷新页面'); return; }

      // Auth gate：未登录先去登录，登录后带 back 参数回来继续发布
      const session = await Cloud.getSession();
      if (!session.user) {
        toast('请先登录后再发布');
        setTimeout(function () {
          global.location.href = 'login.html?back=' + encodeURIComponent('share.html');
        }, 700);
        return;
      }

      const fd = new FormData(form);
      const imageUrl = String(fd.get('image-url') || '').trim();
      const finalImage = imageData || imageUrl;
      if (!finalImage) { toast('请上传图片或填写图片链接'); return; }

      const items = $$('.item-editor', itemsBox).map(function (row) {
        const get = function (name) { return String((row.querySelector('[name="' + name + '"]') || {}).value || '').trim(); };
        return {
          name: get('item-name'), brand: get('item-brand'),
          price: get('item-price'), link: get('item-link')
        };
      }).filter(function (it) { return it.name; });

      const visibility = (form.querySelector('[name="visibility"]:checked') || {}).value || 'public';
      const chosenTags = tagPicker
        ? $$('.tag-pick.active', tagPicker).map(function (b) { return b.dataset.tag; })
        : [];
      const styleValue = String(fd.get('style') || '极简');
      const communityTags = Data.withTags(chosenTags, [styleValue]);
      const look = {
        title: String(fd.get('title') || '').trim(),
        image_url: finalImage,
        style: styleValue,
        occasion: String(fd.get('occasion') || ''),
        season: String(fd.get('season') || ''),
        city: String(fd.get('city') || ''),
        note: String(fd.get('note') || '').trim(),
        items: items,
        tags: communityTags.map(function (t) { return '#' + t; }),
        visibility: visibility
      };

      const submitBtn = form.querySelector('[type="submit"]');
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '发布中…'; }
      const res = await Cloud.addLook(look);
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '发布这套 OOTD'; }
      if (!res.ok) { toast(res.error); return; }

      toast(visibility === 'public' ? '发布成功！已同步到社区灵感库' : '发布成功！已存入你的隐藏穿搭');
      setTimeout(function () {
        global.location.href = visibility === 'public' ? 'explore.html?new=1' : 'me.html';
      }, 900);
    });
  }

  function compressImage(file, maxW, cb) {
    const reader = new FileReader();
    reader.onload = function (e) {
      const im = new Image();
      im.onload = function () {
        const scale = Math.min(1, maxW / (im.width || maxW));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(im.width * scale);
        canvas.height = Math.round(im.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) { cb(null); return; }
        ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
        cb(canvas.toDataURL('image/jpeg', 0.78));
      };
      im.onerror = function () { cb(null); };
      im.src = e.target.result;
    };
    reader.onerror = function () { cb(null); };
    reader.readAsDataURL(file);
  }

  function avatarBySeed(seed) {
    let sum = 0;
    for (let i = 0; i < seed.length; i++) sum += seed.charCodeAt(i);
    return 'https://i.pravatar.cc/100?img=' + (sum % 70 + 1);
  }

  /* ---------- 本周热门单品：商品卡统一渲染（编辑精选 + 淘宝快照/官方实时） ---------- */
  // 两类数据源归一化到同一张 product-card：hot 项用 link，淘宝项用 buyUrl/platform
  function productCardHTML(it) {
    const buyUrl = it.buyUrl || it.link || '';
    const platform = it.platform || (buyUrl ? (/tmall/i.test(buyUrl) ? '天猫' : '淘宝') : '');
    const tag = it.tag || '本周热门';
    const meta = it.brand + (it.sales ? ' · ' + it.sales : '');
    return '<article class="product-card">' +
      '<div class="product-media"><img src="' + esc(it.image) + '" alt="' + esc(it.name) + '" loading="lazy" onerror="imgFallback(this)">' +
      '<button type="button" class="product-tryon" data-action="open-fitting" data-source="hot" data-name="' + esc(it.name) + '" data-brand="' + esc(it.brand || '') + '" data-price="' + esc(it.price) + '" data-image="' + esc(it.image || '') + '" data-category="' + esc(it.category || '') + '">试穿</button></div>' +
      '<div class="product-body"><span class="product-tag">' + esc(tag) + shopBadgeHTML(platform) + '</span>' +
      '<div class="product-name">' + esc(it.name) + '</div><div class="product-brand">' + esc(meta) + '</div>' +
      '<div class="product-foot"><span class="product-price">' + esc(it.price) + '</span>' +
      '<span class="product-actions">' +
      (buyUrl
        ? '<a class="shop-search" href="' + esc(buyUrl) + '" target="_blank" rel="noopener noreferrer">' + (it.buyUrl ? '去购买 ' : '搜同款 ') + ICONS.external + '</a>'
        : shopSearchHTML(it.name, it.brand)) +
      '<button type="button" class="product-add-icon" data-action="shop-add-hot" data-name="' + esc(it.name) + '" data-brand="' + esc(it.brand || '') + '" data-price="' + esc(it.price) + '" data-image="' + esc(it.image || '') + '" aria-label="加入购物车">+</button>' +
      '</span></div></div></article>';
  }

  let liveFinds = []; // 官方 API 实时数据（有凭证时），否则为空用快照
  function renderShopGrid() {
    const grid = $('#hot-items');
    if (!grid) return;
    const hot = Data.getHotItems() || [];
    const finds = liveFinds.length ? liveFinds : (Data.getTaobaoFinds() || []);
    const merged = hot.concat(finds.map(function (it) {
      return {
        name: it.name, brand: it.brand, price: it.price, image: it.image,
        tag: it.tag, platform: it.platform, sales: it.sales, buyUrl: it.buyUrl
      };
    }));
    grid.innerHTML = merged.map(productCardHTML).join('');
    const stamp = $('#finds-stamp');
    if (stamp) stamp.textContent = liveFinds.length ? '官方 API · 实时' : '数据采集 · 2026.11.24';
    const note = $('#finds-note');
    if (note) note.textContent = liveFinds.length
      ? '※ 部分商品数据来自淘宝联盟官方接口（实时），价格与佣金以淘宝页面为准。'
      : '※ 部分商品为公开网页检索到的活动价快照，仅作选品参考；实际价格、库存以淘宝搜索结果页为准。';
  }

  function loadFinds() {
    renderShopGrid(); // 先出内容，避免空白
    const API = global.TaobaoAPI;
    if (!API) return;
    API.status().then(function (s) {
      if (!s.configured) return null; // 未配置凭证，保持快照
      return API.search('秋冬穿搭', { size: 20, sort: 'total_sales_des' });
    }).then(function (items) {
      if (!items || !items.length) return;
      // 归一化官方数据 → 统一卡片结构
      liveFinds = items.map(function (x) {
        return {
          name: x.title, brand: x.shop || '淘宝好物', price: x.price,
          image: x.image, platform: /tmall/i.test(x.buyUrl) ? '天猫' : '淘宝',
          sales: x.volume ? ('月销 ' + fmtNum(Math.round(x.volume))) : '',
          tag: x.coupon ? '有券' : '热销', buyUrl: x.buyUrl
        };
      }).filter(function (x) { return x.name && x.image; });
      if (liveFinds.length) renderShopGrid();
    }).catch(function () { /* 失败静默保留快照 */ });
  }

  /* ---------- 页面初始化 ---------- */
  /* ---------- 首页 Hero 图片轮播：每个风格的喜爱榜榜首 ---------- */
  function initHeroCarousel() {
    const dotsBox = $('#hero-dots');
    const counter = $('#hero-counter');
    const caption = $('#hero-caption');
    const hero = $('#home-hero');
    const carousel = $('#hero-carousel');
    const slidesBox = $('#hero-slides');
    const reduceMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let idx = 0;
    let timer = null;

    function pad(n) { return String(n).padStart(2, '0'); }
    function slideEls() { return $$('.hero-media', slidesBox); }

    // 每次点赞/云端数据到达后重建轮播，图源始终来自各风格喜爱榜第一名
    function renderSlides() {
      if (!slidesBox) return;
      const leaders = allStyleLeaders();
      if (!leaders.length) return;
      slidesBox.innerHTML = leaders.map(function (entry, i) {
        const meta = STYLE_META[entry.style];
        return '<img class="hero-media' + (i === 0 ? ' active' : '') + '"' +
          ' src="' + esc(entry.look.image) + '"' +
          ' data-caption="' + esc((meta ? meta.en : entry.style) + ' / ' + entry.style + '喜爱榜 TOP1') + '"' +
          ' data-look-id="' + esc(entry.look.id) + '" data-style="' + esc(entry.style) + '"' +
          ' alt="' + esc(entry.style + '喜爱榜第一：' + entry.look.title) + '" onerror="imgFallback(this)">';
      }).join('');
      if (dotsBox) {
        dotsBox.innerHTML = leaders.map(function (entry, i) {
          return '<button type="button" class="hero-dot' + (i === 0 ? ' active' : '') +
            '" data-hero-index="' + i + '" aria-label="' + esc(entry.style + '喜爱榜第一') + '"></button>';
        }).join('');
      }
      idx = 0;
      paint();
    }

    function paint() {
      const list = slideEls();
      if (!list.length) return;
      list.forEach(function (s, i) { s.classList.toggle('active', i === idx); });
      if (dotsBox) Array.prototype.forEach.call(dotsBox.children, function (d, i) { d.classList.toggle('active', i === idx); });
      if (counter) counter.textContent = pad(idx + 1) + ' / ' + pad(list.length);
      if (caption) caption.textContent = list[idx].dataset.caption || '';
    }
    function go(n) { const len = slideEls().length; if (!len) return; idx = (n + len) % len; paint(); }
    function stop() { if (timer) { clearInterval(timer); timer = null; } }
    function play() { stop(); if (!reduceMotion) timer = setInterval(function () { go(idx + 1); }, 5200); }

    if (carousel) carousel.addEventListener('click', function (e) {
      const prev = e.target.closest('[data-hero="prev"]');
      const next = e.target.closest('[data-hero="next"]');
      const dot = e.target.closest('[data-hero-index]');
      if (prev) go(idx - 1);
      else if (next) go(idx + 1);
      else if (dot) go(Number(dot.dataset.heroIndex));
      else return;
      play();
    });
    if (slidesBox) slidesBox.addEventListener('click', function (e) {
      const img = e.target.closest('.hero-media[data-look-id]');
      if (img) openLookModal(img.dataset.lookId);
    });
    if (hero) {
      hero.addEventListener('mouseenter', stop);
      hero.addEventListener('mouseleave', play);
      hero.addEventListener('focusin', stop);
      hero.addEventListener('focusout', function (e) { if (!hero.contains(e.relatedTarget)) play(); });
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else play();
    });
    heroRefresh = renderSlides;
    renderSlides();
    play();
  }

  /* ---------- 首页风格喜爱榜 ---------- */
  function renderStyleLeaderboard() {
    const box = $('#style-leaderboard');
    if (!box) return;
    const leaders = allStyleLeaders();
    box.innerHTML = leaders.map(function (entry, i) {
      const meta = STYLE_META[entry.style];
      return '<a class="leader-card" href="explore.html?style=' + encodeURIComponent(entry.style) + '"' +
        ' data-style="' + esc(entry.style) + '" aria-label="查看' + esc(entry.style) + '喜爱榜">' +
        '<div class="leader-media"><img src="' + esc(entry.look.image) + '" alt="' + esc(entry.look.title) + '" loading="lazy" onerror="imgFallback(this)">' +
        '<span class="leader-rank">TOP 1</span></div>' +
        '<div class="leader-body"><span class="eyebrow">' + esc(meta ? meta.en : entry.style) + '</span>' +
        '<h3 class="leader-style">' + esc(entry.style) + '</h3>' +
        '<p class="leader-title">' + esc(entry.look.title) + '</p>' +
        '<span class="leader-likes">' + ICONS.heart + fmtNum(entry.likes) + ' 人喜欢</span></div>' +
        '</a>';
    }).join('');
  }

  /* ---------- 单个风格社区喜爱榜 TOP3 ---------- */
  function renderCommunityLeaderboard(tagName) {
    const wrap = $('#community-leaderboard-wrap');
    const box = $('#community-leaderboard');
    if (!wrap || !box) return;
    const looks = rankLooks(allLooks().filter(function (l) {
      return l.style === tagName || (Array.isArray(l.tags) && l.tags.indexOf(tagName) > -1);
    }), 3);
    if (!looks.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    box.innerHTML = looks.map(function (look, i) {
      return '<a class="leader-card leader-card-sm" href="#look-' + esc(look.id) + '" data-action="open-look" data-id="' + esc(look.id) + '">' +
        '<div class="leader-media"><img src="' + esc(look.image) + '" alt="' + esc(look.title) + '" loading="lazy" onerror="imgFallback(this)">' +
        '<span class="leader-rank">NO.' + (i + 1) + '</span></div>' +
        '<div class="leader-body"><h3 class="leader-title">' + esc(look.title) + '</h3>' +
        '<span class="leader-likes">' + ICONS.heart + fmtNum(effectiveLikes(look)) + '</span></div></a>';
    }).join('');
  }

  /* ---------- 首页时尚杂志 ---------- */
  const MAGAZINE_COVER = {
    id: 'cover',
    column: 'COVER STORY · 封面故事',
    title: '冬天的答案，是穿得「少」一点',
    image: 'https://images.unsplash.com/photo-1487222477894-8943e31ef7b2?auto=format&fit=crop&w=1200&q=85',
    paragraphs: [
      '冬天最容易犯的错，是把「保暖」和「层层堆叠」划上等号。其实真正高级的冬季造型，往往只靠三件单品：一件有廓形的外套、一件质感好的内搭、一条合身的裤子。',
      '第一原则是让外层决定整体轮廓。茧型大衣、直筒风衣或利落的短夹克，选一件就够；内搭尽量贴身、颜色收敛，让视觉有松有紧。第二原则是颜色不超过三种，用同色系的深浅变化代替撞色。',
      '最后是配饰的克制。一条围巾、一只结构感手袋，比满身 logo 更有说服力。少一点堆叠，不是少一点温度，而是把注意力留给真正值得被看见的部分。'
    ]
  };
  const MAGAZINE_STORIES = [
    {
      id: 'layering',
      column: '搭配圣经 / STYLE GUIDE',
      title: '叠穿，不是把衣服一件件套上去',
      excerpt: '从内搭到外套，讲清楚层次、比例与颜色的三个规则。',
      image: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1200&q=85',
      paragraphs: [
        '叠穿的核心是「露」。内搭比外套长一点、袖口露出一点、领口错开一点——这三分之一的露出，决定了整套造型有没有层次。',
        '比例上记住内紧外松：贴身针织配廓形外套，或宽松衬衫配短夹克。如果内外都松，人就容易被衣服吞掉。',
        '颜色则建议控制在三个以内，用同色系深浅制造层次。想出错，就先从中性色开始练手。'
      ]
    },
    {
      id: 'neutral',
      column: '色彩报告 / COLOR REPORT',
      title: '高级灰的正确打开方式',
      excerpt: '把黑白灰穿得不无聊，关键在材质，而不在颜色。',
      image: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=1200&q=85',
      paragraphs: [
        '同样是灰色，羊毛的哑光、丝质的微光、皮革的冷硬，呈现的气质完全不同。把「颜色」换成「材质」来思考，基础色也能层次分明。',
        '一套全灰造型里，至少安排一种带光泽的材质——真丝衬衫、缎面半裙或漆皮鞋，让光在身上停下来。',
        '最后用一点暖调点缀：驼色围巾、金色耳饰，都能让灰色显得温柔而不是冷淡。'
      ]
    },
    {
      id: 'archive',
      column: '单品档案 / THE ARCHIVE',
      title: '一件白衬衫的十种可能',
      excerpt: '从通勤到周末，衣橱里最被低估的那件基础款。',
      image: 'https://images.unsplash.com/photo-1509631179647-0177331693ae?auto=format&fit=crop&w=1200&q=85',
      paragraphs: [
        '白衬衫的厉害之处，是它既能正式也能松弛。扣到最上面一颗配西装裤，是会议室里的利落；敞着领口卷起袖子配牛仔裤，就是周末的随意。',
        '想穿得不一样，先从版型入手：oversize 适合叠穿，修身款适合塞进高腰裤。领口、袖口、下摆，三个细节决定气质。',
        '它也是最好的「外套内搭」——套在针织背心或连衣裙外面，一件衣服就有了两种季节。'
      ]
    }
  ];

  function renderMagazine() {
    const box = $('#magazine-stories');
    if (!box) return;
    box.innerHTML = MAGAZINE_STORIES.map(function (a, i) {
      return '<article class="magazine-story" data-action="mag-article" data-mag="' + esc(a.id) + '" tabindex="0" role="button">' +
        '<div class="magazine-story-top"><span class="magazine-story-index">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<span class="magazine-story-col">' + esc(a.column) + '</span></div>' +
        '<h3 class="magazine-story-title">' + esc(a.title) + '</h3>' +
        '<p class="magazine-story-excerpt">' + esc(a.excerpt) + '</p>' +
        '<span class="magazine-story-link">READ STORY <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" style="width:13px;height:13px"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></span>' +
      '</article>';
    }).join('');
  }

  function openMagazineArticle(id) {
    const a = id === 'cover' ? MAGAZINE_COVER : MAGAZINE_STORIES.find(function (s) { return s.id === id; });
    if (!a) return;
    openModal('' +
      '<button class="modal-close" data-action="close-modal" aria-label="关闭">' + ICONS.close + '</button>' +
      '<div class="modal-info" style="grid-column:1/-1">' +
        '<span class="eyebrow">' + esc(a.column) + '</span>' +
        '<h2 class="modal-title" style="margin-top:12px">' + esc(a.title) + '</h2>' +
        '<img class="mag-article-image" src="' + esc(a.image) + '" alt="" onerror="imgFallback(this)">' +
        a.paragraphs.map(function (p) { return '<p class="post-detail-content">' + esc(p) + '</p>'; }).join('') +
      '</div>');
  }

  function initHome() {
    initHeroCarousel();
    renderStyleLeaderboard();
    renderMagazine();
    renderLooks($('#featured-looks'), allLooks().slice(0, 8));
    // 云端公开穿搭到达后，合并到精选流
    loadCloudLooks().then(function () {
      renderLooks($('#featured-looks'), allLooks().slice(0, 8));
      renderStyleLeaderboard();
      if (heroRefresh) heroRefresh();
    }).catch(function () {});
    // 本周热门单品：编辑精选 + 淘宝同款统一网格，渲染快照后再尝试官方 API 实时数据
    loadFinds();
    const postsBox = $('#home-posts');
    if (postsBox) postsBox.innerHTML = Data.getPosts().slice(0, 3).map(postCardHTML).join('');

    $$('.category-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        const style = chip.dataset.style;
        global.location.href = 'explore.html?style=' + encodeURIComponent(style);
      });
    });
  }

  // 风格 → 主题：切换整套画风，让页面气质匹配穿搭风格
  const STYLE_META = {
    '极简': { en: 'MINIMAL', desc: '少即是多，黑白灰的克制美学。' },
    '街头': { en: 'STREET', desc: '不循规蹈矩，用撞色和廓形表达态度。' },
    '复古': { en: 'VINTAGE', desc: '旧时光的质感，暖调与怀旧的浪漫。' },
    '通勤': { en: 'COMMUTE', desc: '利落干练，都市职场的从容有度。' },
    '运动': { en: 'SPORT', desc: '动感与机能，把活力穿在身上。' },
    '日系': { en: 'JAPANESE', desc: '温柔松弛，自然系的不费力美学。' },
    'Y2K': { en: 'Y2K', desc: '千禧年的叛逆与闪烁，复古未来主义。' },
    '机能风': { en: 'TECHWEAR', desc: '功能至上，冷硬线条里的赛博想象。' },
    '暗黑系': { en: 'GOTH', desc: '暗夜里的浪漫，用黑色书写态度。' },
    '山系': { en: 'GORPCORE', desc: '把山野穿进城市，大地色的自由呼吸。' },
    '芭蕾风': { en: 'BALLETCORE', desc: '轻盈柔软，像云朵一样的粉色梦境。' },
    '老钱风': { en: 'OLD MONEY', desc: '不靠 logo 说话，静奢里藏着讲究。' },
    '汉服': { en: 'HANFU', desc: '衣冠华夏，把千年的风雅穿在身上。' },
    '洛丽塔': { en: 'LOLITA', desc: '蕾丝与缎带，甜美如茶的少女梦境。' },
    '新中式': { en: 'NEW CHINESE', desc: '取意不取形，东方美学的当代表达。' },
    'JK制服': { en: 'JK UNIFORM', desc: '藏蓝与百褶，青春里最元气的一页。' }
  };

  function applyTheme(style) {
    const meta = STYLE_META[style];
    document.body.setAttribute('data-style', meta ? style : '极简');

    const badge = $('#theme-badge');
    if (badge) {
      badge.innerHTML = meta
        ? '<span class="style-theme-badge">' + esc(style) + ' · ' + esc(meta.en) + '</span>'
        : '';
    }
    const title = $('#theme-title');
    if (title) title.textContent = meta ? style + '穿搭' : '灵感穿搭库';
    const lead = $('#theme-lead');
    if (lead) lead.textContent = meta ? meta.desc : '真实穿搭，可复制的灵感。点击任意一套，查看完整单品清单与购买链接。';
    document.title = (meta ? style + '穿搭' : '灵感穿搭库') + ' — OOTD STUDIO';
  }

  function initExplore() {
    const grid = $('#all-looks');
    const params = new URLSearchParams(global.location.search);
    const state = {
      style: params.get('style') || '全部',
      occasion: '全部',
      season: '全部',
      q: params.get('q') || '',
      tab: params.get('tab') === 'users' ? 'users' : 'looks'
    };
    applyTheme(state.style);

    function buildFilterRow(key, options, label) {
      return '<div class="filter-row"><span class="filter-label">' + label + '</span><div class="filter-options">' +
        options.map(function (opt) {
          return '<button class="filter-opt' + (state[key] === opt ? ' active' : '') + '" data-filter="' + key + '" data-value="' + esc(opt) + '">' + esc(opt) + '</button>';
        }).join('') + '</div></div>';
    }
    const filterBox = $('#filters');
    if (filterBox) {
      filterBox.innerHTML =
        '<div class="filter-row"><span class="filter-label">搜索</span>' +
          '<div class="search-wrap">' +
            '<div class="search-tabs" role="tablist">' +
              '<button class="search-tab' + (state.tab === 'looks' ? ' active' : '') + '" data-tab="looks" role="tab">穿搭</button>' +
              '<button class="search-tab' + (state.tab === 'users' ? ' active' : '') + '" data-tab="users" role="tab">用户</button>' +
            '</div>' +
            '<div class="search-box">' + ICONS.search + '<input id="explore-search" type="search" placeholder="' + (state.tab === 'users' ? '搜索用户昵称、风格或城市…' : '搜索穿搭、风格或单品…') + '" value="' + esc(state.q) + '" aria-label="搜索"></div>' +
          '</div>' +
        '</div>' +
        '<div id="look-filters">' +
          buildFilterRow('style', Data.STYLES, '风格') +
          buildFilterRow('occasion', Data.OCCASIONS, '场合') +
          buildFilterRow('season', Data.SEASONS, '季节') +
        '</div>';
    }
    // 用户结果容器（动态插入到瀑布流位置前）
    const resultsHost = $('#all-looks');
    let creatorGrid = document.createElement('div');
    creatorGrid.className = 'creator-grid';
    creatorGrid.id = 'creator-grid';
    creatorGrid.style.display = 'none';
    if (resultsHost && resultsHost.parentNode) resultsHost.parentNode.insertBefore(creatorGrid, resultsHost);

    function apply() {
      const q = (state.q || '').trim().toLowerCase();
      const meta = $('#result-meta');
      const lookFilters = $('#look-filters');
      if (state.tab === 'users') {
        // 用户搜索：隐藏穿搭筛选与瀑布流，展示创作者卡片
        if (lookFilters) lookFilters.style.display = 'none';
        if (grid) { grid.style.display = 'none'; grid.innerHTML = ''; }
        creatorGrid.style.display = '';
        const users = allCreators(state.q);
        creatorGrid.innerHTML = users.length
          ? users.map(creatorCardHTML).join('')
          : '<div class="empty"><h3 class="h3">没有找到相关用户</h3><p>换个昵称、风格或城市试试</p></div>';
        if (meta) meta.textContent = '共找到 ' + users.length + ' 位穿搭创作者' + (state.q ? ' · 关键词「' + state.q + '」' : '');
        return;
      }

      // 穿搭搜索
      if (lookFilters) lookFilters.style.display = '';
      creatorGrid.style.display = 'none';
      creatorGrid.innerHTML = '';
      if (grid) grid.style.display = '';
      const list = allLooks().filter(function (l) {
        if (state.style !== '全部' && l.style !== state.style) return false;
        if (state.occasion !== '全部' && l.occasion !== state.occasion) return false;
        if (state.season !== '全部' && l.season !== state.season) return false;
        if (!q) return true;
        const hay = [l.title, l.author, l.style, l.occasion, l.note,
          (l.items || []).map(function (i) { return i.name + i.brand; }).join(' ')
        ].join(' ').toLowerCase();
        return hay.indexOf(q) > -1;
      });
      renderLooks(grid, list);
      if (meta) meta.textContent = '共 ' + list.length + ' 套穿搭' + (state.q ? ' · 关键词「' + state.q + '」' : '');
    }

    document.addEventListener('click', function (e) {
      const tabBtn = e.target.closest('[data-tab]');
      if (tabBtn) {
        state.tab = tabBtn.dataset.tab;
        $$('[data-tab]').forEach(function (b) { b.classList.toggle('active', b === tabBtn); });
        const input = $('#explore-search');
        if (input) input.placeholder = state.tab === 'users' ? '搜索用户昵称、风格或城市…' : '搜索穿搭、风格或单品…';
        apply();
        return;
      }
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      state[btn.dataset.filter] = btn.dataset.value;
      $$('[data-filter="' + btn.dataset.filter + '"]').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      // 切换风格时，让整页画风同步切换
      if (btn.dataset.filter === 'style') applyTheme(state.style);
      apply();
    });
    document.addEventListener('input', function (e) {
      if (e.target.id === 'explore-search') { state.q = e.target.value; apply(); }
    });
    apply();
    // 云端公开穿搭 + 用户目录到达后重新筛选渲染
    loadCloudLooks().then(function () { apply(); }).catch(function () {});
    loadUserDirectory().then(function () { apply(); }).catch(function () {});
    if (params.get('new') === '1') toast('你的 OOTD 已发布到社区');
  }

  /* ---------- 标签社区：广场 + 单个社区 ---------- */
  let currentCommunityTag = '';
  let communityListFilter = 'all';

  function tagCardHTML(tag) {
    const stats = Data.getTagStats(tag.name);
    const meta = STYLE_META[tag.name];
    const en = tag.isBase && meta ? meta.en : 'COMMUNITY TAG';
    const desc = tag.desc || (tag.isBase ? (meta ? meta.desc : '') : '由 ' + (tag.creator || '社区成员') + ' 创建');
    return '<button type="button" class="community-card" data-action="open-community" data-tag="' + esc(tag.name) + '">' +
      '<span class="community-card-top"><span class="community-card-kind">' + (tag.isBase ? 'STYLE' : 'CUSTOM') + '</span>' +
        '<span class="community-card-en">' + esc(en) + '</span></span>' +
      '<h3 class="community-card-name">' + esc(tag.name) + '</h3>' +
      '<p class="community-card-desc">' + esc(desc) + '</p>' +
      '<span class="community-card-stats"><b>' + stats.total + '</b> 条内容 · ' + stats.looks + ' 套穿搭 / ' + stats.posts + ' 个话题</span>' +
      '<span class="community-card-go">进入社区 →</span>' +
      '</button>';
  }

  function renderCommunityGrid() {
    const grid = $('#tag-grid');
    if (!grid) return;
    const search = $('#tag-search');
    const q = String((search && search.value) || '').trim().toLowerCase();
    let tags = Data.getTags().filter(function (t) {
      return !q || t.name.toLowerCase().indexOf(q) > -1 || String(t.desc || '').toLowerCase().indexOf(q) > -1;
    });
    if (communityListFilter === 'base') tags = tags.filter(function (t) { return t.isBase; });
    if (communityListFilter === 'custom') tags = tags.filter(function (t) { return !t.isBase; });
    tags.sort(function (a, b) {
      if (a.isBase !== b.isBase) return a.isBase ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), 'zh-CN');
    });
    grid.innerHTML = tags.map(tagCardHTML).join('') ||
      '<div class="empty" style="grid-column:1/-1"><h3 class="h3">还没有这个标签</h3><p>试试创建一个属于你的社区</p>' +
      '<button class="btn btn-sm" data-action="open-new-tag">创建社区 Tag</button></div>';
  }

  function applyCommunityTheme(name) {
    const meta = STYLE_META[name];
    document.body.setAttribute('data-style', meta ? name : '极简');
    document.title = name + '社区 — OOTD STUDIO';
  }

  function enterCommunity(name, skipHistory) {
    currentCommunityTag = Data.normalizeTagName(name);
    if (!currentCommunityTag) return;
    const plaza = $('#community-plaza');
    const detail = $('#community-detail');
    if (plaza) plaza.hidden = true;
    if (detail) detail.hidden = false;
    applyCommunityTheme(currentCommunityTag);

    const tag = Data.getTags().find(function (t) { return t.name === currentCommunityTag; }) ||
      { name: currentCommunityTag, desc: '', isBase: false, creator: '社区成员' };
    const stats = Data.getTagStats(tag.name);
    const meta = STYLE_META[tag.name];
    const hero = $('#community-hero');
    if (hero) {
      hero.innerHTML = '' +
        '<span class="community-hero-kind">' + (tag.isBase ? 'STYLE COMMUNITY' : 'CUSTOM COMMUNITY') + '</span>' +
        '<h2 class="display">' + esc(tag.name) + '</h2>' +
        '<span class="community-hero-en">' + esc(meta ? meta.en : 'COMMUNITY TAG') + '</span>' +
        '<p class="lead">' + esc(tag.desc || (meta ? meta.desc : '由 ' + (tag.creator || '社区成员') + ' 创建的标签社区。')) + '</p>' +
        '<div class="community-hero-stats"><span><b>' + stats.looks + '</b> 套穿搭</span>' +
          '<span><b>' + stats.posts + '</b> 个话题</span><span>标签 #' + esc(tag.name) + '</span></div>';
    }
    renderCommunityLeaderboard(tag.name);
    renderLooks($('#community-looks'), Data.getLooksByTag(tag.name));
    const list = $('#post-list');
    if (list) {
      const posts = Data.getPostsByTag(tag.name);
      list.innerHTML = posts.map(postCardHTML).join('') ||
        '<div class="empty"><h3 class="h3">这个社区还没有话题</h3><p>来发起第一个话题吧</p></div>';
    }
    if (!skipHistory && global.history && history.pushState) {
      try { history.pushState({ tag: tag.name }, '', 'community.html?tag=' + encodeURIComponent(tag.name)); }
      catch (e) { /* 本地 file:// 环境不支持时忽略 */ }
    }
    if (global.scrollTo) global.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // 从帖子 / 详情里的 tag 进入对应社区：社区页内直接切换，其他页跳转到社区页
  function goToCommunityTag(name) {
    const tag = Data.normalizeTagName(name);
    if (!tag) return;
    const detail = $('#community-detail');
    if (detail) {
      closeModal();
      enterCommunity(tag);
    } else {
      closeModal();
      global.location.href = 'community.html?tag=' + encodeURIComponent(tag);
    }
  }

  function backToPlaza(skipHistory) {
    currentCommunityTag = '';
    const plaza = $('#community-plaza');
    const detail = $('#community-detail');
    if (plaza) plaza.hidden = false;
    if (detail) detail.hidden = true;
    document.body.setAttribute('data-style', '极简');
    document.title = '风格社区 — OOTD STUDIO';
    renderCommunityGrid();
    if (!skipHistory && global.history && history.pushState) {
      try { history.pushState({}, '', 'community.html'); }
      catch (e) { /* 本地 file:// 环境不支持时忽略 */ }
    }
    if (global.scrollTo) global.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function refreshTagPickers() {
    ['#share-tag-picker', '#np-tag-picker'].forEach(function (sel) {
      const picker = $(sel);
      if (!picker || !picker.childElementCount) return;
      const chosen = $$('.tag-pick.active', picker).map(function (b) { return b.dataset.tag; });
      picker.innerHTML = tagPickerHTML(chosen);
    });
  }

  // 所有页面都同步云端的自建 tag，保证发布页 / 话题弹窗也能选到
  async function loadCloudTagDirectory() {
    const Cloud = global.OOTDCloud;
    if (!Cloud || !Cloud.listTags) return;
    try {
      const res = await Cloud.listTags();
      if (!res.rows || !res.rows.length) return;
      Data.mergeCloudTags(res.rows);
      refreshTagPickers();
      if (document.body.dataset.page === 'community') {
        renderCommunityGrid();
        if (currentCommunityTag) enterCommunity(currentCommunityTag, true);
      }
    } catch (e) { /* 云服务不可用时使用本地标签 */ }
  }

  async function createCommunityTag(name, desc) {
    const clean = Data.normalizeTagName(name);
    if (!clean) { toast('请输入标签名称'); return false; }
    const Cloud = global.OOTDCloud;
    let session = { user: null };
    if (Cloud) {
      try { session = await Cloud.getSession(); }
      catch (e) { session = { user: null }; } // 云服务不可用时仍可本地创建
    }
    if (session.user && Cloud) {
      const res = await Cloud.createTag({ name: clean, description: desc });
      if (!res.ok) { toast(res.error || '创建失败'); return false; }
    }
    const local = Data.addTag({
      name: clean, desc: desc,
      creator: session.user ? (session.user.name || '我') : '我'
    });
    if (!local.ok && Data.getTagNames().indexOf(clean) === -1) {
      toast(local.error || '创建失败');
      return false;
    }
    toast(session.user
      ? '社区「' + clean + '」已创建'
      : '社区「' + clean + '」已创建（保存在本机，登录后同步）');
    return true;
  }

  function openNewTagModal() {
    openModal('' +
      '<button class="modal-close" data-action="close-modal" aria-label="关闭">' + ICONS.close + '</button>' +
      '<div class="modal-info" style="grid-column:1/-1">' +
        '<div class="modal-style">NEW COMMUNITY</div>' +
        '<h2 class="modal-title">创建社区 Tag</h2>' +
        '<form data-form="new-tag">' +
          '<div class="field"><label for="nt-name">标签名称 <span class="req">*</span></label><input id="nt-name" name="name" required maxlength="12" placeholder="例如：胶片感、通勤包控"></div>' +
          '<div class="field"><label for="nt-desc">社区简介</label><input id="nt-desc" name="desc" maxlength="60" placeholder="一句话介绍这个社区"></div>' +
          '<div class="field-hint">已有的风格标签无需重复创建。登录后新社区会同步到云端，所有人都能加入。</div>' +
          '<button class="btn btn-block" type="submit" style="margin-top:24px">创建并进入社区</button>' +
        '</form>' +
      '</div>');
  }

  function initCommunity() {
    renderCommunityGrid();
    const params = new URLSearchParams(global.location.search);
    const tag = params.get('tag');
    if (tag) enterCommunity(tag, true);
    const newBtn = $('#new-tag');
    if (newBtn) newBtn.addEventListener('click', openNewTagModal);
    const topicBtn = $('#community-new-topic');
    if (topicBtn) topicBtn.addEventListener('click', openNewPostModal);
    // 浏览器前进/后退时同步社区视图
    global.addEventListener('popstate', function () {
      const tag = new URLSearchParams(global.location.search).get('tag');
      if (tag) enterCommunity(tag, true); else backToPlaza(true);
    });
  }

  /* ---------- 全局事件委托 ---------- */
  document.addEventListener('click', function (e) {
    const el = e.target.closest('[data-action]');
    if (!el) {
      // 点击帖子卡片本身
      const post = e.target.closest('.post-card[data-id]');
      if (post) openPostModal(post.dataset.id);
      return;
    }
    const action = el.dataset.action;
    const id = el.dataset.id;

    if (action === 'open-look' || action === 'open-post') {
      e.preventDefault();
      if (action === 'open-look') openLookModal(id); else openPostModal(id);
      return;
    }
    if (action === 'close-modal') { closeModal(); return; }
    if (action === 'save-look') {
      e.preventDefault(); e.stopPropagation();
      const saved = Data.toggleSave(id);
      el.classList.toggle('active', saved);
      toast(saved ? '已收藏到你的灵感夹' : '已取消收藏');
      return;
    }
    if (action === 'like-look') {
      e.preventDefault(); e.stopPropagation();
      const liked = Data.toggleLike(id);
      el.classList.toggle('liked', liked);
      const countEl = el.querySelector('span');
      if (countEl && /^\d/.test(countEl.textContent)) {
        const look = Data.getLookById(id);
        countEl.textContent = fmtNum((Number(look && look.likes) || 0) + (liked ? 1 : 0));
      } else {
        el.innerHTML = ICONS.heart + ' ' + (liked ? '已喜欢' : '喜欢');
      }
      // 点赞会改变排名：同步刷新首页风格喜爱榜、轮播与当前社区榜单
      renderStyleLeaderboard();
      if (heroRefresh) heroRefresh();
      if (currentCommunityTag && $('#community-detail') && !$('#community-detail').hidden) {
        renderCommunityLeaderboard(currentCommunityTag);
      }
      return;
    }
    if (action === 'follow') {
      e.preventDefault();
      toggleFollow(id, el);
      return;
    }
    if (action === 'open-community') {
      e.preventDefault();
      enterCommunity(el.dataset.tag);
      return;
    }
    if (action === 'enter-tag') {
      e.preventDefault();
      e.stopPropagation();
      goToCommunityTag(el.dataset.tag);
      return;
    }
    if (action === 'mag-article') {
      e.preventDefault();
      openMagazineArticle(el.dataset.mag);
      return;
    }
    if (action === 'back-to-plaza') {
      e.preventDefault();
      backToPlaza();
      return;
    }
    if (action === 'open-new-tag') {
      e.preventDefault();
      openNewTagModal();
      return;
    }
    if (action === 'toggle-tag-pick') {
      e.preventDefault();
      el.classList.toggle('active');
      return;
    }
    if (action === 'add-inline-tag' || action === 'add-share-tag') {
      e.preventDefault();
      const isShare = action === 'add-share-tag';
      const input = $(isShare ? '#share-new-tag' : '#np-new-tag');
      const picker = $(isShare ? '#share-tag-picker' : '#np-tag-picker');
      if (!input || !picker) return;
      const name = Data.normalizeTagName(input.value);
      if (!name) { toast('请输入标签名称'); return; }
      if (Data.getTagNames().indexOf(name) > -1) { toast('这个标签已存在，直接选中即可'); return; }
      createCommunityTag(name, '社区成员创建的标签').then(function (created) {
        if (!created) return;
        const exists = Array.prototype.some.call(picker.querySelectorAll('.tag-pick'), function (b) {
          return b.dataset.tag === name;
        });
        if (!exists) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tag-pick active';
          btn.dataset.action = 'toggle-tag-pick';
          btn.dataset.tag = name;
          btn.textContent = name;
          picker.appendChild(btn);
        }
        input.value = '';
      });
      return;
    }
    if (action === 'nav-search') {
      e.preventDefault();
      global.location.href = 'explore.html?focus=1';
      return;
    }
    if (action === 'nav-toggle') {
      const links = $('.nav-links');
      if (links) links.classList.toggle('open');
      return;
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'tag-search') renderCommunityGrid();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeModal();
    if (e.key === 'Enter') {
      const active = document.activeElement;
      if (active && active.dataset && active.dataset.action === 'mag-article') { e.preventDefault(); active.click(); return; }
      if (active && active.closest('[data-action]')) return;
      const post = active && active.closest('.post-card[data-id]');
      if (post) openPostModal(post.dataset.id);
    }
  });

  document.addEventListener('submit', async function (e) {
    const form = e.target.closest('[data-form]');
    if (!form) return;
    e.preventDefault();
    const type = form.dataset.form;
    const input = form.querySelector('[name="text"]');
    const text = input ? input.value.trim() : '';
    const author = '你';
    const seed = String(Data.getLooks().length + Data.getPosts().length + 7);

    if (type === 'look-comment') {
      if (!text) return;
      Data.addLookComment(form.dataset.id, {
        author: author, avatar: avatarBySeed(seed), text: text, date: '刚刚'
      });
      const box = $('#look-comments');
      if (box) { box.innerHTML = ''; box.innerHTML = Data.getLookComments(form.dataset.id).map(commentHTML).join(''); }
      input.value = '';
      toast('评论已发布');
    } else if (type === 'post-comment') {
      if (!text) return;
      Data.addPostComment(form.dataset.id, {
        author: author, avatar: avatarBySeed(seed), text: text, date: '刚刚'
      });
      const box = $('#post-comments');
      if (box) { box.innerHTML = ''; box.innerHTML = Data.getPostComments(form.dataset.id).map(commentHTML).join(''); }
      input.value = '';
      toast('回复已发布');
    } else if (type === 'new-post') {
      const fd = new FormData(form);
      const title = String(fd.get('title') || '').trim();
      const content = String(fd.get('content') || '').trim();
      if (!title || !content) return;
      const picker = $('#np-tag-picker');
      const chosen = picker ? $$('.tag-pick.active', picker).map(function (b) { return b.dataset.tag; }) : [];
      const tags = Data.withTags(chosen, currentCommunityTag ? [currentCommunityTag] : []);
      const post = {
        id: uid('P'), author: author, avatar: avatarBySeed(title),
        title: title, content: content, category: String(fd.get('category') || '灵感讨论'),
        tags: tags,
        likes: 0, views: 1, date: '刚刚', comments: []
      };
      Data.addPost(post);
      closeModal();
      const list = $('#post-list');
      if (list) {
        const visible = currentCommunityTag ? Data.getPostsByTag(currentCommunityTag) : Data.getPosts();
        list.innerHTML = visible.map(postCardHTML).join('') ||
          '<div class="empty"><h3 class="h3">这个社区还没有话题</h3><p>来发起第一个话题吧</p></div>';
      }
      renderCommunityGrid();
      toast('话题发布成功' + (tags.length > 1 ? '，已同步到 ' + tags.length + ' 个社区' : ''));
    } else if (type === 'new-tag') {
      const fd = new FormData(form);
      const name = String(fd.get('name') || '');
      const desc = String(fd.get('desc') || '').trim();
      const created = await createCommunityTag(name, desc);
      if (!created) return;
      closeModal();
      renderCommunityGrid();
      enterCommunity(Data.normalizeTagName(name));
    }
  });

  /* ---------- 导航高亮 ---------- */
  function initNav() {
    const page = document.body.dataset.page || '';
    $$('.nav-link').forEach(function (link) {
      if (link.dataset.page === page) link.classList.add('active');
    });
    const params = new URLSearchParams(global.location.search);
    if (params.get('focus') === '1') {
      const input = $('#explore-search');
      if (input) setTimeout(function () { input.focus(); }, 100);
    }

    // 用户入口：根据登录状态显示「登录」或头像（个人中心）
    const actions = $('.nav-actions');
    const Cloud = global.OOTDCloud;
    if (actions && Cloud) {
      const slot = document.createElement('span');
      slot.className = 'nav-user-slot';
      actions.insertBefore(slot, actions.firstChild);
      Cloud.getSession().then(function (s) {
        if (s.user) {
          const a = document.createElement('a');
          a.href = 'me.html';
          a.className = 'nav-user-chip';
          a.title = s.user.name || '个人中心';
          if (s.user.avatarUrl) {
            const im = document.createElement('img');
            im.src = s.user.avatarUrl; im.alt = '';
            a.appendChild(im);
          } else {
            a.textContent = (s.user.name || '我').slice(0, 1);
          }
          slot.appendChild(a);
        } else {
          const a = document.createElement('a');
          a.href = 'login.html';
          a.className = 'btn btn-sm btn-outline';
          a.textContent = '登录';
          slot.appendChild(a);
        }
      }).catch(function () {});
    }
  }

  /* ---------- 启动 ---------- */
  function boot() {
    initNav();
    loadCloudTagDirectory().catch(function () {});
    const page = document.body.dataset.page;
    if (page === 'home') initHome();
    else if (page === 'explore') initExplore();
    else if (page === 'share') initShareForm();
    else if (page === 'community') initCommunity();

    const yearEl = $('#year');
    if (yearEl) yearEl.textContent = new Date().getFullYear();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // 暴露给其他模块复用（如同城穿搭页）
  global.OOTDApp = {
    openLook: openLookModal,
    openPost: openPostModal,
    lookCardHTML: lookCardHTML,
    renderLooks: renderLooks,
    toast: toast,
    esc: esc,
    ICONS: ICONS
  };
})(window);
