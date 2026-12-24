// Forty-seven sentences the way a tired night clerk, or an owner speaking Indian English, says or voice-types them (chatmore.test.mjs).
// What each must give was written down BEFORE they were run. Nothing may be guessed on money or on which guest: when unsure, it asks.
import assert from 'node:assert/strict';
export default function spoken(H) {
  const { D, addDays, K, ids: id } = H; const TOM = addDays(D, 1);
  const dow = x => new Date(x + 'T12:00:00Z').getUTCDay(), next = (w, x) => { while (dow(x) !== w) x = addDays(x, 1); return x; };
  const nextFri = next(5, TOM), wkFri = dow(D) === 6 ? D : next(5, D), y = D.slice(0, 4), nye = D <= y + '-12-31' ? y + '-12-31' : (+y + 1) + '-12-31';
  const [a, b, c, d] = K;   // 102 Smith, 107 Jones, 128 Patel, 131 empty
  const card = (op, args) => o => { assert.ok(o && o.card, 'no card: ' + (o && o.summary)); assert.equal(o.card.op, op, o.card.title); for (const [k, v] of Object.entries(args || {})) assert.deepEqual(o.card.args[k], v, k + ' in ' + JSON.stringify(o.card.args)); };
  const open = w => o => assert.equal(o.card.open.w, w);
  const asks = re => o => { assert.ok(o && !o.card && !o.cards, 'a card came: ' + (o && o.card && o.card.title)); if (re) assert.match(o.summary, re); };
  const noCard = o => assert.ok(!o || !o.card && !o.cards || o.card && o.card.blocked, 'a card that can be pressed: ' + (o && o.card && o.card.title));
  const question = o => assert.equal(o, null);
  const rule = (type, from, to, rate) => o => { card('configSave')(o); assert.deepEqual(o.card.args.config.rateRules.filter(r => r.type === type).map(r => [r.from, r.to, r.rate]), [[from, to, rate]]); };
  return [
    ['one oh two guest want two more day', card('resSave', { id: id.smith, depart: addDays(D, 4) })],
    ['one oh five guest want two more day', noCard],   // 105 has nobody in it
    ['make kings seventy nine for new year', asks(/New Year/)],   // eve or day: it asks
    ['make kings seventy nine for new year eve', rule('NK', nye, nye, 7900)],
    ['cancel that smith booking', noCard],   // Smith is in the room, there is no booking to cancel
    ['cancel that garcia booking', card('cancel', { id: id.garcia })],
    ['put new booking for patel tomorrow 2 night double', asks(/kind of room/)],   // "double" is not one of this hotel's room types
    ['kindly do check out of room one zero seven', card('checkOut', { id: id.jones })],
    ['one twenty eight guest is vacating', card('checkOut', { id: id.patel })],
    ['room one oh two is dirty now', card('roomCond', { rooms: [a], cond: 'D' })],
    ['do one thing mark one oh seven clean', card('roomCond', { rooms: [b], cond: 'C' })],
    ['guest in one oh two paid fifty dollar cash', card('post', { res: id.smith, code: 'CA', amount: 5000 })],
    ['take hundred dollars cash from one oh seven', card('post', { res: id.jones, code: 'CA', amount: 10000 })],
    ['smith paid twenty dollars cash', card('post', { res: id.smith, code: 'CA', amount: 2000 })],
    ['one oh seven give one more day', card('resSave', { id: id.jones, depart: addDays(D, 3) })],
    ['extend patel by one day', card('resSave', { id: id.patel, depart: addDays(D, 2) })],
    ['shift one oh two guest to one thirty one', card('resSave', { id: id.smith, room: d })],
    ['postpone garcia booking to tomorrow', card('resSave', { id: id.garcia, arrive: TOM, depart: addDays(TOM, 3) })],
    ['prepone lee booking to tomorrow', card('resSave', { id: id.lee, arrive: TOM, depart: addDays(TOM, 2) })],
    ['cancel the booking of betty brown', card('cancel', { id: id.brown2 })],
    ['cancel brown booking', noCard],   // two Browns
    ['garcia not coming', asks(/no show|cancel/i)],
    ['garcia has arrived', noCard],   // no room given yet
    ['walk in guest mister shah one night king', card('walkIn', { last: 'Shah', type: 'NK', depart: TOM })],
    ['new walking customer mehta king two night', card('walkIn', { last: 'Mehta', type: 'NK', depart: addDays(D, 2) })],
    ['book one queen room for mr kumar day after tomorrow one day', card('resSave', { last: 'Kumar', type: 'NQ', arrive: addDays(D, 2), depart: addDays(D, 3) })],
    ['make reservation for desai next friday three nights two queen', card('resSave', { last: 'Desai', type: 'NQQ', arrive: nextFri, depart: addDays(nextFri, 3) })],
    ['room for gupta family tonight', noCard],
    ['add pet charge twenty five dollars one oh two', card('post', { res: id.smith, code: 'PET', amount: 2500 })],
    ['put late check out fee 20 on one oh seven', noCard],   // the hotel has no such charge code: it must not pick another
    ['one oh two ac not working', o => { if (o && o.card) { card('woAdd', { room: a })(o); } else asks(/problem/)(o); }],
    ['tell housekeeping one oh two need extra towel', o => { card('chatPost')(o); assert.match(o.card.args.text, /one oh two need extra towel/); }],
    ['print bill of one oh two', o => { assert.equal(o.card.open.what, 'folio'); assert.equal(o.card.open.id, id.smith); }],
    ['send receipt to smith on john@example.com', card('emailFolio', { id: id.smith, to: 'john@example.com' })],
    ['how much balance in one oh two', question],
    ['kings price make it eighty five for this weekend', rule('NK', wkFri, addDays(wkFri, dow(D) === 6 ? 0 : 1), 8500)],
    ['increase all room rate by ten dollar on thirty first december', o => { card('configSave')(o); const l = o.card.args.config.rateRules; assert.ok(l.length >= 3 && l.every(r => r.from === nye && r.to === nye)); assert.equal(l.find(r => r.type === 'NK').rate, 9000); }],
    ['queen rate sixty nine tomorrow only', rule('NQ', TOM, TOM, 6900)],
    ['check out time make it eleven thirty', o => { card('configSave')(o); assert.equal(o.card.args.config.checkoutTime, '11:30'); }],
    ['smith phone number is five five five one two three four', card('resSave', { id: id.smith, phone: '555-1234' })],
    ['block one thirty one for two days', card('blockAddMany', { rooms: [d], start: D, end: TOM })],
    ['close the shift now', open('shift')],
    ['do night audit', open('nightAudit')],
    ['give five dollar refund to one oh two', card('post', { res: id.smith, amount: 500 })],
    ['collect payment from one oh seven', noCard],   // how much and how is not said
    ['add one oh two guest in do not rent he broke the mirror', o => { card('dnrAdd', { last: 'Smith' })(o); assert.match(o.card.args.reason, /broke the mirror/); }],
    ['charge one oh two eighty', noCard],   // eighty for what?
  ];
}
