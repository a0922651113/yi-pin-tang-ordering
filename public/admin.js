'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '$' + Number(n).toLocaleString('zh-TW');
const CAT_LABEL = { soup: '湯品', side: '小菜', main: '主食' };
const STATUS_LABEL = { new: '新訂單', accepted: '已接單', preparing: '製作中', completed: '已完成', cancelled: '已取消' };
const NEXT_ACTION = {
  new: [{ status: 'accepted', label: '接單' }, { status: 'cancelled', label: '取消訂單' }],
  accepted: [{ status: 'preparing', label: '開始製作' }, { status: 'cancelled', label: '取消訂單' }],
  preparing: [{ status: 'completed', label: '完成訂單' }, { status: 'cancelled', label: '取消訂單' }],
  completed: [], cancelled: [],
};

let statusFilter = '';
let knownOrderIds = null; // null = 尚未首次載入
let audioCtx = null;
let soundEnabled = false;

async function api(path, options) {
  const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '操作失敗');
  return data;
}

function beep() {
  if (!soundEnabled || !audioCtx) return;
  // 全家進門音樂旋律（D大調）：F# D A D E A | A E F# E A D
  const notes = [
    [739.99, 0.00, 0.22], [587.33, 0.24, 0.22], [440.00, 0.48, 0.22],
    [587.33, 0.72, 0.22], [659.25, 0.96, 0.22], [880.00, 1.20, 0.55],
    [880.00, 1.95, 0.22], [659.25, 2.19, 0.22], [739.99, 2.43, 0.22],
    [659.25, 2.67, 0.22], [440.00, 2.91, 0.22], [587.33, 3.15, 0.70],
  ];
  const start = audioCtx.currentTime + 0.05;
  for (const [freq, offset, dur] of notes) {
    const t = start + offset;
    for (const [type, vol] of [['sine', 0.30], ['triangle', 0.12]]) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  }
}

function notifyNew(count) {
  const banner = $('#notifyBanner');
  $('#notifyText').textContent = `有 ${count} 筆新訂單進來了！`;
  banner.classList.remove('hidden', 'blink');
  void banner.offsetWidth;
  banner.classList.add('blink');
  beep();
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
$('#notifyClose').addEventListener('click', () => $('#notifyBanner').classList.add('hidden'));
let wakeLock = null;
async function keepScreenAwake() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { /* 不支援就略過 */ }
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible') {
    if (soundEnabled) { keepScreenAwake(); if (audioCtx) audioCtx.resume().catch(() => {}); }
    loadOrders().catch(() => {});
  }
});
$('#soundBtn').addEventListener('click', async () => {
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  await audioCtx.resume();
  soundEnabled = true;
  $('#soundBtn').textContent = '提示音已開啟・螢幕保持亮著';
  keepScreenAwake();
  beep();
});

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
$('#pushBtn').addEventListener('click', async () => {
  const btn = $('#pushBtn');
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      alert('這台裝置不支援推播。iPhone 請先把後台「加入主畫面」，再從主畫面圖示開啟後台，按開啟推播通知。');
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') { alert('通知權限被拒絕，請到手機設定允許一品湯通知。'); return; }
    btn.disabled = true; btn.textContent = '設定推播中…';
    const reg = await navigator.serviceWorker.register('/push-sw.js');
    await navigator.serviceWorker.ready;
    const { publicKey } = await api('/api/admin/push-key');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
    }
    await api('/api/admin/push-subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON() }) });
    btn.textContent = '推播通知已開啟';
    const test = await api('/api/admin/push-test', { method: 'POST', body: '{}' });
    alert(test.sent ? '推播設定成功，測試通知已送出。手機鎖著或切到其他 App 也會收到新訂單通知。' : '訂閱已儲存，但測試通知沒送達，請確認手機通知設定。');
  } catch (err) {
    alert('推播設定失敗：' + err.message + '。iPhone 請先把後台加入主畫面，再從圖示開啟設定。');
    btn.textContent = '開啟推播通知';
  }
  btn.disabled = false;
});

function fmtTime(iso) {
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(iso));
}

async function loadOrders() {
  const data = await api('/api/admin/orders' + (statusFilter ? '?status=' + statusFilter : ''));
  const all = statusFilter ? (await api('/api/admin/orders')).orders : data.orders;
  const newOnes = all.filter((o) => o.status === 'new');
  if (knownOrderIds !== null) {
    const fresh = newOnes.filter((o) => !knownOrderIds.has(o.id));
    if (fresh.length) notifyNew(fresh.length);
  }
  knownOrderIds = new Set(all.map((o) => o.id));
  $('#statTodayCount').textContent = data.stats.todayCount;
  $('#statTodayRevenue').textContent = money(data.stats.todayRevenue);
  $('#statNew').textContent = data.stats.newCount;
  const badge = $('#newBadge');
  badge.textContent = data.stats.newCount;
  badge.classList.toggle('hidden', data.stats.newCount === 0);
  document.title = (data.stats.newCount ? `(${data.stats.newCount}) ` : '') + '一品湯 店家後台';

  $('#orderList').innerHTML = data.orders.length ? data.orders.map((o) => `
    <div class="order ${o.status === 'new' ? 'new' : ''}" data-id="${o.id}">
      <div class="order-head">
        <strong>${esc(o.orderNumber)}</strong>
        <span class="status st-${o.status}">${STATUS_LABEL[o.status]}</span>
      </div>
      <div class="small">${fmtTime(o.createdAt)}・${o.fulfillment === 'delivery' ? '外送' : o.fulfillment === 'dinein' ? '內用・桌號 ' + esc(o.tableNumber || '') : '自取'}・${esc(o.name)}・${esc(o.phone)}</div>
      <div class="small">${o.fulfillment === 'dinein' ? '內用桌號 ' + esc(o.tableNumber || '') : (o.fulfillment === 'delivery' ? '希望送達' : '希望取餐') + '：' + esc(o.time)}${o.address ? '・' + esc(o.address) : ''}</div>
      ${o.items.map((l) => `<div class="line-row"><span>${esc(l.name)} × ${l.qty}` +
        (l.noodleQty ? `<br><span class="small">含 ${l.noodleQty} 碗加麵（+${money(l.noodlePrice)}／碗）</span>` : '') +
        `</span><span>${money(l.lineTotal)}</span></div>`).join('')}
      <div class="small">付款方式：${{ cash: '現金付款', linepay: 'LINE Pay', jkopay: '街口支付' }[o.paymentMethod] || '現金付款'}</div>
      ${o.note ? `<div class="small">備註：${esc(o.note)}</div>` : ''}
      ${o.fulfillment === 'delivery' ? `<div class="line-row"><span>外送費（距離約 ${o.distanceKm || 0} 公里）</span><span>${money(o.deliveryFee || 0)}</span></div>` : ''}
      <div class="grand"><span>總金額</span><span>${money(o.total)}</span></div>
      <div class="order-actions">
        ${(NEXT_ACTION[o.status] || []).map((a) =>
          `<button class="btn ${a.status === 'cancelled' ? 'btn-ghost' : 'btn-red'}" data-next="${a.status}" type="button">${a.label}</button>`).join('')}
        <a class="btn btn-ghost" href="tel:${esc(o.phone.replace(/[^0-9+]/g, ''))}">打給客人</a>
      </div>
    </div>`).join('') : '<p class="small">目前沒有符合的訂單。</p>';
}

$('#orderList').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-next]');
  if (!btn) return;
  const id = btn.closest('.order').dataset.id;
  if (btn.dataset.next === 'cancelled' && !confirm('確定要取消這筆訂單嗎？')) return;
  btn.disabled = true;
  try {
    await api('/api/admin/orders/' + id, { method: 'PATCH', body: JSON.stringify({ status: btn.dataset.next }) });
    await loadOrders();
  } catch (err) { alert(err.message); btn.disabled = false; }
});

$('#statusTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-status]');
  if (!btn) return;
  statusFilter = btn.dataset.status;
  document.querySelectorAll('#statusTabs .tab').forEach((t) => t.classList.toggle('active', t === btn));
  loadOrders().catch((err) => alert(err.message));
});

// ---------- 菜單管理 ----------
let menuItems = [];
let menuCatFilter = '';
let orderingPaused = false;
function renderPause() {
  $('#pauseStatus').textContent = orderingPaused ? '目前狀態：暫停點餐中' : '目前狀態：開放點餐';
  $('#pauseBtn').textContent = orderingPaused ? '恢復點餐' : '暫停點餐';
}
async function loadPause() {
  const data = await api('/api/admin/menu');
  orderingPaused = !!data.orderingPaused;
  renderPause();
}
$('#pauseBtn').addEventListener('click', async () => {
  const next = !orderingPaused;
  if (next && !confirm('確定要暫停點餐嗎？客人將無法送出訂單。')) return;
  $('#pauseBtn').disabled = true;
  try {
    const data = await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ orderingPaused: next }) });
    orderingPaused = !!data.settings.orderingPaused;
    renderPause();
  } catch (err) { alert(err.message); }
  $('#pauseBtn').disabled = false;
});
async function loadMenu() {
  const data = await api('/api/admin/menu');
  menuItems = data.items;
  $('#noodlePrice').value = data.noodlePrice;
  orderingPaused = !!data.orderingPaused;
  renderPause();
  renderMenuManage();
}
function renderMenuManage() {
  const keyword = $('#menuSearch').value.trim();
  const items = menuItems.filter((m) => (!menuCatFilter || m.category === menuCatFilter) && (!keyword || m.name.includes(keyword)));
  $('#menuManageList').innerHTML = items.length ? items.map((m) => `
    <div class="item" data-id="${m.id}">
      <div class="menu-edit">
        <input class="f-name" value="${esc(m.name)}" aria-label="品項名稱">
        <input class="f-price" type="number" min="0" step="1" value="${m.price}" aria-label="價格">
        <select class="f-category" aria-label="分類">
          ${Object.entries(CAT_LABEL).map(([v, l]) => `<option value="${v}" ${m.category === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="menu-row-actions">
        <input class="f-tags" value="${esc((m.tags || []).join(','))}" placeholder="標籤（逗號分隔）" style="flex:1;min-width:140px;padding:9px 11px;border:1px solid var(--line);border-radius:10px">
        <label class="small"><input type="checkbox" class="f-available" ${m.available ? 'checked' : ''}> 供應中（取消勾選＝售完）</label>
      </div>
      <div class="menu-row-actions">
        <label class="btn btn-ghost" style="cursor:pointer">上傳照片<input type="file" accept="image/*" class="f-photo-file" style="display:none"></label>
        <span class="small">${m.photo ? '已有照片，客人點品名可看' : '尚無照片'}</span>
      </div>
      <div class="menu-row-actions">
        <button class="btn btn-red" data-act="save" type="button">儲存</button>
        <button class="btn btn-ghost" data-act="delete" type="button">刪除品項</button>
        <span class="small msg"></span>
      </div>
    </div>`).join('') : '<p class="small">找不到品項。</p>';
}
$('#menuSearch').addEventListener('input', renderMenuManage);
$('#menuCatTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-cat]');
  if (!btn) return;
  menuCatFilter = btn.dataset.cat;
  document.querySelectorAll('#menuCatTabs .tab').forEach((t) => t.classList.toggle('active', t === btn));
  renderMenuManage();
});
$('#menuManageList').addEventListener('change', async (e) => {
  const input = e.target.closest('.f-photo-file');
  if (!input || !input.files.length) return;
  const row = input.closest('.item');
  const id = row.dataset.id;
  const msg = row.querySelector('.msg');
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 800 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(input.files[0]);
    });
    await api('/api/admin/menu/' + id, { method: 'PUT', body: JSON.stringify({ photo: dataUrl }) });
    msg.textContent = '照片已上傳';
    await loadMenu();
  } catch (err) { msg.textContent = err.message || '照片上傳失敗'; }
});
$('#menuManageList').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const row = btn.closest('.item');
  const id = row.dataset.id;
  const msg = row.querySelector('.msg');
  btn.disabled = true;
  try {
    if (btn.dataset.act === 'delete') {
      if (!confirm('確定要刪除這個品項嗎？舊訂單不受影響。')) { btn.disabled = false; return; }
      await api('/api/admin/menu/' + id, { method: 'DELETE' });
    } else {
      const price = Number(row.querySelector('.f-price').value);
      if (!Number.isInteger(price) || price < 0) throw new Error('價格必須是 0 以上的整數');
      await api('/api/admin/menu/' + id, {
        method: 'PUT',
        body: JSON.stringify({
          name: row.querySelector('.f-name').value.trim(),
          price,
          category: row.querySelector('.f-category').value,
          tags: row.querySelector('.f-tags').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
          available: row.querySelector('.f-available').checked,
        }),
      });
      msg.textContent = '已儲存，客人頁重新整理即生效';
    }
    await loadMenu();
  } catch (err) { msg.textContent = err.message; btn.disabled = false; }
});
$('#addItemBtn').addEventListener('click', async () => {
  const msg = $('#addItemMsg');
  try {
    const price = Number($('#newPrice').value);
    if (!$('#newName').value.trim()) throw new Error('請填品項名稱');
    if (!Number.isInteger(price) || price < 0) throw new Error('價格必須是 0 以上的整數');
    await api('/api/admin/menu', {
      method: 'POST',
      body: JSON.stringify({
        name: $('#newName').value.trim(), price, category: $('#newCategory').value,
        tags: $('#newTags').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
      }),
    });
    $('#newName').value = ''; $('#newPrice').value = ''; $('#newTags').value = '';
    msg.textContent = '已新增';
    await loadMenu();
  } catch (err) { msg.textContent = err.message; }
});
$('#saveNoodlePrice').addEventListener('click', async () => {
  const msg = $('#noodlePriceMsg');
  try {
    const noodlePrice = Number($('#noodlePrice').value);
    if (!Number.isInteger(noodlePrice) || noodlePrice < 0) throw new Error('加麵價格必須是 0 以上的整數');
    await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ noodlePrice }) });
    msg.textContent = '已儲存';
  } catch (err) { msg.textContent = err.message; }
});

// ---------- 分頁切換 / 登入 ----------
function switchTab(which) {
  $('#tabOrders').classList.toggle('active', which === 'orders');
  $('#tabMenu').classList.toggle('active', which === 'menu');
  $('#ordersView').classList.toggle('hidden', which !== 'orders');
  $('#menuView').classList.toggle('hidden', which !== 'menu');
  if (which === 'menu') loadMenu().catch((err) => alert(err.message));
}
$('#tabOrders').addEventListener('click', () => switchTab('orders'));
$('#tabMenu').addEventListener('click', () => switchTab('menu'));

let pollTimer = null;
async function enterAdmin() {
  $('#loginForm').classList.add('hidden');
  $('#adminMain').classList.remove('hidden');
  await loadOrders();
  loadPause().catch(() => {});
  clearInterval(pollTimer);
  pollTimer = setInterval(() => loadOrders().catch(() => {}), 4000);
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errBox = $('#loginError');
  errBox.classList.add('hidden');
  try {
    await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('#password').value }) });
    await enterAdmin();
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove('hidden');
  }
});
$('#logoutBtn').addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST', body: '{}' }).catch(() => {});
  clearInterval(pollTimer);
  knownOrderIds = null;
  $('#adminMain').classList.add('hidden');
  $('#loginForm').classList.remove('hidden');
});

// 已有登入 cookie 時直接進後台
api('/api/admin/me').then(enterAdmin).catch(() => {});
