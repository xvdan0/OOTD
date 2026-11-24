/* =============================================================
 * OOTD STUDIO — 商家 / 购物车 / 结算
 * 覆盖 shops.html / shop.html / cart.html / merchant.html
 * 未登录：本地 localStorage 演示；登录后：云端同步（失败自动降级）
 * 支付为演示通道，只生成订单记录，不接入真实资金
 * ============================================================= */
(function (global) {
  'use strict';

  const Data = global.OOTDData;
  const Cloud = global.OOTDCloud;
  const App = global.OOTDApp;
  const page = (document.body && document.body.getAttribute('data-page')) || '';
  const $ = function (s, root) { return (root || document).querySelector(s); };
  const $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  const PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="750"><rect width="100%" height="100%" fill="#ece9e4"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="22" fill="#9a948c">OOTD STUDIO</text></svg>'
  );

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(message, type) {
    if (App && typeof App.toast === 'function') return App.toast(message, type);
    const box = document.createElement('div');
    box.className = 'shop-toast ' + (type === 'error' ? 'is-error' : '');
    box.textContent = message;
    document.body.appendChild(box);
    setTimeout(function () { box.classList.add('show'); }, 20);
    setTimeout(function () { box.remove(); }, 2600);
  }

  const state = {
    user: null,
    merchants: [],
    products: [],
    cart: [],
    orders: [],
    imageMap: {},
    styleFilter: '全部',
    cityFilter: '全部',
    shopSort: 'default',
    currentMerchantId: '',
    activities: [],
    merchantSession: null,
    editingProductId: '',
    editingActivityId: ''
  };

  function updateBadge() {
    global.dispatchEvent(new CustomEvent('ootd:cart-changed'));
  }

  /* ---------- 图片：http 链接直接用，存储路径需要临时签名 ---------- */
  function imgSrc(path) {
    if (!path) return PLACEHOLDER;
    if (/^https?:\/\//i.test(path)) return path;
    return state.imageMap[path] || PLACEHOLDER;
  }

  async function ensureImages(paths) {
    const need = (paths || []).filter(function (p) {
      return p && !/^https?:\/\//i.test(p) && !state.imageMap[p];
    });
    if (!need.length || !state.user || !Cloud || !Cloud.shopImageUrls) return false;
    try {
      const map = await Cloud.shopImageUrls(need);
      let changed = false;
      Object.keys(map || {}).forEach(function (k) {
        if (map[k]) { state.imageMap[k] = map[k]; changed = true; }
      });
      return changed;
    } catch (e) { return false; }
  }

  /* ---------- 购买场景试穿：把商品映射成试衣间需要的单品 ---------- */
  const FIT_CATEGORY_WORDS = [
    { re: /半身裙|短裙|裙裤|裤/, cat: '下装' },
    { re: /连衣裙|长裙|裙子|旗袍|汉服|洛丽塔|JK/, cat: '连衣裙' },
    { re: /外套|西装|大衣|风衣|夹克|开衫|羽绒|棉服|披肩/, cat: '外套' },
    { re: /鞋|靴|凉鞋|拖鞋|高跟/, cat: '鞋履' },
    { re: /包|手提|背包|斜挎/, cat: '包袋' },
    { re: /项链|耳环|戒指|手链|胸针|首饰/, cat: '配饰' },
    { re: /上衣|T恤|衬衫|针织|毛衣|卫衣|背心|吊带/, cat: '上衣' }
  ];
  function inferCategory(name, fallback) {
    const s = String(name || '');
    for (let i = 0; i < FIT_CATEGORY_WORDS.length; i++) {
      if (FIT_CATEGORY_WORDS[i].re.test(s)) return FIT_CATEGORY_WORDS[i].cat;
    }
    return fallback || '上衣';
  }
  function fittingItem(product, imageOverride) {
    if (!product) return null;
    const name = product.name || '单品';
    const cat = product.category && product.category !== '其他'
      ? product.category : inferCategory(name);
    return {
      id: product.id,
      name: name,
      brand: product.brand || '',
      price: product.price,
      category: cat,
      image: product.image || '',
      flatImage: product.flatImage || product.flat_image || '',
      // 试穿只认商家发布的平面图；老数据/热门单品才退回主图
      _img: imgSrc(imageOverride || product.flatImage || product.flat_image || product.image),
      _product: product
    };
  }
  function cartFittingItem(row) {
    const source = Data.getShopProduct(row.id);
    return fittingItem({
      id: row.id, name: row.name, brand: row.brand, price: row.price,
      image: row.image,
      flatImage: row.flatImage || (source && (source.flatImage || source.flat_image)) || '',
      category: (source && source.category) || inferCategory(row.name),
      shopId: row.shopId, shopName: row.shopName
    });
  }

  function cartRowFromCloud(r) {
    return {
      id: String(r.product_id),
      cloudId: r.id,
      shopId: String(r.merchant_id || ''),
      shopName: r.shop_name || '',
      name: r.name || '',
      brand: r.brand || '',
      price: Number(r.price) || 0,
      image: r.image || '',
      qty: Number(r.qty) || 1,
      stock: 99,
      selected: r.selected !== false
    };
  }

  /* ---------- 加载：先本地立即可见，再异步同步云端 ---------- */
  async function load() {
    state.merchants = Data.getMerchants();
    state.products = Data.getShopProducts();
    state.cart = Data.getCart();
    state.orders = Data.getOrders();
    state.activities = Data.getActivities();
    state.merchantSession = Data.getMerchantSession ? Data.getMerchantSession() : null;

    if (!Cloud) return;
    try {
      const session = await Cloud.getSession();
      state.user = session.user || null;
      if (!state.user) return;
      const [merchantRes, productRes, cartRes, orderRes, activityRes] = await Promise.all([
        Cloud.listMerchants(), Cloud.listShopProducts(), Cloud.listCart(), Cloud.listOrders(), Cloud.listActivities()
      ]);
      if (!merchantRes.error) {
        Data.mergeCloudMerchants(merchantRes.rows);
        state.merchants = Data.getMerchants();
      }
      if (!productRes.error) {
        Data.mergeCloudProducts(productRes.rows);
        state.products = Data.getShopProducts();
      }
      if (!orderRes.error) {
        Data.mergeCloudOrders(orderRes.rows);
        state.orders = Data.getOrders();
      }
      if (!activityRes.error) {
        Data.mergeCloudActivities(activityRes.rows);
        state.activities = Data.getActivities();
      }
      if (!cartRes.error && cartRes.rows.length) {
        const local = Data.getCart();
        if (!local.length) {
          Data.replaceCart(cartRes.rows.map(cartRowFromCloud));
          state.cart = Data.getCart();
        } else {
          // 本地已有记录时，把云端行按商品 id 合并进来
          const byId = {};
          local.forEach(function (x) { byId[String(x.id)] = x; });
          cartRes.rows.forEach(function (r) {
            const row = cartRowFromCloud(r);
            if (!byId[row.id]) byId[row.id] = row;
          });
          Data.replaceCart(Object.keys(byId).map(function (k) { return byId[k]; }));
          state.cart = Data.getCart();
        }
      }
    } catch (e) {
      // 云环境不可用时保持本地演示数据
    }
    refresh();
  }

  function refresh() {
    if (page === 'shops') { renderShopFilters(); renderShops(); }
    else if (page === 'shop') renderShopDetail();
    else if (page === 'cart') { renderCart(); renderCheckoutSummary(); }
    else if (page === 'merchant') renderMerchant();
    else if (page === 'me') renderMyOrders();
    updateBadge();
  }

  /* =============================================================
   * 店铺广场
   * ============================================================= */
  function renderShopFilters() {
    const box = $('#shop-style-filters');
    if (box) {
      box.innerHTML = ['全部'].concat(Data.STYLES.slice(1)).map(function (s) {
        return '<button type="button" class="category-chip' + (s === state.styleFilter ? ' active' : '') +
          '" data-shop-style="' + esc(s) + '">' + esc(s) + '</button>';
      }).join('');
    }
    const select = $('#shop-city-filter');
    if (select) {
      const cities = [];
      state.merchants.forEach(function (m) { if (m.city && cities.indexOf(m.city) === -1) cities.push(m.city); });
      select.innerHTML = '<option value="全部">全部城市</option>' + cities.map(function (c) {
        return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
      }).join('');
      select.value = state.cityFilter;
    }
  }

  function renderShops() {
    const grid = $('#merchant-grid');
    if (!grid) return;
    const list = state.merchants.filter(function (m) {
      const styleOk = state.styleFilter === '全部' || m.style === state.styleFilter;
      const cityOk = state.cityFilter === '全部' || m.city === state.cityFilter;
      return styleOk && cityOk;
    });
    const meta = $('#shop-result-meta');
    if (meta) meta.textContent = '共 ' + list.length + ' 家店铺';

    grid.innerHTML = list.length ? list.map(function (m) {
      const count = Data.getShopProducts(m.id).length;
      return '<a class="shop-card" href="shop.html?id=' + encodeURIComponent(m.id) + '">' +
        '<div class="shop-card-cover"><img src="' + esc(imgSrc(m.cover)) + '" alt="' + esc(m.name) + '" loading="lazy" onerror="imgFallback(this)"></div>' +
        '<div class="shop-card-body">' +
        '<div class="shop-card-top"><span class="shop-card-avatar"><img src="' + esc(imgSrc(m.avatar)) + '" alt="" onerror="imgFallback(this)"></span>' +
        '<span class="shop-card-style">' + esc(m.style || '风格') + '</span></div>' +
        '<h3>' + esc(m.name) + '</h3><p>' + esc(m.tagline || '这家店还没有一句话介绍') + '</p>' +
        '<div class="shop-card-foot"><span>' + esc(m.city || '城市未填写') + ' · ★ ' + esc(m.rating || '5.0') + '</span>' +
        '<span>' + count + ' 件单品 →</span></div></div></a>';
    }).join('') : '<div class="shop-empty">这个筛选条件下还没有店铺。<a href="merchant.html">申请入驻 →</a></div>';

    ensureImages(list.map(function (m) { return m.cover; }).concat(list.map(function (m) { return m.avatar; })))
      .then(function (changed) { if (changed) renderShops(); });
  }

  /* =============================================================
   * 店铺详情
   * ============================================================= */
  function currentShopId() {
    try { return new URLSearchParams(global.location.search).get('id') || ''; }
    catch (e) { return ''; }
  }

  function renderShopDetail() {
    const id = currentShopId();
    const shop = Data.getMerchant(id);
    const grid = $('#shop-products');
    if (!shop) {
      if (grid) grid.innerHTML = '<div class="shop-empty">没有找到这家店铺。<a href="shops.html">返回店铺广场 →</a></div>';
      return;
    }
    document.title = shop.name + ' — OOTD STUDIO';
    const cover = $('#shop-cover');
    if (cover) cover.src = imgSrc(shop.cover);
    const nameEl = $('#shop-name');
    if (nameEl) nameEl.textContent = shop.name;
    const tagline = $('#shop-tagline');
    if (tagline) tagline.textContent = shop.tagline || '';
    const meta = $('#shop-meta');
    if (meta) {
      meta.innerHTML = '<span>' + esc(shop.style || '风格') + '</span><span>' + esc(shop.city || '城市未填写') +
        '</span><span>★ ' + esc(shop.rating || '5.0') + '</span><span>' + esc(shop.followers || 0) + ' 人关注</span><span>主理人 ' + esc(shop.owner || 'OOTD 用户') + '</span>';
    }
    const desc = $('#shop-description');
    if (desc) desc.innerHTML = '<span class="eyebrow">ABOUT THE SHOP</span><p>' + esc(shop.description || '') + '</p>';

    // 店铺活动：只展示有效期内的
    const activities = Data.getActivities(id).filter(Data.activityIsLive);
    const actSection = $('#shop-activities-section');
    const actGrid = $('#shop-activities');
    if (actSection) actSection.hidden = activities.length === 0;
    if (actGrid) {
      actGrid.innerHTML = activities.map(function (a) {
        return '<article class="shop-activity-card">' +
          '<div class="shop-activity-badge">' + esc(a.badge || a.type || '活动') + '</div>' +
          '<div class="shop-activity-info"><span class="product-tag">' + esc(a.type || '活动') + '</span>' +
          '<h3 class="h4">' + esc(a.title) + '</h3>' +
          (a.summary ? '<p class="tiny">' + esc(a.summary) + '</p>' : '') +
          '<span class="shop-activity-date">' + esc(a.end ? '至 ' + a.end : '长期有效') + '</span>' +
          '</div></article>';
      }).join('');
    }

    let items = Data.getShopProducts(id);
    if (state.shopSort === 'price-asc') items = items.slice().sort(function (a, b) { return a.price - b.price; });
    if (state.shopSort === 'price-desc') items = items.slice().sort(function (a, b) { return b.price - a.price; });
    const count = $('#shop-product-count');
    if (count) count.textContent = '这家店目前有 ' + items.length + ' 件在售单品。';

    if (grid) {
      grid.innerHTML = items.length ? items.map(function (p) {
        const out = Number(p.stock) === 0;
        const pricing = Data.priceWithActivity(p, activities);
        const onSale = !!(pricing.activity && pricing.price < pricing.original);
        return '<article class="product-card shop-product">' +
          '<div class="product-media"><img src="' + esc(imgSrc(p.image)) + '" alt="' + esc(p.name) + '" loading="lazy" onerror="imgFallback(this)">' +
          (onSale ? '<span class="product-sale-flag">' + esc(pricing.activity.badge || '活动价') + '</span>' : '') +
          '<button type="button" class="product-tryon" data-action="open-fitting" data-source="shop-product" data-id="' + esc(p.id) + '">试穿</button>' +
          (out ? '<span class="product-soldout">暂时售罄</span>' : '<button type="button" class="product-quick-add" data-action="shop-add-cart" data-id="' + esc(p.id) + '" aria-label="加入购物车">+</button>') +
          '</div><div class="product-body">' +
          '<span class="product-tag">' + esc(p.category || '单品') + (p.style ? ' · ' + esc(p.style) : '') + '</span>' +
          '<div class="product-name">' + esc(p.name) + '</div>' +
          '<div class="product-brand">' + esc(p.brand || shop.name) + (p.sold ? ' · 已售 ' + esc(p.sold) : '') + '</div>' +
          '<div class="product-foot"><span class="product-price">' + Data.formatPrice(pricing.price) + '</span>' +
          (onSale ? '<span class="product-price-old">' + Data.formatPrice(pricing.original) + '</span>' : '') +
          '<button type="button" class="text-btn tryon-btn" data-action="open-fitting" data-source="shop-product" data-id="' + esc(p.id) + '">试穿</button>' +
          '<button type="button" class="btn btn-sm" data-action="shop-add-cart" data-id="' + esc(p.id) + '"' + (out ? ' disabled' : '') + '>加入购物车</button>' +
          '</div></div>' +
          '<div class="product-flat"><img src="' + esc(imgSrc(p.flatImage || p.image)) + '" alt="' + esc(p.name) + ' 平面图" loading="lazy" onerror="imgFallback(this)"><span>平面图 · 用于试穿</span></div>' +
          '</article>';
      }).join('') : '<div class="shop-empty">这家店还没有上架商品。</div>';
    }
    ensureImages(items.map(function (p) { return p.flatImage || p.image; }).concat([shop.cover]))
      .then(function (changed) { if (changed) renderShopDetail(); });
  }

  function addToCart(product, qty, silent) {
    const r = Data.addToCart(product, qty || 1);
    if (!r.ok) { toast(r.error, 'error'); return; }
    state.cart = Data.getCart();
    updateBadge();
    if (!silent) toast('已加入购物车');
    if (state.user && Cloud) {
      Cloud.addCartItem(Object.assign({}, product, { qty: qty || 1, shopName: product.shopName || '' })).catch(function () {});
    }
  }

  /* 试衣间数据源：商品卡 / 购物车 / 首页热门单品 */
  global.OOTDFittingSource = function (source, el) {
    const node = el || null;
    const id = node && node.getAttribute ? node.getAttribute('data-id') : '';
    if (source === 'shop-product' || (source && source.indexOf('shop-product:') === 0)) {
      const pid = id || (source.split(':')[1] || '');
      const p = Data.getShopProduct(pid);
      return p ? [fittingItem(p)].filter(Boolean) : [];
    }
    if (source === 'cart') {
      const rows = Data.getCart();
      const picked = rows.filter(function (x) { return x.selected !== false; });
      return (picked.length ? picked : rows).map(cartFittingItem).filter(Boolean);
    }
    if (source === 'cart-item') {
      const row = Data.getCart().find(function (x) { return String(x.id) === String(id); });
      return row ? [cartFittingItem(row)].filter(Boolean) : [];
    }
    if (source === 'hot' && node) {
      const name = node.getAttribute('data-name') || '';
      const image = node.getAttribute('data-image') || '';
      const priceText = node.getAttribute('data-price') || '';
      const product = {
        id: hotItemId(name), name: name,
        brand: node.getAttribute('data-brand') || '',
        price: Data.parsePrice(priceText),
        category: inferCategory(name, node.getAttribute('data-category') || ''),
        image: image, shopId: 'hot', shopName: 'OOTD 本周精选'
      };
      return [fittingItem(product, image)].filter(Boolean);
    }
    // 兜底：带 data-id 的商品直接按商品处理
    if (id) {
      const p = Data.getShopProduct(id);
      return p ? [fittingItem(p)].filter(Boolean) : [];
    }
    return [];
  };

  // 试衣间里的「加入购物车」：购物车页本身不需要再加购
  global.OOTDFittingAddToCart = page === 'cart' ? null : function (list) {
    let count = 0;
    (list || []).forEach(function (it) {
      const p = it && it._product;
      if (!p) return;
      let price = p.price;
      const shop = p.shopId ? Data.getMerchant(p.shopId) : null;
      if (shop && Data.priceWithActivity) {
        price = Data.priceWithActivity(p, Data.getActivities(shop.id).filter(Data.activityIsLive)).price;
      }
      addToCart(Object.assign({}, p, { price: price, shopName: shop ? shop.name : (p.shopName || '') }), 1, true);
      count++;
    });
    if (count) toast(count + ' 件试穿单品已加入购物车');
  };

  /* =============================================================
   * 购物车与结算
   * ============================================================= */
  function shopNameOf(id) {
    if (id === 'hot') return 'OOTD 本周精选';
    const m = Data.getMerchant(id);
    return m ? m.name : '其他店铺';
  }

  function hotItemId(name) {
    let h = 0;
    const text = String(name || '');
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
    return 'H' + h.toString(36);
  }

  function cartRowHTML(item) {
    const unit = Data.formatPrice(item.price);
    const subtotal = Data.formatPrice((Number(item.price) || 0) * (Number(item.qty) || 1));
    return '<div class="cart-item' + (item.selected ? '' : ' is-unselected') + '">' +
      '<label class="cart-check"><input type="checkbox" data-cart-select="' + esc(item.id) + '"' + (item.selected ? ' checked' : '') + '></label>' +
      '<a class="cart-item-image" href="shop.html?id=' + encodeURIComponent(item.shopId || '') + '"><img src="' + esc(imgSrc(item.image)) + '" alt="' + esc(item.name) + '" onerror="imgFallback(this)"></a>' +
      '<div class="cart-item-info"><div class="cart-item-name">' + esc(item.name) + '</div>' +
      '<div class="tiny">' + esc(item.brand || '') + ' · 单价 ' + unit + '</div>' +
      '<button type="button" class="text-btn tryon-btn" data-action="open-fitting" data-source="cart-item" data-id="' + esc(item.id) + '">试穿</button></div>' +
      '<div class="cart-qty"><button type="button" data-action="cart-qty" data-id="' + esc(item.id) + '" data-step="-1" aria-label="减少数量">−</button>' +
      '<input type="number" min="1" max="99" value="' + esc(item.qty) + '" data-cart-qty="' + esc(item.id) + '" aria-label="数量">' +
      '<button type="button" data-action="cart-qty" data-id="' + esc(item.id) + '" data-step="1" aria-label="增加数量">+</button></div>' +
      '<div class="cart-item-subtotal">' + subtotal + '</div>' +
      '<button type="button" class="cart-remove" data-action="cart-remove" data-id="' + esc(item.id) + '" aria-label="移除商品">×</button>' +
      '</div>';
  }

  function renderCart() {
    const box = $('#cart-groups');
    if (!box) return;
    if (!state.cart.length) {
      box.innerHTML = '<div class="shop-empty">购物车还是空的。<a href="shops.html">去逛设计师店铺 →</a></div>';
    } else {
      const groups = {};
      state.cart.forEach(function (x) {
        const key = x.shopId || 'other';
        if (!groups[key]) groups[key] = [];
        groups[key].push(x);
      });
      box.innerHTML = Object.keys(groups).map(function (key) {
        return '<div class="cart-group"><div class="cart-group-head"><a href="shop.html?id=' + encodeURIComponent(key) + '">' +
          esc(shopNameOf(key)) + ' →</a></div>' + groups[key].map(cartRowHTML).join('') + '</div>';
      }).join('');
      ensureImages(state.cart.map(function (x) { return x.image; })).then(function (changed) { if (changed) renderCart(); });
    }
    const allCheckbox = $('#cart-select-all');
    if (allCheckbox) allCheckbox.checked = state.cart.length > 0 && state.cart.every(function (x) { return x.selected; });
    const count = $('#cart-item-count');
    if (count) count.textContent = '共 ' + state.cart.reduce(function (s, x) { return s + (Number(x.qty) || 0); }, 0) + ' 件商品';
    const selectedCount = state.cart.filter(function (x) { return x.selected; }).length;
    const subtotal = Data.getCartTotal();
    if ($('#cart-subtotal')) $('#cart-subtotal').textContent = Data.formatPrice(subtotal);
    if ($('#cart-shipping')) $('#cart-shipping').textContent = '¥0';
    if ($('#cart-total')) $('#cart-total').textContent = Data.formatPrice(subtotal);
    const btn = $('#cart-checkout-btn');
    if (btn) btn.disabled = !selectedCount;
  }

  function showView(name) {
    const views = { cart: '#cart-view', checkout: '#checkout-view', success: '#order-success-view' };
    Object.keys(views).forEach(function (k) {
      const el = $(views[k]);
      if (el) el.hidden = k !== name;
    });
    global.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderCheckoutSummary() {
    const box = $('#checkout-summary');
    if (!box) return;
    const selected = state.cart.filter(function (x) { return x.selected; });
    box.innerHTML = selected.length ? selected.map(function (x) {
      return '<div class="checkout-item"><img src="' + esc(imgSrc(x.image)) + '" alt="" onerror="imgFallback(this)">' +
        '<div><strong>' + esc(x.name) + '</strong><span>× ' + esc(x.qty) + '</span></div>' +
        '<span>' + Data.formatPrice((Number(x.price) || 0) * (Number(x.qty) || 1)) + '</span></div>';
    }).join('') + '<div class="checkout-total"><span>合计</span><strong>' + Data.formatPrice(Data.getCartTotal()) + '</strong></div>'
      : '<p class="tiny">没有选中商品</p>';
    const amount = $('#pay-amount');
    if (amount) amount.textContent = Data.formatPrice(Data.getCartTotal());
    ensureImages(selected.map(function (x) { return x.image; })).then(function (changed) { if (changed) renderCheckoutSummary(); });
  }

  function orderNo() {
    const d = new Date();
    const ymd = String(d.getFullYear()) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    return 'OOTD' + ymd + String(Date.now()).slice(-6);
  }

  async function submitCheckout(form) {
    const selected = state.cart.filter(function (x) { return x.selected; });
    if (!selected.length) { toast('请先选择要结算的商品', 'error'); return; }
    const fd = new FormData(form);
    const address = {
      name: String(fd.get('name') || '').trim(),
      phone: String(fd.get('phone') || '').trim(),
      city: String(fd.get('city') || '').trim(),
      zip: String(fd.get('zip') || '').trim(),
      detail: String(fd.get('address') || '').trim()
    };
    const shopIds = [];
    const sellerIds = [];
    selected.forEach(function (x) {
      if (x.shopId && shopIds.indexOf(x.shopId) === -1) shopIds.push(x.shopId);
    });
    shopIds.forEach(function (sid) {
      const m = Data.getMerchant(sid);
      if (m && m.ownerId && sellerIds.indexOf(m.ownerId) === -1) sellerIds.push(m.ownerId);
    });
    const payload = {
      items: selected.map(function (x) {
        return { id: x.id, name: x.name, brand: x.brand, price: x.price, image: x.image, qty: x.qty, shopId: x.shopId, shopName: x.shopName };
      }),
      amount: Data.getCartTotal(),
      shipping: 0,
      buyer: address.name,
      payment: String(fd.get('payment') || 'wechat'),
      address: address,
      shopIds: shopIds,
      sellerIds: sellerIds
    };

    let order = null;
    if (state.user && Cloud) {
      try {
        const res = await Cloud.createOrder(payload);
        if (res.ok && res.row) {
          order = {
            id: res.row.order_no || String(res.row.id),
            orderNo: res.row.order_no || String(res.row.id),
            items: payload.items, amount: payload.amount, shipping: 0, status: 'paid',
            payment: payload.payment, address: address, buyer: address.name,
            shopIds: shopIds, createdAt: res.row.created_at || new Date().toISOString(), synced: true
          };
        } else {
          toast('云端下单失败，已在本地生成演示订单：' + res.error);
        }
      } catch (e) { toast('网络连接失败，已在本地生成演示订单'); }
    }
    if (!order) {
      const no = orderNo();
      order = Object.assign({ id: no, orderNo: no, status: 'paid', createdAt: new Date().toISOString() }, payload);
    }
    Data.addOrder(order);
    state.orders = Data.getOrders();

    const remain = state.cart.filter(function (x) { return !x.selected; });
    Data.replaceCart(remain);
    state.cart = Data.getCart();
    updateBadge();
    if (state.user && Cloud) {
      selected.forEach(function (x) {
        const cid = x.cloudId || x.id;
        Cloud.removeCartItem(cid).catch(function () {});
      });
    }
    const successBox = $('#success-order');
    if (successBox) {
      successBox.innerHTML = '<div class="success-row"><span>订单编号</span><strong>' + esc(order.orderNo || order.id) + '</strong></div>' +
        '<div class="success-row"><span>收货人</span><span>' + esc(address.name) + ' · ' + esc(address.phone) + '</span></div>' +
        '<div class="success-row"><span>支付方式</span><span>' + esc(paymentName(order.payment)) + '（演示）</span></div>' +
        '<div class="success-row"><span>支付金额</span><strong>' + Data.formatPrice(order.amount) + '</strong></div>';
    }
    showView('success');
    toast('支付成功，订单已生成');
  }

  function paymentName(value) {
    return { wechat: '微信支付', alipay: '支付宝', card: '银行卡' }[value] || '演示支付';
  }

  /* =============================================================
   * 个人中心：订单记录
   * ============================================================= */
  function renderMyOrders() {
    const box = $('#my-orders');
    if (!box) return;
    if (!state.orders.length) {
      box.innerHTML = '<div class="shop-empty">还没有订单。<a href="shops.html">去逛店 →</a></div>';
      return;
    }
    box.innerHTML = state.orders.map(function (o) {
      const items = Array.isArray(o.items) ? o.items : [];
      const names = items.slice(0, 3).map(function (it) { return it.name; }).join('、') + (items.length > 3 ? ' 等' : '');
      return '<div class="manage-order"><div><strong>' + esc(o.orderNo || o.id) + '</strong>' +
        '<span>' + esc((o.createdAt || '').slice(0, 10)) + ' · ' + esc(names) + '</span></div>' +
        '<div><b>' + Data.formatPrice(o.amount) + '</b><span class="order-status">' +
        esc(o.status === 'paid' ? '已支付（演示）' : (o.status || '')) + '</span></div></div>';
    }).join('');
  }

  /* =============================================================
   * 商家中心
   * ============================================================= */
  function fillSelects() {
    const styleOptions = Data.STYLES.slice(1);
    const categoryOptions = ['上衣', '下装', '外套', '连衣裙', '包袋', '鞋履', '配饰', '其他'];
    [['#shop-style-input', styleOptions], ['#product-style', styleOptions], ['#product-category', categoryOptions]].forEach(function (pair) {
      const el = $(pair[0]);
      if (el) el.innerHTML = pair[1].map(function (s) { return '<option value="' + esc(s) + '">' + esc(s) + '</option>'; }).join('');
    });
  }

  function myMerchant() {
    if (!state.currentMerchantId) return null;
    return Data.getMerchant(state.currentMerchantId);
  }

  function renderMerchantAuth() {
    const bar = $('#merchant-auth-bar');
    const text = $('#merchant-auth-text');
    const loginLink = $('#merchant-login-link');
    const logoutBtn = $('#merchant-logout-btn');
    const deleteBtn = $('#merchant-delete-account');
    const signedIn = !!(state.user || state.merchantSession);
    if (text) {
      text.textContent = signedIn
        ? '已登录商家账号：店铺、商品与活动会同步到云端，可在多设备管理。'
        : '当前为演示模式：未登录也能体验入驻、上新与活动管理，数据保存在本机浏览器。';
    }
    if (loginLink) loginLink.style.display = signedIn ? 'none' : '';
    if (logoutBtn) logoutBtn.style.display = signedIn ? '' : 'none';
    if (deleteBtn) deleteBtn.style.display = signedIn ? '' : 'none';
    if (bar) bar.classList.toggle('is-signed', signedIn);
  }

  function renderMerchant() {
    renderMerchantAuth();
    const mine = myMerchant();
    const notice = $('#merchant-notice');
    if (notice) {
      notice.innerHTML = state.user
        ? '已登录：入驻信息会同步保存到云端，图片上传仅登录用户可见。'
        : '当前为<strong>本地演示模式</strong>：未登录也能完成入驻与上架，数据保存在本机浏览器。登录后可同步到云端。';
    }
    const onboard = $('#onboard-view');
    const dashboard = $('#dashboard-view');
    if (onboard) onboard.hidden = !!mine;
    if (dashboard) dashboard.hidden = !mine;
    if (!mine) return;

    const nameEl = $('#dashboard-shop-name');
    if (nameEl) nameEl.textContent = mine.name;
    const metaEl = $('#dashboard-shop-meta');
    if (metaEl) metaEl.textContent = [mine.style, mine.city, mine.tagline].filter(Boolean).join(' · ');
    const link = $('#dashboard-shop-link');
    if (link) link.href = 'shop.html?id=' + encodeURIComponent(mine.id);

    const items = Data.getShopProducts(mine.id);
    const shopOrders = Data.getOrdersByShop(mine.id);
    const stats = $('#merchant-stats');
    if (stats) {
      stats.innerHTML = '<div class="merchant-stat"><strong>' + items.length + '</strong><span>在售商品</span></div>' +
        '<div class="merchant-stat"><strong>' + shopOrders.length + '</strong><span>店铺订单</span></div>' +
        '<div class="merchant-stat"><strong>' + Data.formatPrice(shopOrders.reduce(function (s, o) { return s + (Number(o.amount) || 0); }, 0)) + '</strong><span>演示成交额</span></div>';
    }
    const count = $('#manage-product-count');
    if (count) count.textContent = items.length + ' 件';
    const list = $('#manage-products');
    if (list) {
      list.innerHTML = items.length ? items.map(function (p) {
        return '<div class="manage-item"><img src="' + esc(imgSrc(p.image)) + '" alt="" onerror="imgFallback(this)">' +
          '<div><strong>' + esc(p.name) + '</strong><span>' + esc(p.category || '') + ' · ' + esc(p.style || '') + ' · 库存 ' + esc(p.stock || 0) + '</span></div>' +
          '<b>' + Data.formatPrice(p.price) + '</b>' +
          '<span class="manage-item-actions">' +
          '<button type="button" class="text-btn" data-action="product-edit" data-id="' + esc(p.id) + '">编辑</button>' +
          '<button type="button" class="text-btn danger" data-action="product-delete" data-id="' + esc(p.id) + '">删除</button>' +
          '</span></div>';
      }).join('') : '<p class="tiny">还没有商品，用左侧表单上架第一件。</p>';
    }
    const orderBox = $('#manage-orders');
    if (orderBox) {
      orderBox.innerHTML = shopOrders.length ? shopOrders.map(function (o) {
        const myItems = (o.items || []).filter(function (it) { return String(it.shopId) === String(mine.id); });
        const total = myItems.reduce(function (s, it) { return s + (Number(it.price) || 0) * (Number(it.qty) || 1); }, 0);
        return '<div class="manage-order"><div><strong>' + esc(o.orderNo || o.id) + '</strong>' +
          '<span>' + esc((o.createdAt || '').slice(0, 10)) + ' · ' + esc(o.buyer || '买家') + '</span></div>' +
          '<div><b>' + Data.formatPrice(total) + '</b><span class="order-status">' + esc(o.status === 'paid' ? '已支付（演示）' : o.status || '') + '</span></div></div>';
      }).join('') : '<p class="tiny">暂无订单。去店铺逛逛并下一单试试。</p>';
    }
    renderManageActivities(mine.id);
    ensureImages(items.map(function (p) { return p.flatImage || p.image; }).concat([mine.cover])).then(function (changed) { if (changed) renderMerchant(); });
  }

  function renderManageActivities(shopId) {
    const box = $('#manage-activities');
    if (!box) return;
    const list = Data.getActivities(shopId);
    box.innerHTML = list.length ? list.map(function (a) {
      const live = Data.activityIsLive(a);
      return '<div class="manage-activity">' +
        '<div class="manage-activity-badge">' + esc(a.badge || a.type || '活动') + '</div>' +
        '<div class="manage-activity-body"><strong>' + esc(a.title) + '</strong>' +
        '<span>' + esc(a.type || '活动') + (a.start || a.end ? ' · ' + esc(a.start || '') + ' 至 ' + esc(a.end || '') : '') + '</span>' +
        (a.summary ? '<p class="tiny">' + esc(a.summary) + '</p>' : '') + '</div>' +
        '<span class="activity-status ' + (live ? 'live' : 'ended') + '">' + (live ? '进行中' : '未开始/已结束') + '</span>' +
        '<span class="manage-item-actions">' +
        '<button type="button" class="text-btn" data-action="activity-edit" data-id="' + esc(a.id) + '">编辑</button>' +
        '<button type="button" class="text-btn danger" data-action="activity-delete" data-id="' + esc(a.id) + '">删除</button>' +
        '</span></div>';
    }).join('') : '<p class="tiny">还没有活动，点击右上角「新建活动」创建第一个。</p>';
  }

  async function submitOnboard(form) {
    const fd = new FormData(form);
    const payload = {
      name: String(fd.get('name') || '').trim(),
      owner: String(fd.get('owner') || (state.user && state.user.name) || '主理人').trim(),
      style: String(fd.get('style') || '极简'),
      city: String(fd.get('city') || '').trim(),
      tagline: String(fd.get('tagline') || '').trim(),
      description: String(fd.get('description') || '').trim(),
      cover: String(fd.get('cover') || '').trim()
    };
    if (!payload.name) { toast('请填写店铺名称', 'error'); return; }
    const file = ($('#shop-cover-file') && $('#shop-cover-file').files[0]) || null;

    let created = null;
    if (state.user && Cloud) {
      try {
        const res = await Cloud.createMerchant(payload, file);
        if (res.ok && res.row) created = res.row;
        else if (res.code === 'already_merchant') {
          const found = await Cloud.getMyMerchant();
          if (found.row) created = found.row;
        }
      } catch (e) { /* 云端失败走本地演示 */ }
    }
    if (created) {
      Data.mergeCloudMerchants([created]);
      state.currentMerchantId = String(created.id);
    } else {
      const local = Object.assign({}, payload, {
        id: 'M' + Date.now(),
        cover: payload.cover,
        avatar: '',
        rating: 5,
        followers: 0,
        isMine: true,
        ownerId: state.user ? state.user.id : '',
        createdAt: new Date().toISOString()
      });
      const res = Data.addMerchant(local);
      if (!res.ok) { toast(res.error, 'error'); return; }
      state.currentMerchantId = local.id;
    }
    state.merchants = Data.getMerchants();
    renderMerchant();
    toast('入驻成功，开始上架商品吧');
  }

  async function submitProduct(form) {
    const mine = myMerchant();
    if (!mine) { toast('请先完成入驻', 'error'); return; }
    const fd = new FormData(form);
    const payload = {
      merchant_id: String(mine.id),
      name: String(fd.get('name') || '').trim(),
      brand: String(fd.get('brand') || mine.name).trim(),
      price: Number(fd.get('price') || 0),
      original_price: Number(fd.get('original_price') || 0),
      category: String(fd.get('category') || '其他'),
      style: String(fd.get('style') || mine.style || ''),
      stock: Math.max(0, Math.floor(Number(fd.get('stock') || 0))),
      image: String(fd.get('image') || '').trim(),
      flat_image: String(fd.get('flat_image') || '').trim(),
      description: String(fd.get('description') || '').trim()
    };
    if (!payload.name || payload.price <= 0) { toast('请填写商品名称和正确价格', 'error'); return; }
    const file = ($('#product-image-file') && $('#product-image-file').files[0]) || null;
    const flatFile = ($('#product-flat-file') && $('#product-flat-file').files[0]) || null;
    const localFlatImage = flatFile ? await new Promise(function (resolve) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { resolve(''); };
      reader.readAsDataURL(flatFile);
    }) : '';
    // 平面图是试穿的唯一图源，上架/编辑都必须提供
    if (!payload.flat_image && !flatFile) {
      toast('请填写平面图链接或上传平面图（用于 3D 试穿）', 'error');
      $('#product-flat-file') && $('#product-flat-file').focus();
      return;
    }

    const isEdit = !!state.editingProductId;
    let saved = null;
    if (state.user && Cloud) {
      try {
        if (isEdit && Cloud.updateShopProduct) {
          const res = await Cloud.updateShopProduct(state.editingProductId, payload, flatFile);
          if (res.ok && res.row) saved = res.row;
          else toast('云端保存失败，已存本地：' + res.error);
        } else {
          const res = await Cloud.addShopProduct(payload, file, flatFile);
          if (res.ok && res.row) saved = res.row;
          else toast('云端上架失败，已保存到本地：' + res.error);
        }
      } catch (e) { /* 本地兜底 */ }
    }
    if (saved) {
      Data.mergeCloudProducts([saved]);
    } else if (isEdit) {
      const editPatch = {
        name: payload.name, brand: payload.brand, price: payload.price,
        originalPrice: payload.original_price, category: payload.category,
        style: payload.style, stock: payload.stock, description: payload.description,
        flatImage: localFlatImage || payload.flat_image
      };
      if (payload.image) editPatch.image = payload.image;
      Data.updateShopProduct(state.editingProductId, editPatch);
    } else {
      const local = Object.assign({}, payload, {
        id: 'P' + Date.now(),
        shopId: mine.id,
        price: payload.price,
        originalPrice: payload.original_price,
        flatImage: localFlatImage || payload.flat_image,
        sold: 0,
        createdAt: new Date().toISOString()
      });
      const res = Data.addShopProduct(local);
      if (!res.ok) { toast(res.error, 'error'); return; }
    }
    state.products = Data.getShopProducts();
    form.reset();
    state.editingProductId = '';
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.textContent = '上架商品';
    renderMerchant();
    toast(isEdit ? '商品已更新' : '商品已上架');
  }

  async function deleteProduct(id) {
    if (!global.confirm('确定要下架这件商品吗？')) return;
    let done = false;
    if (state.user && Cloud) {
      try {
        const res = await Cloud.deleteShopProduct(id);
        done = !!res.ok;
      } catch (e) { /* 本地兜底 */ }
    }
    if (!done) Data.deleteShopProduct(id);
    state.products = Data.getShopProducts();
    renderMerchant();
    toast('商品已下架');
  }

  function openActivityForm(activity) {
    const form = $('#activity-form');
    if (!form) return;
    form.hidden = false;
    state.editingActivityId = activity ? String(activity.id) : '';
    form.querySelector('#activity-title').value = activity ? (activity.title || '') : '';
    form.querySelector('#activity-type').value = activity ? (activity.type || '上新') : '上新';
    form.querySelector('#activity-badge').value = activity ? (activity.badge || '') : '';
    form.querySelector('#activity-percent').value = activity && activity.percent ? activity.percent : '';
    form.querySelector('#activity-start').value = activity ? (activity.start || '') : '';
    form.querySelector('#activity-end').value = activity ? (activity.end || '') : '';
    form.querySelector('#activity-summary').value = activity ? (activity.summary || '') : '';
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function closeActivityForm() {
    const form = $('#activity-form');
    if (form) { form.hidden = true; form.reset(); }
    state.editingActivityId = '';
  }

  async function submitActivity(form) {
    const mine = myMerchant();
    if (!mine) { toast('请先完成入驻', 'error'); return; }
    const fd = new FormData(form);
    const payload = {
      title: String(fd.get('title') || '').trim(),
      type: String(fd.get('type') || '上新'),
      badge: String(fd.get('badge') || '').trim(),
      percent: Number(fd.get('percent') || 0) || 0,
      start: String(fd.get('start') || ''),
      end: String(fd.get('end') || ''),
      summary: String(fd.get('summary') || '').trim(),
      merchant_id: String(mine.id)
    };
    if (!payload.title) { toast('请填写活动名称', 'error'); return; }
    if (state.user && Cloud) {
      try {
        if (state.editingActivityId && Cloud.updateActivity) {
          const res = await Cloud.updateActivity(state.editingActivityId, payload);
          if (res.ok) Data.mergeCloudActivities([res.row]);
        } else {
          const res = await Cloud.addActivity(payload);
          if (res.ok) Data.mergeCloudActivities([res.row]);
          else toast('云端保存失败，已存本地：' + res.error);
        }
      } catch (e) { /* 本地兜底 */ }
    }
    if (state.editingActivityId) {
      Data.updateActivity(state.editingActivityId, payload);
    } else {
      Data.addActivity(Object.assign({ id: 'A' + Date.now(), shopId: mine.id, ownerId: state.user ? state.user.id : '', createdAt: new Date().toISOString() }, payload));
    }
    const wasEditing = !!state.editingActivityId;
    state.activities = Data.getActivities();
    closeActivityForm();
    renderMerchant();
    toast(wasEditing ? '活动已更新' : '活动已创建');
  }

  async function deleteActivity(id) {
    if (!global.confirm('确定删除这个活动吗？')) return;
    if (state.user && Cloud && Cloud.deleteActivity) {
      try { await Cloud.deleteActivity(id); } catch (e) { /* 本地兜底 */ }
    }
    Data.deleteActivity(id);
    state.activities = Data.getActivities();
    renderMerchant();
    toast('活动已删除');
  }

  function openProfileModal() {
    const mine = myMerchant();
    if (!mine) { toast('请先完成入驻', 'error'); return; }
    const modal = $('#profile-modal');
    if (!modal) return;
    modal.classList.add('open');
    $('#profile-name').value = mine.name || '';
    $('#profile-owner').value = mine.owner || '';
    $('#profile-city').value = mine.city || '';
    $('#profile-tagline').value = mine.tagline || '';
    $('#profile-description').value = mine.description || '';
    $('#profile-cover-url').value = /^https?:\/\//i.test(mine.cover || '') ? mine.cover : '';
    const styleSel = $('#profile-style');
    if (styleSel) {
      const options = Data.STYLES.slice(1);
      styleSel.innerHTML = options.map(function (s) { return '<option value="' + esc(s) + '">' + esc(s) + '</option>'; }).join('');
      styleSel.value = mine.style || options[0];
    }
  }

  function closeProfileModal() {
    const modal = $('#profile-modal');
    if (modal) modal.classList.remove('open');
  }

  async function submitProfile(form) {
    const mine = myMerchant();
    if (!mine) { toast('请先完成入驻', 'error'); return; }
    const fd = new FormData(form);
    const payload = {
      name: String(fd.get('name') || '').trim(),
      owner: String(fd.get('owner') || '').trim(),
      style: String(fd.get('style') || '极简'),
      city: String(fd.get('city') || '').trim(),
      tagline: String(fd.get('tagline') || '').trim(),
      description: String(fd.get('description') || '').trim(),
      cover: String(fd.get('cover') || '').trim()
    };
    if (!payload.name) { toast('请填写店铺名称', 'error'); return; }
    const file = ($('#profile-cover-file') && $('#profile-cover-file').files[0]) || null;

    let updated = null;
    if (state.user && Cloud) {
      try {
        const res = await Cloud.updateMerchant(mine.id, payload);
        if (res.ok && res.row) updated = res.row;
        else toast('云端更新失败，已存本地：' + res.error);
      } catch (e) { /* 本地兜底 */ }
    }
    if (updated) {
      Data.mergeCloudMerchants([updated]);
    } else {
      Data.updateMerchant(mine.id, payload);
    }
    state.merchants = Data.getMerchants();
    closeProfileModal();
    renderMerchant();
    toast('店铺资料已保存');
  }

  function openProductEdit(id) {
    const p = Data.getShopProduct(id);
    if (!p) { toast('商品不存在', 'error'); return; }
    const form = $('#product-form');
    if (!form) return;
    state.editingProductId = String(id);
    form.querySelector('#product-name').value = p.name || '';
    form.querySelector('#product-price').value = p.price || '';
    form.querySelector('#product-original').value = p.originalPrice || '';
    form.querySelector('#product-category').value = p.category || '其他';
    form.querySelector('#product-stock').value = p.stock || 0;
    form.querySelector('#product-brand').value = p.brand || '';
    form.querySelector('#product-style').value = p.style || '';
    form.querySelector('#product-image-url').value = /^https?:\/\//i.test(p.image || '') ? p.image : '';
    form.querySelector('#product-flat-url').value = /^https?:\/\//i.test(p.flatImage || '') ? p.flatImage : '';
    form.querySelector('#product-desc').value = p.description || '';
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.textContent = '保存修改';
  }

  /* =============================================================
   * 事件：与 app.js 一致，使用全局委托
   * ============================================================= */
  document.addEventListener('click', function (e) {
    const styleBtn = e.target.closest('[data-shop-style]');
    if (styleBtn) {
      state.styleFilter = styleBtn.getAttribute('data-shop-style');
      renderShopFilters();
      renderShops();
      return;
    }
    const sortBtn = e.target.closest('[data-shop-sort]');
    if (sortBtn) {
      state.shopSort = sortBtn.getAttribute('data-shop-sort');
      $$('[data-shop-sort]').forEach(function (b) { b.classList.toggle('active', b === sortBtn); });
      renderShopDetail();
      return;
    }
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.getAttribute('data-action');
    const id = actionEl.getAttribute('data-id');

    if (action === 'shop-add-cart') {
      const product = Data.getShopProduct(id);
      if (!product) { toast('商品信息已失效', 'error'); return; }
      const shop = Data.getMerchant(product.shopId);
      const acts = shop ? Data.getActivities(shop.id).filter(Data.activityIsLive) : [];
      const pricing = Data.priceWithActivity(product, acts);
      addToCart(Object.assign({}, product, { price: pricing.price, shopName: shop ? shop.name : '' }), 1);
    } else if (action === 'shop-add-hot') {
      const name = actionEl.getAttribute('data-name') || '';
      addToCart({
        id: hotItemId(name),
        shopId: 'hot',
        shopName: 'OOTD 本周精选',
        name: name,
        brand: actionEl.getAttribute('data-brand') || '',
        price: Data.parsePrice(actionEl.getAttribute('data-price')),
        image: actionEl.getAttribute('data-image') || '',
        stock: 99
      }, 1);
    } else if (action === 'cart-qty') {
      const step = Number(actionEl.getAttribute('data-step') || 0);
      const item = state.cart.find(function (x) { return String(x.id) === String(id); });
      if (!item) return;
      const result = Data.setCartQty(id, (Number(item.qty) || 1) + step);
      if (!result.ok) { toast(result.error, 'error'); return; }
      state.cart = Data.getCart();
      renderCart();
      renderCheckoutSummary();
      const updated = state.cart.find(function (x) { return String(x.id) === String(id); });
      if (state.user && Cloud) Cloud.setCartItemQty(item.cloudId || id, updated ? updated.qty : 1).catch(function () {});
    } else if (action === 'cart-remove') {
      const item = state.cart.find(function (x) { return String(x.id) === String(id); });
      Data.removeFromCart(id);
      state.cart = Data.getCart();
      renderCart(); renderCheckoutSummary(); updateBadge();
      if (state.user && Cloud && item) Cloud.removeCartItem(item.cloudId || id).catch(function () {});
    } else if (action === 'cart-clear') {
      if (!state.cart.length) return;
      if (!global.confirm('确定清空购物车吗？')) return;
      Data.clearCart();
      state.cart = [];
      renderCart(); renderCheckoutSummary(); updateBadge();
      if (state.user && Cloud) Cloud.clearCart().catch(function () {});
    } else if (action === 'cart-checkout') {
      if (!state.cart.some(function (x) { return x.selected; })) { toast('请先选择商品', 'error'); return; }
      renderCheckoutSummary();
      showView('checkout');
    } else if (action === 'checkout-back') {
      showView('cart');
    } else if (action === 'merchant-reset') {
      state.currentMerchantId = '';
      renderMerchant();
      global.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'merchant-edit-profile') {
      openProfileModal();
    } else if (action === 'profile-modal-close') {
      closeProfileModal();
    } else if (action === 'product-edit') {
      openProductEdit(id);
    } else if (action === 'product-delete') {
      deleteProduct(id);
    } else if (action === 'activity-form-toggle') {
      const form = $('#activity-form');
      if (form && !form.hidden) closeActivityForm(); else openActivityForm(null);
    } else if (action === 'activity-form-cancel') {
      closeActivityForm();
    } else if (action === 'activity-edit') {
      const a = Data.getActivity(id);
      if (a) openActivityForm(a);
    } else if (action === 'activity-delete') {
      deleteActivity(id);
    }
  });

  document.addEventListener('change', function (e) {
    const target = e.target;
    if (target.id === 'shop-city-filter') {
      state.cityFilter = target.value;
      renderShops();
    } else if (target.id === 'cart-select-all') {
      Data.selectAllCart(target.checked);
      state.cart = Data.getCart();
      renderCart(); renderCheckoutSummary();
    } else if (target.matches && target.matches('[data-cart-select]')) {
      Data.toggleCartSelected(target.getAttribute('data-cart-select'));
      state.cart = Data.getCart();
      renderCart(); renderCheckoutSummary();
      if (state.user && Cloud) {
        const item = state.cart.find(function (x) { return String(x.id) === String(target.getAttribute('data-cart-select')); });
        if (item) Cloud.toggleCartItem(item.cloudId || item.id, target.checked).catch(function () {});
      }
    } else if (target.matches && target.matches('[data-cart-qty]')) {
      const result = Data.setCartQty(target.getAttribute('data-cart-qty'), target.value);
      if (result.ok) {
        state.cart = Data.getCart();
        renderCart(); renderCheckoutSummary();
      } else { toast(result.error, 'error'); renderCart(); }
    }
  });

  document.addEventListener('submit', function (e) {
    const form = e.target.closest('[data-form]');
    if (!form) return;
    const kind = form.getAttribute('data-form');
    if (kind !== 'checkout' && kind !== 'merchant-onboard' && kind !== 'product-add' && kind !== 'activity-add' && kind !== 'merchant-profile') return;
    e.preventDefault();
    if (kind === 'checkout') submitCheckout(form);
    else if (kind === 'merchant-onboard') submitOnboard(form);
    else if (kind === 'activity-add') submitActivity(form);
    else if (kind === 'merchant-profile') submitProfile(form);
    else submitProduct(form);
  });

  /* ---------- 启动 ---------- */
  async function init() {
    if (!page) return;
    fillSelects();

    // 退出商家登录：清除云端会话与本地商家标记
    const logoutBtn = $('#merchant-logout-btn');
    if (logoutBtn) logoutBtn.addEventListener('click', async function () {
      if (Cloud) { try { await Cloud.signOut(); } catch (e) { /* ignore */ } }
      if (Data && Data.clearMerchantSession) Data.clearMerchantSession();
      location.href = 'merchant-login.html';
    });

    if (page === 'merchant') {
      // 先恢复本地「我的店铺」，云端登录后再覆盖
      const localMine = Data.getMerchants().find(function (m) { return m.isMine; });
      if (localMine) state.currentMerchantId = localMine.id;
    }
    await load();
    if (page === 'merchant' && state.user && Cloud) {
      try {
        const res = await Cloud.getMyMerchant();
        if (res.row) {
          Data.mergeCloudMerchants([res.row]);
          state.currentMerchantId = String(res.row.id);
          state.merchants = Data.getMerchants();
          renderMerchant();
        }
      } catch (e) { /* 本地店铺继续可用 */ }
    }
    refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  global.OOTDShop = { state: state, addToCart: addToCart, refresh: refresh };
})(window);
