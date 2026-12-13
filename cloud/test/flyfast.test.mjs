// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/flyfast.test.mjs
// FlyFast (cloud/src/flyfast.js) through the real Worker and Trivedi sign-in: book -> load (LS + truck hire) -> receive -> deliver -> TBB bill -> cash book.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault;
const PW = 'correct horse battery';
let h;
class B {
  constructor(base) { this.base = base; this.jar = {}; this.co = 0; }
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(this.co ? { 'x-ff-co': String(this.co) } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async ok(method, path, body) { const r = await this.call(method, path, body); assert.equal(r.status, 200, path + ' ' + JSON.stringify(r.data)); return r.data; }
  async signIn(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(L, username, name, extra) {
  const nv = await V.newVault(PW), u = { username, name, email: username.includes('@') ? username : '', created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
}
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); });
after(() => h.close());

test('FlyFast: company, branches, people, book -> load -> receive -> deliver -> bill, cash book', async () => {
  const L = h.inst('ledger|main');
  await makeUser(L, 'boss', 'Boss', { admin: true });
  await makeUser(L, 'jnd@example.com', 'Junagadh clerk', { apps: { pdf: true } });
  await makeUser(L, 'rjt@example.com', 'Rajkot clerk', { apps: { pdf: true } });
  await makeUser(L, 'other@example.com', 'Stranger', { apps: { pdf: true } });

  const anon = new B(h.url); assert.equal((await anon.call('GET', '/api/ff/me')).status, 401);
  const stranger = new B(h.url); await stranger.signIn('other@example.com');
  assert.equal((await stranger.call('GET', '/api/ff/me')).status, 403, 'FlyFast is off for a login that is not in any company');

  const boss = new B(h.url); await boss.signIn('boss');
  const co = (await boss.ok('POST', '/api/ff/co', { name: 'Flyfast Transport', branch: 'Junagadh', code: 'JND', city: 'Junagadh' })).co; boss.co = co;
  await boss.ok('POST', '/api/ff/branch', { name: 'Rajkot', code: 'RJT', city: 'Rajkot' });
  assert.equal((await boss.call('POST', '/api/ff/branch', { name: 'Rajkot 2', code: 'rjt' })).status, 400, 'same code twice');
  const boot = await boss.ok('GET', '/api/ff/boot'); assert.equal(Object.values(boot.nextLr)[0].endsWith('-1'), true, 'next LR number shown'); const JND = boot.branches.find(b => b.code === 'JND').id, RJT = boot.branches.find(b => b.code === 'RJT').id;
  await boss.ok('POST', '/api/ff/member', { user: 'jnd@example.com', role: 'clerk', branch: JND });
  await boss.ok('POST', '/api/ff/member', { user: 'rjt@example.com', role: 'clerk', branch: RJT });
  assert.equal((await boss.call('POST', '/api/ff/member', { user: 'nobody@example.com', role: 'clerk', branch: JND })).status, 404);
  const tbbParty = (await boss.ok('POST', '/api/ff/party', { name: 'Shree Traders', phone: '9800000001', city: 'Rajkot', tbb: true })).id;

  const jnd = new B(h.url); await jnd.signIn('jnd@example.com'); jnd.co = co;
  const rjt = new B(h.url); await rjt.signIn('rjt@example.com'); rjt.co = co;
  assert.equal((await jnd.ok('GET', '/api/ff/me')).companies.length, 1, 'a member can open FlyFast even with the app switch off');
  assert.equal((await stranger.call('GET', '/api/ff/boot?co=' + co)).status, 403, 'not a member: no company');
  assert.equal((await jnd.call('POST', '/api/ff/party', { name: 'Xyz Co', tbb: true })).status, 403, 'clerk can not make TBB parties');
  assert.equal((await jnd.call('POST', '/api/ff/member', { user: 'other@example.com', role: 'clerk', branch: JND })).status, 403);

  // booking at Junagadh: the clerk's branch is always the booking branch
  const form = (pay, ex) => ({ pay, frm: RJT, dest: RJT, cnor: { name: 'Ramesh Patel', phone: '9800000002' }, cnee: { name: 'Mahesh Shah', phone: '9800000003' },
    items: [{ qty: 3, packing: 'Box', said: 'Clothes' }], weight: 45, value: 12000, charges: { freight: 300, hamali: 30, builty: 20 }, ...ex });
  assert.equal((await jnd.call('POST', '/api/ff/lr', form('PAID', { dest: JND }))).status, 400, 'destination must be another branch');
  const lrs = [];
  for (const pay of ['PAID', 'TOPAY', 'FOC']) lrs.push(await jnd.ok('POST', '/api/ff/lr', form(pay, { dest: RJT })));
  assert.equal((await jnd.call('POST', '/api/ff/lr', form('TBB', { dest: RJT }))).status, 400, 'TBB needs a TBB party');
  lrs.push(await jnd.ok('POST', '/api/ff/lr', form('TBB', { dest: RJT, cnee: { id: tbbParty } })));
  assert.deepEqual(lrs.map(x => x.no), ['JND-1', 'JND-2', 'JND-3', 'JND-4'], 'numbers run per branch');
  const one = (await jnd.ok('GET', '/api/ff/lr/get?no=jnd-1')).lr;
  assert.equal(one.total, 350); assert.equal(one.status, 'booked'); assert.equal(one.frm, JND, 'clerk books at their own branch'); assert.equal(one.pkgs, 3);
  assert.equal((await jnd.ok('GET', '/api/ff/lr/get?no=JND-3')).lr.total, 0, 'FOC is free');
  assert.equal((await boss.ok('GET', '/api/ff/boot')).parties.length, 3, 'typed names were saved as parties, no duplicates');

  // cancel one PAID LR: money goes back out of the cash book
  const extra = await jnd.ok('POST', '/api/ff/lr', form('PAID', { dest: RJT }));
  assert.equal((await jnd.call('POST', '/api/ff/lr/cancel', { id: extra.id, reason: '' })).status, 400);
  await jnd.ok('POST', '/api/ff/lr/cancel', { id: extra.id, reason: 'Customer took it back' });
  assert.equal((await rjt.call('POST', '/api/ff/lr/cancel', { id: lrs[0].id, reason: 'not mine' })).status, 403, 'another branch can not cancel');

  let d = await jnd.ok('GET', '/api/ff/dash');
  assert.equal(d.pendingDispatch, 4); assert.equal(d.booking.PAID.t, 350); assert.equal(d.booking.TOPAY.t, 350); assert.equal(d.tbbUnbilled, 350);

  // load on a truck: LS + hire 5000, advance 2000 paid at Junagadh
  assert.equal((await rjt.call('POST', '/api/ff/ls', { dest: JND, vehicle: 'GJ11AB1234', lrs: [lrs[0].id] })).status, 400, 'Rajkot can not load Junagadh LRs');
  const ls = await jnd.ok('POST', '/api/ff/ls', { dest: RJT, vehicle: 'gj11ab1234', driver: 'Kanu', hire: 5000, advance: 2000, lrs: lrs.map(x => x.id) });
  assert.equal(ls.no, 'LS-JND-1');
  assert.equal((await jnd.call('POST', '/api/ff/ls', { dest: RJT, vehicle: 'GJ11AB1234', lrs: [lrs[0].id] })).status, 400, 'an LR goes on one truck only');
  assert.equal((await jnd.call('POST', '/api/ff/lr/edit', { ...form('PAID', { dest: RJT }), id: lrs[0].id })).status, 400, 'no edits after loading');
  assert.equal((await rjt.ok('GET', '/api/ff/dash')).incoming, 4);

  // receive at Rajkot: FOC LR is short; balance 3000 paid
  assert.equal((await jnd.call('POST', '/api/ff/ls/receive', { id: ls.id, lrs: [] })).status, 403, 'only the destination receives');
  assert.equal((await rjt.call('POST', '/api/ff/ls/receive', { id: ls.id, lrs: [], balancePaid: 3500 })).status, 400, 'more than the balance');
  const got = await rjt.ok('POST', '/api/ff/ls/receive', { id: ls.id, lrs: [lrs[0].id, lrs[1].id, lrs[3].id], balancePaid: 3000 });
  assert.equal(got.short, 1);
  assert.equal((await rjt.ok('GET', '/api/ff/ls/get?id=' + ls.id)).ls.status, 'short');
  await rjt.ok('POST', '/api/ff/lr/found', { id: lrs[2].id });
  assert.equal((await rjt.ok('GET', '/api/ff/ls/get?id=' + ls.id)).ls.status, 'received', 'the late one arrived, the truck is complete');
  d = await rjt.ok('GET', '/api/ff/dash'); assert.equal(d.pendingDelivery, 4); assert.equal(d.incoming, 0);

  // deliver: TO PAY collects 350 + 20 extra
  assert.equal((await jnd.call('POST', '/api/ff/deliver', { id: lrs[1].id, receiver: 'Mahesh' })).status, 403);
  assert.equal((await rjt.call('POST', '/api/ff/deliver', { id: lrs[1].id, receiver: '' })).status, 400);
  assert.equal((await rjt.ok('POST', '/api/ff/deliver', { id: lrs[1].id, receiver: 'Mahesh Shah', extra: 20 })).collected, 370);
  assert.equal((await rjt.ok('POST', '/api/ff/deliver', { id: lrs[0].id, receiver: 'Mahesh Shah' })).collected, 0, 'PAID: nothing to collect');
  assert.equal((await rjt.call('POST', '/api/ff/deliver', { id: lrs[0].id, receiver: 'Mahesh Shah' })).status, 400, 'twice');
  assert.equal((await rjt.ok('GET', '/api/ff/dash')).deliveredCash, 370);

  // TBB bill for Shree Traders, part paid
  assert.equal((await jnd.call('POST', '/api/ff/inv', { party: tbbParty, lrs: [lrs[3].id] })).status, 403, 'clerks do not bill');
  const inv = await boss.ok('POST', '/api/ff/inv', { party: tbbParty, lrs: [lrs[3].id] }); assert.equal(inv.total, 350); assert.equal(inv.no, 'INV-1');
  assert.equal((await boss.call('POST', '/api/ff/inv', { party: tbbParty, lrs: [lrs[3].id] })).status, 400, 'billed once');
  let tbb = (await boss.ok('GET', '/api/ff/report?kind=tbb')).rows; assert.equal(tbb.length, 1); assert.equal(tbb[0].unbilled, 0); assert.equal(tbb[0].billedDue, 350);
  assert.equal((await rjt.call('POST', '/api/ff/inv/pay', { id: inv.id, amount: 400 })).status, 400, 'more than due');
  await rjt.ok('POST', '/api/ff/inv/pay', { id: inv.id, amount: 200, mode: 'UPI' });
  tbb = (await boss.ok('GET', '/api/ff/report?kind=tbb')).rows; assert.equal(tbb[0].billedDue, 150);

  // cash books: Junagadh 350 paid + 350 paid - 350 cancelled - 2000 advance - 50 expense; Rajkot 370 + 200 - 3000
  await jnd.ok('POST', '/api/ff/cash', { kind: 'out', head: 'Hamali', amount: 50 });
  assert.equal((await jnd.call('POST', '/api/ff/cash', { kind: 'out', head: 'Hamali', amount: 50, branch: RJT })).status, 200, 'a clerk always writes in their own branch');
  const sum = rows => rows.reduce((a, r) => a + (r.kind === 'in' ? r.amount : -r.amount), 0);
  const cj = await jnd.ok('GET', '/api/ff/cashbook'); assert.equal(sum(cj.rows), 350 + 350 - 350 - 2000 - 50 - 50);
  const cr = await rjt.ok('GET', '/api/ff/cashbook'); assert.equal(sum(cr.rows), 370 + 200 - 3000);
  const s = (await boss.ok('GET', '/api/ff/report?kind=summary')).rows; assert.equal(s.length, 2);
  const sj = s.find(x => x.branch === 'Junagadh'); assert.equal(sj.lrs, 4); assert.equal(sj.PAID, 350); assert.equal(sj.TOPAY, 350); assert.equal(sj.TBB, 350);
  assert.equal((await boss.ok('GET', '/api/ff/report?kind=booking')).rows.length, 5, 'booking register shows the cancelled one too');
  assert.equal((await boss.ok('GET', '/api/ff/report?kind=delivery')).rows.length, 2);
  assert.equal((await boss.ok('GET', '/api/ff/report?kind=stock')).rows.length, 2, 'two LRs still at Rajkot');
  assert.ok((await boss.ok('GET', '/api/ff/log')).log.length > 10);
  assert.equal((await jnd.call('GET', '/api/ff/log')).status, 403);
  const hist = (await boss.ok('GET', '/api/ff/lr/get?no=JND-2')).lr.hist.map(x => x.what);
  assert.deepEqual(hist.map(x => x.split(' ')[0]), ['Booked', 'Loaded', 'Received', 'Delivered']);
});
