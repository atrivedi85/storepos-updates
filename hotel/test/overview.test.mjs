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
  assert.ok(!('spark' in h), 'the 30-day occupancy line is gone');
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
await t('credit card, grocery and total revenue: made-up card and grocery money, grocery is never counted twice, no "Last 30 days"', async () => {
  const core = site.coreOf(hA), y = D, m0 = y.slice(0, 7) + '-01', g0 = by(await ov(ann), hA);
  assert.equal(g0.yesterday.card, 0); assert.equal(g0.yesterday.grocery, 0); assert.equal(g0.yesterday.total, 5000, 'total = cash 5000 + card 0 + grocery 0');
  // a card payment on a stay checked in for the day before (business date D), and grocery cash logged for the same day
  const b = await okOp(ann, 'resSave', { last: 'Brown', first: 'Bo', arrive: addDays(D, 1), depart: addDays(D, 2), type: 'NK', room: '106', rate: 7000 });
  await okOp(ann, 'checkIn', { id: b.id, dirtyOk: true });
  const cashBefore = MONEY.moneyByDay(core, y, y).days[0].cash;
  core.sql.exec('INSERT INTO grocery(bdate,cents,who,note,by,at) VALUES(?,?,?,?,?,?)', y, 1234, 'Made Up', '', 'ann', Date.now());
  core.sql.exec('INSERT INTO grocery(bdate,cents,who,note,by,at) VALUES(?,?,?,?,?,?)', y, 500, 'Made Up', '', 'ann', Date.now());
  core.sql.exec('INSERT INTO grocery(bdate,cents,who,note,by,at,void) VALUES(?,?,?,?,?,?,1)', y, 99999, 'Made Up', 'removed', 'ann', Date.now());   // a removed entry is not counted
  core.sql.exec('INSERT INTO grocery(bdate,cents,who,note,by,at) VALUES(?,?,?,?,?,?)', m0, 700, 'Made Up', '', 'ann', Date.now());   // earlier in the month
  let h = by(await ov(ann), hA);
  const G = 1734 + (m0 === y ? 700 : 0);   /* run on the 1st of a month, the 'earlier in the month' entry is on that same day, so it is in the day's grocery too (this failed only when the test ran on the 1st) */
  assert.equal(h.yesterday.grocery, G); assert.equal(h.mtd.grocery, 1734 + 700);
  assert.equal(h.yesterday.cash, cashBefore, 'grocery is not inside cash'); assert.equal(h.yesterday.card, 0, 'grocery is not inside credit card');
  // card money: a credit-card payment dated to business day D
  const st = core.kv('config', null), cardCode = (st.codes || []).find(k => k.type === 'CRED'); assert.ok(cardCode, 'template has a credit card payment code');
  core.sql.exec("INSERT INTO lines(res,bdate,code,amount,user) VALUES(?,?,?,?,?)", b.id, y, cardCode.code, -4000, 'ann');
  h = by(await ov(ann), hA); const m = MONEY.moneyByDay(core, y, y).days[0];
  assert.equal(h.yesterday.card, 4000); assert.equal(h.yesterday.card, m.card);
  assert.equal(h.yesterday.total, h.yesterday.cash + 4000 + G); assert.equal(h.yesterday.total, 5000 + 4000 + G);
  assert.equal(h.mtd.total, h.mtd.cash + h.mtd.card + h.mtd.grocery); assert.equal(h.lastMonth.total, h.lastMonth.cash + h.lastMonth.card + h.lastMonth.grocery);
  assert.ok('card' in h.vs && 'grocery' in h.vs && 'total' in h.vs);
  // the grocery cash drawer never writes folio lines, so it cannot be in cash or card
  assert.equal(core.rows("SELECT COUNT(*) n FROM lines WHERE upper(code) LIKE '%GROC%' OR lower(descr) LIKE '%grocer%'")[0].n, 0);
  // front desk: no money rows at all
  assert.ok(!by(await ov(deskA), hA).yesterday);
  // the screen has the new rows and no "Last 30 days"
  const fs = await import('node:fs'); const js = fs.readFileSync(path.join(repo, 'hotel/app/owner.js'), 'utf8');
  for (const w of ["'Credit card'", "'Grocery'", "'Total revenue'", 'Total revenue = cash + credit card + grocery']) assert.ok(js.includes(w), w);
  assert.ok(!/Last 30 days/.test(js) && !/spark/i.test(js));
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
  const d = await ov(deskA); assert.equal(d.status, 200); const h = by(d, hA); assert.equal(h.money, false); assert.ok(!h.yesterday && !h.mtd); assert.equal(h.today.arrivalsLeft, 1); assert.deepEqual(d.json.hotels.map(x => x.id), [hA]);
  const g = await ov(mgrA); assert.equal(by(g, hA).money, true); assert.ok(by(g, hA).yesterday);
});
await t('the widget asks for the short answer (lite): today\'s counts only, for every hotel the login may open', async () => {
  const r = await ov(ann, 'lite=1'); assert.equal(r.status, 200); assert.equal(r.json.lite, true); for (const h of r.json.hotels) { assert.ok(h.today); assert.ok(!h.yesterday && !h.mtd); }
  assert.equal(by(r, hA).today.arrivalsLeft, 1); assert.equal((await ov(deskA, 'lite=1')).status, 200);
});
await t('widget numbers (lite): in house, arrivals, departures, rooms left, occupancy, out of order, dirty rooms, and the money, all equal to the report functions', async () => {
  const jo = (await call('GET', '/state', null, ann)).json.res.find(x => x.last === 'Jones'); await okOp(ann, 'post', { res: jo.id, kind: 'payment', code: 'CA', amount: 1200 });   // cash taken today
  const r = await ov(ann, 'lite=1'); const h = by(r, hA), core = site.coreOf(hA), c = core.cfg(), s = core.stats(c), t0 = c.bdate;
  assert.equal(h.wm.cash, 1200, 'today\'s cash so far');
  assert.equal(h.today.inHouse, s.sold); assert.equal(h.today.arrivalsLeft, s.arrivalsLeft); assert.equal(h.today.departuresLeft, s.dueOut); assert.equal(h.today.occ, s.occ);
  assert.equal(h.today.ooo, s.ooo); assert.equal(h.today.roomsLeft, Math.max(0, s.vacant - s.arrivalsLeft)); assert.equal(h.today.dirty, 1, 'room 105 was marked dirty and nobody is in it');
  assert.equal(h.today.arrivalsLeft, 1, 'Jo Jones arrives today'); assert.equal(h.today.roomsLeft, s.vacant - 1);
  const now = RP.agg(core, c, t0, t0), cash = MONEY.moneyByDay(core, t0, t0), prev = RP.agg(core, c, D, D), pc = MONEY.moneyByDay(core, D, D);
  assert.equal(h.money, true); assert.equal(h.wm.roomRev, now.roomRev); assert.equal(h.wm.cash, cash.days.reduce((x, d) => x + d.cash, 0)); assert.equal(h.wm.card, cash.days.reduce((x, d) => x + d.card, 0));
  assert.equal(h.wm.total, h.wm.cash + h.wm.card + h.wm.grocery, 'total = cash + card + grocery, like the owner view');
  assert.equal(h.wm.yRoomRev, prev.roomRev); assert.equal(h.wm.yAdr, prev.adr); assert.equal(h.wm.ySold, prev.sold); assert.ok(prev.roomRev > 0 && prev.adr > 0, 'made-up data has yesterday room revenue');
  assert.equal(pc.days[0].cash, 5000);
  const full = by(await ov(ann), hA); assert.equal(h.wm.yRoomRev, full.yesterday.roomRev); assert.equal(h.wm.yAdr, full.yesterday.adr);
  const o2 = by(r, hA2); assert.equal(o2.today.inHouse, 0);
});
await t('widget money is hidden from the front desk (no money fields at all); a manager and the master get it', async () => {
  const d = by(await ov(deskA, 'lite=1'), hA); assert.equal(d.money, false); assert.ok(!('wm' in d)); assert.ok(d.today.inHouse >= 0 && d.today.arrivalsLeft === 1);
  const txt = JSON.stringify(d); for (const k of ['roomRev', 'cash', 'card', 'grocery', 'yAdr']) assert.ok(!txt.includes(k), k + ' must not reach the front desk');
  assert.ok(by(await ov(mgrA, 'lite=1'), hA).wm); assert.ok(by(await ov(mst, 'lite=1'), hA).wm); assert.equal((await ov(hkA, 'lite=1')).status, 403);
});
await t('nothing is changed and nothing private leaves: no guest names, no card or login details in the answer', async () => {
  const r = await ov(ann); const txt = JSON.stringify(r.json); for (const w of ['Smith', 'Jones', 'ann@alpha.com', 'password', '4242']) assert.ok(!txt.includes(w), w);
  assert.equal((await call('POST', '/overview', {}, ann)).status, 404);
});
export const count = n; console.log('\noverview: ' + n + ' passed');
