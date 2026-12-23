// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/payee-lookup.test.mjs
// Ledger Desk "Look up payees": the website routes (cloud/src/payee-lookup.js) with the REAL Mac program and a pretend search site and model
// (payee-fake.mjs). No internet, no AI. Made-up people, companies and payees only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import { startPayeeMac } from './payee-fake.mjs';
import { LIMITS } from '../src/payee-lookup.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
const MINE = 'c-aaaaaaaaaaaaaaaa.json', ERIN = 'c-bbbbbbbbbbbbbbbb.json', VIEW = 'c-cccccccccccccccc.json';
const CATS = ['Software', 'Utilities', 'Repairs'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let h, L, boss, erin, mac;

class B {
  constructor() { this.jar = ''; }
  async call(method, p, body) {
    const r = await fetch(h.url + p, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(this.jar ? { cookie: this.jar } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.getSetCookie(); if (sc.length) this.jar = sc.map(c => c.split(';')[0]).join('; ');
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async signIn(u) { assert.equal((await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) })).status, 200); return this; }
}
async function makeUser(username, extra) { const nv = await V.newVault(PW), u = { username, name: username, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); }
const company = (file, owner, members) => L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', file, owner, JSON.stringify({ owner, members }));
const items = (...names) => names.map((name, i) => ({ k: 'k' + i, name, dir: 'out' }));
const body = (file, list, more) => ({ file, items: list, categories: CATS, company: 'Maple Test Lodge LLC', ...more });
async function finish(who, id) {
  let got = [], last;
  for (const t0 = Date.now(); Date.now() - t0 < 30000;) {
    last = await who.call('GET', '/api/ai/lookup-payees?id=' + id + '&from=' + got.length);
    assert.equal(last.status, 200, JSON.stringify(last.data));
    got = got.concat(last.data.items); assert.equal(last.data.next, got.length);
    if (last.data.done >= last.data.total || last.data.error) return { got, last: last.data };
    await sleep(60);
  }
  assert.fail('never done: ' + JSON.stringify(last.data));
}
const byK = got => Object.fromEntries(got.map(x => [x.k, x]));

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('boss', { admin: true, name: 'Zed Sampleperson' }); await makeUser('erin', { apps: { books: true } });
  company(MINE, 'boss', {}); company(ERIN, 'erin', {}); company(VIEW, 'erin', { boss: { role: 'view', key: 'x' } });
  boss = await new B().signIn('boss'); erin = await new B().signIn('erin');
});
after(() => { if (mac) mac.close(); h.close(); });

test('Mac not there: said plainly, and the page is told to hide the button', async () => {
  let r = await boss.call('GET', '/api/ai/lookup-payees?file=' + MINE);
  assert.deepEqual([r.data.payeeLookup, r.data.ai, r.data.lookup, r.data.canEdit, r.data.running], [false, null, null, true, null]);
  assert.match(r.data.why, /Mac is not connected/);
  assert.equal((await boss.call('GET', '/api/ai/status')).data.payeeLookup, false);
  await boss.call('POST', '/api/me/ai-use', { file: MINE, on: true }); await boss.call('POST', '/api/me/ai-use', { file: MINE, lookup: true });
  r = await boss.call('POST', '/api/ai/lookup-payees', body(MINE, items('ALLBRIDGE')));
  assert.equal(r.status, 503); assert.equal(r.data.off, true);
  const key = (await boss.call('POST', '/api/studio/key', {})).data.key;
  mac = await startPayeeMac(h, key, { answers: {
    'ALLBRIDGE': { category: 'Software', what: 'Hotel software.', confidence: 'high' }, 'NOWHERE TOOLS': null,
    'ODD TOOLS': { category: 'Owner Draw', confidence: 'high' } } });
  r = await boss.call('GET', '/api/ai/lookup-payees?file=' + MINE); assert.equal(r.data.payeeLookup, true);
  assert.equal((await boss.call('GET', '/api/ai/status')).data.payeeLookup, true);
});

test('two separate yeses, per person per company, off until given', async () => {
  let r = await erin.call('POST', '/api/ai/lookup-payees', body(ERIN, items('ALLBRIDGE')));
  assert.deepEqual([r.status, r.data.aiOff], [403, true]);
  await erin.call('POST', '/api/me/ai-use', { file: ERIN, on: true });
  r = await erin.call('POST', '/api/ai/lookup-payees', body(ERIN, items('ALLBRIDGE')));
  assert.deepEqual([r.status, r.data.lookupOff], [403, true]);
  r = await erin.call('POST', '/api/me/ai-use', { file: ERIN, lookup: true });
  assert.deepEqual([r.data.use, r.data.lookup], [true, true], 'saying yes to the search does not change the AI yes');
  r = await erin.call('POST', '/api/me/ai-use', { file: ERIN, on: true }); assert.equal(r.data.lookup, true);
  assert.equal((await boss.call('POST', '/api/ai/lookup-payees', body(ERIN, items('ALLBRIDGE')))).status, 403, 'no access');
  await boss.call('POST', '/api/me/ai-use', { file: VIEW, on: true }); await boss.call('POST', '/api/me/ai-use', { file: VIEW, lookup: true });
  r = await boss.call('POST', '/api/ai/lookup-payees', body(VIEW, items('ALLBRIDGE')));
  assert.equal(r.status, 403); assert.match(r.data.error, /only look/);
  assert.equal(mac.searched.length, 0, 'nothing was searched');
});

test('only cleaned names are searched; what cannot be searched is listed with the reason; nothing is logged or kept', async () => {
  const list = items('POS PURCHASE 0412 ALLBRIDGE 812-555-0142', 'NOWHERE TOOLS', 'ODD TOOLS', 'CHECK #1042', 'ZELLE TO ROWAN FAKEMAN', 'ROWAN FAKEMAN', 'IRS USATAXPYMT 270123456',
    'ONLINE TRANSFER TO CHK ...4821', 'SAMPLEPERSON SUPPLY LLC', 'MAPLE TEST LODGE', 'ALLBRIDGE ACCT 99887766');
  list.push({ ...list[0] });   // the same group twice
  let r = await boss.call('POST', '/api/ai/lookup-payees', body(MINE, list, { notes: 'Software is for the front desk.' }));
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.total, 11);
  const { got, last } = await finish(boss, r.data.id);
  assert.equal(got.length, 11); assert.deepEqual([last.done, last.total, last.error], [11, 11, undefined]);
  const x = byK(got);
  assert.deepEqual(x.k0, { k: 'k0', state: 'found', what: 'Hotel software.', category: 'Software', conf: 'high', why: 'from the search', link: { title: 'ALLBRIDGE - official site', url: 'https://allbridge.example/' } });
  assert.deepEqual([x.k10.category, x.k10.state], ['Software', 'found']);
  assert.deepEqual([x.k1.state, x.k1.category, x.k1.link], ['none', null, null]); assert.match(x.k1.why, /found nothing/);
  assert.deepEqual([x.k2.state, x.k2.category, x.k2.conf], ['unsure', null, 'low'], 'a category that is not in the books is never passed on');
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9].map(i => x['k' + i].skip), ['check', 'p2p', 'person', 'tax', 'transfer', 'own', 'own']);
  assert.match(x.k6.why, /Which tax/);
  assert.deepEqual([...new Set(mac.searched)].sort(), ['ALLBRIDGE company', 'NOWHERE TOOLS company', 'ODD TOOLS company']);
  assert.equal(mac.searched.filter(q => q === 'ALLBRIDGE company').length, 1, 'the same name is searched once');
  const out = JSON.stringify([mac.searched, mac.asked]);
  assert.ok(!/fakeman|sampleperson|maple|\d{6}|4821|1042/i.test(out), 'no person, company or account number left the website');
  assert.match(mac.asked[0].messages[0].content, /Software is for the front desk/);
  const logs = JSON.stringify(L.rows('SELECT line FROM log')) + mac.log();
  assert.ok(!/allbridge|nowhere|fakeman/i.test(logs), 'no names in any log');
  assert.match(logs, /4 searched, 7 not searched/);
  assert.equal((await erin.call('GET', '/api/ai/lookup-payees?id=' + r.data.id)).status, 410, 'somebody else cannot read it');
});

test('progress, one running job each, two people, stop', async () => {
  mac.hold(); mac.searched.length = 0;
  let r = await boss.call('POST', '/api/ai/lookup-payees', body(MINE, items('ALPHA TOOLS', 'BRAVO TOOLS', 'CHECK #7')));
  const a = r.data.id;
  r = await boss.call('POST', '/api/ai/lookup-payees', body(MINE, items('DELTA TOOLS')));
  assert.deepEqual([r.status, r.data.busy, r.data.id], [409, true, a]);
  assert.equal((await boss.call('GET', '/api/ai/lookup-payees?file=' + MINE)).data.running.id, a, 'a reloaded page can pick it up again');
  const b = (await erin.call('POST', '/api/ai/lookup-payees', body(ERIN, items('ECHO TOOLS')))).data.id;
  await sleep(500);
  r = await boss.call('GET', '/api/ai/lookup-payees?id=' + a);
  assert.deepEqual([r.data.done, r.data.total, r.data.now], [1, 3, { k: 'k0', step: 'think' }]);
  assert.deepEqual(r.data.items.map(i => i.skip), ['check']);
  r = await erin.call('GET', '/api/ai/lookup-payees?id=' + b);
  assert.match(r.data.note, /another look-up/);
  await erin.call('POST', '/api/ai/lookup-payees/stop', { id: a });   // not hers
  assert.equal((await boss.call('POST', '/api/ai/lookup-payees/stop', { id: a })).status, 200);
  r = await boss.call('GET', '/api/ai/lookup-payees?id=' + a + '&from=1');
  assert.deepEqual([r.data.done, r.data.stopped, r.data.items, r.data.error], [1, true, [], 'The look-up was stopped.']);
  mac.letGo();
  assert.equal((await finish(erin, b)).got[0].state, 'found');
  assert.ok(!mac.searched.includes('BRAVO TOOLS company'), 'stopped: the rest is not searched');
});

test('taking the yes back stops it', async () => {
  mac.hold();
  const id = (await erin.call('POST', '/api/ai/lookup-payees', body(ERIN, items('FOXTROT TOOLS')))).data.id;
  await erin.call('POST', '/api/me/ai-use', { file: ERIN, lookup: false });
  const r = await erin.call('GET', '/api/ai/lookup-payees?id=' + id);
  assert.deepEqual([r.status, r.data.lookupOff], [403, true]);
  mac.letGo();
  await erin.call('POST', '/api/me/ai-use', { file: ERIN, lookup: true });
});

test('300 names, too many, and the daily limit', async () => {
  const names = n => Array.from({ length: n }, (_, i) => ({ k: 'p' + i, name: 'WIDGET ' + String(i).split('').map(c => 'ABCDEFGHIJ'[c]).join('') + ' TOOLS', dir: 'out' }));
  let r = await boss.call('POST', '/api/ai/lookup-payees', body(MINE, names(301)));
  assert.equal(r.status, 413);
  r = await boss.call('POST', '/api/ai/lookup-payees', body(MINE, names(300)));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const { got, last } = await finish(boss, r.data.id);
  assert.equal(last.done, 300);
  assert.equal(new Set(got.map(x => x.k)).size, 300);
  const was = LIMITS.perDay; LIMITS.perDay = 10;
  r = await boss.call('POST', '/api/ai/lookup-payees', body(MINE, names(5))); assert.equal(r.status, 429);
  LIMITS.perDay = was;
});

test('the search site refuses: said, not guessed', async () => {
  mac.answers['GOLF TOOLS'] = 'refuse';
  const r = await boss.call('POST', '/api/ai/lookup-payees', body(MINE, items('GOLF TOOLS', 'HOTEL TOOLS')));
  const { got } = await finish(boss, r.data.id);
  assert.deepEqual(got.map(x => [x.state, x.category, x.skip]), [['none', null, 'refused'], ['none', null, 'refused']]);
});

test('the Mac restarts in the middle: the page is told the job is gone', async () => {
  mac.hold();
  const id = (await boss.call('POST', '/api/ai/lookup-payees', body(MINE, items('INDIA TOOLS')))).data.id;
  await mac.stop(); mac.letGo(); mac.start(); await mac.ready();
  const r = await boss.call('GET', '/api/ai/lookup-payees?id=' + id);
  assert.deepEqual([r.status, r.data.gone], [410, true]);
});
