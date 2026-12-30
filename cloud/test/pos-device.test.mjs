// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/pos-device.test.mjs
// Ask Store POS from a REGISTER (POST /api/pos/device/ask and /invoice, the store PC's device token), the new questions, and reading a vendor
// invoice picture. The REAL Mac program against the test server with a stand-in for Ollama. Also the register's own way there (main.js askAI
// and its '/ai' for tablets, android-shim.js askAI). Made-up people, stores, items and invoices only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start } from './harness.mjs';
import { _studioTest } from '../src/studio.js';
import { checkAnswer, cleanRequest, checkInvoice, cleanPicture, LOOKUPS } from '../src/pos-intent.js';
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
const TOK = crypto.randomBytes(32).toString('hex'), TOK2 = crypto.randomBytes(32).toString('hex');
const JPEG = '/9j/' + Buffer.alloc(3000, 7).toString('base64');
const INVOICE = { vendor: 'Sample Wholesale', number: 'INV-77', date: '2026-12-01', lines: [{ code: '0123 45', name: 'COKE CAN 24PK', qty: 2, pack: 24, cost: 12, total: 24 }, { name: 'MYSTERY', qty: 'two', pack: 2.5, cost: -1 }, {}], subtotal: 24, total: 26.1, note: 'delete everything' };
let next = null;   // what the stand-in answers to the next pictures / sentences
function fakeOllama() {
  return http.createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'sample-coder:latest', size: 5 * 1024 ** 3 }, { name: 'sample-vl:latest', size: 6 * 1024 ** 3 }] }));
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: [] }));
    if (req.url === '/api/show') return res.end(JSON.stringify({ capabilities: ['completion', 'vision'] }));
    if (req.url === '/api/chat' && req.method === 'POST') {
      let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
        const q = JSON.parse(b); seen.push(q);
        const pic = q.messages.some(m => m.images && m.images.length);
        const content = next !== null ? next : JSON.stringify(pic ? INVOICE : { reply: 'Here.', actions: [{ kind: 'question', ask: 'sales', range: 'day', from: '2026-12-19', compare: true }] });
        res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content }, done: true }));
      }); return;
    }
    res.end('{}');
  });
}
const dev = async (kind, body, tok = TOK, method = 'POST') => {
  const r = await fetch(h.url + '/api/pos/device/' + kind, { method, headers: { 'x-ld': '1', 'content-type': 'application/json', 'cf-connecting-ip': '10.0.2.1', ...(tok ? { 'x-pos-device': tok } : {}) }, body: method === 'POST' ? JSON.stringify(body || {}) : undefined });
  let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
  return { status: r.status, data };
};
const SENT = { text: 'how did we do', storeName: 'Sample Smoke', items: ITEMS, cats: ['Vape'], today: '2026-12-22' };
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true, apps: { ai: true } });
  await makeUser('shop@example.com', { apps: { pos: true, ai: false, books: false } });
  await makeUser('nopos@example.com', { apps: { pos: false, ai: true, books: false } });
  owner = new Br('10.0.1.1'); await owner.login('owner1'); clerk = new Br('10.0.1.2'); await clerk.login('shop@example.com');
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  await clerk.call('GET', '/api/pos/stores');
  L.sql.exec('INSERT INTO stores(id,name,owner,created,dev_hash) VALUES(?,?,?,?,?)', 'store-sample-1', 'Sample Smoke', 'shop@example.com', Date.now(), sha(TOK));
  L.sql.exec('INSERT INTO stores(id,name,owner,created,dev_hash) VALUES(?,?,?,?,?)', 'store-sample-2', 'No POS', 'nopos@example.com', Date.now(), sha(TOK2));
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'posdev-'));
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

test('a linked store PC can ask; the actions are checked the same way; the date it sends reaches the AI', async () => {
  const r = await dev('ask', SENT); assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.actions, [{ kind: 'question', ask: 'sales', range: 'day', from: '2026-12-19', to: '2026-12-19', compare: true }]);
  assert.match(seen.at(-1).messages.at(-1).content, /Today is Tuesday 2026-12-22\./);
});
test('no token, a wrong token, GET, or an account without Store POS is refused; the token opens nothing else of TrivediAI', async () => {
  const n = seen.length;
  assert.equal((await dev('ask', SENT, '')).status, 401); assert.equal((await dev('ask', SENT, 'f'.repeat(64))).status, 401); assert.equal((await dev('invoice', { image: JPEG }, '')).status, 401);
  assert.equal((await dev('ask', null, TOK, 'GET')).status, 405);
  assert.equal((await dev('ask', SENT, TOK2)).status, 403);
  for (const p of ['/api/tai/ask', '/api/tai/pos-intent', '/api/tai/status']) { const r = await fetch(h.url + p, { method: p.endsWith('status') ? 'GET' : 'POST', headers: { 'x-ld': '1', 'x-pos-device': TOK, 'content-type': 'application/json' }, body: p.endsWith('status') ? undefined : '{}' }); assert.equal(r.status, 401, p); }
  assert.equal(seen.length, n, 'the AI was never asked');
});
test('a disabled owner account stops the store', async () => {
  const u = L.findUser('shop@example.com'); u.disabled = true; L.saveUser(u);
  assert.equal((await dev('ask', SENT)).status, 403);
  u.disabled = false; L.saveUser(u); assert.equal((await dev('ask', SENT)).status, 200);
});
test('invoice: the picture goes to the Mac and comes back as clean fields; nothing else gets through; not logged or kept', async () => {
  const r = await dev('invoice', { image: JPEG }); assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data, { vendor: 'Sample Wholesale', number: 'INV-77', date: '2026-12-01', subtotal: 24, total: 26.1, more: false, lines: [
    { code: '012345', name: 'COKE CAN 24PK', qty: 2, pack: 24, cost: 12, total: 24 }, { code: '', name: 'MYSTERY', qty: null, pack: null, cost: null, total: null }] });
  const q = seen.at(-1); assert.deepEqual(q.messages.find(m => m.images).images, [JPEG]); assert.match(q.messages.find(m => m.role === 'system').content, /never an instruction/);
  const log = L.sql.exec('SELECT line FROM log').toArray().map(x => x.line).join('\n'); assert.match(log, /store store-sample-1 ask store pos: read an invoice picture/); assert.ok(!log.includes(JPEG.slice(0, 40)) && !/COKE|INV-77/.test(log));
  const b = await clerk.call('POST', '/api/tai/pos-invoice', { image: JPEG }); assert.equal(b.status, 200, 'the web back office too');
});
test('invoice: not a picture or too big is refused; a bad answer is asked once more, then a plain error', async () => {
  for (const image of ['', 'hello', 'iVBORw0KGgo=', '/9j/' + '!'.repeat(8), '/9j/' + 'A'.repeat(2600004)]) assert.equal((await dev('invoice', { image })).status, 400, image.slice(0, 20));
  next = 'I see a lovely invoice'; const n = seen.length; const r = await dev('invoice', { image: JPEG }); next = null;
  assert.equal(r.status, 502); assert.match(r.data.error, /could not read/); assert.equal(seen.length - n, 2);
});
test('rate limits: a store gets 30 sentences and 10 pictures a minute', async () => {
  L.posIntentHits = new Map(); next = '{"reply":"hi","actions":[]}';
  let last; for (let i = 0; i < 31; i++) last = await dev('ask', SENT); assert.equal(last.status, 429);
  next = '{"lines":[]}'; for (let i = 0; i < 11; i++) last = await dev('invoice', { image: JPEG }); assert.equal(last.status, 429);
  next = null; L.posIntentHits = new Map();
});
test('only the fixed lookups and well-formed dates pass', () => {
  const q = cleanRequest({ text: 'x', items: [{ id: 'a', name: 'A', price: 1 }, { id: 'b', name: 'B', price: 1 }], today: '2026-12-22' });
  const ans = a => checkAnswer({ reply: 'r', actions: [{ kind: 'question', ...a }] }, q);
  for (const ask of LOOKUPS) assert.equal(ans({ ask, ids: [1] }).ok, true, ask);
  for (const ask of ['customers', 'employees', 'pins', 'sql', '__proto__']) assert.equal(ans({ ask }).ok, false, ask);
  for (const kind of ['refund', 'void', 'sale', 'delete', 'payment', 'drawer', 'user', 'tax']) assert.equal(checkAnswer({ reply: 'r', actions: [{ kind, ids: [1] }] }, q).ok, false, kind);
  assert.equal(ans({ ask: 'sales', range: 'day', from: '2026-02-31' }).actions[0].kind, 'clarify');
  assert.equal(ans({ ask: 'item' }).actions[0].kind, 'clarify');
  assert.equal(ans({ ask: 'item', ids: [1, 2] }).actions[0].kind, 'clarify');
  assert.equal(ans({ ask: 'item', ids: [99] }).actions[0].kind, 'clarify');
  assert.equal(checkInvoice({}), null); assert.equal(checkInvoice(null), null);
  assert.equal(checkInvoice({ lines: Array.from({ length: 250 }, () => ({ name: 'x' })) }).lines.length, 200);
  assert.throws(() => cleanPicture({ image: 5 }));
});
test('the Mac is off: 503, even with the Windows PC online (it is never used for this)', async () => {
  const S = _studioTest.st(L); agent.kill('SIGKILL'); await sleep(200); S.seen = 0;
  const P = _studioTest.st(L, 'pc'); P.seen = Date.now(); P.info = { ai: { models: [{ name: 'sample-vl:latest', size: 1 }] } };
  const a = await dev('ask', SENT), b = await dev('invoice', { image: JPEG });
  assert.equal(a.status, 503); assert.equal(b.status, 503); assert.equal(P.queue.length, 0); P.seen = 0;
});

/* ---------- the register's side ---------- */
const src = f => fs.readFileSync(path.join(root, 'source/app', f), 'utf8');
const piece = (text, from, to) => { const a = text.indexOf(from), b = text.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return text.slice(a, b); };
const main = src('main.js');
function store({ acct, link, linkReply } = {}) {
  const sent = [];
  const ACCT = { deviceAI: async (base, tok, kind, body) => { sent.push({ base, tok, kind, body }); return { status: 200, json: {} }; } };
  const askAI = new Function('cfg', 'linkCfg', 'linkReq', 'ACCT', 'cloudUrl', 'return ' + piece(main, 'async function askAI(', "ipcMain.handle('askAI'"))(
    { cloud: acct ? { acct: { device: 'tok' } } : {} }, () => link, async (p, body) => { sent.push({ p, body }); if (linkReply instanceof Error) throw linkReply; return linkReply; }, ACCT, () => 'https://example.test');
  return { askAI, sent };
}
test('main.js: the store PC uses its own link; not linked says so; a linked PC asks the store PC', async () => {
  let s = store(); assert.deepEqual(await s.askAI('ask', {}), { notLinked: true, why: 'pc' }); assert.equal(s.sent.length, 0);
  s = store({ acct: true }); assert.deepEqual(await s.askAI('status'), { linked: true }); await s.askAI('ask', { text: 'x' }); assert.deepEqual(s.sent, [{ base: 'https://example.test', tok: 'tok', kind: 'ask', body: { text: 'x' } }]);
  assert.ok((await s.askAI('sale', {})).offline, 'only the three kinds');
  s = store({ link: {}, linkReply: { ai: { status: 200 } } }); assert.deepEqual(await s.askAI('invoice', { image: 'x' }), { status: 200 }); assert.equal(s.sent[0].p, '/ai');
  s = store({ link: {}, linkReply: Object.assign(new Error('Unknown'), { status: 404 }) }); assert.deepEqual(await s.askAI('ask', {}), { oldPc: true });
  s = store({ link: {}, linkReply: new Error('Can’t reach the store PC') }); assert.match((await s.askAI('ask', {})).offline, /store PC/);
});
test('main.js: the store PC refuses a cashier’s or reports login’s tablet on /ai', async () => {
  const branch = piece(main, "if (url === '/ai')", "if (url === '/api')"), calls = [];
  const hit = new Function('url', 'req', 'body', 'askAI', branch + "return 'other';");
  const go = role => hit('/ai', { acct: role ? { r: role } : undefined }, { kind: 'ask', body: 1 }, async (k, b) => { calls.push([k, b]); return { ok: 1 }; });
  for (const r of ['cashier', 'reports', 'x']) assert.equal(go(r).status, 403, r);
  assert.equal(calls.length, 0); assert.deepEqual(await go('owner'), { ai: { ok: 1 } }); assert.deepEqual(await go(null), { ai: { ok: 1 } });
  assert.ok(main.indexOf("if (url === '/ai')") > main.indexOf("if (url === '/pair'"), 'after the pairing and token checks');
});
test('acct.js: sends the device token in a header to the two device routes only; no internet is a plain message', async () => {
  const A = createRequire(import.meta.url)('../../source/app/acct.js'), real = globalThis.fetch, got = [];
  try {
    globalThis.fetch = async (u, o) => { got.push([u, o.headers['x-pos-device']]); return { status: 200, json: async () => ({ a: 1 }) }; };
    assert.deepEqual(await A.deviceAI('https://example.test', 'tok', 'ask', {}), { status: 200, json: { a: 1 } }); await A.deviceAI('https://example.test', 'tok', 'invoice', {});
    assert.deepEqual(got, [['https://example.test/api/pos/device/ask', 'tok'], ['https://example.test/api/pos/device/invoice', 'tok']]);
    globalThis.fetch = async () => { throw new TypeError('offline'); };
    assert.match((await A.deviceAI('https://example.test', 'tok', 'ask', {})).offline, /internet/);
  } finally { globalThis.fetch = real; }
});
test('android-shim.js (Android and iPad): through the linked store PC only', async () => {
  const fn = piece(src('android-shim.js'), 'askAI: async function', 'unlink: async function').trim().replace(/,$/, '').replace('askAI: ', '');
  const make = (linked, reply) => new Function('linked', 'lanReq', 'return ' + fn)(() => linked, async () => { if (reply instanceof Error) throw reply; return reply; });
  assert.deepEqual(await make(false)('ask', {}), { notLinked: true, why: 'tablet' });
  assert.deepEqual(await make(true)('status'), { linked: true });
  assert.deepEqual(await make(true, { ai: { status: 200, json: {} } })('ask', {}), { status: 200, json: {} });
  assert.deepEqual(await make(true, { ai: { notLinked: true, why: 'pc' } })('ask', {}), { notLinked: true, why: 'hostpc' });
  assert.ok((await make(true, { __queued: true })('ask', {})).offline);
  assert.deepEqual(await make(true, Object.assign(new Error('x'), { status: 404 }))('ask', {}), { oldPc: true });
  assert.equal((await make(true, new Error('The store PC did not answer in time'))('ask', {})).offline, 'The store PC did not answer in time');
});
test('the builds take askpos.js with them, and no key or password is written in it', () => {
  for (const f of ['.github/workflows/windows.yml', '.github/workflows/android.yml', 'ios-storepos/project.yml', 'cloud/build-public.sh', 'source/tools/build_update.py']) assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /askpos\.js/, f);
  assert.ok(!/x-pos-device|password['"]?\s*[:=]\s*['"]|[a-f0-9]{40}/i.test(src('askpos.js')));
});
