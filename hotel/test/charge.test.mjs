// Hotel Desk: tests for posting a charge with "the amount already includes tax" and the no-tax "Deposit Kept" charge (Dec 2026).
// Runs by itself:  node --no-warnings hotel/test/charge.test.mjs "$PWD"      Every name here is made up.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo);
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const r = await site.handle({ method, path: p, query: opt.query || {}, body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (opt.keep) r.token = tokOf(r); return r; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const okOp = async (name, a) => (await ok('/op', { op: name, a })).json;
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let hotel, core, id, cfg;
const lines = () => core.rows('SELECT code, amount, par, comment FROM lines WHERE res=? ORDER BY id', id), bal = () => core.balance(id);

await t('setup: a hotel and a guest in house', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); const master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Charge Inn', ownerName: 'Olga Owner', ownerEmail: 'olga@charge.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  cookie = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'olgaowner123' }, { keep: true })).token;
  cfg = (await call('GET', '/state')).json.config; core = site.coreOf(hotel); const D = cfg.bdate;
  id = (await okOp('resSave', { last: 'Sample', first: 'Sam', arrive: D, depart: site.addDays(D, 1), type: 'NK', room: '102', rate: 8000 })).id; await okOp('roomCond', { rooms: ['102'], cond: 'R' }); await okOp('checkIn', { id, dirtyOk: true });
});

await t('"Deposit Kept (no tax)" is a charge every hotel has: exactly the amount typed, no tax lines', async () => {
  const k = cfg.codes.find(x => x.code === 'DEPK'); assert.ok(k, 'a new hotel has it'); assert.deepEqual(k.tax, []); assert.equal(k.type, 'MISC');
  await okOp('post', { res: id, kind: 'charge', code: 'DEPK', amount: 5000, comment: 'not collected' }); assert.deepEqual(lines().map(l => [l.code, l.amount]), [['DEPK', 5000]]); assert.equal(bal(), 5000);
  // a hotel made before this change gets the charge once; one that already has a "deposit" charge, or removed it later, is left alone
  const c = core.kv('config'); c.codes = c.codes.filter(x => x.code !== 'DEPK'); core.setKv('config', c); core.sql.exec("DELETE FROM kv WHERE k='depCode'"); core.addDepositCode(); assert.ok(core.kv('config').codes.some(x => x.code === 'DEPK'));
  const c2 = core.kv('config'); c2.codes = c2.codes.filter(x => x.code !== 'DEPK'); core.setKv('config', c2); core.addDepositCode(); assert.ok(!core.kv('config').codes.some(x => x.code === 'DEPK'), 'only once');
  c2.codes.push({ code: 'SECD', name: 'Security deposit forfeited', type: 'MISC', tax: [] }); core.setKv('config', c2); core.sql.exec("DELETE FROM kv WHERE k='depCode'"); core.addDepositCode(); assert.ok(!core.kv('config').codes.some(x => x.code === 'DEPK'));
});

await t('"the amount already includes tax": the pre-tax amount is worked out so the folio grows by exactly what was typed', async () => {
  const k = cfg.codes.find(x => x.code === 'PET'); assert.ok(k.tax.length >= 2, 'the pet charge is taxed');
  for (const total of [2500, 10000, 11024, 1999, 33333, 7, 100]) {
    const b0 = bal(), n0 = lines().length; await okOp('post', { res: id, kind: 'charge', code: 'PET', amount: total, inclTax: true }); const added = lines().slice(n0), grew = bal() - b0;
    assert.equal(grew, total, total + ': the folio grew by ' + grew); assert.equal(added[0].code, 'PET'); assert.ok(added[0].amount <= total); assert.ok(added.slice(1).every(l => l.par === 'PET'));
  }
  const b0 = bal(); await okOp('post', { res: id, kind: 'charge', code: 'PET', amount: 10000 }); assert.ok(bal() - b0 > 10000, 'without the tick the tax goes on top, as before');
  const b1 = bal(); await okOp('post', { res: id, kind: 'charge', code: 'DAMG', amount: 4000, inclTax: true }); assert.equal(bal() - b1, 4000, 'a charge with no tax stays as typed');
  const b2 = bal(), pay = cfg.codes.find(x => x.type === 'CASH').code; await okOp('post', { res: id, kind: 'payment', code: pay, amount: 3000, inclTax: true }); assert.equal(bal() - b2, -3000, 'a payment is never changed');
});

await t('pet fees and recurring charges get sales tax AND the room (innkeeper\'s) taxes (owner, Dec 7)', async () => {
  const rmTax = cfg.codes.find(x => x.code === 'RM').tax; assert.ok(rmTax.length >= 2, 'the room is taxed');
  // a hotel whose pet charge had fewer taxes gets the room taxes added, once
  const c = core.kv('config'); c.codes.find(x => x.code === 'PET').tax = []; c.codes.find(x => x.code === 'MS').tax = rmTax.slice(0, 1); core.setKv('config', c); core.sql.exec("DELETE FROM kv WHERE k='petTax'");
  core.petRoomTax(); assert.deepEqual([...core.kv('config').codes.find(x => x.code === 'PET').tax].sort(), [...rmTax].sort());
  // a recurring charge on a code with only one tax: the night audit adds every room tax
  await okOp('recurAdd', { id, code: 'MS', amount: 2000, comment: 'Parking', from: cfg.bdate, to: '' });
  await okOp('recurAdd', { id, code: 'DAMG', amount: 1000, comment: 'Daily fee', from: cfg.bdate, to: '' });
  const n0 = lines().length; await okOp('nightAudit', { date: cfg.bdate }); const added = lines().slice(n0);
  for (const [code, amt] of [['MS', 2000], ['DAMG', 1000]]) {
    const i = added.findIndex(l => l.code === code && /^Recurring/.test(l.comment)); assert.ok(i >= 0, code + ' posted');
    const tx = []; for (let j = i + 1; j < added.length && added[j].par === code; j++) tx.push(added[j].code);
    assert.deepEqual(tx.sort(), [...rmTax].sort(), code + ': ' + tx.join(','));
  }
});

console.log('\ncharge: ' + n + ' passed'); export const count = n;
