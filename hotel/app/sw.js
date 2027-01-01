// Hotel Desk: shows a Staff Chat notification when Hotel Desk is closed or in the background (Web Push; server side cloud/src/hotel-push.js).
// It keeps nothing and loads nothing: it only shows the line that arrived and opens Hotel Desk when the notification is clicked.
'use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (err) { d = {}; }
  // an open Hotel Desk is told at once (it then rings for a call, or shows the new message, without waiting for its next check)
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(all => all.forEach(c => c.postMessage({ hdChat: 'poke' }))));
  e.waitUntil(self.registration.showNotification(String(d.title || 'Hotel Desk · Staff Chat').slice(0, 120), { body: String(d.body || 'New message').slice(0, 240), icon: 'icon.png', badge: 'icon.png', tag: d.kind === 'support' ? String(d.tag || 'hd-support').slice(0, 80) : d.tag === 'hotel-desk-call' ? 'hotel-desk-call' : 'hotel-desk-chat', renotify: true, requireInteraction: !!d.call, data: { url: d.kind === 'support' ? '/hotel/' : '/hotel/#chat', support: d.kind === 'support' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const sup = !!(e.notification.data && e.notification.data.support);   // "a hotel let you in" (supportalert.js): the Hotels page, not the chat
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }), c = all.find(x => new URL(x.url).pathname.startsWith('/hotel'));
    if (c) { try { await c.focus(); } catch (err) { /* the browser decides */ } c.postMessage({ hdChat: sup ? 'support' : 'open' }); return; }
    await self.clients.openWindow(sup ? '/hotel/' : '/hotel/#chat');
  })());
});

/* ---------- the app files, for when the internet is down (Dec 20 2026; page side: offline.js) ----------
   Files whose address has ?v=... are kept the first time they are loaded and then always come from the keeper (a new version has a new address).
   The start page itself asks the internet first (so a new release is picked up) and falls back to the kept copy after 4 seconds or when offline.
   Hotel data (/hotel/api/...) is NEVER kept here: the page keeps its own small copy (offline.js). Nothing is changed for push messages above. */
const SHELL = 'hd-shell-1', FILE = /\.(js|css|png|html)$/;
const mine = u => u.origin === self.location.origin && (u.pathname.startsWith('/hotel/') || u.pathname === '/books/vault.js' || u.pathname === '/pweye.js') && !u.pathname.startsWith('/hotel/api/') && !u.pathname.startsWith('/hotel/book/') && !u.pathname.startsWith('/hotel/ical/') && u.pathname !== '/hotel/app' && !u.pathname.startsWith('/hotel/app/') && !u.pathname.startsWith('/hotel/cardhelper') && !u.pathname.startsWith('/hotel/wifi');
async function keepFilesOf(html) {   // after the start page was loaded: keep every file it lists, and forget older versions of them
  const c = await caches.open(SHELL), want = new Set(); const re = /(?:src|href)="([^"]+\.(?:js|css|png)(?:\?[^"]*)?)"/g; let m;
  while ((m = re.exec(html))) { const u = new URL(m[1], self.location.origin + '/hotel/'); if (mine(u)) want.add(u.href); }
  for (const href of want) if (!(await c.match(href))) { try { const r = await fetch(href, { cache: 'reload' }); if (r.ok) await c.put(href, r); } catch (e) { /* kept next time */ } }
  for (const k of await c.keys()) { const u = new URL(k.url); if (FILE.test(u.pathname) && u.pathname !== '/hotel/icon.png' && !want.has(k.url) && u.search) await c.delete(k); }
}
const timeout = (p, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('slow')), ms); p.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); no(e); }); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return; const u = new URL(req.url); if (!mine(u)) return;
  if (req.mode === 'navigate' || u.pathname === '/hotel/' || u.pathname === '/hotel/index.html') {
    e.respondWith((async () => {
      const c = await caches.open(SHELL), key = self.location.origin + '/hotel/index.html';
      try { const r = await timeout(fetch(req), 4000); if (r.ok && r.headers.get('content-type') && /html/.test(r.headers.get('content-type'))) { const copy = r.clone(); e.waitUntil(copy.text().then(async html => { await c.put(key, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })); await keepFilesOf(html); })); } return r; }
      catch (err) { const k = await c.match(key); if (k) return k; throw err; }
    })());
    return;
  }
  if (!FILE.test(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(SHELL), k = await c.match(req, { ignoreVary: true }); if (k && u.search) return k;   // a ?v= file: kept copy first
    try { const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; } catch (err) { if (k) return k; throw err; }
  })());
});
// the first visit: keep the start page and its files right away, so the very next time without internet still opens
self.addEventListener('install', e => e.waitUntil((async () => { try { const r = await fetch('/hotel/', { cache: 'reload' }); if (!r.ok) return; const html = await r.text(), c = await caches.open(SHELL); await c.put(self.location.origin + '/hotel/index.html', new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })); await keepFilesOf(html); } catch (err) { /* online next time */ } })()));
