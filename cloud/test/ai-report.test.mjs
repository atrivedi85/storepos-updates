// "Report this answer" (Dec 21 2026): POST /api/tai/report stores it for the owner; only the owner can list or remove. Made-up people.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L, owner, member, other, staff;
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async call(method, p, body, noHeader) {
    const headers = { 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...(noHeader ? {} : { 'x-ld': '1' }), ...(body ? { 'content-type': 'application/json' } : {}) };
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true }); await makeUser('member1', { apps: { ai: true } }); await makeUser('member2', { apps: { ai: true } }); await makeUser('staff1', { apps: { hotel: true } });
  owner = new Br('10.0.1.1'); await owner.login('owner1'); member = new Br('10.0.1.2'); await member.login('member1');
  other = new Br('10.0.1.3'); await other.login('member2'); staff = new Br('10.0.1.4'); await staff.login('staff1');
});
after(async () => { await h.close(); });
const rep = (msg, extra = {}) => ({ chat: 'chat1234', msg, reason: 'wrong', note: 'The total is off.', answer: 'Cash is $5.', ...extra });
const list = async () => (await owner.call('GET', '/api/tai/reports')).data.reports;

test('report: only people with TrivediAI, signed in, with a real reason', async () => {
  assert.equal((await new Br('10.0.1.9').call('POST', '/api/tai/report', rep('1'))).status, 401);
  assert.equal((await staff.call('POST', '/api/tai/report', rep('1'))).status, 403);
  assert.ok((await member.call('POST', '/api/tai/report', rep('1'), true)).status >= 400, 'accepted without the page header');
  for (const bad of [{ reason: 'spam' }, { chat: '../x' }, { msg: 'a b' }, { msg: '' }]) assert.equal((await member.call('POST', '/api/tai/report', rep('1', bad))).status, 400, JSON.stringify(bad));
  assert.equal((await list()).length, 0);
});

test('report: stored once per answer, cut to size, and only the owner can read or remove it', async () => {
  assert.equal((await member.call('POST', '/api/tai/report', rep('100', { note: 'n'.repeat(3000), answer: 'a'.repeat(9000) }))).status, 200);
  assert.equal((await member.call('POST', '/api/tai/report', rep('100', { reason: 'offensive', note: 'again' }))).status, 200);
  let l = await list(); assert.equal(l.length, 1); assert.equal(l[0].user, 'member1'); assert.equal(l[0].reason, 'offensive'); assert.equal(l[0].note, 'again');
  assert.equal((await member.call('POST', '/api/tai/report', rep('101', { note: 'n'.repeat(3000), answer: 'a'.repeat(9000) }))).status, 200);
  const big = (await list()).find(r => r.msg === '101'); assert.equal(big.note.length, 1000); assert.equal(big.answer.length, 4000);
  for (const who of [member, staff]) { assert.equal((await who.call('GET', '/api/tai/reports')).status, 403); assert.equal((await who.call('POST', '/api/tai/reports/done', { id: big.id })).status, 403); }
  assert.equal((await owner.call('POST', '/api/tai/reports/done', { id: big.id })).status, 200);
  l = await list(); assert.deepEqual(l.map(r => r.msg), ['100']);
});

test('report: at most 10 new ones an hour from one person; others are not held back', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await other.call('POST', '/api/tai/report', rep('m' + i))).status, 200, 'report ' + i);
  const r = await other.call('POST', '/api/tai/report', rep('m10')); assert.equal(r.status, 429); assert.match(r.data.error, /Try again later/);
  assert.equal((await other.call('POST', '/api/tai/report', rep('m0', { note: 'changed' }))).status, 200, 'changing one already sent is fine');
  assert.equal((await member.call('POST', '/api/tai/report', rep('200'))).status, 200);
});
