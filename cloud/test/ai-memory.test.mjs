// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-memory.test.mjs
// TrivediAI memory (Dec 19 2026, cloud/src/ai-memory.js + home/agent/mem_tools.py): the AI on the Mac calls remember / forget, the website keeps
// the facts in each person's own account. This starts the REAL Mac program against the test server with a stand-in for Ollama. Made-up people.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start } from './harness.mjs';
import { _studioTest } from '../src/studio.js';
import { checkFact, MEM_MAX, applyOps } from '../src/ai-memory.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let h, L, owner, member, other, tmp, fake, fakeUrl, agent, seen = [];
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async call(method, p, body) {
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers: { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 15000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail('timed out waiting for ' + what); await sleep(120); } }
async function answer(who, id) { let text = '', from = 0, last, mem = []; for (let i = 0; i < 400; i++) { const r = await who.call('GET', '/api/tai/part?id=' + id + '&from=' + from); assert.equal(r.status, 200, JSON.stringify(r.data)); text += r.data.text; from = r.data.next; last = r.data; mem = mem.concat(r.data.mem || []); if (r.data.done) break; await sleep(40); } return { text, last, mem }; }
const ask = async (who, text, extra) => { const a = await who.call('POST', '/api/tai/ask', { auto: true, messages: [{ role: 'user', content: text }], ...extra }); assert.equal(a.status, 200, JSON.stringify(a.data)); return answer(who, a.data.id); };

// Stand-in for Ollama: "REMEMBER: x" -> the AI calls remember(x); "FORGET: x" -> forget(x); after the tool answers, it says one friendly line.
function fakeOllama() {
  return http.createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'sample-coder:latest', size: 5 * 1024 ** 3 }] }));
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: [] }));
    if (req.url === '/api/chat' && req.method === 'POST') {
      let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
        const q = JSON.parse(b); seen.push(q);
        const last = [...q.messages].reverse().find(m => m.role === 'user'), tools = (q.tools || []).map(t => t.function.name), done = q.messages.some(m => m.role === 'tool');
        const m = /^(REMEMBER|FORGET): (.*)$/.exec(last.content);
        if (m && !done && tools.includes('remember')) return res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: '', tool_calls: m[1] === 'REMEMBER' ? [{ function: { name: 'remember', arguments: { fact: m[2] } } }] : [{ function: { name: 'forget', arguments: { fact: m[2] } } }] }, done: true }));
        if (m && done) return res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: 'Okay.' }, done: true }));
        res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: 'Hello there.' }, done: true }));
      }); return;
    }
    res.end('{}');
  });
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true }); await makeUser('member1', { apps: { ai: true } }); await makeUser('other1', { apps: { ai: true } });
  owner = new Br('10.0.0.1'); await owner.login('owner1'); member = new Br('10.0.0.2'); await member.login('member1'); other = new Br('10.0.0.3'); await other.login('other1');
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'taimem-'));
  fake = fakeOllama(); await new Promise(r => fake.listen(0, '127.0.0.1', r)); fakeUrl = 'http://127.0.0.1:' + fake.address().port;
  const key = (await owner.call('POST', '/api/studio/key', {})).data.key;
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ server: h.url, key, dataDir: path.join(tmp, 'data'), engine: { type: 'copy' }, ollama: fakeUrl, aiMax: 3, web: { enabled: false } }));
  agent = spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, stdio: 'ignore' });
  await until(async () => { const r = (await member.call('GET', '/api/tai/status')).data; return r.online && r.models.length ? r : null; }, 'the Mac to connect');
});
after(async () => {
  if (agent) agent.kill('SIGKILL'); fake.closeAllConnections(); fake.close();
  const S = _studioTest.st(L); for (const w of S.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } for (const w of S.pending.values()) clearTimeout(w.to);
  await sleep(100); h.close(); fs.rmSync(tmp, { recursive: true, force: true });
});

test('memory rules: passwords, card / ID numbers and health details are refused; normal facts are kept short', () => {
  for (const bad of ['my password is hunter2', 'Their PIN is 4821', 'card 4111 1111 1111 1111', 'SSN 123-45-6789', 'bank account number 000123456', 'I take medication for blood pressure', 'she has diabetes', 'the wifi passcode is open sesame'])
    assert.ok(checkFact(bad).why, 'should refuse: ' + bad);
  assert.equal(checkFact('Our hotel has 55 rooms').fact, 'Our hotel has 55 rooms');
  assert.equal(checkFact('  likes   short answers ').fact, 'likes short answers');
  assert.equal(checkFact('x'.repeat(500)).fact.length, 200);
  assert.ok(checkFact('   ').why);
});

test('memory: the AI saves what the person asks it to keep, the chip comes back, and the next question carries it', async () => {
  let r = await ask(member, 'REMEMBER: Their hotel has 55 rooms');
  assert.deepEqual(r.mem, [{ op: 'remember', fact: 'Their hotel has 55 rooms' }]); assert.equal(r.text, 'Okay.');
  const q1 = seen[seen.length - 2]; assert.ok(!(seen[seen.length - 1].tools || []).some(t => t.function.name === 'remember'), 'after a save the memory tools are not offered again'); assert.ok(q1.tools.some(t => t.function.name === 'remember') && q1.tools.some(t => t.function.name === 'forget'), 'the AI is given the memory tools');
  assert.deepEqual((await member.call('GET', '/api/tai/memory')).data.facts.map(f => f.fact), ['Their hotel has 55 rooms']);
  r = await ask(member, 'How many rooms do I have?');
  const sys = seen[seen.length - 1].messages[0].content; assert.match(sys, /What you know about this person[^\n]*\n- Their hotel has 55 rooms/);
  // a duplicate is not saved twice; a refusal comes back as a note (the Mac already told the AI)
  await ask(member, 'REMEMBER: their hotel has 55 rooms'); assert.equal((await member.call('GET', '/api/tai/memory')).data.facts.length, 1);
  r = await ask(member, 'REMEMBER: my password is hunter2'); assert.deepEqual(r.mem, []); assert.equal((await member.call('GET', '/api/tai/memory')).data.facts.length, 1);
  // forget
  r = await ask(member, 'FORGET: hotel has 55 rooms'); assert.deepEqual(r.mem, [{ op: 'forget', fact: 'Their hotel has 55 rooms' }]);
  assert.deepEqual((await member.call('GET', '/api/tai/memory')).data.facts, []);
  r = await ask(member, 'FORGET: something never said'); assert.equal(r.mem[0].op, 'refused');
});

test('memory is private: nobody else sees it or it in their questions; the owner does not see it either', async () => {
  await ask(member, 'REMEMBER: I like short answers');
  assert.deepEqual((await other.call('GET', '/api/tai/memory')).data.facts, []); assert.deepEqual((await owner.call('GET', '/api/tai/memory')).data.facts, []);
  await ask(other, 'hello'); assert.ok(!seen[seen.length - 1].messages[0].content.includes('short answers'));
  const id = (await member.call('GET', '/api/tai/memory')).data.facts[0].id;
  assert.equal((await other.call('POST', '/api/tai/memory/save', { id, fact: 'hacked' })).status, 404, 'cannot change another person\'s fact');
  await other.call('POST', '/api/tai/memory/delete', { id }); assert.equal((await member.call('GET', '/api/tai/memory')).data.facts.length, 1, 'cannot delete it either');
  assert.equal((await new Br('10.0.0.9').call('GET', '/api/tai/memory')).status, 401);
});

test('memory panel: add, edit, delete, forget everything; refused facts and the limit of 100', async () => {
  await member.call('POST', '/api/tai/memory/clear', {});
  const a = await member.call('POST', '/api/tai/memory/save', { fact: 'We open at 7' }); assert.equal(a.status, 200); const id = a.data.fact.id;
  assert.equal((await member.call('POST', '/api/tai/memory/save', { id, fact: 'We open at 8' })).data.fact.fact, 'We open at 8');
  assert.equal((await member.call('POST', '/api/tai/memory/save', { fact: 'my pin is 1234' })).status, 400);
  assert.equal((await member.call('POST', '/api/tai/memory/save', { id, fact: 'card 4111111111111111' })).status, 400);
  assert.equal((await member.call('POST', '/api/tai/memory/save', { id: 'nope', fact: 'x y' })).status, 404);
  for (let i = 1; i < MEM_MAX; i++) assert.equal((await member.call('POST', '/api/tai/memory/save', { fact: 'Fact number ' + i })).status, 200);
  assert.equal((await member.call('GET', '/api/tai/memory')).data.facts.length, MEM_MAX);
  const full = await member.call('POST', '/api/tai/memory/save', { fact: 'One too many' }); assert.equal(full.status, 400); assert.match(full.data.error, /full/);
  const r = await ask(member, 'REMEMBER: and another'); assert.equal(r.mem[0].op, 'refused'); assert.match(r.mem[0].why, /full/);
  await member.call('POST', '/api/tai/memory/delete', { id }); assert.equal((await member.call('GET', '/api/tai/memory')).data.facts.length, MEM_MAX - 1);
  await member.call('POST', '/api/tai/memory/clear', {}); assert.deepEqual((await member.call('GET', '/api/tai/memory')).data.facts, []);
});

test('memory off switch: nothing is sent to the AI, no tools, nothing is saved; back on it all works', async () => {
  await member.call('POST', '/api/tai/memory/save', { fact: 'We have a pool' });
  assert.equal((await member.call('POST', '/api/tai/memory/switch', { on: false })).data.on, false); assert.equal((await member.call('GET', '/api/tai/memory')).data.on, false);
  let r = await ask(member, 'hello');
  let q = seen[seen.length - 1]; assert.ok(!q.messages[0].content.includes('We have a pool'), 'memory is not sent when off'); assert.ok(!(q.tools || []).some(t => t.function.name === 'remember'), 'no remember tool when off');
  r = await ask(member, 'REMEMBER: Something new'); assert.deepEqual(r.mem, []);
  assert.deepEqual((await member.call('GET', '/api/tai/memory')).data.facts.map(f => f.fact), ['We have a pool'], 'the list is kept, just not used');
  assert.equal((await other.call('GET', '/api/tai/memory')).data.on, true, 'the switch is per person');
  await member.call('POST', '/api/tai/memory/switch', { on: true }); await ask(member, 'hello'); assert.ok(seen[seen.length - 1].messages[0].content.includes('We have a pool'));
});

test('the chart rule is in the AI\'s instructions, and projects\' notes stay separate from memory', async () => {
  await ask(member, 'hello'); const sys = seen[seen.length - 1].messages[0].content;
  assert.match(sys, /```chart/); assert.match(sys, /"type":"bar"/); assert.match(sys, /bar, line or pie/);
  const p = (await member.call('POST', '/api/tai/chats/project', { name: 'Taxes', notes: 'Use plain words' })).data.project;
  await ask(member, 'hello', { project: p.id }); const s2 = seen[seen.length - 1].messages[0].content; assert.match(s2, /Use plain words/); assert.match(s2, /What you know about this person/);
  const facts = (await member.call('GET', '/api/tai/memory')).data.facts; assert.ok(!facts.some(f => /plain words/.test(f.fact)));
});

test('memory: a fact that is already there (any case, extra spaces) is not saved again, and the same call made four times shows one chip', async () => {
  await member.call('POST', '/api/tai/memory/clear', {});
  const ops = [1, 2, 3, 4].map(() => ({ op: 'remember', fact: 'Evansville Inn & Suites has 55 rooms' }));
  const chips = applyOps(L.sql, 'member1', ops);
  assert.equal(chips.length, 1); assert.equal((await member.call('GET', '/api/tai/memory')).data.facts.length, 1);
  applyOps(L.sql, 'member1', [{ op: 'remember', fact: '  evansville INN & suites has 55   rooms ' }]);
  assert.deepEqual((await member.call('GET', '/api/tai/memory')).data.facts.map(f => f.fact), ['Evansville Inn & Suites has 55 rooms']);
  await member.call('POST', '/api/tai/memory/clear', {});
});
