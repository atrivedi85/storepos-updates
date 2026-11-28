// Hotel Desk channel: Booking.com (Connectivity APIs, OTA XML). NOT CONNECTED: real sending stays off until Booking.com approves us as a connectivity partner.
// The messages below are written from Booking.com's public connectivity documentation (developers.booking.com/connectivity):
//   availability + restrictions  POST supply-xml.booking.com/hotels/ota/OTA_HotelAvailNotif        (OTA_HotelAvailNotifRQ)
//   rates                        POST supply-xml.booking.com/hotels/ota/OTA_HotelRateAmountNotif   (OTA_HotelRateAmountNotifRQ)
//   new reservations             GET  secure-supply-xml.booking.com/hotels/ota/OTA_HotelResNotif   (OTA_HotelResNotifRQ), acknowledged with a POST to the same address
// They must be checked against the partner's current documentation when approval comes. One hotel per message, one month per message.
import { xe, parseXml, kid, kids, deep, deepAll, cents, day, last4, money2, splitMonths } from './hotel-xml.js';

const NS = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns="http://www.opentravel.org/OTA/2003/05"';
const ISO = ts => new Date(ts).toISOString().slice(0, 19);
const hdr = (ctx, extra) => ({ 'Accept-Version': '1.1', 'Content-Type': 'application/xml', Authorization: 'Basic ' + '{user:password}', ...(extra || {}) });

export const adapter = {
  id: 'booking', name: 'Booking.com', partner: 'Booking.com connectivity partner approval',
  fields: [
    { key: 'hotelId', label: 'Booking.com property (hotel) ID', secret: false },
    { key: 'username', label: 'Connectivity user name (machine account)', secret: false },
    { key: 'password', label: 'Connectivity password', secret: true }],
  roomIdLabel: 'Booking.com room ID', rateIdLabel: 'Booking.com rate plan ID',
  // changes: [{ type, chRoom, plan, chRate, from, to, avail, rate, minstay, maxstay, cta, ctd, stop, currency }]  (ranges, both ends included)
  buildAri(ctx, changes) {
    const base = 'https://supply-xml.booking.com/hotels/ota/', out = [];
    const avail = [], rates = [];
    for (const ch of changes) for (const [from, to] of splitMonths(ch.from, ch.to)) {
      const limit = ch.stop ? 0 : Math.max(0, Math.min(254, ch.avail));
      avail.push(`    <AvailStatusMessage BookingLimit="${limit}">\n      <StatusApplicationControl Start="${from}" End="${to}" InvTypeCode="${xe(ch.chRoom)}"/>\n    </AvailStatusMessage>`);
      if (ch.chRate) {
        const los = (ch.minstay ? `\n      <LengthsOfStay ArrivalDateBased="1">\n        <LengthOfStay Time="${ch.minstay}" MinMaxMessageType="SetMinLOS"/>${ch.maxstay ? `\n        <LengthOfStay Time="${ch.maxstay}" MinMaxMessageType="SetMaxLOS"/>` : ''}\n      </LengthsOfStay>` : ch.maxstay ? `\n      <LengthsOfStay ArrivalDateBased="1">\n        <LengthOfStay Time="${ch.maxstay}" MinMaxMessageType="SetMaxLOS"/>\n      </LengthsOfStay>` : '');
        const sc = `<StatusApplicationControl Start="${from}" End="${to}" InvTypeCode="${xe(ch.chRoom)}" RatePlanCode="${xe(ch.chRate)}"/>`;
        avail.push(`    <AvailStatusMessage>\n      ${sc}${los}\n      <RestrictionStatus Status="${ch.cta ? 'Close' : 'Open'}" Restriction="Arrival"/>\n    </AvailStatusMessage>`);
        avail.push(`    <AvailStatusMessage>\n      ${sc}\n      <RestrictionStatus Status="${ch.ctd ? 'Close' : 'Open'}" Restriction="Departure"/>\n    </AvailStatusMessage>`);
        rates.push(`    <RateAmountMessage>\n      <StatusApplicationControl Start="${from}" End="${to}" RatePlanCode="${xe(ch.chRate)}" InvTypeCode="${xe(ch.chRoom)}"/>\n      <Rates>\n        <Rate>\n          <BaseByGuestAmts>\n            <BaseByGuestAmt AmountBeforeTax="${ch.stop ? 0 : ch.rate}" DecimalPlaces="2" NumberOfGuests="1" CurrencyCode="${xe(ch.currency || 'USD')}"/>\n          </BaseByGuestAmts>\n        </Rate>\n      </Rates>\n    </RateAmountMessage>`);
      }
    }
    const stamp = ISO(ctx.now);
    if (avail.length) out.push({ kind: 'availability', method: 'POST', url: base + 'OTA_HotelAvailNotif', headers: hdr(ctx), body: `<?xml version="1.0" encoding="UTF-8"?>\n<OTA_HotelAvailNotifRQ ${NS} TimeStamp="${stamp}" Version="1.0">\n  <AvailStatusMessages>\n${avail.join('\n')}\n  </AvailStatusMessages>\n</OTA_HotelAvailNotifRQ>\n` });
    if (rates.length) out.push({ kind: 'rates', method: 'POST', url: base + 'OTA_HotelRateAmountNotif', headers: hdr(ctx), body: `<?xml version="1.0" encoding="UTF-8"?>\n<OTA_HotelRateAmountNotifRQ ${NS} TimeStamp="${stamp}" Version="3.000">\n  <RateAmountMessages>\n${rates.join('\n')}\n  </RateAmountMessages>\n</OTA_HotelRateAmountNotifRQ>\n` });
    return out;
  },
  buildPull(ctx) { return { kind: 'pull', method: 'GET', url: 'https://secure-supply-xml.booking.com/hotels/ota/OTA_HotelResNotif' + (ctx.cfg.ids.hotelId ? '?hotel_ids=' + encodeURIComponent(ctx.cfg.ids.hotelId) : ''), headers: hdr(ctx), body: '' }; },
  // ResID_Type 14 = new, 18 = changed since last retrieval (per the documentation); a cancelled reservation says so in ResStatus.
  parseReservations(xml, ctx) {
    const root = parseXml(xml), out = [];
    for (const hr of deepAll(root, 'HotelReservation')) {
      const ids = deepAll(hr, 'HotelReservationID').map(x => x.attrs.ResID_Value).filter(Boolean), id = ids[0] || '';
      const rs = deep(hr, 'RoomStay'); if (!id || !rs) continue;
      const st = String(hr.attrs.ResStatus || '').toLowerCase(), status = /cancel/.test(st) ? 'cancel' : /modif|alter/.test(st) ? 'modify' : 'new';
      const ts = deep(rs, 'TimeSpan'), rr = deepAll(rs, 'RoomRate'), eff = rr.map(x => x.attrs.EffectiveDate).filter(Boolean).sort();
      const arrive = ts ? day(ts.attrs.Start) : eff[0] || '', depart = ts ? day(ts.attrs.End) : eff.length ? new Date(Date.parse(eff[eff.length - 1] + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10) : '';
      const gc = deepAll(rs, 'GuestCount'), adults = gc.filter(x => x.attrs.AgeQualifyingCode === '10').reduce((s, x) => s + (+x.attrs.Count || 0), 0), children = gc.filter(x => x.attrs.AgeQualifyingCode === '8').reduce((s, x) => s + (+x.attrs.Count || 0), 0);
      const tot = kids(rs, 'Total')[0] || deep(rs, 'Total'), places = tot ? +tot.attrs.DecimalPlaces || 2 : 2, totalNode = tot && (tot.attrs.AmountAfterTax != null ? tot.attrs.AmountAfterTax : tot.attrs.AmountBeforeTax);
      const sum = rr.reduce((s, x) => { const t = deep(x, 'Total') || x; return s + cents(t.attrs.AmountBeforeTax || t.attrs.AmountAfterTax || 0, +t.attrs.DecimalPlaces || 2); }, 0);
      const cm = deep(rs, 'CommissionPayableAmount'), card = deep(hr, 'PaymentCard');
      const pn = deep(hr, 'PersonName'), mobile = deep(hr, 'Telephone'), em = deep(hr, 'Email');
      const g = x => { const k = pn && kid(pn, x); return k ? k.text.trim() : ''; };
      out.push({ channel: 'booking', otaId: id, ackIds: ids, status, arrive, depart, chRoom: (deep(rs, 'RoomType') || { attrs: {} }).attrs.RoomTypeCode || '', chRate: (deep(rs, 'RatePlan') || { attrs: {} }).attrs.RatePlanCode || (rr[0] ? rr[0].attrs.RatePlanCode : '') || '',
        adults: adults || 1, children, guest: { first: g('GivenName'), last: g('Surname'), email: em ? em.text.trim() : '', phone: mobile ? mobile.attrs.PhoneNumber || '' : '' },
        total: totalNode != null ? cents(totalNode, places) : sum, currency: (tot && tot.attrs.CurrencyCode) || 'USD', taxIncluded: !!(tot && tot.attrs.AmountAfterTax != null),
        commission: cm && cm.attrs.Amount != null && cm.attrs.Amount !== '' ? { amount: cents(cm.attrs.Amount, +cm.attrs.DecimalPlaces || 2) } : null,
        vcc: card ? { type: card.attrs.CardCode || '', last4: last4(card.attrs.CardNumber) } : null, payModel: card && last4(card.attrs.CardNumber) ? 'ota' : 'hotel',
        remarks: deepAll(hr, 'SpecialRequest').concat(deepAll(hr, 'Comment')).map(x => (kid(x, 'Text') || x).text.trim()).filter(Boolean).join(' / ').slice(0, 300) });
    }
    return out;
  },
  buildAck(ctx, list) {
    const ids = list.flatMap(r => (r.ackIds && r.ackIds.length ? r.ackIds : [r.otaId]));
    return { kind: 'ack', method: 'POST', url: 'https://secure-supply-xml.booking.com/hotels/ota/OTA_HotelResNotif', headers: hdr(ctx), body: `<?xml version="1.0" encoding="UTF-8"?>\n<OTA_NotifReportRQ ${NS} Version="1.0">\n  <Success/>\n  <NotifDetails>\n    <HotelNotifReport>\n      <HotelReservations>\n${ids.map(i => `        <HotelReservation>\n          <ResGlobalInfo>\n            <HotelReservationIDs>\n              <HotelReservationID ResID_Value="${xe(i)}"/>\n            </HotelReservationIDs>\n          </ResGlobalInfo>\n        </HotelReservation>`).join('\n')}\n      </HotelReservations>\n    </HotelNotifReport>\n  </NotifDetails>\n</OTA_NotifReportRQ>\n` };
  },
  // Masks the sign-in details in a preview.
  mask(ctx, msg) { return { ...msg, headers: { ...msg.headers, Authorization: 'Basic ***' } }; }
};
export const _money2 = money2;
