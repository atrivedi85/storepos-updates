// Hotel Desk: notifications for Staff Chat when Hotel Desk is closed (owner, Dec 5 2026). Standard Web Push (RFC 8030 / 8291 / 8292):
// works in Chrome, Edge and Firefox on a computer and in Chrome on an Android phone. hotel-chat.js keeps who subscribed; this file sends.
//   - The sending key pair is made on the server the first time it is needed (see prepare) and is kept by the directory object and copied into
//     each hotel's storage (table chatpush, not part of the backups). It never leaves the server; nobody types or sees it.
//   - A message is encrypted for each browser before it leaves; the push service (Google, Mozilla, Microsoft, Apple) only passes it on.
//   - Only the known push services are ever contacted (HOSTS), nothing else.
// The phone/tablet apps (WebViews) cannot receive Web Push: they get the same message through Firebase Cloud Messaging (FCM, owner's Firebase project
// "Hotel Desk", Dec 7 2026). Each app gives the page its FCM token; it is kept here as endpoint 'fcm:<token>'. The server key is the Worker secret
// HOTEL_FCM_KEY (GitHub secret -> cloud.yml), read for one request (core.fcmKey) and never stored. No key = the apps get nothing, as before.
export const TABLES = ['CREATE TABLE IF NOT EXISTS chatpush(k TEXT PRIMARY KEY, v TEXT)', 'CREATE TABLE IF NOT EXISTS chatsub(endpoint TEXT PRIMARY KEY, user TEXT, p256dh TEXT, auth TEXT, at INTEGER)'];
const HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/];
const SUB_KEEP_MS = 45 * 864e5;   // a browser that has not opened Hotel Desk for 45 days stops getting notifications
const enc = new TextEncoder();
const b64u = buf => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(s + '='.repeat((4 - s.length % 4) % 4)), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const cat = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length; } return out; };
const getK = (core, k) => { const r = core.one('SELECT v FROM chatpush WHERE k=?', k); return r ? JSON.parse(r.v) : null; };

export function okEndpoint(url) { try { const u = new URL(String(url || '')); return u.protocol === 'https:' && !u.username && HOSTS.some(h => h.test(u.hostname)); } catch (e) { return false; } }
// Remembers one browser for one login. The same browser signed in by someone else moves to that person (the endpoint is the key).
const FCM_TOKEN = /^[A-Za-z0-9_:\-.]{20,400}$/;
export function saveSub(core, user, sub, now) {
  if (sub && sub.fcm !== undefined) { const t = String(sub.fcm || ''); if (!FCM_TOKEN.test(t)) return false; core.sql.exec('INSERT OR REPLACE INTO chatsub(endpoint,user,p256dh,auth,at) VALUES(?,?,?,?,?)', 'fcm:' + t, user, '', '', now); return true; }
  const s = sub || {}, k = s.keys || {}; if (!okEndpoint(s.endpoint) || String(s.endpoint).length > 1000) return false;
  let p, a; try { p = unb64u(k.p256dh); a = unb64u(k.auth); } catch (e) { return false; } if (p.length !== 65 || p[0] !== 4 || a.length !== 16) return false;
  core.sql.exec('INSERT OR REPLACE INTO chatsub(endpoint,user,p256dh,auth,at) VALUES(?,?,?,?,?)', s.endpoint, user, b64u(p), b64u(a), now); return true;
}
export const dropSub = (core, endpoint) => core.sql.exec('DELETE FROM chatsub WHERE endpoint=?', String(endpoint || ''));
export const hasOthers = (core, user, now) => !!core.one('SELECT 1 x FROM chatsub WHERE user <> ? AND at > ? LIMIT 1', user, now - SUB_KEEP_MS);

const keys = async core => getK(core, 'vapid');
// One sending key for every hotel (a browser can only be subscribed with one key, and an owner has several hotels): the directory object keeps it.
// The first hotel that needs it makes a key pair and offers it; the directory keeps the first one it gets and every hotel copies that.
export async function prepare(core, dirCall) {
  if (getK(core, 'vapid')) return;
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const candidate = { pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), jwk: await crypto.subtle.exportKey('jwk', kp.privateKey) };
  const r = await dirCall('/internal/pushkey', 'POST', { candidate }), k = r && r.json && r.json.key;
  if (k && k.pub && k.jwk) core.sql.exec('INSERT OR REPLACE INTO chatpush(k,v) VALUES(?,?)', 'vapid', JSON.stringify({ pub: k.pub, jwk: k.jwk }));
}
async function vapid(k, endpoint, nowMs) {
  const aud = new URL(endpoint).origin, head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: 'https://trivedipos.com' })));
  const key = await crypto.subtle.importKey('jwk', k.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body));
  return 'vapid t=' + head + '.' + body + '.' + b64u(sig) + ', k=' + k.pub;
}
const hkdf = async (salt, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
// RFC 8291: the words are encrypted for one browser (its public key and secret) with a fresh key pair for every message.
export async function encrypt(sub, text) {
  const ua = unb64u(sub.p256dh), auth = unb64u(sub.auth), salt = crypto.getRandomValues(new Uint8Array(16));
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, secret, cat(enc.encode('WebPush: info\0'), ua, asPub), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([asPub.length]), asPub, ct);
}

// FCM HTTP v1: a short Google sign-in (JWT signed with the service account's key, RS256) gives an access token for about an hour; kept in memory only.
let FCM_TOK = null;
export function fcmCfg(raw) { try { const j = JSON.parse(String(raw || '')); return j && j.client_email && j.private_key && j.project_id ? j : null; } catch (e) { return null; } }
async function fcmToken(cfg, nowMs, fetchFn) {
  if (FCM_TOK && FCM_TOK.who === cfg.client_email && FCM_TOK.exp > nowMs + 60000) return FCM_TOK.tok;
  const iat = Math.floor(nowMs / 1000), head = b64u(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))), body = b64u(enc.encode(JSON.stringify({ iss: cfg.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })));
  const pem = String(cfg.private_key).replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const jwt = head + '.' + body + '.' + b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + body)));
  const r = await fetchFn('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + jwt });
  const j = r && r.json ? await r.json() : {}; if (!j || !j.access_token) return '';
  FCM_TOK = { who: cfg.client_email, tok: j.access_token, exp: nowMs + (Number(j.expires_in) || 3000) * 1000 }; return FCM_TOK.tok;
}
async function fcmSend(core, cfg, subs, msg, nowMs, fetchFn) {
  const tok = await fcmToken(cfg, nowMs, fetchFn); if (!tok) return;
  await Promise.all(subs.map(async s => {
    try {
      const data = { title: msg.title, body: msg.body, tag: msg.tag, url: msg.url, call: msg.call ? '1' : '', kind: msg.kind || '' };
      const r = await fetchFn('https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(cfg.project_id) + '/messages:send', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { token: s.endpoint.slice(4), data, android: { priority: 'HIGH', ttl: '86400s' }, apns: { headers: { 'apns-priority': '10' }, payload: { aps: { alert: { title: msg.title, body: msg.body }, sound: 'default', 'thread-id': msg.tag } } } } }) });
      if (r && (r.status === 404 || (r.status === 400 && /UNREGISTERED|INVALID_ARGUMENT/.test(r.text ? await r.text() : '')))) dropSub(core, s.endpoint);   // that app was removed or signed out
    } catch (e) { /* one phone that cannot be reached does not stop the others */ }
  }));
}

// Sends one message to the given phones (Firebase) and browsers (Web Push). Used by Staff Chat (run) and by the phone notifications (hotel-alerts.js).
export async function deliver(core, subs, msg, now, fetchFn) {
    const apps = subs.filter(s => s.endpoint.startsWith('fcm:')), cfg = fcmCfg(core.fcmKey); if (apps.length && cfg) await fcmSend(core, cfg, apps, msg, now, fetchFn);
    const k = await keys(core), web = subs.filter(s => !s.endpoint.startsWith('fcm:')); if (!k || !web.length) return; const payload = JSON.stringify(msg);
    await Promise.all(web.map(async s => {
      try {
        if (!okEndpoint(s.endpoint)) { dropSub(core, s.endpoint); return; }
        const r = await fetchFn(s.endpoint, { method: 'POST', headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high', Authorization: await vapid(k, s.endpoint, now) }, body: await encrypt(s, payload), signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined });
        if (r && (r.status === 404 || r.status === 410)) dropSub(core, s.endpoint);   // that browser no longer wants them
      } catch (e) { /* one browser that cannot be reached does not stop the others */ }
    }));
}

// The tasks hotel.js runs for the chat: key = give the screen the public key (made on first use); send = tell everybody else's browsers.
export async function run(core, task, fetchFn) {
  const now = typeof core.clock === 'function' ? core.clock() : Date.now();
  if (task.act === 'key') return { pushKey: ((await keys(core)) || {}).pub || '' };
  if (task.act !== 'send') return {};
  try {
    core.sql.exec('DELETE FROM chatsub WHERE at < ?', now - SUB_KEEP_MS);
    const subs = task.only ? core.rows('SELECT * FROM chatsub WHERE user = ? AND user <> ? LIMIT 50', String(task.only), String(task.except || '')) : core.rows('SELECT * FROM chatsub WHERE user <> ? LIMIT 200', String(task.except || ''));   // a call: only the person called if (!subs.length) return {};
    const msg = { title: String(task.from || 'Staff Chat').slice(0, 60) + (core.hotelName ? ' · ' + core.hotelName : ''), body: (task.todo ? '📌 ' : '') + String(task.text || '').slice(0, 160), tag: task.call ? 'hotel-desk-call' : 'hotel-desk-chat', url: '/hotel/#chat', call: !!task.call };
    await deliver(core, subs, msg, now, fetchFn);
  } catch (e) { /* a notification never stops a message */ }
  return {};
}
