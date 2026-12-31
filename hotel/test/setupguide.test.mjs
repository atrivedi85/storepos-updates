// The set-up guide "from 0 to 100 percent" (owner, Dec 30 2026): one calculation of the steps and the percent (cloud/src/hotel-setupguide.js).
// Every kind of new hotel, starter rooms and sample prices do not count, "looks right" marks, "no tax", who may save, a private hotel's
// support visit and setup help cannot read it, the time-zone change rules, and an old running hotel gets no card.
// Runs by itself:  node --no-warnings hotel/test/setupguide.test.mjs "$PWD"      and also at the end of api.test.mjs.  Every name here is made up.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo, { privateByDefault: true }); const { addDays } = site;

const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (cookie, method, p, body, extra) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie, ...(extra || {}) }); return { ...r, token: tokOf(r) }; };
const post = (c, p, body, extra) => call(c, 'POST', p, body || {}, extra);
const get = (c, p) => call(c, 'GET', p, null);
const ok = async (c, p, body, extra) => { const r = await post(c, p, body, extra); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const okGet = async (c, p) => { const r = await get(c, p); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r.json; };
const op = (c, name, a) => post(c, '/op', { op: name, a: a || {} });
const okOp = async (c, name, a) => (await ok(c, '/op', { op: name, a: a || {} })).json;
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const lastLink = to => linkToken([...site.mails].reverse().find(m => m.to === to && /[?&]t=/.test(m.text)).text);
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const refused = async (p, code, re, what) => { const r = await p; assert.equal(r.status, code, (what || '') + ': ' + r.status + ' ' + JSON.stringify(r.json)); if (re) assert.match(r.json.error, re, what); return r; };

const guide = async c => (await okOp(c, 'setupGuide', { act: 'get' })).guide;
const mark = async (c, key, on) => (await okOp(c, 'setupGuide', { act: 'mark', key, on: on !== false })).guide;
const stepOf = (g, id) => g.steps.find(s => s.id === id);
const doneIds = g => g.steps.filter(s => s.done).map(s => s.id).join(',');
const cfg = id => site.coreOf(id).cfg();
const rec = id => site.dir.hotel(id);
const patch = (id, fn) => { const h = rec(id); fn(h); site.dir.saveHotel(h); };
const whoami = c => okGet(c, '/auth/whoami');
// the set-up chat: read a sentence, answer what it asks, say yes
async function chat(c, text) {
  let j = await okOp(c, 'setupChat', { act: 'read', text, changes: [], answers: {} });
  for (let i = 0; j.question && i < 8; i++) j = await okOp(c, 'setupChat', { act: 'read', text: '', changes: j.changes, answers: { ...j.answers, ...j.question.buttons[0].answer } });
  assert.ok(j.card, 'a card for ' + text + ': ' + JSON.stringify(j));
  return okOp(c, 'setupChat', { act: 'apply', changes: j.changes, answers: j.answers, stamp: j.stamp });
}
const staff = async (owner, email, name, role) => { const u = await ok(owner, '/account/userSave', { email, name, role }); return (await ok('', '/auth/reset', { token: linkToken(u.json.link), password: 'longpassword1' })).token; };
async function addHotel(name, ownerName, email, more) {
  const r = await ok(M, '/master/hotelSave', { name, ownerName, ownerEmail: email, template: 'blank', ...(more || {}) });
  return [r.json.id, (await ok('', '/auth/reset', { token: lastLink(email), password: 'ownerpassword1' })).token];
}
const at = (day, h, m) => Date.parse(day + 'T' + String(h).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0') + ':00Z');   // a moment in UTC

let M, N, NID, T, TID, A, AID, K, KID, MGR, DESK;

await t('the three kinds of new hotel all start with the guide on their Home, at 0%', async () => {
  await ok('', '/master/setup', { email: 'me@seller.example', name: 'Seller', password: 'masterpass1' }, { owner: true });
  M = (await ok('', '/auth/login', { email: 'me@seller.example', password: 'masterpass1' })).token;
  await ok(M, '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' });
  // 1. the owner makes it himself (private, 12 made-up King rooms)
  const me = { sso: 'nina@new.example', ssoProved: true, ssoId: 'nina|2026-12-30T10:00:00.000Z', canAddHotel: true, ssoName: encodeURIComponent('Nina New') };
  const own = await ok('', '/auth/own', { hotelName: 'Nina Inn', rooms: 12, tz: 'America/Chicago' }, me); N = own.token; NID = own.json.hotel;
  // 2. a 7-day free trial
  const tr = await ok('', '/auth/trial', { hotelName: 'Sunny Motel', name: 'Sam Sunny', email: 'sam@sunny.example', password: 'sunnypass12', password2: 'sunnypass12', rooms: '8', tz: 'America/Denver' }, { ip: '9.9.9.1' }); T = tr.token; TID = tr.json.hotel;
  // 3. the master adds a blank one for an owner (private), and one from the template for himself (not private)
  [AID, A] = await addHotel('Harbor Lodge', 'Ada Owner', 'ada@harbor.example');
  [KID, K] = await addHotel('Kettle Inn', 'Kit Owner', 'kit@kettle.example', { template: 'ky55', own: true });
  for (const [c, name, rooms] of [[N, 'own', 12], [T, 'trial', 8], [A, 'master, blank', 0]]) {
    const g = await guide(c);
    assert.deepEqual([g.pct, g.done, g.total, g.next, g.stepNo, g.card, g.hidden, g.ready], [0, 0, 7, 'hotel', 1, true, false, false], name);
    assert.deepEqual(g.steps.map(s => s.id), ['hotel', 'times', 'rooms', 'prices', 'taxes', 'pay', 'final'], name);
    assert.deepEqual(g.steps.map(s => s.title), ['Hotel name, address and phone', 'Time zone and check-in / check-out times', 'Room types and rooms', 'Prices', 'Taxes', 'Ways to pay', 'Final check']);
    assert.equal(g.fresh, true, name); assert.equal(cfg(c === N ? NID : c === T ? TID : AID).rooms.length, rooms);
    assert.equal(g.more.length, 12); assert.ok(g.more.every(x => !x.done), name + ': nothing extra is done');
  }
  assert.match(stepOf(await guide(N), 'rooms').detail, /12 sample rooms made for you\. They are not your real rooms yet\./);
  assert.match(stepOf(await guide(A), 'rooms').detail, /No rooms yet/);
  assert.match(stepOf(await guide(N), 'times').detail, /^Central time \(it is \d{1,2}:\d\d [AP]M at your hotel now\) · check-in 3:00 PM · check-out 11:00 AM$/);
  assert.match(stepOf(await guide(N), 'pay').detail, /^Cash, Check, Visa, Master Card, American Express, Discover, Direct Bill, Gift Card$/);
  assert.equal(stepOf(await guide(N), 'prices').detail, 'Do your rooms first.');
});

await t('a hotel the master added from the template starts at 0%: its rooms, prices and taxes are filled in, and each counts only after "Yes, these are right"', async () => {
  // (owner, Dec 31 2026; before that the three counted at once and the hotel started at 43%)
  let g = await guide(K); assert.equal(doneIds(g), ''); assert.equal(g.pct, 0); assert.equal(g.next, 'hotel'); assert.equal(g.card, true); assert.equal(g.private, false);
  assert.deepEqual([g.tpl, g.askRooms, g.askTaxes, g.fresh], [true, true, true, false]); assert.equal(site.coreOf(KID).kv('setupguide', null).tpl, true, 'marked when the hotel was made');
  // what is filled in is shown, so a person can check it
  assert.match(stepOf(g, 'rooms').detail, /^55 rooms: .*\d+ King.* \(ready-made rooms: say they are right, or change them\)$/);
  assert.equal(g.roomList.reduce((a, t) => a + t.n, 0), 55); assert.match(g.roomList.find(t => t.name === 'King').nos, /^102, 107, /); assert.ok(g.roomList.every(t => t.nos.split(', ').length === t.n));
  assert.equal(stepOf(g, 'prices').detail, 'Check your rooms first (step 3).');
  assert.equal(stepOf(g, 'taxes').detail, 'State Tax 6.24% · City / County Tax 3% · Occupancy Tax 1% (ready-made taxes: say they are right, or change them)');
  assert.ok(g.priceTypes.length > 0 && g.priceTypes.every(t => t.sample && t.rate > 0), 'every ready-made price waits for a yes');
  await ok(M, '/master/open', { id: KID });
  const gm = await guide(M); assert.equal(gm.pct, 0, 'a hotel that is not private: the master sees the same guide'); await ok(M, '/master/close');
  // the three confirms, each its own step; the prices wait for the rooms
  await refused(op(K, 'setupGuide', { act: 'mark', key: 'prices' }), 400, /Check your rooms first \(step 3\)\. Then check the prices\./);
  await refused(op(K, 'setupGuide', { act: 'mark', key: 'nothing' }), 400, /Unknown step/);
  g = await mark(K, 'rooms'); assert.equal(doneIds(g), 'rooms'); assert.equal(g.pct, 14); assert.equal(g.askRooms, false); assert.match(stepOf(g, 'rooms').detail, /^55 rooms: 19 King, .* 3 Two Queens Suite$/);
  assert.equal(site.coreOf(KID).kv('setupguide', null).rooms.by, 'Kit Owner');
  assert.match(stepOf(g, 'prices').detail, /King \$80\.00 · .*Two Queens \$85\.00.* \(ready-made prices: say they are right, or change them\)$/);
  g = await mark(K, 'prices'); assert.equal(doneIds(g), 'rooms,prices'); assert.equal(g.pct, 29); assert.ok(g.priceTypes.every(t => !t.sample));
  await refused(op(K, 'setupGuide', { act: 'mark', key: 'noTax' }), 400, /Your hotel has a tax above 0 now/);
  g = await mark(K, 'taxes'); assert.equal(doneIds(g), 'rooms,prices,taxes'); assert.equal(g.pct, 43); assert.equal(g.askTaxes, false);
  assert.equal(stepOf(g, 'taxes').detail, 'State Tax 6.24% · City / County Tax 3% · Occupancy Tax 1%');
  // a "yes" can be taken back; a price they change later for a kind of room they already said yes to still counts
  g = await mark(K, 'rooms', false); assert.equal(doneIds(g), 'taxes', 'without the rooms the prices wait again'); g = await mark(K, 'rooms'); assert.equal(g.pct, 43);
  // only a login that may change Setup can say it; a hotel NOT made from the template is never asked and cannot save these marks
  for (const key of ['rooms', 'taxes']) await refused(op(N, 'setupGuide', { act: 'mark', key }), 400, /Unknown step/, 'not a template hotel: ' + key);
  const gn = await guide(N); assert.deepEqual([gn.tpl, gn.askRooms, gn.roomList], [false, undefined, undefined]);
  // the taxes of a template hotel all set to 0: "We charge no tax" is the way, the yes is refused
  const c0 = cfg(KID); await okOp(K, 'configSave', { config: { taxes: c0.taxes.map(x => ({ ...x, pct: 0 })) } }); await mark(K, 'taxes', false);
  await refused(op(K, 'setupGuide', { act: 'mark', key: 'taxes' }), 400, /All taxes are at 0% now\. Type your taxes, or press "We charge no tax"\./);
  g = await mark(K, 'noTax'); assert.equal(stepOf(g, 'taxes').done, true); assert.equal(stepOf(g, 'taxes').detail, 'No tax (you said so).');
  await mark(K, 'noTax', false); await okOp(K, 'configSave', { config: { taxes: c0.taxes } }); g = await mark(K, 'taxes'); assert.equal(g.pct, 43);
});

await t('a template hotel made BEFORE Dec 31 2026 (no template mark) keeps the old rule: its rooms, prices and taxes count at once', async () => {
  const [OID, O] = await addHotel('Older Inn', 'Ola Owner', 'ola@older.example', { template: 'ky55', own: true });
  await guide(O); const core = site.coreOf(OID), m = core.kv('setupguide', null); assert.equal(m.tpl, true); delete m.tpl; core.setKv('setupguide', m);   // as it was saved before this change
  const g = await guide(O); assert.equal(doneIds(g), 'rooms,prices,taxes'); assert.equal(g.pct, 43); assert.deepEqual([g.tpl, g.askRooms, g.askTaxes], [false, undefined, undefined]);
  assert.ok(g.priceTypes.every(t => !t.sample)); assert.match(stepOf(g, 'rooms').detail, /^55 rooms: 19 King, .* 3 Two Queens Suite$/);
  for (const key of ['rooms', 'taxes']) await refused(op(O, 'setupGuide', { act: 'mark', key }), 400, /Unknown step/);
});

await t('starter rooms and sample prices do not count; each step turns done only for the real thing', async () => {
  // a. address and phone
  await okOp(N, 'configSave', { config: { address: '100 Main Street' } });
  let g = await guide(N); assert.equal(stepOf(g, 'hotel').done, false); assert.equal(stepOf(g, 'hotel').detail, 'The phone number is missing.');
  await okOp(N, 'configSave', { config: { phone: '555-0100' } });
  g = await guide(N); assert.equal(doneIds(g), 'hotel'); assert.equal(g.pct, 14); assert.equal(g.next, 'times'); assert.equal(g.stepNo, 2);
  // b. time zone and times: a "looks right"
  g = await mark(N, 'times'); assert.equal(doneIds(g), 'hotel,times'); assert.equal(g.pct, 29);
  // c. the 12 made-up rooms still do not count; prices cannot be confirmed before the rooms
  assert.equal(stepOf(g, 'rooms').done, false);
  await refused(op(N, 'setupGuide', { act: 'mark', key: 'prices' }), 400, /Do your rooms first/);
  await chat(N, '101 to 106 king, 107 to 110 two queens');
  g = await guide(N); assert.equal(stepOf(g, 'rooms').done, true); assert.match(stepOf(g, 'rooms').detail, /^10 rooms: 6 King, 4 Two Queens$/); assert.equal(g.fresh, false);
  // d. the sample prices ($90, $95) do not count until someone says they are right
  assert.equal(stepOf(g, 'prices').done, false); assert.match(stepOf(g, 'prices').detail, /King \$90\.00 · Two Queens \$95\.00 \(sample prices/); assert.ok(g.priceTypes.every(x => x.sample));
  await chat(N, 'king is 64.99');
  g = await guide(N); assert.equal(stepOf(g, 'prices').done, false, 'one typed, one still a sample'); assert.deepEqual(g.priceTypes.map(x => [x.code, x.sample]), [['K', false], ['QQ', true]]);
  g = await mark(N, 'prices'); assert.equal(stepOf(g, 'prices').done, true); assert.equal(g.pct, 57);
  g = await mark(N, 'prices', false); assert.equal(stepOf(g, 'prices').done, false, 'the tick can be taken back'); g = await mark(N, 'prices');
  // a price of 0 can never be confirmed
  const types = cfg(NID).types.map(x => x.code === 'QQ' ? { ...x, rate: 0 } : x); site.coreOf(NID).setKv('config', { ...cfg(NID), types });
  g = await guide(N); assert.equal(stepOf(g, 'prices').done, false); assert.match(stepOf(g, 'prices').detail, /No price yet: Two Queens/);
  await refused(op(N, 'setupGuide', { act: 'mark', key: 'prices' }), 400, /no price yet for Two Queens/);
  site.coreOf(NID).setKv('config', { ...cfg(NID), types: cfg(NID).types.map(x => x.code === 'QQ' ? { ...x, rate: 7400 } : x) });
  g = await guide(N); assert.equal(stepOf(g, 'prices').done, true, 'a price that is not the sample counts');
});

await t('taxes: a tax above 0, or "no tax"; ways to pay: a "looks right"', async () => {
  let g = await guide(N); assert.equal(stepOf(g, 'taxes').done, false); assert.equal(stepOf(g, 'taxes').detail, 'All taxes are at 0% now.');
  g = await mark(N, 'noTax'); assert.equal(stepOf(g, 'taxes').done, true); assert.equal(stepOf(g, 'taxes').detail, 'No tax (you said so).'); assert.equal(g.noTax, true);
  g = await mark(N, 'noTax', false); assert.equal(stepOf(g, 'taxes').done, false);
  await chat(N, '6 percent state tax');
  g = await guide(N); assert.equal(stepOf(g, 'taxes').done, true); assert.match(stepOf(g, 'taxes').detail, /6%/);
  await refused(op(N, 'setupGuide', { act: 'mark', key: 'noTax' }), 400, /has a tax above 0/);
  // the trial hotel says "no tax" in the set-up chat: the same answer counts here (one calculation)
  await chat(T, 'no tax'); assert.equal(stepOf(await guide(T), 'taxes').done, true);
  assert.equal(stepOf(g, 'pay').done, false); g = await mark(N, 'pay'); assert.equal(stepOf(g, 'pay').done, true);
  assert.equal(doneIds(g), 'hotel,times,rooms,prices,taxes,pay'); assert.equal(g.pct, 86); assert.equal(g.next, 'final'); assert.equal(g.stepNo, 7);
  await refused(op(N, 'setupGuide', { act: 'mark', key: 'nonsense' }), 400, /Unknown step/);
});

await t('final check: "ready" is refused while something is missing; a private hotel is at 100% when its owner goes live', async () => {
  const r = await refused(op(T, 'setupGuide', { act: 'mark', key: 'ready' }), 400, /Not ready yet\. Still to do: /); assert.match(r.json.error, /Hotel name, address and phone/); assert.match(r.json.error, /Ways to pay/);
  let g = await guide(N); assert.deepEqual([g.private, g.live, g.mayLive, g.card], [true, false, true, true]); assert.match(stepOf(g, 'final').detail, /Go live when you are ready/); assert.deepEqual(g.missing, []);
  await ok(N, '/account/goLive');
  g = await guide(N); assert.deepEqual([g.pct, g.ready, g.card, g.live, g.next], [100, true, false, true, '']); assert.equal(stepOf(g, 'final').detail, 'Your hotel is ready for its first guest.');
});

await t('a hotel that is not private finishes with "My hotel is ready"; the extra list never changes the percent', async () => {
  await okOp(K, 'configSave', { config: { address: '5 Kettle Road', phone: '555-0144' } }); await mark(K, 'times'); let g = await mark(K, 'pay');
  assert.equal(g.pct, 86); assert.equal(g.mayLive, false); assert.match(stepOf(g, 'final').detail, /Press the button to finish/);
  g = await mark(K, 'alone'); assert.equal(g.pct, 86); assert.equal(g.more.find(x => x.id === 'logins').done, true); assert.match(g.more.find(x => x.id === 'logins').why, /work alone/);
  g = await mark(K, 'more:hks'); assert.equal(g.pct, 86); assert.deepEqual([g.more.find(x => x.id === 'hks').done, g.more.find(x => x.id === 'hks').ticked], [true, true]);
  g = await mark(K, 'more:hks', false); assert.equal(g.more.find(x => x.id === 'hks').done, false);
  await okOp(K, 'configSave', { config: { housekeepers: ['Pat Example'] } }); g = await guide(K); assert.deepEqual([g.more.find(x => x.id === 'hks').done, g.more.find(x => x.id === 'hks').ticked], [true, false], 'found by itself');
  await refused(op(K, 'setupGuide', { act: 'mark', key: 'more:nothing' }), 400, /Unknown step/);
  g = await mark(K, 'ready'); assert.deepEqual([g.pct, g.ready, g.card], [100, true, false]);
  assert.match(g.more.find(x => x.id === 'mail').why, /come from the shared Hotel Desk address/); assert.match((await guide(N)).more.find(x => x.id === 'mail').why, /Guest e-mails are not sent until this is set up/);
  assert.match(g.more.find(x => x.id === 'ota').why, /Set up by support/);
});

await t('who may read and save: owner, manager, a login with the set-up switch; nobody else', async () => {
  MGR = await staff(A, 'mo@harbor.example', 'Mo Manager', 'manager'); DESK = await staff(A, 'dee@harbor.example', 'Dee Desk', 'desk');
  const HK = await staff(A, 'hal@harbor.example', 'Hal Keeper', 'hk');
  for (const c of [DESK, HK]) for (const a of [{ act: 'get' }, { act: 'mark', key: 'pay' }, { act: 'hide' }, { act: 'show' }, { act: 'tz', tz: 'America/Denver' }]) await refused(op(c, 'setupGuide', a), 403, null, JSON.stringify(a));
  await refused(op('', 'setupGuide', { act: 'get' }), 401);
  assert.equal(JSON.stringify(site.coreOf(AID).kv('setupguide', null)), JSON.stringify({ born: site.coreOf(AID).kv('setupguide', null).born }), 'nothing was saved');
  let g = await mark(MGR, 'pay'); assert.equal(stepOf(g, 'pay').done, true); assert.equal(g.more.find(x => x.id === 'logins').done, true, 'four logins now');
  await okOp(A, 'permsSave', { email: 'dee@harbor.example', role: 'desk', can: { setup: true } });
  g = await mark(DESK, 'times'); assert.equal(stepOf(g, 'times').done, true);
  // the percent and marks are in no other answer (a support visit may read /state)
  const st = JSON.stringify(await okGet(A, '/state')); assert.ok(!/setupguide|stepNo|set-up guide/i.test(st), '/state carries none of it');
  assert.ok(!site.coreOf(AID).rows('SELECT line FROM log').some(x => /guide/i.test(x.line)), 'and the ticks are not in the log a support visit can read');
});

await t('private hotel: neither a support visit nor setup help can read or change the guide', async () => {
  const before = JSON.stringify(site.coreOf(AID).kv('setupguide', null));
  for (const a of [{ act: 'get' }, { act: 'mark', key: 'ready' }, { act: 'hide' }, { act: 'tz', tz: 'America/Denver' }]) {   // setup help (the master has not opened the hotel)
    const r = await call(M, 'POST', '/setupvisit/' + AID + '/op', { op: 'setupGuide', a }); assert.equal(r.status, 403, 'setup help ' + a.act); assert.ok(!/pct|steps/.test(JSON.stringify(r.json)));
  }
  await ok(A, '/account/privacyAck'); await ok(A, '/account/supportOpen', { hours: 1 }); await ok(M, '/master/open', { id: AID });
  await okGet(M, '/state');   // the visit itself works
  for (const a of [{ act: 'get' }, { act: 'mark', key: 'ready' }, { act: 'hide' }, { act: 'show' }, { act: 'tz', tz: 'America/Denver' }]) { const r = await refused(op(M, 'setupGuide', a), 403, /private/, 'support visit ' + a.act); assert.ok(!/pct|steps/.test(JSON.stringify(r.json))); }
  await ok(A, '/account/supportClose');
  assert.equal(JSON.stringify(site.coreOf(AID).kv('setupguide', null)), before); assert.equal(rec(AID).tz, 'America/New_York');
  const HP = await import(repo + '/cloud/src/hotel-private.js'), SV = await import(repo + '/cloud/src/hotel-setupvisit.js');
  assert.ok(!HP.VISIT_OPS.has('setupGuide')); assert.equal(SV.ALLOW.op, 'setupChat');
});

await t('"Hide this" and bringing it back; the old card\'s "Hide this" is respected', async () => {
  let g = (await okOp(A, 'setupGuide', { act: 'hide' })).guide; assert.deepEqual([g.card, g.hidden], [false, true]); assert.ok(g.pct < 100);
  g = (await okOp(MGR, 'setupGuide', { act: 'show' })).guide; assert.deepEqual([g.card, g.hidden], [true, false]);
  // Sunny Motel pressed "Hide this" on the old card before the guide existed
  assert.equal((await guide(T)).card, true); await ok(T, '/account/setupHide'); assert.equal((await whoami(T)).hotel.oldHide, true);
  g = await guide(T); assert.deepEqual([g.card, g.hidden], [false, true]);
  g = (await okOp(T, 'setupGuide', { act: 'show' })).guide; assert.deepEqual([g.card, g.hidden], [true, false], 'brought back from Help or Hotel Configuration');
});

await t('a hotel made before the guide existed: no card once it has had a guest, or is older than 30 days with real rooms', async () => {
  const core = site.coreOf(KID), old = () => { core.sql.exec("DELETE FROM kv WHERE k='setupguide'"); };
  old(); let g = await guide(K);
  assert.equal(g.card, true, 'made a minute ago, never had a guest'); assert.ok(g.pct < 100, 'its ticks are gone, so it is not at 100%');
  patch(KID, h => { h.created = Date.now() - 31 * 864e5; }); g = await guide(K); assert.deepEqual([g.card, g.wanted], [false, false], '31 days old with real rooms: no card');
  patch(KID, h => { h.created = Date.now() - 29 * 864e5; }); assert.equal((await guide(K)).card, true, '29 days old, real rooms, never a guest');
  // Harbor Lodge, old and still without real rooms: the card helps. With real rooms and age: gone.
  const ca = site.coreOf(AID); ca.sql.exec("DELETE FROM kv WHERE k='setupguide'"); patch(AID, h => { h.created = Date.now() - 400 * 864e5; delete h.live; });
  assert.equal((await guide(A)).card, true, 'old, no rooms, no guests');
  // the first reservation: never a card again for an older hotel (this also makes a private hotel live)
  patch(KID, h => { h.created = Date.now() - 2 * 864e5; }); const D = cfg(KID).bdate;
  await okOp(K, 'resSave', { arrive: addDays(D, 3), depart: addDays(D, 4), last: 'Zyxwguest', first: 'Qorvina', type: cfg(KID).rooms[0].type, room: cfg(KID).rooms[0].no, rate: 8000 });
  g = await guide(K); assert.deepEqual([g.card, g.wanted], [false, false], 'a hotel that has a reservation is running');
  // ... but the page still opens, and "show" brings the card back when the owner asks for it himself
  assert.equal(g.steps.length, 7); g = (await okOp(K, 'setupGuide', { act: 'show' })).guide; assert.equal(g.card, true);
  // a NEW hotel (born mark) keeps its card after its first reservation, until 100% or hidden
  const DN = cfg(TID).bdate; await chat(T, '101 to 104 king'); await okOp(T, 'resSave', { arrive: addDays(DN, 2), depart: addDays(DN, 3), last: 'Vexlguest', first: 'Ulrikko', type: 'K', room: '101', rate: 9000 });
  g = await guide(T); assert.equal(g.card, true); assert.equal(g.live, true, 'the first reservation made the private hotel live');
});

await t('time zone: the owner and managers, nobody else; a hotel with no guests yet may change it, and it is saved for the whole hotel', async () => {
  [AID, A] = await addHotel('Birch Motel', 'Bea Owner', 'bea@birch.example'); MGR = await staff(A, 'max@birch.example', 'Max Manager', 'manager');
  // a front desk login the owner let change Setup sees the guide, but not the time zone; night auditor and plain front desk get nothing at all
  const SET = await staff(A, 'sid@birch.example', 'Sid Setup', 'desk'), NIGHT = await staff(A, 'nia@birch.example', 'Nia Night', 'night'), PLAIN = await staff(A, 'pia@birch.example', 'Pia Plain', 'desk');
  await okOp(A, 'permsSave', { email: 'sid@birch.example', role: 'desk', can: { setup: true } }); await okOp(A, 'permsSave', { email: 'nia@birch.example', role: 'night', can: { setup: true } });
  const core = site.coreOf(AID); await guide(A); core.clock = () => at('2026-12-30', 18);   // 1 PM Eastern, 8 AM Hawaii, all Dec 30
  core.setKv('config', { ...core.cfg(), bdate: '2026-12-30' });
  for (const c of [SET, NIGHT]) { for (const dry of [true, false]) await refused(op(c, 'setupGuide', { act: 'tz', tz: 'America/Chicago', dry }), 403, /^Only the owner or a manager can change the time zone\.$/); assert.equal((await guide(c)).tzBlock, 'Only the owner or a manager can change the time zone.'); }
  await refused(op(PLAIN, 'setupGuide', { act: 'tz', tz: 'America/Chicago' }), 403); assert.equal(rec(AID).tz, 'America/New_York', 'nothing changed');
  assert.equal((await guide(MGR)).tzBlock, '', 'a manager may'); assert.equal((await guide(A)).tzBlock, '');
  // the manager gets the same checks as the owner, and his change is saved and written down under his name
  await refused(op(MGR, 'setupGuide', { act: 'tz', tz: 'Mars/Olympus' }), 400, /Pick a time zone from the list/);
  await refused(op(MGR, 'setupGuide', { act: 'tz', tz: 'America/New_York' }), 400, /already your hotel/);
  assert.equal((await okOp(MGR, 'setupGuide', { act: 'tz', tz: 'America/Denver', dry: true })).can, true); assert.equal(rec(AID).tz, 'America/New_York', 'a look changes nothing');
  const rm = await okOp(MGR, 'setupGuide', { act: 'tz', tz: 'America/Denver' }); assert.equal(rm.tz, 'America/Denver'); assert.equal(rec(AID).tz, 'America/Denver'); assert.equal((await whoami(A)).hotel.tz, 'America/Denver');
  assert.ok(core.rows('SELECT line FROM log ORDER BY id DESC LIMIT 5').some(x => /Time zone changed from Eastern time to Mountain time by Max Manager/.test(x.line)), 'written in the log with the manager\'s name');
  assert.ok((await okGet(A, '/account/privacy')).visits.some(v => /time zone was changed to America\/Denver by Max Manager/.test(v.text)), 'the owner sees who did it');
  await okOp(A, 'setupGuide', { act: 'tz', tz: 'America/New_York' }); assert.equal(rec(AID).tz, 'America/New_York');
  await refused(op(A, 'setupGuide', { act: 'tz', tz: 'Mars/Olympus' }), 400, /Pick a time zone from the list/);
  await refused(op(A, 'setupGuide', { act: 'tz', tz: '' }), 400, /Pick a time zone/);
  await refused(op(A, 'setupGuide', { act: 'tz', tz: 'America/New_York' }), 400, /already your hotel/);
  await mark(A, 'times');
  const dry = await okOp(A, 'setupGuide', { act: 'tz', tz: 'America/Chicago', dry: true }); assert.deepEqual([dry.can, dry.tzName, dry.clock], [true, 'Central time', '12:00 PM']); assert.equal(rec(AID).tz, 'America/New_York', 'a look changes nothing');
  const r = await okOp(A, 'setupGuide', { act: 'tz', tz: 'America/Chicago' }); assert.deepEqual([r.tz, r.bdate], ['America/Chicago', '2026-12-30']);
  assert.equal(rec(AID).tz, 'America/Chicago'); assert.equal((await okGet(A, '/state')).tz, 'America/Chicago'); assert.equal((await whoami(A)).hotel.tz, 'America/Chicago');
  const g = await guide(A); assert.equal(g.tzName, 'Central time'); assert.equal(g.clock, '12:00 PM'); assert.equal(stepOf(g, 'times').done, false, '"looks right" is asked again for the new clock');
  assert.ok(core.rows('SELECT line FROM log ORDER BY id DESC LIMIT 5').some(x => /Time zone changed from Eastern time to Central time by Bea Owner/.test(x.line)), 'written in the log');
  assert.ok((await okGet(A, '/account/privacy')).visits.some(v => /time zone was changed to America\/Chicago/.test(v.text)), 'and in the private hotel\'s own list');
});

await t('time zone: a hotel made on the wrong side of midnight starts on its real day; never set back over an audited day', async () => {
  const core = site.coreOf(AID); core.clock = () => at('2026-12-31', 7);   // 1 AM Central on Dec 31, still 9 PM on Dec 30 in Hawaii
  core.setKv('config', { ...core.cfg(), bdate: '2026-12-31' });
  let r = await okOp(A, 'setupGuide', { act: 'tz', tz: 'Pacific/Honolulu' }); assert.deepEqual([r.tz, r.bdate], ['Pacific/Honolulu', '2026-12-30'], 'no guests yet: the business day follows the new zone');
  assert.equal(cfg(AID).bdate, '2026-12-30'); assert.ok(core.rows('SELECT line FROM log ORDER BY id DESC LIMIT 5').some(x => /business day was set to 2026-12-30/.test(x.line)));
  // back to Central, then the same move with Dec 30 already audited: refused, nothing changed
  await okOp(A, 'setupGuide', { act: 'tz', tz: 'America/Chicago' }); assert.equal(cfg(AID).bdate, '2026-12-30', 'forward: the day is left for the night audit');
  core.setKv('config', { ...core.cfg(), bdate: '2026-12-31' }); core.sql.exec("INSERT OR REPLACE INTO audits(bdate,data) VALUES('2026-12-30','{}')");
  await refused(op(A, 'setupGuide', { act: 'tz', tz: 'Pacific/Honolulu' }), 409, /still Wed, Dec 30, but your hotel’s business day is already Thu, Dec 31\. Try again in a few hours/);
  assert.equal(rec(AID).tz, 'America/Chicago'); assert.equal(cfg(AID).bdate, '2026-12-31');
});

await t('time zone: refused with a guest checked in, an arrival due today, a held audit, or Booking.com / Expedia connected', async () => {
  const core = site.coreOf(AID); core.clock = () => at('2026-12-31', 18); await chat(A, '101 to 104 king'); const D = cfg(AID).bdate;
  const free = a => ({ arrive: D, depart: addDays(D, 2), rate: 9000, type: 'K', ...a });
  const due = await okOp(A, 'resSave', free({ last: 'Nrgguest', first: 'Ysolde', room: '102' }));
  let r = await refused(op(A, 'setupGuide', { act: 'tz', tz: 'America/Denver' }), 409, /1 reservation is due to arrive today\. A new time zone moves the night audit, which could mark them as no-shows/);
  assert.match((await guide(A)).tzBlock, /due to arrive today/);
  await okOp(A, 'walkIn', free({ last: 'Plimguest', first: 'Xanthe', room: '101', dirtyOk: true }));
  await refused(op(A, 'setupGuide', { act: 'tz', tz: 'America/Denver' }), 409, /1 guest is checked in\. A new time zone moves the night audit, and the night audit charges rooms/);
  await refused(op(A, 'setupGuide', { act: 'tz', tz: 'America/Denver', dry: true }), 409, /checked in/);
  assert.equal(rec(AID).tz, 'America/Chicago');
  // both gone again: a held audit and a booking-site connection still refuse
  const inh = core.activeRes().find(x => x.status === 'inhouse'); await okOp(A, 'checkOut', { id: inh.id, ok: true }).catch(() => {}); await okOp(A, 'cancel', { id: due.id, reason: 'test' }).catch(() => {});
  core.sql.exec("UPDATE res SET status='out' WHERE status IN ('reserved','inhouse')");   // whatever the desk rules asked for, nobody is in house or due now
  assert.equal(core.activeRes().length, 0);
  core.setKv('auditHeld', { bdate: D, at: Date.now(), blockers: [] }); await refused(op(A, 'setupGuide', { act: 'tz', tz: 'America/Denver' }), 409, /night audit is waiting/); core.setKv('auditHeld', null);
  core.setKv('channex', { on: true, propertyId: 'made-up' }); await refused(op(A, 'setupGuide', { act: 'tz', tz: 'America/Denver' }), 409, /Booking\.com \/ Expedia is connected.*Ask Hotel Desk support/); core.sql.exec("DELETE FROM kv WHERE k='channex'");
  assert.equal(rec(AID).tz, 'America/Chicago');
});

await t('time zone, a hotel that has had guests: not before the night audit, not when the audit would run at once, not onto an earlier day', async () => {
  const core = site.coreOf(AID), set = d => core.setKv('config', { ...core.cfg(), bdate: d });
  // 12 noon Central on Dec 31, business day Dec 31: Denver (11 AM, same day) is fine
  core.clock = () => at('2026-12-31', 18); set('2026-12-31');
  assert.equal((await okOp(A, 'setupGuide', { act: 'tz', tz: 'America/Denver', dry: true })).can, true);
  // 2 AM Central on Jan 1, business day still Dec 31 (the 6 AM audit has not run)
  core.clock = () => at('2027-01-01', 8);
  await refused(op(A, 'setupGuide', { act: 'tz', tz: 'America/New_York' }), 409, /The night audit for Thu, Dec 31 has not run yet\. Change the time zone after the night audit/);
  // 9 PM Central on Dec 31: in Tokyo it is noon on Jan 1, past the audit time, so the audit would run at once
  core.clock = () => at('2027-01-01', 3);
  await refused(op(A, 'setupGuide', { act: 'tz', tz: 'Asia/Tokyo' }), 409, /It is already 12:00 PM on Fri, Jan 1 in that time zone, so the night audit would run at once/);
  // 12:30 AM Eastern would be the next day but before the audit time: allowed (the audit comes at its usual hour)
  core.clock = () => at('2027-01-01', 5, 30); assert.equal((await okOp(A, 'setupGuide', { act: 'tz', tz: 'America/New_York', dry: true })).can, true);
  // the business day is ahead of the new zone (just after the audit, moving west): refused, and never set back for a hotel with history
  core.clock = () => at('2027-01-01', 13); set('2027-01-01');   // 7 AM Central Jan 1, 3 AM Hawaii Jan 1: same day, fine
  assert.equal((await okOp(A, 'setupGuide', { act: 'tz', tz: 'Pacific/Honolulu', dry: true })).can, true);
  core.clock = () => at('2027-01-01', 7); set('2027-01-01');   // 1 AM Central Jan 1 with the day already moved on; Hawaii is still Dec 31
  await refused(op(A, 'setupGuide', { act: 'tz', tz: 'Pacific/Honolulu' }), 409, /still Thu, Dec 31, but your hotel’s business day is already Fri, Jan 1/);
  assert.equal(rec(AID).tz, 'America/Chicago'); assert.equal(cfg(AID).bdate, '2027-01-01', 'nothing moved');
  // and when it is allowed, the business day of a hotel with history is never touched
  core.clock = () => at('2027-01-01', 18); const r = await okOp(A, 'setupGuide', { act: 'tz', tz: 'America/Denver' }); assert.deepEqual([r.tz, r.bdate], ['America/Denver', '2027-01-01']);
  core.clock = () => Date.now();
});

console.log('setup guide tests: ' + n + ' passed');
export const count = n;
