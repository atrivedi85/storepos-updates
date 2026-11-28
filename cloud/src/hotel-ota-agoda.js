// Hotel Desk channel: Agoda (YCS connectivity API). NOT CONNECTED: real sending stays off until Agoda approves us as a connectivity partner.
// Written from Agoda's public developer documentation (developer.agoda.com/supply). One address for everything, the API key in the address:
//   https://supply.agoda.com/api?apiKey=...      request type 10 = update availability and rates (SetARI V2)
//                                                request type 3 = list bookings, 4 = booking detail
// Agoda does not send its commission as a number: the hotel types the agreed percentage, or we use sell minus net when both are in the message.
// The request type for acknowledging a booking is given by Agoda when the connection is approved; the message below shows what we will send (it is not live).
import { xe, parseXml, deep, deepAll, val, day, last4 } from './hotel-xml.js';

const hdr = { 'Content-Type': 'application/xml' };
const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };
const stamp = ctx => Math.floor(ctx.now / 1000);

export const adapter = {
  id: 'agoda', name: 'Agoda', partner: 'Agoda connectivity partner approval (YCS)',
  fields: [
    { key: 'hotelId', label: 'Agoda property ID', secret: false },
    { key: 'apiKey', label: 'Agoda API key', secret: true }],
  roomIdLabel: 'Agoda room ID', rateIdLabel: 'Agoda rate plan ID',
  buildAri(ctx, changes) {
    const url = 'https://supply.agoda.com/api?apiKey={apiKey}', inv = [], rate = [];
    for (const ch of changes) {
      inv.push(`      <update room_id="${xe(ch.chRoom)}">\n        <date_range from="${ch.from}" to="${ch.to}"/>\n        <allotment>${Math.max(0, ch.stop ? 0 : ch.avail)}</allotment>\n        <restrictions>\n          <closed>${ch.stop ? 'true' : 'false'}</closed>\n        </restrictions>\n      </update>`);
      if (ch.chRate) rate.push(`      <update room_id="${xe(ch.chRoom)}" rateplan_id="${xe(ch.chRate)}">\n        <date_range from="${ch.from}" to="${ch.to}"/>\n        <prices currency="${xe(ch.currency || 'USD')}">\n          <normal default="${(ch.rate / 100).toFixed(1)}"/>\n        </prices>\n        <restrictions>\n          <closed>${ch.stop ? 'true' : 'false'}</closed>\n          <ctd>${ch.ctd ? 'true' : 'false'}</ctd>\n          <cta>${ch.cta ? 'true' : 'false'}</cta>\n          <los>\n            <min>${ch.minstay || 1}</min>\n            <max>${ch.maxstay || 30}</max>\n          </los>\n        </restrictions>\n      </update>`);
    }
    if (!inv.length) return [];
    return [{ kind: 'availability+rates', method: 'POST', url, headers: hdr, body: `<?xml version="1.0" encoding="UTF-8"?>\n<request timestamp="${stamp(ctx)}" type="10">\n  <criteria property_id="${xe(ctx.cfg.ids.hotelId || '')}">\n    <inventory>\n${inv.join('\n')}\n    </inventory>${rate.length ? `\n    <rate>\n${rate.join('\n')}\n    </rate>` : ''}\n  </criteria>\n</request>\n` }];
  },
  // Step 1: the list of new, changed and cancelled bookings. Step 2: the detail of those booking numbers (buildDetail).
  buildPull(ctx) {
    const to = new Date(ctx.now), from = new Date(ctx.now - 36e5 * 24), f = d => d.toISOString().slice(0, 19) + '+00:00';
    return { kind: 'pull', method: 'POST', url: 'https://supply.agoda.com/api?apiKey={apiKey}', headers: hdr, body: `<?xml version="1.0" encoding="UTF-8"?>\n<request timestamp="${stamp(ctx)}" type="3">\n  <criteria from="${f(from)}" to="${f(to)}">\n    <property id="${xe(ctx.cfg.ids.hotelId || '')}"/>\n  </criteria>\n</request>\n` };
  },
  buildDetail(ctx, bookingIds) { return { kind: 'detail', method: 'POST', url: 'https://supply.agoda.com/api?apiKey={apiKey}', headers: hdr, body: `<?xml version="1.0" encoding="UTF-8"?>\n<request timestamp="${stamp(ctx)}" type="4">\n  <criteria language="EN">\n    <property id="${xe(ctx.cfg.ids.hotelId || '')}">\n${bookingIds.map(i => `      <booking id="${xe(i)}"/>`).join('\n')}\n    </property>\n  </criteria>\n</request>\n` }; },
  parseReservations(xml, ctx) {
    const root = parseXml(xml), out = [];
    for (const bk of deepAll(root, 'booking')) {
      const id = bk.attrs.booking_id; if (!id || !bk.attrs.arrival) continue;
      const st = String(bk.attrs.status || '').toLowerCase(), status = /cancel/.test(st) ? 'cancel' : /amend|modif/.test(st) ? 'modify' : 'new';
      const cu = deep(bk, 'customer'), pay = deep(bk, 'payment'), prices = deep(bk, 'prices') || { attrs: {} }, a = prices.attrs;
      const sell = num(a.sell_inclusive_amt), net = num(a.net_inclusive_amt), pm = String(a.paymentmodel || '');
      const total = Math.round((sell || net || num(a.net_exclusive_amt)) * 100), pct = Number((ctx.cfg || {}).commissionPct) || 0;
      const card = pay ? { type: val(pay, 'card_type'), last4: last4(val(pay, 'card_number')) } : null;
      out.push({ channel: 'agoda', otaId: id, ackIds: [id], status, arrive: day(bk.attrs.arrival), depart: day(bk.attrs.departure), chRoom: bk.attrs.room_id || '', chRate: bk.attrs.rateplan_id || '',
        adults: +bk.attrs.adults || 1, children: +bk.attrs.children || 0, rooms: +bk.attrs.room_count || 1, guest: { first: cu ? val(cu, 'first_name') : '', last: cu ? val(cu, 'last_name') : '', email: cu ? val(cu, 'email') : '', phone: cu ? val(cu, 'phone') : '' },
        total, currency: a.currency || 'USD', taxIncluded: true,
        commission: sell && net && sell > net ? { amount: Math.round((sell - net) * 100) } : pct ? { pct, amount: Math.round(total * pct / 100) } : null,
        vcc: card && card.last4 ? card : null, payModel: pm === '1' ? 'ota' : 'hotel',
        remarks: deepAll(bk, 'request').map(x => x.attrs.request_name || x.text.trim()).filter(Boolean).join(' / ').slice(0, 300) });
    }
    return out;
  },
  buildAck(ctx, list) { return { kind: 'ack', method: 'POST', url: 'https://supply.agoda.com/api?apiKey={apiKey}', headers: hdr, body: `<?xml version="1.0" encoding="UTF-8"?>\n<!-- acknowledge: the request type is given by Agoda when the connection is approved -->\n<request timestamp="${stamp(ctx)}" type="ACK">\n  <criteria property_id="${xe(ctx.cfg.ids.hotelId || '')}">\n${list.map(r => `    <booking id="${xe(r.otaId)}" acknowledge="1"/>`).join('\n')}\n  </criteria>\n</request>\n` }; },
  mask(ctx, msg) { return { ...msg, url: msg.url.replace(/apiKey=[^&]*/, 'apiKey=***') }; }
};
