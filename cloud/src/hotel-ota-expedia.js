// Hotel Desk channel: Expedia (Expedia QuickConnect, "EQC"). NOT CONNECTED: real sending stays off until Expedia approves us as a connectivity partner.
// Written from Expedia's public QuickConnect documentation. Three services, each a POST of XML:
//   AR  availability and rates   https://services.expediapartnercentral.com/eqc/ar   AvailRateUpdateRQ
//   BR  booking retrieval        https://services.expediapartnercentral.com/eqc/br   BookingRetrievalRQ  -> BookingRetrievalRS
//   BC  booking confirmation     https://services.expediapartnercentral.com/eqc/bc   BookingConfirmRQ
// Expedia does not send its commission, so the hotel types the agreed percentage in the channel's settings.
import { xe, parseXml, kid, deep, deepAll, day, last4, money2 } from './hotel-xml.js';

const AR = 'http://www.expediaconnect.com/EQC/AR/2011/06', BR = 'http://www.expediaconnect.com/EQC/BR/2014/01', BC = 'http://www.expediaconnect.com/EQC/BC/2007/09';
const auth = ctx => `<Authentication username="{username}" password="{password}"/>`;
const hdr = { 'Content-Type': 'text/xml' };
const b = v => v ? 'true' : 'false';

export const adapter = {
  id: 'expedia', name: 'Expedia', partner: 'Expedia connectivity partner approval (QuickConnect)',
  fields: [
    { key: 'hotelId', label: 'Expedia hotel ID', secret: false },
    { key: 'username', label: 'QuickConnect user name', secret: false },
    { key: 'password', label: 'QuickConnect password', secret: true }],
  roomIdLabel: 'Expedia room type ID', rateIdLabel: 'Expedia rate plan ID',
  buildAri(ctx, changes) {
    const rows = changes.map(ch => `    <AvailRateUpdate>\n      <DateRange from="${ch.from}" to="${ch.to}"/>\n      <RoomType id="${xe(ch.chRoom)}" closed="${b(ch.stop)}">\n        <Inventory totalInventoryAvailable="${Math.max(0, ch.avail)}"/>${ch.chRate ? `\n        <RatePlan id="${xe(ch.chRate)}" closed="${b(ch.stop)}">\n          <Rate currency="${xe(ch.currency || 'USD')}">\n            <PerDay rate="${money2(ch.rate)}"/>\n          </Rate>\n          <Restrictions minLOS="${ch.minstay || 1}" maxLOS="${ch.maxstay || 28}" closedToArrival="${b(ch.cta)}" closedToDeparture="${b(ch.ctd)}"/>\n        </RatePlan>` : ''}\n      </RoomType>\n    </AvailRateUpdate>`);
    // one request holds up to 100 updates
    const out = []; for (let i = 0; i < rows.length; i += 100) out.push({ kind: 'availability+rates', method: 'POST', url: 'https://services.expediapartnercentral.com/eqc/ar', headers: hdr, body: `<?xml version="1.0" encoding="UTF-8"?>\n<AvailRateUpdateRQ xmlns="${AR}">\n  ${auth(ctx)}\n  <Hotel id="${xe(ctx.cfg.ids.hotelId || '')}"/>\n${rows.slice(i, i + 100).join('\n')}\n</AvailRateUpdateRQ>\n` });
    return out;
  },
  buildPull(ctx) { return { kind: 'pull', method: 'POST', url: 'https://services.expediapartnercentral.com/eqc/br', headers: hdr, body: `<?xml version="1.0" encoding="UTF-8"?>\n<BookingRetrievalRQ xmlns="${BR}">\n  ${auth(ctx)}\n  <ParamSet>\n    <Bookings hotelId="${xe(ctx.cfg.ids.hotelId || '')}"/>\n  </ParamSet>\n</BookingRetrievalRQ>\n` }; },
  parseReservations(xml, ctx) {
    const root = parseXml(xml), out = [];
    for (const bk of deepAll(root, 'Booking')) {
      const id = bk.attrs.id; if (!id) continue; const rs = deep(bk, 'RoomStay'); if (!rs) continue;
      const t = String(bk.attrs.type || '').toLowerCase(), status = t === 'cancel' ? 'cancel' : t === 'modify' ? 'modify' : 'new', sd = deep(rs, 'StayDate'), gc = deep(rs, 'GuestCount'), name = deep(bk, 'Name') || { attrs: {} }, ph = deep(bk, 'Phone'), em = deep(bk, 'Email'), tot = deep(rs, 'Total') || { attrs: {} }, card = deep(bk, 'PaymentCard');
      const perDay = deepAll(rs, 'PerDayRate'), room = perDay.reduce((s, x) => s + Math.round(parseFloat(x.attrs.baseRate || 0) * 100), 0);
      const after = tot.attrs.amountAfterTaxes != null ? Math.round(parseFloat(tot.attrs.amountAfterTaxes) * 100) : null;
      const pct = Number((ctx.cfg || {}).commissionPct) || 0, pay = card ? { type: card.attrs.cardCode || '', last4: last4(card.attrs.cardNumber) } : null;
      out.push({ channel: 'expedia', otaId: id, ackIds: [id], ackType: bk.attrs.type || 'Book', status, arrive: sd ? day(sd.attrs.arrival) : '', depart: sd ? day(sd.attrs.departure) : '', chRoom: rs.attrs.roomTypeID || '', chRate: rs.attrs.ratePlanID || '',
        adults: gc ? +gc.attrs.adult || 1 : 1, children: gc ? +gc.attrs.child || 0 : 0, guest: { first: name.attrs.givenName || '', last: name.attrs.surname || '', email: em ? (em.attrs.emailAddress || em.attrs.address || em.text.trim()) : '', phone: ph ? [ph.attrs.countryCode, ph.attrs.cityAreaCode, ph.attrs.number].filter(Boolean).join(' ') : '' },
        total: after != null ? after : room, currency: ((deep(rs, 'PerDayRates') || { attrs: {} }).attrs.currency) || tot.attrs.currency || 'USD', taxIncluded: after != null,
        commission: pct ? { pct, amount: Math.round(room * pct / 100) } : null, vcc: pay, payModel: pay && pay.last4 ? 'ota' : 'hotel',
        remarks: deepAll(bk, 'SpecialRequest').map(x => (x.attrs.text || x.text).trim()).filter(Boolean).join(' / ').slice(0, 300) });
    }
    return out;
  },
  // Booking Confirmation (BC): tells Expedia we received each booking and gives our confirmation number.
  buildAck(ctx, list, o) {
    const when = new Date(ctx.now).toISOString().slice(0, 19);
    return { kind: 'ack', method: 'POST', url: 'https://services.expediapartnercentral.com/eqc/bc', headers: hdr, body: `<?xml version="1.0" encoding="UTF-8"?>\n<BookingConfirmRQ xmlns="${BC}">\n  ${auth(ctx)}\n  <Hotel id="${xe(ctx.cfg.ids.hotelId || '')}"/>\n  <BookingConfirmNumbers>\n${list.map(r => `    <BookingConfirmNumber bookingID="${xe(r.otaId)}" bookingType="${xe(r.ackType || 'Book')}" confirmNumber="${xe((o && o.confs && o.confs[r.otaId]) || r.ourConf || '')}" confirmTime="${when}"/>`).join('\n')}\n  </BookingConfirmNumbers>\n</BookingConfirmRQ>\n` };
  },
  mask(ctx, msg) { return { ...msg, body: msg.body.replace(/(username|password)="[^"]*"/g, '$1="***"') }; }
};
export const _kid = kid;
