/* =============================================================
 * OOTD STUDIO — 我的衣柜 + AI 搭配建议
 * 衣柜照片存私有存储；AI 只读取单品元信息，结合城市气候与季节生成搭配
 * ============================================================= */
(function (global) {
  'use strict';

  const Cloud = global.OOTDCloud;
  const Data = global.OOTDData;
  const App = global.OOTDApp;
  if (!Cloud || !Data) { console.error('云封装或数据层未加载'); return; }

  const $ = function (s) { return document.querySelector(s); };
  const esc = App ? App.esc : function (s) { return String(s == null ? '' : s); };
  function toast(m) { if (App) App.toast(m); else alert(m); }

  let items = [];
  let outfits = [];
  let models = [];
  let controller = null;
  let lastAIAt = 0;
  let vipActive = false;
  let demoMode = false;
  let activeZone = '服装';
  let activeSeason = '全部';
  let urlMap = {};
  const selectedIds = new Set();
  const MIN_AI_GAP = 8000; // 简单限流，避免连续触发消耗额度

  const SEASONS = ['全部', '春', '夏', '秋', '冬', '四季'];
  const ZONES = [
    { name: '服装', icon: '◻', cats: ['上衣', '下装', '外套', '连衣裙', '包袋'] },
    { name: '首饰盒', icon: '◇', cats: ['项链', '耳环', '戒指', '手链', '胸针', '配饰'] },
    { name: '鞋子', icon: '▷', cats: ['鞋履', '单鞋', '靴子', '运动鞋', '凉鞋', '高跟鞋'] },
    { name: '化妆台', icon: '✦', cats: ['底妆', '口红', '眼妆', '香水', '护肤'] }
  ];
  const CATEGORIES = ZONES.reduce(function (all, z) { return all.concat(z.cats); }, []).concat(['未分类']);

  function zoneOf(item) {
    const cat = itemCategory(item);
    for (let i = 0; i < ZONES.length; i++) {
      if (ZONES[i].cats.indexOf(cat) > -1) return ZONES[i].name;
    }
    return '服装';
  }
  const LIMITS = (Cloud.LIMITS) || { perSeasonCategory: 5, outfits: 2 };

  function itemSeason(it) { return it.season || '四季'; }
  function itemCategory(it) { return it.category || '未分类'; }
  function countOf(season, category) {
    return items.filter(function (i) { return itemSeason(i) === season && itemCategory(i) === category; }).length;
  }

  /* ---------- 未登录演示数据（只读） ---------- */
  function demoImg(label, c1, c2) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="' + c1 + '"/><stop offset="100%" stop-color="' + c2 + '"/>' +
      '</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>' +
      '<text x="160" y="205" text-anchor="middle" font-family="sans-serif" font-size="24" fill="rgba(255,255,255,.92)">' + label + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  var DEMO_ITEMS = [
    ['白色衬衫', '上衣', '白', '通勤', '春', '#d8d3ca', '#b9b2a6'],
    ['薄款风衣', '外套', '卡其', '极简', '春', '#cdbba4', '#9c8b74'],
    ['亚麻短袖', '上衣', '米白', '极简', '夏', '#e5dfd2', '#c4bcab'],
    ['白色阔腿裤', '下装', '白', '通勤', '夏', '#e8e6df', '#c3c0b7'],
    ['针织开衫', '上衣', '燕麦', '日系', '秋', '#cfc3b2', '#a09380'],
    ['西装外套', '外套', '黑', '通勤', '秋', '#7d7a76', '#454340'],
    ['直筒牛仔裤', '下装', '牛仔蓝', '复古', '秋', '#8fa5b5', '#5a7185'],
    ['高领毛衣', '上衣', '灰', '极简', '冬', '#b4b2ae', '#7c7a76'],
    ['米色大衣', '外套', '米白', '极简', '冬', '#d6cbb8', '#a99b83'],
    ['黑色羽绒服', '外套', '黑', '街头', '冬', '#6e6c69', '#33312f'],
    ['驼色羊毛大衣', '外套', '驼', '老钱风', '冬', '#c1a684', '#8d7354'],
    ['深蓝羽绒服', '外套', '藏蓝', '机能风', '冬', '#7d8b9c', '#435061'],
    ['灰色呢子外套', '外套', '灰', '通勤', '冬', '#a9a7a3', '#6f6d6a'],
    ['乐福鞋', '鞋履', '棕', '老钱风', '四季', '#a98768', '#6d5138'],
    ['珍珠项链', '项链', '白', '老钱风', '四季', '#e6ded0', '#bcb0a0'],
    ['金色耳环', '耳环', '金', '极简', '四季', '#d9c28c', '#a8894e'],
    ['细戒叠戴', '戒指', '金', '极简', '四季', '#d8c9a8', '#9f8760'],
    ['皮质手链', '手链', '棕', '复古', '四季', '#b79a7c', '#7a5f45'],
    ['尖头单鞋', '单鞋', '黑', '通勤', '四季', '#77736e', '#3a3734'],
    ['切尔西靴', '靴子', '棕', '复古', '冬', '#a58a6a', '#6b5238'],
    ['小白鞋', '运动鞋', '白', '运动', '四季', '#e8e7e2', '#bcbab3'],
    ['细带凉鞋', '凉鞋', '米', '极简', '夏', '#d9cdb9', '#a8997e'],
    ['哑光口红', '口红', '豆沙', '通勤', '四季', '#c98f86', '#955c55'],
    ['粉底液', '底妆', '自然', '极简', '四季', '#dcc4ae', '#ab8e76'],
    ['四色眼影', '眼妆', '大地', '复古', '四季', '#b99f8b', '#7d6454'],
    ['木质香水', '香水', '木质', '老钱风', '四季', '#c9b79a', '#8a7458'],
    ['保湿面霜', '护肤', '无色', '极简', '冬', '#d5ded8', '#9fb0a5']
  ].map(function (x, i) {
    return {
      id: 'demo-' + (i + 1), name: x[0], category: x[1], color: x[2],
      style: x[3], season: x[4], _img: demoImg(x[0], x[5], x[6])
    };
  });

  var DEMO_OUTFITS = [
    { id: 'demo-o1', name: '周一通勤', season: '秋', style: '通勤', note: '西装外套敞开穿，露出内搭腰线',
      items: [
        { name: '西装外套', category: '外套', season: '秋', _img: demoImg('西装外套', '#7d7a76', '#454340') },
        { name: '直筒牛仔裤', category: '下装', season: '秋', _img: demoImg('直筒牛仔裤', '#8fa5b5', '#5a7185') }
      ] },
    { id: 'demo-o2', name: '冬日暖调', season: '冬', style: '极简', note: '米色系上下呼应，围巾点缀',
      items: [
        { name: '米色大衣', category: '外套', season: '冬', _img: demoImg('米色大衣', '#d6cbb8', '#a99b83') },
        { name: '高领毛衣', category: '上衣', season: '冬', _img: demoImg('高领毛衣', '#b4b2ae', '#7c7a76') }
      ] }
  ];

  function demoGuard(action) {
    if (!demoMode) return false;
    toast(action + '需要登录后使用，当前为演示模式');
    return true;
  }

  function showDemoBanner() {
    const status = $('#wardrobe-status');
    if (!status) return;
    status.classList.add('demo-mode');
    const text = status.querySelector('.wardrobe-status-text');
    if (text) {
      text.innerHTML = '<span class="eyebrow">DEMO MODE</span><strong>演示模式</strong>' +
        '<span>未登录可浏览全部功能，登录后即可上传与管理自己的数据</span>';
    }
    const btn = $('#vip-activate');
    if (btn) {
      btn.textContent = '登录解锁全部功能';
      btn.setAttribute('data-login', '');
    }
    const guest = $('#guest-view');
    if (guest) guest.style.display = 'none';
    const aiResult = $('#ai-result');
    if (aiResult) aiResult.innerHTML = '<div class="empty ai-empty"><h3 class="h3">点「生成搭配建议」开始体验</h3><p>当前为演示模式，将用预置的 27 件单品为你生成搭配；登录后自动切换为真实 AI 大模型分析。</p></div>';
    updateQuotaHint();
  }

  function goLogin() {
    var back = 'wardrobe.html';
    var m = location.search.match(/[?&]back=([^&]+)/);
    if (m) { try { back = decodeURIComponent(m[1]); } catch (e) { /* 保留默认 */ } }
    var url = 'login.html?back=' + encodeURIComponent(back);
    // 抽屉内嵌在 iframe 时，登录要跳出整个抽屉
    if (global.top !== global) global.top.location.href = url;
    else global.location.href = url;
  }

  const FALLBACK_IMG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400"><rect width="100%" height="100%" fill="#eeece7"/></svg>'
  );

  function metaLine(item) {
    return [item.category, item.color, item.style, item.season].filter(Boolean).join(' · ') || '未分类';
  }

  /* ---------- 容量与 VIP 状态 ---------- */
  function renderStatus() {
    const label = $('#plan-label'), desc = $('#plan-desc'), btn = $('#vip-activate');
    if (label) label.textContent = vipActive ? 'VIP 会员' : '免费版';
    if (desc) desc.textContent = vipActive
      ? '无限容量 · 每个季节每种款式与搭配套数均不设上限'
      : '每个季节 · 每种款式最多 ' + LIMITS.perSeasonCategory + ' 件，搭配最多 ' + LIMITS.outfits + ' 套';
    if (btn) btn.hidden = !!vipActive;
    updateQuotaHint();
  }

  function updateQuotaHint() {
    const hint = $('#quota-hint');
    if (!hint) return;
    const season = ($('#w-season') || {}).value || '四季';
    const category = ($('#w-category') || {}).value || '未分类';
    const used = countOf(season, category);
    if (vipActive) {
      hint.textContent = 'VIP 无容量限制 · ' + season + '·' + category + ' 已存 ' + used + ' 件';
      hint.classList.remove('quota-full');
      return;
    }
    const left = Math.max(0, LIMITS.perSeasonCategory - used);
    hint.textContent = season + '·' + category + ' 已存 ' + used + '/' + LIMITS.perSeasonCategory + ' 件' + (left ? '，还可添加 ' + left + ' 件' : '，已满，开通 VIP 可继续添加');
    hint.classList.toggle('quota-full', left === 0);
  }

  async function openVIP() {
    const btn = $('#vip-activate');
    if (btn) { btn.disabled = true; btn.textContent = '开通中…'; }
    try {
      const res = await Cloud.activateVIP();
      if (!res.ok) { toast(res.error || '开通失败'); return; }
      vipActive = true;
      toast('已开通 VIP，容量不限');
      renderStatus();
      renderWardrobe();
    } catch (e) {
      toast('开通失败，请稍后重试');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '开通 VIP · 无限容量'; }
    }
  }

  /* ---------- 衣柜网格：先按季节，再按款式分组 ---------- */
  function wardrobeCardHTML(it) {
    const img = it._img
      ? '<img src="' + esc(it._img) + '" alt="' + esc(it.name) + '" onerror="this.onerror=null;this.src=\'' + FALLBACK_IMG + '\'">'
      : '<img src="' + FALLBACK_IMG + '" alt="">';
    const chosen = selectedIds.has(String(it.id));
    return '<article class="wardrobe-card' + (chosen ? ' selected' : '') + '" data-id="' + esc(it.id) + '">' +
      '<div class="wardrobe-media">' + img +
        '<button class="wardrobe-pick' + (chosen ? ' active' : '') + '" data-action="pick-wardrobe" data-id="' + esc(it.id) + '" aria-pressed="' + chosen + '">' + (chosen ? '✓ 已选' : '+ 选入搭配') + '</button>' +
        '<button class="wardrobe-remove" data-action="delete-wardrobe" data-id="' + esc(it.id) + '" aria-label="删除 ' + esc(it.name) + '">×</button>' +
      '</div>' +
      '<div class="wardrobe-body">' +
        '<div class="wardrobe-name">' + esc(it.name) + '</div>' +
        '<div class="wardrobe-meta-line">' + esc(metaLine(it)) + '</div>' +
      '</div>' +
    '</article>';
  }

  function renderZoneTabs() {
    const box = $('#zone-tabs');
    if (!box) return;
    box.innerHTML = ZONES.map(function (z) {
      const n = items.filter(function (i) { return zoneOf(i) === z.name; }).length;
      return '<button type="button" class="wardrobe-zone' + (activeZone === z.name ? ' active' : '') + '" data-action="zone-tab" data-zone="' + esc(z.name) + '" aria-selected="' + (activeZone === z.name) + '">' +
        '<span class="wardrobe-zone-icon">' + z.icon + '</span>' +
        '<span class="wardrobe-zone-name">' + esc(z.name) + '</span>' +
        '<span class="wardrobe-zone-count">' + n + '</span></button>';
    }).join('');
  }

  function renderSeasonTabs() {
    const box = $('#season-tabs');
    if (!box) return;
    const zoneItems = items.filter(function (i) { return zoneOf(i) === activeZone; });
    box.innerHTML = SEASONS.map(function (s) {
      const n = s === '全部' ? zoneItems.length : zoneItems.filter(function (i) { return itemSeason(i) === s; }).length;
      return '<button type="button" class="wardrobe-tab' + (activeSeason === s ? ' active' : '') + '" data-action="season-tab" data-season="' + esc(s) + '" aria-selected="' + (activeSeason === s) + '">' +
        esc(s) + '<span>' + n + '</span></button>';
    }).join('');
  }

  function renderWardrobe() {
    renderZoneTabs();
    renderSeasonTabs();
    const box = $('#wardrobe-groups');
    if (box) {
      const zoneItems = items.filter(function (i) { return zoneOf(i) === activeZone; });
      const seasons = activeSeason === '全部' ? SEASONS.slice(1) : [activeSeason];
      let html = '';
      seasons.forEach(function (season) {
        const seasonItems = zoneItems.filter(function (i) { return itemSeason(i) === season; });
        if (!seasonItems.length) return;
        html += '<div class="wardrobe-group"><div class="wardrobe-group-head"><h3>' + esc(season) + '</h3><span>' + seasonItems.length + ' 件</span></div>';
        CATEGORIES.forEach(function (cat) {
          const group = seasonItems.filter(function (i) { return itemCategory(i) === cat; });
          if (!group.length) return;
          const used = countOf(season, cat);
          const full = !vipActive && used >= LIMITS.perSeasonCategory;
          html += '<div class="wardrobe-subgroup">' +
            '<div class="wardrobe-subhead"><span>' + esc(cat) + '</span><span class="quota' + (full ? ' quota-full' : '') + '">' +
            (vipActive ? used + ' 件 · 不限' : used + '/' + LIMITS.perSeasonCategory + (full ? ' · 已满' : '')) + '</span></div>' +
            '<div class="wardrobe-grid">' + group.map(wardrobeCardHTML).join('') + '</div></div>';
        });
        html += '</div>';
      });
      box.innerHTML = html || '<div class="empty" style="padding-block:60px"><h3 class="h3">' +
        (zoneItems.length ? '这个季节还没有单品' : activeZone + ' 还是空的') + '</h3><p>' +
        (zoneItems.length ? '切换其他季节看看，或上传这个季节的新单品' : '在「+ 添加单品」里选择对应款式，即可放进来') + '</p></div>';
    }
    const meta = $('#wardrobe-meta');
    if (meta) meta.textContent = '共 ' + items.length + ' 件 · ' + (items.length >= 2 ? '可以生成搭配建议了' : '上传越多，搭配越准');
    updateSelectedCount();
  }

  async function refreshWardrobe() {
    const res = await Cloud.listWardrobe();
    if (res.error) { toast(res.error); return; }
    items = res.rows || [];
    const paths = items.map(function (i) { return i.image_path; });
    (outfits || []).forEach(function (o) {
      (Array.isArray(o.items) ? o.items : []).forEach(function (x) { if (x.image_path) paths.push(x.image_path); });
    });
    try {
      urlMap = await Cloud.wardrobeImageUrls(paths);
    } catch (e) { urlMap = {}; }
    items.forEach(function (i) { i._img = urlMap[i.image_path] || ''; });
    (outfits || []).forEach(function (o) {
      (Array.isArray(o.items) ? o.items : []).forEach(function (x) { x._img = urlMap[x.image_path] || ''; });
    });
    renderWardrobe();
    renderSavedOutfits();
  }

  /* ---------- 上传 ---------- */
  async function submitItem(form) {
    if (demoGuard('上传单品')) return;
    const btn = $('#add-submit');
    const fd = new FormData(form);
    const file = fd.get('file');
    if (!file || !file.type) { toast('请选择衣服照片'); return; }
    if (btn) { btn.disabled = true; btn.textContent = '上传中…'; }
    const meta = {
      name: fd.get('name'),
      category: fd.get('category'),
      color: fd.get('color'),
      style: fd.get('style'),
      season: fd.get('season')
    };
    const season = meta.season || '四季', category = meta.category || '未分类';
    if (!vipActive && countOf(season, category) >= LIMITS.perSeasonCategory) {
      toast(season + '·' + category + ' 已满 ' + LIMITS.perSeasonCategory + ' 件，开通 VIP 可无限保存');
      showVIPUpsell();
      return;
    }
    try {
      const res = await Cloud.addWardrobeItem(file, meta);
      if (!res.ok) {
        toast(res.error || '保存失败');
        if (res.code === 'limit_season_category') showVIPUpsell();
        return;
      }
      // 上传后自动切到这件单品所属分区，方便立刻看到
      const z = ZONES.filter(function (zone) { return zone.cats.indexOf(category) > -1; })[0];
      if (z) { activeZone = z.name; activeSeason = season; }
      form.reset();
      form.hidden = true;
      toast('已加入 ' + (z ? z.name : '衣柜'));
      await refreshWardrobe();
    } catch (e) {
      toast('上传失败，请检查网络后重试');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '保存到衣柜'; }
    }
  }

  async function removeItem(btn) {
    if (demoGuard('删除单品')) return;
    const id = btn.dataset.id;
    if (!confirm('确定从衣柜移除这件单品吗？照片也会一起删除。')) return;
    btn.disabled = true;
    try {
      const res = await Cloud.deleteWardrobeItem(id);
      if (!res.ok) { toast(res.error || '删除失败'); return; }
      toast('已从衣柜移除');
      await refreshWardrobe();
    } catch (e) {
      toast('删除失败，请重试');
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- 我的搭配库 ---------- */
  function pickedItems() {
    return items.filter(function (i) { return selectedIds.has(String(i.id)); });
  }

  function updateSelectedCount() {
    const el = $('#outfit-selected-count');
    if (el) el.textContent = '已选 ' + selectedIds.size + ' 件' + (selectedIds.size ? '：' + pickedItems().map(function (i) { return i.name; }).join('、').slice(0, 40) : '');
    const save = $('#outfit-save');
    if (save) save.disabled = selectedIds.size === 0;
  }

  function togglePick(btn) {
    const id = String(btn.dataset.id);
    if (selectedIds.has(id)) selectedIds.delete(id); else selectedIds.add(id);
    renderWardrobe();
  }

  function renderSavedOutfits() {
    const box = $('#saved-outfits');
    if (!box) return;
    const meta = $('#outfit-meta');
    if (meta) meta.textContent = vipActive
      ? '从衣柜里挑几件，自己搭好保存起来 · VIP 无限容量（已存 ' + outfits.length + ' 套）'
      : '从衣柜里挑几件，自己搭好保存起来 · 已存 ' + outfits.length + '/' + LIMITS.outfits + ' 套';
    if (!outfits.length) {
      box.innerHTML = '<div class="empty" style="grid-column:1/-1"><h3 class="h3">搭配库还是空的</h3><p>在衣柜里选几件单品，自己搭一套保存下来</p></div>';
      return;
    }
    box.innerHTML = outfits.map(function (o) {
      const list = Array.isArray(o.items) ? o.items : [];
      const thumbs = list.slice(0, 4).map(function (x) {
        const img = x._img || urlMap[x.image_path] || FALLBACK_IMG;
        return '<span class="outfit-thumb"><img src="' + esc(img) + '" alt="' + esc(x.name || '') + '" onerror="this.onerror=null;this.src=\'' + FALLBACK_IMG + '\'"></span>';
      }).join('');
      return '<article class="saved-outfit-card">' +
        '<button class="saved-outfit-remove" data-action="delete-outfit" data-id="' + esc(o.id) + '" aria-label="删除搭配">×</button>' +
        '<button class="saved-outfit-fitting" data-action="open-fitting-outfit" data-id="' + esc(o.id) + '" title="在 3D 人台上试穿这套搭配">◈ 3D 试穿</button>' +
        '<div class="saved-outfit-media">' + (thumbs || '<span class="outfit-thumb"><img src="' + FALLBACK_IMG + '" alt=""></span>') + '</div>' +
        '<div class="saved-outfit-body">' +
          '<div class="saved-outfit-name">' + esc(o.name) + '</div>' +
          '<div class="saved-outfit-tags">' +
            (o.season ? '<span>' + esc(o.season) + '</span>' : '') +
            (o.style ? '<span>' + esc(o.style) + '</span>' : '') +
            '<span>' + list.length + ' 件</span>' +
          '</div>' +
          (list.length ? '<div class="saved-outfit-pieces">' + esc(list.map(function (x) { return x.name; }).filter(Boolean).join(' · ').slice(0, 90)) + '</div>' : '') +
          (o.note ? '<p class="saved-outfit-note">' + esc(o.note) + '</p>' : '') +
        '</div>' +
      '</article>';
    }).join('');
  }

  async function refreshOutfits() {
    const res = await Cloud.listSavedOutfits();
    if (res.error) { toast(res.error); return; }
    outfits = res.rows || [];
    renderSavedOutfits();
  }

  async function saveSelectedOutfit(form) {
    if (demoGuard('保存搭配')) return;
    if (!selectedIds.size) { toast('请先在衣柜里选几件单品'); return; }
    const fd = new FormData(form);
    const picked = pickedItems();
    const btn = $('#outfit-save');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    try {
      const res = await Cloud.saveOutfit({
        name: fd.get('name'),
        season: fd.get('season'),
        style: fd.get('style'),
        note: fd.get('note'),
        items: picked
      });
      if (!res.ok) {
        toast(res.error || '保存失败');
        if (res.code === 'limit_outfits') showVIPUpsell();
        return;
      }
      form.reset();
      form.hidden = true;
      selectedIds.clear();
      toast('搭配已保存到搭配库');
      await refreshOutfits();
      renderWardrobe();
    } catch (e) {
      toast('保存失败，请稍后重试');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '保存这套搭配'; }
      updateSelectedCount();
    }
  }

  async function removeOutfit(btn) {
    if (demoGuard('删除搭配')) return;
    if (!confirm('确定删除这套搭配吗？衣柜里的单品不会被删除。')) return;
    btn.disabled = true;
    try {
      const res = await Cloud.deleteSavedOutfit(btn.dataset.id);
      if (!res.ok) { toast(res.error || '删除失败'); return; }
      toast('已删除这套搭配');
      await refreshOutfits();
    } catch (e) {
      toast('删除失败，请重试');
    } finally { btn.disabled = false; }
  }

  function showVIPUpsell() {
    const status = $('#wardrobe-status');
    if (status) {
      status.classList.remove('vip-pulse');
      void status.offsetWidth;
      status.classList.add('vip-pulse');
      status.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  /* ---------- 所在地与季节 ---------- */
  function seasonNow() {
    const m = new Date().getMonth() + 1;
    if (m >= 3 && m <= 5) return '春';
    if (m >= 6 && m <= 8) return '夏';
    if (m >= 9 && m <= 11) return '秋';
    return '冬';
  }

  function climateOf(city) {
    if (!city) return '未指定城市，按通用四季穿衣建议处理';
    if (['北京', '西安'].indexOf(city) > -1) return city + '：北方干冷、昼夜温差大，重视防风与叠穿';
    if (['广州', '深圳', '厦门'].indexOf(city) > -1) return city + '：南方温暖潮湿，轻薄透气、注意防晒与闷热';
    return city + '：长江流域湿冷与湿热分明，注重层次和透气';
  }

  const SEASON_TIPS = {
    春: '早晚温差大，适合薄外套叠穿，颜色可以清浅一些。',
    夏: '以透气、吸汗、浅色为主，避免过多层次。',
    秋: '适合针织与薄风衣，用中性色打底、亮色点缀。',
    冬: '注意保暖与防风，优先厚外套、针织和高领，配色可沉稳。'
  };

  function haversine(lat1, lng1, lat2, lng2) {
    const r = 6371, p = Math.PI / 180;
    const dLat = (lat2 - lat1) * p, dLng = (lng2 - lng1) * p;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function nearestCity(lat, lng) {
    let best = null, min = Infinity;
    Data.CITIES.forEach(function (c) {
      const d = haversine(lat, lng, c.lat, c.lng);
      if (d < min) { min = d; best = c.name; }
    });
    return best && min <= 200 ? best : null;
  }

  function initControls() {
    const city = $('#ai-city');
    if (city) {
      const saved = Data.getUserCity() || '';
      city.innerHTML = '<option value="">不限城市</option>' + Data.getCities().map(function (c) {
        return '<option value="' + esc(c) + '"' + (c === saved ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('');
    }
    const season = $('#ai-season');
    if (season) season.value = seasonNow();

    const locateBtn = $('#ai-locate');
    if (locateBtn) locateBtn.addEventListener('click', function () {
      if (!navigator.geolocation) { toast('浏览器不支持定位，请手动选择城市'); return; }
      toast('正在定位…');
      navigator.geolocation.getCurrentPosition(function (pos) {
        const c = nearestCity(pos.coords.latitude, pos.coords.longitude);
        if (!c) { toast('附近暂未开通，请手动选择城市'); return; }
        if (city) city.value = c;
        Data.setUserCity(c); // 只保存城市名，不保存精确坐标
        toast('已定位到 ' + c);
      }, function () { toast('定位失败或未授权，请手动选择城市'); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
    });
  }

  async function loadModels() {
    const select = $('#ai-model');
    if (!select) return;
    try {
      models = await Cloud.listAIModels();
      models = models.filter(function (m) {
        const id = String(m.id || '');
        return m.enabled !== false && m.disabled !== true && !/image|video|edit/i.test(id);
      });
      // 优先选非纯推理模型，避免一次性结构化输出落在 reasoning 通道里
      models.sort(function (a, b) {
        const ar = a.onlyReasoning ? 1 : 0, br = b.onlyReasoning ? 1 : 0;
        if (ar !== br) return ar - br;
        return (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0);
      });
      select.innerHTML = models.length
        ? models.map(function (m, i) {
            return '<option value="' + esc(m.id) + '"' + (i === 0 ? ' selected' : '') + '>' + esc(m.name || m.id) + '</option>';
          }).join('')
        : '<option value="">暂无可用模型</option>';
    } catch (e) {
      models = [];
      select.innerHTML = '<option value="">模型列表加载失败</option>';
    }
  }

  /* ---------- 结构化 AI 输出 ---------- */
  function buildMessages(city, season) {
    const wardrobe = items.map(function (i) {
      return {
        id: i.id,
        name: String(i.name || '').slice(0, 40),
        category: String(i.category || '').slice(0, 20),
        color: String(i.color || '').slice(0, 20),
        style: String(i.style || '').slice(0, 20),
        season: String(i.season || '').slice(0, 20)
      };
    });
    const system = '你是 OOTD STUDIO 的穿搭顾问。只使用用户提供的衣柜单品搭配，不得编造不存在的衣服。'
      + '回答必须是合法 JSON，不要使用 Markdown 代码块，不要输出 JSON 以外的文字。语言使用简体中文。';
    const user = [
      '所在地：' + climateOf(city) + '。季节：' + season + '。' + SEASON_TIPS[season],
      '衣柜单品（JSON）：' + JSON.stringify(wardrobe),
      '请只从上述单品中挑选，生成 2 到 3 套完整搭配。',
      '严格返回如下 JSON 结构：',
      '{"summary":"一句总体建议","outfits":[{"title":"搭配名","style":"风格标签","itemIds":[单品id数字],"why":"为什么适合当地和季节","tips":"穿法小技巧"}]}',
      'itemIds 必须是上面衣柜里真实存在的 id；每套 2 到 5 件；style 从单品风格中归纳，如极简、通勤、街头。'
    ].join('\n');
    return [{ role: 'system', content: system }, { role: 'user', content: user }];
  }

  function parseJSON(text) {
    let s = String(text || '').trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const start = s.indexOf('{'), end = s.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('模型未返回有效结果');
    return JSON.parse(s.slice(start, end + 1));
  }

  function normalizeOutfits(parsed) {
    const byId = {};
    items.forEach(function (i) { byId[String(i.id)] = i; });
    const raw = (parsed && Array.isArray(parsed.outfits)) ? parsed.outfits : [];
    const result = [];
    raw.slice(0, 3).forEach(function (o) {
      const ids = (Array.isArray(o.itemIds) ? o.itemIds : Array.isArray(o.items) ? o.items : [])
        .map(function (x) { return x && typeof x === 'object' ? x.id : x; })
        // 同一套搭配内去重；不同搭配可以重复使用同一件衣服
        .filter(function (id, idx, arr) { return byId[String(id)] && arr.indexOf(id) === idx; });
      if (!ids.length) return;
      result.push({
        title: String(o.title || '今日搭配').slice(0, 40),
        style: String(o.style || '').slice(0, 20),
        why: String(o.why || o.reason || '').slice(0, 300),
        tips: String(o.tips || '').slice(0, 200),
        pieces: ids.slice(0, 6).map(function (id) { return byId[String(id)].name; })
      });
    });
    return result;
  }

  // 模型不可用时的规则搭配：明确标注为离线规则，不伪装成 AI 结果
  function offlineOutfits(city, season) {
    function pick(cat) { return items.filter(function (i) { return i.category === cat; }); }
    const tops = pick('上衣').concat(pick('连衣裙'));
    const bottoms = pick('下装');
    const outers = pick('外套');
    const shoes = pick('鞋履');
    const extras = pick('配饰').concat(pick('包袋'));
    const first = function (arr) { return arr.length ? arr[0] : null; };
    const second = function (arr) { return arr.length > 1 ? arr[1] : first(arr); };
    const names = function (arr) { return arr.filter(Boolean).map(function (i) { return i.name; }); };
    const climate = climateOf(city);
    const combos = [
      { title: '日常基础款', style: '极简', list: [first(tops), first(bottoms), first(outers), first(shoes)], why: climate + '，用基础单品叠穿最稳妥。' + SEASON_TIPS[season], tips: '外套敞开穿，露出内搭腰线，比例更利落。' },
      { title: '轻层次进阶', style: '通勤', list: [second(tops), second(bottoms) || first(bottoms), first(extras), first(shoes)], why: '用一件配饰改变同一批衣服的观感，适合不想重复穿搭的日子。', tips: '配饰与鞋履呼应一个颜色，整体更完整。' }
    ];
    return combos.map(function (c) {
      const used = c.list.filter(Boolean);
      if (used.length < 2) used.push.apply(used, items.slice(0, 2));
      return { title: c.title, style: c.style, why: c.why, tips: c.tips, pieces: names(used.slice(0, 6)) };
    });
  }

  function similarLooks(outfits, city) {
    const styles = outfits.map(function (o) { return o.style; }).filter(Boolean);
    const all = Data.getLooks() || [];
    return all.map(function (l) {
      let score = 0;
      const style = l.style || '';
      const tags = Array.isArray(l.tags) ? l.tags.join(' ') : String(l.tags || '');
      if (styles.some(function (s) { return style === s || style.indexOf(s) > -1 || tags.indexOf(s) > -1; })) score += 3;
      if (city && l.city === city) score += 2;
      score += Math.min(Number(l.likes) || 0, 500) / 500;
      return { look: l, score: score };
    }).filter(function (x) { return x.score > 0; })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, 6).map(function (x) { return x.look; });
  }

  function renderAI(info) {
    const result = $('#ai-result');
    if (!result) return;
    const city = ($('#ai-city') || {}).value || '';
    let html = '';
    if (info.mode === 'offline') html += '<div class="ai-fallback-note">离线规则建议 · 未调用 AI</div>';
    if (info.error) html += '<div class="ai-error">' + esc(info.error) + '</div>';
    html += '<p class="ai-summary">' + esc(info.summary) + '</p>';
    html += '<div class="outfit-list">' + info.outfits.map(function (o, i) {
      return '<article class="outfit-card">' +
        '<div class="outfit-num">0' + (i + 1) + '</div>' +
        '<div class="outfit-title">' + esc(o.title) + '</div>' +
        (o.style ? '<div class="outfit-style">' + esc(o.style) + '</div>' : '') +
        '<div class="outfit-items">' + o.pieces.map(function (p) { return '<span class="outfit-item">' + esc(p) + '</span>'; }).join('') + '</div>' +
        (o.why ? '<p class="outfit-why">' + esc(o.why) + '</p>' : '') +
        (o.tips ? '<div class="outfit-tips">' + esc(o.tips) + '</div>' : '') +
      '</article>';
    }).join('') + '</div>';
    html += '<div class="ai-subhead"><h3>相似穿搭灵感</h3><span>SIMILAR OOTD</span></div>' +
      '<div class="masonry" id="similar-looks"></div>';
    result.innerHTML = html;
    const box = $('#similar-looks');
    if (box && App) App.renderLooks(box, similarLooks(info.outfits, city));
  }

  function friendlyError(e) {
    const code = String((e && e.error && e.error.code) || '');
    if (code.indexOf('quota_') === 0) return '当前模型额度或频率受限，已改用离线规则生成建议，稍后可重试。';
    if (code.indexOf('auth_') === 0) return '模型服务暂时未授权，已改用离线规则生成建议。';
    if (code.indexOf('request_') === 0) return '模型请求参数暂不可用，已改用离线规则生成建议。';
    if (code.indexOf('gateway_') === 0 || code.indexOf('model_') === 0) return '模型服务暂时不可用，已改用离线规则生成建议。';
    return 'AI 生成失败，已改用离线规则为你搭配，可稍后重试。';
  }

  async function generate() {
    // 演示模式同样可体验：未登录时用预置衣橱走规则搭配，登录后自动切换真实 AI
    if (items.length < 2) { toast('至少添加 2 件单品才能生成搭配'); return; }
    const btn = $('#ai-generate');
    const modelId = ($('#ai-model') || {}).value || '';
    const city = ($('#ai-city') || {}).value || '';
    const season = ($('#ai-season') || {}).value || '冬';
    const now = Date.now();
    if (now - lastAIAt < MIN_AI_GAP) { toast('请稍候再生成'); return; }
    lastAIAt = now;

    if (controller) controller.abort();
    controller = new global.AbortController();
    if (btn) { btn.disabled = true; btn.textContent = '生成中…'; }
    const result = $('#ai-result');
    if (result) result.innerHTML = '<div class="ai-status">正在阅读你的衣柜，结合 ' + (city || '当地') + ' 气候搭配…</div>';

    if (!modelId) {
      renderAI({
        mode: 'offline',
        summary: demoMode
          ? '已读取你的演示衣橱，结合' + (city || '当地') + '气候与' + season + '季，从 27 件预置单品中搭出下面几套。登录后即可让真实 AI 大模型为你量身搭配。'
          : '暂时没有可用的 AI 模型，先按衣柜单品与季节给你几套离线搭配。',
        outfits: offlineOutfits(city, season),
        error: demoMode ? '' : '模型目录为空或加载失败，可刷新页面重试。'
      });
      if (btn) { btn.disabled = false; btn.textContent = demoMode ? '✦ 重新生成搭配' : '重新生成搭配'; }
      controller = null;
      return;
    }

    try {
      const text = await Cloud.askAI(buildMessages(city, season), modelId, controller.signal);
      const parsed = parseJSON(text);
      const outfits = normalizeOutfits(parsed);
      if (!outfits.length) throw new Error('模型返回中没有可用的单品组合');
      renderAI({
        mode: 'ai',
        summary: String(parsed.summary || '这是根据你的衣柜与所在地生成的搭配建议。').slice(0, 300),
        outfits: outfits
      });
    } catch (e) {
      renderAI({
        mode: 'offline',
        summary: '先用你衣柜里的单品搭出两套，稍后再让 AI 细化。',
        outfits: offlineOutfits(city, season),
        error: friendlyError(e)
      });
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '重新生成搭配'; }
      controller = null;
    }
  }

  /* ---------- 启动 ---------- */
  async function boot() {
    const year = $('#year');
    if (year) year.textContent = new Date().getFullYear();

    // 云服务不可用（如断网/SDK 未加载）时按演示模式运行，保证展示不中断
    let session = { user: null };
    try { session = await Cloud.getSession(); }
    catch (e) { session = { user: null }; }
    demoMode = !session.user;

    const member = $('#member-view');
    if (member) member.style.display = 'block';

    initControls();
    if (demoMode) {
      const modelSel = $('#ai-model');
      if (modelSel) modelSel.innerHTML = '<option value="">演示模式 · 规则搭配</option>';
      const genBtn = $('#ai-generate');
      if (genBtn) genBtn.textContent = '✦ 生成搭配建议（演示）';
    } else {
      loadModels().catch(function () {});
    }

    if (demoMode) {
      items = DEMO_ITEMS.map(function (i) { return Object.assign({}, i); });
      outfits = DEMO_OUTFITS.map(function (o) {
        return Object.assign({}, o, { items: o.items.map(function (x) { return Object.assign({}, x); }) });
      });
      vipActive = false;
      showDemoBanner();
      renderWardrobe();
      renderSavedOutfits();
    } else {
      try {
        const vip = await Cloud.getVIPStatus();
        vipActive = !!(vip && vip.active);
      } catch (e) { vipActive = false; }
      renderStatus();
    }

    const vipBtn = $('#vip-activate');
    if (vipBtn) vipBtn.addEventListener('click', function () {
      if (demoMode) goLogin(); else openVIP();
    });

    const toggle = $('#add-toggle');
    const form = $('#wardrobe-form');
    if (toggle && form) toggle.addEventListener('click', function () {
      form.hidden = !form.hidden;
      if (!form.hidden && form.querySelector('input[type="file"]')) form.querySelector('input[type="file"]').focus();
    });
    const cancel = $('#add-cancel');
    if (cancel && form) cancel.addEventListener('click', function () { form.hidden = true; form.reset(); });
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); submitItem(form); });
    ['w-season', 'w-category'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', updateQuotaHint);
    });

    const groups = $('#wardrobe-groups');
    if (groups) groups.addEventListener('click', function (e) {
      const pick = e.target.closest('[data-action="pick-wardrobe"]');
      if (pick) { togglePick(pick); return; }
      const del = e.target.closest('[data-action="delete-wardrobe"]');
      if (del) removeItem(del);
    });
    const zoneTabs = $('#zone-tabs');
    if (zoneTabs) zoneTabs.addEventListener('click', function (e) {
      const tab = e.target.closest('[data-action="zone-tab"]');
      if (!tab) return;
      activeZone = tab.dataset.zone;
      activeSeason = '全部';
      renderWardrobe();
    });
    const tabs = $('#season-tabs');
    if (tabs) tabs.addEventListener('click', function (e) {
      const tab = e.target.closest('[data-action="season-tab"]');
      if (!tab) return;
      activeSeason = tab.dataset.season;
      renderWardrobe();
    });

    // 搭配库
    const outfitForm = $('#outfit-form');
    const outfitToggle = $('#outfit-build-toggle');
    if (outfitToggle && outfitForm) outfitToggle.addEventListener('click', function () {
      outfitForm.hidden = !outfitForm.hidden;
      if (!outfitForm.hidden && !selectedIds.size) toast('先在衣柜里点「选入搭配」挑几件单品');
    });
    const outfitCancel = $('#outfit-cancel');
    if (outfitCancel && outfitForm) outfitCancel.addEventListener('click', function () { outfitForm.hidden = true; outfitForm.reset(); });
    if (outfitForm) outfitForm.addEventListener('submit', function (e) { e.preventDefault(); saveSelectedOutfit(outfitForm); });
    const savedBox = $('#saved-outfits');
    if (savedBox) savedBox.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-action="delete-outfit"]');
      if (btn) { removeOutfit(btn); return; }
      const fit = e.target.closest('[data-action="open-fitting-outfit"]');
      if (fit) {
        const o = outfits.find(function (x) { return String(x.id) === String(fit.dataset.id); });
        if (o) global.OOTDFitting.open(Array.isArray(o.items) ? o.items : []);
      }
    });

    // 供 3D 试衣间读取当前选中单品
    global.OOTDFittingSource = function (source) {
      if (source === 'selected') return pickedItems();
      return pickedItems();
    };

    const gen = $('#ai-generate');
    if (gen) gen.addEventListener('click', generate);

    if (!demoMode) {
      await refreshOutfits();
      await refreshWardrobe();
    }

    // 「AI 搭配体验」一键直达：从首页 Hero 进入时自动滚动定位到 AI 区
    var focusMatch = location.search.match(/[?&]focus=([^&]+)/);
    if (focusMatch && decodeURIComponent(focusMatch[1]) === 'ai') {
      setTimeout(function () {
        var target = document.getElementById('ai-section');
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.classList.add('ai-focus-flash');
        setTimeout(function () { target.classList.remove('ai-focus-flash'); }, 2200);
      }, 380);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
