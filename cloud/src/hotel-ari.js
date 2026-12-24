// Hotel Desk: availability, rates and restrictions ("ARI"), prices, promo codes, and the quote the booking page and the channels use.
// Plain functions that take the hotel's HotelCore (`core`) and its config (`c`). No Cloudflare code.
// Money is in cents. A night's price is worked out like this, in this order:
//   0. a room type's weekly price (when the stay is long enough) replaces the normal price; then the longer-stay % is NOT taken off it
//      (the short-stay price, "4-night price", works the same way for the nights left after the full weeks)
//   1. an ARI rate typed for that room type, date and rate plan (Channels > Rates and Availability), or else
//      the room type's rate (and "Rates by date" lines) changed by every season that covers the night, then the rate plan's % change
//   2. the channel's markup (booking page and each channel can have its own)
//   3. length-of-stay discount, then the promo code
//   4. the rate plan's lowest / highest price (guardrails) are applied last, so a discount can never go below the lowest price
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const nightsBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

import * as RU from './hotel-rules.js';
import { overAllow } from './hotel-rulesrun.js';
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
export const isDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z'));
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dowOf = d => new Date(d + 'T00:00:00Z').getUTCDay();
export const BAR = () => ({ id: 'BAR', name: 'Best Available Rate', desc: '', adj: 0, minPrice: 0, maxPrice: 0, minStay: 0, refundable: true, active: true });

/* The selling settings with every missing piece filled in (the config only keeps what the owner changed). */
export function sellCfg(s) {
  s = s && typeof s === 'object' ? s : {};
  const brand = { color: '#1d4f91', about: '', tagline: '', logoId: '', heroId: '', mapUrl: '', phone: '', email: '', ...(s.brand || {}) };
  const plans = Array.isArray(s.plans) && s.plans.length ? s.plans.map(p => ({ ...BAR(), ...p })) : [BAR()];
  if (!plans.some(p => p.id === 'BAR')) plans.unshift(BAR());
  return { enabled: !!s.enabled, mode: s.mode === 'request' ? 'request' : 'instant', maxRooms: s.maxRooms || 4, maxNights: s.maxNights || 30, webMarkup: s.webMarkup || 0, ...(s.webMarkupAmt ? { webMarkupAmt: s.webMarkupAmt } : {}), brand, plans,
    seasons: s.seasons || [], los: s.los || [], promos: s.promos || [], agents: s.agents || [], dayUse: { enabled: false, pct: 50, from: '10:00', to: '16:00', ...(s.dayUse || {}) } };
}
export const typeInfoOf = (c, code) => ({ desc: '', amen: [], maxOcc: 0, photos: [], overbook: 0, online: true, ...((c.typeInfo || {})[code] || {}) });
// Who may rent a room (owner, Dec 24 2026: "105 online only, 106 walk-in only"): room.sell = 'ota' (online only) | 'walkin' (front desk only); nothing written = both.
export const SELL_WAYS = ['both', 'ota', 'walkin'], SELL_WORDS = { both: 'Both', ota: 'OTA only', walkin: 'Walk-in only' };
export const sellOf = r => (r && SELL_WAYS.includes(r.sell) ? r.sell : 'both');
// Which empty room to give a guest first: 0 best, 2 = not meant for them (online guest: ota, both, walkin; front desk guest: walkin, both, ota). All Both = all 1, so nothing changes.
export const sellRank = (room, online) => { const s = sellOf(room); return s === 'both' ? 1 : (s === 'ota') === !!online ? 0 : 2; };
export const channelOf = (c, id) => (c.channels || []).find(x => x.id === id) || null;

/* Everything the calculations need, read once: reservations, blocks, holds and the ARI rows for the dates. */
export function ctxFor(core, c, from, to) {
  const ari = new Map(), allot = new Map();
  for (const r of core.rows('SELECT * FROM ari WHERE date>=? AND date<=?', from, to)) ari.set(r.type + '|' + r.date + '|' + r.plan, r);
  for (const r of core.rows('SELECT * FROM allot WHERE date>=? AND date<=?', from, to)) allot.set(r.type + '|' + r.date + '|' + r.channel, r.cap);
  return { act: core.activeRes(), blks: core.blocks(), grps: core.groups(), holds: core.holds(), ari, allot };
}
const rowAt = (cx, type, d, plan) => cx.ari.get(type + '|' + d + '|' + plan) || null;

/* Restrictions for one night: what is typed for "all plans" first, then what is typed for this plan. */
export function restrAt(cx, type, d, plan) {
  const out = { minstay: 0, maxstay: 0, cta: false, ctd: false, stop: false };
  for (const row of [rowAt(cx, type, d, '*'), plan && plan !== '*' ? rowAt(cx, type, d, plan) : null]) {
    if (!row) continue; if (row.minstay != null) out.minstay = row.minstay; if (row.maxstay != null) out.maxstay = row.maxstay;
    if (row.cta != null) out.cta = !!row.cta; if (row.ctd != null) out.ctd = !!row.ctd; if (row.stop != null) out.stop = !!row.stop;
  }
  return out;
}
/* ---------- OTA rooms (owner, Dec 24 2026): which rooms the online side may still sell ----------
   "Online" (on screen: "OTA") means every booking site AND the hotel's own booking website. */
const OTA_SOURCE = /booking\.?com|expedia|hotels\.com|agoda|airbnb|vrbo|priceline|travelocity|orbitz|hotwire|hostelworld|trip\.com|^ota\b|^website/i;
export const isOnlineRes = r => !!(r && (r.channel || r.market === 'OTA' || OTA_SOURCE.test(String(r.source || ''))));
export const mixedType = (c, type) => c.rooms.some(r => r.type === type && sellOf(r) !== 'both');
export const otaStopped = (c, d) => !!(c.otaStop && c.otaStop.date === c.bdate && d === c.bdate);   // "Stop all OTA sales today": only the business date it was pressed on, so it ends by itself

/* The rooms of one type on one night: the empty rooms of each kind, and the guests and holds that still need one.
   A reservation with a room number fills exactly that room. Without one: `desk` counts front desk guests and unpicked group rooms,
   `online` counts online guests and calendar holds made for a room type. */
export function roomsOn(core, c, cx, type, d, exceptId) {
  const rooms = c.rooms.filter(r => r.type === type), mine = new Set(rooms.map(r => r.no)), used = new Set(); let desk = 0, online = 0;
  for (const r of cx.act) {
    if (r.dayUse || !(r.arrive <= d && d < r.depart) || (exceptId && r.id === exceptId)) continue;
    if (r.room && mine.has(r.room) && !used.has(r.room)) used.add(r.room);
    else if (r.type === type) { if (isOnlineRes(r)) online++; else desk++; }
  }
  const own = exceptId ? cx.act.find(r => r.id === exceptId && r.room && !r.dayUse) : null, empty = [], ooo = new Set(), held = new Set();
  for (const r of rooms) {
    if (used.has(r.no)) continue;
    if (cx.blks.some(b => b.room === r.no && b.start <= d && d <= b.end && !(own && own.room === r.no && b.start >= own.depart))) ooo.add(r.no);
    else if (cx.holds.some(h => h.room === r.no && h.start <= d && d < h.end)) held.add(r.no);
    else empty.push(r);
  }
  online += cx.holds.filter(h => !h.room && h.type === type && h.start <= d && d < h.end).length;
  desk += core.groupHold(c, type, d, 0, cx.act, cx.grps);
  const free = { ota: 0, walkin: 0, both: 0 }; for (const r of empty) free[sellOf(r)]++;
  return { rooms, used, ooo, held, empty, free, desk, online };
}
/* How many MORE online guests fit, as if filling rooms: online guests use OTA-only and Both rooms (a walk-in room only when already sold),
   front desk guests use walk-in and Both rooms and take an OTA-only room only when those are full. Below zero = more was sold than fits. */
export const roomFit = x => x.free.ota - x.online + x.free.both - Math.max(0, x.desk - x.free.walkin);
/* THE number for everything that sells online (booking website, every channel, Channex, calendar links, booking requests, the OTA grid).
   A type whose rooms are all "Both" gets exactly the number the hotel had before (core.nightAvail). `ignoreStop`: the desk accepting a request. */
export function onlineAvail(core, c, cx, type, d, exceptId, ignoreStop) {
  if (!ignoreStop && otaStopped(c, d)) return 0;
  const today = core.nightAvail(c, type, d, cx.act, cx.blks, cx.grps, cx.holds, exceptId || 0, 0);
  if (!mixedType(c, type)) return today;
  const x = roomsOn(core, c, cx, type, d, exceptId);
  if (!x.rooms.some(r => sellOf(r) !== 'walkin')) return 0;
  return Math.max(0, Math.min(today, roomFit(x) + overAllow(c, type, x.rooms.length)));
}
/* After an online booking: did it (or anything else) leave some night of a mixed type with no room for what was sold online? */
export function onlineShort(core, c, type, from, to) {
  if (!mixedType(c, type)) return false; const cx = ctxFor(core, c, from, to);
  for (let d = from; d < to; d = addDays(d, 1)) { const x = roomsOn(core, c, cx, type, d, 0); if (x.online > 0 && roomFit(x) + overAllow(c, type, x.rooms.length) < 0) return true; }
  return false;
}
/* Rooms left on a night for the hotel itself (no channel), and for one channel (only OTA rooms count; the manual cap for that channel limits it further). */
export function availAt(core, c, cx, type, d, channel, exceptId, ignoreStop) {
  if (!channel || channel === 'desk') return core.nightAvail(c, type, d, cx.act, cx.blks, cx.grps, cx.holds, exceptId || 0, 0);
  const a = onlineAvail(core, c, cx, type, d, exceptId, ignoreStop);
  const cap = cx.allot.get(type + '|' + d + '|' + channel); if (cap == null) return a;
  const sold = cx.act.filter(r => r.id !== exceptId && r.channel === channel && r.type === type && !r.dayUse && r.arrive <= d && d < r.depart).length;
  return Math.min(a, cap - sold);
}
const clamp = (v, p) => { if (p && p.minPrice > 0 && v < p.minPrice) v = p.minPrice; if (p && p.maxPrice > 0 && v > p.maxPrice) v = p.maxPrice; return v; };
const seasonHits = (s, type, d) => s.from <= d && d <= s.to && (!s.types || !s.types.length || s.types.includes('*') || s.types.includes(type)) && (!s.days || !s.days.length || s.days.includes(dowOf(d)));
/* The price of one night before discounts: the plan's rate in cents. `explicit` is true when it was typed in the ARI grid. */
export function nightBase(core, c, cx, type, d, planId, nights, idx) {   // `nights` (the whole stay) lets a room type's weekly price replace the normal price
  const S = c.selling, plan = S.plans.find(p => p.id === planId) || S.plans[0], typed = rowAt(cx, type, d, plan.id) || rowAt(cx, type, d, '*');
  const gr = v => { const g = RU.guardRange(c, type, d); if (g.floor && v < g.floor) v = g.floor; if (g.ceil && v > g.ceil) v = g.ceil; return v; };   // Setup > Price Limits
  if (typed && typed.rate != null) return { v: gr(clamp(typed.rate, plan)), explicit: true, seasons: [] };
  let v = core.rateFor(c, type, d, nights, idx); const weekly = core.weeklyNight(c, type, nights, idx), short = core.shortNight(c, type, nights, idx); const hit = [];
  for (const s of S.seasons) if (seasonHits(s, type, d)) { v = s.mode === 'amt' ? v + s.value : v * (1 + s.value / 100); hit.push(s.name); }
  v = v * (1 + (plan.adj || 0) / 100);
  const P = ((c.rules || {}).pricing || {});
  if ((P.hurdles || []).length && cx.act) { const h = RU.hurdleAdd(c, RU.occOn(c, cx.act, cx.blks || [], d)); if (h.add > 0) { v = v * (1 + h.add / 100); hit.push('Busy-night price +' + h.add + '%'); } if (h.min && h.add > 0 && v < h.min) v = h.min; }
  return { v: gr(clamp(Math.round(v), plan)), explicit: false, weekly, short, seasons: hit };
}
/* What the OTA price adds to the walk-in price for one price list ('web' = the hotel's booking website, else a channel): percent, then dollars (cents).
   c.otaAll is what "Same for all OTAs" set, for a channel that has no settings yet. No channel, or the desk = nothing added. */
export function markupFor(c, channel) {
  if (!channel || channel === 'desk') return { pct: 0, amt: 0 };
  if (channel === 'web') return { pct: c.selling.webMarkup || 0, amt: c.selling.webMarkupAmt || 0 };
  const x = channelOf(c, channel); return x ? { pct: x.markup || 0, amt: x.markupAmt || 0 } : { pct: (c.otaAll || {}).pct || 0, amt: (c.otaAll || {}).amt || 0 };
}
export const OTA_PLAN = '@ota';   // the ARI "rate plan" that holds an OTA price typed for one night: it IS the OTA price (no extra added on top)
export const nightRateFor = (core, c, cx, type, d, planId, channel, nights, idx) => {
  const b = nightBase(core, c, cx, type, d, planId, nights, idx), plan = c.selling.plans.find(p => p.id === planId) || c.selling.plans[0];
  if (channel && channel !== 'desk') {
    const o = rowAt(cx, type, d, OTA_PLAN);
    if (o && o.rate != null) { const g = RU.guardRange(c, type, d); let v = Math.round(o.rate * (1 + (plan.adj || 0) / 100)); if (g.floor && v < g.floor) v = g.floor; if (g.ceil && v > g.ceil) v = g.ceil; return { ...b, v: clamp(v, plan), explicit: true, otaTyped: true, seasons: [], weekly: false, short: false }; }
  }
  const m = markupFor(c, channel); return { ...b, v: clamp(Math.max(0, Math.round(b.v * (1 + m.pct / 100)) + m.amt), plan) };
};

/* ---------- promo codes ---------- */
export function promoUses(core, code) { return core.one("SELECT COUNT(*) n FROM res WHERE status<>'cancelled' AND data LIKE ?", '%"promoCode":' + JSON.stringify(String(code).toUpperCase()) + '%').n; }
// Is this code good for this stay? -> { ok, promo } or { ok:false, error }
export function promoCheck(core, c, code, q) {
  code = clip(code, 30).toUpperCase(); if (!code) return { ok: true, promo: null };
  const p = c.selling.promos.find(x => x.code === code && x.active !== false);
  if (!p) return { ok: false, error: 'That promo code is not valid.' };
  const today = q.today || c.bdate, nts = nightsBetween(q.arrive, q.depart);
  if (p.bookFrom && today < p.bookFrom || p.bookTo && today > p.bookTo) return { ok: false, error: 'That promo code is not valid today.' };
  if (p.from && q.arrive < p.from || p.to && addDays(q.depart, -1) > p.to) return { ok: false, error: 'That promo code does not cover those dates' + (p.from ? ' (stays ' + p.from + (p.to ? ' to ' + p.to : ' on') + ').' : '.') };
  if (p.minNights && nts < p.minNights) return { ok: false, error: 'That promo code needs a stay of at least ' + p.minNights + ' nights.' };
  if (p.types && p.types.length && q.type && !p.types.includes(q.type)) return { ok: false, error: 'That promo code is not for this room type.' };
  if (p.maxUses && promoUses(core, code) >= p.maxUses) return { ok: false, error: 'That promo code has already been used.' };
  return { ok: true, promo: p };
}
const spread = (arr, total) => { let left = total; return arr.map((v, i) => { const left0 = left, n = arr.length - i, cut = Math.min(v, Math.floor(left0 / n) + (i < left0 % n ? 1 : 0)); left -= cut; return cut; }); };

/* ---------- the quote ---------- */
// q: { type, plan, arrive, depart, adults, children, rooms, channel, promo, desk }  ->  { ok, reasons[], rooms (left), nights[], ... }
// `desk: true` skips the selling restrictions (stop sell, minimum stay...) because the desk may override them.
export function offer(core, c, cx, q) {
  const S = c.selling, info = typeInfoOf(c, q.type), plan = S.plans.find(p => p.id === (q.plan || 'BAR')) || S.plans[0], rooms = Math.max(1, Math.min(20, q.rooms || 1)), channel = q.channel || 'web', reasons = [];
  const nts = nightsBetween(q.arrive, q.depart);
  if (!(nts >= 1)) return { ok: false, reasons: ['Check the dates.'], nights: [] };
  const per = [], left = []; let explicit = false;
  for (let d = q.arrive, i = 0; d < q.depart; d = addDays(d, 1), i++) {
    const av = availAt(core, c, cx, q.type, d, channel, 0, q.desk), r = restrAt(cx, q.type, d, plan.id), nr = nightRateFor(core, c, cx, q.type, d, plan.id, channel, nts, i);
    left.push(av); if (nr.explicit) explicit = true;
    if (!q.desk && r.stop) reasons.push('Not available on ' + d + '.');
    per.push({ date: d, base: nr.v, seasons: nr.seasons, rate: nr.v, weekly: !!nr.weekly, short: !!nr.short });
  }
  const minLeft = Math.min(...left); if (minLeft < 1) reasons.unshift('Sold out for some of those nights.'); else if (minLeft < rooms) reasons.unshift('Only ' + minLeft + (minLeft === 1 ? ' room is' : ' rooms are') + ' left.');
  if (!q.desk) {
    const ra = restrAt(cx, q.type, q.arrive, plan.id), rd = restrAt(cx, q.type, q.depart, plan.id), min = Math.max(ra.minstay || 0, plan.minStay || 0);
    const hmin = ((c.rules || {}).stay || {}).minStay || 0; if (hmin && nts < hmin) reasons.push('This hotel\'s shortest stay is ' + hmin + ' nights.');
    if (min && nts < min) reasons.push('The minimum stay is ' + min + ' nights.'); if (ra.maxstay && nts > ra.maxstay) reasons.push('The maximum stay is ' + ra.maxstay + ' nights.');
    if (ra.cta) reasons.push('Arrivals are not accepted on ' + q.arrive + '.'); if (rd.ctd) reasons.push('Departures are not accepted on ' + q.depart + '.');
    if (S.maxNights && nts > S.maxNights && channel === 'web') reasons.push('Stays are limited to ' + S.maxNights + ' nights online. Please call the hotel.');
  }
  const guests = (q.adults || 1) + (q.children || 0); if (info.maxOcc && guests > rooms * info.maxOcc) reasons.push('This room sleeps ' + info.maxOcc + (info.maxOcc === 1 ? ' guest' : ' guests') + '.');
  // discounts
  const los = S.los.filter(x => nts >= x.minNights).sort((a, b) => b.pct - a.pct)[0] || null; let promo = null, promoError = '';
  if (q.promo) { const pc = promoCheck(core, c, q.promo, q); if (pc.ok) promo = pc.promo; else promoError = pc.error; }
  const pct = x => per.forEach(n => { n.rate = Math.round(n.rate * (1 - x / 100)); });
  const weekly = per.some(n => n.weekly);   // a weekly price already is the long-stay price, so the longer-stay % is not taken off it again
  const short = per.some(n => n.short);   // the short-stay price is a long-stay price too: the longer-stay % is not taken off it either
  if (los && !explicit && !weekly && !short) { pct(los.pct); }
  let promoOff = 0; if (promo) {
    if (promo.kind === 'amt') { const cuts = spread(per.map(n => n.rate), Math.min(promo.value, per.reduce((s, n) => s + n.rate, 0))); per.forEach((n, i) => { n.rate -= cuts[i]; promoOff += cuts[i]; }); }
    else { const before = per.reduce((s, n) => s + n.rate, 0); pct(promo.value); promoOff = before - per.reduce((s, n) => s + n.rate, 0); }
  }
  per.forEach(n => { n.rate = clamp(n.rate, plan); });
  // taxes: the same way the folio posts them (each tax rounded on each night's room charge)
  const rm = c.codes.find(k => k.code === 'RM') || { tax: [] }, taxes = {};
  for (const n of per) { n.tax = 0; for (const tc of rm.tax || []) { const t = c.taxes.find(x => x.code === tc); const a = t ? Math.round(n.rate * t.pct / 100) : 0; if (a) { n.tax += a; (taxes[t.code] = taxes[t.code] || { code: t.code, name: t.name, pct: t.pct, amount: 0 }).amount += a * rooms; } } }
  const xpOne = RU.extraPerson(c, { type: q.type, adults: Math.ceil((q.adults || 1) / rooms), children: Math.ceil((q.children || 0) / rooms), childAges: q.childAges }), extra = (weekly && xpOne.week > 0 ? xpOne.week * Math.ceil(nts / (c.weeklyNights || 7)) : xpOne.total * nts) * rooms;   // a weekly stay pays the per-week extra-guest fee instead
  const room = per.reduce((s, n) => s + n.rate, 0) * rooms, tax = per.reduce((s, n) => s + n.tax, 0) * rooms, base = per.reduce((s, n) => s + n.base, 0) * rooms;
  return { ok: !reasons.length, reasons, type: q.type, plan: plan.id, planName: plan.name, refundable: plan.refundable !== false, nights: per, nightCount: nts, rooms, roomsLeft: minLeft, room, extra, extraText: xpOne.text, tax, total: room + extra + tax, perRoomTotal: (room + extra + tax) / rooms,
    taxes: Object.values(taxes), base, discount: Math.max(0, base - room), los: los && !explicit && !weekly && !short ? los.pct : 0, weekly, short, shortNights: c.midNights || 0, promo: promo ? promo.code : '', promoOff: promoOff * rooms, promoError, avgNight: Math.round(per.reduce((s, n) => s + n.rate, 0) / nts) };
}

/* ---------- the grid on the Channels screen ---------- */
export function grid(core, c, from, days, list) {   // `list`: the price list the OTA columns show ('web' or a channel id)
  const to = addDays(from, days - 1), cx = ctxFor(core, c, from, to), chans = ['web'].concat((c.channels || []).filter(x => x.enabled).map(x => x.id)), out = [];
  for (const t of c.types) {
    const rows = [], total = c.rooms.filter(r => r.type === t.code).length;
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i), r = restrAt(cx, t.code, d, '*'), typed = rowAt(cx, t.code, d, 'BAR'), nr = nightRateFor(core, c, cx, t.code, d, 'BAR', ''), allot = {};
      for (const ch of chans) { const cap = cx.allot.get(t.code + '|' + d + '|' + ch); if (cap != null) allot[ch] = cap; }
      const sold = cx.act.filter(x => x.type === t.code && !x.dayUse && x.arrive <= d && d < x.depart).length;
      const ota = list ? nightRateFor(core, c, cx, t.code, d, 'BAR', list) : null;
      rows.push({ d, ...(ota ? { online: Math.max(0, availAt(core, c, cx, t.code, d, list)), otaRate: ota.v, otaTyped: !!ota.otaTyped, walk: core.rateFor(c, t.code, d) } : {}), avail: core.nightAvail(c, t.code, d, cx.act, cx.blks, cx.grps, cx.holds, 0, 0), sold, rate: nr.v, typed: !!(typed && typed.rate != null), seasons: nr.seasons, minstay: r.minstay, maxstay: r.maxstay, cta: r.cta, ctd: r.ctd, stop: r.stop, allot });
    }
    out.push({ code: t.code, name: t.name, total, otaRooms: c.rooms.filter(r => r.type === t.code && sellOf(r) !== 'walkin').length, overbook: typeInfoOf(c, t.code).overbook, rows });
  }
  return { from, days, types: out, channels: chans };
}
export { DOW };
