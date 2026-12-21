// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/pos-intent.test.mjs
// "Ask Store POS" (Dec 21 2026, cloud/src/pos-intent.js, POST /api/tai/pos-intent): a sentence + a short item list go in, checked actions come out.
// Starts the REAL Mac program against the test server with a stand-in for Ollama (no AI, no network). Made-up people and items only.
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
import { checkAnswer, extractJson, cleanRequest } from '../src/pos-intent.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let h, L, owner, clerk, nopos, tmp, fake, fakeUrl, agent, seen = [], flaky = 0;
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
const ITEMS = [{ id: 'sku-aaa-1', name: 'Marlboro Red Carton', price: 95, stock: 4, cat: 'Cigarettes' }, { id: 'sku-aaa-2', name: 'Marlboro Red Pack', price: 9.5, stock: 40, cat: 'Cigarettes' },
  { id: 'sku-bbb-3', name: 'Juul Pod Mint', price: 18, stock: 6, cat: 'Vape' }, { id: 'sku-bbb-4', name: 'Juul Pod Mango', price: 18, stock: 2, cat: 'Vape' }, { id: 'sku-ccc-5', name: 'Red Bull 8oz', price: 3, stock: 10, cat: 'Drinks' }];
const ask = (who, text, extra) => who.call('POST', '/api/tai/pos-intent', { text, storeName: 'Sample Smoke', items: ITEMS, cats: ['Cigarettes', 'Vape', 'Drinks'], ...extra });
// Stand-in for Ollama: the sentence's first word says what the "AI" answers (numbers are the list numbers 1..5).
const A = {
  PRICE: { reply: 'Setting the carton to $89.99.', actions: [{ kind: 'price', ids: [1], set: 89.99 }] },
  PODS: { reply: 'Raising the pods by 50 cents.', actions: [{ kind: 'price', ids: [3, 4], add: 0.5 }] },
  PCT: { reply: 'Five percent up.', actions: [{ kind: 'price', ids: ['3', '4'], pct: 5 }] },
  STOCK: { reply: 'Adding 240.', actions: [{ kind: 'stock', ids: [5], add: 240, note: '20 cases x 12' }] },
  SETSTOCK: { reply: 'Count is 30.', actions: [{ kind: 'stock', ids: [5], set: 30 }] },
  BEST: { reply: 'Here is the week.', actions: [{ kind: 'question', ask: 'best_sellers', range: 'week' }] },
  MARL: { reply: 'Which one?', actions: [{ kind: 'clarify', question: 'Which Marlboro: Red carton or Red pack?', options: [1, 2] }] },
  INVENT: { reply: 'Done.', actions: [{ kind: 'price', ids: [1, 99, 'sku-zzz'], set: 80 }] },
  ALLINVENT: { reply: 'Done.', actions: [{ kind: 'price', ids: [77], set: 80 }] },
  NEGATIVE: { reply: 'Cheaper.', actions: [{ kind: 'price', ids: [5], add: -4 }] },
  HUGE: { reply: 'Wow.', actions: [{ kind: 'price', ids: [5], set: 500000 }] },
  CHAT: { reply: 'I can change prices and stock.', actions: [] },
};
function fakeOllama() {
  return http.createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'sample-coder:latest', size: 5 * 1024 ** 3 }] }));
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: [] }));
    if (req.url === '/api/chat' && req.method === 'POST') {
      let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
        const q = JSON.parse(b); seen.push(q);
        const said = (q.messages.find(m => m.role === 'user' && /The person says: /.test(m.content)) || { content: '' }).content, word = (/The person says: (\S+)/.exec(said) || [])[1];
        let content;
        if (word === 'GARBAGE') content = 'sorry I cannot';
        else if (word === 'FLAKY') content = q.messages.length < 4 ? 'not json at all' : '```json\n' + JSON.stringify(A.PRICE) + '\n```';   // right on the 2nd try
        else if (word === 'THINK') content = '<think>hmm {not json}</think> Sure! ' + JSON.stringify(A.PRICE) + ' hope that helps';
        else content = JSON.stringify(A[word] || A.CHAT);
        res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content }, done: true }));
      }); return;
    }
    res.end('{}');
  });
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true, apps: { ai: true } });
  await makeUser('clerk@example.com', { apps: { pos: true, ai: false, books: false } });   // Store POS only: no TrivediAI box needed
  await makeUser('nopos@example.com', { apps: { pos: false, ai: true, books: false } });
  owner = new Br('10.0.1.1'); await owner.login('owner1'); clerk = new Br('10.0.1.2'); await clerk.login('clerk@example.com'); nopos = new Br('10.0.1.3'); await nopos.login('nopos@example.com');
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'posint-'));
  fake = fakeOllama(); await new Promise(r => fake.listen(0, '127.0.0.1', r)); fakeUrl = 'http://127.0.0.1:' + fake.address().port;
  const key = (await owner.call('POST', '/api/studio/key', {})).data.key;
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ server: h.url, key, dataDir: path.join(tmp, 'data'), engine: { type: 'copy' }, ollama: fakeUrl, aiMax: 3, web: { enabled: false } }));
  agent = spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, stdio: 'ignore' });
  await until(async () => { const r = (await owner.call('GET', '/api/tai/status')).data; return r.online && r.models.length ? r : null; }, 'the Mac to connect');
});
after(async () => {
  if (agent) agent.kill('SIGKILL'); fake.closeAllConnections(); fake.close();
  const S = _studioTest.st(L); for (const w of S.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } for (const w of S.pending.values()) clearTimeout(w.to);
  await sleep(100); h.close(); fs.rmSync(tmp, { recursive: true, force: true });
});

test('price: set, add and percent pass through with the real ids (the AI is told numbers, the answer gets the ids back)', async () => {
  let r = await ask(clerk, 'PRICE change the price of Marlboro Red carton to $89.99');
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.deepEqual(r.data, { reply: 'Setting the carton to $89.99.', actions: [{ kind: 'price', ids: ['sku-aaa-1'], set: 89.99 }] });
  r = await ask(clerk, 'PODS raise all Juul pods by 50 cents'); assert.deepEqual(r.data.actions, [{ kind: 'price', ids: ['sku-bbb-3', 'sku-bbb-4'], add: 0.5 }]);
  r = await ask(clerk, 'PCT up 5 percent'); assert.deepEqual(r.data.actions, [{ kind: 'price', ids: ['sku-bbb-3', 'sku-bbb-4'], pct: 5 }]);
  const q = seen.at(-1); assert.match(q.messages.find(m => m.role === 'system').content, /JSON only/); assert.match(q.messages.at(-1).content, /3 \| Juul Pod Mint \| \$18\.00 \| stock 6 \| Vape/);
});
test('stock, question and clarify pass through; a chat sentence gives no actions', async () => {
  let r = await ask(owner, 'STOCK we got 20 cases of Red Bull'); assert.deepEqual(r.data.actions, [{ kind: 'stock', ids: ['sku-ccc-5'], add: 240, note: '20 cases x 12' }]);
  r = await ask(owner, 'SETSTOCK'); assert.deepEqual(r.data.actions, [{ kind: 'stock', ids: ['sku-ccc-5'], set: 30 }]);
  r = await ask(owner, 'BEST what sold most this week?', { items: [] }); assert.deepEqual(r.data.actions, [{ kind: 'question', ask: 'best_sellers', range: 'week' }]);
  r = await ask(owner, 'MARL change Marlboro Red'); assert.deepEqual(r.data.actions, [{ kind: 'clarify', question: 'Which Marlboro: Red carton or Red pack?', options: ['sku-aaa-1', 'sku-aaa-2'] }]);
  r = await ask(owner, 'CHAT hello'); assert.equal(r.status, 200); assert.deepEqual(r.data.actions, []); assert.ok(r.data.reply);
});
test('invented ids are dropped; if nothing real is left it becomes a clarify with no options, never a guess', async () => {
  let r = await ask(clerk, 'INVENT'); assert.deepEqual(r.data.actions, [{ kind: 'price', ids: ['sku-aaa-1'], set: 80 }], 'only the real item stays');
  r = await ask(clerk, 'ALLINVENT'); assert.equal(r.status, 200); assert.equal(r.data.actions.length, 1); assert.equal(r.data.actions[0].kind, 'clarify'); assert.deepEqual(r.data.actions[0].options, []);
});
test('out-of-range money is refused: a price below zero or above 100000 never comes out', async () => {
  let r = await ask(clerk, 'NEGATIVE'); assert.equal(r.data.actions[0].kind, 'clarify'); assert.match(r.data.reply, /below zero/);
  r = await ask(clerk, 'HUGE'); assert.equal(r.status, 502, 'a price over 100000 is a bad answer, asked once more, then an error'); assert.ok(r.data.error);
});
test('bad JSON is asked again once; still bad gives an error; words, fences and <think> around the JSON are fine', async () => {
  const n0 = seen.length; let r = await ask(clerk, 'FLAKY'); assert.equal(r.status, 200); assert.equal(seen.length - n0, 2, 'one retry'); assert.deepEqual(r.data.actions, A.PRICE.actions.map(a => ({ ...a, ids: ['sku-aaa-1'] })));
  const n1 = seen.length; r = await ask(clerk, 'GARBAGE'); assert.equal(r.status, 502); assert.equal(seen.length - n1, 2, 'asked twice, no more'); assert.match(r.data.error, /clear answer/);
  r = await ask(clerk, 'THINK'); assert.equal(r.status, 200); assert.equal(r.data.actions[0].set, 89.99);
});
test('no Store POS on the login gives 403; signed out gives 401; bad requests give 400', async () => {
  assert.equal((await ask(nopos, 'PRICE x')).status, 403); assert.equal((await ask(new Br('10.0.1.9'), 'PRICE x')).status, 401);
  assert.equal((await ask(clerk, '   ')).status, 400); assert.equal((await ask(clerk, 'PRICE', { items: Array.from({ length: 301 }, (_, i) => ({ id: 'x' + i, name: 'n' })) })).status, 400);
  assert.equal((await ask(clerk, 'x'.repeat(501))).status, 400);
});
test('the checks themselves: numbers, ids and shapes', () => {
  const q = cleanRequest({ text: 'x', items: [{ id: 'a', name: 'A', price: 10, stock: 1 }, { id: 'b', name: 'B', price: '5.50' }] });
  assert.deepEqual(q.items.map(i => i.price), [10, 5.5]);
  assert.equal(checkAnswer({ reply: 'r', actions: [{ kind: 'price', ids: [1], set: 1, add: 2 }] }, q).ok, false, 'two of set/add/pct');
  assert.equal(checkAnswer({ reply: 'r', actions: [{ kind: 'price', ids: [1], pct: -101 }] }, q).ok, false);
  assert.equal(checkAnswer({ reply: 'r', actions: [{ kind: 'stock', ids: [1], add: 100001 }] }, q).ok, false);
  assert.equal(checkAnswer({ reply: 'r', actions: [{ kind: 'delete', ids: [1] }] }, q).ok, false, 'unknown kind');
  assert.equal(checkAnswer({ reply: 'r', actions: [{ kind: 'question', ask: 'customers' }] }, q).ok, false);
  assert.deepEqual(checkAnswer({ reply: 'r', actions: [{ kind: 'stock', ids: ['#2'], add: -3 }] }, q).actions, [{ kind: 'stock', ids: ['b'], add: -3 }]);
  assert.equal(extractJson('no braces'), null); assert.deepEqual(extractJson('x {"a":1} y'), { a: 1 });
});
test('rate limit: about 30 a minute per login', async () => {
  L.posIntentHits = new Map(); let last; for (let i = 0; i < 31; i++) last = await ask(owner, 'CHAT hi', { items: [] });
  assert.equal(last.status, 429); L.posIntentHits = new Map();
});
test('the log says who and how long, never the items', () => {
  const lines = L.sql.exec("SELECT line FROM log WHERE line LIKE '%ask store pos%'").toArray().map(r => r.line).join('\n');
  assert.match(lines, /clerk@example\.com ask store pos: \d+ letters/); assert.ok(!/Marlboro|Juul|sku-/.test(lines));
});
test('the Mac is off: 503 with plain words', async () => {
  const S = _studioTest.st(L); S.seen = 0; agent.kill('SIGKILL'); await sleep(200); S.seen = 0;
  const r = await ask(clerk, 'PRICE x'); assert.equal(r.status, 503); assert.match(r.data.error, /AI computer is not answering/);
});
