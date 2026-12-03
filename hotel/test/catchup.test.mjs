// Hotel Desk: tests for a hotel whose night audit was never run (Dec 2026): bdateCatchUp moves the business date to today without posting
//   the skipped nights (stays move to the real check-in date) and postMissedNights posts a past night that was never charged. cloud/src/hotel-core.js
//   Every name and number here is made up.
// Runs by itself:  node --no-warnings hotel/test/catchup.test.mjs "$PWD"      and also at the end of api.test.mjs.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let hotel, core, D, gm, desk, A, B, C, E, R, F;
const st = async () => (await call('GET', '/state')).json;
const res = id => core.getRes(id);
const rm = (id, d) => core.rows("SELECT amount, comment FROM lines WHERE res=? AND code='RM' AND bdate=?", id, d);
const lineCount = () => core.one('SELECT COUNT(*) n FROM lines').n;
const ms = d => Date.parse(d + 'T18:00:00Z');   // early afternoon in the hotel's time zone (New York)
const setCi = (id, d) => { const r = res(id); r.ciAt = ms(d); core.putRes(r); };   // the real check-in time (the desk checked in on a later day than the stuck date)

await t('catch-up setup: a hotel whose date is stuck 9 days back; walk-ins entered against the stuck date but checked in on later days', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); const master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Stuck Inn', ownerName: 'Sam Owner', ownerEmail: 'sam@stuck.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  cookie = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'samowner12345' }, { keep: true })).token;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@stuck.com', 'Gail GM', 'manager'); desk = await mk('desk@stuck.com', 'Dan Desk', 'desk');
  core = site.coreOf(hotel); D = (await st()).config.bdate;
  core.clock = () => ms(addDays(D, 9));   // "today" is 9 days after the stuck business date
  A = (await okOp('walkIn', { last: 'Alpha', first: 'Al', depart: addDays(D, 7), type: 'NK', room: '102', rate: 8000, dirtyOk: true })).id;   // typed rate
  B = (await okOp('walkIn', { last: 'Bravo', first: 'Bo', depart: addDays(D, 2), type: 'NK', room: '107', dirtyOk: true })).id;   // rate from the rates by date
  await okOp('recurAdd', { id: B, code: 'MS', amount: 500, comment: 'Parking' });
  C = (await okOp('walkIn', { last: 'Charlie', first: 'Cy', depart: addDays(D, 3), type: 'NK', room: '128', rate: 7000, dirtyOk: true })).id;
  await okOp('post', { res: C, kind: 'charge', code: 'RM', amount: 7000 });   // a room charge is already on this stay
  E = (await okOp('walkIn', { last: 'Echo', first: 'Ed', depart: addDays(D, 5), type: 'NQQ', room: '133', rate: 8500, dirtyOk: true })).id;
  F = (await okOp('resSave', { last: 'Foxtrot', first: 'Fay', arrive: addDays(D, 8), depart: addDays(D, 10), type: 'NQQ', room: '133', rate: 8500 })).id;   // E would clash with this one
  R = (await okOp('resSave', { last: 'Romeo', first: 'Ray', arrive: addDays(D, 1), depart: addDays(D, 2), type: 'NK', room: '131', rate: 8000 })).id;
  setCi(A, addDays(D, 8)); setCi(B, addDays(D, 9)); setCi(C, addDays(D, 8)); setCi(E, addDays(D, 8));
  const b = res(B); assert.equal(Object.keys(b.bookRates)[0], D); assert.equal(typeof b.rates, 'object'); assert.equal(b.recur[0].from, D);
});

await t('catch-up: only the owner; a date in the future or not after the business date is refused', async () => {
  assert.equal((await op('bdateCatchUp', { to: addDays(D, 9), dry: true }, { cookie: desk })).status, 403);
  assert.equal((await op('bdateCatchUp', { to: addDays(D, 9), dry: true }, { cookie: gm })).status, 403);
  assert.equal((await op('postMissedNights', { id: A, dates: [D] }, { cookie: gm })).status, 403);
  assert.equal((await op('postMissedNights', { id: A, dates: [D] }, { cookie: desk })).status, 403);
  assert.equal((await op('bdateCatchUp', { to: addDays(D, 10) })).status, 400);
  assert.equal((await op('bdateCatchUp', { to: D })).status, 400); assert.equal((await op('bdateCatchUp', { to: 'soon' })).status, 400);
  assert.equal((await st()).config.bdate, D);
});

let dry;
await t('catch-up dry run: says what would happen and changes nothing', async () => {
  const before = JSON.stringify(core.rows('SELECT data FROM res ORDER BY id')), lines = lineCount();
  dry = await okOp('bdateCatchUp', { to: addDays(D, 9), shiftStays: true, dry: true });
  assert.equal(dry.bdate, D); assert.equal(dry.from, D);
  assert.deepEqual(dry.moved.map(x => [x.id, x.was, x.now]), [[A, [D, addDays(D, 7)], [addDays(D, 8), addDays(D, 15)]], [B, [D, addDays(D, 2)], [addDays(D, 9), addDays(D, 11)]]]);
  assert.deepEqual(dry.skipped.map(x => x.id).sort(), [C, E, F, R].sort());
  assert.match(dry.skipped.find(x => x.id === C).why, /room charge is already posted/); assert.match(dry.skipped.find(x => x.id === E).why, /Room 133 is taken/); assert.match(dry.skipped.find(x => x.id === R).why, /Not checked in yet/);
  assert.deepEqual(dry.unposted, [{ id: A, conf: res(A).conf, room: '102', nights: [addDays(D, 8)] }]);
  assert.equal(JSON.stringify(core.rows('SELECT data FROM res ORDER BY id')), before); assert.equal(lineCount(), lines); assert.equal((await st()).config.bdate, D);
});

await t('catch-up: moves the stays and every date on them, moves the date, posts nothing, logs it', async () => {
  const lines = lineCount(); core.setKv('auditHeld', { x: 1 });
  const x = await okOp('bdateCatchUp', { to: addDays(D, 9), shiftStays: true });
  assert.equal(x.bdate, addDays(D, 9)); assert.deepEqual({ ...x, bdate: 0, dry: 0 }, { ...dry, bdate: 0, dry: 0 });
  assert.equal(lineCount(), lines); assert.equal((await st()).config.bdate, addDays(D, 9)); assert.equal(core.kv('auditHeld', null), null);
  const a = res(A), b = res(B), c = res(C), e = res(E);
  assert.deepEqual([a.arrive, a.depart, a.rate, a.rates], [addDays(D, 8), addDays(D, 15), 8000, null]);
  assert.deepEqual(Object.keys(a.bookRates), Array.from({ length: 7 }, (_, i) => addDays(D, 8 + i))); assert.ok(Object.values(a.bookRates).every(v => v === 8000));
  assert.deepEqual([b.arrive, b.depart], [addDays(D, 9), addDays(D, 11)]); assert.deepEqual(Object.keys(b.rates), [addDays(D, 9), addDays(D, 10)]); assert.deepEqual(Object.keys(b.bookRates), [addDays(D, 9), addDays(D, 10)]);
  assert.deepEqual([b.recur[0].from, b.recur[0].to], [addDays(D, 9), addDays(D, 11)]);
  assert.equal(a.history.at(-1).what, 'Stay dates corrected: was ' + D + ' to ' + addDays(D, 7) + ', now ' + addDays(D, 8) + ' to ' + addDays(D, 15) + ' (business date fixed)');
  assert.deepEqual([c.arrive, c.depart, e.arrive, e.depart], [D, addDays(D, 3), D, addDays(D, 5)]);   // not moved
  assert.ok(core.rows('SELECT line FROM log').some(l => /moved the business date from .* without a night audit/.test(l.line)));
  const bell = (await okOp('notifyList', { tab: 'changes' })).items.find(i => /Business date moved/.test(i.text)); assert.ok(bell); assert.ok(!/Alpha|Bravo|Charlie|Echo/.test(bell.text));
  assert.equal((await op('bdateCatchUp', { to: addDays(D, 9) })).status, 400);   // already there
});

await t('catch-up: the next normal night audit posts exactly one night per guest at the right rate', async () => {
  for (const id of [C, E]) { if (core.balance(id) > 0) await okOp('post', { res: id, kind: 'payment', code: 'CA', amount: core.balance(id) }); const r = await op('checkOut', { id }); assert.equal(r.status, 200, JSON.stringify(r.json)); }
  const d = addDays(D, 9), r = await op('nightAudit', { date: d }); assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.audit.posted, 2); assert.deepEqual(rm(A, d).map(l => l.amount), [8000]); assert.deepEqual(rm(B, d).map(l => l.amount), [res(B).rates[d]]);
  assert.equal(core.rows("SELECT 1 FROM lines WHERE res=? AND code='MS' AND bdate=?", B, d).length, 1);   // the recurring charge still runs on the moved dates
  assert.equal(core.rows("SELECT 1 FROM lines WHERE code='RM' AND bdate<? AND res IN (?,?)", d, A, B).length, 0);
  assert.equal((await st()).config.bdate, addDays(D, 10));
});

await t('missed nights: posts the night once with its taxes and says which night; refuses twice, outside the stay and not in the past', async () => {
  const d = addDays(D, 8);
  assert.equal((await op('postMissedNights', { id: A, dates: [addDays(D, 7)] })).status, 400);   // before the (corrected) arrival
  assert.equal((await op('postMissedNights', { id: A, dates: [addDays(D, 10)] })).status, 400);  // today: the night audit posts it
  assert.equal((await op('postMissedNights', { id: A, dates: [addDays(D, 9)] })).status, 409);   // already charged by the audit
  const x = await okOp('postMissedNights', { id: A, dates: [d] }); assert.deepEqual(x.posted, [d]); assert.equal(x.room, 8000);
  const l = rm(A, d); assert.equal(l.length, 1); assert.equal(l[0].amount, 8000); assert.match(l[0].comment, new RegExp('night of ' + d));
  assert.equal(core.rows("SELECT 1 FROM lines WHERE res=? AND bdate=? AND par='RM'", A, d).length, 3);   // three taxes
  const r = await op('postMissedNights', { id: A, dates: [d] }); assert.equal(r.status, 409); assert.equal(rm(A, d).length, 1);
  assert.ok(core.rows('SELECT line FROM log').some(z => /posted missed nights for/.test(z.line)));
  assert.equal((await st()).config.bdate, addDays(D, 10));   // posting a past night never moves the date
});

export const count = n;
if (import.meta.url === 'file://' + process.argv[1]) console.log('\ncatch-up: ' + n + ' passed');
