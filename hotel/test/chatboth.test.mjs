// Hotel Desk: desk work and online (OTA) selling joined in the chat (Dec 24 2026): one sentence with both kinds, look-alikes, and a front
// desk guest and an "OTA only" room. Runs by itself:  node --no-warnings hotel/test/chatboth.test.mjs "$PWD"   and also at the end of
// api.test.mjs. Made-up data only.
import assert from 'node:assert/strict'; import path from 'node:path';
import { makeHotel, seed } from './chatmore.fixture.mjs';
const repo = process.argv[2] || process.cwd();
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const H = await makeHotel(repo); await seed(H);
const { D, K } = H; const [a, b, , d, e, f] = K;
const B = await import(path.join(repo, 'cloud/src/hotel-actboth.js')), OC = await import(path.join(repo, 'cloud/src/hotel-otachat.js')), ACT = await import(path.join(repo, 'cloud/src/hotel-act.js'));
// the same order of readers as the two routes
const say = q => { const core = H.core(), c = core.cfg(), me = H.me('owner'); const o = B.mixed(core, c, me, q) || B.ota(core, c, me, q) || B.guard(H.MORE.handle(core, c, me, q, {}), q); if (o) return o; const x = ACT.parseLocal(q, c); return x ? H.MORE.actCard(core, c, me, x) : null; };
const fresh = () => OC.forget(H.core(), H.me('owner'));
const cards = o => o ? (o.card ? [o.card] : o.cards || []) : [];
const ops = o => cards(o).map(k => k.args && k.args.act === 'apply' ? 'ota:' + k.args.order.k : k.op);
const room = no => H.core().cfg().rooms.find(x => x.no === no);

await t('a sentence with desk work and online selling: one card each, in the order said, nothing saved', async () => {
  const before = JSON.stringify([H.core().cfg().rooms, H.core().rows('SELECT * FROM ari')]);
  for (const [q, want] of [
    [`check out ${a} and make ${d} OTA only`, ['checkOut', 'ota:rooms']],
    [`make ${d} OTA only and check out ${a}`, ['ota:rooms', 'checkOut']],
    [`check out ${a} make ${d} OTA only`, ['checkOut', 'ota:rooms']],
    [`book a king for Ravi Kumar tomorrow 2 nights and stop all OTA sales today`, ['resSave', 'ota:all']],
    [`check out ${a}, stop OTA sales, take $20 cash on ${b}`, ['checkOut', 'ota:all', 'post']],
    [`mark ${d} clean and ${e} OTA only`, ['roomCond', 'ota:rooms']],
    [`block ${d} and block ${e} for OTA`, ['blockAddMany', 'ota:rooms']],
    [`walk in Ravi Kumar in room ${d} for 2 nights and make ${e} OTA only`, ['walkIn', 'ota:rooms']],
  ]) { fresh(); const o = say(q), got = ops(o); assert.equal(got.length, want.length, q + ' -> ' + JSON.stringify(o).slice(0, 300)); got.forEach((g, i) => assert.ok(g === want[i] || (want[i] === 'blockAddMany' && /^block/.test(g)) || (want[i] === 'roomCond' && /roomCond|hkSet/.test(g)), q + ': ' + got.join())); }
  assert.equal(JSON.stringify([H.core().cfg().rooms, H.core().rows('SELECT * FROM ari')]), before);
});

await t('a part that cannot be a card yet is named in the answer, never dropped', async () => {
  fresh(); const o = say('book a king for Patel tomorrow and stop OTA sales'); assert.deepEqual(ops(o), ['ota:all']); assert.match(o.summary, /Nothing was done for “book a king for Patel tomorrow”: How many nights\?/); assert.ok(o.need);
  fresh(); const p = say(`check out ${a} and make 999 OTA only`); assert.deepEqual(ops(p), ['checkOut']); assert.match(p.summary, /There is no room 999/);
});

await t('look-alikes: online only when online is said; a front desk price and the OTA price stay apart', async () => {
  fresh(); assert.deepEqual(ops(say(`block ${d}`)), [ops(say(`block ${d}`))[0]]); assert.match(ops(say(`block ${d}`))[0], /^block/);
  fresh(); assert.deepEqual(ops(say(`block ${d} for OTA`)), ['ota:rooms']); assert.deepEqual(say(`block ${d} for OTA`).card.args.order.want, { [d]: 'web+walkin' });
  fresh(); assert.deepEqual(say(`block ${d} and ${e} for OTA`).card.args.order.want, { [d]: 'web+walkin', [e]: 'web+walkin' });
  fresh(); assert.deepEqual(say(`${d} OTA only and ${e} too`).card.args.order.want, { [d]: 'ota', [e]: 'ota' });
  fresh(); const desk = say('kings 79 saturday'); assert.equal(desk.card.action, 'price'); assert.ok(!JSON.stringify(desk.card.args).includes('@ota'));
  fresh(); const web = say('OTA kings 79 saturday'); assert.equal(cards(web).length, 0); assert.match(web.summary, /Is \$79 the OTA price\?/);
  fresh(); const yes = say(web.choices[0].q); assert.equal(yes.card.args.order.k, 'price');
  const rules = JSON.stringify(H.core().cfg().rateRules || []); await H.confirm(yes.card); assert.equal(JSON.stringify(H.core().cfg().rateRules || []), rules, 'the OTA price left the walk-in price alone');
  const otaRows = () => JSON.stringify(H.core().rows("SELECT type, date, rate FROM ari WHERE plan='@ota' ORDER BY type, date")), typed = otaRows();
  fresh(); const both = say('kings 89 saturday'); await H.confirm(both.card); assert.equal(otaRows(), typed, 'the walk-in price left the OTA price alone');
});

await t('a front desk guest and an "OTA only" room: the card says so, names the other room, and nothing goes in without "use it anyway"', async () => {
  fresh(); await H.confirm(say(`${f} OTA only`).card); assert.equal(room(f).sell, 'ota');
  for (const q of [`walk in Omar Haddad in room ${f} for 2 nights`, `book Sara Kent tonight 2 nights room ${f}`, `move ${b} to ${f}`, `give room ${f} to Garcia`]) {
    fresh(); const o = say(q); assert.ok(o && o.card, q + ' -> ' + (o && o.summary)); const w = o.card.warnings.join(' ');
    assert.match(w, new RegExp('Room ' + f + ' is not for walk-ins\\. It is for the OTAs'), q); assert.match(w, /Room \w+ is empty and open to walk-ins/, q); assert.ok(!JSON.stringify(o.card.args).includes('otaOk'), q);
  }
  const card = say(`walk in Omar Haddad in room ${f} for 2 nights`).card;
  const r = await H.op(card.op, { ...card.args, dirtyOk: true }); assert.equal(r.status, 422); assert.equal(r.json.otaRoom.room, f);
  assert.ok(!H.find('Haddad'));
});

await t('automatic room picks for a walk-in never take an "OTA only" room', async () => {
  const type = room(f).type, others = H.core().cfg().rooms.filter(x => x.type === type && x.no !== f).map(x => x.no);
  fresh(); const o = say('walk in Ken Adams in a king for 1 night'); assert.ok(o.card, o.summary); assert.ok(others.includes(o.card.args.room)); assert.notEqual(o.card.args.room, f);
});

await t('through the route: both kinds in one sentence, card numbers masked in the log', async () => {
  fresh(); const r = await H.ok('/help/act', { q: `check out ${a} and make ${d} OTA only` }, { cookie: H.owner }); assert.equal(r.json.cards.length, 2);
  await H.ok('/assist/ask', { q: `stop OTA sales and take card 4111 1111 1111 1111 on ${a}` }, { cookie: H.owner });
  assert.ok(!JSON.stringify(H.core().rows('SELECT * FROM log')).includes('4111 1111'));
});

export const count = n;
console.log('\nDesk and OTA in one chat: ' + n + ' tests passed.');
