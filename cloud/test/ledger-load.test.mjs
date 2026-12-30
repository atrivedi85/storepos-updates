// "How busy is the AI computer?" in Ledger Desk, website side (cloud/src/ledger-load.js, GET /api/ai/load). Dec 23 2026.
// Private view (another person's job shows only its kind), place in line, old AI PC program, AI PC off, AI not allowed, one question per few seconds.
//   node --import ./cloud/test/hooks.mjs --test cloud/test/ledger-load.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', AIKEY = crypto.randomBytes(32).toString('hex');
const WebSocket = createRequire('/opt/npm-tools/node_modules/')('ws');
const ONE = 'c-aaaaaaaaaaaaaaaa.json', TWO = 'c-bbbbbbbbbbbbbbbb.json';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let h, L, boss, erin, ai;
const pc = { jobs: [], loads: [], answer: true, data: { gpu: 37, vramUsedGB: 9.4, vramTotalGB: 15.9, cpu: 12, ramUsedGB: 14.2, ramTotalGB: 31.8, models: ['qwen2.5:7b'] } };

class B {
  constructor() { this.jar = ''; }
  async call(method, p, body, extra) {
    const r = await fetch(h.url + p, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(this.jar ? { cookie: this.jar } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.getSetCookie(); if (sc.length) this.jar = sc.map(c => c.split(';')[0]).join('; ');
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async signIn(u) { assert.equal((await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) })).status, 200); return this; }
  load(file) { return this.call('GET', '/api/ai/load?file=' + file); }
}
async function makeUser(username, extra) { const nv = await V.newVault(PW), u = { username, name: 'Name of ' + username, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); }
// a pretend AI PC: jobs are held until the test lets them go
async function connect(status) {
  ai = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
  ai.on('message', d => {
    const m = JSON.parse(d);
    if (m.t === 'job') pc.jobs.push(m);
    if (m.t === 'load') { pc.loads.push(m); if (pc.answer) ai.send(JSON.stringify({ t: 'load', id: m.id, data: pc.data })); }
  });
  await new Promise(r => ai.on('open', r));
  ai.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true, ...status } })); await sleep(120);
}
const disconnect = async () => { ai.close(); await sleep(150); };
const stale = () => { if (L.ai.load) L.ai.load.at -= 10000; };   // as if the few seconds had passed
const finish = async n => { for (const j of pc.jobs.splice(0, n)) ai.send(JSON.stringify({ t: 'done', id: j.id, result: { answer: 'ok', results: [] } })); await sleep(80); };

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  const C = L.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); L.setCfg(C);
  await makeUser('boss', { admin: true }); await makeUser('erin', { apps: { books: true } }); await makeUser('till', { posOnly: true, apps: { books: false } });
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', ONE, 'boss', JSON.stringify({ owner: 'boss', members: {} }));
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', TWO, 'erin', JSON.stringify({ owner: 'erin', members: {} }));
  boss = await new B().signIn('boss'); erin = await new B().signIn('erin');
});
after(() => { try { ai.close(); } catch (e) { /* closed */ } h.close(); });

test('signed out, a login without Ledger Desk, somebody else\'s company, and a company with AI off', async () => {
  await connect({ load: true });
  assert.equal((await new B().load(ONE)).status, 401);
  const till = await new B().signIn('till'); assert.equal((await till.load(ONE)).status, 403);
  assert.equal((await erin.load(ONE)).status, 403);
  assert.deepEqual((await boss.load(ONE)).data, { can: false, aiOff: true }, 'not said yes yet: only that it is off');
  assert.deepEqual((await boss.load('')).data, { can: false, aiOff: true });
  assert.equal(pc.loads.length, 0, 'the AI PC was not asked anything');
  await boss.call('POST', '/api/me/ai-use', { file: ONE, on: true }); await erin.call('POST', '/api/me/ai-use', { file: TWO, on: true });
});

test('AI PC off, or on without its AI program or model', async () => {
  await disconnect();
  let r = await boss.load(ONE); assert.equal(r.status, 200); assert.deepEqual([r.data.online, r.data.problem, r.data.mac.state], [false, '', 'off']);
  await connect({ ok: false, load: true }); assert.equal((await boss.load(ONE)).data.problem, 'program');
  await disconnect(); await connect({ hasText: false, load: true }); assert.equal((await boss.load(ONE)).data.problem, 'model');
  await disconnect();
});

test('the old AI PC program: busy and free still work, it is never asked for numbers, only the site owner is told', async () => {
  pc.loads = []; await connect({});
  const r = await boss.load(ONE);
  assert.deepEqual([r.data.online, r.data.state, r.data.reports, r.data.update], [true, 'free', false, true]);
  for (const k of ['gpu', 'cpu', 'vramUsedGB', 'vramTotalGB', 'ramUsedGB', 'ramTotalGB', 'model']) assert.equal(r.data[k], null, k);
  assert.equal((await erin.load(TWO)).data.update, undefined);
  assert.equal(pc.loads.length, 0);
  await disconnect();
});

test('numbers from the new program; everybody who looks within a few seconds shares one question; looking is not a job', async () => {
  pc.loads = []; L.ai.load = null; await connect({ load: true });
  const [a, b] = await Promise.all([boss.load(ONE), erin.load(TWO)]);
  await boss.load(ONE);
  assert.equal(pc.loads.length, 1); assert.equal(pc.jobs.length, 0); assert.equal(L.ai.pending.size, 0);
  assert.deepEqual([a.data.gpu, a.data.vramUsedGB, a.data.vramTotalGB, a.data.cpu, a.data.ramTotalGB, a.data.model, a.data.reports, a.data.update], [37, 9.4, 15.9, 12, 31.8, 'qwen2.5:7b', true, undefined]);
  assert.equal(b.data.gpu, 37);
  stale(); await boss.load(ONE); assert.equal(pc.loads.length, 2);
  stale(); pc.data = { gpu: 'x', cpu: 500, models: [] }; const c = (await boss.load(ONE)).data;
  assert.deepEqual([c.gpu, c.cpu, c.vramUsedGB, c.model], [null, 100, null, ''], 'junk is dropped; "" = no model loaded');
  stale(); pc.answer = false; const d = (await boss.load(ONE)).data; pc.answer = true;
  assert.deepEqual([d.online, d.state, d.gpu, d.model], [true, 'free', null, null], 'no answer in time: no numbers, no error');
});

test('each person sees their own jobs as theirs, others only as a kind, and their place in line', async () => {
  pc.jobs = [];
  const x = { 'x-ld-co': ONE }, y = { 'x-ld-co': TWO }, running = [];
  running.push(boss.call('POST', '/api/ai/categorize', { txns: [{ payee: 'SECRET PAYEE' }] }, x)); await sleep(80);
  running.push(erin.call('POST', '/api/ai/check', { image: 'SECRETPICTURE' }, y)); await sleep(80);
  running.push(L.aiCall('/api/ai/ask', { question: 'SECRET GUEST' }, undefined, { app: 'hotel' })); await sleep(80);
  running.push(boss.call('POST', '/api/ai/ask', { question: 'SECRET WORDS' }, x)); await sleep(80);
  const a = (await boss.load(ONE)).data, b = (await erin.load(TWO)).data;
  const flat = r => r.jobs.map(j => [j.kind, j.app, j.mine, j.state]);
  assert.deepEqual(flat(a), [['sort', '', true, 'running'], ['check', '', false, 'waiting'], ['ask', 'hotel', false, 'waiting'], ['ask', '', true, 'waiting']]);
  assert.deepEqual(flat(b).map(j => j[2]), [false, true, false, false]);
  assert.deepEqual([a.state, a.busy, a.waiting, a.place, b.place], ['busy', 1, 3, 3, 1]);
  for (const r of [a, b]) { const s = JSON.stringify(r); for (const bad of ['boss', 'erin', 'Name of', 'SECRET', ONE, TWO]) assert.ok(!s.includes(bad), bad + ' leaked: ' + s); }
  for (const j of a.jobs) assert.deepEqual(Object.keys(j).sort(), ['app', 'kind', 'mine', 'state']);
  const log = JSON.stringify(L.rows('SELECT line FROM log')); assert.ok(!/SECRET|categorize/.test(log), 'nothing about who did what is written down');
  await finish(1);
  const after1 = (await erin.load(TWO)).data; assert.deepEqual([after1.jobs[0].kind, after1.jobs[0].mine, after1.waiting, after1.place], ['check', true, 2, null]);
  await finish(3); await Promise.all(running);
  const done = (await boss.load(ONE)).data; assert.deepEqual([done.state, done.busy, done.waiting, done.jobs.length], ['free', 0, 0, 0]);
});

test('jobs sent to an AI PC that dropped are not shown as running on the new connection; teaching shows as busy', async () => {
  const p = L.aiCall('/api/ai/ask', {}, 1500, { user: 'boss' }).catch(e => e.code); await sleep(50);
  assert.equal((await boss.load(ONE)).data.busy, 1);
  await disconnect(); await connect({ load: true, training: true });
  const r = (await boss.load(ONE)).data; assert.deepEqual([r.busy, r.jobs.length, r.state, r.training], [0, 0, 'busy', true]);
  assert.equal(await p, 504);
});
