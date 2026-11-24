/* =============================================================
 * 淘宝官方 API 前端对接 — TaobaoAPI
 * -------------------------------------------------------------
 * 通过本地服务端代理（server/taobao-proxy.js）调用淘宝官方接口。
 * 前端永不接触 AppSecret。
 * 链路：本页 → 代理 /api/taobao/* → 淘宝网关 → 归一化数据
 * 失败时 isConfigured() 返回 false，页面自动降级到静态快照。
 * ============================================================= */
(function (global) {
  'use strict';

  var base = '';              // 探测到的代理基址（'' 表示同源）
  var probed = false;
  var lastError = '';

  function endpoints() {
    // 优先同源（由代理托管时），其次本地 3001（由静态服务器托管时）
    var list = [''];
    var port = (global.location && global.location.port) || '';
    if (port !== '3001') {
      list.push('http://127.0.0.1:3001');
    }
    return list;
  }

  function fetchJSON(url, opts) {
    return fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  /** 探测可用代理并读取配置状态 */
  function probe() {
    if (probed) return Promise.resolve({ configured: !!base, base: base, error: lastError });
    probed = true;
    var list = endpoints();
    var i = 0;
    function next() {
      if (i >= list.length) {
        lastError = '未找到淘宝代理服务（请用 node server/taobao-proxy.js 启动）';
        return Promise.resolve({ configured: false, base: '', error: lastError });
      }
      var b = list[i++];
      return fetchJSON(b + '/api/taobao/status').then(function (o) {
        if (o && o.ok) {
          base = b;
          return { configured: !!o.configured, base: b, detail: o };
        }
        return next();
      }).catch(function (e) {
        lastError = e && e.message ? e.message : '探测失败';
        return next();
      });
    }
    return next();
  }

  /** 是否已配置真实凭证（可用于决定是否展示真实数据区） */
  function isConfigured() {
    return probe().then(function (r) { return r.configured; });
  }

  /** 物料搜索：返回归一化商品数组；未配置或失败时抛错 */
  function search(q, opts) {
    opts = opts || {};
    return probe().then(function (p) {
      if (!p.configured) throw new Error(p.error || '淘宝凭证未配置');
      var params = new URLSearchParams({
        q: q || '穿搭',
        page: opts.page || 1,
        size: opts.size || 20
      });
      if (opts.sort) params.set('sort', opts.sort);
      return fetchJSON(base + '/api/taobao/search?' + params.toString());
    }).then(function (o) {
      if (!o.ok) throw new Error(o.error || '搜索失败');
      return o.items || [];
    });
  }

  /** 商品详情补充 */
  function itemInfo(ids) {
    return probe().then(function (p) {
      if (!p.configured) throw new Error(p.error || '淘宝凭证未配置');
      return fetchJSON(base + '/api/taobao/item?id=' + encodeURIComponent(ids));
    }).then(function (o) {
      if (!o.ok) throw new Error(o.error || '查询失败');
      return o.items || [];
    });
  }

  /** 代理状态（供页面显示「实时数据 / 参考快照」标识） */
  function status() { return probe(); }

  global.TaobaoAPI = {
    probe: probe,
    isConfigured: isConfigured,
    search: search,
    itemInfo: itemInfo,
    status: status
  };
})(window);
