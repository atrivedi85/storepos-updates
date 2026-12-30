// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/nes-shelf.test.mjs
// Retro Duo's private family shelf (cloud/src/nes-shelf.js): never public, owner in charge. The "game" here is made-up bytes.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', GAME = Buffer.concat([Buffer.from('NES\x1a', 'latin1'), crypto.randomBytes(2100000)]);
let h, L;
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async f(p, o = {}) { const r = await fetch(h.url + p, { redirect: 'manual', ...o, headers: { 'x-ld': '1', 'x-duo': '1', 'cf-connecting-ip': this.ip, 'user-agent': 'Mozilla/5.0 (iPhone) Safari/600', cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...o.headers } }); for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; this.last = c; } return r; }
  async login(u) { assert.equal((await this.f('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, auth: await V.authFor(u, PW) }) })).status, 200); }
  post(p, b) { return this.f('/nes/shelf' + p, { method: 'POST', body: JSON.stringify(b || {}) }); }
  async see() { return (await this.f('/nes/shelf')).json(); }
}
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
let owner, staff, kid, any;
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); await makeUser('owner1', { admin: true }); await makeUser('staff1', {}); owner = new Br('1'); staff = new Br('2'); kid = new Br('3'); any = new Br('4'); await owner.login('owner1'); await staff.login('staff1'); });
after(() => h.close());
const put = (who, body = GAME) => who.f('/nes/shelf/file?name=64-in-1.nes', { method: 'PUT', body });

test('only the owner can put a game there; strangers and staff see nothing', async () => {
  for (const w of [staff, any]) assert.equal((await put(w)).status, 404);
  assert.equal((await put(owner, Buffer.alloc(5000))).status, 400, 'not a game file');
  assert.equal((await owner.f('/nes/shelf/file', { method: 'PUT', body: GAME, headers: { 'x-duo': '' } })).status, 403); assert.equal((await owner.f('/nes/shelf/file', { method: 'PUT', body: GAME, headers: { origin: 'https://evil.example' } })).status, 403);
  const r = await put(owner); assert.equal(r.status, 200); const s = await r.json(); assert.equal(s.name, '64-in-1.nes'); assert.match(s.key, /^[a-f0-9]{48}$/);
  for (const w of [staff, any]) { assert.deepEqual(await w.see(), { owner: false, name: '', size: 0 }); assert.equal((await w.f('/nes/shelf/file')).status, 404); for (const p of ['/remove', '/link', '/drop']) assert.equal((await w.post(p, { on: true })).status, 404); }
  assert.ok(Buffer.from(await (await owner.f('/nes/shelf/file')).arrayBuffer()).equals(GAME), 'every byte, in order');
});
test('the family link lets a device in for good; removing it or the game shuts it out', async () => {
  const key = (await owner.see()).key; assert.equal((await any.post('/join', { key: 'f'.repeat(48) })).status, 404); assert.equal((await any.f('/nes/shelf/file')).status, 404);
  assert.equal((await kid.post('/join', { key })).status, 200); assert.match(kid.last, /HttpOnly; Secure; SameSite=Strict/); const k = await kid.see(); assert.deepEqual(k, { owner: false, name: '64-in-1.nes', size: GAME.length }, 'no link and no device list for the family');
  const r = await kid.f('/nes/shelf/file'); assert.equal(r.headers.get('cache-control'), 'private, no-store'); assert.ok(Buffer.from(await r.arrayBuffer()).equals(GAME)); assert.equal((await kid.post('/link', { on: true })).status, 404);
  await kid.post('/join', { key }); let o = await owner.see(); assert.equal(o.devices.length, 1, 'opening the link twice is one device'); assert.equal(o.devices[0].name, 'iPhone, Safari');
  await owner.post('/link', { on: false }); assert.equal((await any.post('/join', { key })).status, 404, 'link off'); assert.equal((await kid.f('/nes/shelf/file')).status, 200, 'already in stays in');
  const k2 = (await (await owner.post('/link', { on: true })).json()).key; assert.notEqual(k2, key); assert.equal((await any.post('/join', { key })).status, 404);
  o = await (await owner.post('/drop', { id: o.devices[0].id })).json(); assert.equal(o.devices.length, 0); assert.equal((await kid.f('/nes/shelf/file')).status, 404);
  for (let i = 0; i < 30; i++) assert.equal((await new Br('d' + i).post('/join', { key: k2 })).status, 200); assert.equal((await any.post('/join', { key: k2 })).status, 409, 'thirty devices at most');
  await owner.post('/remove'); assert.equal((await owner.f('/nes/shelf/file')).status, 404);
});
test('guessing the link is slowed down', async () => { const g = new Br('99'); let last; for (let i = 0; i < 21; i++) last = (await g.post('/join', { key: 'a'.repeat(48) })).status; assert.equal(last, 429); });
