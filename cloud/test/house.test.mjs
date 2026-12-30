// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/house.test.mjs
// My House (cloud/src/house.js): the owner's download page and the app's own update check. Names and files are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L, kv;
const WORD = 'a-made-up-word-only-the-app-knows-123456', APK = crypto.randomBytes(300000);
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  hdr(extra) { return { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...extra }; }
  async login(u) {
    const r = await fetch(h.url + '/api/login', { method: 'POST', headers: this.hdr({ 'content-type': 'application/json' }), body: JSON.stringify({ username: u, auth: await V.authFor(u, PW) }) });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    assert.equal(r.status, 200);
  }
  get(p, extra) { return fetch(h.url + p, { redirect: 'manual', headers: this.hdr(extra) }); }
}
async function makeUser(name, extra) {
  const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u);
}
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true }); await makeUser('staff1', {});
  kv = new Map();   // a stand-in for the KV store the workflow fills
  h.env.IPTV = { get: async (k, o) => { const v = kv.get(k); if (v == null) return null; return o && o.type === 'stream' ? new Blob([v]).stream() : (typeof v === 'string' ? v : Buffer.from(v).toString()); } };
});
after(() => h.close());

test('nothing is there before a version is put up, and nothing leaks to strangers', async () => {
  const anyone = new Br('10.0.0.9');
  for (const p of ['/house/app.apk', '/house/latest.json', '/house/update.apk', '/myhouse']) assert.equal((await anyone.get(p)).status, 404, p);
  const r = await anyone.get('/house'); assert.equal(r.status, 200); assert.match(await r.text(), /No version has been put here yet/);
});

test('the owner, signed in, gets the page and the file; staff and strangers do not', async () => {
  kv.set('house.apk.0', APK.subarray(0, 200000)); kv.set('house.apk.1', APK.subarray(200000)); kv.set('house.parts', '2');
  kv.set('house.meta', JSON.stringify({ version: '1.0.0', code: 77, sha256: sha(APK), size: APK.length })); kv.set('house.keyhash', sha(WORD));
  const owner = new Br('10.0.0.1'); await owner.login('owner1'); const staff = new Br('10.0.0.2'); await staff.login('staff1'); const anyone = new Br('10.0.0.9');
  let r = await owner.get('/house'); const t = await r.text(); assert.match(t, /Version 1\.0\.0/); assert.match(t, /\/house\/app\.apk/);
  r = await owner.get('/house/app.apk'); assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'private, no-store');
  assert.equal(sha(Buffer.from(await r.arrayBuffer())), sha(APK), 'every byte, in order');
  for (const who of [staff, anyone]) { assert.equal((await who.get('/house/app.apk')).status, 404); const t2 = await (await who.get('/house')).text(); assert.doesNotMatch(t2, /app\.apk|Version/); assert.match(t2, /href="\/myhouse\.apk"/, 'a TV browser that cannot sign in still gets the open download'); }
});

test('an installed app (it knows the word) sees the newest version and can fetch it; nobody else can', async () => {
  const anyone = new Br('10.0.0.9'), owner = new Br('10.0.0.1'); await owner.login('owner1');
  let r = await anyone.get('/house/latest.json', { 'x-house-app': WORD }); assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { version: '1.0.0', code: 77, sha256: sha(APK), size: APK.length });
  r = await anyone.get('/house/update.apk', { 'x-house-app': WORD }); assert.equal(sha(Buffer.from(await r.arrayBuffer())), sha(APK));
  for (const w of [undefined, '', 'x', WORD + 'x', WORD.slice(0, -1) + 'X']) {
    for (const p of ['/house/latest.json', '/house/update.apk']) assert.equal((await anyone.get(p, w === undefined ? {} : { 'x-house-app': w })).status, 404, p + ' with ' + w);
  }
  assert.equal((await owner.get('/house/update.apk')).status, 404, 'the sign-in is not the word');
  kv.delete('house.keyhash'); assert.equal((await anyone.get('/house/latest.json', { 'x-house-app': WORD })).status, 404, 'no word set = closed');
  assert.equal((await fetch(h.url + '/house/app.apk', { method: 'POST' })).status, 405);
});

test('the short address for a Fire TV hands the same empty app to anyone (the owner chose that)', async () => {
  const anyone = new Br('10.0.0.9'), r = await anyone.get('/myhouse'); assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /My-House\.apk/); assert.equal(sha(Buffer.from(await r.arrayBuffer())), sha(APK));
  assert.equal((await anyone.get('/house/app.apk')).status, 404, 'the owner page and its link stay his');
  // the address the Downloader app needs (ends in .apk): the same file
  const r2 = await anyone.get('/myhouse.apk'); assert.equal(r2.status, 200); assert.equal(sha(Buffer.from(await r2.arrayBuffer())), sha(APK));
  // typed without https on the real site: sent to the https address, never the file over plain http
  const { houseRoute } = await import('../src/house.js');
  const r3 = await houseRoute(new Request('http://trivedipos.com/myhouse'), { IPTV: { get: async () => null } }, '/myhouse');
  assert.equal(r3.status, 302); assert.equal(r3.headers.get('location'), 'https://trivedipos.com/myhouse.apk');
});
