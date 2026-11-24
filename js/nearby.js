/* =============================================================
 * OOTD STUDIO — 同城穿搭（纯列表，无地图）
 * 合规要点：
 *  1. 只按城市展示穿搭聚合结果，不涉及个人精确位置
 *  2. 定位经纬度只在内存中使用，本地仅保存解析后的城市名
 *  3. 坐标转换使用 GCJ-02 参考框架
 * ============================================================= */
(function (global) {
  'use strict';

  const Data = global.OOTDData;
  const App = global.OOTDApp;
  if (!Data || !App) { console.error('数据层或应用层未加载'); return; }

  /* ---------- WGS-84 → GCJ-02 坐标转换 ---------- */
  const PI = Math.PI;
  const A = 6378245.0;
  const EE = 0.00669342162296594323;

  function outOfChina(lat, lng) {
    return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
  }
  function transformLat(x, y) {
    let ret = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
    ret += (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3;
    ret += (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3;
    return ret;
  }
  function transformLng(x, y) {
    let ret = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
    ret += (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3;
    ret += (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3;
    return ret;
  }
  function wgs84ToGcj02(lat, lng) {
    if (outOfChina(lat, lng)) return { lat: lat, lng: lng };
    let dLat = transformLat(lng - 105, lat - 35);
    let dLng = transformLng(lng - 105, lat - 35);
    const radLat = lat / 180 * PI;
    let magic = Math.sin(radLat);
    magic = 1 - EE * magic * magic;
    const sqrtMagic = Math.sqrt(magic);
    dLat = (dLat * 180) / ((A * (1 - EE)) / (magic * sqrtMagic) * PI);
    dLng = (dLng * 180) / (A / sqrtMagic * Math.cos(radLat) * PI);
    return { lat: lat + dLat, lng: lng + dLng };
  }

  function haversine(lat1, lng1, lat2, lng2) {
    const r = 6371;
    const dLat = (lat2 - lat1) * PI / 180;
    const dLng = (lng2 - lng1) * PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * PI / 180) * Math.cos(lat2 * PI / 180) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function nearestCity(lat, lng) {
    let best = null, min = Infinity;
    Data.CITIES.forEach(function (c) {
      const d = haversine(lat, lng, c.lat, c.lng);
      if (d < min) { min = d; best = c; }
    });
    return best ? { city: best.name, distance: min } : null;
  }

  /* ---------- 状态 ---------- */
  let currentCity = Data.getUserCity() || '';
  const $ = function (s) { return document.querySelector(s); };
  const esc = App.esc;

  /* ---------- 城市切换 ---------- */
  function selectCity(name) {
    currentCity = name || '';
    if (currentCity) Data.setUserCity(currentCity); // 仅存城市名

    $('#current-city').textContent = currentCity || '未定位';

    // 更新 chips 高亮
    document.querySelectorAll('#city-chips .category-chip').forEach(function (chip) {
      chip.classList.toggle('active', (chip.dataset.city || '') === currentCity);
    });

    const list = Data.getLooksByCity(currentCity);
    const title = $('#feed-title');
    const sub = $('#feed-sub');
    if (currentCity) {
      title.textContent = currentCity + '的穿搭';
      sub.textContent = '看看 ' + currentCity + ' 的人最近都在穿什么。';
    } else {
      title.textContent = '全部穿搭';
      sub.textContent = '选择城市，看看当地的人都在穿什么。';
    }
    const meta = $('#nearby-meta');
    if (meta) meta.textContent = '共 ' + list.length + ' 套穿搭' + (currentCity ? ' · ' + currentCity : '');
    App.renderLooks($('#nearby-looks'), list);
  }

  /* ---------- 定位 ---------- */
  function locate() {
    if (!navigator.geolocation) {
      App.toast('当前浏览器不支持定位，请手动选择城市');
      return;
    }
    const btn = $('#locate-btn');
    if (btn) { btn.disabled = true; btn.textContent = '定位中…'; }
    App.toast('正在获取位置，请在浏览器弹窗中允许…');

    navigator.geolocation.getCurrentPosition(function (pos) {
      if (btn) { btn.disabled = false; btn.innerHTML = btnHTML(); }
      const gcj = wgs84ToGcj02(pos.coords.latitude, pos.coords.longitude);
      const near = nearestCity(gcj.lat, gcj.lng);
      // 距离阈值放宽到 200km，覆盖城市群（如佛山/东莞归入广州/深圳）
      if (near && near.distance <= 200) {
        selectCity(near.city);
        App.toast('已定位到 ' + near.city);
      } else {
        App.toast('附近暂未开通，请手动选择城市');
      }
    }, function () {
      if (btn) { btn.disabled = false; btn.innerHTML = btnHTML(); }
      App.toast('定位失败或未授权，请手动选择城市');
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  }

  function btnHTML() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" style="width:15px;height:15px"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/><circle cx="12" cy="12" r="8"/></svg> 定位我的城市';
  }

  /* ---------- 启动 ---------- */
  function boot() {
    const chips = $('#city-chips');
    if (chips) {
      let html = '<button class="category-chip' + (currentCity ? '' : ' active') + '" data-city="">全部</button>';
      Data.getCities().forEach(function (c) {
        html += '<button class="category-chip' + (currentCity === c ? ' active' : '') + '" data-city="' + esc(c) + '">' + esc(c) + '</button>';
      });
      chips.innerHTML = html;
      chips.addEventListener('click', function (e) {
        const chip = e.target.closest('[data-city]');
        if (chip) selectCity(chip.dataset.city);
      });
    }

    const btn = $('#locate-btn');
    if (btn) btn.addEventListener('click', locate);

    // 列表卡片点击详情由 app.js 全局委托处理
    selectCity(currentCity || '');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
