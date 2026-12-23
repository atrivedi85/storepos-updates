// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/pos-voice.test.mjs
// Speaking to Ask Store POS, the website side: POST /api/tai/pos-voice (web back office) and /api/pos/device/voice (a register, through its
// store PC's token). A fake AI PC connects over the real /api/ai-pc WebSocket. Made-up stores and people, silent audio.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
const require = createRequire(import.meta.url);
const { WebSocket: WS } = createRequire('/opt/npm-tools/node_modules/')('ws');
const ACCT = require('../../source/app/acct.js');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';

let h, L, ai = null, asked = [];
const AIKEY = crypto.randomBytes(32).toString('hex'), TOK = crypto.randomBytes(32).toString('hex'), TOK2 = crypto.randomBytes(32).toString('hex'), sleep = ms => new Promise(r => setTimeout(r, ms));
const wav = sec => { const n = Math.round(16000 * sec), b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b.toString('base64'); };
function connect(status) {
  return new Promise(res => {
    const ws = ai = new WS(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status })); setTimeout(res, 100); });
    ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.t !== 'job') return; asked.push({ path: m.path, body: m.body });
      ws.send(JSON.stringify({ t: 'done', id: m.id, result: { text: 'Coke two for five dollars.' } })); });
  });
}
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
const dev = async (body, tok = TOK) => {
  const r = await fetch(h.url + '/api/pos/device/voice', { method: 'POST', headers: { 'x-ld': '1', 'content-type': 'application/json', 'cf-connecting-ip': '10.0.2.1', ...(tok ? { 'x-pos-device': tok } : {}) }, body: JSON.stringify(body || {}) });
  let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
  return { status: r.status, data };
};
let shop, nopos;
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  const C = L.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); L.setCfg(C);
  await makeUser('owner1', { admin: true }); await makeUser('shop@example.com', { apps: { pos: true, ai: false } }); await makeUser('nopos@example.com', { apps: { pos: false, ai: true } });
  shop = new Br('10.0.1.2'); await shop.login('shop@example.com'); nopos = new Br('10.0.1.3'); await nopos.login('nopos@example.com');
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  await shop.call('GET', '/api/pos/stores');
  L.sql.exec('INSERT INTO stores(id,name,owner,created,dev_hash) VALUES(?,?,?,?,?)', 'store-sample-1', 'Sample Smoke', 'shop@example.com', Date.now(), sha(TOK));
  L.sql.exec('INSERT INTO stores(id,name,owner,created,dev_hash) VALUES(?,?,?,?,?)', 'store-sample-2', 'No POS', 'nopos@example.com', Date.now(), sha(TOK2));
});
after(() => { try { ai && ai.close(); } catch (e) { /* closed */ } h.close(); });
const PLAIN = 'Speaking is not available right now. You can type it.';

test('who may: signed in with Store POS on the login, or the store PC token of such a store', async () => {
  assert.equal((await new Br('10.0.1.9').call('POST', '/api/tai/pos-voice', { audio: wav(1) })).status, 401);
  assert.equal((await nopos.call('POST', '/api/tai/pos-voice', { audio: wav(1) })).status, 403);
  assert.equal((await dev({ audio: wav(1) }, null)).status, 401);
  assert.equal((await dev({ audio: wav(1) }, crypto.randomBytes(32).toString('hex'))).status, 401);
  assert.equal((await dev({ audio: wav(1) }, TOK2)).status, 403);
});

test('AI PC off, or its program too old: a plain message', async () => {
  let r = await shop.call('POST', '/api/tai/pos-voice', { audio: wav(1) }); assert.equal(r.status, 503); assert.equal(r.data.error, PLAIN);
  r = await dev({ audio: wav(1) }); assert.equal(r.status, 503); assert.equal(r.data.error, PLAIN);
  await connect({ ok: true, hasText: true }); r = await dev({ audio: wav(1) }); assert.equal(r.status, 503); assert.equal(r.data.error, PLAIN); assert.deepEqual(asked, []);
});

test('words come back; hint travels (cut to 400); nothing but who and how long is logged; size, format and per-minute limits', async () => {
  ai.close(); await sleep(150); asked = []; await connect({ ok: true, transcribe: true });
  const audio = wav(2);
  let r = await shop.call('POST', '/api/tai/pos-voice', { audio, hint: 'Marlboro, Juul\n' + 'x'.repeat(900) }); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.text, 'Coke two for five dollars.');
  assert.equal(asked[0].path, '/api/ai/transcribe'); assert.equal(asked[0].body.audio, audio); assert.equal(asked[0].body.hint.length, 400); assert.ok(!asked[0].body.hint.includes('\n'));
  // the register's own way there (acct.js deviceAI)
  const d = await ACCT.deviceAI(h.url, TOK, 'voice', { audio }); assert.equal(d.status, 200); assert.equal(d.json.text, 'Coke two for five dollars.');
  const log = L.rows('SELECT line FROM log').map(x => x.line).join('\n'); assert.ok(!log.includes(audio.slice(60, 160))); assert.ok(!/five dollars/.test(log));
  asked = [];
  assert.equal((await dev({ audio: wav(62) })).status, 413); assert.equal((await dev({ audio: 'aGVsbG8=' })).status, 400); assert.equal((await dev({})).status, 400); assert.equal(asked.length, 0);
  let last; for (let i = 0; i < 10; i++) last = await dev({ audio });
  assert.equal(last.status, 429);
});
