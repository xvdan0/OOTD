/* =============================================================
 * 淘宝官方 API 服务端代理 — OOTD STUDIO
 * -------------------------------------------------------------
 * 职责：
 *  1) 在服务端安全持有 AppKey / AppSecret / PID（绝不下发前端）
 *  2) 实现淘宝 TOP 标准 MD5 签名，转发请求到官方网关
 *  3) 提供 /api/taobao/* 给前端调用，并托管静态站点（同源，免跨域）
 *
 * 零第三方依赖：仅用 Node 内置 http / https / crypto / fs / path。
 * 启动：node server/taobao-proxy.js   （默认 http://127.0.0.1:3001）
 * 凭证：在 server/.env 配置，或用系统环境变量（环境变量优先）。
 * ============================================================= */
'use strict';

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 3001);
const GATEWAY = 'https://gw.api.taobao.com/router/rest';

/* ---------- 读取 .env（环境变量优先） ---------- */
function loadEnvFile(file) {
  const out = {};
  try {
    const text = fs.readFileSync(file, 'utf8');
    text.split(/\r?\n/).forEach(function (line) {
      const s = line.trim();
      if (!s || s.charAt(0) === '#') return;
      const i = s.indexOf('=');
      if (i < 0) return;
      const k = s.slice(0, i).trim();
      const v = s.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      if (k) out[k] = v;
    });
  } catch (e) { /* .env 不存在时静默 */ }
  return out;
}
const fileEnv = loadEnvFile(path.join(__dirname, '.env'));
function cfg(key) { return process.env[key] || fileEnv[key] || ''; }

const APP_KEY = cfg('TAOBAO_APP_KEY');
const APP_SECRET = cfg('TAOBAO_APP_SECRET');
const PID = cfg('TAOBAO_PID'); // mm_站点ID_广告位ID_推广ID
// adzone_id 取 PID 第三段；允许单独覆盖
const ADZONE_ID = cfg('TAOBAO_ADZONE_ID') || (PID.split('_')[2] || '');

/* ---------- 标准 TOP MD5 签名 ----------
 * 规则：剔除 sign 与空值 → 按参数名 ASCII 升序 → 拼成 key1value1key2value2…
 *      → 首尾各拼 AppSecret → MD5 → 转大写。
 */
function topSign(params, secret) {
  const keys = Object.keys(params)
    .filter(function (k) {
      return k !== 'sign' && params[k] !== undefined && params[k] !== null && params[k] !== '';
    })
    .sort(); // JS 字符串默认按 UTF-16 升序，参数名均为 ASCII，等价于 ASCII 升序
  let raw = secret;
  keys.forEach(function (k) { raw += k + params[k]; });
  raw += secret;
  return crypto.createHash('md5').update(raw, 'utf8').digest('hex').toUpperCase();
}

/* ---------- 北京时间 yyyy-MM-dd HH:mm:ss ---------- */
function bjTimestamp() {
  return new Date(Date.now() + 8 * 3600 * 1000)
    .toISOString().replace('T', ' ').slice(0, 19);
}

/* ---------- 调用官方网关 ---------- */
function callTop(method, bizParams) {
  return new Promise(function (resolve, reject) {
    if (!APP_KEY || !APP_SECRET) {
      return reject(new Error('未配置 AppKey / AppSecret，请在 server/.env 中填写'));
    }
    const params = Object.assign({
      method: method,
      app_key: APP_KEY,
      timestamp: bjTimestamp(),
      format: 'json',
      v: '2.0',
      sign_method: 'md5'
    }, bizParams || {});
    params.sign = topSign(params, APP_SECRET);

    const body = Object.keys(params).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
    }).join('&');

    const req = https.request(GATEWAY, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
      },
      timeout: 12000
    }, function (res) {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', function (c) { data += c; });
      res.on('end', function () {
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(new Error('网关响应解析失败: ' + data.slice(0, 200))); }
      });
    });
    req.on('timeout', function () { req.destroy(new Error('网关请求超时')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

/* ---------- 简易内存缓存（10 分钟），降低接口调用量 ---------- */
const cache = new Map();
const CACHE_TTL = 10 * 60 * 1000;
function cached(key, producer) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_TTL) return Promise.resolve(hit.v);
  return producer().then(function (v) {
    cache.set(key, { t: Date.now(), v: v });
    return v;
  });
}

/* ---------- 字段归一化：兼容不同接口返回结构 ---------- */
function normalizeItem(x) {
  if (!x) return null;
  const pic = x.pic_url || x.pict_url || x.img || '';
  return {
    id: String(x.item_id || x.num_iid || x.itemId || ''),
    title: x.title || '',
    image: /^https?:/i.test(pic) ? pic : (pic ? 'https:' + pic : ''),
    price: String(x.price || x.zk_final_price || x.reserve_price || ''),
    originalPrice: String(x.original_price || x.reserve_price || ''),
    coupon: x.coupon_info || x.coupon_amount || '',
    volume: x.volume != null ? Number(x.volume) : (x.sales != null ? Number(x.sales) : 0),
    commission: x.commission_rate != null ? Number(x.commission_rate) / 100 : 0,
    shop: x.shop_title || x.nick || '',
    buyUrl: x.coupon_share_url || x.url || x.item_url || ''
  };
}

/* ---------- 业务：物料搜索（淘宝客，免用户授权） ---------- */
function tbkSearch(q, page, size, sort) {
  if (!ADZONE_ID) return Promise.reject(new Error('未配置 PID / adzone_id，请在 server/.env 中填写 TAOBAO_PID'));
  const biz = {
    method: 'taobao.tbk.dg.material.optional',
    adzone_id: ADZONE_ID,
    q: String(q || '穿搭').slice(0, 60),
    page_no: Math.max(1, Number(page) || 1),
    page_size: Math.min(50, Math.max(1, Number(size) || 20)),
    platform: 1
  };
  if (sort) biz.sort = sort; // total_sales_des / price_asc / commission_rate_des
  return callTop(biz.method, biz).then(function (res) {
    const wrap = res.tbk_dg_material_optional_response || res;
    if (wrap.error_response) throw new Error(wrap.error_response.sub_msg || wrap.error_response.msg || '接口返回错误');
    const data = (((wrap.result_list || {}).data) || []);
    return data.map(normalizeItem).filter(Boolean);
  });
}

/* ---------- 业务：商品详情补充 ---------- */
function tbkItemInfo(ids) {
  const idStr = Array.isArray(ids) ? ids.join(',') : String(ids || '');
  if (!idStr) return Promise.reject(new Error('缺少商品 ID'));
  return callTop('taobao.tbk.item.info.get', { num_iids: idStr, platform: 1 }).then(function (res) {
    const wrap = res.tbk_item_info_get_response || res;
    if (wrap.error_response) throw new Error(wrap.error_response.sub_msg || wrap.error_response.msg || '接口返回错误');
    const data = (((wrap.results || {}).item) || []);
    return data.map(normalizeItem).filter(Boolean);
  });
}

/* ---------- HTTP 工具 ---------- */
function json(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(obj));
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon'
};
function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.resolve(ROOT, '.' + path.normalize(rel));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return json(res, 403, { ok: false, error: '禁止访问' });
  fs.readFile(file, function (err, buf) {
    if (err) return json(res, 404, { ok: false, error: '未找到资源' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(buf);
  });
}

function readBody(req) {
  return new Promise(function (resolve) {
    let b = '';
    req.on('data', function (c) { b += c; });
    req.on('end', function () { resolve(b); });
  });
}

/* ---------- 路由 ---------- */
const server = http.createServer(async function (req, res) {
  const u = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = u.pathname;

  if (req.method === 'OPTIONS') return json(res, 204, {});

  // 配置状态（只返回是否配置与脱敏信息，绝不下发密钥）
  if (p === '/api/taobao/status') {
    return json(res, 200, {
      ok: true,
      configured: !!(APP_KEY && APP_SECRET && ADZONE_ID),
      appKeyMask: APP_KEY ? APP_KEY.slice(0, 4) + '****' + APP_KEY.slice(-4) : '',
      adzoneReady: !!ADZONE_ID,
      pidReady: !!PID,
      gateway: GATEWAY
    });
  }

  if (p === '/api/taobao/search' && req.method === 'GET') {
    const q = u.searchParams.get('q') || '穿搭';
    const page = u.searchParams.get('page') || 1;
    const size = u.searchParams.get('size') || 20;
    const sort = u.searchParams.get('sort') || '';
    const key = 's:' + q + ':' + page + ':' + size + ':' + sort;
    try {
      const items = await cached(key, function () { return tbkSearch(q, page, size, sort); });
      return json(res, 200, { ok: true, source: 'taobao-official-api', count: items.length, items: items });
    } catch (e) {
      return json(res, 200, { ok: false, error: e.message, items: [] });
    }
  }

  if (p === '/api/taobao/item') {
    const ids = u.searchParams.get('id') || '';
    try {
      const items = await cached('i:' + ids, function () { return tbkItemInfo(ids); });
      return json(res, 200, { ok: true, source: 'taobao-official-api', items: items });
    } catch (e) {
      return json(res, 200, { ok: false, error: e.message, items: [] });
    }
  }

  // POST 版本搜索（便于隐藏关键词）
  if (p === '/api/taobao/search' && req.method === 'POST') {
    const body = await readBody(req);
    let o = {}; try { o = JSON.parse(body); } catch (e) {}
    try {
      const items = await cached('sp:' + (o.q || ''), function () {
        return tbkSearch(o.q, o.page, o.size, o.sort);
      });
      return json(res, 200, { ok: true, source: 'taobao-official-api', items: items });
    } catch (e) {
      return json(res, 200, { ok: false, error: e.message, items: [] });
    }
  }

  if (p.startsWith('/api/')) return json(res, 404, { ok: false, error: '未知接口' });

  serveStatic(req, res, p);
});

server.listen(PORT, function () {
  console.log('OOTD 淘宝代理已启动: http://127.0.0.1:' + PORT);
  console.log('凭证状态:', (APP_KEY && APP_SECRET && ADZONE_ID) ? '已配置' : '未配置（请在 server/.env 填写）');
});

module.exports = { topSign: topSign, bjTimestamp: bjTimestamp, normalizeItem: normalizeItem };
