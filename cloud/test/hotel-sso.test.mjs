// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/hotel-sso.test.mjs
// One Trivedi account for Hotel Desk: Hotel Desk logins get a Trivedi account with the same e-mail and password,
// a Trivedi account opens Hotel Desk (same e-mail), and the owner's Hotel Desk switch stops both ways in.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault;
const PW = 'front desk pass', OWNER_PW = 'correct horse battery';
let h, L, D;
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body, extra) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(extra || {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) { if (m[2]) this.jar[m[1]] = m[2]; else delete this.jar[m[1]]; } }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  ldLogin(u, pw) { return V.authFor(u, pw).then(auth => this.call('POST', '/api/login', { username: u, auth })); }
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await fetch(h.url + '/hotel/api/auth/setup-needed'); D = h.inst('hotel|directory').dir;
  D.sql.exec('INSERT INTO d_hotels(id,data) VALUES(?,?)', 'h1', JSON.stringify({ id: 'h1', name: 'Evansville Inn', status: 'active', tz: 'America/Chicago' }));
  const u = { email: 'desk@example.com', name: 'Dana Desk', hotel: 'h1', role: 'desk', created: Date.now() }; D.setPw(u, PW); D.saveUser(u);
  const nv = await V.newVault(OWNER_PW), o = { username: 'atrivedi85', name: 'Owner', admin: true, email: 'owner@example.com', created: new Date().toISOString(), vault: nv.vault };
  L.setPw(o, await V.authFor('atrivedi85', OWNER_PW)); L.setRec(o, await V.recAuthFor('atrivedi85', nv.recovery)); L.saveUser(o);
});
after(() => h.close());

test('Hotel Desk login joins the Trivedi account; Trivedi account opens Hotel Desk; switch off stops both', async () => {
  const dana = new B(h.url);
  assert.equal((await dana.call('POST', '/hotel/api/auth/login', { email: 'desk@example.com', password: PW })).status, 200);
  // a browser can't fake the vouched e-mail
  assert.equal((await new B(h.url).call('POST', '/api/hotel-join', { auth: 'x' }, { 'x-tp-hotel-email': 'desk@example.com' })).status, 404);
  assert.equal((await new B(h.url).call('POST', '/hotel/api/auth/join', {})).status, 401, 'needs a Hotel Desk sign-in');
  const nv = await V.newVault(PW), raw = Buffer.from(await crypto.subtle.exportKey('raw', nv.dek)).toString('base64');
  const j = await dana.call('POST', '/hotel/api/auth/join', { auth: await V.authFor('desk@example.com', PW), recAuth: await V.recAuthFor('desk@example.com', nv.recovery), vault: nv.vault, dek: raw });
  assert.equal(j.status, 200, JSON.stringify(j.data)); assert.equal(j.data.made, true);
  const u = L.findUser('desk@example.com'); assert.equal(u.name, 'Dana Desk'); assert.ok(!u.escrow, 'no copy of the books key is kept, even when an old page sends one'); assert.ok(!u.pending);
  assert.equal((await dana.call('POST', '/hotel/api/auth/join', { auth: await V.authFor('desk@example.com', PW), recAuth: await V.recAuthFor('desk@example.com', nv.recovery), vault: nv.vault })).data.existed, true, 'only once');
  // same e-mail and password sign in to the Trivedi account, and that opens Hotel Desk
  const t = new B(h.url); const lg = await t.ldLogin('desk@example.com', PW); assert.equal(lg.status, 200);
  assert.deepEqual((await t.call('GET', '/api/me')).data.apps, { books: false, pos: false, pdf: false, draft: false, math: false, hotel: true, fly: false, ai: false, aimedia: false, aicode: false, aidesk: false });
  const s = await t.call('POST', '/hotel/api/auth/sso', {}); assert.equal(s.status, 200, JSON.stringify(s.data)); assert.ok(t.jar.hd_s);
  assert.equal((await t.call('GET', '/hotel/api/auth/whoami')).data.user.email, 'desk@example.com');
  // one password: after the Trivedi sign-in, Hotel Desk's own password is gone
  const dd = D.user('desk@example.com'); assert.equal(dd.trivedi, true); assert.ok(!dd.hash); assert.ok(!dd.rc);
  assert.equal((await t.call('GET', '/hotel/api/auth/whoami')).data.user.trivedi, true);
  for (let i = 0; i < 10; i++) { const x = await new B(h.url).call('POST', '/hotel/api/auth/login', { email: 'desk@example.com', password: PW }); assert.equal(x.status, 401); assert.match(x.data.error, /Trivedi account password/); }
  assert.equal((await t.call('POST', '/hotel/api/account/password', { old: PW, new: 'whatever12345' })).status, 400, 'changed in the Trivedi account instead');
  // the owner (Trivedi admin) has no Hotel Desk login with that e-mail: refused with a clear message
  const o = new B(h.url); await o.ldLogin('atrivedi85', OWNER_PW);
  const so = await o.call('POST', '/hotel/api/auth/sso', {}); assert.equal(so.status, 403); assert.match(so.data.error, /no Hotel Desk login/);
  assert.equal((await new B(h.url).call('POST', '/hotel/api/auth/sso', {})).status, 401);
  // owner turns Hotel Desk off for Dana: both ways in stop
  assert.equal((await o.call('POST', '/api/admin/apps', { username: 'desk@example.com', apps: { hotel: false } })).status, 200);
  const t2 = new B(h.url); await t2.ldLogin('desk@example.com', PW);
  assert.equal((await t2.call('POST', '/hotel/api/auth/sso', {})).status, 403);
  // (Hotel Desk's own sign-in for a login that still has its own password is covered below with night@)
  await o.call('POST', '/api/admin/apps', { username: 'desk@example.com', apps: { hotel: true } });
  const t3 = new B(h.url); await t3.ldLogin('desk@example.com', PW); assert.equal((await t3.call('POST', '/hotel/api/auth/sso', {})).status, 200, 'on again');
  // a hotel owner / the master is never given a second account automatically
  const ow = { email: 'boss@example.com', name: 'Boss', hotel: 'h1', role: 'owner', created: Date.now() }; D.setPw(ow, 'owner password 1'); D.saveUser(ow);
  const bo = new B(h.url); await bo.call('POST', '/hotel/api/auth/login', { email: 'boss@example.com', password: 'owner password 1' });
  const nv2 = await V.newVault('owner password 1');
  assert.equal((await bo.call('POST', '/hotel/api/auth/join', { auth: await V.authFor('boss@example.com', 'owner password 1'), recAuth: await V.recAuthFor('boss@example.com', nv2.recovery), vault: nv2.vault })).data.skipped, 'owner');
  assert.equal(L.findUser('boss@example.com'), null);
  // a Hotel Desk login without a Trivedi account is never blocked by the switch
  const u2 = { email: 'night@example.com', name: 'Nick', hotel: 'h1', role: 'night', created: Date.now() }; D.setPw(u2, 'short123'); D.saveUser(u2);
  assert.equal((await new B(h.url).call('POST', '/hotel/api/auth/login', { email: 'night@example.com', password: 'short123' })).status, 200);
  assert.equal((await new B(h.url).call('POST', '/hotel/api/auth/login', { email: 'night@example.com', password: 'wrong pass' })).status, 401);
  // a login with its own Hotel Desk password AND a Trivedi account that the owner turned off: refused
  const nl = new B(h.url); await nl.call('POST', '/hotel/api/auth/login', { email: 'night@example.com', password: 'short123' });
  const nv3 = await V.newVault('night shift pass'); assert.equal((await nl.call('POST', '/hotel/api/auth/join', { auth: await V.authFor('night@example.com', 'night shift pass'), recAuth: await V.recAuthFor('night@example.com', nv3.recovery), vault: nv3.vault })).data.made, true);
  await o.call('POST', '/api/admin/apps', { username: 'night@example.com', apps: { hotel: false } });
  const own = await new B(h.url).call('POST', '/hotel/api/auth/login', { email: 'night@example.com', password: 'short123' });
  assert.equal(own.status, 403); assert.match(own.data.error, /turned off/);
});
