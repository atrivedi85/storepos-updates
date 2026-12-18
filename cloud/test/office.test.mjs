// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/office.test.mjs
// Back Office (cloud/src/office.js): Hotel Desk money in (hotel-money.js, read-only) + typed money out = cash that should be on hand.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import { groceryByDay } from '../src/hotel-grocery.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L;
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body, headers) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async ok(method, path, body) { const r = await this.call(method, path, body); assert.equal(r.status, 200, path + ' ' + JSON.stringify(r.data)); return r.data; }
  async signIn(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(username, name, extra) {
  const nv = await V.newVault(PW), u = { username, name, email: username.includes('@') ? username : '', created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
}
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); });
after(() => h.close());

test('Back Office: hotel money in, typed money out, cash left; managers see only their hotel; a browser cannot reach the hotel numbers', async () => {
  await makeUser('boss', 'Boss', { admin: true }); await makeUser('mgr@example.com', 'Manager', { apps: { pdf: true } }); await makeUser('other@example.com', 'Other', { apps: { pdf: true } });
  // a hotel with three days of postings (a payment is a negative line; a cash refund a positive one)
  await fetch(h.url + '/hotel/api/auth/setup-needed'); const D = h.inst('hotel|directory').dir;
  D.sql.exec('INSERT INTO d_hotels(id,data) VALUES(?,?)', 'h1', JSON.stringify({ id: 'h1', name: 'Test Inn', status: 'active', tz: 'America/Chicago' }));
  const boss = new B(h.url); await boss.signIn('boss');
  assert.deepEqual((await boss.ok('GET', '/api/bo/hotels')).hotels, [{ id: 'h1', name: 'Test Inn' }]);
  await boss.ok('POST', '/api/bo/place', { name: 'Test Inn', hotel: 'h1', openDay: '2026-12-01', openCash: '200.00' });
  const place = (await boss.ok('GET', '/api/bo/me')).places[0].id;
  let bk = await boss.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-01&to=2026-12-03'); assert.equal(bk.closing, 20000, 'no hotel data yet: just the opening cash');
  const core = h.inst('hotel|h:h1').core; core.setKv('config', { ...core.cfg(), name: 'Test Inn', bdate: '2026-12-03' });
  const line = (day, code, amt) => core.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user) VALUES(1,?,?,?,?,?,?,?)', day, 1, code, code, '', amt, 't');
  line('2026-12-01', 'CA', -10000); line('2026-12-01', 'VI', -5000); line('2026-12-01', 'RM', 9000);
  line('2026-12-02', 'CA', -4000); line('2026-12-02', 'GR', 1500); line('2026-12-02', 'CK', -3000); line('2026-12-02', 'MC', -2500);
  line('2026-12-03', 'CA', -6000);
  // only our own Worker can ask the hotel
  assert.notEqual((await new B(h.url).call('GET', '/hotel/api/money?from=2026-12-01&to=2026-12-03', null, { 'x-hd-kind': 'money' })).status, 200, 'a browser cannot fake the internal header');
  await boss.ok('POST', '/api/bo/member', { place, user: 'mgr@example.com' });
  const mgr = new B(h.url); await mgr.signIn('mgr@example.com'); const other = new B(h.url); await other.signIn('other@example.com');
  assert.equal((await other.call('GET', '/api/bo/me')).status, 403); assert.equal((await new B(h.url).call('GET', '/api/bo/me')).status, 401);
  assert.equal((await mgr.call('POST', '/api/bo/place', { name: 'X Y', openDay: '2026-12-01' })).status, 403); assert.equal((await mgr.call('GET', '/api/bo/hotels')).status, 403);
  assert.equal((await mgr.ok('GET', '/api/bo/me')).places[0].hotel, undefined, 'a manager does not get the hotel id');
  // money out
  await mgr.ok('POST', '/api/bo/entry', { place, day: '2026-12-02', kind: 'people', payee: 'Ravi', amount: '60.00', note: 'yard work' });
  await mgr.ok('POST', '/api/bo/entry', { place, day: '2026-12-02', kind: 'expense', cat: 'Supplies', amount: 25.5 });
  await mgr.ok('POST', '/api/bo/entry', { place, day: '2026-12-03', kind: 'bank', amount: '100' });
  await mgr.ok('POST', '/api/bo/entry', { place, day: '2026-12-03', kind: 'people', payee: 'Wrong', amount: '999' });
  assert.equal((await mgr.call('POST', '/api/bo/entry', { place, day: '2026-12-02', kind: 'people', amount: '5' })).status, 400, 'who was paid is needed');
  assert.equal((await mgr.call('POST', '/api/bo/entry', { place, day: '2026-11-30', kind: 'bank', amount: '5' })).status, 400, 'before the start day');
  assert.equal((await mgr.call('POST', '/api/bo/entry', { place, day: '2026-12-02', kind: 'bank', amount: '-5' })).status, 400);
  bk = await mgr.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-01&to=2026-12-03');
  { // the day drop-down (owner, Dec 16): who took in how much
    const w = bk.days.find(d => d.day === '2026-12-02').who; assert.deepEqual(w, [{ name: 't', cash: 2500, check: 3000, card: 2500, other: 0 }]);
    core.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user) VALUES(1,?,?,?,?,?,?,?)', '2026-12-03', 1, 'CA', 'CA', '', -1234, 'Erin Walker');
    const b2 = await mgr.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-01&to=2026-12-03'), w3 = b2.days.find(d => d.day === '2026-12-03').who;
    assert.deepEqual(w3.map(x => [x.name, x.cash]), [['t', 6000], ['Erin Walker', 1234]], 'split by the person who posted it');
    core.sql.exec("DELETE FROM lines WHERE user='Erin Walker'");
  }
  const wrong = bk.entries.find(e => e.payee === 'Wrong'); assert.equal((await mgr.call('POST', '/api/bo/entry/void', { id: wrong.id, reason: '' })).status, 400);
  await mgr.ok('POST', '/api/bo/entry/void', { id: wrong.id, reason: 'typed by mistake' });
  bk = await mgr.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-01&to=2026-12-03');
  assert.deepEqual(bk.days.map(d => [d.cash, d.check, d.card, d.people, d.expense, d.bank, d.left]), [[10000, 0, 5000, 0, 0, 0, 30000], [2500, 3000, 2500, 6000, 2550, 0, 23950], [6000, 0, 0, 0, 0, 10000, 19950]]);
  assert.equal(bk.opening, 20000); assert.equal(bk.closing, 19950); assert.deepEqual(bk.totals, { cash: 18500, check: 3000, card: 7500, other: 0, people: 6000, expense: 2550, bank: 10000, empcheck: 0, empdep: 0 });
  assert.equal(bk.codes.Visa, 5000); assert.equal(bk.hotelName, 'Test Inn'); assert.deepEqual(bk.payees, ['Ravi']); assert.equal(bk.entries.filter(e => e.void).length, 1);
  // a later range starts from what was left before it
  const b2 = await mgr.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-03&to=2026-12-03'); assert.equal(b2.opening, 23950); assert.equal(b2.closing, 19950);
  // an employee's paycheck cashed from the drawer (owner, Dec 18 2026): cash goes down, the check shows in its own column, not with guest checks
  assert.equal((await mgr.call('POST', '/api/bo/entry', { place, day: '2026-12-02', kind: 'empcheck', amount: '50' })).status, 400, 'the employee is needed');
  await mgr.ok('POST', '/api/bo/entry', { place, day: '2026-12-02', kind: 'empcheck', payee: 'Maria', amount: '50.00' });
  bk = await mgr.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-01&to=2026-12-03');
  assert.equal(bk.totals.empcheck, 5000); assert.equal(bk.totals.check, 3000, 'guest checks unchanged'); assert.equal(bk.days[1].empcheck, 5000); assert.equal(bk.days[1].left, 18950); assert.equal(bk.closing, 14950);
  assert.deepEqual(bk.payees, ['Maria', 'Ravi']);
  // the cashed employee checks taken to the bank as checks: cash on hand stays, the checks still held go down
  await mgr.ok('POST', '/api/bo/entry', { place, day: '2026-12-03', kind: 'empdep', amount: '30' });
  bk = await mgr.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-01&to=2026-12-03');
  assert.equal(bk.closing, 14950, 'cash unchanged'); assert.equal(bk.totals.empdep, 3000); assert.equal(bk.empHeld, 2000);
  assert.equal((await mgr.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-03&to=2026-12-03')).empHeld, 2000, 'held carries over'); assert.equal((await mgr.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-03&to=2026-12-03')).opening, 18950, 'carried into later dates');
  // the manager is taken off: no more access
  await boss.ok('POST', '/api/bo/member', { place, user: 'mgr@example.com', remove: true }); assert.equal((await mgr.call('GET', '/api/bo/me')).status, 403);
});

test('Grocery Cash Drawer: its own tab, grouped by day, never mixed into the hotel cash book', async () => {
  await makeUser('gboss', 'GBoss', { admin: true });
  await fetch(h.url + '/hotel/api/auth/setup-needed'); const D = h.inst('hotel|directory').dir;
  D.sql.exec('INSERT INTO d_hotels(id,data) VALUES(?,?)', 'hg', JSON.stringify({ id: 'hg', name: 'Groc Inn', status: 'active', tz: 'America/Chicago' }));
  const boss = new B(h.url); await boss.signIn('gboss');
  await boss.ok('POST', '/api/bo/place', { name: 'Groc Inn', hotel: 'hg', openDay: '2026-12-01', openCash: '0' });
  const place = (await boss.ok('GET', '/api/bo/me')).places.find(p => p.name === 'Groc Inn').id;
  await boss.ok('GET', '/api/bo/grocery?place=' + place + '&from=2026-12-01&to=2026-12-03');   // this first call instantiates the hotel object
  const core = h.inst('hotel|h:hg').core; core.setKv('config', { ...core.cfg(), name: 'Groc Inn', bdate: '2026-12-03' });
  core.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user) VALUES(1,?,?,?,?,?,?,?)', '2026-12-02', 1, 'CA', 'CA', '', -5000, 't');   // some hotel cash
  const groc = (day, cents, who) => core.sql.exec('INSERT INTO grocery(bdate,cents,who,note,by,at) VALUES(?,?,?,?,?,?)', day, cents, who, '', 'u', 1);
  groc('2026-12-02', 14200, 'Tonya'); groc('2026-12-02', 20850, 'Marcus'); groc('2026-12-03', 41500, 'Priya');
  core.sql.exec('INSERT INTO grocery(bdate,cents,who,note,by,at,void) VALUES(?,?,?,?,?,?,1)', '2026-12-02', 9999, 'Oops', '', 'u', 1);   // a removed entry is ignored
  // the feed groups by day, sums cents, lists who, and never reads hotel money
  const g = groceryByDay(core, '2026-12-01', '2026-12-03');
  assert.equal(g.days.length, 2); assert.equal(g.days.find(d => d.day === '2026-12-02').cents, 35050); assert.equal(g.days.find(d => d.day === '2026-12-02').count, 2);
  // the Back Office grocery tab
  const gr = await boss.ok('GET', '/api/bo/grocery?place=' + place + '&from=2026-12-01&to=2026-12-03');
  assert.equal(gr.total, 76550); assert.equal(gr.count, 3); assert.equal(gr.days.length, 2);
  assert.deepEqual(gr.days.find(d => d.day === '2026-12-02').who.sort(), ['Marcus', 'Tonya']);
  // the hotel cash book stays separate: only the hotel cash, no grocery key anywhere
  const bk = await boss.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-01&to=2026-12-03');
  assert.equal(bk.totals.cash, 5000); assert.ok(!('grocery' in bk.totals), 'grocery never enters the hotel cash book');
  // a browser cannot fake the internal grocery header
  assert.notEqual((await new B(h.url).call('GET', '/hotel/api/grocery?from=2026-12-01&to=2026-12-03', null, { 'x-hd-kind': 'grocery' })).status, 200);
});

test('Grocery bank deposits: its own safe that carries over, separate from the hotel safe', async () => {
  await makeUser('dboss', 'DBoss', { admin: true });
  await fetch(h.url + '/hotel/api/auth/setup-needed'); const D = h.inst('hotel|directory').dir;
  D.sql.exec('INSERT INTO d_hotels(id,data) VALUES(?,?)', 'hd', JSON.stringify({ id: 'hd', name: 'Dep Inn', status: 'active', tz: 'America/Chicago' }));
  const boss = new B(h.url); await boss.signIn('dboss');
  await boss.ok('POST', '/api/bo/place', { name: 'Dep Inn', hotel: 'hd', openDay: '2026-12-01', openCash: '0' });
  const place = (await boss.ok('GET', '/api/bo/me')).places.find(p => p.name === 'Dep Inn').id;
  await boss.ok('GET', '/api/bo/gsafe?place=' + place + '&from=2026-12-01&to=2026-12-14');   // first call instantiates the hotel object
  const core = h.inst('hotel|h:hd').core; core.setKv('config', { ...core.cfg(), name: 'Dep Inn', bdate: '2026-12-14' });
  const groc = (day, cents) => core.sql.exec('INSERT INTO grocery(bdate,cents,who,note,by,at) VALUES(?,?,?,?,?,?)', day, cents, 'x', '', 'u', 1);
  groc('2026-12-02', 500000); groc('2026-12-09', 460000);   // $5,000 collected week 1, $4,600 week 2
  // a grocery deposit of $4,000 in week 1 -> $1,000 stays in the grocery safe
  await boss.ok('POST', '/api/bo/gdeposit', { place, day: '2026-12-05', amount: '4000', ref: 'Slip 1' });
  let w1 = await boss.ok('GET', '/api/bo/gsafe?place=' + place + '&from=2026-12-01&to=2026-12-07');
  assert.equal(w1.safeNow, 100000, 'week 1: $5,000 in - $4,000 out = $1,000 left in the grocery safe');
  assert.equal(w1.days.find(x => x.day === '2026-12-05').deposited, 400000);
  // week 2 starts with the $1,000 carried over
  const w2 = await boss.ok('GET', '/api/bo/gsafe?place=' + place + '&from=2026-12-08&to=2026-12-14');
  assert.equal(w2.opening, 100000, 'the $1,000 carried into week 2'); assert.equal(w2.safeNow, 560000, '$1,000 + $4,600 = $5,600');
  // the grocery deposit is NOT a hotel bank deposit and grocery cash is NOT hotel cash
  const bk = await boss.ok('GET', '/api/bo/book?place=' + place + '&from=2026-12-01&to=2026-12-14');
  assert.equal(bk.totals.bank, 0); assert.equal(bk.totals.cash, 0);
  // remove needs a reason; then the safe goes back up
  const g1 = w1.deposits[0]; assert.equal((await boss.call('POST', '/api/bo/gdeposit/void', { id: g1.id, reason: '' })).status, 400);
  await boss.ok('POST', '/api/bo/gdeposit/void', { id: g1.id, reason: 'wrong amount' });
  assert.equal((await boss.ok('GET', '/api/bo/gsafe?place=' + place + '&from=2026-12-01&to=2026-12-07')).safeNow, 500000, 'after removing the deposit the safe is back to $5,000');
});
