// Hotel Desk: the channel manager. Everything that talks to other booking sites lives here (with the adapters hotel-ota-*.js).
//   1. The adapter interface for two-way connections (Booking.com, Expedia, Agoda, and a "Test channel" used in tests):
//        adapter = { id, name, partner, fields[], buildAri(ctx, changes), buildPull(ctx), parseReservations(text, ctx), buildAck(ctx, list), mask(ctx, msg) }
//      pushAri / pullReservations / ackReservation below call them. REAL SENDING IS OFF: an adapter is "approved" only when its `approved` flag is true,
//      and none of the three are, so nothing is ever sent to Booking.com, Expedia or Agoda until we have their connectivity-partner approval.
//   2. The change queue: every booking, cancellation, block, rate or restriction change adds "type + dates" to the queue of each channel that is on.
//      The message is built from the ARI at send (or preview) time, so it always carries the newest numbers.
//   3. Calendar feeds (iCal): export links per room type or room, and import of other sites' calendar links as "channel holds".
//   4. Conflicts: nights where the hotel has sold more rooms than it has (for example a channel hold on top of a booking).
import { adapter as booking } from './hotel-ota-booking.js';
import { adapter as expedia } from './hotel-ota-expedia.js';
import { adapter as agoda } from './hotel-ota-agoda.js';
import { adapter as channex } from './hotel-ota-channex.js';
import { parseIcal, buildIcal, feedUrlProblem } from './hotel-ical.js';
import { ctxFor, availAt, nightRateFor, restrAt, addDays, nightsBetween, isDay, typeInfoOf, onlineAvail, onlineShort, otaStopped, placesOf } from './hotel-ari.js';
import { parseXml, deepAll } from './hotel-xml.js';
import * as nc from 'node:crypto';

// Owner, Dec 18 2026 (Indiana): a booking PREPAID through the OTA (Booking.com, Expedia, ...) is tax exempt automatically - the OTA already
// collected the tax - so staff do not have to tick it. Done once, when Hotel Desk first sees it prepaid; a manager can still untick it. Pay-at-the-hotel
// bookings keep their tax.
export function otaTaxFree(x, name) {
  if (x.payModel !== 'ota' || x.otaTaxAuto) return;
  x.otaTaxAuto = true; x.taxExempt = true;
  (x.history = x.history || []).push({ at: Date.now(), by: 'Hotel Desk', what: 'Tax exempt: prepaid by ' + (name || 'the booking site') + ', which already collected the tax' });
}

const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }

/* ---------- the adapters ---------- */
export const ADAPTERS = { booking, expedia, agoda, channex };   // channex is hidden from the Channels list: it has its own panel (hotel-channex.js) and a switch only the master login can turn on
export const registerAdapter = a => { ADAPTERS[a.id] = a; };
export const adapterList = () => Object.values(ADAPTERS).filter(a => !a.hidden);
// A channel that only exists for tests: JSON instead of XML, and it may "send" through a transport the test gives it.
export const TEST_ADAPTER = {
  id: 'test', name: 'Test channel', partner: 'nothing (test only)', hidden: true, approved: true, fields: [{ key: 'hotelId', label: 'Test hotel ID', secret: false }, { key: 'token', label: 'Test token', secret: true }],
  roomIdLabel: 'Test room ID', rateIdLabel: 'Test rate ID',
  buildAri: (ctx, changes) => changes.length ? [{ kind: 'ari', method: 'POST', url: 'test://ari', headers: {}, body: JSON.stringify({ hotel: ctx.cfg.ids.hotelId || '', changes }) }] : [],
  buildPull: () => ({ kind: 'pull', method: 'GET', url: 'test://reservations', headers: {}, body: '' }),
  parseReservations: text => (JSON.parse(text).reservations || []).map(r => ({ channel: 'test', ackIds: [r.otaId], ...r })),
  buildAck: (ctx, list) => ({ kind: 'ack', method: 'POST', url: 'test://ack', headers: {}, body: JSON.stringify({ ids: list.map(r => r.otaId) }) }),
  mask: (ctx, m) => m
};
const NOT_APPROVED = a => 'Real sending is turned off. ' + a.name + ' must first give us ' + a.partner + '. Until then, use "Preview the message" to see exactly what we would send.';

/* ---------- channel settings (no secrets here: those are in their own place and never sent back to the screen) ---------- */
export const chBlank = id => ({ id, enabled: false, ids: {}, map: { rooms: [], plans: [] }, markup: 0, commissionPct: 0, currency: 'USD', lastSync: 0, lastPull: 0, lastError: '' });
export const chOf = (c, id) => (c.channels || []).find(x => x.id === id) || null;
export const secretsOf = core => core.kv('chsecrets', {});
export function chStatus(c, ch) {
  const a = ADAPTERS[ch.id]; if (!a) return 'unknown';
  return a.approved ? (ch.enabled ? 'on' : 'ready') : 'not connected';
}
export const chPublic = (core, c, ch) => {
  const a = ADAPTERS[ch.id], sec = secretsOf(core)[ch.id] || {};
  return { ...ch, name: a ? a.name : ch.id, partner: a ? a.partner : '', approved: !!(a && a.approved), status: chStatus(c, ch), fields: a ? a.fields.map(f => ({ key: f.key, label: f.label, secret: !!f.secret, has: f.secret ? !!sec[f.key] : undefined })) : [], roomIdLabel: a && a.roomIdLabel, rateIdLabel: a && a.rateIdLabel, pending: core.one('SELECT COUNT(*) n FROM chq WHERE channel=?', ch.id).n };
};
// What a screen may know about the channels: every adapter, filled in with what the hotel typed. Secrets are never included.
export function channelsPublic(core, c) {
  const have = c.channels || [];
  return adapterList().map(a => chPublic(core, c, have.find(x => x.id === a.id) || chNew(c, a.id)));
}
// A channel with no settings yet starts with what "Same for all OTAs" set on the OTA page.
const chNew = (c, id) => { const x = chBlank(id); if (c.otaAll) { x.markup = c.otaAll.pct || 0; if (c.otaAll.amt) x.markupAmt = c.otaAll.amt; } return x; };
export function chSave(core, c, a, me) {
  const ad = ADAPTERS[a.id]; if (!ad) throw err(400, 'That channel is not known.');
  c.channels = c.channels || []; let ch = c.channels.find(x => x.id === ad.id); if (!ch) { ch = chNew(c, ad.id); c.channels.push(ch); }
  if ('ids' in a) { ch.ids = {}; for (const f of ad.fields) if (!f.secret) ch.ids[f.key] = clip((a.ids || {})[f.key], 60); }
  if ('map' in a) {
    const m = a.map || {}, rooms = [], plans = []; const seenT = new Set();
    for (const x of Array.isArray(m.rooms) ? m.rooms : []) { const type = clip(x.type, 8).toUpperCase(), room = clip(x.room, 40); if (!type && !room) continue; if (!c.types.some(t => t.code === type)) throw err(400, 'Pick one of our room types for each mapped room.'); if (!room) throw err(400, 'Type the ' + ad.name + ' room ID for ' + type + '.'); if (seenT.has(type)) throw err(400, type + ' is mapped twice. Each of our room types maps to one ' + ad.name + ' room.'); seenT.add(type); rooms.push({ type, room }); }
    const seenP = new Set(); for (const x of Array.isArray(m.plans) ? m.plans : []) { const plan = clip(x.plan, 20), rate = clip(x.rate, 40); if (!plan && !rate) continue; if (!c.selling.plans.some(p => p.id === plan)) throw err(400, 'Pick one of our rate plans for each mapped rate.'); if (!rate) throw err(400, 'Type the ' + ad.name + ' rate plan ID for ' + plan + '.'); if (seenP.has(plan)) throw err(400, plan + ' is mapped twice.'); seenP.add(plan); plans.push({ plan, rate }); }
    ch.map = { rooms, plans };
  }
  if ('markup' in a) { const v = Number(a.markup); if (!Number.isFinite(v) || v < -50 || v > 200) throw err(400, 'The markup must be a percent from -50 to 200.'); ch.markup = Math.round(v * 100) / 100; }
  if ('commissionPct' in a) { const v = Number(a.commissionPct); if (!Number.isFinite(v) || v < 0 || v > 50) throw err(400, 'The commission must be a percent from 0 to 50.'); ch.commissionPct = Math.round(v * 100) / 100; }
  if ('currency' in a) { const v = String(a.currency || '').trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(v)) throw err(400, 'The currency is a 3-letter code such as USD.'); ch.currency = v; }
  if (a.secrets && typeof a.secrets === 'object') { const all = secretsOf(core), mine = all[ad.id] || {}; for (const f of ad.fields) if (f.secret && typeof a.secrets[f.key] === 'string' && a.secrets[f.key].trim()) mine[f.key] = a.secrets[f.key].trim().slice(0, 200); all[ad.id] = mine; core.setKv('chsecrets', all); }
  if (a.clearSecrets) { const all = secretsOf(core); delete all[ad.id]; core.setKv('chsecrets', all); }
  if ('enabled' in a) { ch.enabled = !!a.enabled; if (ch.enabled && !ch.map.rooms.length) throw err(400, 'Map at least one room type before turning ' + ad.name + ' on.'); }
  core.setKv('config', c); core.log(me.username, 'channel settings ' + ad.id);
  if (ch.enabled) { for (const m of ch.map.rooms) enqueueFor(core, c, ch, m.type, c.bdate, addDays(c.bdate, 364)); }
  return ch;
}

/* ---------- the change queue ---------- */
export function logAdd(core, channel, kind, ok, msg) { core.sql.exec('INSERT INTO chlog(at,channel,kind,ok,msg) VALUES(?,?,?,?,?)', now(), channel, kind, ok ? 1 : 0, String(msg).slice(0, 400)); core.sql.exec('DELETE FROM chlog WHERE id < (SELECT MAX(id) - 1500 FROM chlog)'); }
function enqueueFor(core, c, ch, type, from, to) {
  if (!ch.enabled || !ch.map.rooms.some(m => m.type === type)) return;
  const lim = addDays(c.bdate, 540); if (from < c.bdate) from = c.bdate; if (to > lim) to = lim; if (to < from) return;
  const over = core.rows('SELECT id, start, end FROM chq WHERE channel=? AND type=? AND start<=? AND end>=?', ch.id, type, addDays(to, 1), addDays(from, -1));
  for (const o of over) { if (o.start < from) from = o.start; if (o.end > to) to = o.end; core.sql.exec('DELETE FROM chq WHERE id=?', o.id); }
  core.sql.exec('INSERT INTO chq(channel,type,start,end,at) VALUES(?,?,?,?,?)', ch.id, type, from, to, now());
  if (core.one('SELECT COUNT(*) n FROM chq WHERE channel=?', ch.id).n > 400) { const r = core.one('SELECT MIN(start) a, MAX(end) b FROM chq WHERE channel=? AND type=?', ch.id, type); core.sql.exec('DELETE FROM chq WHERE channel=? AND type=?', ch.id, type); core.sql.exec('INSERT INTO chq(channel,type,start,end,at) VALUES(?,?,?,?,?)', ch.id, type, r.a, r.b, now()); }
}
// Channex (hotel-channex.js) keeps its own on/off switch and room type mapping in the hotel's kv "channex"; its waiting changes use the same queue (channel "channex").
export const chxLive = core => { try { const k = core.kv('channex', null); return !!(k && k.on && k.propertyId); } catch (e) { return false; } };
export const queueWanted = (core, c) => (c.channels || []).some(x => x.enabled) || chxLive(core);
export const chxPseudo = core => { const k = core.kv('channex', null) || {}; return { id: 'channex', enabled: true, map: { rooms: Object.keys((k.map || {}).roomTypes || {}).map(type => ({ type, room: k.map.roomTypes[type] })), plans: [] }, markup: 0, currency: 'USD' }; };
// "These nights of this room type changed" -> a delta for every channel that is on. `toExclusive` is the departure day.
export function touchAri(core, c, type, from, toExclusive) {
  const chx = chxLive(core); if (!chx && !(c.channels || []).some(x => x.enabled)) return;
  const to = addDays(toExclusive, -1); for (const ch of (c.channels || [])) if (ch.enabled) enqueueFor(core, c, ch, type, from, to < from ? from : to);
  if (chx) enqueueFor(core, c, chxPseudo(core), type, from, to < from ? from : to);
}
export const touchAll = (core, c) => { for (const t of c.types) touchAri(core, c, t.code, c.bdate, addDays(c.bdate, 365)); };

/* ---------- turning the queue into messages ---------- */
function compress(days, keyFn) { const out = []; for (const d of days) { const last = out[out.length - 1]; if (last && last.to === addDays(d.d, -1) && keyFn(last) === keyFn(d)) last.to = d.d; else out.push({ ...d, from: d.d, to: d.d }); } return out; }
// The ARI numbers for some ranges, as the "changes" an adapter turns into its message. One entry per mapped room type, rate plan and run of equal days.
export function changesFor(core, c, ch, ranges) {
  const out = [], plans = ch.map.plans.length ? ch.map.plans : [];
  for (const rg of ranges) {
    const m = ch.map.rooms.find(x => x.type === rg.type); if (!m) continue;
    const cx = ctxFor(core, c, rg.from, addDays(rg.to, 1)), list = plans.length ? plans : [{ plan: 'BAR', rate: '' }];
    for (const p of list) {
      const days = []; for (let d = rg.from; d <= rg.to; d = addDays(d, 1)) { const r = restrAt(cx, rg.type, d, p.plan, 'ota'), nr = nightRateFor(core, c, cx, rg.type, d, p.plan, ch.id); days.push({ d, avail: Math.max(0, availAt(core, c, cx, rg.type, d, ch.id)), rate: nr.v, minstay: r.minstay, maxstay: r.maxstay, cta: r.cta, ctd: r.ctd, stop: r.stop }); }
      for (const g of compress(days, x => [x.avail, x.rate, x.minstay, x.maxstay, x.cta, x.ctd, x.stop].join('|'))) out.push({ type: rg.type, chRoom: m.room, plan: p.plan, chRate: p.rate, from: g.from, to: g.to, avail: g.avail, rate: g.rate, minstay: g.minstay, maxstay: g.maxstay, cta: g.cta, ctd: g.ctd, stop: g.stop, currency: ch.currency });
    }
  }
  return out;
}
const ctxOf = (core, c, ch) => ({ cfg: ch, now: now(), hotel: c.name });
export function queueRanges(core, ch, limit) { return core.rows('SELECT id, type, start, end FROM chq WHERE channel=? ORDER BY id LIMIT ?', ch.id, limit || 200).map(x => ({ id: x.id, type: x.type, from: x.start, to: x.end })); }
// The dry run: the messages we WOULD send for what is waiting in the queue (or for a chosen type and dates). Sign-in details are masked. Nothing is sent.
export function preview(core, c, id, o) {
  const ad = ADAPTERS[id], ch = chOf(c, id); if (!ad || !ch) throw err(400, 'Save the channel settings first.');
  const ctx = ctxOf(core, c, ch); let ranges;
  if (o && o.type && isDay(o.from) && isDay(o.to) && o.to >= o.from) ranges = [{ type: o.type, from: o.from, to: o.to > addDays(o.from, 120) ? addDays(o.from, 120) : o.to }]; else ranges = queueRanges(core, ch, 60);
  if (!ranges.length) ranges = ch.map.rooms.map(m => ({ type: m.type, from: c.bdate, to: addDays(c.bdate, 13) }));   // nothing waiting: show what the next two weeks would look like
  if (!ch.map.rooms.length) return { messages: [], note: 'Map at least one room type first.', pending: 0 };
  const changes = changesFor(core, c, ch, ranges), msgs = ad.buildAri(ctx, changes).map(m => ad.mask(ctx, m));
  const pull = ad.buildPull ? ad.mask(ctx, ad.buildPull(ctx)) : null;
  return { messages: msgs, pull, pending: core.one('SELECT COUNT(*) n FROM chq WHERE channel=?', id).n, ranges: ranges.length, changes: changes.length, canSend: !!ad.approved, note: ad.approved ? '' : NOT_APPROVED(ad) };
}
/* pushAri(changes): send the waiting changes through `transport` ({ send(msg) -> {status, text} }). Refused unless the adapter is approved. */
export async function pushAri(core, c, id, transport) {
  const ad = ADAPTERS[id], ch = chOf(c, id); if (!ad || !ch) throw err(400, 'That channel is not set up.');
  if (!ad.approved || !transport) { logAdd(core, id, 'push', false, 'Not sent. ' + NOT_APPROVED(ad)); return { sent: false, reason: NOT_APPROVED(ad) }; }
  if (!ch.enabled) return { sent: false, reason: 'The channel is off.' };
  const rows = queueRanges(core, ch, 60); if (!rows.length) return { sent: true, messages: 0 };
  const msgs = ad.buildAri(ctxOf(core, c, ch), changesFor(core, c, ch, rows)); let sent = 0;
  try { for (const m of msgs) { const r = await transport.send(m); if (r.status >= 300) throw new Error('The channel answered ' + r.status + '.'); sent++; } }
  catch (e) { ch.lastError = String(e.message || e).slice(0, 200); core.setKv('config', c); logAdd(core, id, 'push', false, ch.lastError); return { sent: false, reason: ch.lastError }; }
  for (const r of rows) core.sql.exec('DELETE FROM chq WHERE id=?', r.id);
  ch.lastSync = now(); ch.lastError = ''; core.setKv('config', c); logAdd(core, id, 'push', true, sent + ' message(s), ' + rows.length + ' change(s)'); return { sent: true, messages: sent };
}
/* pullReservations() then ackReservation(): fetch new bookings, put them on the books, then tell the channel we have them. */
export async function pullReservations(core, c, id, transport, me) {
  const ad = ADAPTERS[id], ch = chOf(c, id); if (!ad || !ch) throw err(400, 'That channel is not set up.');
  if (!ad.approved || !transport) { logAdd(core, id, 'pull', false, 'Not fetched. ' + NOT_APPROVED(ad)); return { pulled: false, reason: NOT_APPROVED(ad) }; }
  const ctx = ctxOf(core, c, ch); let r = await transport.send(ad.buildPull(ctx)); if (r.status >= 300) throw err(502, 'The channel answered ' + r.status + '.');
  if (ad.buildDetail) {   // a two-step channel (Agoda): the first answer lists booking numbers, the second has the details
    const ids = deepAll(parseXml(r.text), 'booking').map(x => x.attrs.booking_id).filter(Boolean); if (!ids.length) { ch.lastPull = now(); core.setKv('config', c); return { pulled: true, imported: 0, problems: [] }; }
    r = await transport.send(ad.buildDetail(ctx, ids)); if (r.status >= 300) throw err(502, 'The channel answered ' + r.status + '.');
  }
  const list = ad.parseReservations(r.text, ctx), done = [], problems = [], confs = {};
  for (const n of list) { const x = importOta(core, c, ch, n, me || { username: ad.name }); if (x.ok) { done.push(n); confs[n.otaId] = x.conf; } else problems.push({ otaId: n.otaId, error: x.error }); }
  ch.lastPull = now(); core.setKv('config', c); logAdd(core, id, 'pull', !problems.length, done.length + ' imported' + (problems.length ? ', ' + problems.length + ' need attention: ' + problems.map(p => p.otaId + ' ' + p.error).join('; ') : ''));
  if (done.length) await ackReservation(core, c, id, transport, done, confs);
  return { pulled: true, imported: done.length, problems };
}
export async function ackReservation(core, c, id, transport, list, confs) {
  const ad = ADAPTERS[id], ch = chOf(c, id); if (!ad.approved || !transport) return { acked: false };
  const r = await transport.send(ad.buildAck(ctxOf(core, c, ch), list, { confs })); logAdd(core, id, 'ack', r.status < 300, list.length + ' booking(s) acknowledged'); return { acked: r.status < 300 };
}
// The dry run for the other direction: what a sample message from the channel would become, without putting anything on the books.
export function parsePreview(core, c, id, text) {
  const ad = ADAPTERS[id], ch = chOf(c, id) || chBlank(id); if (!ad) throw err(400, 'That channel is not known.');
  let list; try { list = ad.parseReservations(String(text || ''), ctxOf(core, c, ch)); } catch (e) { throw err(400, 'That message could not be read: ' + String(e.message || e).slice(0, 160)); }
  return list.map(n => ({ ...n, mapped: !!ch.map.rooms.find(m => m.room === n.chRoom) }));
}

/* ---------- a reservation that came from a channel ---------- */
// Returns { ok, conf } or { ok:false, error }. Safe to run twice for the same booking (it is found by the channel's own number).
export function importOta(core, c, ch, n, me) {
  const ad = ADAPTERS[n.channel] || ADAPTERS[ch.id], name = ad ? ad.name : n.channel;
  const existing = core.rows('SELECT data FROM res WHERE data LIKE ?', '%"otaRes":' + JSON.stringify(String(n.otaId)) + '%').map(x => JSON.parse(x.data)).filter(r => r.channel === (n.channel || ch.id));
  const mapped = ch.map.rooms.find(m => m.room === String(n.chRoom));
  try {
    if (n.status === 'cancel') {
      if (!existing.length) return { ok: true, conf: '', note: 'cancel for a booking we never had' };
      for (const r of existing) if (r.status === 'reserved') { core.doCancel(r, me, name + ' cancelled the booking', { noFee: true }); core.note('bookings', name, 'res:' + r.id, 'Cancelled: reservation ' + r.conf + ', ' + clip(r.last, 40) + (r.first ? ', ' + clip(r.first, 30) : '') + '.'); }
      return { ok: true, conf: existing[0].conf };
    }
    if (!mapped) core.note('bookings', name, '', 'Reservation ' + clip(n.otaId, 30) + ' from ' + name + ' has a room type or rate we could not match. Check it.');
    if (!mapped) return { ok: false, error: 'The room ID ' + n.chRoom + ' is not mapped to one of our room types. Map it in Channels, then fetch again.' };
    if (!isDay(n.arrive) || !isDay(n.depart) || n.depart <= n.arrive) return { ok: false, error: 'The dates in the booking are not usable.' };
    const nts = nightsBetween(n.arrive, n.depart), rooms = Math.max(1, n.rooms || 1), each = Math.round((n.total || 0) / nts / rooms), g = n.guest || {};
    const fill = r => { r.channel = n.channel || ch.id; r.otaRes = String(n.otaId); r.otaTotal = n.total || 0; r.otaCurrency = n.currency || ''; r.payModel = n.payModel || ''; otaTaxFree(r, name); if (n.commission) r.commission = { pct: n.commission.pct || 0, amount: n.commission.amount || 0, who: name }; if (n.vcc && n.vcc.last4) r.vcc = { type: clip(n.vcc.type, 10), last4: String(n.vcc.last4).replace(/\D/g, '').slice(-4) }; };
    if (n.status === 'modify' && existing.length) {
      const r0 = existing[0]; if (r0.status !== 'reserved') return { ok: true, conf: r0.conf, note: 'not changed (' + r0.status + ')' };
      const old = JSON.stringify([r0.arrive, r0.depart, r0.type]);
      const r = core.resSave({ id: r0.id, arrive: n.arrive, depart: n.depart, type: mapped.type, adults: n.adults, children: n.children || 0, rate: each, oversell: true, last: g.last || r0.last, first: g.first || r0.first, phone: g.phone || r0.phone, email: g.email || r0.email, room: '' }, { ...me, internal: true }, c);
      const x = core.getRes(r.id); fill(x); x.history.push({ at: now(), by: me.username, what: name + ' changed the booking (was ' + old + ')' }); core.putRes(x); core.note('bookings', name, 'res:' + x.id, 'Changed: reservation ' + x.conf + ', ' + clip(x.last, 40) + (x.first ? ', ' + clip(x.first, 30) : '') + ', now ' + x.arrive + ' to ' + x.depart + '.'); return { ok: true, conf: x.conf };
    }
    if (existing.length) return { ok: true, conf: existing[0].conf, note: 'already on the books' };
    let first = ''; for (let i = 0; i < rooms; i++) {
      const r = core.resSave({ last: clip(g.last, 60) || 'Guest', first: clip(g.first, 60), phone: clip(g.phone, 30), email: clip(g.email, 100), arrive: n.arrive, depart: n.depart, type: mapped.type, adults: n.adults || 1, children: n.children || 0, rate: each,
        source: name, market: 'OTA', guarantee: n.payModel === 'ota' ? 'Prepaid by ' + name : 'Credit card', payType: n.vcc && n.vcc.last4 ? 'Card' : '', cardType: n.vcc ? clip(n.vcc.type, 10) : '', cardLast4: n.vcc ? n.vcc.last4 : '', notes: n.remarks || '', oversell: true, room: '' }, me, c);
      const x = core.getRes(r.id); fill(x); x.history.push({ at: now(), by: me.username, what: 'Booked by ' + name + ' (their number ' + n.otaId + ')' }); core.putRes(x); first = first || x.conf;
      if (onlineShort(core, c, x.type, x.arrive > c.bdate ? x.arrive : c.bdate, x.depart)) core.note('alerts', name, 'res:' + x.id, 'Overbooked: ' + name + ' booked ' + x.type + ' (reservation ' + x.conf + ') but no OTA room was free. Give them a walk-in room today.');
      core.note('bookings', name, 'res:' + x.id, 'New: reservation ' + x.conf + ', ' + clip(x.last, 40) + (x.first ? ', ' + clip(x.first, 30) : '') + ', ' + x.arrive + ' to ' + x.depart + '.');
    }
    return { ok: true, conf: first };
  } catch (e) { if (e.code) return { ok: false, error: e.message }; throw e; }
}

/* ---------- calendar feeds (iCal) ---------- */
export const feeds = core => core.rows('SELECT id, data FROM feeds ORDER BY id').map(r => ({ ...JSON.parse(r.data), id: r.id }));
export const feedGet = (core, id) => { const r = core.one('SELECT id, data FROM feeds WHERE id=?', Number(id) || 0); return r ? { ...JSON.parse(r.data), id: r.id } : null; };
function feedPut(core, f) { const { id, ...d } = f; core.sql.exec('UPDATE feeds SET data=? WHERE id=?', JSON.stringify(d), id); }
export function feedSave(core, c, a, me) {
  const old = a.id ? feedGet(core, a.id) : null; if (a.id && !old) throw err(404, 'That calendar link was not found.');
  const f = old || { name: '', scope: 'type', type: '', room: '', url: '', active: true, lastSync: 0, lastOk: 0, lastError: '', count: 0 };
  if ('name' in a) f.name = clip(a.name, 60); if ('url' in a) f.url = clip(a.url, 1000); if ('active' in a) f.active = !!a.active;
  if ('scope' in a) f.scope = a.scope === 'room' ? 'room' : 'type'; if ('type' in a) f.type = clip(a.type, 8).toUpperCase(); if ('room' in a) f.room = clip(a.room, 10);
  if (f.scope === 'room') { const rm = c.rooms.find(r => r.no === f.room); if (!rm) throw err(400, 'Pick the room this calendar blocks.'); f.type = rm.type; } else { f.room = ''; if (!c.types.some(t => t.code === f.type)) throw err(400, 'Pick the room type this calendar blocks.'); }
  const bad = feedUrlProblem(f.url); if (bad) throw err(400, bad); if (!f.name) f.name = (f.scope === 'room' ? 'Room ' + f.room : f.type) + ' calendar';
  if (!old) { core.sql.exec('INSERT INTO feeds(data) VALUES(?)', JSON.stringify(f)); f.id = core.one('SELECT MAX(id) n FROM feeds').n; } else feedPut(core, f);
  if (!f.active) releaseFeed(core, c, f.id);
  core.log(me.username, 'calendar link ' + f.name); return f;
}
export function feedDelete(core, c, id) { releaseFeed(core, c, id); core.sql.exec('DELETE FROM feeds WHERE id=?', Number(id) || 0); }
function releaseFeed(core, c, id) { for (const h of core.rows('SELECT * FROM holds WHERE feed=?', id)) touchAri(core, c, h.type, h.start, h.end); core.sql.exec('DELETE FROM holds WHERE feed=?', id); }
// Puts the events of one fetched calendar on the books as holds. Same events again change nothing; events that are gone release their nights.
export function applyFeed(core, c, f, text, at) {
  if (!/BEGIN:VCALENDAR/i.test(String(text || ''))) throw err(502, 'That link did not give a calendar.');
  const tz = core.hotelTz || 'UTC', today = c.bdate, ev = new Map();
  for (const e of parseIcal(text, { tz })) { if (e.cancelled || e.end <= today) continue; ev.set(e.uid, e); }
  const have = new Map(core.rows('SELECT * FROM holds WHERE feed=?', f.id).map(h => [h.uid, h])); let added = 0, changed = 0, removed = 0;
  for (const [uid, e] of ev) {
    const h = have.get(uid), summary = clip(e.summary, 120);
    if (!h) { core.sql.exec('INSERT INTO holds(feed,uid,type,room,start,end,summary,seen) VALUES(?,?,?,?,?,?,?,?)', f.id, uid, f.type, f.room || '', e.start, e.end, summary, at); added++; touchAri(core, c, f.type, e.start, e.end); }
    else { if (h.start !== e.start || h.end !== e.end || h.summary !== summary) { changed++; touchAri(core, c, f.type, h.start, h.end); touchAri(core, c, f.type, e.start, e.end); } core.sql.exec('UPDATE holds SET start=?, end=?, summary=?, seen=?, type=?, room=? WHERE id=?', e.start, e.end, summary, at, f.type, f.room || '', h.id); }
  }
  for (const h of have.values()) if (!ev.has(h.uid)) { core.sql.exec('DELETE FROM holds WHERE id=?', h.id); removed++; touchAri(core, c, h.type, h.start, h.end); }
  return { added, changed, removed, total: ev.size };
}
export async function syncFeed(core, c, f, fetchFn, at) {
  at = at || now(); let res = { ok: false };
  try {
    const bad = feedUrlProblem(f.url); if (bad) throw new Error(bad);
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 10000);
    let r; try { r = await fetchFn(f.url, { signal: ctl.signal, headers: { 'User-Agent': 'HotelDesk-calendar/1.0', Accept: 'text/calendar' }, redirect: 'follow' }); } finally { clearTimeout(timer); }
    if (!r.ok) throw new Error('The other site answered ' + r.status + '.');
    const text = await r.text(); if (text.length > 2e6) throw new Error('The calendar is too big.');
    const x = applyFeed(core, c, f, text, at); if (x.added || x.changed || x.removed) core.note('bookings', 'Calendar', '', clip(f.name, 40) + ': ' + x.added + ' new, ' + x.changed + ' changed, ' + x.removed + ' released.'); f.lastOk = at; f.lastError = ''; f.count = x.total; res = { ok: true, ...x };
    logAdd(core, 'ical', 'import', true, f.name + ': ' + x.added + ' new, ' + x.changed + ' changed, ' + x.removed + ' released');
  } catch (e) { f.lastError = String(e && e.message || e).slice(0, 200); res = { ok: false, error: f.lastError }; logAdd(core, 'ical', 'import', false, f.name + ': ' + f.lastError); }   // a failed fetch never releases anything
  f.lastSync = at; feedPut(core, f); return res;
}
export async function syncAllFeeds(core, c, fetchFn, only) {
  const out = []; for (const f of feeds(core)) { if (!f.active || (only && f.id !== Number(only))) continue; out.push({ id: f.id, name: f.name, ...(await syncFeed(core, c, f, fetchFn)) }); } return out;
}
/* The links other sites use to read OUR calendar. A secret token is in each address. */
export function icalTokens(core, c, withRooms) {
  const map = core.kv('icalTokens', {}), inv = {}; for (const [t, v] of Object.entries(map)) inv[v.kind + ':' + v.key] = t; let dirty = false;
  const need = [...c.types.map(t => ['type', t.code, t.name]), ...(withRooms ? c.rooms.map(r => ['room', r.no, 'Room ' + r.no]) : [])];
  for (const [kind, key] of need) if (!inv[kind + ':' + key]) { const t = nc.randomBytes(18).toString('hex'); map[t] = { kind, key }; inv[kind + ':' + key] = t; dirty = true; }
  if (dirty) core.setKv('icalTokens', map);
  return need.map(([kind, key, name]) => ({ kind, key, name, token: inv[kind + ':' + key] }));
}
export function icalRegenerate(core, c, kind, key) {
  const map = core.kv('icalTokens', {}); for (const t of Object.keys(map)) if (map[t].kind === kind && map[t].key === key) delete map[t];
  const t = nc.randomBytes(18).toString('hex'); map[t] = { kind, key }; core.setKv('icalTokens', map); return t;
}
// The calendar for one link. A room type shows the nights it is SOLD OUT (a booking site cannot count rooms), a single room shows its own bookings and blocks. No guest names.
export function icalExport(core, c, token) {
  if (!/^[a-f0-9]{36}$/.test(String(token || ''))) return null;
  const hit = core.kv('icalTokens', {})[token]; if (!hit) return null; const today = c.bdate, ev = [];
  if (hit.kind === 'room') {
    const rm = c.rooms.find(r => r.no === hit.key); if (!rm) return null;
    if (!placesOf(rm).includes('ota')) return buildIcal(c.name + ' - room ' + rm.no, [{ uid: 'walkin-' + rm.no + '@hotel-desk', start: today, end: addDays(today, 540), summary: 'Not available' }]);   // walk-in only: the other site may not sell it
    if (otaStopped(c, today)) ev.push({ uid: 'stop-' + rm.no + '@hotel-desk', start: today, end: addDays(today, 1), summary: 'Not available' });
    for (const r of core.activeRes()) if (r.room === rm.no && !r.dayUse && r.depart > today) ev.push({ uid: 'res-' + r.id + '@hotel-desk', start: r.arrive, end: r.depart, summary: 'Reserved' });
    for (const b of core.blocks()) if (b.room === rm.no && b.end >= today) ev.push({ uid: 'block-' + b.id + '@hotel-desk', start: b.start, end: addDays(b.end, 1), summary: 'Not available' });
    for (const h of core.holds()) if (h.room === rm.no && h.end > today) ev.push({ uid: 'hold-' + h.id + '@hotel-desk', start: h.start, end: h.end, summary: 'Not available' });
    return buildIcal(c.name + ' - room ' + rm.no, ev);
  }
  if (!c.types.some(t => t.code === hit.key)) return null;
  const cx = ctxFor(core, c, today, addDays(today, 540)); let run = null;
  for (let i = 0; i <= 540; i++) {
    const d = addDays(today, i), full = i < 540 && onlineAvail(core, c, cx, hit.key, d) <= 0;
    if (full && !run) run = d; if (!full && run) { ev.push({ uid: 'type-' + hit.key + '-' + run + '@hotel-desk', start: run, end: d, summary: 'Not available' }); run = null; }
  }
  return buildIcal(c.name + ' - ' + hit.key, ev);
}

/* ---------- conflicts (overbooking) ---------- */
export function conflicts(core, c) {
  const today = c.bdate, to = addDays(today, 540), cx = ctxFor(core, c, today, to), out = [], over = [];
  for (const h of cx.holds.filter(h => h.end > today)) {
    const f = feedGet(core, h.feed), nights = [], rs = new Map();
    for (let d = h.start < today ? today : h.start; d < h.end; d = addDays(d, 1)) {
      if (h.room) { for (const r of cx.act.filter(r => r.room === h.room && !r.dayUse && r.arrive <= d && d < r.depart)) { nights.push(d); rs.set(r.id, r); } }
      else if (core.nightAvail(c, h.type, d, cx.act, cx.blks, cx.grps, cx.holds, 0, 0) < 0) { nights.push(d); for (const r of cx.act.filter(r => r.type === h.type && !r.dayUse && r.arrive <= d && d < r.depart)) rs.set(r.id, r); }
    }
    if (nights.length) out.push({ holdId: h.id, feed: f ? f.name : 'a calendar', summary: h.summary, type: h.type, room: h.room || '', start: h.start, end: h.end, nights: [...new Set(nights)], reservations: [...rs.values()].map(r => ({ id: r.id, conf: r.conf, name: (r.last + (r.first ? ', ' + r.first : '')), arrive: r.arrive, depart: r.depart, room: r.room || '', source: r.source || '' })) });
  }
  for (const t of c.types) { let run = null, worst = 0; for (let i = 0; i <= 540; i++) { const d = addDays(today, i), v = i < 540 ? core.nightAvail(c, t.code, d, cx.act, cx.blks, cx.grps, cx.holds, 0, 0) : 0; if (v < 0) { if (!run) { run = d; worst = 0; } worst = Math.max(worst, -v); } else if (run) { over.push({ type: t.code, from: run, to: addDays(d, -1), over: worst }); run = null; } } }
  return { holds: out, over };
}
export { typeInfoOf };
