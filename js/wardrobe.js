/* =============================================================
 * OOTD STUDIO — 我的衣柜 + AI 搭配建议
 * 衣柜照片存私有存储；AI 只读取单品元信息，
 * 结合所选城市的当天实时气温、场景与风格生成搭配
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
  let weather = null;
  let weatherCtrl = null;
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

  /* 场景：影响单品类型偏好与穿法提示 */
  const SCENES = {
    '日常通勤': { brief: '干净利落、便于活动，适合上班与日常出行', cats: ['上衣', '下装', '外套', '鞋履', '单鞋', '包袋', '配饰'], avoid: ['凉鞋', '运动鞋'], tip: '外套敞开穿，露出内搭腰线，通勤也更利落。' },
    '约会聚餐': { brief: '注重质感与细节，配色柔和、有记忆点', cats: ['上衣', '连衣裙', '下装', '外套', '单鞋', '高跟鞋', '项链', '耳环', '包袋'], avoid: ['运动鞋'], tip: '用一件首饰或包袋呼应整体配色，细节比堆数量更出彩。' },
    '户外运动': { brief: '活动方便、透气耐磨，适合走路与运动', cats: ['上衣', '下装', '外套', '运动鞋', '靴子'], avoid: ['高跟鞋', '单鞋', '凉鞋'], tip: '鞋履优先舒适防滑，外层选方便穿脱的轻薄款。' },
    '旅行出游': { brief: '轻便好走、方便叠穿应对早晚温差', cats: ['上衣', '下装', '外套', '运动鞋', '靴子', '包袋'], avoid: ['高跟鞋'], tip: '外层好穿脱，早晚温差靠叠穿解决，鞋要能走长路。' },
    '校园上课': { brief: '舒适减龄、轻松好活动', cats: ['上衣', '下装', '外套', '运动鞋', '包袋'], avoid: ['高跟鞋'], tip: '包袋与鞋履选同色系，整体更清爽。' },
    '正式场合': { brief: '线条挺括、配色克制，重视版型与质感', cats: ['上衣', '下装', '外套', '单鞋', '高跟鞋', '包袋', '项链'], avoid: ['运动鞋', '凉鞋'], tip: '全身颜色控制在三种以内，用面料质感撑起正式感。' },
    '居家休闲': { brief: '宽松柔软、以舒适为第一优先', cats: ['上衣', '下装', '连衣裙', '运动鞋', '单鞋'], avoid: ['高跟鞋'], tip: '选松弛版型，配一双好走的鞋，放松但不邋遢。' }
  };

  /* 温度带：决定穿衣厚度与层次 */
  const TEMP_BANDS = [
    { max: 0, key: 'freezing', label: '严寒', layers: 2, tip: '优先厚羽绒或大衣与保暖内层，注意护住脖颈与手脚。' },
    { max: 9, key: 'cold', label: '寒冷', layers: 2, tip: '厚外套配针织或高领，下装选厚面料，鞋履注意保暖。' },
    { max: 16, key: 'cool', label: '微凉', layers: 1, tip: '一件薄外套或针织开衫就够，方便随时穿脱。' },
    { max: 23, key: 'mild', label: '舒适', layers: 0, tip: '单穿或薄叠穿都合适，用配饰点亮整体。' },
    { max: 29, key: 'warm', label: '偏热', layers: 0, tip: '选透气轻薄面料，浅色更清爽，避免多层叠穿。' },
    { max: Infinity, key: 'hot', label: '炎热', layers: 0, tip: '以吸汗透气的短袖或连衣裙为主，少层次、浅色系。' }
  ];
  function bandOf(t) {
    for (let i = 0; i < TEMP_BANDS.length; i++) if (t < TEMP_BANDS[i].max) return TEMP_BANDS[i];
    return TEMP_BANDS[TEMP_BANDS.length - 1];
  }

  /* WMO 天气代码 → 中文描述 */
  const WMO = {
    0: '晴', 1: '晴间多云', 2: '多云', 3: '阴', 45: '雾', 48: '雾凇',
    51: '毛毛雨', 53: '小雨', 55: '中雨', 56: '冻雨', 57: '冻雨',
    61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '冻雨',
    71: '小雪', 73: '中雪', 75: '大雪', 77: '米雪',
    80: '阵雨', 81: '阵雨', 82: '强阵雨', 85: '阵雪', 86: '强阵雪',
    95: '雷阵雨', 96: '雷阵雨伴冰雹', 99: '雷阵雨伴冰雹'
  };
  function weatherIcon(code, temp) {
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '✳';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return '≋';
    if (code === 45 || code === 48) return '≈';
    if (code === 0 || code === 1) return '◉';
    return '◐';
  }
  function weatherTip(code, temp) {
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '有雪，注意防滑，鞋履选防水保暖款。';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return '有雨，建议带伞，避开麂皮与浅色鞋。';
    if (code === 45 || code === 48) return '有雾潮湿，发型与面料容易塌，选挺括一点的外层。';
    if (temp >= 30) return '高温，注意防晒与补水，避开厚重面料。';
    if (temp <= 2) return '接近冰点，注意保暖内层与手脚防护。';
    return '';
  }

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

  /* ---------- 所在地、实时气温与场景 ---------- */
  function seasonNow() {
    const m = new Date().getMonth() + 1;
    if (m >= 3 && m <= 5) return '春';
    if (m >= 6 && m <= 8) return '夏';
    if (m >= 9 && m <= 11) return '秋';
    return '冬';
  }

  const SEASON_TIPS = {
    春: '早晚温差大，适合薄外套叠穿，颜色可以清浅一些。',
    夏: '以透气、吸汗、浅色为主，避免过多层次。',
    秋: '适合针织与薄风衣，用中性色打底、亮色点缀。',
    冬: '注意保暖与防风，优先厚外套、针织和高领，配色可沉稳。'
  };

  function N(v, fallback) { const n = Number(v); return isFinite(n) ? Math.round(n) : fallback; }
  function dateStamp() {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  // 天气服务不可用时按季节给出估算温度，保证演示不中断
  function estimateWeather(city, season) {
    const base = { 春: 18, 夏: 29, 秋: 17, 冬: 4 }[season] || 18;
    return {
      city: city, temp: base, feels: base, min: base - 4, max: base + 4,
      humidity: 0, code: 3, desc: '天气数据暂不可用', time: '',
      source: 'estimate', fetchedAt: Date.now()
    };
  }

  const WEATHER_CACHE_PREFIX = 'ootdWeather:';
  function readWeatherCache(city) {
    try {
      const raw = global.localStorage.getItem(WEATHER_CACHE_PREFIX + city);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (d.date !== dateStamp() || Date.now() - d.fetchedAt > 30 * 60 * 1000) return null;
      return d;
    } catch (e) { return null; }
  }
  function writeWeatherCache(city, data) {
    try {
      global.localStorage.setItem(WEATHER_CACHE_PREFIX + city,
        JSON.stringify(Object.assign({}, data, { date: dateStamp() })));
    } catch (e) { /* 隐私模式下忽略 */ }
  }

  function activeCity() { return ($('#ai-city') || {}).value || ''; }
  function customTemp() {
    const el = $('#ai-temp-override');
    if (!el || el.value === '') return null;
    const t = Number(el.value);
    return isFinite(t) && t >= -30 && t <= 50 ? Math.round(t) : null;
  }

  // 当前搭配上下文：城市 + 实时气温（或自定义）+ 场景 + 风格 + 季节
  function currentContext() {
    const city = activeCity();
    const season = ($('#ai-season') || {}).value || seasonNow();
    const scene = ($('#ai-scene') || {}).value || '日常通勤';
    const style = ($('#ai-style') || {}).value || '';
    const override = customTemp();
    const w = (weather && (!city || weather.city === city)) ? weather : estimateWeather(city, season);
    const temp = override != null ? override : w.temp;
    return {
      city: city, season: season, scene: scene, style: style,
      temp: temp, weather: w, band: bandOf(temp), custom: override != null
    };
  }

  function renderWeather() {
    const icon = $('#ai-weather-icon'), tempEl = $('#ai-weather-temp'), meta = $('#ai-weather-meta');
    if (!icon || !tempEl || !meta) return;
    const ctx = currentContext();
    const w = ctx.weather;
    if (!weather && ctx.city) {
      icon.textContent = '◌';
      tempEl.textContent = ctx.city + ' · 正在获取实时气温…';
      meta.textContent = '正在读取所选城市的当天天气';
      return;
    }
    icon.textContent = w.source === 'live' ? weatherIcon(w.code, w.temp) : '◌';
    tempEl.textContent = (ctx.city || '未选城市') + ' · ' + ctx.temp + '°C' +
      (ctx.custom ? '（自定义）' : '') + ' · ' + (w.source === 'live' ? w.desc : '按季节估算');
    const bits = [];
    if (w.source === 'live') {
      if (ctx.custom) {
        bits.push('实时天气 ' + w.desc + '，气温已手动覆盖');
      } else {
        bits.push('体感 ' + w.feels + '°C');
        if (isFinite(w.min) && isFinite(w.max)) bits.push('今日 ' + w.min + '°~' + w.max + '°');
      }
      if (w.time) bits.push('观测 ' + w.time);
    } else {
      bits.push('天气服务暂不可用，已按' + ctx.season + '季估算');
    }
    bits.push(ctx.band.label + ' · ' + ctx.band.tip);
    meta.textContent = bits.join(' · ');
  }

  // Open-Meteo 公共天气接口：无需密钥，只按城市中心点查询，不上传精确位置
  async function fetchWeather(city, force) {
    if (!city) { weather = null; renderWeather(); return null; }
    const cached = !force ? readWeatherCache(city) : null;
    if (cached) { weather = cached; renderWeather(); return weather; }
    const coords = Data.CITIES.find(function (c) { return c.name === city; });
    if (!coords) {
      weather = estimateWeather(city, ($('#ai-season') || {}).value || seasonNow());
      renderWeather();
      return weather;
    }
    if (weatherCtrl) weatherCtrl.abort();
    const ctrl = new global.AbortController();
    weatherCtrl = ctrl;
    const timer = setTimeout(function () { ctrl.abort(); }, 8000);
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + coords.lat +
        '&longitude=' + coords.lng +
        '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code' +
        '&daily=temperature_2m_max,temperature_2m_min' +
        '&timezone=Asia%2FShanghai&forecast_days=1';
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('weather_http_' + res.status);
      const j = await res.json();
      const cur = j.current || {}, daily = j.daily || {};
      const code = Number(cur.weather_code);
      weather = {
        city: city,
        temp: N(cur.temperature_2m, 18),
        feels: N(cur.apparent_temperature, N(cur.temperature_2m, 18)),
        humidity: N(cur.relative_humidity_2m, 0),
        code: code,
        desc: WMO[code] || '多云',
        min: N((daily.temperature_2m_min || [])[0], 0),
        max: N((daily.temperature_2m_max || [])[0], 0),
        time: String(cur.time || '').slice(11, 16),
        source: 'live',
        fetchedAt: Date.now()
      };
      writeWeatherCache(city, weather);
    } catch (e) {
      if (e && e.name === 'AbortError') return weather; // 被更新的请求取代，不覆盖结果
      weather = estimateWeather(city, ($('#ai-season') || {}).value || seasonNow());
    } finally {
      clearTimeout(timer);
      if (weatherCtrl === ctrl) weatherCtrl = null;
      renderWeather();
    }
    return weather;
  }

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
      const saved = Data.getUserCity() || '上海';
      city.innerHTML = '<option value="">不限城市</option>' + Data.getCities().map(function (c) {
        return '<option value="' + esc(c) + '"' + (c === saved ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('');
      city.value = saved;
        city.addEventListener('change', function () {
          Data.setUserCity(city.value);
          weather = null;
          renderWeather();
          fetchWeather(city.value);
        });
    }
    const season = $('#ai-season');
    if (season) season.value = seasonNow();

    const tempOverride = $('#ai-temp-override');
    if (tempOverride) tempOverride.addEventListener('input', renderWeather);
    const refresh = $('#ai-weather-refresh');
    if (refresh) refresh.addEventListener('click', function () {
      if (!activeCity()) { toast('请先选择城市'); return; }
      refresh.disabled = true;
      refresh.textContent = '获取中…';
      fetchWeather(activeCity(), true).then(function () {
        refresh.disabled = false;
        refresh.textContent = '刷新天气';
        toast(weather && weather.source === 'live' ? '已更新实时气温' : '天气服务暂不可用，已按季节估算');
      });
    });

    const locateBtn = $('#ai-locate');
    if (locateBtn) locateBtn.addEventListener('click', function () {
      if (!navigator.geolocation) { toast('浏览器不支持定位，请手动选择城市'); return; }
      toast('正在定位…');
      navigator.geolocation.getCurrentPosition(function (pos) {
        const c = nearestCity(pos.coords.latitude, pos.coords.longitude);
        if (!c) { toast('附近暂未开通，请手动选择城市'); return; }
        if (city) city.value = c;
        Data.setUserCity(c); // 只保存城市名，不保存精确坐标
        weather = null;
        renderWeather();
        fetchWeather(c);
        toast('已定位到 ' + c + '，正在读取当地气温');
      }, function () { toast('定位失败或未授权，请手动选择城市'); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
    });
    renderWeather();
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
  function buildMessages(ctx) {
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
    const sc = SCENES[ctx.scene] || SCENES['日常通勤'];
    const w = ctx.weather;
    const weatherLine = ctx.custom
      ? (ctx.city || '当地') + ' 自定义气温 ' + ctx.temp + '°C'
      : w.source === 'live'
        ? ctx.city + ' 当前实况 ' + ctx.temp + '°C（体感 ' + w.feels + '°C，' + w.desc + '，今日 ' + w.min + '~' + w.max + '°C）'
        : (ctx.city || '当地') + ' 按' + ctx.season + '季估算 ' + ctx.temp + '°C';
    const extra = weatherTip(w.code, ctx.temp);
    const system = '你是 OOTD STUDIO 的穿搭顾问。只使用用户提供的衣柜单品搭配，不得编造不存在的衣服。'
      + '回答必须是合法 JSON，不要使用 Markdown 代码块，不要输出 JSON 以外的文字。语言使用简体中文。';
    const user = [
      '出行信息：' + weatherLine + '。穿衣温度带：' + ctx.band.label + '。' + ctx.band.tip,
      '场景：' + ctx.scene + '。' + sc.brief,
      '风格偏好：' + (ctx.style ? ctx.style : '不限，按单品本身风格自由搭配') + '。季节（仅作衣柜分类参考，以气温为准）：' + ctx.season + '。',
      extra ? '天气特别注意：' + extra : '',
      '衣柜单品（JSON）：' + JSON.stringify(wardrobe),
      '请只从上述单品中挑选，生成 2 到 3 套完整搭配；每套都要能应对上述气温与场景。',
      '严格返回如下 JSON 结构：',
      '{"summary":"一句总体建议","outfits":[{"title":"搭配名","style":"风格标签","itemIds":[单品id数字],"why":"为什么适合当地和季节","tips":"穿法小技巧"}]}',
      'itemIds 必须是上面衣柜里真实存在的 id；每套 2 到 5 件；style 尽量贴合用户选择的风格。',
      'why 必须写明这套搭配为什么适合当前气温、场景与风格；tips 给出这一场景下的具体穿法。'
    ].filter(Boolean).join('\n');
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

  // 单品打分：温度带决定厚薄，场景决定类型，风格决定偏好
  function itemScore(it, ctx) {
    const cat = itemCategory(it);
    const season = itemSeason(it);
    const sc = SCENES[ctx.scene] || SCENES['日常通勤'];
    const key = ctx.band.key;
    let s = 0;
    if (key === 'hot' || key === 'warm') {
      if (cat === '外套') s -= 10;
      if (['凉鞋', '连衣裙', '上衣'].indexOf(cat) > -1) s += 3;
      if (season === '夏') s += 3;
      if (season === '冬') s -= 4;
    } else if (key === 'freezing' || key === 'cold') {
      if (cat === '外套') s += 10;
      if (cat === '靴子' || it.name.indexOf('高领') > -1) s += 3;
      if (season === '冬') s += 3;
      if (cat === '凉鞋') s -= 10;
      if (season === '夏') s -= 3;
    } else if (key === 'cool') {
      if (cat === '外套') s += 5;
      if (season === '秋' || season === '春') s += 2;
      if (cat === '凉鞋') s -= 4;
    } else if (season === ctx.season || season === '四季') {
      s += 2;
    }
    if (sc.cats.indexOf(cat) > -1) s += 2;
    if (sc.avoid.indexOf(cat) > -1) s -= 5;
    if (ctx.style) {
      if (it.style === ctx.style) s += 8;
      else s -= 3;
    }
    return s;
  }

  // 模型不可用时的规则搭配：明确标注为离线规则，不伪装成 AI 结果
  function offlineOutfits(ctx) {
    const sc = SCENES[ctx.scene] || SCENES['日常通勤'];
    const ranked = function (cats) {
      return items.filter(function (i) { return cats.indexOf(itemCategory(i)) > -1; })
        .map(function (i) { return { item: i, score: itemScore(i, ctx) }; })
        .sort(function (a, b) { return b.score - a.score; })
        .map(function (x) { return x.item; });
    };
    const tops = ranked(['上衣', '连衣裙']);
    const bottoms = ranked(['下装']);
    const outers = ranked(['外套']);
    const shoes = ranked(['鞋履', '单鞋', '靴子', '运动鞋', '凉鞋', '高跟鞋']);
    const extraCats = ['配饰', '包袋', '项链', '耳环', '戒指', '手链', '胸针', '口红']
      .filter(function (c) { return sc.cats.indexOf(c) > -1; });
    const extras = extraCats.length ? ranked(extraCats) : [];
    const at = function (arr, n) { return arr[n] || arr[0] || null; };
    const needOuter = ctx.band.layers > 0;
    const w = ctx.weather;
    const weatherLine = ctx.custom
      ? (ctx.city || '当地') + '自定义气温 ' + ctx.temp + '°C'
      : w.source === 'live'
        ? ctx.city + '当前 ' + ctx.temp + '°C，' + w.desc + '，体感 ' + w.feels + '°C'
        : (ctx.city || '当地') + '按季节估算 ' + ctx.temp + '°C';
    const extraTip = weatherTip(w.code, ctx.temp);
    const whyBase = weatherLine + '，属于' + ctx.band.label + '区间。' + ctx.band.tip
      + ' ' + sc.brief + '。' + (ctx.style ? '风格锁定「' + ctx.style + '」。' : '风格自由发挥。')
      + (extraTip ? ' ' + extraTip : '');
    const combos = [
      { title: ctx.band.label + ' · ' + ctx.scene, list: [at(tops, 0), at(bottoms, 0), needOuter ? at(outers, 0) : null, at(shoes, 0), at(extras, 0)] },
      { title: (ctx.style || '质感') + '进阶', list: [at(tops, 1), at(bottoms, 1), needOuter ? at(outers, 1) : null, at(shoes, 1), at(extras, 1)] }
    ];
    return combos.map(function (c) {
      const used = c.list.filter(Boolean);
      if (used.length < 2) used.push.apply(used, items.slice(0, 2));
      return {
        title: c.title,
        style: ctx.style || used.map(function (i) { return i.style; }).filter(Boolean)[0] || '',
        why: whyBase,
        tips: sc.tip + (needOuter ? ' 外套选方便穿脱的款式。' : ''),
        pieces: used.slice(0, 6).map(function (i) { return i.name; })
      };
    });
  }

  function similarLooks(outfits, ctx) {
    const styles = outfits.map(function (o) { return o.style; }).filter(Boolean);
    if (ctx.style) styles.push(ctx.style);
    const all = Data.getLooks() || [];
    return all.map(function (l) {
      let score = 0;
      const style = l.style || '';
      const tags = Array.isArray(l.tags) ? l.tags.join(' ') : String(l.tags || '');
      if (styles.some(function (s) { return style === s || style.indexOf(s) > -1 || tags.indexOf(s) > -1; })) score += 3;
      if (ctx.style && (style === ctx.style || tags.indexOf(ctx.style) > -1)) score += 3;
      if (ctx.scene && tags.indexOf(ctx.scene) > -1) score += 2;
      if (ctx.city && l.city === ctx.city) score += 2;
      score += Math.min(Number(l.likes) || 0, 500) / 500;
      return { look: l, score: score };
    }).filter(function (x) { return x.score > 0; })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, 6).map(function (x) { return x.look; });
  }

  function renderAI(info, ctx) {
    const result = $('#ai-result');
    if (!result) return;
    let html = '';
    if (info.mode === 'offline') html += '<div class="ai-fallback-note">离线规则建议 · 未调用 AI</div>';
    if (info.error) html += '<div class="ai-error">' + esc(info.error) + '</div>';
    html += '<div class="ai-context-chips">' +
      '<span class="ai-context-chip">城市 <strong>' + esc(ctx.city || '不限') + '</strong></span>' +
      '<span class="ai-context-chip">气温 <strong>' + ctx.temp + '°C</strong> · ' + esc(ctx.band.label) + '</span>' +
      '<span class="ai-context-chip">场景 <strong>' + esc(ctx.scene) + '</strong></span>' +
      '<span class="ai-context-chip">风格 <strong>' + esc(ctx.style || '不限') + '</strong></span>' +
      '</div>';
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
    if (box && App) App.renderLooks(box, similarLooks(info.outfits, ctx));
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
    const ctx = currentContext();
    const now = Date.now();
    if (now - lastAIAt < MIN_AI_GAP) { toast('请稍候再生成'); return; }
    lastAIAt = now;

    if (controller) controller.abort();
    controller = new global.AbortController();
    if (btn) { btn.disabled = true; btn.textContent = '生成中…'; }
    const result = $('#ai-result');
    if (result) result.innerHTML = '<div class="ai-status">正在阅读你的衣柜，结合 ' +
      (ctx.city || '当地') + ' ' + ctx.temp + '°C 与「' + esc(ctx.scene) + '」场景搭配…</div>';

    const prefix = (ctx.city || '当地') + ' ' + ctx.temp + '°C · ' + ctx.scene + ' · ' + (ctx.style || '自由风格') + '：';
    if (!modelId) {
      renderAI({
        mode: 'offline',
        summary: prefix + (demoMode
          ? '已读取你的演示衣橱，根据实时气温与场景，从 27 件预置单品中搭出下面几套。登录后即可让真实 AI 大模型为你量身搭配。'
          : '暂时没有可用的 AI 模型，先按气温、场景与衣柜单品给你几套离线搭配。'),
        outfits: offlineOutfits(ctx),
        error: demoMode ? '' : '模型目录为空或加载失败，可刷新页面重试。'
      }, ctx);
      if (btn) { btn.disabled = false; btn.textContent = demoMode ? '✦ 重新生成搭配' : '重新生成搭配'; }
      controller = null;
      return;
    }

    try {
      const text = await Cloud.askAI(buildMessages(ctx), modelId, controller.signal);
      const parsed = parseJSON(text);
      const outfits = normalizeOutfits(parsed);
      if (!outfits.length) throw new Error('模型返回中没有可用的单品组合');
      renderAI({
        mode: 'ai',
        summary: prefix + String(parsed.summary || '这是根据你的衣柜与当天天气生成的搭配建议。').slice(0, 300),
        outfits: outfits
      }, ctx);
    } catch (e) {
      renderAI({
        mode: 'offline',
        summary: prefix + '先用你衣柜里的单品搭出两套，稍后再让 AI 细化。',
        outfits: offlineOutfits(ctx),
        error: friendlyError(e)
      }, ctx);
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
    // 非阻塞读取所选城市的实时气温；失败时自动按季节估算
    fetchWeather(activeCity()).catch(function () {});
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
