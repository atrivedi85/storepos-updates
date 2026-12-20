// Hotel Desk: tests for the Owner view across hotels and the widget numbers (cloud/src/hotel-overview.js, route GET /overview).
// Runs by itself:  node --no-warnings hotel/test/overview.test.mjs "$PWD"      and also at the end of api.test.mjs. Made-up data only.
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
const RP = await import(path.join(repo, 'cloud/src/hotel-reports.js')), OV = await import(path.join(repo, 'cloud/src/hotel-overview.js')), MONEY = await import(path.join(repo, 'cloud/src/hotel-money.js'));
const call = async (method, p, body, c) => { const [pp, qs] = p.split('?'); return site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: c || '', owner: pp === '/master/setup' }); };
const ck = r => { const m = /hd_s=([a-f0-9]+)/.exec(r.cookie || ''); return m ? m[0] : ''; };
const op = (c, name, a) => call('POST', '/op', { op: name, a }, c);
const okOp = async (c, name, a) => { const r = await op(c, name, a); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const ok = async (c, p, body) => { const r = await call('POST', p, body, c); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const tok = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let mst, ann, bob, hA, hA2, hB, mgrA, deskA, hkA, D;
const mk = async (owner, email, name, role) => { const r = await ok(owner, '/account/userSave', { email, name, role }); return ck(await call('POST', '/auth/reset', { token: tok(r.json.link), password: 'password-' + name.replace(/\W/g, '') + '1' })); };
const ov = (c, qs) => call('GET', '/overview' + (qs ? '?' + qs : ''), null, c);
const by = (r, id) => r.json.hotels.find(h => h.id === id);

await t('setup: Ann owns Alpha Inn and Alpha Two, Bob owns Beta Lodge; one stay is paid in cash and audited at Alpha Inn', async () => {
  await ok('', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }); mst = ck(await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }));
  await ok(mst, '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' });
  let r = await ok(mst, '/master/hotelSave', { name: 'Alpha Inn', ownerName: 'Ann Owner', ownerEmail: 'ann@alpha.com', template: 'ky55' }); hA = r.json.id; ann = ck(await call('POST', '/auth/reset', { token: tok(r.json.link), password: 'annpassword1' }));
  r = await ok(mst, '/master/hotelSave', { name: 'Alpha Two', ownerEmail: 'ann@alpha.com', existingOwner: true, template: 'ky55' }); hA2 = r.json.id;
  r = await ok(mst, '/master/hotelSave', { name: 'Beta Lodge', ownerName: 'Bob Owner', ownerEmail: 'bob@beta.com', template: 'ky55' }); hB = r.json.id; bob = ck(await call('POST', '/auth/reset', { token: tok(r.json.link), password: 'bobpassword1' }));
  mgrA = await mk(ann, 'mgr@alpha.com', 'Gina Alpha', 'manager'); deskA = await mk(ann, 'desk@alpha.com', 'Dee Desk', 'desk'); hkA = await mk(ann, 'maid@alpha.com', 'May Maid', 'hk');
  D = (await call('GET', '/state', null, ann)).json.config.bdate;
  const a = await okOp(ann, 'resSave', { last: 'Smith', first: 'Ann', arrive: D, depart: addDays(D, 2), type: 'NQQ', room: '103', rate: 8100 });
  await okOp(ann, 'checkIn', { id: a.id, dirtyOk: true }); await okOp(ann, 'post', { res: a.id, kind: 'charge', code: 'RM', amount: 8100 }); await okOp(ann, 'post', { res: a.id, kind: 'payment', code: 'CA', amount: 5000 });
  await okOp(ann, 'nightAudit', { date: D });   // business date is now D+1; "yesterday" is D
  await okOp(ann, 'resSave', { last: 'Jones', first: 'Jo', arrive: addDays(D, 1), depart: addDays(D, 2), type: 'NK', room: '104', rate: 7000 });   // arrives today (D+1): still to come
  await okOp(ann, 'roomCond', { rooms: ['105'], cond: 'D' });
});
await t('the numbers are the ones the Hotel Desk reports use (agg / dailyRows / stats / money by day)', async () => {
  const r = await ov(ann); assert.equal(r.status, 200, JSON.stringify(r.json)); const h = by(r, hA), core = site.coreOf(hA), c = core.cfg(), y = D;
  const a = RP.agg(core, c, y, y), s = core.stats(c), m = MONEY.moneyByDay(core, y, y).days[0];
  assert.equal(h.bdate, addDays(D, 1)); assert.deepEqual([h.yesterday.sold, h.yesterday.occ, h.yesterday.adr, h.yesterday.revpar, h.yesterday.roomRev], [a.sold, a.occ, a.adr, a.revpar, a.roomRev]);
  assert.ok(a.sold >= 1 && a.roomRev > 0, 'made-up data really has a sold room'); assert.equal(h.yesterday.cash, m.cash); assert.equal(h.yesterday.cash, 5000);
  const m0 = y.slice(0, 7) + '-01', mt = RP.agg(core, c, m0, y); assert.deepEqual([h.mtd.sold, h.mtd.occ, h.mtd.adr, h.mtd.revpar, h.mtd.roomRev], [mt.sold, mt.occ, mt.adr, mt.revpar, mt.roomRev]);
  const lm = OV.lastMonthRange(m0, y), lmA = RP.agg(core, c, lm.from, lm.to); assert.deepEqual([h.lastMonth.from, h.lastMonth.to, h.lastMonth.roomRev], [lm.from, lm.to, lmA.roomRev]);
  const rows = RP.dailyRows(core, c, addDays(y, -29), y); assert.equal(h.spark.occ.length, 30); assert.deepEqual(h.spark.occ, rows.map(x => x.occ)); assert.equal(h.spark.occ.at(-1), a.occ);
  assert.deepEqual([h.today.sold, h.today.occ, h.today.arrivalsLeft, h.today.departuresLeft, h.today.ooo, h.today.total], [s.sold, s.occ, s.arrivalsLeft, s.dueOut, s.ooo, s.total]);
  assert.equal(h.today.arrivalsLeft, 1); assert.equal(h.today.dirty, 1); assert.equal(h.today.roomsLeft, Math.max(0, s.vacant - 1)); assert.equal(h.money, true);
  // the same figures are on the Manager Flash report (the day column)
  const fl = await call('GET', '/report?name=flash&from=' + y, null, ann); const txt = JSON.stringify(fl.json); assert.ok(txt.includes(String(a.adr)) || a.adr === 0);
});
await t('same days last month: from the 1st of the month before, to the same day number (a short month stops at its last day)', () => {
  assert.deepEqual(OV.lastMonthRange('2026-12-01', '2026-12-19'), { from: '2026-11-01', to: '2026-11-19' });
  assert.deepEqual(OV.lastMonthRange('2026-03-01', '2026-03-31'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(OV.lastMonthRange('2027-01-01', '2027-01-15'), { from: '2026-12-01', to: '2026-12-15' });
});
await t('a login sees only the hotels it may open: Ann has two, Bob one; Bob cannot ask for Ann\'s hotel', async () => {
  const a = await ov(ann); assert.deepEqual(a.json.hotels.map(h => h.name), ['Alpha Inn', 'Alpha Two']); assert.ok(!by(a, hB));
  const b = await ov(bob); assert.deepEqual(b.json.hotels.map(h => h.name), ['Beta Lodge']);
  const x = await ov(bob, 'hotels=' + hA); assert.equal(x.status, 403); assert.ok(!JSON.stringify(x.json).includes('Alpha'));
  const y = await ov(ann, 'hotels=' + hB); assert.equal(y.status, 403); const z = await ov(ann, 'hotels=' + hA2); assert.deepEqual(z.json.hotels.map(h => h.name), ['Alpha Two']);
  assert.equal((await ov('')).status, 401);
});
await t('the master sees the hotels he can open', async () => { const r = await ov(mst); assert.equal(r.status, 200); const ids = r.json.hotels.map(h => h.id); for (const id of [hA, hA2, hB]) assert.ok(ids.includes(id)); assert.equal(by(r, hA).money, true); });
await t('housekeeping gets nothing; the front desk gets today\'s counts but no money; a manager gets everything', async () => {
  const k = await ov(hkA); assert.equal(k.status, 403); assert.equal((await ov(hkA, 'lite=1')).status, 403); assert.equal((await ov(hkA, 'hotels=' + hA)).status, 403);
  const d = await ov(deskA); assert.equal(d.status, 200); const h = by(d, hA); assert.equal(h.money, false); assert.ok(!h.yesterday && !h.mtd && !h.spark); assert.equal(h.today.arrivalsLeft, 1); assert.deepEqual(d.json.hotels.map(x => x.id), [hA]);
  const g = await ov(mgrA); assert.equal(by(g, hA).money, true); assert.ok(by(g, hA).yesterday);
});
await t('the widget asks for the short answer (lite): today\'s counts only, for every hotel the login may open', async () => {
  const r = await ov(ann, 'lite=1'); assert.equal(r.status, 200); assert.equal(r.json.lite, true); for (const h of r.json.hotels) { assert.ok(h.today); assert.ok(!h.yesterday && !h.spark && !h.mtd); }
  assert.equal(by(r, hA).today.arrivalsLeft, 1); assert.equal((await ov(deskA, 'lite=1')).status, 200);
});
await t('nothing is changed and nothing private leaves: no guest names, no card or login details in the answer', async () => {
  const r = await ov(ann); const txt = JSON.stringify(r.json); for (const w of ['Smith', 'Jones', 'ann@alpha.com', 'password', '4242']) assert.ok(!txt.includes(w), w);
  assert.equal((await call('POST', '/overview', {}, ann)).status, 404);
});
export const count = n; console.log('\noverview: ' + n + ' passed');
