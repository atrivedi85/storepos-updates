// Hotel Desk: shows a Staff Chat notification when Hotel Desk is closed or in the background (Web Push; server side cloud/src/hotel-push.js).
// It keeps nothing and loads nothing: it only shows the line that arrived and opens Hotel Desk when the notification is clicked.
'use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (err) { d = {}; }
  e.waitUntil(self.registration.showNotification(String(d.title || 'Hotel Desk · Staff Chat').slice(0, 120), { body: String(d.body || 'New message').slice(0, 240), icon: 'icon.png', badge: 'icon.png', tag: 'hotel-desk-chat', renotify: true, data: { url: '/hotel/#chat' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }), c = all.find(x => new URL(x.url).pathname.startsWith('/hotel'));
    if (c) { try { await c.focus(); } catch (err) { /* the browser decides */ } c.postMessage({ hdChat: 'open' }); return; }
    await self.clients.openWindow('/hotel/#chat');
  })());
});
