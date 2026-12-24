// Hotel Desk: the Channex connection of ONE hotel (Booking.com, Expedia, Airbnb through one Channex account). Owner's decisions, Dec 2026:
//   - one Channex account for the whole business; the key is one Worker secret (CHANNEX_API_KEY), never typed per hotel and never stored here;
//   - only the MASTER login can switch Channex on or off for a hotel (it costs money). It is OFF for every hotel until then;
//   - first on Channex's free test server, production later by changing CHANNEX_BASE (no code change).
// hotel-core.js calls: TABLES, isOp, op (the quick part, with a `task` for anything that must talk to Channex), counts. hotel.js / the test site call run() for the tasks,
// tick() every 15 minutes, applyRevision() / hotelAct() for bookings that the account-wide feed or the webhook found (hotel-channex-hub.js).
// What it does: content sync (property, room types, one rate plan per room type), availability + restrictions through the change queue (only what changed, at most
// 10 requests a minute), incoming bookings (new / changed / cancelled), the "Recover bookings since" tool. Guest messages are in hotel-guestmsg.js.
// Everything here works on what `deps` gives: { client, hasKey, secret, base, origin, dir(path, method, body), sleep }. No key = everything stays idle.
import * as nc from 'node:crypto';
import { ctxFor, availAt, nightRateFor, restrAt, addDays, nightsBetween, isDay, onlineShort, markupFor } from './hotel-ari.js';
import { queueRanges, logAdd, chxPseudo, touchAll, otaTaxFree } from './hotel-channels.js';
import { parseRevision, runsOf, availabilityValues, restrictionValues, isStaging, DEFAULT_BASE } from './hotel-ota-channex.js';
import { maskCards } from './hotel-backup.js';
import * as GM from './hotel-guestmsg.js';

const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const short = (v, n) => { const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const ME = { username: 'Channex', internal: true };
export const TABLES = ['CREATE TABLE IF NOT EXISTS chxsnap(type TEXT, date TEXT, v TEXT, PRIMARY KEY(type, date))'];   // what Channex was last told per room type and night (not part of the backup: it is rebuilt by a full send)
export const OPS = ['chxStatus', 'chxSwitch', 'chxSync', 'chxFull', 'chxRecover'];
export const isOp = n => OPS.includes(n);
export const STAGING_NOTE = 'Channex is on its free test server.';

/* ---------- this hotel's own settings (kv "channex"): no secret in here ---------- */
const BLANK = () => ({ on: false, msgOn: false, propertyId: '', groupId: '', map: { roomTypes: {}, ratePlans: {} }, hash: {}, lastPush: 0, lastPull: 0, lastBooking: 0, lastError: '', lastFull: '', lastSync: 0 });
export const cxGet = core => { const k = core.kv('channex', null) || {}; return { ...BLANK(), ...k, map: { roomTypes: {}, ratePlans: {}, ...(k.map || {}) }, hash: k.hash || {} }; };
export const cxPut = (core, k) => core.setKv('channex', k);
const clock = core => core.clock();
const today = (core, c) => { const t = core.localDay ? core.localDay(clock(core)) : c.bdate; return t > c.bdate ? t : c.bdate; };
const sha = o => nc.createHash('sha1').update(JSON.stringify(o)).digest('hex').slice(0, 16);
const noteOnce = (core, tab, kind, ref, text) => { const t = clip(text, 220); try { if (!core.one('SELECT 1 x FROM notes WHERE tab=? AND text=? AND at>?', tab, t, Date.now() - 30 * 6e4)) core.note(tab, kind, ref, t); } catch (e) { /* the bell is a convenience */ } };

/* ---------- which room types we sell through Channex ---------- */
// rooms of a type that are not "permanently" out of order (a block that reaches a year ahead counts as permanent)
export function roomCount(core, c, code, on) {
  const far = addDays(on, 365), blk = core.blocks(); return c.rooms.filter(r => r.type === code && !blk.some(b => b.room === r.no && b.start <= on && b.end >= far)).length;
}
export const liveTypes = (core, c) => { const on = today(core, c); return c.types.map(t => ({ ...t, count: roomCount(core, c, t.code, on) })).filter(t => t.count > 0); };
const occOf = (c, code) => { const m = (((c.typeInfo || {})[code] || {}).maxOcc) || 0, adults = Math.max(1, m || 2); return { occ_adults: adults, occ_children: 0, occ_infants: 0, default_occupancy: Math.min(2, adults) }; };

/* ---------- content sync: property, room types, rate plans (POST when new, PUT when known; the ids are kept) ---------- */
export async function contentSync(core, c, deps) {
  const cl = deps.client, k = cxGet(core), made = { created: 0, updated: 0 }, idOf = r => (r.data && (r.data.id || (r.data.attributes && r.data.attributes.id))) || '';
  const pa = { title: clip(c.name, 120) || 'Hotel', property_type: 'hotel', currency: 'USD', timezone: core.hotelTz || 'America/Chicago', country: 'US', address: clip(c.address, 120), city: clip(c.city, 60), state: clip(c.state, 30), zip_code: clip(c.zip, 15), phone: clip(c.phone, 30) };
  for (const x of Object.keys(pa)) if (!pa[x]) delete pa[x];
  if (!k.propertyId) { const r = await cl.post('/properties', { property: pa }); k.propertyId = String(idOf(r)); if (!k.propertyId) throw err(502, 'Channex did not give a property id.'); k.hash.property = sha(pa); cxPut(core, k); made.created++; }
  else if (k.hash.property !== sha(pa)) { await cl.put('/properties/' + k.propertyId, { property: pa }); k.hash.property = sha(pa); cxPut(core, k); made.updated++; }
  for (const t of liveTypes(core, c)) {
    const ra = { property_id: k.propertyId, title: clip(t.name, 120), count_of_rooms: t.count, room_kind: 'room', ...occOf(c, t.code) }, hk = 'rt:' + t.code;
    if (!k.map.roomTypes[t.code]) { const r = await cl.post('/room_types', { room_type: ra }); k.map.roomTypes[t.code] = String(idOf(r)); k.hash[hk] = sha(ra); cxPut(core, k); made.created++; }
    else if (k.hash[hk] !== sha(ra)) { await cl.put('/room_types/' + k.map.roomTypes[t.code], { room_type: ra }); k.hash[hk] = sha(ra); cxPut(core, k); made.updated++; }
    const pl = { property_id: k.propertyId, room_type_id: k.map.roomTypes[t.code], title: clip(t.name, 100) + ' - Standard Rate', currency: 'USD', sell_mode: 'per_room', rate_mode: 'manual' }, pk = 'rp:' + t.code;
    if (!k.map.ratePlans[t.code]) { const r = await cl.post('/rate_plans', { rate_plan: { ...pl, options: [{ occupancy: ra.default_occupancy, is_primary: true, rate: 0 }] } }); k.map.ratePlans[t.code] = String(idOf(r)); k.hash[pk] = sha(pl); cxPut(core, k); made.created++; }
    else if (k.hash[pk] !== sha(pl)) { await cl.put('/rate_plans/' + k.map.ratePlans[t.code], { rate_plan: pl }); k.hash[pk] = sha(pl); cxPut(core, k); made.updated++; }
  }
  k.lastSync = clock(core); cxPut(core, k); return made;
}

/* ---------- the webhook: ONE global webhook for the whole account (Channex allows that), never created twice ---------- */
export async function ensureWebhook(core, deps) {
  if (!deps.secret) return { ok: false, why: 'CHANNEX_WEBHOOK_SECRET is not set, so bookings arrive only through the 15-minute check.' };
  const cl = deps.client, url = String(deps.origin || '').replace(/\/+$/, '') + '/hotel/channex/webhook';
  const body = { webhook: { callback_url: url, event_mask: 'booking_new;booking_modification;booking_cancellation;message', property_id: null, is_global: true, is_signed: false, request_params: {}, headers: { 'X-Channex-Webhook-Secret': deps.secret }, is_active: true, send_data: true } };
  const h = await deps.dir('/internal/channex/hook', 'GET'); const known = h.json && h.json.hook;
  if (known && known.url === url && (known.base || DEFAULT_BASE) === deps.base) return { ok: true, id: known.id };   // a hook made on the other server (test vs real) does not count
  const list = await cl.get('/webhooks?pagination[limit]=100'), have = (Array.isArray(list.data) ? list.data : []).find(w => ((w.attributes || w).callback_url) === url); let id;
  if (have) { id = have.id || (have.attributes || {}).id; await cl.put('/webhooks/' + id, body); } else { const r = await cl.post('/webhooks', body); id = r.data && (r.data.id || (r.data.attributes || {}).id); }
  await deps.dir('/internal/channex/hook', 'POST', { id: String(id || ''), url, base: deps.base }); return { ok: true, id };
}

/* ---------- rooms, prices and restrictions out to Channex ---------- */
// At most 10 availability + restriction requests a minute for one property (Channex's rule). The times are kept in kv so a restart cannot forget them.
export const RL_MAX = 10, RL_WINDOW = 60000;
async function rlTake(core, deps, n) {
  for (;;) {
    const now = clock(core), t = ((core.kv('chxrl', { t: [] }).t) || []).filter(x => now - x < RL_WINDOW);
    if (t.length + n <= RL_MAX) { for (let i = 0; i < n; i++) t.push(now); core.setKv('chxrl', { t }); return; }
    const wait = t[t.length + n - RL_MAX - 1] + RL_WINDOW - now + 25;
    if (wait > (deps.maxWait == null ? 20000 : deps.maxWait)) { const e = new Error('Waiting for Channex\'s limit of 10 a minute.'); e.deferred = true; throw e; }
    await (deps.sleep || (ms => new Promise(r => setTimeout(r, ms))))(wait);
  }
}
const KEYS = ['a', 'r', 'ms', 'xs', 'cta', 'ctd', 'st'];
function dayValues(core, c, cx, type, d, hmin) {
  const plan = c.selling.plans.find(p => p.id === 'BAR') || c.selling.plans[0], rs = restrAt(cx, type, d, plan.id, 'ota');
  const price = nightRateFor(core, c, cx, type, d, plan.id, 'channex').v;   // the 1-night price the desk shows, with the channel markup; never the card, short-stay or weekly price (a channel does not know the stay length)
  const v = { a: Math.max(0, availAt(core, c, cx, type, d, 'channex')), ms: Math.max(1, rs.minstay || 0, plan.minStay || 0, hmin || 0), xs: rs.maxstay || 0, cta: !!rs.cta, ctd: !!rs.ctd, st: !!rs.stop };
  if (price > 0) v.r = price; return v;
}
const snapOf = (core, type, from, to) => { const m = new Map(); for (const r of core.rows('SELECT date, v FROM chxsnap WHERE type=? AND date>=? AND date<=?', type, from, to)) m.set(r.date, JSON.parse(r.v)); return m; };
// o.full: every mapped room type for the next 500 days, every field. Otherwise only the waiting changes, and per night only the fields that differ from what Channex was last told.
export async function sendAri(core, c, deps, o) {
  o = o || {}; const k = cxGet(core), cl = deps.client;
  if (!cl) return { sent: false, reason: 'Channex is not set up yet.' };
  if (!k.on || !k.propertyId) return { sent: false, reason: 'Channex is off for this hotel.' };
  const t0 = today(core, c), last = addDays(t0, 499), ch = chxPseudo(core), live = liveTypes(core, c).map(t => t.code).filter(code => k.map.roomTypes[code] && k.map.ratePlans[code]);
  let ranges, rowIds = [];
  if (o.full) ranges = live.map(type => ({ type, from: t0, to: last }));
  else { const rows = queueRanges(core, ch, 200); rowIds = rows.map(r => r.id); ranges = rows.filter(r => live.includes(r.type)).map(r => ({ type: r.type, from: r.from < t0 ? t0 : r.from, to: r.to > last ? last : r.to })).filter(r => r.to >= r.from); }
  const done = () => { for (const id of rowIds) core.sql.exec('DELETE FROM chq WHERE id=?', id); };
  if (!ranges.length) { done(); core.sql.exec('DELETE FROM chxsnap WHERE date<?', t0); return { sent: true, avail: 0, restr: 0 }; }
  const hmin = ((c.rules || {}).stay || {}).minStay || 0, byType = new Map(); for (const r of ranges) { const s = byType.get(r.type) || new Set(); for (let d = r.from; d <= r.to; d = addDays(d, 1)) s.add(d); byType.set(r.type, s); }
  const lo = ranges.reduce((m, r) => r.from < m ? r.from : m, last), hi = ranges.reduce((m, r) => r.to > m ? r.to : m, t0), cx = ctxFor(core, c, lo, addDays(hi, 1));
  const avalues = [], rvalues = [], writes = { a: [], r: [] };   // writes: what to remember after each request went through
  for (const [type, set] of byType) {
    const dates = [...set].sort(), snap = snapOf(core, type, dates[0], dates[dates.length - 1]), aDays = [], rDays = [], full = {};
    for (const d of dates) {
      const v = dayValues(core, c, cx, type, d, hmin), old = snap.get(d) || {}, chg = {}; full[d] = v;
      for (const key of KEYS) if (key in v && (o.full || JSON.stringify(old[key]) !== JSON.stringify(v[key]))) chg[key] = v[key];
      // When any rate or rule of a night changed, send ALL of that night's rate and rules (Channex certification wants every restriction in the update, e.g. min_stay_arrival even when only CTA changed),
      // which also lets neighbouring nights with the same values merge into one date_from/date_to range.
      if ('a' in chg) aDays.push({ d, avail: chg.a }); if (KEYS.some(key => key !== 'a' && key in chg)) { const rest = {}; for (const key of KEYS) if (key !== 'a' && key in v) rest[key] = v[key]; rDays.push({ d, ...rest }); }
    }
    // restriction days with different sets of changed fields must not be merged: runsOf compares exactly the fields each day carries
    avalues.push(...availabilityValues(k.propertyId, k.map.roomTypes[type], runsOf(aDays, ['avail'])));
    rvalues.push(...restrictionValues(k.propertyId, k.map.ratePlans[type], runsOf(rDays, KEYS.filter(x => x !== 'a'))));
    writes.a.push([type, aDays.map(x => [x.d, x.avail])]); writes.r.push([type, rDays, full]);
  }
  const save = (type, d, patch) => { const old = snapOf(core, type, d, d).get(d) || {}; core.sql.exec('INSERT OR REPLACE INTO chxsnap(type,date,v) VALUES(?,?,?)', type, d, JSON.stringify({ ...old, ...patch })); };
  const fail = e => { if (e.deferred) return { sent: false, deferred: true, reason: e.message }; k.lastError = clip(e.message || e, 200); cxPut(core, { ...cxGet(core), lastError: k.lastError }); logAdd(core, 'channex', 'push', false, k.lastError); return { sent: false, reason: k.lastError }; };
  if (!avalues.length && !rvalues.length) { done(); core.sql.exec('DELETE FROM chxsnap WHERE date<?', t0); const k2 = cxGet(core); if (o.full) k2.lastFull = c.bdate; cxPut(core, { ...k2, lastError: '' }); return { sent: true, avail: 0, restr: 0 }; }
  const tasks = [];   // Channex's task id for each request (the certification form asks for them; shown in the Channex log)
  const post = async (path, values, what) => {
    await rlTake(core, deps, 1); const r = await cl.post(path, { values }); for (const x of (r && Array.isArray(r.data) ? r.data : [])) if (x && x.id) tasks.push((path === '/availability' ? 'availability ' : 'rates ') + String(x.id).slice(0, 40));
    const w = r.meta && r.meta.warnings; if (Array.isArray(w) && w.length) throw new Error('Channex did not take some ' + what + ': ' + short(JSON.stringify(w[0].warning || w[0]), 120));
  };
  try {
    if (avalues.length) { await post('/availability', avalues, 'room counts'); for (const [type, list] of writes.a) for (const [d, a] of list) save(type, d, { a }); }
    if (rvalues.length) { await post('/restrictions', rvalues, 'prices'); for (const [type, rDays] of writes.r.map(x => [x[0], x[1]])) for (const x of rDays) { const { d, ...f } = x; save(type, d, f); } }
  } catch (e) { return fail(e); }
  done(); core.sql.exec('DELETE FROM chxsnap WHERE date<?', t0);
  const k2 = cxGet(core); k2.lastPush = clock(core); k2.lastError = ''; if (o.full) k2.lastFull = c.bdate; cxPut(core, k2);
  logAdd(core, 'channex', 'push', true, (o.full ? 'full send: ' : '') + avalues.length + ' room-count range(s), ' + rvalues.length + ' price/rule range(s)' + (tasks.length ? ' · task ' + tasks.join(', ') : ''));
  return { sent: true, avail: avalues.length, restr: rvalues.length, tasks };
}
export const sendNow = (core, deps) => sendAri(core, core.cfg(), deps, {});   // the short-delay send after a change (hotel.js alarm)
export const wantSend = core => { const k = cxGet(core); return !!(k.on && k.propertyId && core.one("SELECT 1 x FROM chq WHERE channel='channex' LIMIT 1")); };

/* ---------- bookings that Channex hands us (feed or webhook; the hub fetched the revision) ---------- */
const findExisting = (core, bookingId) => core.rows('SELECT data FROM res WHERE data LIKE ?', '%"otaRes":' + JSON.stringify(String(bookingId)) + '%').map(x => JSON.parse(x.data)).filter(r => r.channel === 'channex' && r.otaRes === String(bookingId)).sort((a, b) => (a.otaIdx || 0) - (b.otaIdx || 0));
const nm = r => clip(r.last, 40) + (r.first ? ', ' + clip(r.first, 30) : '');
const typeOf = (k, id) => Object.keys(k.map.roomTypes).find(code => k.map.roomTypes[code] === id) || '';
function fillRes(core, x, n, rm, i, rev) {
  x.channel = 'channex'; x.otaRes = String(n.bookingId); x.otaIdx = i; x.otaRev = rev; x.otaCode = n.siteCode; x.otaName = n.siteName; x.otaTotal = n.total || 0; x.otaCurrency = n.currency; x.payModel = n.payModel; otaTaxFree(x, n.siteName);
  if (n.commission != null) x.commission = { pct: 0, amount: n.commission, who: n.siteName };
  if (n.vcc && n.vcc.last4) x.vcc = { type: clip(n.vcc.type, 10), last4: String(n.vcc.last4).replace(/\D/g, '').slice(-4) };
  const nts = nightsBetween(rm.arrive, rm.depart), dk = Object.keys(rm.days); if (dk.length === nts && dk.every(d => d >= rm.arrive && d < rm.depart)) { x.rates = { ...rm.days }; x.rate = rm.days[rm.arrive]; x.rateManual = true; }
}
// Applies ONE revision. Returns { ok, conf?, action?, skipped?, error? }. Safe to run twice (same revision = nothing; same booking = found by Channex's booking id).
export function applyRevision(core, item, o) {
  const k = cxGet(core), n = parseRevision(item); o = o || {};
  if (!k.on || !k.propertyId) return { ok: true, skipped: 'off' };
  if (n.propertyId && n.propertyId !== k.propertyId) return { ok: true, skipped: 'other property' };
  if (!n.bookingId) return { ok: false, error: 'The booking has no number.' };
  const c = core.cfg(), name = n.siteName, rev = n.revId || '', existing = findExisting(core, n.bookingId), mark = () => { const k2 = cxGet(core); k2.lastBooking = clock(core); cxPut(core, k2); };
  if (o.onlyMissing && existing.length) return { ok: true, action: 'have' };
  if (existing.length && rev && existing.every(r => r.otaRev === rev)) return { ok: true, conf: existing[0].conf, action: 'same' };
  if (n.status === 'cancel') {
    if (!existing.length) return { ok: true, action: 'none', note: 'cancel for a booking we never had' };
    for (const r0 of existing) {
      const r = core.getRes(r0.id);
      if (r.status === 'reserved') { core.doCancel(r, ME, name + ' cancelled the booking', { noFee: true }); const x = core.getRes(r.id); x.otaRev = rev; core.putRes(x); core.note('bookings', name, 'res:' + r.id, 'Cancelled: reservation ' + r.conf + ', ' + nm(r) + '.'); }
      else if (r.status !== 'cancelled') noteOnce(core, 'alerts', name, 'res:' + r.id, name + ' cancelled reservation ' + r.conf + ' (' + nm(r) + ') but the guest is already ' + (r.status === 'inhouse' ? 'checked in' : r.status) + '. Check it.');
    }
    mark(); return { ok: true, conf: existing[0].conf, action: 'cancelled' };
  }
  const rooms = n.rooms.length ? n.rooms : [{ typeId: '', planId: '', arrive: n.arrive, depart: n.depart, adults: 1, children: 0, amount: n.total, days: {}, guests: [] }];
  const g = n.guest, last = g.last || g.first || 'Guest', first = g.last ? g.first : '';
  if (n.status === 'modify' && existing.length) return modifyBooking(core, c, k, n, rooms, existing, mark);
  let firstConf = existing[0] ? existing[0].conf : '', made = 0;
  rooms.forEach((rm, i) => {
    if (existing.some(r => (r.otaIdx || 0) === i)) return;
    if (!isDay(rm.arrive) || !isDay(rm.depart) || rm.depart <= rm.arrive) throw err(400, 'The dates in the ' + name + ' booking are not usable (' + rm.arrive + ' to ' + rm.depart + ').');
    let type = typeOf(k, rm.typeId), lost = false; if (!type) { type = (liveTypes(core, c)[0] || c.types[0] || {}).code; lost = true; }
    const nts = nightsBetween(rm.arrive, rm.depart), each = Math.round((rm.amount || Math.round((n.total || 0) / rooms.length)) / nts);
    const r = core.resSave({ last: clip(last, 60), first: clip(first, 60), phone: g.phone, email: g.email, addr1: g.address, city: g.city, zip: g.zip, country: g.country, arrive: rm.arrive, depart: rm.depart, type, adults: rm.adults, children: rm.children, rate: each,
      source: clip(name, 30), market: 'OTA', guarantee: n.payModel === 'ota' ? 'Prepaid by ' + name : 'Credit card', payType: n.vcc ? 'Card' : '', cardType: n.vcc ? n.vcc.type : '', cardLast4: n.vcc ? n.vcc.last4 : '', notes: maskCards(n.notes || ''), oversell: true, room: '' }, ME, c);
    const x = core.getRes(r.id); fillRes(core, x, n, rm, i, rev);
    x.history.push({ at: Date.now(), by: 'Channex', what: 'Booked by ' + name + (n.siteCode ? ' (their number ' + n.siteCode + ')' : '') }); core.putRes(x); made++; firstConf = firstConf || x.conf;
    core.note('bookings', name, 'res:' + x.id, (n.status === 'modify' ? 'Changed (we had not seen it): reservation ' : 'New: reservation ') + x.conf + ', ' + nm(x) + ', ' + x.arrive + ' to ' + x.depart + '.');
    if (lost) noteOnce(core, 'alerts', 'Channex', 'res:' + x.id, 'Reservation ' + x.conf + ' from ' + name + ' has a room type Hotel Desk could not match. It was booked as ' + type + ' - check it and map the room in the Channex panel.');
    if (core.availOfType(c, type, rm.arrive > c.bdate ? rm.arrive : c.bdate, rm.depart, 0) < 0) noteOnce(core, 'alerts', 'Channex', 'res:' + x.id, 'Overbooked: ' + name + ' booked ' + type + ' (reservation ' + x.conf + ') but no room was free. It is on the books without a room - fix it today.');
    else if (onlineShort(core, c, type, rm.arrive > c.bdate ? rm.arrive : c.bdate, rm.depart)) noteOnce(core, 'alerts', 'Channex', 'res:' + x.id, 'Overbooked: ' + name + ' booked ' + type + ' (reservation ' + x.conf + ') but no OTA room was free. Give them a walk-in room today.');
  });
  mark(); return { ok: true, conf: firstConf, action: made ? 'new' : 'have' };
}
function modifyBooking(core, c, k, n, rooms, existing, mark) {
  const name = n.siteName, rev = n.revId || '', flag = (r, why) => { const x = core.getRes(r.id); x.history.push({ at: Date.now(), by: 'Channex', what: name + ' changed this booking, but Hotel Desk kept the old stay: ' + why }); x.otaRev = rev; core.putRes(x); core.note('bookings', name, 'res:' + r.id, 'Changed: reservation ' + r.conf + ', ' + nm(r) + '.'); noteOnce(core, 'alerts', 'Channex', 'res:' + r.id, name + ' changed this booking - check it (reservation ' + r.conf + ', ' + nm(r) + ').'); };
  if (existing.length !== rooms.length) { for (const r of existing) flag(r, 'the number of rooms changed (' + existing.length + ' to ' + rooms.length + ')'); mark(); return { ok: true, conf: existing[0].conf, action: 'flagged' }; }
  let applied = 0;
  existing.forEach((r0, i) => {
    const rm = rooms[i], r = core.getRes(r0.id), type = typeOf(k, rm.typeId) || r.type, nts = isDay(rm.arrive) && isDay(rm.depart) && rm.depart > rm.arrive ? nightsBetween(rm.arrive, rm.depart) : 0, ask = 'wants ' + rm.arrive + ' to ' + rm.depart + ', ' + type + ', ' + rm.adults + ' adult(s)';
    if (!nts) return flag(r, 'the new dates are not usable'); if (r.status !== 'reserved') return flag(r, 'the guest is ' + r.status + '. The site ' + ask);
    const each = Math.round((rm.amount || Math.round((n.total || 0) / rooms.length)) / nts), moved = rm.arrive !== r.arrive || rm.depart !== r.depart || type !== r.type;
    const g = n.guest, a = { id: r.id, arrive: rm.arrive, depart: rm.depart, type, adults: rm.adults, children: rm.children, rate: each, oversell: true };
    if (g.last || g.first) { a.last = g.last || g.first; a.first = g.last ? g.first : ''; } if (g.phone) a.phone = g.phone; if (g.email) a.email = g.email;
    if (moved) a.room = r.room && type === r.type && !core.roomProblem(c, r.room, rm.arrive, rm.depart, r.id) ? r.room : '';
    try {
      core.resSave(a, ME, c); const x = core.getRes(r.id); fillRes(core, x, n, rm, i, rev); x.history.push({ at: Date.now(), by: 'Channex', what: name + ' changed the booking (was ' + r.arrive + ' to ' + r.depart + ', ' + r.type + ')' }); core.putRes(x); applied++;
      core.note('bookings', name, 'res:' + x.id, 'Changed: reservation ' + x.conf + ', ' + nm(x) + ', now ' + x.arrive + ' to ' + x.depart + '.');
      if (core.availOfType(c, type, rm.arrive > c.bdate ? rm.arrive : c.bdate, rm.depart, 0) < 0) noteOnce(core, 'alerts', 'Channex', 'res:' + x.id, 'Overbooked: ' + name + ' changed reservation ' + x.conf + ' and no room is free. Fix it today.');
      else if (onlineShort(core, c, type, rm.arrive > c.bdate ? rm.arrive : c.bdate, rm.depart)) noteOnce(core, 'alerts', 'Channex', 'res:' + x.id, 'Overbooked: ' + name + ' changed reservation ' + x.conf + ' and no OTA room is free. Give them a walk-in room today.');
    } catch (e) { flag(r, 'it could not be applied (' + short(e.message, 80) + '). The site ' + ask); }
  });
  mark(); return { ok: true, conf: existing[0].conf, action: applied ? 'modified' : 'flagged' };
}
// Run by hotel.js / the hub for one revision. Never throws: a failure raises a bell alert and answers { ok:false } so the revision is NOT acknowledged and comes again.
export async function hotelAct(core, deps, body) {
  try {
    if (body.act === 'apply') {
      const r = applyRevision(core, body.rev); return r;
    }
    if (body.act === 'message') return await GM.messageIn(core, deps, body.payload);
    return { ok: false, error: 'Unknown action.' };
  } catch (e) {
    const p = parseRevision(body.rev || {}); const text = 'A ' + (p.siteName || 'Channex') + ' booking could not be put on the books (' + short(e.message || e, 100) + '). Hotel Desk will try again; if it keeps failing, look in the ' + (p.siteName || 'Channex') + ' extranet.';
    noteOnce(core, 'alerts', 'Channex', '', text); try { const k = cxGet(core); k.lastError = clip(e.message || e, 200); cxPut(core, k); logAdd(core, 'channex', 'pull', false, k.lastError); } catch (x) { /* kept going */ }
    return { ok: false, error: 'not applied' };
  }
}

/* ---------- "Recover bookings since ...": after an outage, create only what is missing ---------- */
export async function recover(core, deps, since) {
  const k = cxGet(core), cl = deps.client; if (!cl) throw err(400, 'Channex is not set up yet.'); if (!k.on || !k.propertyId) throw err(400, 'Channex is off for this hotel.');
  let when = String(since || '').trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(when)) when += ' 00:00:00'; if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(when) || isNaN(Date.parse(when.replace(' ', 'T') + 'Z'))) throw err(400, 'Type the date to look from, like 2026-12-01.');
  let checked = 0, created = 0, have = 0, failed = 0;
  for (let page = 1; page <= 50; page++) {
    const r = await cl.get('/bookings?filter[property_id]=' + k.propertyId + '&filter[inserted_at][gte]=' + encodeURIComponent(when) + '&pagination[page]=' + page + '&pagination[limit]=100'), list = Array.isArray(r.data) ? r.data : [];
    for (const it of list) {
      checked++; const a = it.attributes || {}, item = { id: a.revision_id || '', type: 'booking_revision', attributes: { ...a, booking_id: a.booking_id || it.id, property_id: a.property_id || k.propertyId } };
      try { const x = applyRevision(core, item, { onlyMissing: true }); if (x.action === 'new') created++; else if (x.action === 'have') have++; } catch (e) { failed++; noteOnce(core, 'alerts', 'Channex', '', 'A booking found by "Recover bookings" could not be put on the books (' + short(e.message, 100) + ').'); }
    }
    if (list.length < 100) break;
  }
  logAdd(core, 'channex', 'recover', !failed, 'since ' + when + ': ' + checked + ' checked, ' + created + ' new, ' + have + ' already here' + (failed ? ', ' + failed + ' failed' : '')); return { checked, created, have, failed };
}

/* ---------- what the master's panel shows (never a secret) ---------- */
export function status(core, c, me) {
  const k = cxGet(core), live = liveTypes(core, c), liveCodes = live.map(t => t.code);
  const rows = live.map(t => ({ type: t.code, name: t.name, rooms: t.count, roomTypeId: k.map.roomTypes[t.code] || '', ratePlanId: k.map.ratePlans[t.code] || '', ok: !!(k.map.roomTypes[t.code] && k.map.ratePlans[t.code]) }));
  const gone = Object.keys(k.map.roomTypes).filter(code => !liveCodes.includes(code)).map(code => ({ type: code, roomTypeId: k.map.roomTypes[code], ratePlanId: k.map.ratePlans[code] || '', note: 'no longer in Hotel Desk' }));
  const mk = markupFor(c, 'channex').pct, perm = !!(me && me.master);
  return { configured: !!core.chxKey, staging: core.chxStaging !== false, hook: !!core.chxHook, on: k.on, msgOn: k.msgOn, canSwitch: perm, propertyId: k.propertyId, markup: mk, rows, gone, pending: core.one("SELECT COUNT(*) n FROM chq WHERE channel='channex'").n,
    lastPush: k.lastPush, lastBooking: k.lastBooking, lastSync: k.lastSync, lastFull: k.lastFull, lastError: k.lastError, unmapped: rows.filter(r => !r.ok).length };
}

/* ---------- the actions (quick part; hotel.js / the test site then run the `task`) ---------- */
export function op(core, name, a, me, c) {
  const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } }), master = () => { if (!me.master) throw err(403, 'Only the master login can do that. Your provider manages this connection.'); };
  if (!['owner', 'manager'].includes(me.role)) throw err(403, 'Only the owner or a manager can see this.');
  if (name === 'chxStatus') return ok({ channex: status(core, c, me) });
  master(); const k = cxGet(core);
  if (name === 'chxSwitch') {
    let task = null;
    if ('markup' in a) { const v = Number(a.markup); if (!Number.isFinite(v) || v < -50 || v > 200) throw err(400, 'The markup must be a percent from -50 to 200.'); c.channels = c.channels || []; let ch = c.channels.find(x => x.id === 'channex'); if (!ch) { ch = { id: 'channex', enabled: false, ids: {}, map: { rooms: [], plans: [] }, markup: 0, commissionPct: 0, currency: 'USD', lastSync: 0, lastPull: 0, lastError: '' }; c.channels.push(ch); }
      if (ch.markup !== Math.round(v * 100) / 100) { ch.markup = Math.round(v * 100) / 100; core.setKv('config', c); core.log(me.username, 'Channex price markup ' + ch.markup + '%'); if (k.on) touchAll(core, c); } }
    if ('on' in a) {
      const want = !!a.on; if (want && !core.chxKey) throw err(400, 'Channex is not set up yet. The Hotel Desk provider must add the Channex key first.');
      if (want && !liveTypes(core, c).length) throw err(400, 'Add rooms and room types first.');
      if (want !== k.on) { k.on = want; if (!want) k.msgOn = false; cxPut(core, k); core.log(me.username, 'Channex turned ' + (want ? 'ON' : 'OFF')); task = { kind: 'channex', act: want ? 'enable' : 'disable' }; if (!want) core.sql.exec("DELETE FROM chq WHERE channel='channex'"); }
    }
    if ('msgOn' in a) { const want = !!a.msgOn; if (want && !(cxGet(core).on)) throw err(400, 'Turn Channex on first.'); const k2 = cxGet(core); if (want !== k2.msgOn) { k2.msgOn = want; cxPut(core, k2); core.log(me.username, 'Channex guest messages ' + (want ? 'ON' : 'OFF')); if (want && !task) task = { kind: 'channex', act: 'msgs' }; } }
    return { ...ok({ channex: status(core, c, me) }), ...(task ? { task } : {}) };
  }
  if (!core.chxKey) throw err(400, 'Channex is not set up yet.'); if (!k.on) throw err(400, 'Channex is off for this hotel.');
  if (name === 'chxSync') return { ...ok(), task: { kind: 'channex', act: 'sync' } };
  if (name === 'chxFull') return { ...ok(), task: { kind: 'channex', act: 'full' } };
  if (name === 'chxRecover') { const w = String(a.since || '').trim(); if (!/^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}.*)?$/.test(w) || isNaN(Date.parse(w.slice(0, 10) + 'T00:00:00Z'))) throw err(400, 'Type the date to look from, like 2026-12-01.'); }
  if (name === 'chxRecover') return { ...ok(), task: { kind: 'channex', act: 'recover', since: clip(a.since, 30) } };
  throw err(400, 'Unknown action.');
}

/* ---------- the tasks and the timer ---------- */
// Moving from Channex's test server to the real one (CHANNEX_BASE changed): the property, room type and rate plan ids of the
// old server mean nothing on the new one, so they are dropped and this hotel is set up again on the new server, then sent in full.
// Hotels made before this check have no base saved: they were on the test server.
export async function serverCheck(core, c, deps) {
  const k = cxGet(core), was = k.base || DEFAULT_BASE; if (!deps || !deps.base) return false;
  if (!k.propertyId) { if (k.base !== deps.base) { k.base = deps.base; cxPut(core, k); } return false; }
  if (was === deps.base) { if (!k.base) { k.base = deps.base; cxPut(core, k); } return false; }
  const old = k.propertyId; const fresh = { ...k, base: deps.base, propertyId: '', groupId: '', map: { roomTypes: {}, ratePlans: {} }, hash: {}, lastFull: '', lastError: '' };
  cxPut(core, fresh); core.sql.exec('DELETE FROM chxsnap');
  logAdd(core, 'channex', 'sync', true, 'moved to ' + (isStaging(deps.base) ? 'the test server' : 'the real server') + ' (old property ' + clip(old, 40) + ' left behind)');
  if (!fresh.on) return true;
  await contentSync(core, c, deps); await dirSet(core, deps, true);
  try { await ensureWebhook(core, deps); } catch (e) { const k2 = cxGet(core); k2.lastError = 'Webhook: ' + clip(e.message, 150); cxPut(core, k2); }
  await sendAri(core, c, deps, { full: true });   // everything once on the new server, whichever button or timer noticed the move
  return true;
}
async function dirSet(core, deps, on) { const k = cxGet(core); if (k.propertyId) await deps.dir('/internal/channex/set', 'POST', { hotel: core.hotelId, propertyId: k.propertyId, on }); }
export async function run(core, task, deps) {
  const c = core.cfg(), me = { master: true, role: 'owner' }, fin = x => ({ channex: status(core, c, me), ...x });
  if (task.act === 'reply') return GM.sendReply(core, deps, task.msgId);
  if (!deps || !deps.client) return fin({ chxError: 'Channex is not set up yet.' });
  const k0 = cxGet(core); if (!k0.on && task.act !== 'disable') return fin({ chxError: 'Channex is off for this hotel.' });
  try {
    if (task.act !== 'disable') await serverCheck(core, c, deps);
    if (task.act === 'disable') { await dirSet(core, deps, false); return fin({ done: 'off' }); }
    if (task.act === 'enable') {
      const made = await contentSync(core, c, deps); await dirSet(core, deps, true); let hook = { ok: false };
      try { hook = await ensureWebhook(core, deps); } catch (e) { const k = cxGet(core); k.lastError = 'Webhook: ' + clip(e.message, 150); cxPut(core, k); }
      const sent = await sendAri(core, c, deps, { full: true }); let msgs = null; if (cxGet(core).msgOn) msgs = await GM.catchup(core, deps);
      return fin({ made, hook: hook.ok, sent, msgs, ...(sent.sent ? {} : { chxError: sent.reason }) });
    }
    if (task.act === 'msgs') { const m = await GM.catchup(core, deps); return fin({ msgs: m }); }
    if (task.act === 'sync') { const made = await contentSync(core, c, deps); let hook = { ok: false }; try { hook = await ensureWebhook(core, deps); } catch (e) { /* shown in lastError next time */ } const sent = await sendAri(core, c, deps, {}); let m = null; if (cxGet(core).msgOn) m = await GM.catchup(core, deps); return fin({ made, hook: hook.ok, sent, msgs: m, ...(sent.sent ? {} : { chxError: sent.reason }) }); }
    if (task.act === 'full') { const made = await contentSync(core, c, deps); const sent = await sendAri(core, c, deps, { full: true }); return fin({ made, sent, ...(sent.sent ? {} : { chxError: sent.reason }) }); }
    if (task.act === 'recover') { const r = await recover(core, deps, task.since); return fin({ recovered: r }); }
  } catch (e) {
    if (e.deferred) return fin({ chxError: e.message });
    const msg = clip(deps.client.scrub ? deps.client.scrub(e.message || e) : e.message, 200), k = cxGet(core); k.lastError = msg; cxPut(core, k); logAdd(core, 'channex', 'sync', false, msg); return fin({ chxError: msg });
  }
  return fin({});
}
// The 15-minute timer for this hotel (hotel.js, kind 'cron'): send what is waiting, a full send once the business date moved on (after the night audit), read messages we may have missed.
export async function tick(core, deps, hotel) {
  try { GM.purge(core); } catch (e) { /* next time */ }
  const k = cxGet(core); if (!k.on || !k.propertyId) return { skipped: true }; if (!deps || !deps.client) return { skipped: true, why: 'no key' };
  core.hotelId = hotel.id; core.hotelTz = hotel.tz || core.hotelTz; core.setKv('chxhotel', { id: hotel.id, name: hotel.name, tz: hotel.tz, slug: hotel.slug, origin: core.origin || '' });
  const c = core.cfg(); let sent = null, m = null;
  try { await serverCheck(core, c, deps); } catch (e) { const k2 = cxGet(core); k2.lastError = clip(e.message, 150); cxPut(core, k2); return { sent: { sent: false, reason: k2.lastError } }; }
  try { sent = await sendAri(core, c, deps, { full: cxGet(core).lastFull !== c.bdate }); } catch (e) { sent = { sent: false, reason: clip(e.message, 100) }; }
  try { if (cxGet(core).msgOn) m = await GM.catchup(core, deps); } catch (e) { /* tried again in 15 minutes */ }
  return { sent, msgs: m };
}
export const counts = (core, me) => { try { return GM.counts(core, me); } catch (e) { return null; } };
