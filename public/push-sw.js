'use strict';
// 店家後台推播通知（背景新訂單）
self.addEventListener('install', (e) => { e.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', (e) => {
  let data = { title: '一品湯・新訂單', body: '有新訂單進來了，請開啟後台查看。', url: '/admin' };
  try { if (e.data) data = Object.assign(data, e.data.json()); } catch (err) { /* 用預設文字 */ }
  e.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: 'yi-pin-tang-order',
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: data.url || '/admin' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/admin';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      if (client.url.includes('/admin') && 'focus' in client) return client.focus();
    }
    return self.clients.openWindow(url);
  }));
});
