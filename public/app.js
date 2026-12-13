'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const money = (n) => '$' + Number(n).toLocaleString('zh-TW');
const CAT_LABEL = { soup: '湯品', side: '小菜', main: '主食'};

let menuItems = [];
let noodlePrice = 25;
let activeCat = 'all';
let fulfillment = 'pickup';
const TABLE_NUMBERS = ['01', '02', '03', '05', '06', '08'];
const tableParam = new URLSearchParams(location.search).get('table');
const dineinTable = TABLE_NUMBERS.includes(tableParam) ? tableParam : '';
if (dineinTable) fulfillment = 'dinein';
let paymentMethod = 'cash';
const PAYMENT_LABEL = { cash: '現金付款', linepay: 'LINE Pay', jkopay: '街口支付' };
let deliveryQuote = null;
let orderingPaused = false;
const LATE_PAUSE_NAMES = new Set(['招牌炸豆腐', '炸香腸', '燙青菜', '蒜泥白肉', '炸雞腿', '炸雞腿飯', '肉燥麵', '麻醬麵', '臭臭炸醬麵', 'XO乾拌麵', '椒麻香辣乾麵', '手工水餃（高麗菜）（10粒）', '手工水餃（韭菜）（10粒）']);
function isLatePauseTime() {
const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
return now.getHours() * 60 + now.getMinutes() >= 20 * 60 + 30;
} // {distanceKm, deliveryFee}
const cart = new Map(); // itemId -> {qty, noodleQty}

function tagHtml(tags) {
return (tags || []).map((t) => {
const cls = t.includes('素')? 'tag-veg': t.includes('辣')? 'tag-spicy': 'tag-winter';
return `<span class="tag ${cls}">${esc(t)}</span>`;
}).join('');
}

function cartTotals() {
let count = 0, total = 0;
for (const [id, sel] of cart) {
const item = menuItems.find((m) => m.id === id);
if (!item || sel.qty <= 0) continue;
count += sel.qty;
total += item.price * sel.qty + noodlePrice * sel.noodleQty;
}
return { count, total};
}

function renderMenu() {
const keyword = $('#search').value.trim();
const list = $('#menuList');
let html = '';
for (const cat of ['soup', 'side', 'main']) {
if (activeCat!== 'all' && activeCat!== cat) continue;
const items = menuItems.filter((m) => m.category === cat && (!keyword || m.name.includes(keyword)));
if (!items.length) continue;
html += `<h2 class="cat">${CAT_LABEL[cat]}</h2>`;
if (cat === 'soup') html += `<p class="noodle-tip">所有湯品都可加麵，每碗 +${money(noodlePrice)}，在每道湯下方選擇加麵碗數。</p>`;
for (const item of items) {
const latePaused = isLatePauseTime() && LATE_PAUSE_NAMES.has(item.name);
const canOrder = item.available && !latePaused;
const sel = cart.get(item.id) || { qty: 0, noodleQty: 0};
html += `<div class="item ${canOrder? '': 'soldout'}" data-id="${item.id}">
<div class="item-head">
<div class="item-name">${item.photo? `<button type="button" data-photo="${item.id}" style="background:none;border:none;padding:0;font:inherit;color:inherit;text-align:left;cursor:pointer">${esc(item.name)} <span class="small" style="color:#b22222">看照片</span></button>`: esc(item.name)}${tagHtml(item.tags)}${latePaused? ' <span class="soldout-label">20:30後暫停</span>': item.available? '': ' <span class="soldout-label">售完</span>'}</div>
<div class="price">${money(item.price)}</div>
</div>
<div class="qty-row">
<button class="qty-btn" data-act="minus" ${canOrder? '': 'disabled'} aria-label="減少">−</button>
<span class="qty-num">${sel.qty}</span>
<button class="qty-btn" data-act="plus" ${canOrder? '': 'disabled'} aria-label="增加">＋</button>
</div>`;
if (item.canAddNoodle) {
html += `<div class="noodle-row">
<span class="label">加麵 +${money(noodlePrice)}／碗${isLatePauseTime()? '（20:30後暫停）': ''}</span>
<button class="qty-btn" data-act="noodle-minus" ${item.available && !isLatePauseTime()? '': 'disabled'} aria-label="減少加麵">−</button>
<span class="qty-num">${sel.noodleQty}</span>
<button class="qty-btn" data-act="noodle-plus" ${item.available && !isLatePauseTime()? '': 'disabled'} aria-label="增加加麵">＋</button>
<span class="small">加麵後每碗 ${money(item.price + noodlePrice)}</span>
</div>`;
}
html += '</div>';
}
}
list.innerHTML = html || '<p class="small">找不到符合的菜色。</p>';
updateCartBar();
}

function updateCartBar() {
const { count, total} = cartTotals();
$('#cartCount').textContent = count? `已選 ${count} 份`: '尚未選餐';
$('#cartBarTotal').textContent = money(total);
$('#checkoutBtn').disabled = count === 0 || orderingPaused;
$('#checkoutBtn').textContent = orderingPaused? '暫停點餐中': '查看購物車・結帳';
}

$('#menuList').addEventListener('click', (e) => {
const photoBtn = e.target.closest('button[data-photo]');
if (photoBtn) {
const item = menuItems.find((m) => m.id === photoBtn.dataset.photo);
if (item && item.photo) {
$('#photoTitle').textContent = item.name;
$('#photoImg').src = item.photo;
$('#photoImg').alt = item.name;
$('#photoModal').classList.remove('hidden');
}
return;
}
const btn = e.target.closest('button[data-act]');
if (!btn || btn.disabled) return;
const id = btn.closest('.item').dataset.id;
const sel = cart.get(id) || { qty: 0, noodleQty: 0};
const act = btn.dataset.act;
if (act === 'plus') sel.qty = Math.min(99, sel.qty + 1);
if (act === 'minus') { sel.qty = Math.max(0, sel.qty - 1); sel.noodleQty = Math.min(sel.noodleQty, sel.qty);}
if (act === 'noodle-plus') { sel.noodleQty = Math.min(99, sel.noodleQty + 1); sel.qty = Math.max(sel.qty, sel.noodleQty);}
if (act === 'noodle-minus') sel.noodleQty = Math.max(0, sel.noodleQty - 1);
if (sel.qty === 0) cart.delete(id); else cart.set(id, sel);
renderMenu();
});

$('#tabs').addEventListener('click', (e) => {
const btn = e.target.closest('button[data-cat]');
if (!btn) return;
activeCat = btn.dataset.cat;
document.querySelectorAll('#tabs.tab').forEach((t) => t.classList.toggle('active', t === btn));
renderMenu();
});
$('#search').addEventListener('input', renderMenu);

function cartLinesHtml() {
let html = '';
for (const [id, sel] of cart) {
const item = menuItems.find((m) => m.id === id);
if (!item || sel.qty <= 0) continue;
const lineTotal = item.price * sel.qty + noodlePrice * sel.noodleQty;
html += `<div class="line-row"><span>${esc(item.name)} × ${sel.qty}` +
(sel.noodleQty? `<br><span class="small">含 ${sel.noodleQty} 碗加麵（+${money(noodlePrice)}／碗）</span>`: '') +
`</span><span>${money(lineTotal)}</span></div>`;
}
return html;
}

function show(view) {
for (const v of ['menuView', 'checkoutView', 'successView']) $('#' + v).classList.toggle('hidden', v!== view);
$('#cartBar').classList.toggle('hidden', view!== 'menuView');
window.scrollTo({ top: 0});
}

function updateCheckoutTotals() {
const subtotal = cartTotals().total;
const fee = fulfillment === 'delivery' && deliveryQuote? deliveryQuote.deliveryFee: 0;
$('#cartTotal').textContent = money(subtotal + fee);
$('#deliveryFeeBeside').textContent = fulfillment === 'delivery' && deliveryQuote
? `（含外送費 ${deliveryQuote.deliveryFee === 0? '免費': money(deliveryQuote.deliveryFee)}・約 ${deliveryQuote.distanceKm} 公里）`
: '';
if (fulfillment !== 'delivery') { $('#deliveryFeeNote').textContent = ''; return; }
$('#deliveryFeeNote').textContent = deliveryQuote
? `外送距離約 ${deliveryQuote.distanceKm} 公里，運費 ${deliveryQuote.deliveryFee === 0? '免費': money(deliveryQuote.deliveryFee)}（1公里內免費，1-3公里$20、3-5公里$40、5-7公里$60、7-9公里$80，滿$1000免運費），已含在總金額內。`
: '填寫外送地址後會自動計算運費：1公里內免費，1-3公里$20、3-5公里$40、5-7公里$60、7-9公里$80，滿$1000免運費。';
}
async function refreshDeliveryQuote() {
if (fulfillment !== 'delivery') { deliveryQuote = null; updateCheckoutTotals(); return; }
const address = $('#address').value.trim();
if (!address) { deliveryQuote = null; updateCheckoutTotals(); return; }
$('#deliveryFeeNote').textContent = '計算外送距離中…';
try {
const res = await fetch('/api/delivery-quote', { method: 'POST', headers: { 'Content-Type': 'application/json'}, body: JSON.stringify({ address, subtotal: cartTotals().total })});
const data = await res.json();
if (!res.ok) throw new Error(data.error || '地址無法辨識');
deliveryQuote = data;
} catch (err) {
deliveryQuote = null;
$('#deliveryFeeNote').textContent = err.message;
return;
}
updateCheckoutTotals();
}
let addressTimer = null;
$('#address').addEventListener('input', () => { clearTimeout(addressTimer); addressTimer = setTimeout(refreshDeliveryQuote, 800); });
$('#address').addEventListener('blur', refreshDeliveryQuote);
$('#checkoutBtn').addEventListener('click', () => {
buildTimeSlots();
if (dineinTable) {
$('#fulfillmentField').classList.add('hidden');
$('#nameField').classList.add('hidden');
$('#phoneField').classList.add('hidden');
$('#timeField').classList.add('hidden');
$('#name').required = false;
$('#phone').required = false;
$('#timeSelect').required = false;
}
$('#cartLines').innerHTML = cartLinesHtml();
updateCheckoutTotals();
refreshDeliveryQuote();
show('checkoutView');
});
$('#backBtn').addEventListener('click', () => show('menuView'));

$('#paymentSeg').addEventListener('click', (e) => {
const btn = e.target.closest('button[data-value]');
if (!btn) return;
paymentMethod = btn.dataset.value;
document.querySelectorAll('#paymentSeg button').forEach((b) => b.classList.toggle('active', b === btn));
$('#paymentNote').textContent = paymentMethod === 'cash'? '取餐或外送到達時以現金付款。': '取餐或外送到達時，掃店家 ' + PAYMENT_LABEL[paymentMethod] + ' QR Code 付款。';
});
$('#fulfillmentSeg').addEventListener('click', (e) => {
const btn = e.target.closest('button[data-value]');
if (!btn) return;
fulfillment = btn.dataset.value;
document.querySelectorAll('#fulfillmentSeg button').forEach((b) => b.classList.toggle('active', b === btn));
$('#addressField').classList.toggle('hidden', fulfillment!== 'delivery');
$('#timeLabel').textContent = fulfillment === 'delivery'? '希望送達時間': '希望取餐時間';
buildTimeSlots();
refreshDeliveryQuote();
});

function orderText(order) {
const lines = ['', '訂單編號：' + order.orderNumber,
'方式：' + (order.fulfillment === 'delivery'? '外送': order.fulfillment === 'dinein'? '內用・桌號 ' + order.tableNumber: '自取'),
'姓名：' + order.name, '電話：' + order.phone,
(order.fulfillment === 'delivery'? '希望送達時間：': '希望取餐時間：') + order.time];
if (order.fulfillment === 'delivery') lines.push('外送地址：' + order.address);
lines.push('---');
for (const l of order.items) {
lines.push(`${l.name} × ${l.qty}` + (l.noodleQty? `（含 ${l.noodleQty} 碗加麵 +$${l.noodlePrice}／碗）`: '') + `　$${l.lineTotal}`);
}
if (order.fulfillment === 'delivery') lines.push(`外送費：$${order.deliveryFee || 0}（距離約 ${order.distanceKm || 0} 公里）`);
lines.push('---', '總金額：$' + order.total);
lines.push('付款方式：' + (PAYMENT_LABEL[order.paymentMethod] || '現金付款'));
lines.push('備註：' + (order.note || '無'));
return lines.join('\n');
}

$('#orderForm').addEventListener('submit', async (e) => {
e.preventDefault();
const errBox = $('#formError');
errBox.classList.add('hidden');
const items = [...cart.entries()].filter(([, s]) => s.qty > 0)
.map(([itemId, s]) => ({ itemId, qty: s.qty, noodleQty: s.noodleQty}));
const payload = {
fulfillment,
tableNumber: dineinTable,
name: $('#name').value.trim(),
phone: $('#phone').value.trim(),
time: $('#timeSelect').value,
address: $('#address').value.trim(),
note: $('#note').value.trim(),
paymentMethod,
items,
};
$('#submitBtn').disabled = true;
try {
const res = await fetch('/api/orders', {
method: 'POST', headers: { 'Content-Type': 'application/json'}, body: JSON.stringify(payload),
});
const data = await res.json();
if (!res.ok) throw new Error(data.error || '送出失敗，請稍後再試');
const order = data.order;
$('#successOrderNo').textContent = order.orderNumber;
$('#successLines').innerHTML = order.items.map((l) =>
`<div class="line-row"><span>${esc(l.name)} × ${l.qty}` +
(l.noodleQty? `<br><span class="small">含 ${l.noodleQty} 碗加麵</span>`: '') +
`</span><span>${money(l.lineTotal)}</span></div>`).join('');
if (order.fulfillment === 'delivery') {
$('#successLines').innerHTML += `<div class="line-row"><span>外送費（距離約 ${order.distanceKm} 公里）</span><span>${money(order.deliveryFee)}</span></div>`;
}
$('#successTotal').textContent = money(order.total);
$('#lineOrderBtn').href = 'https://line.me/R/oaMessage/@995dgvhy/?' + encodeURIComponent(orderText(order));
cart.clear();
renderMenu();
show('successView');
} catch (err) {
errBox.textContent = err.message;
errBox.classList.remove('hidden');
} finally {
$('#submitBtn').disabled = false;
}
});
$('#againBtn').addEventListener('click', () => show('menuView'));

// PWA：加入手機桌面
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e;});
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
if (isStandalone) $('#installBtn').classList.add('hidden');
$('#installBtn').addEventListener('click', async () => {
if (deferredPrompt) {
deferredPrompt.prompt();
await deferredPrompt.userChoice;
deferredPrompt = null;
return;
}
const ua = navigator.userAgent;
let steps;
if (/Line\//i.test(ua)) {
steps = '<p>你正在 LINE 裡開啟，請先點右上角「⋯」→「用預設瀏覽器開啟」，再依下方步驟加入桌面。</p>' +
'<ol><li>iPhone：用 Safari 開啟本頁 → 點「分享」→「加入主畫面」</li>' +
'<li>Android：用 Chrome 開啟本頁 → 點右上角選單 →「安裝應用程式」或「加入主畫面」</li></ol>';
} else if (/iPhone|iPad|iPod/i.test(ua)) {
steps = '<ol><li>用 Safari 開啟本頁</li><li>點下方「分享」按鈕</li><li>往下滑點「加入主畫面」</li><li>點「新增」，桌面就會出現一品湯圖示</li></ol>';
} else {
steps = '<ol><li>用 Chrome 開啟本頁</li><li>點右上角「⋮」選單</li><li>點「安裝應用程式」或「加入主畫面」</li><li>確認後桌面就會出現一品湯圖示</li></ol>';
}
$('#installSteps').innerHTML = steps;
$('#installModal').classList.remove('hidden');
});
$('#photoClose').addEventListener('click', () => $('#photoModal').classList.add('hidden'));
$('#photoModal').addEventListener('click', (e) => { if (e.target.id === 'photoModal') e.target.classList.add('hidden'); });
$('#installClose').addEventListener('click', () => $('#installModal').classList.add('hidden'));
$('#installModal').addEventListener('click', (e) => { if (e.target.id === 'installModal') e.target.classList.add('hidden');});

if ('serviceWorker' in navigator) {
// 清除舊版快取，確保正式連結永遠載入最新版
navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => { const sw = r.active || r.installing || r.waiting; if (!sw || !sw.scriptURL.endsWith('/push-sw.js')) r.unregister(); })).catch(() => {});
if (window.caches) caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
}


function buildTimeSlots() {
const periods = [[11 * 60, 13 * 60 + 30], [17 * 60, 20 * 60 + 30]];
const fmt = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
const nowMin = now.getHours() * 60 + now.getMinutes();
let html = '<option value="">請選擇時段</option><option value="時間由店家安排">時間由店家安排</option>';
for (const [dayLabel, isToday] of [['今天', true], ['明天', false]]) {
let opts = '';
for (const [start, end] of periods) {
for (let t = start; t < end; t += 30) {
if (isToday && t + 30 <= nowMin) continue;
const slot = fmt(t) + '-' + fmt(t + 30);
opts += `<option value="${dayLabel} ${slot}">${dayLabel} ${slot}</option>`;
}
}
if (opts) html += `<optgroup label="${dayLabel}">${opts}</optgroup>`;
}
$('#timeSelect').innerHTML = html;
}
buildTimeSlots();

fetch('/api/menu').then((r) => r.json()).then((data) => {
menuItems = data.items;
noodlePrice = data.noodlePrice;
orderingPaused = !!data.orderingPaused;
$('#pausedBanner').classList.toggle('hidden', !orderingPaused);
renderMenu();
if (dineinTable) {
$('#dineinBanner').textContent = '內用點餐・桌號 ' + dineinTable;
$('#dineinBanner').classList.remove('hidden');
}
}).catch(() => { $('#menuList').innerHTML = '<p class="error">菜單載入失敗，請重新整理頁面。</p>';});
