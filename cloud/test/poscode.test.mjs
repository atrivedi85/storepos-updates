// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/poscode.test.mjs
// Store POS short codes (cloud/src/poscode.js): the site owner turns a long license key into "TRV-XXXX-XXXX"; anyone can swap the code back for the key.
// The keys here are signed with a throw-away key made for this test. Names are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from './harness.mjs';
import { _testPub, looksShort, shortClean } from '../src/poscode.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L;
const kp = crypto.generateKeyPairSync('ed25519');
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function makeKey(data) {   // same layout as the License Maker: SPOS- + base32([2-byte length][JSON][64-byte signature])
  const payload = Buffer.from(JSON.stringify(data)), sig = crypto.sign(null, payload, kp.privateKey), raw = Buffer.concat([Buffer.from([payload.length >> 8, payload.length & 255]), payload, sig]);
  let bits = 0, val = 0, out = ''; for (const b of raw) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } val &= (1 << bits) - 1; } if (bits) out += B32[(val << (5 - bits)) & 31];
  return 'SPOS-' + out.match(/.{1,5}/g).join('-');
}
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(h.url + path, { method, redirect: 'manual', headers: { 'x-ld': '1', ...(this.ip ? { 'cf-connecting-ip': this.ip } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(name, extra) {
  const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u);
}
const KEY = makeKey({ v: 1, id: 'T-1', c: 'Sunrise Market', e: '', m: '', i: '2026-12-10' });
const OLD = makeKey({ v: 1, id: 'T-2', c: 'Old Store', e: '2020-01-01', m: '', i: '2019-01-01' });
let owner, staff, code;
before(async () => {
  _testPub(kp.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'));
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true }); await makeUser('staff1', {});
  owner = new Br('10.0.0.1'); await owner.login('owner1'); staff = new Br('10.0.0.2'); await staff.login('staff1');
});
after(() => h.close());

test('only the site owner can make or see codes', async () => {
  assert.equal((await staff.call('POST', '/api/poscode/make', { key: KEY })).status, 403);
  assert.equal((await staff.call('GET', '/api/poscode/list')).status, 403);
  assert.equal((await new Br('10.0.0.3').call('GET', '/api/poscode/list')).status, 401);
});
test('a wrong, damaged or expired key gets no code', async () => {
  assert.equal((await owner.call('POST', '/api/poscode/make', { key: 'SPOS-ABCDE' })).status, 400);
  assert.equal((await owner.call('POST', '/api/poscode/make', { key: KEY.slice(0, -3) + 'ZZZ' })).status, 400);
  const r = await owner.call('POST', '/api/poscode/make', { key: OLD }); assert.equal(r.status, 400); assert.match(r.data.error, /expired/);
});
test('the owner makes a short code; the same key gives the same code again', async () => {
  const r = await owner.call('POST', '/api/poscode/make', { key: KEY }); assert.equal(r.status, 200, JSON.stringify(r.data));
  code = r.data.code; assert.match(code, /^TRV-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/); assert.equal(r.data.store, 'Sunrise Market'); assert.equal(r.data.existed, false);
  const again = await owner.call('POST', '/api/poscode/make', { key: KEY.replace(/-/g, ' ') .replace(/ /g, '-') }); assert.equal(again.data.code, code); assert.equal(again.data.existed, true);
  assert.equal(again.data.codes.length, 1); assert.equal(JSON.stringify(again.data.codes).includes('SPOS'), false, 'the list never shows the long key');
});
test('anyone can swap the code for the key, however it is typed', async () => {
  const pc = new Br('10.0.0.9');
  for (const typed of [code, code.toLowerCase(), code.replace(/-/g, ' '), code.slice(4), ' ' + code + ' ']) { const r = await pc.call('POST', '/api/poscode/redeem', { code: typed }); assert.equal(r.status, 200, typed); assert.equal(r.data.key, KEY); }
  assert.equal((await owner.call('GET', '/api/poscode/list')).data.codes[0].uses, 5);
  assert.equal(looksShort(code), true); assert.equal(looksShort(KEY), false); assert.equal(shortClean(code).length, 8);
});
test('wrong guesses are refused, and a device that keeps guessing is locked out', async () => {
  const bad = new Br('10.0.0.66'); let last;
  for (let i = 0; i < 20; i++) { last = await bad.call('POST', '/api/poscode/redeem', { code: 'TRV-2222-22' + String(i).padStart(2, '2') }); assert.equal(last.status, 404); assert.equal(last.data.key, undefined); }
  last = await bad.call('POST', '/api/poscode/redeem', { code }); assert.equal(last.status, 429, 'even the right code is refused while locked'); assert.equal(last.data.key, undefined);
  assert.equal((await new Br('10.0.0.67').call('POST', '/api/poscode/redeem', { code })).status, 200, 'another device is not affected');
});
test('the download page takes the short code (and still takes the long key)', async () => {
  const post = (c, ip) => fetch(h.url + '/dl/windows', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip }, body: 'code=' + encodeURIComponent(c) });
  let r = await post('TRV-9999-9999', '10.0.1.1'); assert.equal(r.status, 303); assert.match(decodeURIComponent(r.headers.get('location')), /not right/);
  r = await post('SPOS-NOPE', '10.0.1.1'); assert.equal(r.status, 303);
  r = await post(code, '10.0.1.2'); const loc = decodeURIComponent(r.headers.get('location') || ''); await r.body?.cancel();
  assert.ok(r.status === 200 || /being updated/.test(loc), 'a good short code gets past the check (the installer itself comes from GitHub): ' + r.status + ' ' + loc);
});
test('the owner makes a brand-new license on the website (needs two-step sign-in); the server signs it with its own key', async () => {
  assert.equal((await staff.call('POST', '/api/poscode/new', { store: 'Nope Mart' })).status, 403);
  let r = await owner.call('POST', '/api/poscode/new', { store: 'Corner Shop' }); assert.equal(r.status, 403); assert.match(r.data.error, /two-step/);
  const u = L.findUser('owner1'); u.tfa = { method: 'app', secret: 'JBSWY3DPEHPK3PXP', trusted: [] }; L.saveUser(u);
  assert.equal((await owner.call('POST', '/api/poscode/new', { store: 'X' })).status, 400);
  assert.equal((await owner.call('POST', '/api/poscode/new', { store: 'Corner Shop', exp: '2020-01-01' })).status, 400);
  assert.equal((await owner.call('POST', '/api/poscode/new', { store: 'Corner Shop', machine: 'ABC' })).status, 400);
  r = await owner.call('POST', '/api/poscode/new', { store: '  Corner   Shop ', exp: '2099-12-31', machine: 'abcde-fgh12' }); assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.code, /^TRV-/); assert.match(r.data.key, /^SPOS-/); assert.equal(r.data.id, 'W-0001'); assert.equal(r.data.store, 'Corner Shop');
  const pub = (await new Br('10.0.2.1').call('GET', '/api/poscode/pub')).data; assert.equal(pub.pub.length, 60); assert.ok(pub.pub.startsWith('MCowBQYDK2VwAyEA')); assert.equal(pub.check, crypto.createHash('sha256').update(pub.pub).digest('hex').slice(0, 16));
  // exactly what Store POS does with it: decode, check the signature with the server's public key, read the payload
  const clean = r.data.key.toUpperCase().replace(/^SPOS/, '').replace(/[^0-9A-Z]/g, ''); let bits = 0, val = 0; const out = []; for (const ch of clean) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const raw = Buffer.from(out), n = raw.readUInt16BE(0), payload = raw.subarray(2, 2 + n), sig = raw.subarray(2 + n, 2 + n + 64);
  assert.equal(crypto.verify(null, payload, crypto.createPublicKey({ key: Buffer.from(pub.pub, 'base64'), format: 'der', type: 'spki' }), sig), true);
  assert.deepEqual(JSON.parse(payload.toString()), { v: 1, id: 'W-0001', c: 'Corner Shop', e: '2099-12-31', m: 'ABCDE-FGH12', i: new Date().toISOString().slice(0, 10) });
  assert.equal(crypto.verify(null, payload, kp.publicKey, sig), false, 'not signed with the License Maker key');
  // the website trusts it once the public half is built in (the test builds it in here)
  const { checkLicense } = await import('../src/poscode.js'); assert.equal((await checkLicense(r.data.key)).ok, false); _testPub(null, pub.pub); assert.equal((await checkLicense(r.data.key)).data.c, 'Corner Shop'); assert.equal((await checkLicense(KEY)).ok, true, 'the old key still works');
  assert.equal((await new Br('10.0.2.2').call('POST', '/api/poscode/redeem', { code: r.data.code })).data.key, r.data.key);
  assert.equal((await owner.call('POST', '/api/poscode/key', { code: r.data.code })).data.key, r.data.key); assert.equal((await staff.call('POST', '/api/poscode/key', { code: r.data.code })).status, 403);
  const r2 = await owner.call('POST', '/api/poscode/new', { store: 'Second Store' }); assert.equal(r2.data.id, 'W-0002'); assert.equal((await new Br('10.0.2.3').call('GET', '/api/poscode/pub')).data.pub, pub.pub, 'one signing key, made once');
  assert.equal(JSON.stringify(L.sql.exec("SELECT v FROM pos_lic WHERE k='key'").toArray()).includes('pk8'), true); assert.equal(JSON.stringify(r2.data).includes('pk8'), false);
  await owner.call('POST', '/api/poscode/delete', { code: r.data.code }); await owner.call('POST', '/api/poscode/delete', { code: r2.data.code });
});
test('a removed code stops working', async () => {
  const r = await owner.call('POST', '/api/poscode/delete', { code }); assert.equal(r.status, 200); assert.equal(r.data.codes.length, 0);
  assert.equal((await new Br('10.0.0.70').call('POST', '/api/poscode/redeem', { code })).status, 404);
});
