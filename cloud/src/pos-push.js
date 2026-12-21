// Store POS Back Office phone app (com.trivedipos.posoffice): the notifications and the widget numbers. Numbers only, never a customer, card or item list.
// Runs inside the Ledger Desk object next to pos.js. Phones are told through Firebase Cloud Messaging with the SAME server key the Hotel Desk app uses
// (GitHub secret HOTEL_FCM_KEY, read from env for one request, never stored). No key = nothing is sent and nothing breaks (pushReady() says false).
// The owner's one-time setup is in android-posoffice/README.md.
import { fcmCfg } from './hotel-push.js';

export const KINDS = ['eod', 'low', 'refund', 'nosale'];
export const DEFAULT_PREFS = { eod: true, eodHour: 21, low: false, refund: false, refundOver: 50, nosale: false };
const MONEY_ROLES = ['owner', 'manager', 'reports'];   // these see money; a cashier gets no notifications and no money numbers
const TOKEN = /^[A-Za-z0-9_:.-]{20,4096}$/;
const enc = new TextEncoder();
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function pushTables(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS pos_push_sub(token TEXT PRIMARY KEY, user TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS pos_push_pref(store_id TEXT NOT NULL, user TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(store_id, user));
    CREATE TABLE IF NOT EXISTS pos_push_sent(store_id TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(store_id, day, kind));`);
}

/** What a person saved, cleaned: only the known switches, the hour 0-23 and a refund amount of at most 100000. */
export function cleanPrefs(p) {
  p = p && typeof p === 'object' ? p : {};
  const n = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
  return { eod: p.eod !== false && p.eod !== 0 && p.eod !== 'false', eodHour: Math.round(n(p.eodHour, 0, 23, DEFAULT_PREFS.eodHour)), low: p.low === true, refund: p.refund === true, refundOver: Math.round(n(p.refundOver, 0, 100000, DEFAULT_PREFS.refundOver) * 100) / 100, nosale: p.nosale === true };
}
export function prefsOf(L, storeId, user) {
  const r = L.one('SELECT data FROM pos_push_pref WHERE store_id=? AND user=?', storeId, user);
  let d = null; try { d = r ? JSON.parse(r.data) : null; } catch (e) { d = null; }
  return d ? cleanPrefs(d) : { ...DEFAULT_PREFS };
}
export const validToken = t => typeof t === 'string' && TOKEN.test(t);
export const pushReady = env => !!fcmCfg(env && env.HOTEL_FCM_KEY);

/** The store's own calendar day (YYYY-MM-DD) and hour for a moment, from its time zone (America/Chicago when the PC never said). */
export function localParts(tz, ms) {
  let zone = 'America/Chicago'; try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); if (tz) zone = tz; } catch (e) { /* keep the default */ }
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }), o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { day: o.year + '-' + o.month + '-' + o.day, hour: Number(o.hour) % 24 };
}
export const addDays = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const weekStart = day => addDays(day, -new Date(day + 'T12:00:00Z').getUTCDay());   // the back office's week starts on Sunday

const cents2 = v => Math.round((Number(v) || 0) * 100) / 100;
/** One day's numbers for the widget. Money fields are null for a login that may not see money. Card = Credit + Debit; cash = what is left of the net sales after every other tender (change given is already out). */
export function dayNums(d, money) {
  if (!d) return { sales: 0, refunds: 0, amount: money ? 0 : null, avg: money ? 0 : null, cash: money ? 0 : null, card: money ? 0 : null, refundAmt: money ? 0 : null, has: false };
  const net = cents2((d.amount || 0) - (d.refundAmt || 0)), pay = d.pay || {};
  const card = cents2((pay.Credit || 0) + (pay.Debit || 0)), other = Object.entries(pay).reduce((s, [k, v]) => s + (k === 'Cash' || k === 'Credit' || k === 'Debit' ? 0 : Number(v) || 0), 0);
  const cash = Math.max(0, cents2(net - card - other));
  return { sales: d.sales || 0, refunds: d.refunds || 0, amount: money ? net : null, avg: money ? (d.sales ? cents2(net / d.sales) : 0) : null, cash: money ? cash : null, card: money ? card : null, refundAmt: money ? cents2(d.refundAmt) : null, has: true };
}

/** The widget answer for one store. rows = the pos_daily rows of the last 14 days (already parsed). */
export function widgetStore(st, role, days, now) {
  const money = MONEY_ROLES.includes(role), tz = st.tz || '', today = localParts(tz, now).day, by = Object.fromEntries(days.map(d => [d.day, d]));
  const week = days.filter(d => d.day >= weekStart(today) && d.day <= today);
  const sum = f => cents2(week.reduce((s, d) => s + f(d), 0));
  return { id: st.id, name: st.name, role, money, day: today, pcSeen: st.seen || 0, updatedAt: st.updated || 0,
    today: dayNums(by[today], money), yesterday: dayNums(by[addDays(today, -1)], money),
    week: { sales: week.reduce((s, d) => s + (d.sales || 0), 0), amount: money ? sum(d => (d.amount || 0) - (d.refundAmt || 0)) : null } };
}

// ---- Firebase (HTTP v1): a short Google sign-in with the service account, kept in memory for about an hour ----
let TOK = null;
async function fcmToken(cfg, nowMs, f) {
  if (TOK && TOK.who === cfg.client_email && TOK.exp > nowMs + 60000) return TOK.tok;
  const iat = Math.floor(nowMs / 1000), head = b64u(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))), body = b64u(enc.encode(JSON.stringify({ iss: cfg.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })));
  const pem = String(cfg.private_key).replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const jwt = head + '.' + body + '.' + b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + body)));
  const r = await f('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + jwt });
  const j = r && r.json ? await r.json() : {}; if (!j || !j.access_token) return '';
  TOK = { who: cfg.client_email, tok: j.access_token, exp: nowMs + (Number(j.expires_in) || 3000) * 1000 }; return TOK.tok;
}
/** Sends one message to some phones. Never throws: a phone that cannot be reached is skipped, a removed app is forgotten. Returns how many phones Firebase accepted. */
export async function sendTo(L, tokens, msg) {
  const cfg = fcmCfg(L.env && L.env.HOTEL_FCM_KEY); if (!cfg || !tokens.length) return 0;
  const f = L.pushFetch || ((a, b) => fetch(a, b)), now = Date.now(); let sent = 0;
  try {
    const tok = await fcmToken(cfg, now, f); if (!tok) return 0;
    await Promise.all(tokens.slice(0, 60).map(async t => {
      try {
        const r = await f('https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(cfg.project_id) + '/messages:send', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: { token: t, data: { title: String(msg.title).slice(0, 80), body: String(msg.body).slice(0, 240), tag: msg.tag || msg.kind, kind: msg.kind, url: '/pos/' }, android: { priority: 'HIGH', ttl: '86400s' } } }) });
        if (r && r.status >= 200 && r.status < 300) sent++;
        else if (r && (r.status === 404 || (r.status === 400 && /UNREGISTERED|INVALID_ARGUMENT/.test(r.text ? await r.text() : '')))) L.sql.exec('DELETE FROM pos_push_sub WHERE token=?', t);   // that app was removed
      } catch (e) { /* one phone that cannot be reached does not stop the others */ }
    }));
  } catch (e) { /* a notification never breaks anything */ }
  return sent;
}

const $ = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const $2 = n => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Called after the store PC sent its daily totals. prev = the rows that were saved before (by day). Decides what to tell whom; each (store, day, kind) at most once. */
export async function pushAfterTotals(L, st, days, prev, now) {
  const people = L.rows("SELECT user, role FROM store_members WHERE store_id=? AND role IN ('owner','manager','reports')", st.id)
    .map(m => ({ user: m.user, p: prefsOf(L, st.id, m.user), tokens: L.rows('SELECT token FROM pos_push_sub WHERE user=? ORDER BY at DESC LIMIT 6', m.user).map(r => r.token) })).filter(x => x.tokens.length);
  if (!people.length) return { sent: 0, why: 'nobody' };
  if (!pushReady(L.env)) return { sent: 0, why: 'no-key' };
  const { day: today, hour } = localParts(st.tz, now), cur = days.find(d => d.day === today); if (!cur) return { sent: 0, why: 'no-today' };
  const was = prev[today] || {}, name = st.name || 'Your store', once = kind => !L.one('SELECT 1 x FROM pos_push_sent WHERE store_id=? AND day=? AND kind=?', st.id, today, kind), mark = kind => L.sql.exec('INSERT OR REPLACE INTO pos_push_sent(store_id,day,kind,at) VALUES(?,?,?,?)', st.id, today, kind, now);
  let total = 0;
  const tell = async (kind, who, msg) => { const toks = people.filter(who).flatMap(x => x.tokens); if (toks.length) total += await sendTo(L, [...new Set(toks)], { ...msg, kind }); };
  // a large refund: every refund that came in since the last send (the biggest one when the PC says so, else the new money divided by how many)
  const nr = (cur.refunds || 0) - (was.refunds || 0);
  if (nr > 0) {
    const each = Number.isFinite(cur.maxRefund) && cur.maxRefund > (was.maxRefund || 0) ? cur.maxRefund : cents2(((cur.refundAmt || 0) - (was.refundAmt || 0)) / nr);
    await tell('refund', x => x.p.refund && each >= x.p.refundOver, { title: name + ': refund ' + $2(each), body: nr > 1 ? nr + ' refunds just now, the biggest about ' + $2(each) + '. Refunds today: ' + $2(cur.refundAmt) : 'A refund of ' + $2(each) + ' was just made. Refunds today: ' + $2(cur.refundAmt), tag: 'refund' });
  }
  if ((cur.noSale || 0) > (was.noSale || 0)) await tell('nosale', x => x.p.nosale, { title: name + ': drawer opened with no sale', body: 'The drawer was opened without a sale ' + (cur.noSale - (was.noSale || 0)) + ' time(s) just now (' + cur.noSale + ' today).', tag: 'nosale' });
  if (cur.lowStock > 0 && once('low')) { mark('low'); await tell('low', x => x.p.low, { title: name + ': low stock', body: cur.lowStock + ' item' + (cur.lowStock === 1 ? ' is' : 's are') + ' at or below the low-stock level. Open Items > Low stock to see them.', tag: 'low' }); }
  if (once('eod') && people.some(x => x.p.eod && hour >= x.p.eodHour)) {
    mark('eod'); const n = dayNums(cur, true);
    await tell('eod', x => x.p.eod && hour >= x.p.eodHour, { title: name + ': today ' + $(n.amount), body: n.sales + ' sales, average ' + $2(n.avg) + '. Cash ' + $(n.cash) + ', card ' + $(n.card) + (n.refunds ? ', ' + n.refunds + ' refund' + (n.refunds === 1 ? '' : 's') + ' ' + $2(n.refundAmt) : '') + '.', tag: 'eod' });
  }
  return { sent: total };
}
