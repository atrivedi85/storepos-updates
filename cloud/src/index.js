// Store POS Cloud Sync relay.
// Every store has one "Hub" (a Durable Object). The store PC connects as the host; home PCs and tablets
// connect as clients. Everything they send each other is encrypted on the registers with a key this server
// never sees — the server only passes sealed messages along, and keeps them for the store PC while it is off.
import { portalPage } from './hotel-unifi.js';
import { DurableObject } from 'cloudflare:workers';
import { checkLicense, looksShort } from './poscode.js';
export { Ledger } from './ledger.js';
export { Hotel } from './hotel.js';
export { NesRoom } from './nes.js';
import { nesRoute } from './nes.js';
export { NesShelf } from './nes-shelf.js';
import { shelfRoute } from './nes-shelf.js';
import { renderBookPage, BOOK_HEADERS } from './hotel-book.js';
import { gather as gatherOverview } from './hotel-overview.js';
import { workerIo, pollFeed, handleWebhook } from './hotel-channex-hub.js';
import { configure as chxConfigure } from './hotel-ota-channex.js';
import { houseRoute } from './house.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', ...CORS } });
const ID = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_INBOX = 20000;
async function sha(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }


/* ---------- Store POS for Windows download: only for people who have a Store POS license key (the "owner code") ---------- */
const POS_EXE = 'https://github.com/atrivedi85/storepos-updates/releases/download/pos-windows-latest/StorePOS-Setup.exe';
const POS_INFO = 'https://github.com/atrivedi85/storepos-updates/releases/download/pos-windows-latest/pos-windows.json';
export { checkLicense };
async function posDownload(req, env) {
  let code = '';
  try { const f = await req.formData(); code = String(f.get('code') || ''); } catch (e) { /* no form */ }
  if (looksShort(code)) {   // a short code (TRV-XXXX-XXXX): the account server swaps it for the license key
    const r = await env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request(new URL('/api/poscode/redeem', req.url), { method: 'POST', headers: { 'content-type': 'application/json', 'x-ld': '1', 'cf-connecting-ip': req.headers.get('cf-connecting-ip') || '?' }, body: JSON.stringify({ code }) }));
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.key) return Response.redirect(new URL('/download?err=' + encodeURIComponent(d.error || 'That code is not right. Check it and try again.'), req.url).toString(), 303);
    code = d.key;
  }
  const lic = await checkLicense(code);
  if (!lic.ok) return Response.redirect(new URL('/download?err=' + encodeURIComponent(lic.error), req.url).toString(), 303);
  const r = await fetch(POS_EXE, { redirect: 'follow' });
  if (!r.ok) return Response.redirect(new URL('/download?err=' + encodeURIComponent('The download is being updated. Try again in a few minutes.'), req.url).toString(), 303);
  const h = new Headers({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="StorePOS-Setup.exe"', 'Cache-Control': 'no-store' });
  if (r.headers.get('content-length')) h.set('Content-Length', r.headers.get('content-length'));
  return new Response(r.body, { status: 200, headers: h });
}
async function posInfo() {
  try {
    const r = await fetch(POS_INFO, { redirect: 'follow', headers: { 'User-Agent': 'trivedipos.com', 'Accept': 'application/octet-stream' }, cf: { cacheTtl: 300 } });
    const t = (await r.text()).replace(/^\uFEFF/, '').trim();
    if (r.ok && t.startsWith('{')) { const j = JSON.parse(t); return J({ version: j.version, bytes: j.bytes }); }
    return J({ version: null, status: r.status });
  } catch (e) { return J({ version: null, error: String(e && e.message || e) }); }
  return J({ version: null });
}

// Hotel Desk for Android: the signed app is built by .github/workflows/android-hotel.yml and kept in this GitHub release. Staff download it from trivedipos.com/hotel/app.
const HOTELDESK_REL = 'https://github.com/atrivedi85/storepos-updates/releases/download/hoteldesk-android-latest/';
async function hotelAppApk() {
  let r = null;
  try { r = await fetch(HOTELDESK_REL + 'HotelDesk.apk', { redirect: 'follow', headers: { 'user-agent': 'trivedipos.com' } }); } catch (e) { r = null; }
  if (!r || !r.ok || !r.body) return new Response('The Hotel Desk app is not available right now. Please try again later.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  const h = { 'content-type': 'application/vnd.android.package-archive', 'content-disposition': 'attachment; filename="HotelDesk.apk"', 'cache-control': 'no-store' };
  const len = r.headers.get('content-length'); if (len) h['content-length'] = len;
  return new Response(r.body, { headers: h });
}
// Restaurant Desk (trivedipos.com/restaurant/download): the Windows program for signed-in people who have it turned on (rest.js decides), the tablet app
// for anyone (it does nothing without the restaurant PC). Both are built by GitHub Actions into releases and streamed from here.
const RESTAURANT_REL = 'https://github.com/atrivedi85/storepos-updates/releases/download/';
const REST_FILES = { windows: ['restaurant-windows-latest/', 'RestaurantDesk-Setup.exe', 'application/octet-stream', 'restaurant-windows.json'], tablet: ['restaurant-tablet-latest/', 'RestaurantDesk-tablet.apk', 'application/vnd.android.package-archive', 'restaurant-tablet.json'] };
async function restaurantDownload(req, env, kind) {
  if (req.method !== 'GET') return J({ error: 'Not allowed' }, 405);
  const back = msg => new Response(null, { status: 303, headers: { Location: new URL('/restaurant/download?err=' + encodeURIComponent(msg), req.url).toString(), 'Cache-Control': 'no-store' } });
  if (kind === 'windows') {
    let r = null, d = {};
    try { r = await env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request(new URL('/api/rest/may-download', req.url), { headers: { cookie: req.headers.get('cookie') || '' } })); d = await r.json(); } catch (e) { r = null; }
    if (!r || r.status >= 500) return back('The account server did not answer. Try again in a minute.');
    if (r.status === 401) return back('Sign in with your Trivedi account first, then press Download again.');
    if (!r.ok || d.ok !== true) return back(d.error || 'Restaurant Desk is not turned on for your account yet.');
  }
  const [rel, name, type] = REST_FILES[kind]; let f = null;
  try { f = await fetch(RESTAURANT_REL + rel + name, { redirect: 'follow', headers: { 'user-agent': 'trivedipos.com' } }); } catch (e) { f = null; }
  if (!f || !f.ok || !f.body) return back('The download is being updated. Try again in a few minutes.');
  const h = { 'content-type': type, 'content-disposition': 'attachment; filename="' + name + '"', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  const len = f.headers.get('content-length'); if (len) h['content-length'] = len;
  return new Response(f.body, { headers: h });
}
async function restaurantInfo() {
  const one = async kind => {
    try {
      const r = await fetch(RESTAURANT_REL + REST_FILES[kind][0] + REST_FILES[kind][3], { redirect: 'follow', headers: { 'user-agent': 'trivedipos.com' }, cf: { cacheTtl: 300 } });
      const j = r.ok ? JSON.parse((await r.text()).replace(/^\uFEFF/, '')) : null;
      return j && j.version ? { version: String(j.version), bytes: Number(j.bytes) || 0 } : null;
    } catch (e) { return null; }
  };
  const [windows, tablet] = await Promise.all([one('windows'), one('tablet')]);
  return new Response(JSON.stringify({ windows, tablet }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
async function hotelAppInfo() {
  let r = null;
  try { r = await fetch(HOTELDESK_REL + 'hoteldesk-android-build.json', { redirect: 'follow', headers: { 'user-agent': 'trivedipos.com' } }); } catch (e) { r = null; }
  let j = null; try { j = r && r.ok ? await r.json() : null; } catch (e) { j = null; }
  if (!j || !j.version) return new Response(JSON.stringify({ error: 'none' }), { status: 404, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  return new Response(JSON.stringify({ version: String(j.version), build: j.build || 0, url: 'https://trivedipos.com/hotel/app' }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

// Hotel Desk Card Helper (Windows program for the front-desk PC): built by .github/workflows/hotel-cardhelper.yml into the release hotel-cardhelper-latest. Streamed from trivedipos.com/hotel/cardhelper.
const CARDHELPER_REL = 'https://github.com/atrivedi85/storepos-updates/releases/download/hotel-cardhelper-latest/';
const CARDHELPER_FILES = { exe: ['HotelDeskCardHelper.exe', 'application/vnd.microsoft.portable-executable'], zip: ['HotelDeskCardHelper-node.zip', 'application/zip'] };
async function cardHelperFile(kind) {
  const [name, type] = CARDHELPER_FILES[kind] || CARDHELPER_FILES.exe; let r = null;
  try { r = await fetch(CARDHELPER_REL + name, { redirect: 'follow', headers: { 'user-agent': 'trivedipos.com' } }); } catch (e) { r = null; }
  if (!r || !r.ok || !r.body) return new Response('The Card Helper is not available right now. Please try again later.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  const h = { 'content-type': type, 'content-disposition': 'attachment; filename="' + name + '"', 'cache-control': 'no-store' };
  const len = r.headers.get('content-length'); if (len) h['content-length'] = len;
  return new Response(r.body, { headers: h });
}
async function cardHelperInfo() {
  let r = null; try { r = await fetch(CARDHELPER_REL + 'hotel-cardhelper-build.json', { redirect: 'follow', headers: { 'user-agent': 'trivedipos.com' } }); } catch (e) { r = null; }
  let j = null; try { j = r && r.ok ? await r.json() : null; } catch (e) { j = null; }
  if (!j || !j.version) return new Response(JSON.stringify({ error: 'none' }), { status: 404, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  return new Response(JSON.stringify({ version: String(j.version), build: j.build || 0, url: 'https://trivedipos.com/hotel/cardhelper' }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
// The helper's own door (no sign-in; the hotel's object checks the pairing code or the device token): /hotel/cardhelper/pair and /hotel/cardhelper/ws?hotel=<id>&token=...
async function cardHelperDoor(req, env, url, hotelId) {
  if (!/^[a-f0-9]{18}$/.test(hotelId || '')) return new Response(JSON.stringify({ error: 'Not found.' }), { status: 404, headers: { 'content-type': 'application/json' } });
  const hotel = await hotelLookup(env, url.origin, { id: hotelId }); if (!hotel) return new Response(JSON.stringify({ error: 'That hotel is not available.' }), { status: 404, headers: { 'content-type': 'application/json' } });
  const h = new Headers({ 'x-hd-kind': 'card', 'x-hd-hotel': encodeURIComponent(JSON.stringify({ id: hotel.id, name: hotel.name, slug: hotel.slug, tz: hotel.tz })), 'Content-Type': 'application/json' });
  if (req.headers.get('Upgrade')) h.set('Upgrade', req.headers.get('Upgrade'));
  let body; if (req.method === 'POST') { body = await req.text(); if (body.length > 2000) return new Response('{"error":"Too big."}', { status: 413 }); }
  return env.HOTEL.get(env.HOTEL.idFromName('h:' + hotel.id)).fetch(new Request(req.url, { method: req.method, headers: h, body }));
}

// MD's IPTV: the owner's own copy lives in KV (prefix "iptv"; key iptv.meta = {"version","notes","size"}), uploaded by
// iptv-test-upload.yml from branch iptv-test-apk. The friend's GitHub release is only a fallback (so nothing depends on that account).
const MDIPTV_APK = 'https://github.com/dalsaniamilan-cmd/mds-iptv/releases/latest/download/MDsIPTV.apk';
async function iptvMeta(env) { try { const m = env.IPTV && await env.IPTV.get('iptv.meta'); return m ? JSON.parse(m) : null; } catch (e) { return null; } }
async function iptvKv(env, prefix, filename) {
  const n = env.IPTV ? parseInt(await env.IPTV.get(prefix + '.parts') || '0', 10) : 0;
  if (!n) return null;
  const { readable, writable } = new TransformStream();
  (async () => { for (let i = 0; i < n; i++) { const part = await env.IPTV.get(prefix + '.apk.' + i, { type: 'stream' }); if (!part) break; await part.pipeTo(writable, { preventClose: true }); } await writable.close(); })().catch(() => writable.abort());
  return new Response(readable, { headers: { 'content-type': 'application/vnd.android.package-archive', 'content-disposition': 'attachment; filename="' + filename + '"', 'cache-control': 'no-store' } });
}
async function iptvApk(env) {
  if (await iptvMeta(env)) { const own = await iptvKv(env, 'iptv', 'MDsIPTV.apk'); if (own) return own; }
  let r = null;
  try { r = await fetch(MDIPTV_APK, { redirect: 'follow', headers: { 'user-agent': 'trivedipos.com' } }); } catch (e) { r = null; }
  if (!r || !r.ok || !r.body) return new Response("MD's IPTV is not available right now. Please try again later.", { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const h = { 'content-type': 'application/vnd.android.package-archive', 'content-disposition': 'attachment; filename="MDsIPTV.apk"', 'cache-control': 'private, no-store' };
  const len = r.headers.get('content-length'); if (len) h['content-length'] = len;
  return new Response(r.body, { headers: h });
}

/* ---------- Hotel Desk, public side: the booking page (trivedipos.com/hotel/book/<slug>) and calendar links (/hotel/ical/<hotel id>/<token>.ics) ---------- */
const HOTEL_DIR = env => env.HOTEL.get(env.HOTEL.idFromName('directory'));
async function hotelLookup(env, origin, what) {   // -> the hotel (id, name, slug, tz, status) or null; only active hotels are shown to the public
  try { const r = await HOTEL_DIR(env).fetch(new Request(origin + '/hotel/api/internal/lookup?' + new URLSearchParams(what), { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } })); if (!r.ok) return null; const h = (await r.json()).hotel; return h && h.status === 'active' ? h : null; } catch (e) { return null; }
}
function hotelPub(env, req, hotel, path, search, body) {   // send one public request to that hotel's own object (fresh headers: nothing from the browser is passed on, except Origin for the same-site check)
  const h = new Headers({ 'x-hd-kind': 'pub', 'x-hd-hotel': encodeURIComponent(JSON.stringify({ id: hotel.id, name: hotel.name, slug: hotel.slug, tz: hotel.tz, ...(hotel.private ? { private: true } : {}) })), 'x-hd-ip': req.headers.get('cf-connecting-ip') || '', 'Content-Type': 'application/json' });
  if (req.headers.get('Origin')) h.set('Origin', req.headers.get('Origin'));
  return env.HOTEL.get(env.HOTEL.idFromName('h:' + hotel.id)).fetch(new Request(new URL('/hotel/api' + path + (search || ''), req.url), { method: req.method, headers: h, body: req.method === 'POST' ? body : undefined }));
}
const PAGE_MSG = (msg, status) => new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Booking</title><body style="font:16px system-ui;max-width:32em;margin:3em auto;padding:0 16px"><p>' + msg + '</p>', { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
async function hotelPublic(req, env) {
  const url = new URL(req.url), p = url.pathname.split('/').filter(Boolean);   // ['hotel','book',slug,...] or ['hotel','ical',id,'token.ics']
  if (p[1] === 'ical') {
    const m = /^([a-f0-9]{36})\.ics$/.exec(p[3] || ''); if (req.method !== 'GET' || !m || !/^[a-f0-9]{18}$/.test(p[2] || '')) return new Response('Not found', { status: 404 });
    const hotel = await hotelLookup(env, url.origin, { id: p[2] }); if (!hotel) return new Response('Not found', { status: 404 });
    const r = await hotelPub(env, req, hotel, '/pub/ical', '?token=' + m[1]); return r;
  }
  const slug = (p[2] || '').toLowerCase(); if (!/^[a-z0-9-]{3,40}$/.test(slug)) return PAGE_MSG('That booking page was not found.', 404);
  const hotel = await hotelLookup(env, url.origin, { slug }); if (!hotel) return PAGE_MSG('That booking page is not available.', 404);
  if (!p[3]) {   // the page itself: written on the server so search engines see the hotel's name, address and description
    if (req.method !== 'GET') return PAGE_MSG('Not allowed.', 405);
    const r = await hotelPub(env, req, hotel, '/pub/info', url.searchParams.get('pc') ? '?pc=1' : ''); if (!r.ok) return PAGE_MSG('Online booking is not available at this hotel right now. Please call the hotel.', 404);
    return new Response(renderBookPage(await r.json()), { status: 200, headers: BOOK_HEADERS });
  }
  if (p[3] === 'img' && p[4]) return hotelPub(env, req, hotel, '/pub/img', '?id=' + encodeURIComponent(p[4]));
  if (p[3] === 'api' && /^[a-z]{3,12}$/.test(p[4] || '')) { const r = await hotelPub(env, req, hotel, '/pub/' + p[4], url.search, req.method === 'POST' ? await req.text() : undefined); return r; }
  return PAGE_MSG('That page was not found.', 404);
}
// Every 15 minutes: each active hotel reads the calendar links it imports, then runs its own timed rules (the hotel object does the work: hotel.js, kind 'cron').
async function hotelCron(env) {
  let list = []; try { const r = await HOTEL_DIR(env).fetch(new Request('https://trivedipos.com/hotel/api/internal/hotels', { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } })); list = (await r.json()).hotels || []; } catch (e) { return; }
  try { await HOTEL_DIR(env).fetch(new Request('https://trivedipos.com/hotel/api/internal/binSweep', { method: 'POST', headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1', 'Content-Type': 'application/json' }, body: '{}' })); } catch (e) { /* Deleted hotels bin: hotels kept 180 days are erased for good; tried again at the next run */ }
  // One hotel after the other, each on its own: a hotel that fails (or is slow) never stops the rest. A hotel that is switched off is not in the list.
  for (const h of list) { try { await env.HOTEL.get(env.HOTEL.idFromName('h:' + h.id)).fetch(new Request('https://trivedipos.com/hotel/api/cron', { method: 'POST', headers: { 'x-hd-kind': 'cron', 'x-hd-hotel': encodeURIComponent(JSON.stringify(h)), 'Content-Type': 'application/json' }, body: '{}' })); } catch (e) { /* the next run tries again */ } }
}

async function kidClip(req, env, key) {
  const r = await env.ASSETS.fetch(new Request(new URL('/math/voice/' + key + '.mp3', req.url), { method: 'GET' }));
  if (r.status !== 200 || !/audio/.test(r.headers.get('content-type') || '')) return new Response('No such sound', { status: 404 });
  const all = await r.arrayBuffer(), n = all.byteLength, h = { 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=86400' };
  const send = (body, status) => new Response(req.method === 'HEAD' ? null : body, { status, headers: { ...h, 'content-length': String(body.byteLength) } });
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || ''); if (!m || !(m[1] || m[2])) return send(all, 200);
  const from = m[1] ? +m[1] : Math.max(0, n - +m[2]), to = m[1] && m[2] ? Math.min(+m[2], n - 1) : n - 1;
  if (from > to || from >= n) return new Response(null, { status: 416, headers: { ...h, 'content-range': 'bytes */' + n } });
  h['content-range'] = `bytes ${from}-${to}/${n}`; return send(all.slice(from, to + 1), 206);
}

export default {
  // The timer (wrangler.toml [triggers] crons): Hotel Desk calendar imports. Add other timed jobs here, one after the other.
  // Channex (one account for every hotel): its booking feed is read ONCE for the whole account, then each hotel does its own timed work.
  async scheduled(event, env, ctx) { ctx.waitUntil((async () => { try { await env.LEDGER.get(env.LEDGER.idFromName('main')).schedTick(); } catch (e) { /* TrivediAI scheduled tasks: the object also wakes itself */ } try { chxConfigure(env); await pollFeed(workerIo(env, 'https://trivedipos.com')); } catch (e) { /* the hotels' own work must still run */ } await hotelCron(env); })()); },
  async fetch(req, env) {
    if (req.method === 'OPTIONS' && new URL(req.url).pathname.startsWith('/api/tai/v1/')) return new Response(null, { status: 405, headers: { 'Cache-Control': 'no-store' } });   // TrivediAI for Restaurant Desk (ai-openai.js): a PC program, never a browser page, so no CORS answer at all
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const p = new URL(req.url).pathname.split('/').filter(Boolean);
    const path = new URL(req.url).pathname;
    if (path === '/dl/windows' && req.method === 'POST') return posDownload(req, env);
    if (path === '/dl/info') return posInfo();
    if (path === '/restaurant/dl/windows' || path === '/restaurant/dl/tablet') return restaurantDownload(req, env, path.slice(15));
    if (path === '/restaurant/dl/info') return restaurantInfo();
    // Restaurant Desk pages are plain files in cloud/site/restaurant (served before this Worker). Only an address with a / too many or too few lands here: the ?c= code is kept.
    { const m = /^\/restaurant\/(link|download|terms|office)(\/?)$/.exec(path), to = m && '/restaurant/' + m[1] + (m[1] === 'office' ? '/' : ''); if (m && to !== path && req.method === 'GET') return Response.redirect(new URL(to + new URL(req.url).search, req.url).toString(), 302); }
    // My House (the owner's own app): his download page and the app's own update check. See house.js.
    { const r = await houseRoute(req, env, path); if (r) return r; }
    // Retro Duo (trivedipos.com/nes): the room where two phones find each other. See nes.js.
    { const r = await nesRoute(req, env, path); if (r) return r; }
    { const r = await shelfRoute(req, env, path); if (r) return r; }   // the owner's private family game, see nes-shelf.js
    // MD's IPTV download for anyone (owner's choice, Nov 27): trivedipos.com/iptv is short enough to type in Downloader on a TV.
    if (path === '/iptv' || path === '/iptv/') return iptvApk(env);
    // Kid Quest's Gujarati clips: files in cloud/site/math/voice, asked for as /math/say/<key>.mp3 because iPhones only play sound that can be sent in parts
    { const m = /^\/math\/say\/([0-9a-f-]{1,120})\.mp3$/.exec(path); if (m && (req.method === 'GET' || req.method === 'HEAD')) return kidClip(req, env, m[1]); }
    // What the app (7.9+) reads for "Check for updates": the newest version on trivedipos.com
    if (path === '/iptv/latest.json') {
      const m = await iptvMeta(env);
      if (!m || !m.version) return new Response(JSON.stringify({ error: 'none' }), { status: 404, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({ version: String(m.version), notes: String(m.notes || ''), size: Number(m.size) || 0, url: 'https://trivedipos.com/iptv' }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    // Test build for the owner: trivedipos.com/iptv/test (KV prefix "iptv-test")
    if (path === '/iptv/test' || path === '/iptv/test/') return (await iptvKv(env, 'iptv-test', 'MDsIPTV-test.apk')) || new Response('No test build right now.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    if (path === '/download') return env.ASSETS.fetch(new Request(new URL('/download.html', req.url), { method: 'GET' })).then(r => r.status >= 300 && r.status < 400 ? env.ASSETS.fetch(new Request(new URL(r.headers.get('Location') || '/download.html', req.url), { method: 'GET' })) : r).then(r => new Response(r.body, { status: 200, headers: r.headers }));
    // Privacy (PdfStudio) and Delete account pages: same asset trick as /account (Cloudflare redirects "x.html" to "x")
    // MD's IPTV demo channel list (free open movies from the Blender Foundation and public test streams), used by the app's "Try demo"
    if (path === '/iptv/demo.m3u') { const r = await env.ASSETS.fetch(new Request(new URL('/iptv-demo.m3u', req.url), { method: 'GET' })); return new Response(r.body, { status: r.status, headers: { 'content-type': 'audio/x-mpegurl; charset=utf-8', 'cache-control': 'public, max-age=300' } }); }
    if (path === '/iptv/privacy' || path === '/iptv/privacy/') { const r = await env.ASSETS.fetch(new Request(new URL('/iptv-privacy', req.url), { method: 'GET' })); if (r.status >= 300 && r.status < 400) { const r2 = await env.ASSETS.fetch(new Request(new URL(r.headers.get('Location') || '/iptv-privacy.html', req.url), { method: 'GET' })); return new Response(r2.body, { status: 200, headers: r2.headers }); } return new Response(r.body, { status: r.status, headers: r.headers }); }
    // TrivediAI Android app (Dec 17 2026): the newest signed APK from the GitHub release made by android-trivediai.yml, and its privacy page
    if (path === '/flyfast' || path.startsWith('/flyfast/')) return Response.redirect(new URL('/', req.url).toString(), 302);   // a removed program: old bookmarks go to the home page
    if (path === '/ai/android' || path === '/ai/android/') return Response.redirect('https://github.com/atrivedi85/storepos-updates/releases/download/trivediai-android-latest/TrivediAI.apk', 302);
    if (path === '/ai/privacy' || path === '/ai/privacy/') { const r = await env.ASSETS.fetch(new Request(new URL('/ai-privacy', req.url), { method: 'GET' })); if (r.status >= 300 && r.status < 400) { const r2 = await env.ASSETS.fetch(new Request(new URL(r.headers.get('Location') || '/ai-privacy.html', req.url), { method: 'GET' })); return new Response(r2.body, { status: 200, headers: r2.headers }); } return r; }
    if (path === '/pdfstudio-privacy' || path === '/posoffice-privacy' || path === '/trivedi-privacy' || path === '/delete-account') {
      const r = await env.ASSETS.fetch(new Request(new URL(path, req.url), { method: 'GET' }));
      if (r.status >= 300 && r.status < 400) { const r2 = await env.ASSETS.fetch(new Request(new URL(r.headers.get('Location') || path + '.html', req.url), { method: 'GET' })); return new Response(r2.body, { status: 200, headers: r2.headers }); }
      return r;
    }
    // My account page (trivedipos.com/account): same asset trick as /download (Cloudflare redirects "account.html" to "account")
    if (path === '/account' || path === '/account/') {
      const r = await env.ASSETS.fetch(new Request(new URL('/account', req.url), { method: 'GET' }));
      if (r.status >= 300 && r.status < 400) { const r2 = await env.ASSETS.fetch(new Request(new URL(r.headers.get('Location') || '/account.html', req.url), { method: 'GET' })); return new Response(r2.body, { status: 200, headers: r2.headers }); }
      return r;
    }
    // The one Trivedi account sign-in: /signin and /signup (the page is ledger/app/login.html). The old Ledger Desk address /books/login serves the
    // same page and login.js then shows /signin in the address bar, so bookmarks, installed apps and links already e-mailed keep working.
    if (path === '/signin' || path === '/signin/' || path === '/signup' || path === '/signup/') {
      const r = await env.ASSETS.fetch(new Request(new URL('/books/login', req.url), { method: 'GET' }));
      if (r.status >= 300 && r.status < 400) { const r2 = await env.ASSETS.fetch(new Request(new URL(r.headers.get('Location') || '/books/login.html', req.url), { method: 'GET' })); return new Response(r2.body, { status: 200, headers: r2.headers }); }
      return new Response(r.body, { status: r.status, headers: r.headers });
    }
    // Ledger Desk (trivedipos.com/books): its sign-in pages and its server
    if (path === '/books/login' || path === '/books/invite') {
      // Serve the sign-in page at the address the person opened (an invite keeps its ?code=…). Cloudflare's assets
      // redirect "login.html" to "login", so ask for "/books/login" and never pass a redirect on to the browser.
      const r = await env.ASSETS.fetch(new Request(new URL('/books/login', req.url), { method: 'GET' }));
      if (r.status >= 300 && r.status < 400) { const r2 = await env.ASSETS.fetch(new Request(new URL(r.headers.get('Location') || '/books/login.html', req.url), { method: 'GET' })); return new Response(r2.body, { status: 200, headers: r2.headers }); }
      return r;
    }
    if (path === '/hotel/privacy' || path === '/hotel/privacy/') { const r = await env.ASSETS.fetch(new Request(new URL('/hotel-privacy', req.url), { method: 'GET' })); if (r.status >= 300 && r.status < 400) { const r2 = await env.ASSETS.fetch(new Request(new URL(r.headers.get('Location') || '/hotel-privacy.html', req.url), { method: 'GET' })); return new Response(r2.body, { status: 200, headers: r2.headers }); } return new Response(r.body, { status: r.status, headers: r.headers }); }
    if (path === '/hotel/app' || path === '/hotel/app/') return hotelAppApk();
    if (path === '/hotel/app/latest.json') return hotelAppInfo();
    if (path === '/hotel/cardhelper' || path === '/hotel/cardhelper/') return cardHelperFile('exe');
    if (path === '/hotel/cardhelper/node') return cardHelperFile('zip');
    if (path === '/hotel/cardhelper/latest.json') return cardHelperInfo();
    if (path === '/hotel/cardhelper/pair' && req.method === 'POST') { let b = {}; const t = await req.text(); try { b = JSON.parse(t || '{}'); } catch (e) { return J({ error: 'Bad request.' }, 400); } const code = String(b.code || '').trim().toLowerCase(); return cardHelperDoor(new Request(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify({ code, name: b.name }) }), env, new URL(req.url), code.slice(0, 18)); }
    if (path === '/hotel/cardhelper/ws') { const tok = new URL(req.url).searchParams.get('token') || ''; return cardHelperDoor(req, env, new URL(req.url), tok.slice(0, 18)); }
    // Hotel Desk (trivedipos.com/hotel). Sign-in, logins and the master account go to the "directory" object; everything else
    // goes to the signed-in person's own hotel. Only the website owner (signed in to Ledger Desk as the owner) may make the master account.
    if (path.startsWith('/hotel/wifiauth/')) {   // UniFi External Authorization: UniFi's sign-in page sends the guest's room number + last name here (JSON, form or query)
      // several hotels on one Wi-Fi (Evansville + North): /hotel/wifiauth/<slug>+<slug>; each is asked in turn and the first that knows the guest answers
      const url = new URL(req.url), slugs = decodeURIComponent(path.slice(16)).toLowerCase().replace(/\/+$/, '').split(/[+ ,]/).filter(Boolean);
      if (!slugs.length || slugs.length > 5 || slugs.some(x => !/^[a-z0-9-]{3,40}$/.test(x))) return new Response('Not found', { status: 404 });
      let obj = Object.fromEntries(url.searchParams); if (req.method === 'POST') { const t = await req.text(); let j = null; try { j = JSON.parse(t); } catch (e) { j = Object.fromEntries(new URLSearchParams(t)); } obj = { ...obj, ...(j && typeof j === 'object' ? j : {}) }; }
      let last = null;
      for (const slug of slugs) { const hotel = await hotelLookup(env, url.origin, { slug }); if (!hotel) continue; const r = await hotelPub(env, new Request(req.url, { method: 'POST', headers: req.headers }), hotel, '/pub/wifiauth', '', JSON.stringify(obj)); if (r.status === 200) return r; last = r; }
      return last || new Response(JSON.stringify({ approved: false, success: false, message: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
    }
    if (path.startsWith('/hotel/wifi/')) {   // the hotel Wi-Fi sign-in page (UniFi external portal): /hotel/wifi/<slug> or <slug>+<slug> for hotels that share one network
      const sl = decodeURIComponent(path.slice(12)).toLowerCase().replace(/\/+$/, '').split(/[+ ,]/).filter(Boolean);
      if (!sl.length || sl.length > 5 || sl.some(x => !/^[a-z0-9-]{3,40}$/.test(x))) return new Response('Not found', { status: 404 });
      return new Response(portalPage(sl), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
    }
    if (path === '/hotel/channex/webhook') {   // Channex calls this when a booking or a guest message arrives (hotel-channex-hub.js). Not signed in: the secret or Channex's signature is checked instead.
      if (req.method !== 'POST') return new Response(null, { status: 405 });
      chxConfigure(env); const raw = await req.text(); if (raw.length > 2e6) return new Response(null, { status: 413 });
      const r = await handleWebhook(workerIo(env, new URL(req.url).origin), raw, req.headers);
      return new Response(r.status === 401 ? null : JSON.stringify(r.json), { status: r.status, headers: r.status === 401 ? {} : { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    if (path.startsWith('/hotel/book/') || path.startsWith('/hotel/ical/')) return hotelPublic(req, env);
    if (path.startsWith('/hotel/api/')) {
      const sub = path.slice(10), h = new Headers(req.headers); for (const k of [...h.keys()]) if (k.toLowerCase().startsWith('x-hd-')) h.delete(k);
      const dir = env.HOTEL.get(env.HOTEL.idFromName('directory'));
      if ((sub === '/auth/sso' || sub === '/auth/own') && req.method === 'POST') {   // /auth/own: "Set up your hotel" (who may is asked of Ledger Desk every time, never taken from the browser)   // Hotel Desk opened by someone signed in with their Trivedi account (one account, Dec 2026)
        let me = null; try { const r = await env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request(new URL('/api/me', req.url), { headers: { cookie: req.headers.get('cookie') || '' } })); if (r.ok) me = await r.json(); } catch (e) { /* not signed in */ }
        if (!me) return J({ error: 'Sign in first.' }, 401);
        if (!me.apps || !me.apps.hotel) return J({ error: 'Hotel Desk is turned off for this Trivedi account. Ask the owner to turn it on.' }, 403);
        const email = String(me.email || (String(me.username).includes('@') ? me.username : '')).trim().toLowerCase();
        if (!email) return J({ error: 'Your Trivedi account has no e-mail address yet.' }, 403);
        h.set('x-hd-kind', 'dir'); h.set('x-hd-sso', email);
        // for a private hotel: did this account prove the address itself, and which account is it (hotel-dir.js /auth/sso)
        if (String(me.emailProved || '') === email) h.set('x-hd-sso-proved', '1'); h.set('x-hd-sso-id', encodeURIComponent(String(me.username || '') + '|' + String(me.created || '')));
        if (me.canAddHotel) { h.set('x-hd-own', '1'); h.set('x-hd-sso-name', encodeURIComponent(String(me.name || ''))); }
        return dir.fetch(new Request(req, { headers: h }));
      }
      if (sub === '/auth/join' && req.method === 'POST') {   // a Hotel Desk login gets a Trivedi account with the same e-mail and password (made in the browser)
        const w = await dir.fetch(new Request(new URL('/hotel/api/auth/whoami', req.url), { headers: { cookie: req.headers.get('cookie') || '', 'x-hd-kind': 'dir' } }));
        if (!w.ok) return J({ error: 'Sign in first.' }, 401);
        const who = await w.json(), email = String((who.user && who.user.email) || '').toLowerCase();
        if (who.user && (who.user.master || who.user.role === 'owner')) return J({ ok: true, skipped: 'owner' });   // owners often already have a Trivedi account under another name: they move it to this e-mail themselves (Ledger Desk > "Sign in with your email")
        return env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request(new URL('/api/hotel-join', req.url), { method: 'POST', headers: { 'content-type': 'application/json', 'x-ld': '1', 'x-tp-hotel-email': email, 'x-tp-hotel-name': encodeURIComponent((who.user && who.user.name) || '') }, body: await req.text() }));
      }
      if ((sub === '/auth/login' || sub === '/auth/reset' || sub === '/auth/recover') && req.method === 'POST') {   // the owner's Hotel Desk switch (Ledger Desk > Logins) also stops Hotel Desk's own sign-in
        const body = await req.text(); h.set('x-hd-kind', 'dir');
        const r = await dir.fetch(new Request(req.url, { method: 'POST', headers: h, body }));
        if (!r.ok) return r;
        let email = ''; try { email = String(JSON.parse(body).email || '').trim().toLowerCase(); } catch (e) { /* none */ }
        if (sub === '/auth/reset') { try { const w = await dir.fetch(new Request(new URL('/hotel/api/auth/whoami', req.url), { headers: { cookie: (r.headers.get('set-cookie') || '').split(';')[0], 'x-hd-kind': 'dir' } })); if (w.ok) email = String(((await w.json()).user || {}).email || '').toLowerCase(); } catch (e) { /* keep going */ } }
        if (email) { try { const a = await env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request(new URL('/api/hotel-allowed', req.url), { method: 'POST', headers: { 'content-type': 'application/json', 'x-ld': '1', 'x-tp-hotel-email': email }, body: '{}' })); if (a.ok && (await a.json()).allowed === false) return J({ error: 'Hotel Desk is turned off for ' + email + '. Ask the owner to turn it on.' }, 403); } catch (e) { /* Ledger Desk unreachable: don't lock the front desk out */ } }
        return r;
      }
      // Setup help (private hotels): the master's set-up chat for a hotel he has NOT opened. The directory says yes or no for every request,
      // and the hotel object gets it as kind 'setup', which allows the set-up chat and nothing else (hotel-setupvisit.js).
      const sv = /^\/setupvisit\/([a-f0-9]{1,40})(\/.*)$/.exec(sub);
      if (sv) {
        const w = await dir.fetch(new Request(new URL('/hotel/api/master/setupVisit?hotel=' + sv[1], req.url), { headers: { cookie: req.headers.get('cookie') || '', 'x-hd-kind': 'dir' } }));
        if (!w.ok) return w;
        const who = await w.json(); h.set('x-hd-kind', 'setup'); h.set('x-hd-who', encodeURIComponent(JSON.stringify(who)));
        return env.HOTEL.get(env.HOTEL.idFromName('h:' + who.hotel.id)).fetch(new Request(new URL('/hotel/api' + sv[2] + new URL(req.url).search, req.url), new Request(req, { headers: h })));
      }
      if (/^\/(auth|master|account)\//.test(sub)) {
        if (sub === '/master/setup' || sub === '/auth/setup-needed') {
          try { const r = await env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request(new URL('/api/me', req.url), { headers: { cookie: req.headers.get('cookie') || '' } })); if (r.ok && (await r.json()).admin === true) h.set('x-hd-owner', '1'); } catch (e) { /* not the owner */ }
        }
        h.set('x-hd-kind', 'dir'); return dir.fetch(new Request(req, { headers: h }));
      }
      if (sub === '/overview' && req.method === 'GET') {   // Owner view across hotels + Android widget (hotel-overview.js): asks each hotel this login may open, read-only
        const lr = await dir.fetch(new Request(new URL('/hotel/api/auth/overview', req.url), { headers: { cookie: req.headers.get('cookie') || '', 'x-hd-kind': 'dir', 'x-hd-internal': '1' } }));
        if (!lr.ok) return lr; const q = new URL(req.url).searchParams, lite = q.get('lite') === '1';
        try {
          const out = await gatherOverview((await lr.json()).list, async who => { const hh = new Headers({ 'x-hd-who': encodeURIComponent(JSON.stringify(who)), 'Content-Type': 'application/json' }); const r = await env.HOTEL.get(env.HOTEL.idFromName('h:' + who.hotel.id)).fetch(new Request(new URL('/hotel/api/overview/one' + (lite ? '?lite=1' : ''), req.url), { method: 'GET', headers: hh })); return { status: r.status, json: await r.json() }; }, { ids: (q.get('hotels') || '').split(',').map(x => x.trim()).filter(Boolean), lite });
          return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
        } catch (e) { return J({ error: e.code ? e.message : 'Something went wrong on the server.' }, e.code || 500); }
      }
      const w = await dir.fetch(new Request(new URL('/hotel/api/auth/whoami', req.url), { headers: { cookie: req.headers.get('cookie') || '', 'x-hd-kind': 'dir' } }));
      if (!w.ok) return w;
      const who = await w.json(); if (!who.hotel) return J({ error: 'Open a hotel first.' }, 400);
      h.set('x-hd-who', encodeURIComponent(JSON.stringify(who)));
      const hr = await env.HOTEL.get(env.HOTEL.idFromName('h:' + who.hotel.id)).fetch(new Request(req, { headers: h }));
      const renew = w.headers.get('set-cookie');   // stay signed in: the directory renewed this Hotel Desk session today, so the browser's cookie is re-sent
      if (renew && hr.status !== 101 && !hr.headers.get('set-cookie')) { const rr = new Response(hr.body, hr); rr.headers.append('Set-Cookie', renew); return rr; }
      return hr;
    }
    if (path.startsWith('/api/pos/internal')) return J({ error: 'Not found' }, 404);   // only the relay and Ledger Desk talk to each other here
    if (path === '/api/my-access' && req.method === 'GET') return myAccess(req, env);   // My account page: what the signed-in person can open (Ledger Desk + Store POS from Ledger Desk's object, hotels from the Hotel Desk directory)
    if (path.startsWith('/api/')) { if (req.headers.has('x-tp-hotel-email') || req.headers.has('x-tp-hotel-name')) { const hh = new Headers(req.headers); hh.delete('x-tp-hotel-email'); hh.delete('x-tp-hotel-name'); req = new Request(req, { headers: hh }); } return env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(req); }   // x-tp-hotel-* is only ever set by /hotel/api/auth/join above
    // Safety net: PdfStudio normally answers /pdfstudio itself (its own route). If Cloudflare ever sends it here instead, pass it on.
    if (p[0] === 'pdfstudio' && env.PDFSTUDIO) {
      try { return await env.PDFSTUDIO.fetch(req); }
      catch (e) { return new Response('PdfStudio is restarting. Please refresh in a few seconds.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '3', 'Cache-Control': 'no-store' } }); }
    }
    if (p[0] !== 'v1') return J({ app: 'storepos-sync', v: 1 });
    if (p[1] === 'store' && ID.test(p[2] || '') && p[3] === 'ws') {
      // A web browser signed in with a Trivedi account must have a valid session AND be a current member of this store.
      // Whatever the browser sends in x-acct-* is thrown away; only what Ledger Desk says is passed on to the relay.
      const h = new Headers(req.headers); for (const k of [...h.keys()]) if (k.toLowerCase().startsWith('x-acct-')) h.delete(k);
      if (new URL(req.url).searchParams.get('mode') === 'acct') {
        let a = null;
        try { const r = await env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request(new URL('/api/pos/authz?store=' + p[2], req.url), { headers: { cookie: req.headers.get('cookie') || '' } })); a = r.ok ? await r.json() : null; } catch (e) { a = null; }
        if (!a || !a.ok) return J({ error: 'Sign in with your Trivedi account again, or ask the store owner to add you.' }, 403);
        h.set('x-acct-user', a.user); h.set('x-acct-role', a.role); h.set('x-acct-sid', a.sid);
      }
      return env.HUB.get(env.HUB.idFromName('store:' + p[2])).fetch(new Request(req, { headers: h }));
    }
    if (p[1] === 'pair' && ID.test(p[2] || '')) return env.HUB.get(env.HUB.idFromName('pair:' + p[2])).fetch(req);
    return J({ error: 'Not found' }, 404);
  }
};

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY AUTOINCREMENT, msg TEXT NOT NULL, ts INTEGER)');
  }
  meta(k) { const r = this.sql.exec('SELECT v FROM meta WHERE k=?', k).toArray(); return r.length ? r[0].v : null; }
  setMeta(k, v) { this.sql.exec('INSERT OR REPLACE INTO meta(k,v) VALUES(?,?)', k, String(v)); }
  hostOn() { return this.ctx.getWebSockets('host').length > 0; }

  async fetch(req) {
    const u = new URL(req.url); const p = u.pathname.split('/').filter(Boolean);
    if (p[1] === 'pair') {   // short-lived sealed pairing offer (locked with the pairing code, which never reaches us)
      if (req.method === 'PUT') {
        const t = await req.text(); if (t.length > 6000) return J({ error: 'Too big' }, 413);
        const until = Date.now() + 15 * 60000; this.setMeta('blob', t); this.setMeta('until', until); this.setMeta('tries', 0);
        await this.ctx.storage.setAlarm(until); return J({ ok: true });
      }
      if (req.method === 'GET') {
        const b = this.meta('blob'), until = Number(this.meta('until') || 0), tries = Number(this.meta('tries') || 0);
        if (!b || Date.now() > until || tries >= 20) return J({ error: 'That code is wrong or expired. Make a new one at the store PC.' }, 404);
        this.setMeta('tries', tries + 1); return J({ blob: b });
      }
      if (req.method === 'DELETE') { this.sql.exec('DELETE FROM meta'); return J({ ok: true }); }
      return J({ error: 'Not allowed' }, 405);
    }
    if (p[1] === 'store' && p[3] === 'internal') {   // from Ledger Desk only (the website's front door never forwards this path)
      if (p[4] === 'kick') { for (const w of this.ctx.getWebSockets('u:' + (u.searchParams.get('user') || '-'))) { try { w.close(4003, 'Your access to this store was changed. Sign in again.'); } catch (e) { /* gone */ } } return J({ ok: true }); }
      if (p[4] === 'verify') { const a = u.searchParams.get('auth') || ''; return J({ ok: /^[a-f0-9]{64}$/.test(a) && !!this.meta('auth') && this.meta('auth') === await sha(a) }); }
      return J({ error: 'Not found' }, 404);
    }
    if (p[1] === 'store' && p[3] === 'ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return J({ error: 'WebSocket expected' }, 426);
      const role = u.searchParams.get('role'), auth = u.searchParams.get('auth') || '', cid = u.searchParams.get('cid') || '';
      if (!/^[a-f0-9]{64}$/.test(auth)) return J({ error: 'Not allowed' }, 401);
      const h = await sha(auth), known = this.meta('auth');
      if (!known) { if (role !== 'host') return J({ error: 'This store has not turned on Cloud Sync at the store PC yet.' }, 404); this.setMeta('auth', h); }
      else if (known !== h) return J({ error: 'Not allowed' }, 403);
      const [client, server] = Object.values(new WebSocketPair());
      const acctUser = req.headers.get('x-acct-user') || '';
      if (u.searchParams.get('mode') === 'acct' && (role !== 'client' || !acctUser)) return J({ error: 'Not allowed' }, 403);
      if (role === 'host') {
        for (const w of this.ctx.getWebSockets('host')) { try { w.close(4000, 'Another store PC connected'); } catch (e) { /* gone */ } }
        this.ctx.acceptWebSocket(server, ['host']);
      } else {
        if (!/^[A-Za-z0-9_-]{6,64}$/.test(cid)) return J({ error: 'Bad device id' }, 400);
        for (const w of this.ctx.getWebSockets('c:' + cid)) { try { w.close(4000, 'Replaced'); } catch (e) { /* gone */ } }
        this.ctx.acceptWebSocket(server, acctUser ? ['client', 'c:' + cid, 'u:' + acctUser] : ['client', 'c:' + cid]);
        if (acctUser) server.serializeAttachment({ s: p[2], u: acctUser, r: req.headers.get('x-acct-role') || '', sid: req.headers.get('x-acct-sid') || '', chk: Date.now() });
      }
      return new Response(null, { status: 101, webSocket: client });
    }
    return J({ error: 'Not found' }, 404);
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string') return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const tags = this.ctx.getTags(ws);
    if (tags.includes('host')) {
      if (m.t === 'hello') {   // store PC came online: hand over everything that waited for it
        ws.send(JSON.stringify({ t: 'welcome', waiting: this.sql.exec('SELECT COUNT(*) n FROM inbox').one().n }));
        for (const r of this.sql.exec('SELECT id, msg FROM inbox ORDER BY id').toArray()) { const q = JSON.parse(r.msg); q.qid = r.id; ws.send(JSON.stringify(q)); }
        const s = JSON.stringify({ t: 'bump', host: true }); for (const w of this.ctx.getWebSockets('client')) { try { w.send(s); } catch (e) { /* gone */ } }
      } else if (m.t === 'res') { for (const w of this.ctx.getWebSockets('c:' + m.to)) { try { w.send(raw); } catch (e) { /* gone */ } } }
      else if (m.t === 'ack') { this.sql.exec('DELETE FROM inbox WHERE id=?', Number(m.qid) || 0); }
      else if (m.t === 'bump') { const s = JSON.stringify({ t: 'bump', host: true }); for (const w of this.ctx.getWebSockets('client')) { try { w.send(s); } catch (e) { /* gone */ } } }
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' }));
      return;
    }
    const cid = (tags.find(t => t.startsWith('c:')) || '').slice(2);
    const att = ws.deserializeAttachment();
    if (att && att.u) {   // signed-in browser: check now and then that the account and membership are still good, and tell the store PC who this is
      if (Date.now() - att.chk > 60000) {
        let ok = null; try { const r = await this.env.LEDGER.get(this.env.LEDGER.idFromName('main')).fetch(new Request('https://ledger/api/pos/internal/check?store=' + att.s + '&user=' + encodeURIComponent(att.u) + '&sid=' + att.sid)); ok = await r.json(); } catch (e) { ok = { ok: true }; }   // if Ledger Desk can't be reached, don't cut people off by mistake
        if (!ok.ok) { try { ws.close(4003, 'Your access to this store was removed. Sign in again.'); } catch (e) { /* gone */ } return; }
        if (ok.role) att.r = ok.role; att.chk = Date.now(); ws.serializeAttachment(att);
      }
    }
    if (m.t === 'ping') { ws.send(JSON.stringify({ t: 'pong', host: this.hostOn() })); return; }
    if (m.t !== 'req') return;
    m.from = cid; delete m.qid; delete m.acct;
    if (att && att.u) m.acct = { u: att.u, r: att.r };

    const last = !m.parts || m.part === m.parts - 1;
    const host = this.ctx.getWebSockets('host')[0];
    if (host) { try { host.send(JSON.stringify(m)); return; } catch (e) { /* fall through */ } }
    if (m.q && this.sql.exec('SELECT COUNT(*) n FROM inbox').one().n < MAX_INBOX) {   // keep changes until the store PC is back
      this.sql.exec('INSERT INTO inbox(msg, ts) VALUES(?,?)', JSON.stringify(m), Date.now());
      if (last) ws.send(JSON.stringify({ t: 'res', id: m.id, queued: true }));
      return;
    }
    if (last) ws.send(JSON.stringify({ t: 'res', id: m.id, offline: true }));
  }
  async webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch (e) { /* closed */ } }
  async alarm() { if (Number(this.meta('until') || 0) <= Date.now()) this.sql.exec('DELETE FROM meta'); }
}

// One read-only answer for trivedipos.com/account: the apps and places this Trivedi account can open. One call to Ledger Desk (it knows the account, its
// companies and its stores) and one to the Hotel Desk directory (hotels for the account's e-mail). If one side fails the other is still returned, with a note.
async function myAccess(req, env) {
  const hdr = { 'content-type': 'application/json', 'cache-control': 'no-store' }, out = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: hdr });
  let r;
  try { r = await env.LEDGER.get(env.LEDGER.idFromName('main')).fetch(new Request(new URL('/api/my-access', req.url), { headers: { cookie: req.headers.get('cookie') || '', 'x-ld': '1' } })); }
  catch (e) { return out({ error: 'The account server did not answer. Try again in a minute.' }, 503); }
  if (r.status === 401) return out({ error: 'Please sign in again.' }, 401);
  let a; try { a = r.ok ? await r.json() : null; } catch (e) { a = null; }
  if (!a) return out({ error: 'The account server did not answer. Try again in a minute.' }, 503);
  const notes = [];
  if (a.companiesError) notes.push('Ledger Desk companies could not be read just now.');
  if (a.storesError) notes.push('Store POS stores could not be read just now.');
  if (a.restError) notes.push('Restaurants could not be read just now.');
  let hotel = { allowed: !!(a.apps && a.apps.hotel), linked: false, master: false, hotels: [] };
  if (hotel.allowed && a.user.email) {
    try {
      const d = await env.HOTEL.get(env.HOTEL.idFromName('directory')).fetch(new Request(new URL('/hotel/api/internal/access?email=' + encodeURIComponent(a.user.email), req.url), { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } }));
      if (!d.ok) throw new Error('hotel ' + d.status);
      const j = await d.json(); hotel = { ...hotel, linked: !!j.linked, master: !!j.master, hotels: Array.isArray(j.hotels) ? j.hotels : [] };
      if (a.canAddHotel && !j.linked && !j.made) hotel.canAddHotel = true;
    } catch (e) { hotel.error = true; notes.push('Hotel Desk could not be reached just now.'); }
  }
  return out({ user: a.user, apps: a.apps, hotel, books: { companies: a.companies || [], error: !!a.companiesError }, pos: { stores: a.stores || [], error: !!a.storesError }, rest: a.rest || { places: [] }, notes });
}
