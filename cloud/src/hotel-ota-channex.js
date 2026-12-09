// Hotel Desk channel: Channex (one connection to Booking.com, Expedia, Airbnb and more). JSON over HTTPS, one account for the whole business.
//   Channex's documentation: https://docs.channex.io  (API v1; the key goes in the `user-api-key` header)
// What is in here (no storage, no Cloudflare code, so the tests can use it as it is):
//   makeClient()      the web client: JSON in and out, the {data} envelope unpacked, errors turned into plain words, a few retries on 429 / 5xx, a transport the tests replace
//   verifyWebhook()   checks that a call to our webhook address really came from Channex (shared secret header, or Channex's HMAC signature)
//   parseRevision()   one Channex booking revision -> the plain booking Hotel Desk imports
//   runs / values     ARI helpers: equal neighbouring dates become one range, then the lists Channex wants
//   adapter           the same shape as the other channel files (hotel-ota-*.js), hidden from the Channels list; "approved" only while the key exists
// SECRETS: CHANNEX_API_KEY and CHANNEX_WEBHOOK_SECRET are Worker secrets (GitHub secrets -> cloud.yml). They are read from `env` for one request and never stored,
// never put in /state, the logs, the bell or an error text (the client replaces the key by *** in anything it reports).
import * as nc from 'node:crypto';

export const DEFAULT_BASE = 'https://staging.channex.io/api/v1';   // Channex's free test server. Production is https://app.channex.io/api/v1 (only CHANNEX_BASE changes)
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const CFG = { has: false };
// hotel.js / index.js call this on every request so `adapter.approved` follows the key.
export const configure = env => { CFG.has = !!String((env && env.CHANNEX_API_KEY) || '').trim(); return CFG.has; };
export const envOf = env => ({ key: String((env && env.CHANNEX_API_KEY) || '').trim(), secret: String((env && env.CHANNEX_WEBHOOK_SECRET) || '').trim(), base: (String((env && env.CHANNEX_BASE) || '').trim() || DEFAULT_BASE).replace(/\/+$/, '') });
export const isStaging = base => /^https?:\/\/staging\./i.test(String(base || DEFAULT_BASE));

/* ---------- the web client ---------- */
export class ChannexError extends Error { constructor(status, code, message, extra) { super(message); this.name = 'ChannexError'; this.status = status; this.code = code; Object.assign(this, extra || {}); } }
const flat = v => Array.isArray(v) ? v.map(flat).join('; ') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => k + ' ' + flat(x)).join('; ') : String(v == null ? '' : v);
export function makeClient({ key, base, fetchFn, sleep, tries }) {
  const wait = sleep || (ms => new Promise(r => setTimeout(r, ms))), maxTries = tries || 4, b = String(base || DEFAULT_BASE).replace(/\/+$/, '');
  const scrub = s => { let t = String(s == null ? '' : s); if (key) t = t.split(key).join('***'); return t; };
  const errOf = (status, j, headers) => {
    const e = (j && j.errors) || {}, title = scrub(flat(e.title || e.code || '')), det = scrub(flat(e.details || ''));
    const retry = Number(headers && headers.get && headers.get('retry-after')) || (j && Number(j.retry_after)) || 0;
    return new ChannexError(status, clip(scrub(flat(e.code || '')), 60), 'Channex said: ' + (clip(title + (det ? ' (' + det + ')' : ''), 200) || 'error ' + status) + '.', { retryAfter: retry });
  };
  async function request(method, path, body) {
    let last = null;
    for (let i = 0; i < maxTries; i++) {
      let res; try { res = await fetchFn(b + path, { method, headers: { 'user-api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); }
      catch (e) { last = new ChannexError(0, 'network', 'Could not reach Channex.'); if (i < maxTries - 1) await wait(500 * 2 ** i); continue; }
      const text = await res.text(); let j = null; try { j = text ? JSON.parse(text) : null; } catch (e) { j = null; }
      if (res.status === 429 || res.status >= 500) {
        last = errOf(res.status, j, res.headers); if (res.status === 429 && !last.retryAfter) last.retryAfter = 30;
        if (res.status === 429 && last.retryAfter > 20) break;   // asked to wait long: do not sit here, the caller tries again later
        if (i < maxTries - 1) await wait(res.status === 429 ? Math.max(1, last.retryAfter) * 1000 : 500 * 2 ** i); continue;
      }
      if (res.status >= 300) throw errOf(res.status, j, res.headers);
      return { status: res.status, data: j ? j.data : null, meta: j ? j.meta || null : null };
    }
    throw last || new ChannexError(0, 'network', 'Could not reach Channex.');
  }
  return { base: b, request, get: p => request('GET', p), post: (p, x) => request('POST', p, x), put: (p, x) => request('PUT', p, x), scrub };
}

/* ---------- is this call really from Channex? ---------- */
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && nc.timingSafeEqual(x, y); };
// Two ways, both with CHANNEX_WEBHOOK_SECRET: (1) Hotel Desk registers the webhook with a header X-Channex-Webhook-Secret holding the secret (Channex sends custom headers as they are),
// (2) if Channex's own signing is on: x-hmac-timestamp + x-hmac-signature-256 = hex HMAC-SHA256 of "<timestamp>.<raw body>" (at most 300 seconds old; two signatures while a key is rotated).
// The raw text of the body is what is checked, before any JSON reading. No secret set = nothing is accepted.
export function verifyWebhook({ secret, headers, rawBody, now }) {
  if (!secret) return false; const h = k => (headers && (typeof headers.get === 'function' ? headers.get(k) : headers[k])) || '';
  const pre = h('x-channex-webhook-secret'); if (pre) return eq(pre, secret);
  const ts = Number(h('x-hmac-timestamp')), sig = String(h('x-hmac-signature-256') || ''); if (!ts || !sig) return false;
  if (Math.abs((now == null ? Date.now() : now) / 1000 - ts) > 300) return false;
  const want = nc.createHmac('sha256', secret).update(ts + '.' + rawBody).digest('hex');
  return sig.split(',').map(x => x.trim()).some(x => x.length === want.length && eq(x, want));
}
export const signFor = (secret, ts, rawBody) => nc.createHmac('sha256', secret).update(ts + '.' + rawBody).digest('hex');   // for the tests

/* ---------- money, names, cards ---------- */
export const toCents = v => { const s = String(v == null ? '' : v).trim(); if (!/^-?\d+(\.\d+)?$/.test(s)) return 0; return Math.round(Number(s) * 100); };
const clean = v => { const s = String(v == null ? '' : v).trim(); return /^\*+$/.test(s) ? '' : s; };   // after a booking is acknowledged Channex shows contact details as ***
const last4 = v => { const d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length >= 4 ? d.slice(-4) : ''; };
const CARD_TYPES = { VI: 'Visa', MC: 'MasterCard', AX: 'Amex', DS: 'Discover', DC: 'Diners', JC: 'JCB', CA: 'MasterCard' };

/* ---------- a booking revision -> the plain booking we import ---------- */
// item = { id, attributes: {...} } as the feed or GET /booking_revisions/:id gives it. Never keeps a card number or CVC: only the type and the last 4 digits of a virtual card.
export function parseRevision(item) {
  const it = item || {}, a = it.attributes || it, st = String(a.status || 'new').toLowerCase();
  const rooms = (Array.isArray(a.rooms) ? a.rooms : []).map(r => {
    const o = r.occupancy || {}, days = {}; for (const [d, v] of Object.entries(r.days || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(d)) days[d] = toCents(v);
    return { typeId: clip(r.room_type_id, 60), planId: clip(r.rate_plan_id, 60), arrive: clip(r.checkin_date || a.arrival_date, 10), depart: clip(r.checkout_date || a.departure_date, 10), adults: Math.max(1, Number(o.adults) || 1), children: Math.max(0, (Number(o.children) || 0) + (Number(o.infants) || 0)), amount: toCents(r.amount), days, guests: (Array.isArray(r.guests) ? r.guests : []).map(g => clip(((g.name || '') + ' ' + (g.surname || '')).trim(), 80)).filter(Boolean) };
  });
  const c = a.customer || {}; let first = clean(c.name), lastN = clean(c.surname); if (first && !lastN && /\s/.test(first)) { const p = first.split(/\s+/); lastN = p.pop(); first = p.join(' '); }
  const g = a.guarantee || null, virtual = !!(g && g.is_virtual) && last4(g.card_number);
  const comm = a.ota_commission != null && a.ota_commission !== '' ? toCents(a.ota_commission) : null;
  return {
    revId: clip(it.id, 60), bookingId: clip(a.booking_id || (it.type === 'booking' ? it.id : ''), 60), propertyId: clip(a.property_id, 60),
    status: st === 'cancelled' || st === 'canceled' ? 'cancel' : st === 'modified' ? 'modify' : 'new', siteName: clip(a.ota_name, 30) || 'Channex', siteCode: clip(a.ota_reservation_code || a.unique_id, 60),
    arrive: clip(a.arrival_date || (rooms[0] && rooms[0].arrive), 10), depart: clip(a.departure_date || (rooms[0] && rooms[0].depart), 10), currency: clip(a.currency, 3) || 'USD', total: toCents(a.amount),
    payModel: String(a.payment_collect || '').toLowerCase() === 'ota' ? 'ota' : 'hotel', rooms,
    guest: { first: clip(first, 60), last: clip(lastN, 60), email: clip(clean(c.mail), 100), phone: clip(clean(c.phone), 30), country: clip(clean(c.country), 40), address: clip(clean(c.address), 100), city: clip(clean(c.city), 60), zip: clip(clean(c.zip), 15) },
    notes: clip(clean(a.notes), 300), commission: comm, vcc: virtual ? { type: clip(CARD_TYPES[String(g.card_type || '').toUpperCase()] || g.card_type, 10), last4: virtual } : null,
  };
}

/* ---------- ARI helpers ---------- */
// days: [{ d, ...fields }] in date order. Neighbouring dates with the same values (of `keys`) become one { from, to, ...values } run.
export function runsOf(days, keys) {
  const out = []; let prev = null;
  for (const x of days) {
    const vals = {}; for (const k of keys) if (k in x) vals[k] = x[k]; const sig = JSON.stringify(vals);
    if (prev && prev.sig === sig && prev.next === x.d) { prev.run.to = x.d; prev.next = nextDay(x.d); } else { const run = { from: x.d, to: x.d, ...vals }; out.push(run); prev = { sig, run, next: nextDay(x.d) }; }
  }
  return out;
}
const nextDay = d => new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
// Channex asks for date_from/date_to always, also for a single night (certification warning Dec 9).
const span = r => ({ date_from: r.from, date_to: r.to });
export const availabilityValues = (propertyId, roomTypeId, runs) => runs.map(r => ({ property_id: propertyId, room_type_id: roomTypeId, ...span(r), availability: r.avail }));
// Channex field names: rate (cents), min_stay_arrival, max_stay, closed_to_arrival, closed_to_departure, stop_sell.
export const FIELD = { rate: 'r', min_stay_arrival: 'ms', max_stay: 'xs', closed_to_arrival: 'cta', closed_to_departure: 'ctd', stop_sell: 'st' };
export const restrictionValues = (propertyId, ratePlanId, runs) => runs.map(r => { const v = { property_id: propertyId, rate_plan_id: ratePlanId, ...span(r) }; for (const [name, k] of Object.entries(FIELD)) if (k in r) v[name] = r[k]; return v; });

/* ---------- the adapter (same shape as hotel-ota-booking.js; used by the generic channel code and the "Preview") ---------- */
export const adapter = {
  id: 'channex', name: 'Channex', partner: 'one Channex account (set up by the Hotel Desk provider)', hidden: true,
  get approved() { return CFG.has; },
  fields: [], roomIdLabel: 'Channex room type', rateIdLabel: 'Channex rate plan',
  // changes: [{ type, chRoom, plan, chRate, from, to, avail, rate, minstay, maxstay, cta, ctd, stop }] -> one availability and one restrictions message (a preview; the live send is in hotel-channex.js)
  buildAri(ctx, changes) {
    const pid = (ctx.cfg.ids || {}).propertyId || '', av = [], rs = [];
    for (const c of changes) { av.push(...availabilityValues(pid, c.chRoom, [{ from: c.from, to: c.to, avail: c.avail }])); if (c.chRate) rs.push(...restrictionValues(pid, c.chRate, [{ from: c.from, to: c.to, r: c.rate, ms: Math.max(1, c.minstay || 1), xs: c.maxstay || 0, cta: !!c.cta, ctd: !!c.ctd, st: !!c.stop }])); }
    const m = (kind, path, values) => ({ kind, method: 'POST', url: path, headers: { 'user-api-key': '***' }, body: JSON.stringify({ values }) });
    return [av.length && m('availability', '/availability', av), rs.length && m('restrictions', '/restrictions', rs)].filter(Boolean);
  },
  buildPull: () => ({ kind: 'pull', method: 'GET', url: '/booking_revisions/feed', headers: { 'user-api-key': '***' }, body: '' }),
  parseReservations: text => { const j = typeof text === 'string' ? JSON.parse(text) : text; return (Array.isArray(j.data) ? j.data : [j.data || j]).map(parseRevision); },
  buildAck: (ctx, list) => ({ kind: 'ack', method: 'POST', url: '/booking_revisions/' + (list[0] && list[0].revId) + '/ack', headers: { 'user-api-key': '***' }, body: '{}' }),
  mask: (ctx, m) => ({ ...m, headers: { ...(m.headers || {}), 'user-api-key': '***' } }),
};
