// Hotel Desk: the public booking page and its server side (no login). https://trivedipos.com/hotel/book/<hotel-slug>
// Guests search by dates, see each room type with photos and the full price (taxes included), book, and later look at or cancel their booking
// with a private link. Payment is AT THE HOTEL: no card is asked for or kept. Each hotel chooses Instant booking or Request to book.
// publicHandle(core, req) is called by hotel.js for every public request of one hotel. It answers { status, json } or { status, raw:{type, body|bytes} }, plus `mails`.
import * as UF from './hotel-unifi.js';
import * as RW from './hotel-rulesrun.js';
import * as nc from 'node:crypto';
import { offer, ctxFor, availAt, restrAt, nightRateFor, typeInfoOf, addDays, nightsBetween, isDay, dowOf, promoCheck } from './hotel-ari.js';
import { icalExport } from './hotel-channels.js';
import { mediaGet, roomTotal, feeAmount } from './hotel-sell.js';
import { pcLine, pcView, pcSave } from './hotel-precheck.js';
import { publicKiosk } from './hotel-kiosk.js';

const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const usd = v => '$' + (v / 100).toFixed(2);
const validEmail = s => s.length <= 120 && /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/i.test(s);
const t12 = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); if (!m) return String(t || ''); const h = +m[1]; return ((h % 12) || 12) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM'); };
const ARRIVALS = ['', 'Before 3 PM', '3 PM to 6 PM', '6 PM to 9 PM', '9 PM to midnight', 'After midnight'];
const ME = { username: 'Website', name: 'Website', role: 'desk' };

/* A small limit per address and per kind of request, kept in memory (a restart forgets it, which is fine for this). */
function limited(core, key, max, ms) { core._rl = core._rl || {}; const t = now(), a = (core._rl[key] = (core._rl[key] || []).filter(x => x > t - ms)); if (a.length >= max) return true; a.push(t); if (Object.keys(core._rl).length > 4000) core._rl = {}; return false; }

/* What the public page may know about the hotel. Nothing private: no staff, no e-mail settings, no secrets. */
const profileOf = c => { const P = (c.rules || {}).profile || {}, M = (c.rules || {}).messages || {}, o = {}; for (const k of ['stars', 'directions', 'lat', 'lng', 'houseRules', 'childPolicy', 'petPolicy', 'bedPolicy', 'googleUrl', 'tripUrl', 'seoTitle', 'seoDesc', 'lang']) o[k] = P[k] == null ? '' : P[k]; o.faq = (P.faq || []).map(x => ({ q: x.q, a: x.a })); o.privacy = M.privacyContact || ''; return o; };
export function pubInfo(core, c, hotel, origin) {
  const S = c.selling, b = S.brand, media = id => id ? '/hotel/book/' + hotel.slug + '/img/' + id : '';
  const city = [c.city, [c.state, c.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return { name: c.name, slug: hotel.slug, origin, address: c.address || '', cityLine: city, city: c.city || '', state: c.state || '', zip: c.zip || '', phone: b.phone || c.resPhone || c.phone || '', email: b.email || '', color: b.color, tagline: b.tagline, about: b.about, mapUrl: b.mapUrl, logo: media(b.logoId), hero: media(b.heroId),
    checkin: t12(c.checkinTime), checkout: t12(c.checkoutTime), checkinRaw: c.checkinTime, checkoutRaw: c.checkoutTime, mode: S.mode, maxRooms: S.maxRooms, maxNights: S.maxNights, dayUse: S.dayUse.enabled ? { from: S.dayUse.from, to: S.dayUse.to } : null, today: c.bdate, arrivals: ARRIVALS,
    sellMessage: ((c.rules || {}).stay || {}).sellMessage || '', showTaxInc: !!((c.rules || {}).stay || {}).showTaxInc, trackLinks: !!((c.rules || {}).profile || {}).trackLinks, profile: profileOf(c),
    policies: core.policyText(c), types: c.types.filter(t => typeInfoOf(c, t.code).online !== false && c.rooms.some(r => r.type === t.code)).map(t => { const i = typeInfoOf(c, t.code); return { code: t.code, name: t.name, desc: i.desc, amen: i.amen, maxOcc: i.maxOcc, photos: i.photos.map(media) }; }) };
}
export function renderBookPage(info) {
  const e = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])), url = info.origin + '/hotel/book/' + info.slug;
  const P = info.profile || {}, desc = (P.seoDesc || info.tagline || info.about || ('Book a room at ' + info.name + (info.city ? ' in ' + info.city : '') + '. Pay at the hotel.')).replace(/\s+/g, ' ').slice(0, 155);
  const ld = { '@context': 'https://schema.org', '@type': 'Hotel', name: info.name, description: (info.about || desc).slice(0, 500), url, ...(info.phone ? { telephone: info.phone } : {}), ...(info.email ? { email: info.email } : {}),
    address: { '@type': 'PostalAddress', streetAddress: info.address, addressLocality: info.city, addressRegion: info.state, postalCode: info.zip }, ...(info.hero ? { image: info.origin + info.hero } : info.logo ? { image: info.origin + info.logo } : {}),
    ...(info.checkinRaw ? { checkinTime: info.checkinRaw } : {}), ...(info.checkoutRaw ? { checkoutTime: info.checkoutRaw } : {}), ...(info.mapUrl ? { hasMap: info.mapUrl } : {}), ...(P.stars ? { starRating: { '@type': 'Rating', ratingValue: String(P.stars) } } : {}), ...(P.lat && P.lng ? { geo: { '@type': 'GeoCoordinates', latitude: Number(P.lat), longitude: Number(P.lng) } } : {}), ...(P.houseRules ? { petsAllowed: /pets? (are )?(allowed|welcome)/i.test(P.petPolicy || '') } : {}) };
  const sec = (h, t) => t ? `<section class="card"><h2>${e(h)}</h2><p>${e(t).replace(/\n/g, '<br>')}</p></section>` : '';
  const more = (info.sellMessage ? `<div class="notice" role="status">${e(info.sellMessage)}</div>` : '') + sec('Directions', P.directions) + sec('House rules', P.houseRules) + sec('Children', P.childPolicy) + sec('Pets', P.petPolicy) + sec('Extra beds', P.bedPolicy)
    + ((P.faq || []).length ? `<section class="card"><h2>Questions and answers</h2>${P.faq.map(x => `<details><summary>${e(x.q)}</summary><p>${e(x.a)}</p></details>`).join('')}</section>` : '') + ((P.googleUrl || P.tripUrl) ? `<p class="small">${P.googleUrl ? `<a href="${e(P.googleUrl)}" rel="noopener" target="_blank">Read our Google reviews</a>` : ''}${P.googleUrl && P.tripUrl ? ' · ' : ''}${P.tripUrl ? `<a href="${e(P.tripUrl)}" rel="noopener" target="_blank">Read our Tripadvisor reviews</a>` : ''}</p>` : '');
  const json = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028|\u2029/g, '');
  return `<!doctype html>
<html lang="${e(['en', 'es', 'fr'].includes((info.profile || {}).lang) ? info.profile.lang : 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(((info.profile || {}).seoTitle) || (info.name + ' - Book direct' + (info.city ? ' | ' + info.city : '')))}</title>
<meta name="description" content="${e(desc)}">
<link rel="canonical" href="${e(url)}">
<meta property="og:type" content="website"><meta property="og:title" content="${e(P.seoTitle || (info.name + ' - Book direct'))}"><meta property="og:description" content="${e(desc)}"><meta property="og:url" content="${e(url)}">${info.hero ? `<meta property="og:image" content="${e(info.origin + info.hero)}">` : ''}
<meta name="theme-color" content="${e(info.color)}">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/hotel/book.css">
<script type="application/ld+json">${json(ld)}</script>
<style>:root{--brand:${e(info.color)}}</style>
</head>
<body>
<header class="hero"${info.hero ? ` style="background-image:linear-gradient(rgba(0,0,0,.35),rgba(0,0,0,.55)),url('${e(info.hero)}')"` : ''}>
  <div class="wrap">${info.logo ? `<img class="logo" src="${e(info.logo)}" alt="${e(info.name)} logo">` : ''}<h1>${e(info.name)}</h1>${info.tagline ? `<p class="tag">${e(info.tagline)}</p>` : ''}<p class="addr">${e([info.address, info.cityLine].filter(Boolean).join(', '))}</p></div>
</header>
<main class="wrap" id="app" data-slug="${e(info.slug)}"><noscript><p>Please turn on JavaScript to book online, or call ${e(info.phone || 'the hotel')}.</p></noscript></main>
<div class="wrap" id="more">${more}</div>
<footer class="wrap foot"><p><b>${e(info.name)}</b><br>${e([info.address, info.cityLine].filter(Boolean).join(', '))}${info.mapUrl ? ` · <a href="${e(info.mapUrl)}" rel="noopener" target="_blank">Map and directions</a>` : ''}${info.phone ? `<br>Phone: <a href="tel:${e(String(info.phone).replace(/[^+\d]/g, ''))}">${e(info.phone)}</a>` : ''}</p><p class="small">Check-in from ${e(info.checkin)} · Check-out by ${e(info.checkout)}</p></footer>
<script type="application/json" id="hd-info">${json(info)}</script>
<script src="/hotel/book.js" defer></script>
</body>
</html>`;
}
export const BOOK_HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };

/* ---------- the search ---------- */
function stayFrom(core, c, q) {
  const S = c.selling, day = k => { if (!isDay(q[k])) throw err(400, 'Pick your ' + (k === 'arrive' ? 'arrival' : 'departure') + ' date.'); return q[k]; };
  const arrive = day('arrive'), dayUse = !!(q.dayuse && S.dayUse.enabled), depart = dayUse ? arrive : day('depart');
  if (arrive < c.bdate) throw err(400, 'The arrival date has already passed.'); if (arrive > addDays(c.bdate, 540)) throw err(400, 'We cannot take bookings that far ahead yet.');
  if (!dayUse && depart <= arrive) throw err(400, 'Your departure must be after your arrival.');
  const adults = Math.round(Number(q.adults) || 2), children = Math.round(Number(q.children) || 0), rooms = Math.round(Number(q.rooms) || 1);
  if (adults < 1 || adults > 20 || children < 0 || children > 10) throw err(400, 'Check the number of guests.'); if (rooms < 1 || rooms > S.maxRooms) throw err(400, 'You can book from 1 to ' + S.maxRooms + ' rooms online. Please call the hotel for more.');
  return { arrive, depart, adults, children, rooms, dayUse, promo: clip(q.promo, 30).toUpperCase(), agent: clip(q.agent, 20).toUpperCase(), src: ((c.rules || {}).profile || {}).trackLinks ? clip(q.src, 30).replace(/[^A-Za-z0-9_.-]/g, '') : '' };
}
const dayOffer = (core, c, cx, type, st, plan) => {   // a day-use price: a percent of the nightly rate, no night is used up, taxes as for a room
  const S = c.selling, rate = nightRateFor(core, c, cx, type, st.arrive, 'BAR', 'web').v, v = Math.round(rate * S.dayUse.pct / 100), rm = c.codes.find(k => k.code === 'RM') || { tax: [] }, taxes = {}; let tax = 0;
  for (const tc of rm.tax || []) { const t = c.taxes.find(x => x.code === tc); const a = t ? Math.round(v * t.pct / 100) : 0; if (a) { tax += a; taxes[t.code] = { code: t.code, name: t.name, pct: t.pct, amount: a * st.rooms }; } }
  const left = availAt(core, c, cx, type, st.arrive, 'web'), r = restrAt(cx, type, st.arrive, '*', 'web'), reasons = []; if (left < st.rooms) reasons.push(left < 1 ? 'Sold out that day.' : 'Only ' + left + ' left.'); if (r.stop) reasons.push('Not available that day.');
  return { ok: !reasons.length, reasons, type, plan: 'DAY', planName: 'Day use ' + S.dayUse.from + ' to ' + S.dayUse.to, refundable: true, nights: [{ date: st.arrive, base: v, rate: v, tax }], nightCount: 0, rooms: st.rooms, roomsLeft: left, room: v * st.rooms, tax: tax * st.rooms, total: (v + tax) * st.rooms, taxes: Object.values(taxes), discount: 0, promo: '', promoError: '', avgNight: v, dayUse: true };
};
export function search(core, c, q) {
  const st = stayFrom(core, c, q), S = c.selling, cx = ctxFor(core, c, st.arrive, addDays(st.depart, 1)), results = []; let promoError = '', agent = null;
  if (st.agent) agent = S.agents.find(a => a.code === st.agent) || null;
  if (st.promo && !st.dayUse) { const pc = promoCheck(core, c, st.promo, { arrive: st.arrive, depart: st.depart, today: c.bdate }); if (!pc.ok) promoError = pc.error; }
  for (const t of c.types) {
    const i = typeInfoOf(c, t.code); if (i.online === false || !c.rooms.some(r => r.type === t.code)) continue; const options = [];
    if (st.dayUse) options.push(dayOffer(core, c, cx, t.code, st));
    else for (const p of S.plans) if (p.active) options.push(offer(core, c, cx, { type: t.code, plan: p.id, arrive: st.arrive, depart: st.depart, adults: st.adults, children: st.children, rooms: st.rooms, channel: 'web', promo: st.promo }));
    const good = options.filter(o => o.ok); const shown = (good.length ? good : options.slice(0, 1)).map(o => ({ plan: o.plan, planName: o.planName, desc: (S.plans.find(p => p.id === o.plan) || {}).desc || '', refundable: o.refundable, ok: o.ok, reasons: o.reasons, nights: o.nights.map(n => ({ date: n.date, rate: n.rate, tax: n.tax })), room: o.room, extra: o.extra || 0, extraText: o.extraText || "", tax: o.tax, total: o.total, taxes: o.taxes, discount: o.discount, promo: o.promo, weekly: !!o.weekly, short: !!o.short, shortNights: o.shortNights || 0, promoOff: o.promoOff || 0, avgNight: o.avgNight, left: o.roomsLeft, nightCount: o.nightCount }));
    results.push({ type: t.code, name: t.name, desc: i.desc, amen: i.amen, maxOcc: i.maxOcc, photos: i.photos.map(id => '/hotel/book/' + core.hotelSlug + '/img/' + id), available: good.length > 0, options: shown });
  }
  results.sort((a, b) => (b.available ? 1 : 0) - (a.available ? 1 : 0) || (a.options[0].total - b.options[0].total));
  return { stay: { arrive: st.arrive, depart: st.depart, nights: nightsBetween(st.arrive, st.depart), adults: st.adults, children: st.children, rooms: st.rooms, dayUse: st.dayUse }, promoError, agent: agent ? agent.name : '', results };
}

/* ---------- making the booking ---------- */
// Re-checks everything (the guest's screen may be old), then makes the reservation(s). q = stay + type + plan; `desk: true` when a staff member accepted a request.
export function createBooking(core, c, q, guest, extra) {
  const S = c.selling, st = stayFrom(core, c, { ...q, dayuse: q.dayUse }), type = c.types.find(t => t.code === clip(q.type, 8).toUpperCase()); if (!type || typeInfoOf(c, type.code).online === false) throw err(400, 'Pick a room.');
  const cx = ctxFor(core, c, st.arrive, addDays(st.depart, 1)), planId = st.dayUse ? 'DAY' : clip(q.plan, 12) || 'BAR';
  let o; if (st.dayUse) o = dayOffer(core, c, cx, type.code, st); else { if (!S.plans.some(p => p.id === planId && p.active)) throw err(400, 'That rate is not available any more.'); o = offer(core, c, cx, { type: type.code, plan: planId, arrive: st.arrive, depart: st.depart, adults: st.adults, children: st.children, rooms: st.rooms, channel: 'web', promo: st.promo, desk: !!extra.desk }); }
  if (!o.ok) throw err(409, (o.reasons[0] || 'That room is no longer available.') + ' Please search again.');
  const agent = st.agent ? S.agents.find(a => a.code === st.agent) : null, token = extra.token || nc.randomBytes(12).toString('hex'), confs = [], ids = [];
  for (let i = 0; i < st.rooms; i++) {
    const a = { last: guest.last, first: guest.first, email: guest.email, phone: guest.phone, arrive: st.arrive, depart: st.depart, type: type.code, adults: Math.ceil(st.adults / st.rooms), children: Math.floor(st.children / st.rooms), source: st.src ? 'Website: ' + st.src : 'Website', market: 'Online', guarantee: 'Pay at hotel', requests: clip((guest.arrivalTime ? 'Arrival: ' + guest.arrivalTime + '. ' : '') + (guest.requests || ''), 300), dayUse: st.dayUse, dayFrom: S.dayUse.from, dayTo: S.dayUse.to, rate: st.dayUse ? o.nights[0].rate : undefined, oversell: false };
    const r0 = core.resSave(a, ME, c), r = core.getRes(r0.id);
    if (!st.dayUse) { const rates = {}; o.nights.forEach(n => { rates[n.date] = n.rate; }); r.rates = rates; r.rate = o.nights[0].rate; r.rateManual = false; r.wk = !!o.weekly; if (o.short) r.sp = true; else delete r.sp; delete r.cardNights; }
    r.channel = 'web'; r.bookingToken = token; r.planId = planId; r.refundable = o.refundable; if (o.promo) r.promoCode = o.promo; r.lock = { total: o.total / st.rooms, tax: o.tax / st.rooms, at: now(), plan: o.planName };   // rate lock: the price shown is the price kept
    if (agent) { r.agentId = agent.id; r.commission = { pct: agent.pct, amount: Math.round(roomTotal(core, r) * agent.pct / 100), who: agent.name }; }
    r.policyAccepted = { at: now() }; r.history.push({ at: now(), by: ME.username, what: 'Booked on the hotel website' + (extra.fromRequest ? ' (request accepted by ' + extra.fromRequest + ')' : '') + ', total ' + usd(o.total / st.rooms) + ' with tax' }); core.putRes(r); confs.push(r.conf); ids.push(r.id);
  }
  return { token, confs, ids, offer: o, stay: st, typeName: type.name, planName: o.planName };
}
function guestFrom(b) {
  const g = b.guest || {}, out = { first: clip(g.first, 60), last: clip(g.last, 60), email: clip(g.email, 120).toLowerCase(), phone: clip(g.phone, 30), arrivalTime: ARRIVALS.includes(g.arrivalTime) ? g.arrivalTime : '', requests: clip(g.requests, 250) };
  if (!out.first) throw err(400, 'Type your first name.'); if (!out.last) throw err(400, 'Type your last name.'); if (!validEmail(out.email)) throw err(400, 'Type a valid e-mail address. We send your confirmation there.'); if (out.phone.replace(/\D/g, '').length < 7) throw err(400, 'Type a phone number the hotel can reach you on.'); return out;
}
const manageUrl = (info, token) => info.origin + '/hotel/book/' + info.slug + '?m=' + token;
function foot(c) { return '\n' + c.name + (c.address ? '\n' + c.address : '') + (c.city ? '\n' + [c.city, [c.state, c.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '') + (c.phone ? '\n' + c.phone : '') + '\n'; }
function stayLines(c, res) { return 'Arrival: ' + res.stay.arrive + (res.stay.dayUse ? ' (day use ' + c.selling.dayUse.from + ' to ' + c.selling.dayUse.to + ')' : ' (check-in from ' + t12(c.checkinTime) + ')') + (res.stay.dayUse ? '' : '\nDeparture: ' + res.stay.depart + ' (check-out by ' + t12(c.checkoutTime) + ')') + '\nRoom: ' + res.typeName + (res.stay.rooms > 1 ? ' x ' + res.stay.rooms : '') + '\nRate: ' + res.planName + '\nGuests: ' + res.stay.adults + ' adults' + (res.stay.children ? ', ' + res.stay.children + ' children' : ''); }
// the confirmation e-mail, plus the guest's private pre-check-in link(s)
function confirmMail(core, c, info, g, res) {
  const m = confirmMail0(core, c, info, g, res); let add = '';
  for (const id of res.ids || []) { const r = core.getRes(id), l = pcLine(core, c, r); if (l) add += (res.ids.length > 1 ? '\nConfirmation ' + r.conf + ':' : '') + l; }
  if (add && m) m.text = m.text.replace(/\n*$/, '\n') + add; return m;
}
function confirmMail0(core, c, info, g, res) {
  const subject = 'Your reservation at ' + c.name + ' · ' + res.confs[0];
  if (c.rules.messages.tplConfirm) { const m = RW.guestMail(core, c, { first: g.first, last: g.last, conf: res.confs.join(', '), arrive: res.stay.arrive, depart: res.stay.depart, email: g.email, guarantee: 'Pay at hotel' }, 'confirm'); m.subject = subject; m.text = m.text.replace(/\n\n$/, '\n') + '\nView or cancel your booking: ' + manageUrl(info, res.token) + '\n'; return m; }
  return { to: g.email, subject, fromName: c.name, text: 'Dear ' + g.first + ' ' + g.last + ',\n\nThank you for booking with ' + c.name + '. Your reservation is confirmed.\n\nConfirmation number' + (res.confs.length > 1 ? 's' : '') + ': ' + res.confs.join(', ') + '\n' + stayLines(c, res) + '\nTotal with tax: ' + usd(res.offer.total) + ' (the price is kept for you)\nPayment: at the hotel. No card was charged.\n\nHotel policies:\n' + core.policyText(c).join('\n') + '\n\nView or cancel your booking: ' + manageUrl(info, res.token) + '\n' + foot(c) };
}
const hotelMail = (c, info, subject, text) => info.email ? [{ to: info.email, subject, fromName: c.name, text }] : [];
export function bookNow(core, c, info, b, ip) {
  const S = c.selling; if (!S.enabled) throw err(404, 'Online booking is not available.');
  if (b.website) return { status: 200, json: { ok: true, confs: ['0'], pending: false } };   // a hidden box only robots fill in: pretend it worked
  if (b.t0 && now() - Number(b.t0) < 1500) throw err(429, 'That was very quick. Please check your details and press Book again.');
  if (limited(core, 'book:' + ip, 8, 15 * 6e4)) throw err(429, 'Too many tries from your connection. Please wait a few minutes, or call the hotel.');
  if (!b.agree) throw err(400, 'Please tick the box to accept the hotel policies.');
  const g = guestFrom(b), q = { type: b.type, plan: b.plan, arrive: b.arrive, depart: b.depart, adults: b.adults, children: b.children, rooms: b.rooms, promo: b.promo, agent: b.agent, src: b.src, dayUse: !!b.dayUse };
  if (S.mode === 'request') {
    if (core.one("SELECT COUNT(*) n FROM breq WHERE status='pending'").n >= 100) throw err(429, 'The hotel has many requests waiting. Please call to book.');
    const dupe = core.rows("SELECT data FROM breq WHERE status='pending' ORDER BY id DESC LIMIT 200").map(x => JSON.parse(x.data)).filter(x => x.guest.email === g.email).length; if (dupe >= 3) throw err(429, 'You already have requests waiting. The hotel will answer them soon.');
    const st = stayFrom(core, c, { ...q, dayuse: q.dayUse }), cx = ctxFor(core, c, st.arrive, addDays(st.depart, 1)), type = c.types.find(t => t.code === clip(q.type, 8).toUpperCase()); if (!type) throw err(400, 'Pick a room.');
    const o = st.dayUse ? dayOffer(core, c, cx, type.code, st) : offer(core, c, cx, { type: type.code, plan: clip(q.plan, 12) || 'BAR', arrive: st.arrive, depart: st.depart, adults: st.adults, children: st.children, rooms: st.rooms, channel: 'web', promo: st.promo });
    if (!o.ok) throw err(409, (o.reasons[0] || 'That room is not available.') + ' Please search again.');
    const token = nc.randomBytes(12).toString('hex'), data = { token, q: { ...q, type: type.code, plan: o.plan }, typeName: type.name, planName: o.planName, guest: g, total: o.total, room: o.room, tax: o.tax, nights: st.dayUse ? 0 : o.nightCount, rooms: st.rooms, createdAt: now(), policyAccepted: now(), origin: info.origin };
    core.sql.exec("INSERT INTO breq(status,created,data) VALUES('pending',?,?)", now(), JSON.stringify(data)); const id = core.one('SELECT MAX(id) n FROM breq').n; core.note('bookings', 'Request', 'breq:' + id, 'Booking request from ' + g.last + (g.first ? ', ' + g.first : '') + ': ' + st.arrive + ' to ' + st.depart + '. Answer it.');
    return { status: 200, json: { ok: true, pending: true, request: id, token, total: o.total }, mails: [{ to: g.email, subject: 'We received your request · ' + c.name, fromName: c.name, text: 'Dear ' + g.first + ' ' + g.last + ',\n\nThank you. ' + c.name + ' received your booking request and will answer by e-mail soon. Your room is not confirmed until you hear from us.\n\nArrival: ' + st.arrive + (st.dayUse ? ' (day use)' : '\nDeparture: ' + st.depart) + '\nRoom: ' + type.name + (st.rooms > 1 ? ' x ' + st.rooms : '') + '\nTotal with tax: ' + usd(o.total) + '\nPayment: at the hotel.\n' + foot(c) }].concat(hotelMail(c, info, 'New booking request: ' + g.last + ', ' + g.first, 'A guest asked to book on your website:\n\n' + g.first + ' ' + g.last + ', ' + g.email + ', ' + g.phone + '\n' + type.name + ', ' + st.arrive + ' to ' + st.depart + '\nTotal ' + usd(o.total) + '\n\nOpen Hotel Desk > Manage > Booking Requests to accept or decline.\n')) };
  }
  const res = createBooking(core, c, q, g, {}); core.log('Website', 'online booking ' + res.confs.join(',')); core.note('bookings', 'Website', 'res:' + (res.ids || [])[0], 'New online booking ' + res.confs.join(', ') + ': ' + g.last + (g.first ? ', ' + g.first : ''));
  return { status: 200, json: { ok: true, pending: false, confs: res.confs, token: res.token, total: res.offer.total, manage: manageUrl(info, res.token) }, mails: [confirmMail(core, c, info, g, res)].concat(hotelMail(c, info, 'New online booking ' + res.confs[0] + ': ' + g.last + ', ' + g.first, 'New booking on your website.\n\n' + g.first + ' ' + g.last + ', ' + g.email + ', ' + g.phone + '\n' + stayLines(c, res) + '\nConfirmation: ' + res.confs.join(', ') + '\nTotal ' + usd(res.offer.total) + '\n')) };
}

/* ---------- booking requests (the inbox at the desk) ---------- */
export const requestList = (core, c, status) => core.rows('SELECT * FROM breq' + (status ? ' WHERE status=?' : '') + ' ORDER BY id DESC LIMIT 200', ...(status ? [status] : [])).map(r => { const d = JSON.parse(r.data); return { id: r.id, status: r.status, created: r.created, token: undefined, q: d.q, typeName: d.typeName, planName: d.planName, guest: d.guest, total: d.total, nights: d.nights, rooms: d.rooms, answered: d.answered || null, confs: d.confs || [], reason: d.reason || '' }; });
export function acceptRequest(core, c, id, me) {
  const r = core.one('SELECT * FROM breq WHERE id=?', id); if (!r) throw err(404, 'That request was not found.'); if (r.status !== 'pending') throw err(409, 'That request was already ' + r.status + '.');
  const d = JSON.parse(r.data), info = pubInfo(core, c, { slug: core.hotelSlug }, d.origin || '');
  let res; try { res = createBooking(core, c, d.q, d.guest, { desk: true, token: d.token, fromRequest: me.username }); } catch (e) { if (e.code) throw err(409, e.message.replace(' Please search again.', '') + ' Decline the request, or change the dates by phone.'); throw e; }
  d.answered = { at: now(), by: me.username }; d.confs = res.confs; core.sql.exec("UPDATE breq SET status='accepted', data=? WHERE id=?", JSON.stringify(d), id); core.log(me.username, 'accepted booking request ' + id);
  return { status: 200, json: { ok: true, confs: res.confs }, mails: [confirmMail(core, c, info, d.guest, res)] };
}
export function declineRequest(core, c, id, reason, me) {
  const r = core.one('SELECT * FROM breq WHERE id=?', id); if (!r) throw err(404, 'That request was not found.'); if (r.status !== 'pending') throw err(409, 'That request was already ' + r.status + '.');
  const d = JSON.parse(r.data); d.answered = { at: now(), by: me.username }; d.reason = reason; core.sql.exec("UPDATE breq SET status='declined', data=? WHERE id=?", JSON.stringify(d), id); core.log(me.username, 'declined booking request ' + id);
  return { status: 200, json: { ok: true }, mails: [{ to: d.guest.email, subject: 'About your booking request · ' + c.name, fromName: c.name, text: 'Dear ' + d.guest.first + ' ' + d.guest.last + ',\n\nThank you for your interest in ' + c.name + '. We are sorry, we cannot confirm the stay you asked for (' + d.q.arrive + ' to ' + d.q.depart + ').' + (reason ? '\n\n' + reason : '') + '\n\nPlease call us and we will find something that works.\n' + foot(c) }] };
}
// Staff accept/decline come in through the normal desk route, which only knows `mail` (one) or `mails` (several): see hotel.js.

/* ---------- the guest's own link: look at the booking, cancel it ---------- */
function manageView(core, c, token) {
  const list = core.rows('SELECT data FROM res WHERE data LIKE ?', '%"bookingToken":"' + token + '"%').map(x => JSON.parse(x.data)).filter(r => r.bookingToken === token); if (!list.length) return null;
  const free = c.policies && c.policies.cancelHours != null ? c.policies.cancelHours : 24, r0 = list[0], t = (c.checkinTime || '15:00').split(':');
  const until = new Date(Date.parse(r0.arrive + 'T00:00:00Z') + (+t[0] * 60 + +t[1]) * 6e4 - free * 36e5).toISOString().slice(0, 16).replace('T', ' ');
  const rows = list.map(r => ({ conf: r.conf, status: r.status, type: (c.types.find(x => x.code === r.type) || {}).name || r.type, arrive: r.arrive, depart: r.depart, adults: r.adults, children: r.children || 0, plan: r.lock ? r.lock.plan : '', total: r.lock ? Math.round(r.lock.total) : roomTotal(core, r), canCancel: r.status === 'reserved', fee: r.status === 'reserved' ? feeAmount(core, c, r, 'cancel') : 0, name: r.first + ' ' + r.last, dayUse: !!r.dayUse }));
  return { hotel: c.name, rows, freeUntil: until, policies: core.policyText(c), nonRefundable: list.some(r => r.refundable === false) };
}
function cancelByGuest(core, c, info, token, ip) {
  if (limited(core, 'cxl:' + ip, 10, 15 * 6e4)) throw err(429, 'Too many tries. Please call the hotel.');
  const list = core.rows('SELECT data FROM res WHERE data LIKE ?', '%"bookingToken":"' + token + '"%').map(x => JSON.parse(x.data)).filter(r => r.bookingToken === token && r.status === 'reserved'); if (!list.length) throw err(409, 'There is nothing left to cancel on this booking.');
  let fee = 0; for (const r of list) fee += core.doCancel(r, ME, 'Cancelled by the guest on the website', {}, c);
  const g = list[0]; core.note('bookings', 'Website', 'res:' + g.id, 'Guest cancelled reservation ' + list.map(r => r.conf).join(', ') + ': ' + g.last + (g.first ? ', ' + g.first : ''));
  return { status: 200, json: { ok: true, cancelled: list.length, fee }, mails: g.email ? [{ to: g.email, subject: 'Your reservation is cancelled · ' + c.name, fromName: c.name, text: 'Dear ' + g.first + ' ' + g.last + ',\n\nYour reservation at ' + c.name + ' (' + list.map(r => r.conf).join(', ') + ', ' + g.arrive + ' to ' + g.depart + ') is cancelled.' + (fee ? '\n\nA cancellation fee of ' + usd(fee) + ' plus tax applies under the hotel\'s policy and will be taken at the hotel.' : '\n\nThere is no charge.') + '\n' + foot(c) }].concat(hotelMail(c, info, 'Online booking cancelled: ' + g.last + ', ' + g.first, 'The guest cancelled ' + list.map(r => r.conf).join(', ') + '.' + (fee ? ' A fee of ' + usd(fee) + ' was posted.' : ''))) : [] };
}

/* ---------- the public routes ---------- */
// req: { method, path (after /pub), query, body, ip, origin, hotel:{id, name, slug, tz} }
export function publicHandle(core, req) {
  try {
    core.hotelTz = req.hotel.tz || core.hotelTz || 'America/New_York'; core.hotelSlug = req.hotel.slug; if (req.origin) core.origin = req.origin; const c = core.cfg(), p = req.path, q = req.query || {}, b = req.body || {}, S = c.selling;
    if (!core.kv('config', null)) throw err(404, 'This hotel is not set up yet.');
    const info = () => pubInfo(core, c, req.hotel, req.origin);
    if (p === '/pub/ical') { const text = icalExport(core, c, q.token); if (text == null) throw err(404, 'Not found.'); return { status: 200, raw: { type: 'text/calendar; charset=utf-8', body: text } }; }   // works even when online booking is off: the owner's calendar links
    if (p === '/pub/img') { const m = mediaGet(core, q.id); if (!m) throw err(404, 'Not found.'); return { status: 200, raw: { type: m.type, bytes: m.bytes, cache: 'public, max-age=86400' } }; }
    if (p === '/pub/pcview' || p === '/pub/pcsave') {   // online pre-check-in works even when online booking is off
      if (p === '/pub/pcview') return { status: 200, json: pcView(core, c, req, q.token) };
      if (req.method !== 'POST') throw err(404, 'Not found.'); return pcSave(core, c, req, b);
    }
    if (p === '/pub/kiosk') return publicKiosk(core, c, req);   // the tablet check-in kiosk: needs its own secret token (hotel-kiosk.js); works even when online booking is off
    if (p === '/pub/wifiinfo') return { status: 200, json: UF.portalInfo(core, c, req.hotel) };   // the hotel Wi-Fi sign-in page (hotel-unifi.js); works without online booking
    if (p === '/pub/wifiauth') return UF.extAuth(core, c, req, limited);   // UniFi External Authorization posts the guest's room number + last name here (hotel-unifi.js)
    if (p === '/pub/wifilogin') { if (req.method !== 'POST') throw err(404, 'Not found.'); return UF.portalLogin(core, c, req, limited); }
    if (!S.enabled && !(p === '/pub/info' && q.pc)) throw err(404, 'Online booking is not turned on for this hotel.');
    if (limited(core, 'any:' + req.ip, 240, 10 * 6e4) && p !== '/pub/info') throw err(429, 'Too many requests. Please slow down.');
    if (p === '/pub/info') return { status: 200, json: info() };
    if (p === '/pub/search') { if (limited(core, 'search:' + req.ip, 60, 10 * 6e4)) throw err(429, 'Too many searches. Please wait a few minutes.'); return { status: 200, json: search(core, c, q) }; }
    if (p === '/pub/manage') { const v = /^[a-f0-9]{24}$/.test(q.token || '') ? manageView(core, c, q.token) : null; if (!v) throw err(404, 'We could not find that booking. Check the link in your e-mail.'); return { status: 200, json: v }; }
    if (req.method !== 'POST') throw err(404, 'Not found.');
    if (p === '/pub/book') return bookNow(core, c, info(), b, req.ip);
    if (p === '/pub/cancel') { if (!/^[a-f0-9]{24}$/.test(b.token || '')) throw err(404, 'We could not find that booking.'); return cancelByGuest(core, c, info(), b.token, req.ip); }
    throw err(404, 'Not found.');
  } catch (e) { if (e.code) return { status: e.code, json: { error: e.message } }; return { status: 500, json: { error: 'Something went wrong. Please try again, or call the hotel.' } }; }
}
export { ARRIVALS };
