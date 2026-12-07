// Hotel Desk: the account-wide side of Channex. One Channex account serves all hotels, so these steps are not inside one hotel:
//   handleWebhook()  a call to POST /hotel/channex/webhook: checked (secret or HMAC), then the booking revision is fetched by id (or the guest message is handed on), applied, acknowledged
//   pollFeed()       every 15 minutes, ONCE for the whole account: drains GET /booking_revisions/feed (pages of 10), sends each revision to its hotel, acknowledges after it was applied
//   workerIo()       the real wiring for the Worker (index.js); the tests use the same functions with in-memory wiring (hotel/test/site.mjs)
// Rules: a revision is acknowledged ONLY after the hotel applied it (Channex then hides the guest's contact details). A revision for a hotel that is not switched on, or for a property we do
// not know, is NOT acknowledged ('held'): it stays in Channex (which warns about bookings left unacknowledged) and is applied once the hotel is switched on, so a booking is never lost.
// Held ones are stepped over like failed ones, so they never block the feed. A revision that fails is left alone (it comes again, the hotel raises a bell alert) and the draining goes on.
import { verifyWebhook, envOf, makeClient } from './hotel-ota-channex.js';

// io = { client, secret, route(propertyId) -> {hotel, on}, apply(hotelId, revision) -> {ok}, message(hotelId, payload) -> {ok} }
export async function processRevision(io, item) {
  const a = (item && item.attributes) || {}, id = item && item.id; if (!id) return 'failed';
  const ack = async () => { try { await io.client.post('/booking_revisions/' + encodeURIComponent(id) + '/ack', {}); return true; } catch (e) { return false; } };
  const route = a.property_id ? await io.route(a.property_id) : { hotel: '', on: false };
  if (!route.hotel || !route.on) return 'held';
  let r; try { r = await io.apply(route.hotel, item); } catch (e) { r = { ok: false }; }
  if (!r || !r.ok) return 'failed';
  return (await ack()) ? (r.skipped ? 'skipped' : 'acked') : 'failed';   // the hotel saved the guest's details BEFORE this ack
}
export async function pollFeed(io) {
  const out = { acked: 0, skipped: 0, failed: 0, held: 0, pages: 0 }; if (!io.client) return { ...out, idle: true };
  const seen = new Set();
  for (let guard = 0; guard < 100; guard++) {
    const page = Math.floor((out.failed + out.held) / 10) + 1;   // the ones that failed or are held stay at the front of the feed; the next unseen ones start behind them
    let r; try { r = await io.client.get('/booking_revisions/feed?pagination[page]=' + page + '&pagination[limit]=10&order[inserted_at]=asc'); } catch (e) { out.error = String(e.message || e).slice(0, 160); break; }
    const fresh = (Array.isArray(r.data) ? r.data : []).filter(x => x && x.id && !seen.has(x.id)); out.pages++;
    if (!fresh.length) break;
    for (const it of fresh) { seen.add(it.id); let res = 'failed'; try { res = await processRevision(io, it); } catch (e) { res = 'failed'; } if (res === 'acked') out.acked++; else if (res === 'skipped') out.skipped++; else if (res === 'held') out.held++; else out.failed++; }
  }
  return out;
}
// -> { status, json }. 401 with no detail when the call is not from Channex. 500 when a booking could not be applied (Channex then calls again after a minute, 2, 4 ... and the 15-minute feed check is the backstop).
export async function handleWebhook(io, rawBody, headers, now) {
  if (!verifyWebhook({ secret: io.secret, headers, rawBody, now })) return { status: 401, json: {} };
  let j; try { j = JSON.parse(rawBody); } catch (e) { return { status: 400, json: { ok: false } }; }
  const ev = String((j && j.event) || ''), p = (j && j.payload) || {}, pid = p.property_id || (j && j.property_id) || '';
  try {
    if (/^booking/.test(ev) && !/unmapped|non_acked/.test(ev)) {
      if (!io.client) return { status: 200, json: { ok: true, ignored: 'no key' } };
      const rid = p.booking_revision_id || p.revision_id; if (!rid)   // Channex sends booking_revision_id (seen on the staging server Dec 7, 2026)
      return { status: 200, json: { ok: true, ignored: 'no revision' } };
      const r = await io.client.get('/booking_revisions/' + encodeURIComponent(rid)), item = r.data;
      if (!item) return { status: 200, json: { ok: true, ignored: 'empty' } };
      const res = await processRevision(io, { id: item.id || rid, ...item, attributes: { property_id: pid, ...(item.attributes || {}) } });
      return res === 'held' ? { status: 200, json: { ok: true, result: 'held' } } : res === 'failed' ? { status: 500, json: { ok: false } } : { status: 200, json: { ok: true, result: res } };
    }
    if (ev === 'message') {
      const route = pid ? await io.route(pid) : { hotel: '', on: false }; if (!route.hotel || !route.on) return { status: 200, json: { ok: true, ignored: 'not on' } };
      const r = await io.message(route.hotel, { ...p, property_id: pid }); return { status: r && r.ok ? 200 : 500, json: { ok: !!(r && r.ok) } };
    }
  } catch (e) { return { status: 500, json: { ok: false } }; }
  return { status: 200, json: { ok: true, ignored: ev.slice(0, 30) } };
}

// The real wiring for the Worker. `env.HOTEL` is the Durable Object namespace (the directory is the object named "directory").
export function workerIo(env, origin) {
  const e = envOf(env), client = e.key ? makeClient({ key: e.key, base: e.base, fetchFn: (a, b) => fetch(a, b) }) : null, dir = () => env.HOTEL.get(env.HOTEL.idFromName('directory'));
  const hotel = (id, body) => env.HOTEL.get(env.HOTEL.idFromName('h:' + id)).fetch(new Request(origin + '/hotel/api/channex', { method: 'POST', headers: { 'x-hd-kind': 'chx', 'x-hd-internal': '1', 'x-hd-hotel': encodeURIComponent(JSON.stringify({ id })), 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).then(r => r.json());
  return {
    client, secret: e.secret,
    route: async pid => { try { const r = await dir().fetch(new Request(origin + '/hotel/api/internal/channex/route?property=' + encodeURIComponent(pid), { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } })); return r.ok ? await r.json() : { hotel: '', on: false }; } catch (x) { return { hotel: '', on: false }; } },
    apply: (id, rev) => hotel(id, { act: 'apply', rev }), message: (id, payload) => hotel(id, { act: 'message', payload }),
  };
}
