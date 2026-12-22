// Voice to text, the website side (cloud/src/speech.js): Ledger Desk, TrivediAI and Hotel Desk send a recording to the owner's AI PC.
// A fake AI PC connects over the real /api/ai-pc WebSocket (like cloud/test/hotel-ai.test.mjs). Made-up people, silent audio.
// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/speech-relay.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
const { WebSocket: WS } = createRequire('/opt/npm-tools/node_modules/')('ws');
const { viaLedger, OFF_TEXT } = await import('../src/hotel-ai.js');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';

let h, L, ai = null, asked = [];
const AIKEY = crypto.randomBytes(32).toString('hex'), sleep = ms => new Promise(r => setTimeout(r, ms));
const wav = sec => { const n = 16000 * sec, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b.toString('base64'); };
function connect(status) {
  return new Promise(res => {
    const ws = ai = new WS(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status })); setTimeout(res, 100); });
    ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.t !== 'job') return; asked.push({ path: m.path, body: m.body });
      if (m.path === '/api/ai/transcribe') ws.send(JSON.stringify({ t: 'done', id: m.id, result: { text: 'Call the plumber about room 12.' } }));
      else ws.send(JSON.stringify({ t: 'done', id: m.id, error: 'unexpected ' + m.path })); });
  });
}
const CO = 'c-0123456789abcdef.json';   // the company open in Ledger Desk (the AI needs a yes for it: ai-consent.js)
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  hdr(extra) { return { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...extra }; }
  async call(method, p, body) {
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers: this.hdr({ ...(body ? { 'content-type': 'application/json' } : {}), ...(p === '/api/ai/transcribe' ? { 'x-ld-co': CO } : {}) }), body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
let owner, books, nobody;
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  const C = L.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); L.setCfg(C);
  await makeUser('owner1', { admin: true }); await makeUser('books1', { apps: { books: true } }); await makeUser('plain1', { apps: { hotel: true } });
  owner = new Br('10.0.1.1'); await owner.login('owner1'); books = new Br('10.0.1.2'); await books.login('books1'); nobody = new Br('10.0.1.3'); await nobody.login('plain1');
  assert.equal((await books.call('POST', '/api/me/ai-use', { file: CO, on: true })).status, 200);
});
after(() => { try { ai && ai.close(); } catch (e) { /* closed */ } h.close(); });

test('not signed in: Ledger Desk and TrivediAI refuse', async () => {
  const anon = new Br('10.0.1.9');
  assert.equal((await anon.call('POST', '/api/ai/transcribe', { audio: wav(1) })).status, 401);
  assert.equal((await anon.call('POST', '/api/tai/transcribe', { audio: wav(1) })).status, 401);
});

test('AI PC off: a plain message, and the status says the button should stay hidden', async () => {
  let r = await books.call('POST', '/api/ai/transcribe', { audio: wav(1) }); assert.equal(r.status, 503); assert.equal(r.data.off, true); assert.match(r.data.error, /AI PC is off/);
  assert.equal((await books.call('GET', '/api/ai/transcribe/status')).data.can, false);
  assert.equal((await owner.call('GET', '/api/tai/transcribe')).data.can, false);
  await assert.rejects(() => viaLedger(h.env, 'hotelV')('transcribe', { audio: wav(1) }), e => e.off === true && e.code === 503);
  assert.equal((await viaLedger(h.env, 'hotelV')('transcribeStatus', {})).can, false);
});

test('an old AI PC program (no transcribe flag): "update the AI PC program"', async () => {
  await connect({ ok: true, hasText: true, hasVision: true, pdfstudioScan: true, reply: true });
  const r = await books.call('POST', '/api/ai/transcribe', { audio: wav(1) }); assert.equal(r.status, 503); assert.equal(r.data.update, true); assert.match(r.data.error, /needs an update/);
  assert.equal((await books.call('GET', '/api/ai/transcribe/status')).data.can, false);
  await assert.rejects(() => viaLedger(h.env, 'hotelV')('transcribe', { audio: wav(1) }), e => e.update === true);
  assert.deepEqual(asked, []);
});

test('a new AI PC: Ledger Desk, TrivediAI and Hotel Desk get the words; the hint and language travel along; nothing but who / how long is logged', async () => {
  ai.close(); await sleep(150); asked = [];
  await connect({ ok: true, hasText: true, hasVision: true, pdfstudioScan: true, reply: true, transcribe: true });
  const audio = wav(2);
  let r = await books.call('POST', '/api/ai/transcribe', { audio, hint: 'Room 12, Maria', lang: 'en' }); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.text, 'Call the plumber about room 12.');
  assert.equal(asked[0].path, '/api/ai/transcribe'); assert.equal(asked[0].body.audio, audio); assert.equal(asked[0].body.hint, 'Room 12, Maria');
  assert.equal((await books.call('GET', '/api/ai/transcribe/status')).data.can, true);
  r = await owner.call('POST', '/api/tai/transcribe', { audio }); assert.equal(r.status, 200); assert.equal(r.data.text, 'Call the plumber about room 12.');
  assert.equal((await owner.call('GET', '/api/tai/transcribe')).data.can, true);
  assert.equal((await nobody.call('POST', '/api/tai/transcribe', { audio })).status, 403);   // TrivediAI is not turned on for this login
  const hv = viaLedger(h.env, 'hotelV'); assert.equal((await hv('transcribe', { audio, hint: 'Front desk: 214' })).text, 'Call the plumber about room 12.'); assert.equal((await hv('transcribeStatus', {})).can, true);
  const log = L.rows('SELECT line FROM log').map(x => x.line).join('\n'); assert.ok(!log.includes(audio.slice(40, 120))); assert.ok(!/plumber/.test(log)); assert.match(log, /voice to text on the AI PC/);
});

test('too big (over 3 minutes), not a WAV, nothing sent: refused without bothering the AI PC; and a rate limit per person', async () => {
  asked = [];
  assert.equal((await books.call('POST', '/api/ai/transcribe', { audio: wav(181) })).status, 413);
  assert.equal((await owner.call('POST', '/api/tai/transcribe', { audio: wav(181) })).status, 413);
  assert.equal((await books.call('POST', '/api/ai/transcribe', { audio: Buffer.from('plain text, not audio, nope nope nope').toString('base64') })).status, 400);
  assert.equal((await books.call('POST', '/api/ai/transcribe', {})).status, 400);
  assert.equal((await books.call('POST', '/api/ai/transcribe', { audio: wav(180) })).status, 200);   // exactly 3 minutes works
  await assert.rejects(() => viaLedger(h.env, 'hotelV')('transcribe', { audio: wav(181) }), e => e.code === 413);
  asked = []; let last = 200, n = 0; for (; n < 30 && last === 200; n++) last = (await books.call('POST', '/api/ai/transcribe', { audio: wav(1) })).status; assert.equal(last, 429);
  assert.equal((await owner.call('POST', '/api/tai/transcribe', { audio: wav(1) })).status, 200);   // another person is not affected
});
