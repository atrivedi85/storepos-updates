// Hotel Desk card terminal: server rules (cloud/src/hotel-card.js) with a fake Card Helper that drives the REAL POSLink driver
// (terminal/poslink.js) against the pretend PAX terminal (terminal/test/mock-pax-terminal.js). No real card or terminal is used.
// Run:  node --no-warnings hotel/test/card.test.mjs "$PWD"      (api.test.mjs runs it at the end too)
import assert from 'node:assert/strict'; import path from 'node:path'; import fs from 'node:fs'; import { createRequire } from 'node:module'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(), require = createRequire(import.meta.url);
const site = await makeSite(repo), P = require(path.join(repo, 'terminal/poslink.js')), { startMock } = require(path.join(repo, 'terminal/test/mock-pax-terminal.js'));
let cookie = '';
const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async (p, opt) => { const r = await call('GET', p, null, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

const mock = await startMock({ port: 34100 + Math.floor(Math.random() * 400), delayMs: 120 });
const runner = P.createRunner({ lookupDelayMs: 40, ackMs: 300 });
let master, owner, gm, desk, hk, hotel, D, folioId, term, helperConn, helperToken, pairCode;
const core = () => site.coreOf(hotel), tx = async ecr => (await get('/card/tx?ecr=' + ecr)).tx;
const lines = async id => (await get('/folio?id=' + id)).lines, bal = async id => (await get('/folio?id=' + id)).balance;
const waitFor = async (ecr, pred, ms = 8000) => { const t0 = Date.now(); for (;;) { const x = await tx(ecr); if (pred(x)) return x; if (Date.now() - t0 > ms) throw new Error('timeout waiting; last ' + JSON.stringify(x)); await sleep(30); } };
// the fake helper: gets jobs from the server, runs them on the real driver, sends the result back (like hotel-cardhelper/helper.js does over its websocket)
let helperMute = false; const seenJobs = [];
site.onJob = async (hotelId, hid, m) => { seenJobs.push(m); const result = await runner.run({ op: m.op, ip: m.ip, port: m.port, version: m.version, timeoutSec: Math.min(m.timeoutSec, 3), cents: m.cents, ref: m.ecr, tranNo: m.tranNo }); if (process.env.DBG) console.log('JOB', JSON.stringify(m), JSON.stringify(result)); if (helperMute) return; site.helper.send(helperConn, { t: 'result', ecr: m.ecr, op: m.op, result }); };
const start = (a, opt) => op('cardStart', { term: term && term.id, via: 'helper', ...a }, opt);
const sale = async (cents, extra = {}) => { const r = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folioId, amount: cents, ...extra }); return r.tx.ecr; };

await t('setup: hotel, owner, manager, desk, housekeeping; a guest in house with 80.00 to pay', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Birch Inn', ownerName: 'Bea Owner', ownerEmail: 'bea@birch.example', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'beaowner12345' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@birch.example', 'Gus GM', 'manager'); desk = await mk('desk@birch.example', 'Dot Desk', 'desk'); hk = await mk('maid@birch.example', 'Mo Maid', 'hk');
  D = (await call('GET', '/state')).json.config.bdate;
  folioId = (await okOp('walkIn', { last: 'Carder', first: 'Cy', depart: site.addDays(D, 1), type: 'NK', room: '102', rate: 8000, taxExempt: true })).id; await okOp('post', { res: folioId, kind: 'charge', code: 'RM', amount: 8000 });
  assert.equal(await bal(folioId), 8000);
});

await t('who may set up: manager and owner only; the desk may look at the terminal list; housekeeping may not', async () => {
  const T = [{ name: 'Front desk', ip: '127.0.0.1', port: mock.port }];
  assert.equal((await op('cardTermSave', { terminals: T }, { cookie: desk })).status, 403); assert.equal((await op('cardTermSave', { terminals: T }, { cookie: hk })).status, 403);
  for (const bad of [{ ip: '8.8.8.8' }, { ip: '192.168.1' }, { ip: '192.168.1.999' }, { port: 70000 }, { name: '' }, { version: 'x' }]) assert.equal((await op('cardTermSave', { terminals: [{ ...T[0], ...bad }] }, { cookie: gm })).status, 400, JSON.stringify(bad));
  assert.equal((await op('cardTermSave', { terminals: [T[0], { ...T[0] }] }, { cookie: gm })).status, 400, 'same name twice');
  const r = await okOp('cardTermSave', { terminals: T }, { cookie: gm }); term = r.terminals[0]; assert.equal(term.port, mock.port); assert.equal(term.version, '1.28');
  assert.equal((await get('/card/info', { cookie: desk })).terminals.length, 1); assert.equal((await call('GET', '/card/info', null, { cookie: hk })).status, 403);
  assert.equal((await call('GET', '/card/setup', null, { cookie: desk })).status, 403); assert.equal((await get('/card/setup', { cookie: gm })).helpers.length, 0);
  assert.equal((await op('cardTermSave', { terminals: [{ ...T[0], id: term.id, ip: '10.1.2.3' }] }, { cookie: gm })).status, 200); await okOp('cardTermSave', { terminals: [{ ...T[0], id: term.id }] }, { cookie: gm });
  assert.equal((await get('/card/info', { cookie: desk })).terminals[0].id, term.id, 'the id stays when a terminal is edited');
});

await t('no helper paired: a sale says so, nothing is sent, nothing is posted', async () => {
  const j0 = seenJobs.length, r = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folioId, amount: 8000 });
  assert.equal(r.tx.status, 'error'); assert.match(r.tx.msg, /Card Helper is not running/); assert.match(r.tx.msg, /Nothing was sent/); assert.equal(seenJobs.length, j0); assert.equal((await lines(folioId)).filter(l => l.amount < 0).length, 0);
  assert.equal((await get('/card/info')).helperOnline, false);
});

await t('pairing: wrong code, five wrong tries kill the code, expiry, one use only; only a manager makes the code', async () => {
  assert.equal((await op('cardPairNew', {}, { cookie: desk })).status, 403);
  let c = await okOp('cardPairNew', {}, { cookie: gm }); assert.match(c.code, /^[a-f0-9]{18}-\d{6}$/); assert.ok(c.expires > Date.now() + 9 * 60e3 && c.expires <= Date.now() + 10 * 60e3 + 1000); assert.ok(c.code.startsWith(hotel));
  const wrong = c.code.slice(0, 19) + (c.code.endsWith('0') ? '1' : '0') + c.code.slice(20).replace(/./g, '1').slice(0, 5); void wrong;
  const bad = c.code.slice(0, 19) + String((Number(c.code.slice(19)) + 1) % 1e6).padStart(6, '0');
  for (let i = 0; i < 5; i++) assert.equal(site.helper.pair(bad, 'PC').status, 404);
  assert.equal(site.helper.pair(c.code, 'PC').status, 404, 'five wrong tries killed the code');
  c = await okOp('cardPairNew', {}, { cookie: gm }); core().setKv('cardsecrets', { ...core().kv('cardsecrets'), pair: { ...core().kv('cardsecrets').pair, exp: Date.now() - 1 } });
  assert.equal(site.helper.pair(c.code, 'PC').status, 404, 'expired');
  c = await okOp('cardPairNew', {}, { cookie: gm }); assert.ok((await get('/card/setup', { cookie: gm })).pairing);
  const r = site.helper.pair(c.code, 'Front desk PC'); assert.equal(r.status, 200); helperToken = r.json.token; assert.match(helperToken, /^[a-f0-9]{18}\.[a-f0-9]{64}$/);
  assert.equal(site.helper.pair(c.code, 'Again').status, 404, 'one use only'); assert.equal((await get('/card/setup', { cookie: gm })).pairing, null);
  assert.ok(!JSON.stringify(core().kv('cardsecrets')).includes(helperToken.split('.')[1]), 'only a hash of the token is stored');
  assert.equal(site.helper.connect(helperToken.slice(0, -1) + (helperToken.endsWith('0') ? '1' : '0')), null, 'a wrong token is refused');
  helperConn = site.helper.connect(helperToken); assert.ok(helperConn); site.helper.send(helperConn, { t: 'hello', name: 'DESK-PC', v: '1.0.0' });
  const s = await get('/card/setup', { cookie: gm }); assert.equal(s.helpers.length, 1); assert.equal(s.helpers[0].online, true); assert.equal(s.helpers[0].name, 'DESK-PC'); assert.equal((await get('/card/info')).helperOnline, true);
});

await t('sale approved: one payment line with last 4, auth and terminal number, and NO card number anywhere', async () => {
  const ecr = await sale(5000), x = await waitFor(ecr, x => x.status !== 'waiting');
  assert.equal(x.status, 'approved', x.msg); assert.equal(x.approved, 5000); assert.equal(x.last4, '5103'); assert.ok(x.auth.startsWith('TAS')); assert.ok(x.txn); assert.equal(x.posted, true); assert.match(ecr, /^H[a-z0-9]{1,6}[a-z0-9]{6}$/); assert.ok(ecr.length <= 16);
  const pay = (await lines(folioId)).filter(l => l.amount < 0); assert.equal(pay.length, 1); const l = pay[0]; assert.equal(l.amount, -5000); assert.equal(l.code, 'VI'); assert.match(l.comment, /…5103/); assert.match(l.comment, new RegExp('auth ' + x.auth)); assert.match(l.comment, new RegExp('term #' + x.txn)); assert.match(l.comment, new RegExp(ecr));
  assert.equal(await bal(folioId), 3000);
  for (const dump of [JSON.stringify(x), JSON.stringify(await lines(folioId)), JSON.stringify(core().rows('SELECT * FROM cardtx')), JSON.stringify(core().rows('SELECT * FROM log')), JSON.stringify(core().rows('SELECT * FROM kv'))]) { assert.ok(!/41601234|track2|"pan"|cvv/i.test(dump), 'no card data'); }
  for (const c of core().rows('PRAGMA table_info(cardtx)')) assert.ok(!/pan|number|track|pin|cvv|expir/i.test(c.name.replace('txn', '')), 'no card-number column: ' + c.name);
  assert.deepEqual(site.jobs.filter(j => j.msg.ecr === ecr).length, 1);
  const sent = site.jobs.find(j => j.msg.ecr === ecr).msg; assert.equal(sent.op, 'sale'); assert.equal(sent.cents, 5000); assert.equal(sent.ip, '127.0.0.1'); assert.equal(sent.port, mock.port);
});

await t('declined and customer-cancelled post nothing; partial approval posts the approved part and shows what is still due', async () => {
  const n0 = (await lines(folioId)).length;
  let x = await waitFor(await sale(1013), x => x.status !== 'waiting'); assert.equal(x.status, 'declined'); assert.equal(x.posted, false);
  x = await waitFor(await sale(1066), x => x.status !== 'waiting'); assert.equal(x.status, 'cancelled');
  assert.equal((await lines(folioId)).length, n0);
  x = await waitFor(await sale(1051), x => x.status !== 'waiting'); assert.equal(x.status, 'partial'); assert.equal(x.approved, 525); assert.equal(x.due, 526); assert.equal(x.posted, true);
  const l = (await lines(folioId)).pop(); assert.equal(l.amount, -525); assert.equal(await bal(folioId), 3000 - 525);
});

await t('unknown (the terminal said "host receive error"): nothing is posted, a clear message; Not charged clears it', async () => {
  const n0 = (await lines(folioId)).length, x = await waitFor(await sale(1055), x => x.status !== 'waiting');
  assert.equal(x.status, 'unknown'); assert.match(x.msg, /terminal/i); assert.equal(x.posted, false); assert.equal((await lines(folioId)).length, n0);
  const c = await okOp('cardDismiss', { ecr: x.ecr }); assert.equal(c.tx.status, 'error'); assert.equal((await lines(folioId)).length, n0);
  assert.equal((await op('cardDismiss', { ecr: x.ecr })).status, 400, 'only an unknown request can be cleared');
});

await t('no answer at all: the request ends as unknown, posts nothing; "Look up this payment" finds the approval on the terminal and posts it once', async () => {
  helperMute = true; const n0 = (await lines(folioId)).length, ecr = await sale(1089);   // .89: the terminal approves and stores it but the answer never arrives
  await sleep(500); assert.equal((await tx(ecr)).status, 'waiting'); core().sql.exec('UPDATE cardtx SET deadline=? WHERE ecr=?', Date.now() - 1, ecr);
  let x = await tx(ecr); assert.equal(x.status, 'unknown'); assert.match(x.msg, /Check the terminal screen and the batch before trying again/); assert.equal((await lines(folioId)).length, n0);
  helperMute = false; const r = await okOp('cardLookup', { ecr }); assert.equal(r.tx.status, 'unknown');
  x = await waitFor(ecr, x => x.status !== 'unknown'); assert.equal(x.status, 'approved'); assert.equal(x.approved, 1089); assert.equal((await lines(folioId)).length, n0 + 1);
  await okOp('cardLookup', { ecr }).catch(() => {}); await sleep(100); assert.equal((await lines(folioId)).length, n0 + 1, 'posted only once');
  site.helper.send(helperConn, { t: 'result', ecr, op: 'sale', result: { status: 'approved', approvedCents: 1089, last4: '5103' } }); assert.equal((await lines(folioId)).length, n0 + 1, 'a repeated answer posts nothing');
  assert.equal((await op('cardLookup', { ecr })).status, 400, 'an approved payment is not looked up');
});

await t('no answer and nothing on the terminal (.88): unknown; a look-up that finds nothing keeps it unknown', async () => {
  while (runner.isBusy({ ip: '127.0.0.1', port: mock.port })) await sleep(50);   // the muted .89 request is still finishing inside the helper
  const n0 = (await lines(folioId)).length, x = await waitFor(await sale(1088), x => x.status !== 'waiting', 15000);
  assert.equal(x.status, 'unknown'); await okOp('cardLookup', { ecr: x.ecr }); await sleep(600); const y = await tx(x.ecr); assert.equal(y.status, 'unknown'); assert.match(y.msg, /no record/i); assert.equal((await lines(folioId)).length, n0);
});

await t('one request at a time per terminal; a second terminal works at the same time; Cancel (A14) ends a wait', async () => {
  const slow = await startMock({ port: mock.port + 1, delayMs: 3000 });
  try {
    const t2 = (await okOp('cardTermSave', { terminals: [{ id: term.id, name: 'Front desk', ip: '127.0.0.1', port: mock.port }, { name: 'Back desk', ip: '127.0.0.1', port: slow.port }] }, { cookie: gm })).terminals[1];
    const a = await okOp('cardStart', { term: t2.id, via: 'helper', kind: 'sale', res: folioId, amount: 2000 }); assert.equal(a.tx.status, 'waiting');
    const busy = await op('cardStart', { term: t2.id, via: 'helper', kind: 'sale', res: folioId, amount: 100 }); assert.equal(busy.status, 409); assert.match(busy.json.error, /busy/);
    const other = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folioId, amount: 1500 }); await waitFor(other.tx.ecr, x => x.status === 'approved');
    await sleep(200); const t0 = Date.now(); await okOp('cardCancel', { ecr: a.tx.ecr }); const x = await waitFor(a.tx.ecr, x => x.status !== 'waiting', 6000);
    assert.equal(x.status, 'cancelled'); assert.ok(Date.now() - t0 < 2500); assert.ok(slow.state.log.some(q => q.cmd === 'A14'));
    assert.equal((await okOp('cardStart', { term: t2.id, via: 'helper', kind: 'sale', res: folioId, amount: 100 })).tx.status, 'waiting', 'free again');
    await waitFor((await get('/card/list?res=' + folioId)).payments[0].ecr, () => true); await sleep(3300);
  } finally { await slow.close(); await okOp('cardTermSave', { terminals: [{ id: term.id, name: 'Front desk', ip: '127.0.0.1', port: mock.port }] }, { cookie: gm }); }
});

await t('the same idempotency key never starts a second request', async () => {
  const j0 = seenJobs.length, a = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folioId, amount: 700, key: 'click-1' }), b = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folioId, amount: 700, key: 'click-1' });
  assert.equal(a.tx.ecr, b.tx.ecr); assert.equal(b.again, true); await waitFor(a.tx.ecr, x => x.status !== 'waiting'); assert.equal(seenJobs.length, j0 + 1); assert.equal(core().rows("SELECT * FROM cardtx WHERE idem='click-1'").length, 1);
});

await t('void (same day) and refund (manager only): reverse lines, limits, one void', async () => {
  const pay = async c => { const x = await waitFor(await sale(c), x => x.status !== 'waiting'); assert.equal(x.status, 'approved'); return x; };
  const a = await pay(3000); let b0 = await bal(folioId);
  assert.equal((await op('cardStart', { term: term.id, via: 'helper', kind: 'refund', res: folioId, orig: a.ecr, amount: 500 }, { cookie: desk })).status, 403, 'the desk cannot refund');
  assert.equal((await op('cardStart', { term: term.id, via: 'helper', kind: 'refund', res: folioId, orig: a.ecr, amount: 9999 }, { cookie: gm })).status, 400, 'more than the payment');
  assert.equal((await op('cardStart', { term: term.id, via: 'helper', kind: 'refund', res: folioId, orig: 'NOPE', amount: 100 }, { cookie: gm })).status, 400, 'not a payment of this folio');
  const r = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'refund', res: folioId, orig: a.ecr, amount: 1000 }, { cookie: gm }); const rx = await waitFor(r.tx.ecr, x => x.status !== 'waiting'); assert.equal(rx.status, 'approved', rx.msg);
  let l = (await lines(folioId)).pop(); assert.equal(l.amount, 1000); assert.match(l.comment, /^REFUND /); assert.equal(await bal(folioId), b0 + 1000);
  assert.equal((await op('cardStart', { term: term.id, via: 'helper', kind: 'refund', res: folioId, orig: a.ecr, amount: 2500 }, { cookie: gm })).status, 400, 'only 20.00 is left');
  assert.equal((await op('cardStart', { term: term.id, via: 'helper', kind: 'void', res: folioId, orig: a.ecr }, { cookie: desk })).status, 400, 'a refunded payment cannot be voided');
  const b = await pay(2000); b0 = await bal(folioId);
  const v = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'void', res: folioId, orig: b.ecr }, { cookie: desk }); const vx = await waitFor(v.tx.ecr, x => x.status !== 'waiting'); assert.equal(vx.status, 'approved', vx.msg);
  l = (await lines(folioId)).pop(); assert.equal(l.amount, 2000); assert.match(l.comment, /^VOID /); assert.equal(await bal(folioId), b0 + 2000);
  assert.equal(seenJobs.find(j => j.ecr === v.tx.ecr).tranNo, b.txn, 'the terminal transaction number goes with the void');
  assert.equal((await op('cardStart', { term: term.id, via: 'helper', kind: 'void', res: folioId, orig: b.ecr }, { cookie: desk })).status, 400, 'only one void');
  const list = (await get('/card/list?res=' + folioId)).payments; assert.ok(list.find(p => p.ecr === b.ecr).voided); assert.equal(list.find(p => p.ecr === a.ecr).left, 2000);
  const c = await pay(1200); core().sql.exec("UPDATE cardtx SET bdate='2000-01-01' WHERE ecr=?", c.ecr);
  assert.equal((await op('cardStart', { term: term.id, via: 'helper', kind: 'void', res: folioId, orig: c.ecr }, { cookie: desk })).status, 400, 'a void is for the same day only'); assert.ok(!(await get('/card/list?res=' + folioId)).payments.find(p => p.ecr === c.ecr).canVoid);
});

await t('the Android app route: the app runs the terminal, the page reports the answer; extra fields are dropped; bad answers post nothing', async () => {
  const n0 = (await lines(folioId)).length, j0 = seenJobs.length;
  const s = await okOp('cardStart', { term: term.id, via: 'app', kind: 'sale', res: folioId, amount: 4000 }); assert.equal(s.send.op, 'sale'); assert.equal(s.send.ip, '127.0.0.1'); assert.equal(s.send.cents, 4000); assert.equal(s.send.ecr, s.tx.ecr); assert.equal(seenJobs.length, j0, 'nothing goes to the helper');
  const dirty = { status: 'approved', approvedCents: 4000, brand: 'VISA', last4: '4160123412345103', entry: 'CHIP', authCode: 'ABC123', tranNo: '77', pan: '4160123412345103', track2: '4160123412345103=2512', pin: '1234', raw: { MASKED_PAN: '4160123412345103' } };
  const x = (await okOp('cardResult', { ecr: s.tx.ecr, result: dirty })).tx; assert.equal(x.status, 'approved'); assert.equal(x.last4, '5103'); assert.equal((await lines(folioId)).length, n0 + 1);
  // clock numbers and the made-up payment id can contain "1234" by chance (a publish failed on that, Dec 16 2026), so they are blanked first; every other saved field is checked
  const noClock = r => ({ ...r, ecr: '', idem: '', started: 0, done: 0, deadline: 0, at: 0, posted: 0, line: 0, res: 0, id: 0 });
  assert.ok(!/4160123412345103|track|1234/.test(JSON.stringify(core().rows('SELECT * FROM cardtx').map(noClock)) + JSON.stringify(noClock((await lines(folioId)).pop()))));
  assert.equal((await okOp('cardResult', { ecr: s.tx.ecr, result: dirty })).tx.status, 'approved'); assert.equal((await lines(folioId)).length, n0 + 1, 'twice posts once');
  const h = await sale(100); assert.equal((await op('cardResult', { ecr: h, result: { status: 'approved', approvedCents: 100 } })).status, 400, 'a helper request cannot be answered from the page'); await waitFor(h, x => x.status !== 'waiting');
  const g = await okOp('cardStart', { term: term.id, via: 'app', kind: 'sale', res: folioId, amount: 900 }); assert.equal((await okOp('cardResult', { ecr: g.tx.ecr, result: { status: 'maybe' } })).tx.status, 'unknown');
  const z = await okOp('cardStart', { term: term.id, via: 'app', kind: 'sale', res: folioId, amount: 800 }); assert.equal((await okOp('cardResult', { ecr: z.tx.ecr, result: { status: 'approved', approvedCents: 0 } })).tx.status, 'unknown');
  const k = await okOp('cardStart', { term: term.id, via: 'app', kind: 'sale', res: folioId, amount: 600 }); assert.equal((await okOp('cardResult', { ecr: k.tx.ecr, result: { status: 'approved', approvedCents: 9999, last4: '1111' } })).tx.approved, 600, 'never more than asked');
  assert.equal((await lines(folioId)).length, n0 + 2 + 1 /* the 1.00 helper sale */);
  const c = await okOp('cardStart', { term: term.id, via: 'app', kind: 'sale', res: folioId, amount: 300 }); assert.equal((await okOp('cardCancel', { ecr: c.tx.ecr })).send.op, 'cancel'); assert.equal((await okOp('cardResult', { ecr: c.tx.ecr, result: { status: 'cancelled' } })).tx.status, 'cancelled');
});

await t('test connection and close batch: managers only, answered like a payment but never posted', async () => {
  assert.equal((await op('cardStart', { term: term.id, via: 'helper', kind: 'test' }, { cookie: desk })).status, 403); assert.equal((await op('cardStart', { term: term.id, via: 'helper', kind: 'batch' }, { cookie: desk })).status, 403);
  const n0 = (await lines(folioId)).length;
  let x = await waitFor((await okOp('cardStart', { term: term.id, via: 'helper', kind: 'test' }, { cookie: gm })).tx.ecr, x => x.status !== 'waiting'); assert.equal(x.status, 'ok', x.msg);
  x = await waitFor((await okOp('cardStart', { term: term.id, via: 'helper', kind: 'batch' }, { cookie: gm })).tx.ecr, x => x.status !== 'waiting'); assert.equal(x.status, 'ok', x.msg);
  assert.equal((await lines(folioId)).length, n0); assert.equal((await get('/card/setup', { cookie: gm })).recent.length, 2);
});

await t('the cashier-shift rule applies to card payments too', async () => {
  await okOp('configSave', { config: { requireShift: true } }); const r = await op('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folioId, amount: 100 }, { cookie: desk });
  assert.equal(r.status, 400); assert.match(r.json.error, /shift/i); await okOp('configSave', { config: { requireShift: false } });
});

await t('the hotel\'s card fee (3%): added like on Post Payment, posted as its own line with no tax; off for a debit card; back with a void, by its share with a refund', async () => {
  await okOp('configSave', { config: { payFeePct: 3 } });
  const g = (await okOp('walkIn', { last: 'Fee', first: 'Fay', depart: site.addDays(D, 1), type: 'NK', room: '104', rate: 8000, taxExempt: true })).id; await okOp('post', { res: g, kind: 'charge', code: 'RM', amount: 30000 });
  const run = async (a, opt) => { const r = await okOp('cardStart', { term: term.id, via: 'helper', res: g, ...a }, opt); return waitFor(r.tx.ecr, x => x.status !== 'waiting'); };
  const b0 = await bal(g), tail = async k => (await lines(g)).slice(-k);
  assert.equal((await get('/card/info')).feePct, 3);
  let x = await run({ kind: 'sale', amount: 10000, cardFee: true }); assert.equal(x.status, 'approved', x.msg); assert.equal(x.amount, 10300, 'the card is charged the amount plus the fee'); assert.equal(x.approved, 10300); assert.equal(x.fee, 300);
  assert.equal(site.jobs.find(j => j.msg.ecr === x.ecr).msg.cents, 10300);
  let L = await tail(2); assert.equal(L[0].code, 'CCF'); assert.equal(L[0].amount, 300); assert.match(L[0].comment, /Card fee 3% on \$100\.00 paid by .*…5103/); assert.equal(L[1].amount, -10300); assert.equal(await bal(g), b0 - 10000, 'the folio goes down by what the guest owed');
  const by = await okOp('post', { res: g, kind: 'payment', code: 'VI', amount: 3333, cardFee: true }); const hand = by.fee;   // the same fee as typing it by hand, to the cent
  const y = await run({ kind: 'sale', amount: 3333, cardFee: true }); assert.equal(y.fee, hand); assert.equal(y.amount, 3333 + hand);
  const z = await run({ kind: 'sale', amount: 500 }); assert.equal(z.fee, 0); assert.equal((await tail(2)).filter(l => l.code === 'CCF').length, 0, 'fee box unticked: no fee');
  // void: the whole payment and its whole fee
  let b = await bal(g); x = await run({ kind: 'void', orig: y.ecr }); assert.equal(x.status, 'approved', x.msg); assert.equal(await bal(g), b + 3333); L = await tail(2); assert.equal(L[0].code, 'CCF'); assert.equal(L[0].amount, -hand); assert.equal(L[1].amount, 3333 + hand);
  // refund in two parts: the fee shares add up to the whole fee, and the folio is back where it was before that payment
  const pay = (await get('/card/list?res=' + g)).payments.find(p => p.amount === 10300); b = await bal(g);
  x = await run({ kind: 'refund', orig: pay.ecr, amount: 3300 }, { cookie: gm }); assert.equal(x.status, 'approved', x.msg); assert.equal(x.fee, 96);
  x = await run({ kind: 'refund', orig: pay.ecr, amount: 7000 }, { cookie: gm }); assert.equal(x.fee, 204); assert.equal(await bal(g), b + 10000);
  assert.equal((await lines(g)).filter(l => l.par === 'CCF').length, 0, 'no tax on the fee');
  // a hotel without a card fee never adds one, even when a page asks
  await okOp('configSave', { config: { payFeePct: 0 } }); x = await run({ kind: 'sale', amount: 700, cardFee: true }); assert.equal(x.amount, 700); assert.equal(x.fee, 0); await okOp('configSave', { config: { payFeePct: 3 } });
});

await t('card fee when only part is approved: that part holds its share, and the rest is told without a fee', async () => {
  const g = (await okOp('walkIn', { last: 'Part', first: 'Pat', depart: site.addDays(D, 1), type: 'NK', room: '105', rate: 8000, taxExempt: true })).id; await okOp('post', { res: g, kind: 'charge', code: 'RM', amount: 20000 }); const b0 = await bal(g);
  const real = site.onJob; site.onJob = async (h, hid, m) => { site.helper.send(helperConn, { t: 'result', ecr: m.ecr, op: m.op, result: { status: 'partial', approvedCents: 5150, brand: 'VISA', last4: '5103', authCode: 'P1', tranNo: '900' } }); };
  const r = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: g, amount: 10000, cardFee: true }), x = await waitFor(r.tx.ecr, x => x.status !== 'waiting'); site.onJob = real;
  assert.equal(x.status, 'partial'); assert.equal(x.fee, 150); assert.equal(x.due, 5000, '50.00 of the 100.00 is still due'); assert.equal(await bal(g), b0 - 5000);
});

await t('a terminal that adds a fee or a tip of its own: only what was asked is posted, with a loud warning for the desk and the bell', async () => {
  const g = (await okOp('walkIn', { last: 'Extra', first: 'Eve', depart: site.addDays(D, 1), type: 'NK', room: '106', rate: 8000, taxExempt: true })).id; await okOp('post', { res: g, kind: 'charge', code: 'RM', amount: 20000 });
  const m2 = await startMock({ port: 34600 + Math.floor(Math.random() * 300), delayMs: 40, surchargePct: 4 }); await okOp('cardTermSave', { terminals: [{ id: term.id, name: 'Front desk', ip: '127.0.0.1', port: m2.port }] }, { cookie: gm });
  let r = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: g, amount: 10000, cardFee: true }), x = await waitFor(r.tx.ecr, x => x.status !== 'waiting');
  assert.equal(x.status, 'approved'); assert.equal(x.approved, 10300); assert.match(x.msg, /^CHECK THE RECEIPT: the terminal charged the guest \$4\.12 more/); assert.equal((await lines(g)).slice(-1)[0].amount, -10300);
  await m2.close(); await okOp('cardTermSave', { terminals: [{ id: term.id, name: 'Front desk', ip: '127.0.0.1', port: mock.port }] }, { cookie: gm });
  const real = site.onJob; site.onJob = async (h, hid, m) => { site.helper.send(helperConn, { t: 'result', ecr: m.ecr, op: m.op, result: { status: 'approved', approvedCents: m.cents + 200, brand: 'VISA', last4: '5103', authCode: 'T1', tranNo: '901' } }); };   // a 2.00 tip
  r = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: g, amount: 1000 }); x = await waitFor(r.tx.ecr, x => x.status !== 'waiting'); site.onJob = real;
  assert.equal(x.approved, 1000); assert.match(x.msg, /\$2\.00 more/);
});

await t('a hotel from before the card fee: the new column is added and its old payments still void', async () => {
  const cols = core().rows('PRAGMA table_info(cardtx)').map(c => c.name); assert.ok(cols.includes('fee')); const src = fs.readFileSync(path.join(repo, 'cloud/src/hotel-core.js'), 'utf8'); assert.match(src, /addCol\('cardtx', CARD\.ADDED\)/);
  const x = await waitFor(await sale(150), x => x.status !== 'waiting'); core().sql.exec('UPDATE cardtx SET fee=NULL WHERE ecr=?', x.ecr);   // an old row
  const v = await waitFor((await okOp('cardStart', { term: term.id, via: 'helper', kind: 'void', res: folioId, orig: x.ecr })).tx.ecr, y => y.status !== 'waiting'); assert.equal(v.status, 'approved', v.msg); assert.equal(v.fee, 0);
});

await t('unpair: the helper is removed, cannot reconnect, terminals forget it; the secrets stay out of backups', async () => {
  const id = (await get('/card/setup', { cookie: gm })).helpers[0].id; assert.equal((await op('cardUnpair', { id }, { cookie: desk })).status, 403);
  await okOp('cardTermSave', { terminals: [{ id: term.id, name: 'Front desk', ip: '127.0.0.1', port: mock.port, helper: id }] }, { cookie: gm });
  await okOp('cardUnpair', { id }, { cookie: gm }); assert.equal(site.helper.connect(helperToken), null); assert.equal((await get('/card/setup', { cookie: gm })).helpers.length, 0); assert.equal((await get('/card/info')).helperOnline, false);
  assert.equal((await get('/card/info')).terminals[0].helper, ''); assert.equal((await op('cardUnpair', { id }, { cookie: gm })).status, 404);
  const BK = await import(path.join(repo, 'cloud/src/hotel-backup.js')); assert.ok(BK.SECRET_KV.includes('cardsecrets')); assert.ok(BK.TABLES.includes('cardtx'));
  const r = await okOp('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folioId, amount: 100 }); assert.equal(r.tx.status, 'error', 'no helper any more');
});

await mock.close(); export const count = n; console.log('\ncard: ' + n + ' passed');
