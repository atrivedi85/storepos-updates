// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-openai.test.mjs
// TrivediAI for Restaurant Desk (Dec 22 2026): the "OpenAI format" doorway (cloud/src/ai-openai.js) and its keys (cloud/src/ai-keys.js).
// Contract: docs/trivediai-for-restaurant-desk.md. Starts the REAL Mac program against the test server with a stand-in for Ollama
// (no AI, no network). Requests go straight into the real Worker, so streaming is read piece by piece. Made-up people and menu items only.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start } from './harness.mjs';
import { _studioTest } from '../src/studio.js';
import { _oaiTest, cleanChat } from '../src/ai-openai.js';
import { KEY_RE, keyHash } from '../src/ai-keys.js';
import worker from '../src/index.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SECRET = 'ZEBRA-CAKE-FOR-TABLE-SEVEN', BASE = '/api/tai/v1';
let h, L, owner, chef, noai, tmp, fake, agent, studioKey, key, keyId, seen = [], slow = [];
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async call(method, p, body, extra) {
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers: { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...(body ? { 'content-type': 'application/json' } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 15000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail('timed out waiting for ' + what); await sleep(120); } }
// A Restaurant Desk PC: no cookie, no x-ld, only the key. Straight into the real Worker (so a streamed answer really arrives in pieces).
const pc = (method, p, body, k = key, extra) => worker.fetch(new Request(h.url + p, { method, headers: { 'cf-connecting-ip': '10.9.9.9', ...(k ? { authorization: 'Bearer ' + k } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...extra }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), h.env);
async function ask(body, k, extra) { const r = await pc('POST', BASE + '/chat/completions', body, k, extra); let data = null; try { data = await r.json(); } catch (e) { /* none */ } return { status: r.status, data, headers: r.headers }; }
const isErr = (r, status, code) => { assert.equal(r.status, status, JSON.stringify(r.data)); assert.equal(r.data.error.code, code); assert.ok(r.data.error.message.length > 10 && typeof r.data.error.type === 'string'); assert.deepEqual(Object.keys(r.data), ['error']); assert.equal(r.headers.get('access-control-allow-origin'), null); };
const TOOLS = [{ type: 'function', function: { name: 'set_price', description: 'Change the price of a menu item', parameters: { type: 'object', properties: { item: { type: 'string' }, price: { type: 'number' } }, required: ['item', 'price'] } } },
  { type: 'function', function: { name: 'clock_in', description: 'Clock an employee in', parameters: { type: 'object', properties: { name: { type: 'string' } } } } }];
const U = text => [{ role: 'system', content: 'You help run a restaurant register.' }, { role: 'user', content: text }];

// Stand-in for Ollama (streams lines, like the real one). A word in the last message says what the "AI" does.
function fakeOllama() {
  return http.createServer((req, res) => {
    const send = o => res.write(JSON.stringify(o) + '\n');
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'dolphin-sample:7b', digest: 'a', size: 4e9 }, { name: 'plain-sample:1b', digest: 'b', size: 1e9 }, { name: 'sample-tools:latest', digest: 'c', size: 5e9 }, { name: 'second-tools:8b', digest: 'd', size: 5e9 }] }));
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: [] }));
    let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
      const q = b ? JSON.parse(b) : {};
      if (req.url === '/api/show') return res.end(JSON.stringify({ capabilities: q.model === 'plain-sample:1b' ? ['completion'] : ['completion', 'tools'], model_info: { 'general.name': q.model } }));
      if (req.url !== '/api/chat') return res.end('{}');
      seen.push(q);
      const last = q.messages[q.messages.length - 1], said = last.content || '';
      if (/FAIL/.test(said)) { res.statusCode = 500; return res.end('{"error":"boom"}'); }
      if (/SLOW/.test(said)) await new Promise(r => slow.push(r));          // waits until the test lets it go
      if (/PAUSE/.test(said)) await sleep(900);
      if (last.role === 'tool') { send({ message: { role: 'assistant', content: 'Done. The burger ' }, done: false }); await sleep(30); send({ message: { role: 'assistant', content: 'is now $9.50.' }, done: false }); }
      else if (/PRICE/.test(said) && q.tools) send({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'set_price', arguments: { item: 'Burger', price: 9.5 } } }, { function: { name: 'web_search', arguments: { q: 'x' } } }] }, done: false });
      else { send({ message: { role: 'assistant', content: 'Hello from ' }, done: false }); await sleep(30); send({ message: { role: 'assistant', content: 'the kitchen.' }, done: false }); }
      send({ message: { role: 'assistant', content: '' }, done: true, done_reason: /SHORT/.test(said) ? 'length' : 'stop', prompt_eval_count: 21, eval_count: 7 });
      res.end();
    });
  });
}
function startMac() {
  agent = spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, stdio: ['ignore', fs.openSync(path.join(tmp, 'mac.log'), 'a'), fs.openSync(path.join(tmp, 'mac.log'), 'a')] });
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true });
  await makeUser('chef@example.com', { apps: { ai: true, books: false } });
  await makeUser('noai@example.com', { apps: { ai: false, pos: true, books: false } });
  owner = new Br('10.0.2.1'); await owner.login('owner1'); chef = new Br('10.0.2.2'); await chef.login('chef@example.com'); noai = new Br('10.0.2.3'); await noai.login('noai@example.com');
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oai-'));
  fake = fakeOllama(); await new Promise(r => fake.listen(0, '127.0.0.1', r));
  studioKey = (await owner.call('POST', '/api/studio/key', {})).data.key;
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ server: h.url, key: studioKey, dataDir: path.join(tmp, 'data'), engine: { type: 'copy' }, ollama: 'http://127.0.0.1:' + fake.address().port, aiMax: 3, rawMax: 1, web: { enabled: true }, deepseek: { off: true } }));
  startMac();
  await until(async () => { const r = (await owner.call('GET', '/api/tai/status')).data; return r.online && r.models.length ? r : null; }, 'the Mac to connect');
  _oaiTest.LIMITS.pollMs = 40;
});
after(async () => {
  if (agent) agent.kill('SIGKILL'); slow.splice(0).forEach(r => r()); fake.closeAllConnections(); fake.close();
  const S = _studioTest.st(L); for (const w of S.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } for (const w of S.pending.values()) clearTimeout(w.to);
  await sleep(100); h.close(); fs.rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => { _oaiTest.reset(L); });   // each test starts with a fresh "30 a minute" count

test('keys: made on My account by a login with TrivediAI, shown once, only a fingerprint is kept, listed, switched off and on', async () => {
  let r = await noai.call('POST', '/api/tai/keys/new', { name: 'No AI Diner' }); assert.equal(r.status, 403);
  r = await noai.call('GET', '/api/tai/keys'); assert.deepEqual([r.status, r.data.can, r.data.keys], [200, false, []]);
  r = await chef.call('POST', '/api/tai/keys/new', { name: '' }); assert.equal(r.status, 400);
  r = await chef.call('POST', '/api/tai/keys/new', { name: '  Main Street   Grill ' }); assert.equal(r.status, 200, JSON.stringify(r.data));
  key = r.data.key; keyId = r.data.id;
  assert.match(key, KEY_RE); assert.match(key, /^rdk_[A-Za-z0-9_-]{43}$/); assert.equal(r.data.name, 'Main Street Grill');
  const row = L.rows('SELECT * FROM tai_rdkey')[0];
  assert.equal(row.hash, await keyHash(key)); assert.match(row.hash, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(L.rows('SELECT * FROM tai_rdkey')).includes(key.slice(4)) && !JSON.stringify(L.rows('SELECT line FROM log')).includes(key.slice(4)), 'the key itself is not stored or logged');
  r = await chef.call('GET', '/api/tai/keys');
  assert.deepEqual(r.data.keys.map(k => [k.id, k.name, k.on, k.last, k.uses]), [[keyId, 'Main Street Grill', true, 0, 0]]);
  assert.ok(r.data.keys[0].made > 0 && !JSON.stringify(r.data).includes('rdk_') && !('hash' in r.data.keys[0]) && r.data.others === undefined, 'the list never has the key, and only the owner sees other people\'s');
  r = await owner.call('GET', '/api/tai/keys'); assert.deepEqual(r.data.others.map(k => [k.user, k.name]), [['chef@example.com', 'Main Street Grill']]);
  // somebody else cannot touch it
  await makeUser('other@example.com', { apps: { ai: true } }); const other = new Br('10.0.2.4'); await other.login('other@example.com');
  for (const p of ['switch', 'delete']) { r = await other.call('POST', '/api/tai/keys/' + p, { id: keyId, on: false }); assert.equal(r.status, 404); }
  assert.equal((await ask({ messages: U('hello') })).status, 200);
  // off: 403; on again: works. The site owner can do it too.
  r = await chef.call('POST', '/api/tai/keys/switch', { id: keyId, on: false }); assert.equal(r.data.keys[0].on, false);
  isErr(await ask({ messages: U('hello') }), 403, 'access_denied');
  r = await owner.call('POST', '/api/tai/keys/switch', { id: keyId, on: true }); assert.equal(r.status, 200); assert.equal(r.data.others[0].on, true);
  assert.equal((await ask({ messages: U('hello') })).status, 200);
  r = await chef.call('GET', '/api/tai/keys'); assert.ok(r.data.keys[0].last > 0); assert.deepEqual([r.data.keys[0].uses, r.data.keys[0].fails, r.data.keys[0].tokens], [2, 0, 56]);
  assert.ok(L.rows('SELECT line FROM log').some(x => /chef@example.com made a Restaurant Desk AI key: Main Street Grill/.test(x.line)));
});

test('sign-in: no key and a wrong key are 401, a key that is off or whose login lost TrivediAI is 403', async () => {
  isErr(await ask({ messages: U('hello') }, ''), 401, 'invalid_api_key');
  isErr(await ask({ messages: U('hello') }, 'rdk_' + 'A'.repeat(43)), 401, 'invalid_api_key');
  isErr(await ask({ messages: U('hello') }, 'sk-not-ours'), 401, 'invalid_api_key');
  isErr(await ask({ messages: U('hello') }, key.slice(0, -1)), 401, 'invalid_api_key');
  let r = await pc('GET', BASE + '/models', undefined, ''); assert.equal(r.status, 401);
  // the website cookie is not a way in, and neither is the Mac's own key
  r = await worker.fetch(new Request(h.url + BASE + '/models', { headers: { cookie: Object.entries(owner.jar).map(([k, v]) => k + '=' + v).join('; '), 'x-ld': '1' } }), h.env); assert.equal(r.status, 401);
  isErr(await ask({ messages: U('hello') }, studioKey), 401, 'invalid_api_key');
  // the owner unticks TrivediAI for the login: its keys stop at once; ticked again: they work again
  const u = L.findUser('chef@example.com'); u.apps = { ...u.apps, ai: false }; L.saveUser(u);
  isErr(await ask({ messages: U('hello') }), 403, 'access_denied');
  r = await pc('GET', BASE + '/models'); assert.equal(r.status, 403);
  u.apps.ai = true; u.disabled = true; L.saveUser(u);
  isErr(await ask({ messages: U('hello') }), 403, 'access_denied');
  delete u.disabled; L.saveUser(u);
  assert.equal((await ask({ messages: U('hello') })).status, 200);
});

test('a key opens these two addresses and nothing else', async () => {
  const B = { authorization: 'Bearer ' + key };
  for (const p of ['/api/me', '/api/tai/status', '/api/tai/keys', '/api/tai/chats', '/api/my-access', '/api/admin/users', '/api/companies', '/api/studio/status', '/api/pos/stores', '/api/tai/v1', '/api/tai/v2/models']) {
    const r = await worker.fetch(new Request(h.url + p, { headers: { ...B, 'x-ld': '1' } }), h.env);
    assert.ok([401, 403, 404].includes(r.status), p + ' -> ' + r.status); assert.ok(!/rdk_|chef@example.com/.test(await r.text()), p);
  }
  for (const p of ['/api/tai/ask', '/api/tai/keys/new', '/api/tai/pos-intent', '/api/logout', '/api/tai/keys/delete']) {
    const r = await worker.fetch(new Request(h.url + p, { method: 'POST', headers: { ...B, 'x-ld': '1', 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x', id: keyId, messages: U('hi') }) }), h.env);
    assert.ok([401, 403].includes(r.status), p + ' -> ' + r.status);
  }
  assert.equal(L.rows('SELECT COUNT(*) n FROM tai_rdkey')[0].n, 1);
  // also as a cookie or in the address: no
  assert.equal((await worker.fetch(new Request(h.url + '/api/me', { headers: { cookie: 'ld_s=' + key } }), h.env)).status, 401);
  assert.equal((await worker.fetch(new Request(h.url + BASE + '/models?key=' + key), h.env)).status, 401);
  // under /api/tai/v1/ anything else is "not there", in the same error shape; no browser access
  let r = await pc('GET', BASE + '/embeddings'); assert.equal(r.status, 404); assert.equal((await r.json()).error.code, 'not_found');
  r = await pc('GET', BASE + '/chat/completions'); assert.equal(r.status, 405);
  r = await pc('OPTIONS', BASE + '/chat/completions', undefined, '', { origin: 'https://evil.example', 'access-control-request-method': 'POST' });
  assert.equal(r.status, 405); assert.equal(r.headers.get('access-control-allow-origin'), null); assert.equal(r.headers.get('access-control-allow-headers'), null);
});

test('models: "trivediai" always, then only models that can call tools; never an uncensored one', async () => {
  const r = await pc('GET', BASE + '/models'); assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.object, 'list');
  assert.deepEqual(d.data.map(m => m.id), ['trivediai', 'sample-tools:latest', 'second-tools:8b']);   // not dolphin-sample (uncensored), not plain-sample (no tools)
  assert.deepEqual(d.data[0], { id: 'trivediai', object: 'model', created: 0, owned_by: 'trivediai' });
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  isErr(await ask({ model: 'dolphin-sample:7b', messages: U('hello') }), 400, 'invalid_request_error');
  isErr(await ask({ model: 'plain-sample:1b', messages: U('hello') }), 400, 'invalid_request_error');
  isErr(await ask({ model: 'gpt-4o', messages: U('hello') }), 400, 'invalid_request_error');
  const n = seen.length;
  let a = await ask({ model: 'second-tools:8b', messages: U('hello') }); assert.equal(a.data.model, 'second-tools:8b');
  a = await ask({ messages: U('hello') }); assert.equal(a.data.model, 'sample-tools:latest');
  assert.deepEqual(seen.slice(n).map(q => q.model), ['second-tools:8b', 'sample-tools:latest']);
  assert.ok(seen.every(q => !/dolphin|plain/.test(q.model)));
});

test('what is refused before the Mac is asked (400 and 413)', async () => {
  const n = seen.length, T = U('hello');
  const bad = [undefined, 'not json', '[]', { messages: [] }, { messages: 'hi' }, { messages: T, n: 2 }, { messages: [{ role: 'robot', content: 'x' }] }, { messages: [{ role: 'system', content: 'only this' }] },
    { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] }] }, { messages: [{ role: 'user', content: 5 }] },
    { messages: [{ role: 'user', content: 'x' }, { role: 'tool', tool_call_id: 'call_nope', content: '{}' }] },
    { messages: [{ role: 'user', content: 'x' }, { role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'set_price', arguments: { item: 'x' } } }] }] },   // arguments must be a JSON string
    { messages: [{ role: 'user', content: 'x' }, { role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'set_price', arguments: '{not json' } }] }] },
    { messages: T, tools: 'x' }, { messages: T, tools: [{ type: 'function', function: { name: 'bad name!' } }] }, { messages: T, tools: [TOOLS[0], TOOLS[0]] }, { messages: T, tools: [{ type: 'retrieval' }] },
    { messages: T, tools: Array.from({ length: 65 }, (_, i) => ({ type: 'function', function: { name: 't' + i } })) },
    { messages: T, tools: TOOLS, tool_choice: { type: 'function', function: { name: 'nope' } } }, { messages: T, tool_choice: 'sometimes' },
    { messages: T, temperature: 9 }, { messages: T, temperature: 'hot' }, { messages: T, max_tokens: 0 }, { messages: T, max_tokens: 1.5 }, { messages: T, model: 7 },
    { messages: Array.from({ length: 401 }, () => ({ role: 'user', content: 'x' })) }];
  for (const b of bad) isErr(await ask(b), 400, 'invalid_request_error');
  isErr(await ask({ messages: U('x'.repeat(1500001)) }), 413, 'request_too_large');
  assert.equal(seen.length, n, 'the Mac was not asked');
  // what is fine: unknown fields, n: 1, text parts, 64 tools, the "developer" role
  const ok = await ask({ messages: [{ role: 'developer', content: 'Be brief.' }, { role: 'user', content: [{ type: 'text', text: 'hello' }, { type: 'text', text: 'again' }] }], n: 1, user: 'pc-1', seed: 4, frequency_penalty: 0, response_format: { type: 'text' },
    tools: Array.from({ length: 64 }, (_, i) => ({ type: 'function', function: { name: 't' + i } })), temperature: 0.2, max_tokens: 99999 });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const q = seen[seen.length - 1];
  assert.deepEqual(q.messages, [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'hello\nagain' }]);
  assert.deepEqual([q.tools.length, q.options.temperature, q.options.num_predict], [64, 0.2, 8192]);
  assert.equal(cleanChat({ messages: U('x'), tools: TOOLS, tool_choice: 'none' }).tools.length, 0);
  assert.deepEqual(cleanChat({ messages: U('x'), tools: TOOLS, tool_choice: { type: 'function', function: { name: 'clock_in' } } }).tools.map(t => t.function.name), ['clock_in']);
});

test('a tool-calling round trip: the tool call comes out, the result goes back in, the final words come out', async () => {
  const n = seen.length;
  let r = await ask({ model: 'trivediai', messages: U('PRICE make the burger $9.50'), tools: TOOLS, tool_choice: 'auto', stream: false, temperature: 0.2, max_tokens: 2048 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const d = r.data, m = d.choices[0].message;
  assert.match(d.id, /^chatcmpl-/); assert.equal(d.object, 'chat.completion'); assert.ok(d.created > 1.7e9); assert.equal(d.model, 'sample-tools:latest');
  assert.equal(d.choices.length, 1); assert.equal(d.choices[0].index, 0); assert.equal(d.choices[0].finish_reason, 'tool_calls');
  assert.equal(m.role, 'assistant'); assert.equal(m.content, '');
  assert.equal(m.tool_calls.length, 1, 'a tool the caller did not send (web_search) is never handed back');
  const tc = m.tool_calls[0];
  assert.match(tc.id, /^call_[A-Za-z0-9]{24}$/); assert.equal(tc.type, 'function'); assert.equal(tc.function.name, 'set_price');
  assert.equal(typeof tc.function.arguments, 'string'); assert.deepEqual(JSON.parse(tc.function.arguments), { item: 'Burger', price: 9.5 });
  assert.deepEqual(d.usage, { prompt_tokens: 21, completion_tokens: 7, total_tokens: 28 });
  // The model got ONLY the caller's words and tools: none of TrivediAI's own (the Mac's web search is on in this test).
  let q = seen[n];
  assert.deepEqual(q.messages, U('PRICE make the burger $9.50'));
  assert.deepEqual(q.tools.map(t => t.function.name), ['set_price', 'clock_in']);
  assert.ok(!/TrivediAI|SAFETY|web_search|remember|make_picture|schedule_task/.test(JSON.stringify(q)));
  assert.deepEqual([q.options.temperature, q.options.num_predict, q.stream], [0.2, 2048, true]);
  // the restaurant's PC runs the tool and sends the result back
  r = await ask({ model: 'trivediai', messages: [...U('PRICE make the burger $9.50'), m, { role: 'tool', tool_call_id: tc.id, content: '{"ok":true,"item":"Burger","price":9.5}' }], tools: TOOLS });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.choices[0], { index: 0, message: { role: 'assistant', content: 'Done. The burger is now $9.50.' }, finish_reason: 'stop' });
  q = seen[n + 1];
  assert.deepEqual(q.messages.slice(2), [{ role: 'assistant', content: '', tool_calls: [{ function: { name: 'set_price', arguments: { item: 'Burger', price: 9.5 } } }] }, { role: 'tool', content: '{"ok":true,"item":"Burger","price":9.5}', tool_name: 'set_price' }]);
  assert.equal((await ask({ messages: U('SHORT answer') })).data.choices[0].finish_reason, 'length');
});

async function readStream(r) {
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /^text\/event-stream/); assert.equal(r.headers.get('access-control-allow-origin'), null);
  const dec = new TextDecoder(), reads = []; let text = '';
  for (const rd = r.body.getReader(); ;) { const x = await rd.read(); if (x.done) break; reads.push(dec.decode(x.value)); text += reads[reads.length - 1]; }
  const events = text.split('\n\n').filter(Boolean);
  assert.ok(text.endsWith('data: [DONE]\n\n'), text.slice(-80));
  return { text, reads, events, comments: events.filter(e => e.startsWith(':')), chunks: events.filter(e => e.startsWith('data: ') && e !== 'data: [DONE]').map(e => JSON.parse(e.slice(6))) };
}
test('streaming: chat.completion.chunk lines, tool calls with an index, a final chunk, usage when asked for, then [DONE]', async () => {
  let s = await readStream(await pc('POST', BASE + '/chat/completions', { model: 'trivediai', messages: U('hello'), stream: true, stream_options: { include_usage: true } }));
  assert.ok(s.events.every(e => /^data: /.test(e) || e === ': keep-alive'), 'only data lines and keep-alive comments');
  assert.ok(s.reads.length > 2, 'it arrives in pieces, not all at the end');
  const id = s.chunks[0].id;
  assert.match(id, /^chatcmpl-/);
  for (const c of s.chunks) { assert.equal(c.object, 'chat.completion.chunk'); assert.equal(c.id, id); assert.equal(c.model, 'sample-tools:latest'); assert.ok(c.created > 1.7e9); }
  const body = s.chunks.slice(0, -1), usage = s.chunks[s.chunks.length - 1];
  assert.deepEqual(body[0].choices, [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }]);
  assert.equal(body.map(c => c.choices[0].delta.content || '').join(''), 'Hello from the kitchen.');
  assert.deepEqual(body[body.length - 1].choices, [{ index: 0, delta: {}, finish_reason: 'stop' }]);
  assert.ok(body.every(c => c.usage === null));
  assert.deepEqual([usage.choices, usage.usage], [[], { prompt_tokens: 21, completion_tokens: 7, total_tokens: 28 }]);
  // a tool call, and no usage chunk when it was not asked for
  s = await readStream(await pc('POST', BASE + '/chat/completions', { messages: U('PRICE make the burger $9.50'), tools: TOOLS, stream: true }));
  assert.ok(s.chunks.every(c => !('usage' in c) && c.choices.length === 1));
  const calls = s.chunks.filter(c => c.choices[0].delta.tool_calls);
  assert.equal(calls.length, 1);
  const tc = calls[0].choices[0].delta.tool_calls[0];
  assert.equal(tc.index, 0); assert.match(tc.id, /^call_/); assert.equal(tc.type, 'function'); assert.equal(tc.function.name, 'set_price');
  assert.equal(typeof tc.function.arguments, 'string'); assert.deepEqual(JSON.parse(tc.function.arguments), { item: 'Burger', price: 9.5 });
  assert.deepEqual(s.chunks[s.chunks.length - 1].choices, [{ index: 0, delta: {}, finish_reason: 'tool_calls' }]);
  // while the Mac is thinking a comment line keeps the connection open
  _oaiTest.LIMITS.keepAliveMs = 200;
  try { s = await readStream(await pc('POST', BASE + '/chat/completions', { messages: U('PAUSE hello'), stream: true })); } finally { _oaiTest.LIMITS.keepAliveMs = 10000; }
  assert.ok(s.comments.length >= 2 && s.comments.every(c => c === ': keep-alive'), JSON.stringify(s.comments));
  assert.equal(s.chunks.map(c => c.choices[0].delta.content || '').join(''), 'Hello from the kitchen.');
  // the model fails half way: an error in the same shape inside the stream, then [DONE]
  s = await readStream(await pc('POST', BASE + '/chat/completions', { messages: U('FAIL please'), stream: true }));
  assert.equal(s.chunks[s.chunks.length - 1].error.code, 'ai_offline');
  isErr(await ask({ messages: U('FAIL please') }), 503, 'ai_offline');
});

test('nothing from a conversation is stored or logged: only which key, when, how many, how many tokens', async () => {
  _oaiTest.reset(L);
  const before = L.rows('SELECT * FROM tai_rdkey WHERE id=?', keyId)[0];
  const tools = [{ type: 'function', function: { name: 'note_order', description: 'Write down ' + SECRET, parameters: { type: 'object', properties: { what: { type: 'string', description: SECRET } } } } }];
  let r = await ask({ messages: [{ role: 'system', content: 'Secret menu: ' + SECRET }, { role: 'user', content: SECRET + ' hello' }], tools });
  assert.equal(r.status, 200);
  await readStream(await pc('POST', BASE + '/chat/completions', { messages: U(SECRET + ' hello'), tools, stream: true }));
  isErr(await ask({ messages: U(SECRET + ' FAIL') }), 503, 'ai_offline');
  isErr(await ask({ messages: U(SECRET), n: 3 }), 400, 'invalid_request_error');
  assert.ok(seen.some(q => JSON.stringify(q).includes(SECRET)), 'the model did get the words');
  // even when something unexpected breaks inside, the answer keeps its shape and the log gets nothing
  const real = L.findUser; let broke = 0;
  L.findUser = () => { broke++; throw new Error('boom ' + SECRET); };
  try { isErr(await ask({ messages: U(SECRET) }), 503, 'ai_offline'); } finally { L.findUser = real; }
  assert.equal(broke, 1);
  const words = /ZEBRA|kitchen|Secret menu|note_order/i;
  for (const t of L.rows("SELECT name FROM sqlite_master WHERE type='table'")) assert.ok(!words.test(JSON.stringify(L.rows('SELECT * FROM "' + t.name + '"'))), 'found conversation words in table ' + t.name);
  assert.ok(!words.test(JSON.stringify([...(L.oai ? [...L.oai.hits.keys()] : [])])));
  const now = L.rows('SELECT * FROM tai_rdkey WHERE id=?', keyId)[0];
  assert.deepEqual([now.uses - before.uses, now.fails - before.fails, now.tokens - before.tokens], [3, 1, 56]);   // 2 answered (28 tokens each), 1 failed; the refused one never reached the Mac
  assert.ok(now.last >= before.last);
  // on the Mac: nothing in its data folder, and its log has "ok, N tokens" but never the words
  await sleep(300);
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(tmp)) if (!f.endsWith('config.json')) assert.ok(!words.test(fs.readFileSync(f, 'utf8')), 'found conversation words in ' + f);
  assert.match(fs.readFileSync(path.join(tmp, 'mac.log'), 'utf8'), /restaurant chat: sample-tools:latest ok, 21 \+ 7 tokens/);
});

test('30 questions a minute per key, then 429 with Retry-After; another key is not held up', async () => {
  _oaiTest.reset(L);
  for (let i = 0; i < 30; i++) assert.equal((await ask('not json')).status, 400);
  const r = await ask({ messages: U('hello') });
  isErr(r, 429, 'rate_limit_exceeded');
  const wait = Number(r.headers.get('retry-after')); assert.ok(Number.isInteger(wait) && wait >= 1 && wait <= 60, 'Retry-After ' + wait);
  assert.equal((await pc('GET', BASE + '/models')).status, 200);   // looking at the model list is not a question
  const k2 = (await owner.call('POST', '/api/tai/keys/new', { name: 'Second Street Diner' })).data;
  assert.equal((await ask({ messages: U('hello') }, k2.key)).status, 200);
  assert.equal((await owner.call('POST', '/api/tai/keys/delete', { id: k2.id })).status, 200);
  isErr(await ask({ messages: U('hello') }, k2.key), 401, 'invalid_api_key');   // a deleted key is gone
  // many wrong keys from one place: locked out for a few minutes (the right key from elsewhere still works)
  _oaiTest.reset(L);
  for (let i = 0; i < 30; i++) assert.equal((await ask({ messages: U('x') }, 'rdk_' + 'B'.repeat(43), { 'cf-connecting-ip': '10.7.7.7' })).status, 401);
  const lock = await ask({ messages: U('x') }, key, { 'cf-connecting-ip': '10.7.7.7' }); isErr(lock, 429, 'rate_limit_exceeded'); assert.equal(lock.headers.get('retry-after'), '300');
  assert.equal((await ask({ messages: U('hello') })).status, 200);
  _oaiTest.reset(L);
});

test('the Mac is busy: 429 with Retry-After. No answer within the time limit: 504, and the Mac is told to stop', async () => {
  _oaiTest.reset(L); _oaiTest.LIMITS.ceilingMs = 1500;
  try {
    const first = ask({ messages: U('SLOW hello') });            // holds the Mac's one Restaurant Desk place (rawMax is 1 in this test)
    await until(() => slow.length === 1, 'the slow question to reach the model');
    const second = await ask({ messages: U('hello') });
    isErr(second, 429, 'rate_limit_exceeded'); assert.equal(second.headers.get('retry-after'), '5'); assert.match(second.data.error.message, /busy/);
    // the owner's own chat is not held up by it
    const mine = await owner.call('POST', '/api/tai/ask', { messages: [{ role: 'user', content: 'hello' }] }); assert.equal(mine.status, 200, JSON.stringify(mine.data));
    const t0 = Date.now(), r = await first;
    isErr(r, 504, 'ai_timeout'); assert.ok(Date.now() - t0 < 4000);
    const s = readStream(await pc('POST', BASE + '/chat/completions', { messages: U('SLOW again'), stream: true }).then(async x => { if (x.status !== 200) { slow.splice(0).forEach(f => f()); await sleep(400); return pc('POST', BASE + '/chat/completions', { messages: U('SLOW again'), stream: true }); } return x; }));
    const got = await s; assert.equal(got.chunks[got.chunks.length - 1].error.code, 'ai_timeout');   // streaming: the same error inside the stream
  } finally { _oaiTest.LIMITS.ceilingMs = 120000; slow.splice(0).forEach(f => f()); }
  await until(async () => { slow.splice(0).forEach(f => f()); return (await ask({ messages: U('hello') })).status === 200; }, 'the Mac to be free again');
});

test('renaming a login keeps its keys; deleting a login deletes them', async () => {
  await makeUser('cook', { apps: { ai: true } }); const cook = new Br('10.0.2.6'); await cook.login('cook');
  const k = (await cook.call('POST', '/api/tai/keys/new', { name: 'Cook Shack' })).data; assert.match(k.key, KEY_RE);
  L.ctx.storage.transactionSync(() => { const u = L.findUser('cook'); L.sql.exec('DELETE FROM users WHERE username=?', 'cook'); u.username = 'cook@example.com'; u.formerUsernames = ['cook']; L.saveUser(u); });
  const { moveName } = await import('../src/account-names.js'); moveName(L, 'cook', 'cook@example.com');
  assert.equal(L.rows('SELECT user FROM tai_rdkey WHERE id=?', k.id)[0].user, 'cook@example.com');
  assert.equal((await ask({ messages: U('hello') }, k.key)).status, 200);
  const r = await owner.call('POST', '/api/admin/delete', { username: 'cook@example.com' }); assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(L.rows('SELECT COUNT(*) n FROM tai_rdkey WHERE id=?', k.id)[0].n, 0);
  isErr(await ask({ messages: U('hello') }, k.key), 401, 'invalid_api_key');
  assert.equal((await ask({ messages: U('hello') })).status, 200);   // the other key is untouched
});

// This test has its OWN fresh server, one the real Mac program never talked to. (On the shared one, a "anything for me?" call the real
// program sent just before it was stopped could still be waiting on the server; it would swallow the next request and the answer
// would be "did not answer" after 30 seconds instead of the message under test. A fresh server has no such leftover: nothing to time.)
test('the Mac is not connected: 503 ai_offline. A Mac program from before 1.33.0: 503 that says to update Trivedi Home', async () => {
  const h2 = await start(); await fetch(h2.url + '/api/setup-needed'); const L2 = h2.inst('ledger|main'), keep = [h, L];
  let on = true, oldMac = null; const asked = [];
  try {
    h = h2; L = L2;   // makeUser, Br, pc and ask now talk to the fresh server
    await makeUser('owner2', { admin: true }); const boss = new Br('10.0.4.1'); await boss.login('owner2');
    const k2 = (await boss.call('POST', '/api/tai/keys/new', { name: 'Fresh Diner' })).data.key, macKey = (await boss.call('POST', '/api/studio/key', {})).data.key;
    assert.match(k2, KEY_RE);
    // no AI computer has ever connected
    let r = await ask({ messages: U('hello') }, k2); isErr(r, 503, 'ai_offline'); assert.match(r.data.error.message, /not connected/);
    r = await pc('POST', BASE + '/chat/completions', { messages: U('hello'), stream: true }, k2); assert.equal(r.status, 503);   // a stream that cannot start is a plain error, not a broken stream
    r = await pc('GET', BASE + '/models', undefined, k2); assert.deepEqual((await r.json()).data.map(m => m.id), ['trivediai']);   // "trivediai" always exists
    // an old Mac program: it answers every request it does not know with "Unknown request". One call at a time, so nothing is ever left waiting.
    const post = (p, body, extra) => fetch(h2.url + p, { method: 'POST', headers: { 'x-studio-key': macKey, 'x-ld': '1', 'content-type': 'application/octet-stream', ...extra }, body });
    oldMac = (async () => {
      while (on) {
        let p; try { p = await post('/api/studio-agent/poll', JSON.stringify({ version: '1.32.0' })); } catch (e) { await sleep(50); continue; }
        if (p.status !== 200) { await p.arrayBuffer(); continue; }
        const m = JSON.parse(Buffer.from(p.headers.get('x-studio-req'), 'base64url').toString()); await p.arrayBuffer(); asked.push(m.op);
        await post('/api/studio-agent/done', '', { 'x-studio-res': Buffer.from(JSON.stringify({ id: m.id, error: 'Unknown request' })).toString('base64url') });
      }
    })();
    const S2 = _studioTest.st(L2);
    await until(() => S2.seen > 0 && S2.waiters.length === 1, 'the old Mac program to be waiting for work');
    const t0 = Date.now();
    r = await ask({ messages: U('hello') }, k2); isErr(r, 503, 'ai_offline'); assert.match(r.data.error.message, /update Trivedi Home on the Mac/);
    assert.ok(Date.now() - t0 < 10000, 'answered at once, not after the 30-second wait');
    assert.deepEqual(asked, ['ai_raw_start']);
    await until(() => S2.waiters.length === 1, 'the old Mac program to be waiting again');
    r = await pc('GET', BASE + '/models', undefined, k2); assert.equal(r.status, 200); assert.deepEqual((await r.json()).data.map(m => m.id), ['trivediai']);
    assert.deepEqual(asked, ['ai_raw_start', 'ai_raw_models']);
  } finally {
    on = false; [h, L] = keep;
    const S2 = _studioTest.st(L2); for (const w of S2.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } for (const w of S2.pending.values()) clearTimeout(w.to);
    if (oldMac) await oldMac; h2.close();
  }
});
