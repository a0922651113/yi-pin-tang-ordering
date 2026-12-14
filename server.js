'use strict';
/**
 * 一品湯線上點餐系統
 * Node.js 20+，零 npm 依賴（只用內建模組）。
 * 資料存放在 DATA_DIR/db.json（預設 ./data/db.json），原子化寫入 + 序列化佇列。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SESSION_SECRET = process.env.SESSION_SECRET
  || (ADMIN_PASSWORD ? crypto.createHash('sha256').update('yi-pin-tang:' + ADMIN_PASSWORD).digest('hex') : '');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY = 1024 * 1024;

const CATEGORIES = { soup: '湯品', side: '小菜', main: '主食' };
const STATUSES = ['new', 'accepted', 'preparing', 'completed', 'cancelled'];
const TRANSITIONS = {
  new: ['accepted', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

// ---------- 初始菜單（店內價 + Uber Eats 補回品項，共 59 道） ----------
// 商品照片（來源：店家 Uber Eats 頁面，2026-12-13 擷取）
const SEED_PHOTOS = {
  '剝皮辣椒雞湯': 'https://tb-static.uber.com/prod/image-proc/processed_images/7113ee41ac2598f727e138b2297c30aa/4218ca1d09174218364162cd0b1a8cc1.jpeg',
  '四物燉雞湯': 'https://tb-static.uber.com/prod/image-proc/processed_images/91a8e2dd5aaebfe4ce102ec4ebbc0816/4218ca1d09174218364162cd0b1a8cc1.jpeg',
  '百合蓮子排骨湯': 'https://tb-static.uber.com/prod/image-proc/processed_images/3f3f36f6e853ff98d190ba865cb8c254/4218ca1d09174218364162cd0b1a8cc1.jpeg',
  '米糕': 'https://tb-static.uber.com/prod/image-proc/processed_images/47b82885d55bb57a8ed8a6d097b741a8/4218ca1d09174218364162cd0b1a8cc1.jpeg',
  '臭臭炸醬麵': 'https://tb-static.uber.com/prod/image-proc/processed_images/d448296fce1af412e6acf5bd74c19846/4218ca1d09174218364162cd0b1a8cc1.jpeg',
  '山藥燉排骨湯': 'https://tb-static.uber.com/prod/image-proc/processed_images/33c7e3d14ea028ed44f9b04e813fdb37/3093d07d5a810674a6d7adf26679874b.jpeg',
  '招牌炸豆腐': 'https://tb-static.uber.com/prod/image-proc/processed_images/154973525a58d59c4c04a96f682e49c9/4218ca1d09174218364162cd0b1a8cc1.jpeg',
  '茶碗蒸': 'https://tb-static.uber.com/prod/image-proc/processed_images/a6d5a39cd827a108ffdd8b1e0db6e3e7/3093d07d5a810674a6d7adf26679874b.jpeg',
  '燙青菜': 'https://tb-static.uber.com/prod/image-proc/processed_images/da7a44ecaca282022dfaf9f6ff473619/3093d07d5a810674a6d7adf26679874b.jpeg',
  '涼拌小黃瓜': 'https://tb-static.uber.com/prod/image-proc/processed_images/13ee7d4b7229fde4c195c93f33de439e/3093d07d5a810674a6d7adf26679874b.jpeg',
  '涼拌海帶根': 'https://tb-static.uber.com/prod/image-proc/processed_images/e6f3711e502f3efe150939f922a8073e/3093d07d5a810674a6d7adf26679874b.jpeg',
  '蜜汁豆乾': 'https://tb-static.uber.com/prod/image-proc/processed_images/00c7102be157d97b09f686328c57abee/3093d07d5a810674a6d7adf26679874b.jpeg',
  '肉燥飯': 'https://tb-static.uber.com/prod/image-proc/processed_images/b470aeb47c19b5162dc9a320755b85fb/3093d07d5a810674a6d7adf26679874b.jpeg',
  '臭臭飯': 'https://tb-static.uber.com/prod/image-proc/processed_images/56994c359bf270db3791fada528eb901/3093d07d5a810674a6d7adf26679874b.jpeg',
  '炸雞腿飯': 'https://tb-static.uber.com/prod/image-proc/processed_images/ee8db94afd46a2d8055bf549b253d919/3093d07d5a810674a6d7adf26679874b.jpeg',
};

function seedMenu() {
  const raw = [
    // [分類, 名稱, 價格, 標籤]
    ['soup', '蒜頭燉蜆湯', 70, []], ['soup', '中藥燉素湯', 80, ['素']],
    ['soup', '冬瓜燉排骨湯', 90, []], ['soup', '芋頭燉排骨湯', 95, []],
    ['soup', '苦瓜燉排骨湯', 95, []], ['soup', '山藥燉排骨湯', 95, []],
    ['soup', '百合蓮子排骨湯', 100, []], ['soup', '香菇燉雞湯', 110, []],
    ['soup', '四物燉雞湯', 110, []], ['soup', '人蔘燉雞湯', 110, []],
    ['soup', '黃金蟲草燉雞湯', 110, []], ['soup', '花生燉豬腳湯', 110, []],
    ['soup', '剝皮辣椒雞湯', 120, ['辣']], ['soup', '老菜脯雞湯', 120, []],
    ['soup', '胡椒豬肚雞湯', 120, ['辣']], ['soup', '麻油雞湯', 135, ['冬季限定']],
    ['soup', '藥膳排骨湯', 145, ['冬季限定']], ['soup', '魷魚螺肉蒜湯', 145, []],
    ['soup', '一品燉佛跳牆', 210, []], ['soup', '人蔘豬心湯', 100, []],
    ['side', '招牌炸豆腐', 40, ['可素']], ['side', '玉米蒸蛋', 45, []],
    ['side', '炸香腸', 45, []], ['side', '小菜', 45, []],
    ['side', '燙青菜', 45, ['可素']], ['side', '滷蛋（1顆）', 15, []],
    ['side', '蒜泥白肉', 115, []], ['side', '茶碗蒸', 60, []],
    ['side', '涼拌小黃瓜', 60, []], ['side', '涼拌海帶根', 60, []],
    ['side', '蜜汁豆乾', 55, []], ['side', '綿蜜芋頭', 60, []],
    ['side', '川味木耳', 60, []], ['side', '小魚豆乾', 60, []],
    ['side', '炸雞腿', 125, []], ['side', '梅醋蕃茄', 95, []],
    ['side', '涼拌豬耳朵', 60, []], ['side', '香滷豬腳', 120, []],
    ['side', '樹子苦瓜', 60, []], ['side', '涼拌白干絲', 60, []],
    ['side', '涼拌四季豆', 60, []], ['side', '皮蛋豆腐', 60, []],
    ['side', '丁香花生', 80, []], ['side', '涼拌綠花椰', 60, []],
    ['main', '白飯', 15, []], ['main', '肉燥飯', 45, []],
    ['main', '臭臭飯', 50, ['辣']], ['main', '米糕', 55, ['辣']],
    ['main', '滷排骨飯', 110, []], ['main', '爌肉飯', 110, []],
    ['main', '炸雞腿飯', 120, []], ['main', '滷豬腳飯', 145, []],
    ['main', '肉燥麵', 70, []], ['main', '麻醬麵', 70, ['可素']],
    ['main', '臭臭炸醬麵', 80, ['辣']], ['main', 'XO乾拌麵', 85, ['辣']],
    ['main', '椒麻香辣乾麵', 85, ['辣']],
    ['main', '手工水餃（高麗菜）（10粒）', 90, []],
    ['main', '手工水餃（韭菜）（10粒）', 90, []],
  ];
  return raw.map(([category, name, price, tags], i) => ({
    id: 'm' + (i + 1),
    category, name, price, tags,
    canAddNoodle: category === 'soup',
    available: true,
    photo: SEED_PHOTOS[name] || '',
    sort: i,
  }));
}

function defaultDb() {
  return {
    version: 1,
    seeded: true,
    settings: { noodlePrice: 25, orderingPaused: false },
    menuItems: seedMenu(),
    orders: [],
    pushSubscriptions: [],
    orderSeqByDate: {},
    nextItemSeq: 60,
  };
}

// ---------- 資料層：序列化佇列 + 原子化寫入 ----------
let db = null;
let writeQueue = Promise.resolve();

function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.menuItems) && Array.isArray(parsed.orders)) {
        db = Object.assign(defaultDb(), parsed);
        db.settings = Object.assign({ noodlePrice: 25, orderingPaused: false }, parsed.settings || {});
        for (const item of db.menuItems) if (!item.photo && SEED_PHOTOS[item.name]) item.photo = SEED_PHOTOS[item.name];
        for (const item of db.menuItems) if (item.name === '人蔘豬心湯' && item.price === 135) item.price = 100;
        return;
      }
      throw new Error('db.json 格式不正確');
    } catch (err) {
      const backup = DB_FILE + '.corrupt-' + Date.now();
      fs.renameSync(DB_FILE, backup);
      console.error('db.json 讀取失敗，已備份為', backup, err.message);
    }
  }
  db = defaultDb();
  persistSync();
}

function persistSync() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex');
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE); // 原子化取代
}

/** 所有變更都經過佇列序列化，避免並發寫入互相覆蓋。fn 回傳要給呼叫端的結果。 */
function mutate(fn) {
  const run = () => {
    const result = fn(db);
    persistSync();
    return result;
  };
  const p = writeQueue.then(run, run);
  writeQueue = p.then(() => {}, () => {});
  return p;
}

// ---------- Session（HMAC 簽名 cookie） ----------
function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function signSession() {
  const payload = b64url(JSON.stringify({ role: 'admin', exp: Date.now() + SESSION_TTL_MS }));
  const sig = b64url(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
  return payload + '.' + sig;
}
function verifySession(token) {
  if (!token || !SESSION_SECRET) return false;
  const [payload, sig] = String(token).split('.');
  if (!payload || !sig) return false;
  const expected = b64url(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return data.role === 'admin' && data.exp > Date.now();
  } catch { return false; }
}
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}
function isAdmin(req) { return verifySession(parseCookies(req).session); }
function sessionCookie(value, maxAgeSec) {
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  return `session=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

// ---------- HTTP 工具 ----------
function sendJson(res, status, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  }, extraHeaders || {}));
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('請求內容過大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch { reject(new Error('JSON 格式錯誤')); }
    });
    req.on('error', reject);
  });
}
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};
const EMBEDDED_ICONS = {
  '/icon-192.png': 'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAIAAADdvvtQAAAEoElEQVR4nO3dwVEbQRCF4cZFJDo6AWfAjXwIgXjg5gycgOPxYaq2KLDErt6o53Xr/04+eTWzv1q7QoiHt9MpgGv9WP0AUBsBQUJAkBAQJAQECQFBQkCQEBAkBAQJAUFCQJAQECQEBAkBQUJAkBAQJAQECQFBQkCQEBAkBATJ4+oHcL3n36/jH+9PL6WPkrOQG+kwgZ5/v27noPRRchYyV4eAhrSMEg5RKKM+AQ09Gko7iq5bQEFDuRoGFDSUqGdAOfzPboK2AbU5u+YLeaj+7RyX93fWOysXjpJwiIlHma78BHp/eknY3JxD2FZyQfmALps4/8+d3Tu/mm4SUMXn7n+VW0iTgCJlQuQMobWj7qg+AWGJVgExhPK1Cgj5CAiSbgHxKpasW0BIRkCQEBAkDQPiMihTw4CQiYAgISBICAgSAoKkZ0ALP6OYcyPmo2dA51jdACt8FnJfAWE6AoKEgCAhIEgICBICgoSAICEgSAgIEgKChIAgISBICAgSAoKEgCC5r4D8P5+1k89Cega08Hui555anw+OndMzIKQhIEgICBICgoSAIGkYUML90dpbMJ97+GgZEDIRECQEBEm3gLgAStYtICQjIEhaBcTrV75WASFfn4AYP0s0Ccj/czM7lVtIk4DOKTd+zvEcPxHxuPoBqNr8zdtys2coHNC3Oz7lWZvw59xzFnIjbV/CnDf9EPOFtA0ogfmpzdEzoIXfE13xKIqGAVFPpm4BUU+ywndhn7Q5r1XSGToERDoLPbydTqsfAwrrdg2EZAQECQFBQkCQEBAkBAQJAUFCQJAQECQEBAkBQUJAkEz+afzz3z9z/0NM9/7z18T/jQkECQFBQkCQEBAkBAQJAUFCQJAQECQEBAkBQcLvhUHCBIKEgCAhIEgICBICgoSAICEgSPK+YGrPp13nftqyK6udZAJBQkCQEBAkBAQJAUHiFRC/l/gtty3KC4hb9DSZW+01gVAOAUFiF5Dba7wVw82xCwi1pAbEdXSC5E12nECGg9qB57Y4BoRCsgPaOWA9n20L7dyQ/IsEJhAkCwJiCB1lO37CfALRUNhvwpqAuJ+fbtWWWk+gsH/+3Zr/8pcFtP8Z47+JN7J/4QsnuvsEGu6woSpLXhnQoedNlQ2d4tBi115Q1phAsLX+C6aOjpbed3DldmP9BDq6BY1fy8rVEw4BBQ1FRM16wiSgKzRrqO5y1l8Dba7bRJMn4tWqr9poAl23KXWfu1G/nrCaQMPVQVht67faLNMuoNCGitv+ftVsdY4BhfzCZLjR0XRRpgHFjIsbnx3vtJZPfAOKeRfIq3a/+uPfwzqgmH2TlXMmKj7mq7kHNEy/V7/FWSnxIKerEVDc/v0etx+nlKgnCgUUxd8zPKRKPVEroKF3RoXSGeoFNPTLqFw6g9HPwg4put3n1F1O1Qm0qT6K6qYzlA9oqJhR9XSGJgENVTLqkc7QKqCNZ0mdutn0DGjjUFLLbjbNA9rkl9S7m829BPTR7WK6k2g+useAvmrw2eRVCAiSqu9EwwQBQUJAkBAQJAQECQFBQkCQEBAkBAQJAUFCQJAQECQEBAkBQfIPQR2etdZutJ0AAAAASUVORK5CYII=',
  '/icon-512.png': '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',
};
function serveStatic(req, res, pathname) {
  if (EMBEDDED_ICONS[pathname]) {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return res.end(Buffer.from(EMBEDDED_ICONS[pathname], 'base64'));
  }
  let rel = pathname === '/' ? 'index.html' : pathname === '/admin' ? 'admin.html' : pathname.slice(1);
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('找不到頁面');
  }
  const ext = path.extname(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  fs.createReadStream(filePath).pipe(res);
}

// ---------- 驗證工具 ----------
function cleanStr(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
function isInt(v) { return Number.isInteger(v); }
function taipeiDateKey(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function validateMenuInput(body, partial) {
  const out = {};
  if (!partial || body.name !== undefined) {
    out.name = cleanStr(body.name, 60);
    if (!out.name) throw new Error('品項名稱不可空白');
  }
  if (!partial || body.price !== undefined) {
    if (!isInt(body.price) || body.price < 0 || body.price > 100000) throw new Error('價格必須是 0 以上的整數');
    out.price = body.price;
  }
  if (!partial || body.category !== undefined) {
    if (!CATEGORIES[body.category]) throw new Error('分類不正確');
    out.category = body.category;
  }
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags)) throw new Error('標籤格式不正確');
    out.tags = body.tags.map((t) => cleanStr(t, 12)).filter(Boolean).slice(0, 5);
  }
  if (body.photo !== undefined) {
    const photo = typeof body.photo === 'string' ? body.photo.trim() : '';
    if (photo && !/^(https?:\/\/|\/|data:image\/(jpeg|png|webp);base64,)/.test(photo)) throw new Error('照片格式不正確');
    if (photo.length > 900000) throw new Error('照片檔案太大，請用較小的照片');
    out.photo = photo;
  }
  if (body.available !== undefined) out.available = Boolean(body.available);
  if (body.canAddNoodle !== undefined) out.canAddNoodle = Boolean(body.canAddNoodle);
  return out;
}

// 登入嘗試限制（每 IP 10 分鐘內最多 20 次失敗）
const loginAttempts = new Map();
function loginBlocked(ip) {
  const rec = loginAttempts.get(ip);
  return rec && rec.count >= 20 && Date.now() - rec.first < 10 * 60 * 1000;
}
function loginFailed(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now - rec.first >= 10 * 60 * 1000) loginAttempts.set(ip, { count: 1, first: now });
  else rec.count += 1;
}


// 晚上 8:30 後暫停點餐的品項與加麵
const LATE_PAUSE_NAMES = new Set(['招牌炸豆腐', '炸香腸', '燙青菜', '蒜泥白肉', '炸雞腿', '炸雞腿飯', '肉燥麵', '麻醬麵', '臭臭炸醬麵', 'XO乾拌麵', '椒麻香辣乾麵', '手工水餃（高麗菜）（10粒）', '手工水餃（韭菜）（10粒）']);
function isLatePauseTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour').value) % 24;
  const minute = Number(parts.find((p) => p.type === 'minute').value);
  return hour * 60 + minute >= 20 * 60 + 30;
}

// ---------- 外送距離與運費（免費地圖服務：OpenStreetMap + OSRM） ----------
const STORE = { lat: 24.18418, lon: 120.62606 }; // 台中市西屯區安和路200號
function deliveryFeeForKm(km, subtotal) {
  if (subtotal >= 1000) return 0; // 訂單滿1000元免運費
  if (km <= 1) return 0; // 1公里內免費
  return Math.ceil((km - 1) / 2) * 20; // 1-3公里20元、3-5公里40元、5-7公里60元、7-9公里80元，超過9公里每2公里再加20元
}
async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'yi-pin-tang-ordering/1.0' } });
    if (!r.ok) throw new Error('地圖服務暫時無法使用');
    return await r.json();
  } finally { clearTimeout(timer); }
}
async function quoteDelivery(address, subtotal) {
  const q = address.includes('台中') ? address : '台中市' + address;
  let lat, lon;
  const arc = await fetchJson('https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json&maxLocations=1&countryCode=TWN&singleLine=' + encodeURIComponent(q));
  if (arc.candidates && arc.candidates.length && arc.candidates[0].score >= 70) {
    lat = arc.candidates[0].location.y; lon = arc.candidates[0].location.x;
  } else {
    const geo = await fetchJson('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tw&q=' + encodeURIComponent(q));
    if (!Array.isArray(geo) || !geo.length) throw new Error('找不到這個地址，請確認地址是否完整（縣市、區、路名、門牌）');
    lat = parseFloat(geo[0].lat); lon = parseFloat(geo[0].lon);
  }
  const route = await fetchJson(`https://router.project-osrm.org/route/v1/driving/${STORE.lon},${STORE.lat};${lon},${lat}?overview=false`);
  if (!route.routes || !route.routes.length) throw new Error('無法計算外送距離，請來電店家確認');
  const km = route.routes[0].distance / 1000;
  const distanceKm = Math.round(km * 10) / 10;
  return { distanceKm, deliveryFee: deliveryFeeForKm(distanceKm, subtotal || 0), freeShipping: (subtotal || 0) >= 1000 };
}


// ---------- Web Push 推播（背景新訂單通知） ----------
const VAPID_FILE = path.join(DATA_DIR, 'vapid.json');
function b64url(buf) { return Buffer.from(buf).toString('base64url'); }
function loadVapid() {
  try {
    const saved = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
    if (saved.publicKey && saved.privateKey) return saved;
  } catch (e) { /* 首次產生 */ }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });
  const rawPub = Buffer.concat([Buffer.from([4]), Buffer.from(pubJwk.x, 'base64url'), Buffer.from(pubJwk.y, 'base64url')]);
  const keys = { publicKey: b64url(rawPub), privateKey: privJwk.d, x: pubJwk.x, y: pubJwk.y };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(VAPID_FILE, JSON.stringify(keys));
  return keys;
}
let vapidKeys = null;
function getVapid() { if (!vapidKeys) vapidKeys = loadVapid(); return vapidKeys; }

function vapidAuthHeader(endpoint) {
  const keys = getVapid();
  const aud = new URL(endpoint).origin;
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const payload = b64url(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:store@example.com' }));
  const signingInput = header + '.' + payload;
  const privateKey = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: keys.x, y: keys.y, d: keys.privateKey } });
  const signature = crypto.sign('sha256', Buffer.from(signingInput), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${signingInput}.${b64url(signature)}, k=${keys.publicKey}`;
}

function hkdf(salt, ikm, info, length) {
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  let okm = Buffer.alloc(0); let prev = Buffer.alloc(0); let counter = 1;
  while (okm.length < length) {
    prev = crypto.createHmac('sha256', prk).update(Buffer.concat([prev, info, Buffer.from([counter++])])).digest();
    okm = Buffer.concat([okm, prev]);
  }
  return okm.subarray(0, length);
}

function encryptPushPayload(subscription, payloadText) {
  const uaPublic = Buffer.from(subscription.keys.p256dh, 'base64url');
  const authSecret = Buffer.from(subscription.keys.auth, 'base64url');
  const ecdh = crypto.createECDH('prime256v1');
  const asPublic = ecdh.generateKeys();
  const sharedSecret = ecdh.computeSecret(uaPublic);
  const salt = crypto.randomBytes(16);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, sharedSecret, keyInfo, 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const plaintext = Buffer.concat([Buffer.from(payloadText, 'utf8'), Buffer.from([2])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(16 + 4 + 1 + asPublic.length);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = asPublic.length;
  asPublic.copy(header, 21);
  return Buffer.concat([header, ciphertext]);
}

async function sendPush(subscription, payloadText) {
  const body = encryptPushPayload(subscription, payloadText);
  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidAuthHeader(subscription.endpoint),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body,
  });
  return res.status;
}

async function notifyPushNewOrder(order) {
  const subs = (db.pushSubscriptions || []).slice();
  if (!subs.length) return;
  const way = order.fulfillment === 'delivery' ? '外送' : order.fulfillment === 'dinein' ? `內用桌號 ${order.tableNumber}` : '自取';
  const payload = JSON.stringify({
    title: '一品湯・新訂單',
    body: `${way}・${order.name}・總金額 $${order.total}（訂單 ${order.orderNumber}）`,
    url: '/admin',
  });
  const dead = [];
  for (const sub of subs) {
    try {
      const status = await sendPush(sub, payload);
      if (status === 404 || status === 410) dead.push(sub.endpoint);
    } catch (err) { console.error('推播失敗', err.message); }
  }
  if (dead.length) {
    await mutate((d) => { d.pushSubscriptions = (d.pushSubscriptions || []).filter((s) => !dead.includes(s.endpoint)); });
  }
}

// ---------- API ----------
async function handleApi(req, res, pathname, query) {
  const method = req.method;

  if (pathname === '/api/menu' && method === 'GET') {
    return sendJson(res, 200, {
      items: db.menuItems.slice().sort((a, b) => a.sort - b.sort),
      noodlePrice: db.settings.noodlePrice,
      orderingPaused: !!db.settings.orderingPaused,
      categories: CATEGORIES,
    });
  }

  if (pathname === '/api/delivery-quote' && method === 'POST') {
    const body = await readBody(req);
    const address = cleanStr(body.address, 120);
    if (!address) return sendJson(res, 400, { error: '請填寫外送地址' });
    try {
      const quote = await quoteDelivery(address, Number(body.subtotal) || 0);
      return sendJson(res, 200, quote);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/orders' && method === 'POST') {
    if (db.settings.orderingPaused) return sendJson(res, 403, { error: '店家暫停點餐中，請稍後再試或來電 04-2462-0010' });
    const body = await readBody(req);
    const name = cleanStr(body.name, 40);
    const phone = cleanStr(body.phone, 20);
    const time = cleanStr(body.time, 40);
    const note = cleanStr(body.note, 200);
    const fulfillment = ['delivery', 'pickup', 'dinein'].includes(body.fulfillment) ? body.fulfillment : '';
    const tableNumber = ['01', '02', '03', '05', '06', '08'].includes(body.tableNumber) ? body.tableNumber : '';
    const paymentMethod = ['cash', 'linepay', 'jkopay'].includes(body.paymentMethod) ? body.paymentMethod : 'cash';
    const address = cleanStr(body.address, 120);
    if (!fulfillment) return sendJson(res, 400, { error: '請選擇自取或外送' });
    if (fulfillment === 'dinein' && !tableNumber) return sendJson(res, 400, { error: '桌號不正確，請重新掃描桌上 QR Code' });
    if (fulfillment !== 'dinein') {
      if (!name) return sendJson(res, 400, { error: '請填寫姓名' });
      if (!/^[0-9+\-() ]+$/.test(phone) || phone.replace(/\D/g, '').length < 8) {
        return sendJson(res, 400, { error: '請填寫正確的電話' });
      }
      if (!time) return sendJson(res, 400, { error: '請填寫取餐／送達時間' });
    }
    if (fulfillment === 'delivery' && !address) return sendJson(res, 400, { error: '外送請填寫地址' });
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100) {
      return sendJson(res, 400, { error: '購物車是空的' });
    }
    let deliveryQuote = { distanceKm: 0, deliveryFee: 0 };
    if (fulfillment === 'delivery') {
      try { deliveryQuote = await quoteDelivery(address); }
      catch (err) { return sendJson(res, 400, { error: err.message }); }
    }
    try {
      const order = await mutate((d) => {
        const noodlePrice = d.settings.noodlePrice;
        const byId = new Map(d.menuItems.map((m) => [m.id, m]));
        const lines = [];
        let total = 0;
        for (const raw of body.items) {
          const item = byId.get(raw && raw.itemId);
          if (!item) throw new Error('有品項不存在，請重新整理菜單');
          if (!item.available) throw new Error(`「${item.name}」目前售完`);
          if (isLatePauseTime() && LATE_PAUSE_NAMES.has(item.name)) throw new Error(`「${item.name}」晚上 8:30 後暫停點餐`);
          if (isLatePauseTime() && (raw.noodleQty || 0) > 0) throw new Error('加麵晚上 8:30 後暫停供應');
          const qty = raw.qty;
          const noodleQty = raw.noodleQty === undefined ? 0 : raw.noodleQty;
          if (!isInt(qty) || qty < 1 || qty > 99) throw new Error(`「${item.name}」數量不正確`);
          if (!isInt(noodleQty) || noodleQty < 0 || noodleQty > qty) {
            throw new Error(`「${item.name}」加麵碗數不可超過湯碗數`);
          }
          if (noodleQty > 0 && !item.canAddNoodle) throw new Error(`「${item.name}」不可加麵`);
          // 伺服器端依菜單資料庫重新計價，不信任前端金額
          const lineTotal = item.price * qty + noodlePrice * noodleQty;
          total += lineTotal;
          lines.push({
            itemId: item.id, name: item.name, category: item.category,
            price: item.price, qty, noodleQty, noodlePrice, lineTotal,
          });
        }
        const now = new Date();
        const dateKey = taipeiDateKey(now);
        const seq = (d.orderSeqByDate[dateKey] || 0) + 1;
        d.orderSeqByDate[dateKey] = seq;
        const mmdd = dateKey.slice(5).replace('-', '');
        const order = {
          id: crypto.randomUUID(),
          orderNumber: mmdd + '-' + String(seq).padStart(4, '0'),
          createdAt: now.toISOString(),
          status: 'new',
          fulfillment, tableNumber, paymentMethod,
          name: fulfillment === 'dinein' ? (name || '內用桌號 ' + tableNumber) : name,
          phone, time: fulfillment === 'dinein' ? '內用' : time, address, note,
          items: lines, subtotal: total,
          distanceKm: deliveryQuote.distanceKm,
          deliveryFee: deliveryFeeForKm(deliveryQuote.distanceKm, total),
          total: total + deliveryFeeForKm(deliveryQuote.distanceKm, total),
        };
        d.orders.push(order);
        return order;
      });
      notifyPushNewOrder(order).catch((err) => console.error('推播失敗', err.message));
      return sendJson(res, 201, { order });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    if (!ADMIN_PASSWORD) {
      return sendJson(res, 503, { error: '後台尚未設定管理員密碼，請在伺服器環境變數設定 ADMIN_PASSWORD 後重新啟動' });
    }
    const ip = req.socket.remoteAddress || 'unknown';
    if (loginBlocked(ip)) return sendJson(res, 429, { error: '登入失敗次數過多，請稍後再試' });
    const body = await readBody(req);
    const given = crypto.createHash('sha256').update(String(body.password || '')).digest();
    const expected = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
    if (!crypto.timingSafeEqual(given, expected)) {
      loginFailed(ip);
      return sendJson(res, 401, { error: '密碼不正確' });
    }
    loginAttempts.delete(ip);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(signSession(), SESSION_TTL_MS / 1000) });
  }

  if (pathname.startsWith('/api/admin/')) {
    if (!ADMIN_PASSWORD) {
      return sendJson(res, 503, { error: '後台尚未設定管理員密碼，請在伺服器環境變數設定 ADMIN_PASSWORD 後重新啟動' });
    }
    if (!isAdmin(req)) return sendJson(res, 401, { error: '尚未登入' });

    if (pathname === '/api/admin/logout' && method === 'POST') {
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
    }
    if (pathname === '/api/admin/me' && method === 'GET') return sendJson(res, 200, { ok: true });
    if (pathname === '/api/admin/push-key' && method === 'GET') {
      return sendJson(res, 200, { publicKey: getVapid().publicKey });
    }
    if (pathname === '/api/admin/push-subscribe' && method === 'POST') {
      const body = await readBody(req);
      const sub = body && body.subscription;
      if (!sub || typeof sub.endpoint !== 'string' || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
        return sendJson(res, 400, { error: '訂閱資料不正確' });
      }
      await mutate((d) => {
        d.pushSubscriptions = (d.pushSubscriptions || []).filter((x) => x.endpoint !== sub.endpoint);
        d.pushSubscriptions.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
      });
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/admin/push-test' && method === 'POST') {
      const subs = (db.pushSubscriptions || []).slice();
      let sent = 0;
      for (const sub of subs) {
        try { const st = await sendPush(sub, JSON.stringify({ title: '一品湯・測試通知', body: '推播通知設定成功，新訂單會這樣通知你。', url: '/admin' })); if (st >= 200 && st < 300) sent++; }
        catch (err) { console.error('推播測試失敗', err.message); }
      }
      return sendJson(res, 200, { ok: true, sent, total: subs.length });
    }

    if (pathname === '/api/admin/orders' && method === 'GET') {
      const status = query.get('status') || '';
      const todayKey = taipeiDateKey(new Date());
      const sorted = db.orders.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const todays = sorted.filter((o) => taipeiDateKey(new Date(o.createdAt)) === todayKey);
      const stats = {
        todayCount: todays.filter((o) => o.status !== 'cancelled').length,
        todayRevenue: todays.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total, 0),
        newCount: sorted.filter((o) => o.status === 'new').length,
        counts: Object.fromEntries(STATUSES.map((s) => [s, sorted.filter((o) => o.status === s).length])),
      };
      const orders = status && STATUSES.includes(status) ? sorted.filter((o) => o.status === status) : sorted;
      return sendJson(res, 200, { orders, stats });
    }

    const orderMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)$/);
    if (orderMatch && method === 'PATCH') {
      const body = await readBody(req);
      if (!STATUSES.includes(body.status)) return sendJson(res, 400, { error: '狀態不正確' });
      try {
        const order = await mutate((d) => {
          const found = d.orders.find((o) => o.id === orderMatch[1]);
          if (!found) throw new Error('找不到訂單');
          if (found.status !== body.status && !TRANSITIONS[found.status].includes(body.status)) {
            throw new Error('訂單狀態不可這樣變更');
          }
          found.status = body.status;
          found.updatedAt = new Date().toISOString();
          return found;
        });
        return sendJson(res, 200, { order });
      } catch (err) { return sendJson(res, 400, { error: err.message }); }
    }

    if (pathname === '/api/admin/menu' && method === 'GET') {
      return sendJson(res, 200, {
        items: db.menuItems.slice().sort((a, b) => a.sort - b.sort),
        noodlePrice: db.settings.noodlePrice,
        orderingPaused: !!db.settings.orderingPaused,
        categories: CATEGORIES,
      });
    }
    if (pathname === '/api/admin/menu' && method === 'POST') {
      const body = await readBody(req);
      try {
        const input = validateMenuInput(body, false);
        const item = await mutate((d) => {
          const created = Object.assign({
            id: 'm' + d.nextItemSeq++,
            tags: [], available: true,
            sort: d.menuItems.reduce((mx, m) => Math.max(mx, m.sort), -1) + 1,
          }, input);
          if (created.canAddNoodle === undefined) created.canAddNoodle = created.category === 'soup';
          d.menuItems.push(created);
          return created;
        });
        return sendJson(res, 201, { item });
      } catch (err) { return sendJson(res, 400, { error: err.message }); }
    }
    const menuMatch = pathname.match(/^\/api\/admin\/menu\/([^/]+)$/);
    if (menuMatch && method === 'PUT') {
      const body = await readBody(req);
      try {
        const input = validateMenuInput(body, true);
        const item = await mutate((d) => {
          const found = d.menuItems.find((m) => m.id === menuMatch[1]);
          if (!found) throw new Error('找不到品項');
          Object.assign(found, input);
          if (input.category && body.canAddNoodle === undefined) found.canAddNoodle = found.category === 'soup';
          return found;
        });
        return sendJson(res, 200, { item });
      } catch (err) { return sendJson(res, 400, { error: err.message }); }
    }
    if (menuMatch && method === 'DELETE') {
      try {
        await mutate((d) => {
          const idx = d.menuItems.findIndex((m) => m.id === menuMatch[1]);
          if (idx < 0) throw new Error('找不到品項');
          d.menuItems.splice(idx, 1);
        });
        return sendJson(res, 200, { ok: true });
      } catch (err) { return sendJson(res, 400, { error: err.message }); }
    }
    if (pathname === '/api/admin/settings' && method === 'PUT') {
      const body = await readBody(req);
      if (body.noodlePrice !== undefined && (!isInt(body.noodlePrice) || body.noodlePrice < 0 || body.noodlePrice > 1000)) {
        return sendJson(res, 400, { error: '加麵價格必須是 0 以上的整數' });
      }
      const settings = await mutate((d) => {
        if (body.noodlePrice !== undefined) d.settings.noodlePrice = body.noodlePrice;
        if (body.orderingPaused !== undefined) d.settings.orderingPaused = !!body.orderingPaused;
        return d.settings;
      });
      return sendJson(res, 200, { settings });
    }
  }

  return sendJson(res, 404, { error: '找不到 API' });
}

loadDb();
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url.pathname, url.searchParams);
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, decodeURIComponent(url.pathname));
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: '伺服器錯誤' });
  }
});
server.listen(PORT, HOST, () => {
  console.log(`一品湯點餐系統啟動：http://${HOST}:${PORT}（資料目錄：${DATA_DIR}）`);
  if (!ADMIN_PASSWORD) console.warn('警告：未設定 ADMIN_PASSWORD，店家後台登入將被拒絕。');
});
