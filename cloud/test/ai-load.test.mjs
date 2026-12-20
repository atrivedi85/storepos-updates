// The "how busy is the AI computer" gauge, worker side (cloud/src/ai-load.js + GET /api/tai/load in ai.js). Dec 19 2026.
// Privacy: another person's job shows only its kind and timing. Offline, caching, and 403 without TrivediAI. Run:
//   node --import ./cloud/test/hooks.mjs --test cloud/test/ai-load.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import { shapeLoad, loadFor, LOAD_TTL } from '../src/ai-load.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';

const RAW = { cpu: 48.4, gpu: 91, memUsedGB: 69.2, memTotalGB: 96, model: 'qwen3.6:27b', max: 3, jobs: [
  { kind: 'video', who: 'alice', state: 'running', left: 190 },
  { kind: 'chat', who: null, id: 'abc123', state: 'running', left: null },
  { kind: 'image', who: 'bob', state: 'waiting', left: null },
  { kind: 'ad', who: 'alice', state: 'waiting', left: null }] };
const owner = id => ({ abc123: 'carol' }[id]);

test('each person sees their own jobs as theirs and everybody else only as "another person"', () => {
  const a = shapeLoad(RAW, { username: 'alice' }, owner), c = shapeLoad(RAW, { username: 'carol' }, owner);
  assert.deepEqual(a.jobs.map(j => [j.kind, j.mine, j.state]), [['video', true, 'running'], ['chat', false, 'running'], ['image', false, 'waiting'], ['ad', true, 'waiting']]);
  assert.deepEqual(c.jobs.map(j => j.mine), [false, true, false, false]);
  assert.equal(a.waiting, 2); assert.equal(a.place, 2); assert.equal(c.place, null); assert.equal(a.busy, 2); assert.equal(a.max, 3);
  assert.equal(a.state, 'full');   // somebody is waiting in line
  assert.equal(a.jobs[0].left, 190);
});

test('nothing that identifies a person or their work is ever in the answer', () => {
  const evil = { ...RAW, jobs: RAW.jobs.map(j => ({ ...j, name: 'SECRET NAME', prompt: 'SECRET WORDS', file: 'secret.pdf', by: 'bob' })) };
  const s = JSON.stringify(shapeLoad(evil, { username: 'zed' }, owner));
  for (const bad of ['alice', 'bob', 'carol', 'abc123', 'SECRET', 'secret.pdf']) assert.ok(!s.includes(bad), bad + ' leaked: ' + s);
  assert.deepEqual(Object.keys(shapeLoad(evil, { username: 'zed' }, owner).jobs[0]).sort(), ['kind', 'left', 'mine', 'state']);
});

test('states: free, busy, full; unknown kinds and junk numbers are dropped; nulls are fine', () => {
  const me = { username: 'x' };
  assert.equal(shapeLoad({ max: 3, jobs: [] }, me, owner).state, 'free');
  assert.equal(shapeLoad({ max: 3, jobs: [{ kind: 'chat', id: 'q', state: 'running' }] }, me, owner).state, 'busy');
  assert.equal(shapeLoad({ max: 2, jobs: [{ kind: 'chat', id: 'q', state: 'running' }, { kind: 'chat', id: 'r', state: 'running' }] }, me, owner).state, 'full');
  const s = shapeLoad({ cpu: 'lots', gpu: null, memUsedGB: NaN, model: 5, max: 'x', jobs: [{ kind: 'hacking', state: 'running' }, null, 'x'] }, me, owner);
  assert.deepEqual([s.cpu, s.gpu, s.memUsedGB, s.memTotalGB, s.model, s.jobs.length, s.max, s.state], [null, null, null, null, null, 0, 3, 'free']);
  assert.doesNotThrow(() => shapeLoad(null, me, owner));
  assert.equal(shapeLoad({ cpu: 250 }, me, owner).cpu, 100);
});

test('the Mac is asked at most once per few seconds, however many people look; a failure is not kept', async () => {
  let asked = 0, t = 1000;
  const L = {}, deps = { online: () => true, rpc: async () => { asked++; return { data: RAW }; }, owner };
  const [a, b] = await Promise.all([loadFor(L, { username: 'alice' }, deps, () => t), loadFor(L, { username: 'bob' }, deps, () => t)]);
  assert.equal(asked, 1); assert.equal(a.jobs[0].mine, true); assert.equal(b.jobs[0].mine, false);   // shared answer, private views
  t += LOAD_TTL - 1; await loadFor(L, { username: 'alice' }, deps, () => t); assert.equal(asked, 1);
  t += 2; await loadFor(L, { username: 'alice' }, deps, () => t); assert.equal(asked, 2);
  const L2 = {}, bad = { online: () => true, rpc: async () => { throw new Error('old Mac'); }, owner };
  const u = await loadFor(L2, { username: 'alice' }, bad, () => 5); assert.equal(u.online, true); assert.equal(u.unknown, true); assert.equal(u.cpu, null);
  assert.equal(L2.tai.load, undefined);
});

test('Mac off: just { online: false }, and the Mac is not asked', async () => {
  let asked = 0; const r = await loadFor({}, { username: 'a' }, { online: () => false, rpc: async () => { asked++; return {}; }, owner });
  assert.deepEqual(r, { can: true, online: false }); assert.equal(asked, 0);
});

// The real route, through the real website server.
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async call(method, p) {
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers: { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ') } });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { const r = await fetch(h.url + '/api/login', { method: 'POST', headers: { 'x-ld': '1', 'cf-connecting-ip': this.ip, 'content-type': 'application/json' }, body: JSON.stringify({ username: u, auth: await V.authFor(u, PW) }) }); for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; } assert.equal(r.status, 200); }
}
let h, L;
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); await makeUser('owner1', { admin: true }); await makeUser('member1', { apps: { ai: true } }); await makeUser('staff1', { apps: { hotel: true } }); });
after(() => h.close());

test('GET /api/tai/load: signed out 401, a login without TrivediAI 403, TrivediAI logins get { online: false } when the Mac is off', async () => {
  assert.equal((await fetch(h.url + '/api/tai/load', { headers: { 'x-ld': '1' } })).status, 401);
  const staff = new Br('10.0.1.3'); await staff.login('staff1'); assert.equal((await staff.call('GET', '/api/tai/load')).status, 403);
  for (const [u, ip] of [['member1', '10.0.1.2'], ['owner1', '10.0.1.1']]) { const b = new Br(ip); await b.login(u); const r = await b.call('GET', '/api/tai/load'); assert.equal(r.status, 200); assert.deepEqual(r.data, { can: true, online: false }); }
});
