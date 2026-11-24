/* =============================================================
 * 淘宝导购工具 — TaobaoLink
 * 纯前端、无需官方 API 资质即可使用的导购能力：
 *  1) 识别淘宝/天猫/淘口令短链，提取商品 ID，生成规范购买链接
 *  2) 生成「搜同款」淘宝站内搜索链接（真实可用，公开入口）
 *  3) 提供平台徽章文案与配色标记
 *
 * 说明：商品价格/库存/主图等「实时数据」属于淘宝开放平台（TOP）
 * 受保护接口，需企业资质 + 服务端签名，前端不可直连。本模块不伪造
 * 实时价格，只做链接解析与站内搜索跳转，保证每条入口真实可达。
 * ============================================================= */
(function (global) {
  'use strict';

  // 淘宝/天猫商品详情域名与短链域名
  var ITEM_HOSTS = ['item.taobao.com', 'detail.tmall.com', 'detail.m.tmall.com', 'item.m.taobao.com', 'chaoshi.detail.tmall.com'];
  var PLATFORM_TAOBAO = '淘宝';
  var PLATFORM_TMALL = '天猫';

  /** 判断字符串是否是淘宝/天猫相关链接（含短链） */
  function isTaobaoLink(text) {
    if (!text) return false;
    var s = String(text).trim();
    return /(^|\/\/)(item\.taobao\.com|detail\.(m\.)?tmall\.com|chaoshi\.detail\.tmall\.com|a\.m\.taobao\.com|m\.taobao\.com)/i.test(s) ||
      /tb\.cn\//i.test(s) ||
      /taobao\.com|tmall\.com/i.test(s) ||
      /淘口令|￥[A-Za-z0-9]{6,}￥/i.test(s);
  }

  /** 识别平台：天猫 / 淘宝 / 其他 */
  function detectPlatform(text) {
    if (!text) return '';
    var s = String(text).toLowerCase();
    if (/tmall\.com|天猫/.test(s)) return PLATFORM_TMALL;
    if (/taobao\.com|tb\.cn|淘宝/.test(s)) return PLATFORM_TAOBAO;
    return '';
  }

  /** 从链接里提取商品 ID（item.htm?id= 或 数字路径） */
  function extractItemId(text) {
    if (!text) return '';
    var s = String(text).trim();
    var m = s.match(/[?&]id=(\d{6,})/i);
    if (m) return m[1];
    m = s.match(/\/item\/(\d{6,})/i);
    if (m) return m[1];
    return '';
  }

  /** 生成规范的商品购买链接（补齐协议；保留原始 id） */
  function normalizeBuyLink(text) {
    if (!text) return '';
    var s = String(text).trim();
    var id = extractItemId(s);
    if (id) {
      var platform = detectPlatform(s);
      var host = platform === PLATFORM_TMALL ? 'detail.tmall.com' : 'item.taobao.com';
      return 'https://' + host + '/item.htm?id=' + id;
    }
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[\w.-]+\.(taobao|tmall)\.com/i.test(s)) return 'https://' + s;
    return '';
  }

  /**
   * 生成「搜同款」淘宝站内搜索链接。
   * 关键词 = 品牌 + 单品名，去掉价格等噪声，真实可用。
   */
  function searchSameUrl(name, brand) {
    var kw = [brand, name].filter(Boolean).join(' ').trim();
    if (!kw) return '';
    return 'https://s.taobao.com/search?q=' + encodeURIComponent(kw);
  }

  /** 平台徽章的视觉标记（供 UI 决定配色 class） */
  function platformBadge(text) {
    var p = detectPlatform(text);
    if (!p) return null;
    return { name: p, cls: p === PLATFORM_TMALL ? 'badge-tmall' : 'badge-taobao' };
  }

  /**
   * 把任意单品对象补全出导购字段（不修改原对象，返回增强副本）。
   * 约定输出字段：buyLink（规范购买链接）、searchUrl（搜同款）、badge（平台徽章）。
   */
  function enrichItem(item) {
    var out = Object.assign({}, item || {});
    var rawLink = out.link || out.buyLink || '';
    var name = out.name || '';
    var brand = out.brand || '';
    out.buyLink = normalizeBuyLink(rawLink) || (isTaobaoLink(rawLink) ? rawLink : '');
    out.searchUrl = searchSameUrl(name, brand);
    out.badge = platformBadge(rawLink);
    return out;
  }

  global.TaobaoLink = {
    isTaobaoLink: isTaobaoLink,
    detectPlatform: detectPlatform,
    extractItemId: extractItemId,
    normalizeBuyLink: normalizeBuyLink,
    searchSameUrl: searchSameUrl,
    platformBadge: platformBadge,
    enrichItem: enrichItem,
    PLATFORM_TAOBAO: PLATFORM_TAOBAO,
    PLATFORM_TMALL: PLATFORM_TMALL
  };
})(window);
