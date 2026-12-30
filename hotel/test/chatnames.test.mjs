// Hotel Desk chat (Dec 24 2026): orders that name the guest instead of the room, and plain sentences about prices, pets, repairs, towels, the
// night audit and keeping a room from a booking site. Runs by itself: node --no-warnings hotel/test/chatnames.test.mjs "$PWD"
// and also at the end of api.test.mjs. Made-up data only.
import assert from 'node:assert/strict'; import path from 'node:path';
import { makeHotel, seed } from './chatmore.fixture.mjs';
const repo = process.argv[2] || process.cwd();
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const H = await makeHotel(repo); await seed(H);
const { D, addDays, K } = H; const [a, b, , d, e, f, g, h, i9, j10] = K;
// guests whose names are also words
for (const [last, first, room] of [['King', 'Larry', d], ['Price', 'Nina', e], ['Stone', 'Bill', f]]) { const id = await H.add(last, first, { room }); await H.okOp('checkIn', { id, room, dirtyOk: true }, { cookie: H.owner }); }
await H.add('May', 'Tom');
// the real route (its own rate limit is cleared: many sentences in one test)
const say = async (q, extra) => { H.core()._rl = {}; const r = await H.ok('/help/act', { q, ...(extra || {}) }, { cookie: H.owner }); return r.json; };
// a weekday three days from the hotel's day, so "staying till <weekday>" is always LATER than the guest's check-out date. The sentence said "monday",
// which failed every Sunday: Monday was then the day the guest already leaves, so it was not an extension (found Sunday Dec 27 2026).
const TILL = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(addDays(D, 3) + 'T12:00:00Z').getUTCDay()];
const cards = o => o.card ? [o.card] : o.cards || [];
const card = async q => { const o = await say(q); assert.equal(cards(o).length, 1, q + ' -> ' + JSON.stringify(o).slice(0, 300)); return cards(o)[0]; };

await t('a guest\'s name instead of the room: extend, move, charge, payment, refund, note; money shows the full name and room', async () => {
  for (const [q, title] of [
    ['john smith wants one more night', 'Extend Room ' + a + ' · Smith, John by 1 night'], ['smith john wants 2 more nights', 'Extend Room ' + a + ' · Smith, John by 2 nights'],
    ['move smith to ' + i9, 'Move Room ' + a + ' · Smith, John to room ' + i9], ['put smith in ' + i9, 'Move Room ' + a + ' · Smith, John to room ' + i9], ["change smith's room to " + i9, 'Move Room ' + a + ' · Smith, John to room ' + i9],
    ['charge smith 25 for smoking', /\$25\.00 on Room \S+ · Smith, John/], ['charge john 25 pet fee', /Pet.*\$25\.00 on Room \S+ · Smith, John/],
    ['smith paid 60 cash', 'Take $60.00 Cash from Room ' + a + ' · Smith, John'], ['take 40 cash from mary jones', 'Take $40.00 Cash from Room ' + b + ' · Jones, Mary'],
    ['add note to smith: likes quiet', 'Add a note to Room ' + a + ' · Smith, John'], ['patel is staying till ' + TILL, /Patel, Ravi by \d nights?/],
    ['garcia wants one more night', /dates of Garcia, Ana/], ['move garcia to ' + j10, 'Give room ' + j10 + ' to Garcia, Ana']]) { const k = await card(q); if (typeof title === 'string') assert.equal(k.title, title, q); else assert.match(k.title, title, q); }
});

await t('a refund by name: how it was paid, and never more than was paid', async () => {
  const none = await card('give smith his 60 back'); assert.ok(none.blocked); assert.match(none.warnings.join(' '), /Nothing has been paid/);
  await H.confirm(await card('smith paid 60 cash'));
  const ok = await card('give smith his 60 back'); assert.ok(!ok.blocked); assert.equal(ok.title, 'Refund $60.00 to Cash · Room ' + a + ' · Smith, John');
  const much = await card('refund smith $90 cash'); assert.ok(much.blocked); assert.match(much.warnings.join(' '), /Only \$60\.00 was paid/);
  const q = await say('smith paid 30'); assert.match(q.summary, /How did the guest pay\?.*Smith, John/); const k = (await say('cash', { need: q.need })).card; assert.equal(k.title, 'Take $30.00 Cash from Room ' + a + ' · Smith, John');
});

await t('two fits ask which, nobody is said plainly, a typing mistake only when one guest fits', async () => {
  const two = await say('brown wants one more night'); assert.equal(cards(two).length, 0); assert.deepEqual(two.choices.map(x => x.label.split(' · ')[0]), ['Bob Brown', 'Betty Brown']); assert.equal((await card(two.choices[0].q)).title, 'Change the dates of Brown, Bob');
  for (const q of ['zorro paid 60 cash', 'charge zorro 25 for smoking', 'move zorro to ' + i9]) { const o = await say(q); assert.equal(cards(o).length, 0, q); assert.match(o.summary, /no guest named Zorro/, q); }
  const typo = await card('jonse wants one more night'); assert.match(typo.title, /Jones, Mary/); assert.match(typo.warnings.join(' '), /took it as Mary Jones/);
});

await t('guests called King, Price, Bill and May: found where a name stands, and ordinary sentences stay ordinary', async () => {
  for (const [q, name] of [['charge king 25 for smoking', 'King, Larry'], ['king paid 60 cash', 'King, Larry'], ['extend king two nights', 'King, Larry'], ['extend price one night', 'Price, Nina'], ['charge price 25 for smoking', 'Price, Nina'], ['charge bill 25 for smoking', 'Stone, Bill']]) assert.match((await card(q)).title, new RegExp(name), q);
  for (const q of ['kings 79 saturday', 'king price 80 tonight', 'raise king 5 dollars tonight']) assert.equal((await card(q)).action, 'price', q);
  for (const q of ['will the price go up saturday', 'may i see the bill', 'what is the best price', 'take cash', 'extend the stay']) assert.ok(cards(await say(q)).every(k => !/King, |Price, |May, |Stone, /.test(k.title)), q);
  assert.match((await card('move smith to a king')).title, /Smith, John to room/);
});

await t('a room type and a number is a price; "desk only" means the front desk price; zero is refused and a far price is warned about', async () => {
  for (const q of ['put two queens at 89 on new years eve for the desk only', 'two queens at 89 tonight', 'kings at 89 on saturday']) { const k = await card(q); assert.equal(k.action, 'price', q); assert.ok(!JSON.stringify(k.args).includes('@ota'), q); }
  const zero = await say('king price 0 tonight'); assert.equal(cards(zero).length, 0); assert.match(zero.summary, /\$0 is not allowed/);
  assert.match((await card('make king 5 dollars tonight')).warnings.join(' '), /less than half/); assert.match((await card('king price 300 tonight')).warnings.join(' '), /more than three times/);
  assert.ok(!(await card('king price 75 tonight')).warnings.some(w => /today's price/.test(w)));
  const ask = await say('make king 5 dollars'); assert.ok(!ask.choices.some(x => /Everyday/.test(x.label)));
});

await t('pet fee, repairs, towels, night audit, and keeping a room from a booking site', async () => {
  const pet = await card('pets are 15 dollars now'); assert.match(pet.title, /Pet fee/); await H.confirm(pet); assert.equal(H.core().cfg().policies.petFee, 1500);
  for (const [q, reason] of [['the toilet in ' + g + ' is leaking', 'Plumbing'], [g + ' ac not working', 'Heat/Air Conditioning']]) { const k = await card(q); assert.equal(k.op, 'woAdd', q); assert.equal(k.args.reason, reason, q); }
  await H.confirm(await card('the toilet in ' + g + ' is leaking'));
  const done = await card(g + ' toilet fixed'); assert.equal(done.op, 'woDone'); await H.confirm(done); assert.ok(!H.core().woList().some(w => w.room === g && w.status === 'open'));
  assert.match((await say(g + ' toilet fixed')).summary, /no open work order/);
  const tw = await card(h + ' needs towels'); assert.equal(tw.op, 'hkSet'); assert.equal(tw.args.note, 'Needs towels');
  for (const q of ['night audit', 'do the night audit']) assert.equal((await card(q)).open.w, 'nightAudit', q);
  for (const q of ['dont give ' + h + ' to expedia people', 'do not give ' + h + ' to booking.com']) assert.deepEqual((await card(q)).args.order.want, { [h]: 'walkin' }, q);
});

export const count = n;
console.log('\nChat by guest name and plain words: ' + n + ' tests passed.');
