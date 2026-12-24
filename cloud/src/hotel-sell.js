// Hotel Desk: selling rooms online and through channels. The desk's side of it: settings, the rates/availability grid, channels,
// calendar links, booking requests, fees. (The public booking page is in hotel-book.js.) Plain functions that take the hotel's HotelCore.
// hotel-core.js calls: fillConfig, cleanFees, chargeFee, isGet/get, op, afterConfig.
import * as nc from 'node:crypto';
import { Buffer } from 'node:buffer';
import { sellCfg, typeInfoOf, grid, ctxFor, nightBase, addDays, nightsBetween, isDay, dowOf, BAR, PLACES, placesOf, mixedType, roomsOn, placeAvail, otaStopped, restrAt, markupFor, OTA_PLAN, WEB_PLAN } from './hotel-ari.js';
import { chxLive, queueWanted, channelsPublic, chSave, preview, parsePreview, pushAri, pullReservations, feeds, feedSave, feedDelete, syncAllFeeds, icalTokens, icalRegenerate, conflicts, touchAri, touchAll, ADAPTERS } from './hotel-channels.js';
import { acceptRequest, declineRequest, requestList } from './hotel-book.js';
import { logConfigDiff, setLog } from './hotel-rules.js';

const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const usd = v => '$' + (v / 100).toFixed(2);
const int = (v, lo, hi, what) => { const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw err(400, what + ' must be a whole number from ' + lo + ' to ' + hi + '.'); return n; };
const optInt = (v, lo, hi, what) => (v == null || v === '' ? 0 : int(v, lo, hi, what));
const cleanTypes = (c, v) => { const l = Array.isArray(v) ? v.map(x => clip(x, 8).toUpperCase()).filter(Boolean) : []; if (l.includes('*')) return []; for (const t of l) if (!c.types.some(x => x.code === t)) throw err(400, 'Unknown room type ' + t + '.'); return l; };
const cleanDays = v => { const l = Array.isArray(v) ? [...new Set(v.map(Number).filter(x => Number.isInteger(x) && x >= 0 && x <= 6))] : []; return l.length === 7 ? [] : l; };
const needDay = (v, what) => { if (!isDay(v)) throw err(400, 'Check the ' + what + ' date.'); return v; };
const optDay = (v, what) => (v ? needDay(v, what) : '');

/* ---------- the config pieces ---------- */
export function fillConfig(c) { c.selling = sellCfg(c.selling); if (!c.typeInfo || typeof c.typeInfo !== 'object') c.typeInfo = {}; if (!Array.isArray(c.channels)) c.channels = []; }
export function cleanFees(x) {
  const typ = (v, def) => ['none', 'night', 'pct', 'fixed'].includes(v) ? v : def, val = (t, v, what) => { if (t === 'night' || t === 'none') return 0; const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < 0 || (t === 'pct' && n > 100)) throw err(400, 'Check the ' + what + (t === 'pct' ? ': a percent from 0 to 100.' : ': an amount of zero or more.')); return n; };
  const ct = typ(x.cancelFeeType, 'none'), nt = typ(x.noShowFeeType, 'none');
  return { cancelFeeType: ct, cancelFeeValue: val(ct, x.cancelFeeValue, 'cancellation fee'), noShowFeeType: nt, noShowFeeValue: val(nt, x.noShowFeeValue, 'no-show fee') };
}
export const feeLine = p => {   // the fee as a plain sentence (added to the policy text guests see)
  const w = (t, v) => t === 'night' ? 'the first night' : t === 'pct' ? v + '% of the room charge' : t === 'fixed' ? usd(v) : '';
  const L = []; if (p.cancelFeeType && p.cancelFeeType !== 'none') L.push('A cancellation inside that time is charged ' + w(p.cancelFeeType, p.cancelFeeValue) + '.');
  if (p.noShowFeeType && p.noShowFeeType !== 'none') L.push('A guest who does not arrive (no show) is charged ' + w(p.noShowFeeType, p.noShowFeeValue) + '.'); return L;
};
/* Hours from `nowMs` to check-in time on the arrival day, in the hotel's own time zone. */
export function hoursUntil(core, c, r, nowMs) {
  const tz = core.hotelTz || 'America/New_York', t = (c.checkinTime || '15:00').split(':'); let f;
  try { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(nowMs || core.clock())); } catch (e) { f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(nowMs || core.clock())); }
  const g = k => +f.find(x => x.type === k).value, local = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
  return (Date.parse(r.arrive + 'T00:00:00Z') + (+t[0] * 60 + +t[1]) * 6e4 - local) / 36e5;
}
export function roomTotal(core, r) { let t = 0; for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) t += core.nightRate(r, d); return r.dayUse ? r.rate : t; }
/* What a cancellation or no show costs under the hotel's policies (cents of room charge; tax is added when it is posted). */
export function feeAmount(core, c, r, kind, nowMs) {
  const p = c.policies || {}; if (!['reserved'].includes(r.status) && kind === 'cancel') return 0;
  if (kind === 'cancel') { const T = ((c.rules || {}).cancel || {}).tiers || [], free = T.length ? Math.max(...T.map(x => x.hours)) : (p.cancelHours == null ? 24 : p.cancelHours); if (hoursUntil(core, c, r, nowMs) > free || (!T.length && hoursUntil(core, c, r, nowMs) >= free)) return 0; }
  if (r.refundable === false) return roomTotal(core, r);   // a non-refundable rate keeps the whole stay
  if (kind === 'cancel') { const T = ((c.rules || {}).cancel || {}).tiers || []; if (T.length) {   // Setup > Cancellation Tiers: the tightest tier that covers the time left
    const h = hoursUntil(core, c, r, nowMs), x = T.find(y => h <= y.hours); if (!x) return 0; return x.kind === 'night' ? core.nightRate(r, r.arrive) : x.kind === 'pct' ? Math.round(roomTotal(core, r) * x.value / 100) : x.kind === 'stay' ? roomTotal(core, r) : 0; } }
  const t = kind === 'noshow' ? p.noShowFeeType : p.cancelFeeType, v = kind === 'noshow' ? p.noShowFeeValue : p.cancelFeeValue;
  if (!t || t === 'none') return 0; if (t === 'night') return core.nightRate(r, r.arrive); if (t === 'pct') return Math.round(roomTotal(core, r) * v / 100); return v;
}
// Posts the fee on the guest's folio (code CXL or NS, with its taxes). Returns the room-charge amount posted, 0 when there is none.
export function chargeFee(core, c, r, kind, user) {
  const amt = feeAmount(core, c, r, kind); if (!(amt > 0)) return 0; const code = kind === 'noshow' ? 'NS' : 'CXL'; if (!c.codes.some(k => k.code === code)) return 0;
  core.postCharge(r, c, code, amt, kind === 'noshow' ? 'No-show fee' : 'Cancellation fee', user); r.fee = { kind, amount: amt, at: now() };
  r.history.push({ at: now(), by: user, what: (kind === 'noshow' ? 'No-show fee ' : 'Cancellation fee ') + usd(amt) + ' posted' }); return amt;
}

/* ---------- Setup > Online selling ---------- */
const hex = v => /^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : '#1d4f91';
function cleanOnline(c, o, old) {
  const out = { ...old }; if ('enabled' in o) out.enabled = !!o.enabled; if ('mode' in o) out.mode = o.mode === 'request' ? 'request' : 'instant';
  if ('maxRooms' in o) out.maxRooms = int(o.maxRooms, 1, 10, 'Rooms per booking'); if ('maxNights' in o) out.maxNights = int(o.maxNights, 1, 90, 'Longest online stay');
  if ('webMarkup' in o) { const v = Number(o.webMarkup); if (!Number.isFinite(v) || v < -50 || v > 200) throw err(400, 'The website markup must be a percent from -50 to 200.'); out.webMarkup = v; }
  if (o.brand) { const b = o.brand, nb = { ...old.brand }; if ('color' in b) nb.color = hex(b.color); for (const [k, n] of [['about', 2500], ['tagline', 140], ['phone', 40], ['email', 100]]) if (k in b) nb[k] = clip(b[k], n);
    if ('mapUrl' in b) { const u = clip(b.mapUrl, 400); if (u && !/^https:\/\//i.test(u)) throw err(400, 'The map link must start with https://'); nb.mapUrl = u; }
    if (nb.email && !/^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/.test(nb.email)) throw err(400, 'Check the e-mail address for the booking page.');
    for (const k of ['logoId', 'heroId']) if (k in b) nb[k] = /^[a-f0-9]{12}$/.test(String(b[k] || '')) ? String(b[k]) : ''; out.brand = nb; }
  if (out.enabled && !c.rooms.length) throw err(400, 'Add rooms in Setup before turning on online booking.');
  return out;
}
function cleanSeasons(c, l) {
  if (!Array.isArray(l) || l.length > 100) throw err(400, 'At most 100 seasons.'); const used = new Set();
  return l.map(x => { const name = clip(x.name, 40); if (!name) throw err(400, 'Give every season a name.'); const from = needDay(x.from, 'start of ' + name), to = needDay(x.to, 'end of ' + name); if (to < from) throw err(400, 'The season "' + name + '" ends before it starts.');
    const mode = x.mode === 'amt' ? 'amt' : 'pct', value = Math.round(Number(x.value)); if (!Number.isFinite(value) || (mode === 'pct' && (value < -90 || value > 500)) || (mode === 'amt' && Math.abs(value) > 5e6)) throw err(400, 'Check the change for "' + name + '".');
    let id = /^S\d{1,6}$/.test(x.id || '') && !used.has(x.id) ? x.id : ''; if (!id) { let n = 1; while (used.has('S' + n)) n++; id = 'S' + n; } used.add(id); return { id, name, from, to, mode, value, types: cleanTypes(c, x.types), days: cleanDays(x.days) }; });
}
function cleanPlans(l) {
  if (!Array.isArray(l) || !l.length || l.length > 12) throw err(400, 'Keep from 1 to 12 rate plans.'); const used = new Set();
  const out = l.map(x => { const name = clip(x.name, 40); if (!name) throw err(400, 'Give every rate plan a name.'); let id = clip(x.id, 12).toUpperCase().replace(/[^A-Z0-9_-]/g, ''); if (!id) id = name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'PLAN'; let b = id, n = 2; while (used.has(id)) id = b + n++; used.add(id);
    const adj = Number(x.adj || 0), minPrice = Math.round(Number(x.minPrice || 0)), maxPrice = Math.round(Number(x.maxPrice || 0)); if (!Number.isFinite(adj) || adj < -90 || adj > 300) throw err(400, 'The price change for "' + name + '" must be from -90% to 300%.');
    if (!(minPrice >= 0) || !(maxPrice >= 0) || (minPrice && maxPrice && minPrice > maxPrice)) throw err(400, 'The lowest price for "' + name + '" is higher than its highest price.');
    return { id, name, desc: clip(x.desc, 200), adj, minPrice, maxPrice, minStay: optInt(x.minStay, 0, 30, 'Minimum stay'), refundable: x.refundable !== false, active: x.active !== false }; });
  if (!out.some(p => p.id === 'BAR')) throw err(400, 'Keep the BAR (Best Available Rate) plan. Other plans are changes to it.'); out.find(p => p.id === 'BAR').active = true; return out;
}
function cleanLos(l) { if (!Array.isArray(l) || l.length > 20) throw err(400, 'At most 20 length-of-stay discounts.'); const seen = new Set(); return l.map(x => { const minNights = int(x.minNights, 2, 365, 'Nights'), pct = Number(x.pct); if (!Number.isFinite(pct) || pct <= 0 || pct > 90) throw err(400, 'A length-of-stay discount is a percent above 0 and up to 90.'); if (seen.has(minNights)) throw err(400, 'Two discounts start at ' + minNights + ' nights.'); seen.add(minNights); return { minNights, pct }; }).sort((a, b) => a.minNights - b.minNights); }
function cleanPromos(c, l) {
  if (!Array.isArray(l) || l.length > 200) throw err(400, 'At most 200 promo codes.'); const seen = new Set();
  return l.map(x => { const code = clip(x.code, 20).toUpperCase().replace(/[^A-Z0-9_-]/g, ''); if (code.length < 3) throw err(400, 'A promo code needs at least 3 letters or digits.'); if (seen.has(code)) throw err(400, 'The promo code ' + code + ' is listed twice.'); seen.add(code);
    const kind = x.kind === 'amt' ? 'amt' : 'pct', value = Math.round(Number(x.value)); if (!(value > 0) || (kind === 'pct' && value > 100) || value > 5e6) throw err(400, 'Check the discount for ' + code + '.');
    const from = optDay(x.from, 'first stay day of ' + code), to = optDay(x.to, 'last stay day of ' + code), bookFrom = optDay(x.bookFrom, 'booking start of ' + code), bookTo = optDay(x.bookTo, 'booking end of ' + code);
    if (from && to && to < from || bookFrom && bookTo && bookTo < bookFrom) throw err(400, 'The dates of ' + code + ' are the wrong way round.');
    return { code, name: clip(x.name, 60), kind, value, from, to, bookFrom, bookTo, minNights: optInt(x.minNights, 0, 365, 'Minimum nights'), maxUses: optInt(x.maxUses, 0, 100000, 'Uses'), types: cleanTypes(c, x.types), active: x.active !== false }; });
}
function cleanAgents(l) {
  if (!Array.isArray(l) || l.length > 100) throw err(400, 'At most 100 travel agents.'); const codes = new Set(), ids = new Set();
  return l.map(x => { const name = clip(x.name, 60); if (!name) throw err(400, 'Give every travel agent a name.'); const pct = Number(x.pct); if (!Number.isFinite(pct) || pct < 0 || pct > 50) throw err(400, 'The commission for ' + name + ' must be a percent from 0 to 50.');
    const code = clip(x.code, 20).toUpperCase().replace(/[^A-Z0-9_-]/g, ''); if (code) { if (code.length < 3) throw err(400, 'A booking code needs at least 3 letters or digits.'); if (codes.has(code)) throw err(400, 'The booking code ' + code + ' is used twice.'); codes.add(code); }
    let id = /^A\d{1,6}$/.test(x.id || '') && !ids.has(x.id) ? x.id : ''; if (!id) { let n = 1; while (ids.has('A' + n)) n++; id = 'A' + n; } ids.add(id); return { id, name, email: clip(x.email, 100), pct: Math.round(pct * 100) / 100, code }; });
}
function cleanDayUse(x) { const t = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : null; const pct = Number(x.pct); if (!Number.isFinite(pct) || pct < 5 || pct > 100) throw err(400, 'The day-use price is a percent of the nightly rate from 5 to 100.'); const from = t(x.from), to = t(x.to); if (!from || !to || to <= from) throw err(400, 'Check the day-use hours.'); return { enabled: !!x.enabled, pct, from, to }; }
function cleanTypeInfo(core, c, m) {
  const out = {}; for (const t of c.types) { const x = (m || {})[t.code]; if (!x) { if ((c.typeInfo || {})[t.code]) out[t.code] = c.typeInfo[t.code]; continue; }
    const photos = (Array.isArray(x.photos) ? x.photos : []).filter(id => /^[a-f0-9]{12}$/.test(String(id)) && core.one('SELECT 1 x FROM media WHERE id=?', id)).slice(0, 8);
    out[t.code] = { desc: clip(x.desc, 1000), amen: (Array.isArray(x.amen) ? x.amen : String(x.amen || '').split(/[,\n]/)).map(a => clip(a, 40)).filter(Boolean).slice(0, 20), maxOcc: optInt(x.maxOcc, 0, 20, 'Sleeps'), overbook: optInt(x.overbook, 0, 20, 'Overbooking allowance'), online: x.online !== false, photos }; }
  return out;
}
export function afterConfig(core, c) { if ((c.channels || []).some(x => x.enabled)) touchAll(core, c); }

/* ---------- photos ---------- */
function saveMedia(core, a) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(a.dataUrl || '')); if (!m) throw err(400, 'Pick a JPEG, PNG or WebP picture.');
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > 900000) throw err(413, 'That picture is too big. Pictures are made smaller before they are sent; try a smaller one.');
  const ok = (m[1] === 'image/jpeg' && buf[0] === 0xff && buf[1] === 0xd8) || (m[1] === 'image/png' && buf.slice(1, 4).toString() === 'PNG') || (m[1] === 'image/webp' && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP'); if (!ok) throw err(400, 'That file is not a real picture.');
  if (core.one('SELECT COUNT(*) n FROM media').n >= 40) throw err(400, 'The hotel can keep 40 pictures. Remove one first.');
  const id = nc.randomBytes(6).toString('hex'); core.sql.exec('INSERT INTO media(id,mime,data,at) VALUES(?,?,?,?)', id, m[1], m[2], now()); return id;
}
export function mediaGet(core, id) { const r = /^[a-f0-9]{12}$/.test(String(id)) ? core.one('SELECT mime, data FROM media WHERE id=?', id) : null; return r ? { type: r.mime, bytes: Buffer.from(r.data, 'base64') } : null; }

/* ---------- the rates and availability grid ---------- */
function upsertAri(core, type, d, plan, patch) {
  core.sql.exec('INSERT OR IGNORE INTO ari(type,date,plan) VALUES(?,?,?)', type, d, plan);
  for (const [k, v] of Object.entries(patch)) core.sql.exec('UPDATE ari SET ' + k + '=? WHERE type=? AND date=? AND plan=?', v, type, d, plan);
  core.sql.exec('DELETE FROM ari WHERE type=? AND date=? AND plan=? AND rate IS NULL AND minstay IS NULL AND maxstay IS NULL AND cta IS NULL AND ctd IS NULL AND stop IS NULL', type, d, plan);
}
function ariBulk(core, c, a, me) {
  const from = needDay(a.from, 'first'), to = needDay(a.to, 'last'); if (to < from) throw err(400, 'The last date is before the first.'); const span = nightsBetween(from, to) + 1; if (span > 366) throw err(400, 'Change at most a year at a time.');
  const types = (Array.isArray(a.types) ? a.types : []).map(x => clip(x, 8).toUpperCase()); if (!types.length) throw err(400, 'Pick at least one room type.'); for (const t of types) if (!c.types.some(x => x.code === t)) throw err(400, 'Unknown room type ' + t + '.');
  const days = cleanDays(a.days), set = a.set || {}, ota = a.plan === OTA_PLAN || a.plan === WEB_PLAN, plan = ota ? { id: a.plan, name: 'OTA price' } : c.selling.plans.find(p => p.id === (a.plan || 'BAR')); if (!plan) throw err(400, 'Pick a rate plan.');
  const rp = {}, tri = (k, lo, hi, w) => { if (!(k in set)) return; if (set[k] === 'clear') rp[k] = null; else rp[k] = int(set[k], lo, hi, w); };
  tri('minstay', 0, 365, 'Minimum stay'); tri('maxstay', 0, 365, 'Maximum stay'); for (const k of ['cta', 'ctd', 'stop']) if (k in set) rp[k] = set[k] === 'clear' ? null : set[k] ? 1 : 0;
  if (rp.minstay && rp.maxstay && rp.minstay > rp.maxstay) throw err(400, 'The minimum stay is longer than the maximum stay.');
  const R = set.rate, ra = R && R.mode && R.mode !== 'keep' ? R : null, al = a.allot || null; let touched = 0;
  if (!ra && !Object.keys(rp).length && !al) throw err(400, 'Pick something to change.');
  if (ra && !(ota ? ['set', 'clear'] : ['set', 'pct', 'amt', 'clear']).includes(ra.mode)) throw err(400, 'Pick how to change the rate.');
  if (ota && ra && ra.mode === 'set' && !(Math.round(Number(ra.value)) > 0)) throw err(400, 'Type the price.');
  if (al) { if (al.channel !== 'web' && !(c.channels || []).some(x => x.id === al.channel)) throw err(400, 'Pick the website or one of your channels.'); if (al.cap !== 'clear') int(al.cap, 0, 999, 'Rooms'); }
  const cx = ctxFor(core, c, from, to);
  for (const t of types) {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (days.length && !days.includes(dowOf(d))) continue; touched++;
      if (Object.keys(rp).length) upsertAri(core, t, d, a.place === 'ota' || a.place === 'web' ? '@' + a.place : '*', rp);   // `place`: rules of the OTA tab or the Hotel website tab only
      if (ra) {
        let v = null;
        if (ra.mode === 'set') v = Math.round(Number(ra.value)); else if (ra.mode === 'pct') v = Math.round(nightBase(core, c, cx, t, d, plan.id).v * (1 + Number(ra.value) / 100)); else if (ra.mode === 'amt') v = nightBase(core, c, cx, t, d, plan.id).v + Math.round(Number(ra.value));
        if (v != null) { if (!Number.isFinite(v) || v < 0 || v > 1e8) throw err(400, 'That rate is not usable.'); if (plan.minPrice > 0 && v < plan.minPrice) throw err(400, 'The lowest price for ' + plan.name + ' is ' + usd(plan.minPrice) + '. ' + t + ' on ' + d + ' would be ' + usd(v) + '.'); if (plan.maxPrice > 0 && v > plan.maxPrice) throw err(400, 'The highest price for ' + plan.name + ' is ' + usd(plan.maxPrice) + '. ' + t + ' on ' + d + ' would be ' + usd(v) + '.'); }
        upsertAri(core, t, d, plan.id, { rate: v });
      }
      if (al) { if (al.cap === 'clear') core.sql.exec('DELETE FROM allot WHERE type=? AND date=? AND channel=?', t, d, al.channel); else core.sql.exec('INSERT OR REPLACE INTO allot(type,date,channel,cap) VALUES(?,?,?,?)', t, d, al.channel, Number(al.cap)); }
    }
    touchAri(core, c, t, from, addDays(to, 1));
  }
  if (!touched) throw err(400, 'None of those dates fall on the weekdays you picked.');
  core.log(me.username, 'rates and availability changed ' + from + ' to ' + to + ' (' + types.join(',') + ')'); core.note('changes', 'Rates', 'rates', 'Prices or limits changed for ' + types.join(', ') + ', ' + from + ' to ' + to + ' (' + clip(me.username, 30) + ')'); return { changed: touched };
}

/* ---------- the routes ---------- */
/* ---------- the OTA page (owner, Dec 24 2026). "OTA" / online = the booking sites AND the hotel's own booking website. ---------- */
const DIRECT = { channex: 'Booking sites (Booking.com, Expedia)', web: 'Your booking website' };
export function priceLists(core, c) {   // the places that can have their own OTA price
  const ids = ['web']; if (chxLive(core) || (c.channels || []).some(x => x.id === 'channex')) ids.unshift('channex');
  for (const x of c.channels || []) if (x.id !== 'channex' && !ids.includes(x.id) && ADAPTERS[x.id] && (x.enabled || x.markup || x.markupAmt)) ids.push(x.id);
  return ids.map(id => ({ id, name: DIRECT[id] || ADAPTERS[id].name, ...markupFor(c, id) }));
}
const WHERE = { ota: ['ota'], web: ['web'], all: ['ota', 'web'] }, PLACE_NAME = { ota: 'OTA', web: 'Website', walkin: 'Walk-in' };
function otaPage(core, c) {
  const d = c.bdate, cx = ctxFor(core, c, d, addDays(d, 1)), rooms = [], types = [], stop = { ota: otaStopped(c, d, 'ota') ? c.otaStop.ota : null, web: otaStopped(c, d, 'web') ? c.otaStop.web : null };
  for (const t of c.types) {
    const x = roomsOn(core, c, cx, t.code, d, 0); if (!x.rooms.length) continue;
    const today = core.nightAvail(c, t.code, d, cx.act, cx.blks, cx.grps, cx.holds, 0, 0), sum = { code: t.code, name: t.name, mixed: mixedType(c, t.code), rooms: x.rooms.length, open: {} }, yes = {}, why = {};
    for (const p of PLACES) {
      const ruled = p !== 'walkin' && restrAt(cx, t.code, d, '*', p).stop;
      sum.open[p] = x.rooms.filter(r => placesOf(r).includes(p)).length;
      sum[p] = ruled ? 0 : Math.max(0, p === 'walkin' && !sum.mixed ? today : placeAvail(core, c, cx, t.code, d, p));
      yes[p] = new Set(x.empty.filter(r => placesOf(r).includes(p)).sort((a, b) => placesOf(a).length - placesOf(b).length).slice(0, sum[p]).map(r => r.no));
      why[p] = stop[p] ? 'sales stopped' : ruled ? 'stopped in Rules' : 'needed for a booking';
    }
    types.push(sum);
    for (const r of x.rooms) {
      const tonight = x.used.has(r.no) ? 'Taken' : x.ooo.has(r.no) ? 'Out of order' : x.held.has(r.no) ? 'Held' : 'Empty', shown = {};
      for (const p of PLACES) shown[p] = !placesOf(r).includes(p) ? 'Off' : x.used.has(r.no) ? 'No, taken' : x.ooo.has(r.no) ? 'No, out of order' : x.held.has(r.no) ? 'No, held by a calendar' : yes[p].has(r.no) ? 'Yes' : 'No, ' + why[p];
      rooms.push({ no: r.no, type: r.type, places: placesOf(r), tonight, shown });
    }
  }
  const connected = []; if (chxLive(core)) connected.push(DIRECT.channex); for (const x of c.channels || []) if (x.enabled && x.id !== 'channex' && ADAPTERS[x.id] && ADAPTERS[x.id].approved) connected.push(ADAPTERS[x.id].name);
  const list = 'channex';
  return { bdate: d, stop, types, rooms, connected, webOn: !!c.selling.enabled, lists: priceLists(core, c).filter(x => x.id !== 'web'), list, ota: markupFor(c, list), web: markupFor(c, 'web') };
}
function otaStop(core, c, a, me) {   // "Stop ... today": where = 'ota' (booking sites), 'web' (the hotel's website) or 'all' (also when nothing is said)
  const on = !!a.on, where = WHERE[a.where || 'all']; if (!where) throw err(400, 'Pick OTA, Hotel website or both.');
  const cur = c.otaStop && c.otaStop.date === c.bdate ? c.otaStop : { date: c.bdate }, changed = [];
  for (const p of where) { if (!!cur[p] !== on) changed.push(p); if (on) cur[p] = { by: me.username, at: now() }; else delete cur[p]; }
  if (cur.ota || cur.web) c.otaStop = cur; else delete c.otaStop;
  core.setKv('config', c);
  if (changed.length) {
    if (changed.includes('ota')) for (const t of c.types) touchAri(core, c, t.code, c.bdate, addDays(c.bdate, 1));   // goes out to the channels at once
    const what = changed.map(p => (p === 'ota' ? 'OTA' : 'hotel website')).join(' and ');
    for (const p of changed) setLog(core, me, 'Online sales', (p === 'ota' ? 'OTA' : 'Hotel website') + ' sales tonight (' + c.bdate + ')', on ? 'Selling' : 'Stopped', on ? 'Stopped' : 'Selling');
    core.log(me.username, (on ? 'stopped ' : 'started again ') + what + ' sales for ' + c.bdate);
    core.note('changes', 'Online sales', 'rates', what.charAt(0).toUpperCase() + what.slice(1) + ' sales ' + (on ? 'stopped for tonight' : 'started again for tonight') + ' (' + clip(me.username, 30) + ')');
  }
  return { on };
}
function otaPrice(core, c, a, me) {   // "OTA price = your walk-in price plus ...": for all OTAs, or for one
  const kind = a.kind === 'amt' ? 'amt' : 'pct', v = Number(a.value);
  if (String(a.value).trim() === '' || !Number.isFinite(v) || (kind === 'pct' ? v < -50 || v > 200 : v < -50000 || v > 100000)) throw err(400, kind === 'pct' ? 'Type a percent from -50 to 200.' : 'Type an amount from -500 to 1000 dollars.');
  const set = { pct: kind === 'pct' ? Math.round(v * 100) / 100 : 0, amt: kind === 'amt' ? Math.round(v) : 0 }, lists = priceLists(core, c), list = a.list || 'all';
  if (list !== 'all' && !lists.some(x => x.id === list)) throw err(400, 'Pick all OTAs, one of them, or the hotel website.');
  const sites = lists.filter(x => x.id !== 'web');   // 'all' = the booking sites only; the hotel's website has its own price ('web')
  const words = m => m.amt ? (m.amt < 0 ? '-' : '+') + usd(Math.abs(m.amt)) : (m.pct < 0 ? '' : '+') + m.pct + '%';
  const one = id => {
    if (id === 'web') { c.selling.webMarkup = set.pct; if (set.amt) c.selling.webMarkupAmt = set.amt; else delete c.selling.webMarkupAmt; return; }
    c.channels = c.channels || []; let ch = c.channels.find(x => x.id === id); if (!ch) { ch = { id, enabled: false, ids: {}, map: { rooms: [], plans: [] }, markup: 0, commissionPct: 0, currency: 'USD', lastSync: 0, lastPull: 0, lastError: '' }; c.channels.push(ch); }
    ch.markup = set.pct; if (set.amt) ch.markupAmt = set.amt; else delete ch.markupAmt;
  };
  for (const x of list === 'all' ? sites : lists.filter(y => y.id === list)) { const old = words(markupFor(c, x.id)); if (old !== words(set)) setLog(core, me, 'Online sales', (x.id === 'web' ? 'Hotel website price' : 'OTA price: ' + x.name), old, words(set)); }
  if (list === 'all') { c.otaAll = set; for (const id of new Set([...sites.map(x => x.id), ...(c.channels || []).map(x => x.id)])) one(id); } else one(list);
  core.setKv('config', c); core.log(me.username, (list === 'web' ? 'Hotel website price ' : 'OTA price ') + words(set) + ' (' + list + ')'); if (queueWanted(core, c)) touchAll(core, c);
  return {};
}

// For Undo in Ask Hotel Desk (hotel-otachat.js): every "walk-in price plus ..." setting as it was, and putting exactly that back.
export const otaPriceSnap = c => ({ all: c.otaAll || null, web: [c.selling.webMarkup || 0, c.selling.webMarkupAmt || 0], ch: Object.fromEntries((c.channels || []).filter(x => x.markup || x.markupAmt).map(x => [x.id, [x.markup || 0, x.markupAmt || 0]])) });
export function otaPriceRestore(core, c, s, me) {
  const put = (o, k, v) => { if (v) o[k] = v; else delete o[k]; };
  if (s.all) c.otaAll = s.all; else delete c.otaAll;
  c.selling.webMarkup = s.web[0]; put(c.selling, 'webMarkupAmt', s.web[1]);
  for (const x of c.channels || []) { const v = s.ch[x.id] || [0, 0]; x.markup = v[0]; put(x, 'markupAmt', v[1]); }
  core.setKv('config', c); core.log(me.username, 'OTA price put back (undo)'); if (queueWanted(core, c)) touchAll(core, c);
}

const GETS = new Set(['/ota', '/ari', '/sell', '/feeds', '/conflicts', '/chlog', '/breqs', '/chbookings']);
export const isGet = p => GETS.has(p);
export function get(core, p, req, me, c, P) {
  const q = req.query || {}, ok = j => ({ status: 200, json: j });
  if (p === '/ari') { const days = Math.max(1, Math.min(62, Number(q.days) || 21)), from = isDay(q.from) ? q.from : c.bdate; const list = q.list ? clip(q.list, 20) : ''; return ok({ ...grid(core, c, from, days, list), plans: c.selling.plans.map(x => ({ id: x.id, name: x.name, minPrice: x.minPrice, maxPrice: x.maxPrice })) }); }
  if (p === '/ota') { P.mgr(); return ok(otaPage(core, c)); }
  if (p === '/sell') return ok({ hotelId: req.hotel && req.hotel.id || '', slug: core.hotelSlug || '', channels: channelsPublic(core, c), media: core.rows('SELECT id FROM media ORDER BY at').map(x => x.id), requests: core.one("SELECT COUNT(*) n FROM breq WHERE status='pending'").n, conflicts: (() => { const k = conflicts(core, c); return k.holds.length + k.over.length; })(), adapters: Object.values(ADAPTERS).filter(a => !a.hidden).map(a => ({ id: a.id, name: a.name })) });
  if (p === '/feeds') { P.mgr(); return ok({ hotelId: req.hotel && req.hotel.id || '', feeds: feeds(core).map(f => ({ ...f, holds: core.one('SELECT COUNT(*) n FROM holds WHERE feed=?', f.id).n })), links: icalTokens(core, c, !!q.rooms), types: c.types.map(t => ({ code: t.code, name: t.name })), rooms: c.rooms.map(r => ({ no: r.no, type: r.type })), conflicts: conflicts(core, c) }); }
  if (p === '/conflicts') return ok(conflicts(core, c));
  if (p === '/chlog') { const ch = clip(q.channel, 20); return ok({ rows: (ch ? core.rows('SELECT * FROM chlog WHERE channel=? ORDER BY id DESC LIMIT 80', ch) : core.rows('SELECT * FROM chlog ORDER BY id DESC LIMIT 80')) }); }
  if (p === '/breqs') return ok({ rows: requestList(core, c, q.status || '') });
  if (p === '/chbookings') {   // bookings that came from the website, channels or travel agents, with their commission
    const from = isDay(q.from) ? q.from : addDays(c.bdate, -30), to = isDay(q.to) ? q.to : addDays(c.bdate, 365);
    const rows = core.rows("SELECT data FROM res WHERE arrive>=? AND arrive<=? ORDER BY id DESC LIMIT 2000", from, to).map(x => JSON.parse(x.data)).filter(r => r.channel || r.agentId || r.commission).slice(0, 400).map(r => ({ id: r.id, conf: r.conf, name: r.last + (r.first ? ', ' + r.first : ''), arrive: r.arrive, depart: r.depart, status: r.status, type: r.type, source: r.source || '', channel: r.channel || '', otaRes: r.otaRes || '', total: roomTotal(core, r), commission: r.commission ? r.commission.amount : 0, commissionWho: r.commission ? r.commission.who || '' : '', vcc: r.vcc ? r.vcc.last4 : '', payModel: r.payModel || '', created: r.created }));
    const by = {}; for (const r of rows) if (r.status !== 'cancelled') { const k = r.commissionWho || r.source || 'Other'; by[k] = by[k] || { source: k, count: 0, total: 0, commission: 0 }; by[k].count++; by[k].total += r.total; by[k].commission += r.commission; }
    return ok({ from, to, rows, by: Object.values(by) });
  }
  throw err(404, 'Not found.');
}
// Sample messages shown on the "Test a message from the channel" box: written from the channels' public documentation.
export function op(core, name, a, me, c, P) {
  const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });
  switch (name) {
    case 'sellSave': {
      P.mgr(); const S = c.selling, before = JSON.parse(JSON.stringify({ s: S, t: c.typeInfo || {} }));
      if ('online' in a) c.selling = { ...S, ...cleanOnline(c, a.online, S) };
      if ('seasons' in a) c.selling.seasons = cleanSeasons(c, a.seasons);
      if ('plans' in a) c.selling.plans = cleanPlans(a.plans);
      if ('los' in a) c.selling.los = cleanLos(a.los);
      if ('promos' in a) c.selling.promos = cleanPromos(c, a.promos);
      if ('agents' in a) c.selling.agents = cleanAgents(a.agents);
      if ('dayUse' in a) c.selling.dayUse = cleanDayUse(a.dayUse);
      if ('typeInfo' in a) c.typeInfo = cleanTypeInfo(core, c, a.typeInfo);
      core.setKv('config', c); core.log(me.username, 'online selling settings changed'); logConfigDiff(core, me, before.s, c.selling, 'Online selling', new Set()); logConfigDiff(core, me, before.t, c.typeInfo || {}, 'Room type details', new Set()); if (['seasons', 'plans', 'typeInfo', 'online'].some(k => k in a)) afterConfig(core, c); return ok();
    }
    case 'mediaSave': { P.mgr(); return ok({ id: saveMedia(core, a) }); }
    case 'mediaDelete': {
      P.mgr(); const id = clip(a.id, 12); core.sql.exec('DELETE FROM media WHERE id=?', id);
      for (const t of Object.values(c.typeInfo || {})) t.photos = (t.photos || []).filter(x => x !== id); for (const k of ['logoId', 'heroId']) if (c.selling.brand[k] === id) c.selling.brand[k] = ''; core.setKv('config', c); return ok();
    }
    case 'ariBulk': { P.mgr(); return ok(ariBulk(core, c, a, me)); }
    case 'otaStop': { P.mgr(); return ok(otaStop(core, c, a, me)); }
    case 'otaPrice': { P.mgr(); return ok(otaPrice(core, c, a, me)); }
    case 'chSave': { P.mgr(); const ch = chSave(core, c, a, me); return ok({ channel: channelsPublic(core, c).find(x => x.id === ch.id) }); }
    case 'chPreview': { P.mgr(); return ok(preview(core, c, clip(a.id, 20), a)); }
    case 'chParse': { P.mgr(); return ok({ reservations: parsePreview(core, c, clip(a.id, 20), a.text) }); }
    case 'chClear': { P.mgr(); core.sql.exec('DELETE FROM chq WHERE channel=?', clip(a.id, 20)); return ok(); }
    case 'chSync': {   // "Sync now" for a two-way channel: with no approval yet this only records that nothing was sent
      P.mgr(); const id = clip(a.id, 20); if (!ADAPTERS[id]) throw err(404, 'That channel was not found.');
      return { status: 200, json: { ok: true }, task: { kind: 'channel', id } };
    }
    case 'feedSave': { P.mgr(); const f = feedSave(core, c, a, me); return ok({ id: f.id }); }
    case 'feedDelete': { P.mgr(); feedDelete(core, c, Number(a.id) || 0); return ok(); }
    case 'feedSync': { P.mgr(); return { status: 200, json: { ok: true }, task: { kind: 'feeds', id: Number(a.id) || 0 } }; }
    case 'icalNew': { P.mgr(); if (!['type', 'room'].includes(a.kind)) throw err(400, 'Pick a room type or a room.'); icalRegenerate(core, c, a.kind, clip(a.key, 10)); return ok({ links: icalTokens(core, c, !!a.rooms) }); }
    case 'breqAccept': return acceptRequest(core, c, Number(a.id) || 0, me);
    case 'breqDecline': return declineRequest(core, c, Number(a.id) || 0, clip(a.reason, 300), me);
    case 'resAgent': {   // put a reservation under a travel agent (or take it off): the commission is worked out on the room charges
      const r = core.getRes(a.id); if (!['reserved', 'inhouse'].includes(r.status)) throw err(400, 'This reservation is ' + r.status + '.');
      if (!a.agentId) { delete r.agentId; delete r.commission; r.history.push({ at: now(), by: me.username, what: 'Travel agent removed' }); }
      else { const ag = c.selling.agents.find(x => x.id === a.agentId); if (!ag) throw err(404, 'That travel agent was not found.'); r.agentId = ag.id; r.commission = { pct: ag.pct, amount: Math.round(roomTotal(core, r) * ag.pct / 100), who: ag.name }; r.history.push({ at: now(), by: me.username, what: 'Travel agent ' + ag.name + ' (' + ag.pct + '%)' }); }
      core.putRes(r); return ok({ commission: r.commission || null });
    }
  }
  return null;
}
/* Work that needs the web (fetching calendars, talking to a channel). hotel.js runs it after the sync part and gives `fetchFn` (the Worker's fetch). */
export async function runTask(core, c, task, fetchFn) {
  if (task.kind === 'feeds') return { results: await syncAllFeeds(core, core.cfg(), fetchFn, task.id) };
  if (task.kind === 'channel') { const cc = core.cfg(), a = ADAPTERS[task.id], p = await pushAri(core, cc, task.id, null), q = await pullReservations(core, cc, task.id, null); return { push: p, pull: q, note: a.approved ? '' : 'Real sending is turned off until ' + a.partner + '.' }; }
  return {};
}
export { BAR };
