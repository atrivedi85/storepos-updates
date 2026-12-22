// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/stay-signed-in.test.mjs
// Owner's rule (Dec 19 2026): once signed in, people stay signed in while they keep using Trivedi apps, and a trusted device is not asked
// for the two-step code again. Time is moved forward by replacing Date.now (the server reads the clock through it).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from './harness.mjs';
import { useFakeMail, sent, body } from './fake-smtp.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', DAY = 864e5;
const realNow = Date.now.bind(Date); let skew = 0; Date.now = () => realNow() + skew;
const later = days => { skew += days * DAY; };
let h, L;
const J = { 'x-ld': '1', 'content-type': 'application/json' };
// a tiny cookie jar per "browser"
const jar = () => ({ c: {} });
async function call(b, method, path, body) {
  const ck = Object.entries(b.c).map(([k, v]) => k + '=' + v).join('; ');
  const r = await fetch(h.url + path, { method, headers: { ...J, ...(ck ? { cookie: ck } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.getSetCookie(); for (const line of sc) { const [kv, ...attrs] = line.split('; '); const i = kv.indexOf('='), k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0$/.test(line)) delete b.c[k]; else b.c[k] = v; }
  let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
  return { status: r.status, data, sc };
}
const maxAge = (sc, name) => { const l = sc.find(x => x.startsWith(name + '=')); const m = l && /Max-Age=(\d+)/.exec(l); return m ? +m[1] : null; };
const b32 = x => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, v = 0; const out = []; for (const c of x) { v = (v << 5) | A.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
const totp = secret => { const st = Math.floor(Date.now() / 30000), m = Buffer.alloc(8); m.writeUInt32BE(Math.floor(st / 4294967296), 0); m.writeUInt32BE(st >>> 0, 4); const hh = crypto.createHmac('sha1', b32(secret)).update(m).digest(), o = hh[hh.length - 1] & 15; return String((hh.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
const SECRET = 'JBSWY3DPEHPK3PXP';
async function makeUser(username, extra) { const nv = await V.newVault(PW), u = { username, name: username, email: '', created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); }
const login = async (b, u, pw = PW) => call(b, 'POST', '/api/login', { username: u, auth: await V.authFor(u, pw) });
// sign in with the two-step code on a new browser; trust = tick the box
async function loginWithCode(b, u, trust) { const r = await login(b, u); assert.equal(r.data.need2fa, 'app'); const r2 = await call(b, 'POST', '/api/login/2fa', { ticket: r.data.ticket, code: totp(SECRET), trust }); assert.equal(r2.status, 200); return r2; }
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); await makeUser('boss', { admin: true }); });
after(() => { Date.now = realNow; h.close(); });

test('a session used on day 29 is still good on day 60, and the answer renews the cookie', async () => {
  await makeUser('daily@example.com');
  const b = jar(); const r0 = await login(b, 'daily@example.com'); assert.equal(r0.status, 200);
  assert.equal(maxAge(r0.sc, 'ld_s'), 400 * 86400, 'a new sign-in lasts about 400 days');
  later(29); const r1 = await call(b, 'GET', '/api/me'); assert.equal(r1.status, 200);
  assert.equal(maxAge(r1.sc, 'ld_s'), 400 * 86400, 'the cookie is sent again with a fresh Max-Age');
  later(31); assert.equal((await call(b, 'GET', '/api/me')).status, 200, 'day 60');
  later(1); const quiet = await call(b, 'GET', '/api/me'); assert.equal(quiet.status, 200);
  later(0.5); const same = await call(b, 'GET', '/api/me'); assert.equal(maxAge(same.sc, 'ld_s'), null, 'renewed at most once a day');
  later(399); assert.equal((await call(b, 'GET', '/api/me')).status, 200, 'still in after a year of use');
});

test('an old 30-day session is renewed and the cookie fixed on its next use', async () => {
  await makeUser('old@example.com');
  const b = jar(); await login(b, 'old@example.com');
  L.sql.exec('UPDATE sessions SET exp=? WHERE user=?', Date.now() + 2 * DAY, 'old@example.com');   // how a session looked before this change
  const r = await call(b, 'GET', '/api/me'); assert.equal(r.status, 200); assert.equal(maxAge(r.sc, 'ld_s'), 400 * 86400);
});

test('a trusted device that is used is not asked for the code after 31 or 200 days', async () => {
  await makeUser('trusty@example.com', { tfa: { method: 'app', secret: SECRET, trusted: [] } });
  const b = jar(); const r = await loginWithCode(b, 'trusty@example.com', true);
  assert.equal(maxAge(r.sc, 'ld_t'), 400 * 86400);
  later(31); const m1 = await call(b, 'GET', '/api/me'); assert.equal(m1.status, 200);
  assert.equal(maxAge(m1.sc, 'ld_t'), 400 * 86400, 'using the site renews the trusted-device cookie');
  assert.equal((await call(b, 'POST', '/api/logout')).status, 200);   // a deliberate sign-out ends the session, not the trust
  let r2 = await login(b, 'trusty@example.com'); assert.equal(r2.status, 200); assert.ok(!r2.data.need2fa, 'day 31: no code');
  later(100); assert.equal((await call(b, 'GET', '/api/me')).status, 200);
  later(100); await call(b, 'POST', '/api/logout'); r2 = await login(b, 'trusty@example.com'); assert.ok(!r2.data.need2fa, 'day 231: no code');
  later(250); await call(b, 'POST', '/api/logout'); r2 = await login(b, 'trusty@example.com'); assert.ok(!r2.data.need2fa, 'still trusted: it slid every time it was used');
});

test('a trusted device left alone for over 400 days is asked again; a new device is always asked', async () => {
  await makeUser('away@example.com', { tfa: { method: 'app', secret: SECRET, trusted: [] } });
  const b = jar(); await loginWithCode(b, 'away@example.com', true);
  assert.equal((await login(jar(), 'away@example.com')).data.need2fa, 'app', 'a new browser is asked');
  const nb = jar(); nb.c.ld_t = b.c.ld_t; delete nb.c.ld_s;   // a copy that only holds the trust cookie is the same device: not asked
  assert.ok(!(await login(nb, 'away@example.com')).data.need2fa);
  const cold = jar(); cold.c.ld_t = 'a'.repeat(64); assert.equal((await login(cold, 'away@example.com')).data.need2fa, 'app', 'a made-up trust cookie does nothing');
  later(401); const stale = jar(); stale.c.ld_t = b.c.ld_t; assert.equal((await login(stale, 'away@example.com')).data.need2fa, 'app', 'unused for 400+ days');
});

test('without ticking Trust this device, the code is asked every time', async () => {
  await makeUser('shared@example.com', { tfa: { method: 'app', secret: SECRET, trusted: [] } });
  const b = jar(); const r = await loginWithCode(b, 'shared@example.com', false); assert.equal(maxAge(r.sc, 'ld_t'), null);
  await call(b, 'POST', '/api/logout'); assert.equal((await login(b, 'shared@example.com')).data.need2fa, 'app');
});

test('sign out, forget trusted devices, password reset, and a turned-off login still end things at once', async () => {
  await makeUser('victim@example.com', { tfa: { method: 'app', secret: SECRET, trusted: [] } }); await makeUser('plain@example.com');
  const boss = jar(); await login(boss, 'boss');
  // sign out
  const a = jar(); await loginWithCode(a, 'victim@example.com', true); later(40);
  assert.equal((await call(a, 'GET', '/api/me')).status, 200);
  const out = await call(a, 'POST', '/api/logout'); assert.equal(maxAge(out.sc, 'ld_s'), 0); assert.equal((await call(a, 'GET', '/api/me')).status, 401);
  // "Forget trusted devices"
  assert.ok(!(await login(a, 'victim@example.com')).data.need2fa);
  assert.equal((await call(a, 'POST', '/api/me/2fa', { action: 'forget' })).status, 200);
  await call(a, 'POST', '/api/logout'); assert.equal((await login(a, 'victim@example.com')).data.need2fa, 'app', 'asked again after forgetting');
  // the password is reset (the owner can only send a link to their e-mail): signed out everywhere, and the code is asked again
  const c = jar(); await loginWithCode(c, 'victim@example.com', true);
  useFakeMail(h.inst('ledger|main'));
  assert.equal((await call(boss, 'POST', '/api/admin/reset-link', { username: 'victim@example.com' })).status, 200);
  const token = /reset=([a-f0-9]{64})/.exec(body(sent.at(-1)))[1];
  assert.equal((await call(jar(), 'POST', '/api/reset', { token, auth: await V.authFor('victim@example.com', 'abc234-xyz789') })).status, 200);
  assert.equal((await call(c, 'GET', '/api/me')).status, 401, 'password reset ends the session');
  assert.equal((await login(c, 'victim@example.com', 'abc234-xyz789')).data.need2fa, 'app', 'a reset password asks for the code again');
  // a turned-off login
  const d = jar(); await login(d, 'plain@example.com'); later(100); assert.equal((await call(d, 'GET', '/api/me')).status, 200);
  assert.equal((await call(boss, 'POST', '/api/admin/disable', { username: 'plain@example.com', disabled: true })).status, 200);
  assert.equal((await call(d, 'GET', '/api/me')).status, 401, 'turned off = out at once');
  assert.equal((await login(jar(), 'plain@example.com')).status, 401);
  await call(boss, 'POST', '/api/admin/disable', { username: 'plain@example.com', disabled: false });
});

test('PdfStudio and Hotel Desk sign-ins are long-lived too (settings)', async () => {
  const fs = await import('node:fs'); const rd = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  assert.match(rd('pdfstudio/worker/api.js'), /const SESSION_DAYS = 400;/);
  assert.match(rd('cloud/src/hotel-dir.js'), /const SESSION_DAYS = 400,/);
});

test('up to 30 trusted devices are kept (owner, Dec 21 2026), and a browser that is trusted again replaces its own entry', async () => {
  skew = 0; await makeUser('many@example.com', { tfa: { method: 'app', secret: SECRET, trusted: [] } });
  const first = jar(); await loginWithCode(first, 'many@example.com', true);
  for (let i = 0; i < 15; i++) { later(0.001); await loginWithCode(jar(), 'many@example.com', true); }   // 15 more devices
  const again = jar(); again.c.ld_t = first.c.ld_t; assert.ok(!(await login(again, 'many@example.com')).data.need2fa, 'the first device is still trusted after 15 others');
  const count = async b => (await call(b, 'GET', '/api/me/2fa')).data.trusted;
  assert.equal(await count(first), 16);
  // a browser whose trust cookie is still there signs in with the code and ticks Trust again: no extra entry
  const b = jar(); await loginWithCode(b, 'many@example.com', true); assert.equal(await count(b), 17);
  delete b.c.ld_s; const r = await login(b, 'many@example.com'); assert.ok(!r.data.need2fa);
  const r2 = await call(b, 'POST', '/api/login/2fa', { ticket: (await login(jar(), 'many@example.com')).data.ticket, code: totp(SECRET), trust: true });
  assert.equal(r2.status, 200); assert.ok((await count(b)) <= 17, 'trusting the same browser again does not add a repeat');
  for (let i = 0; i < 20; i++) await loginWithCode(jar(), 'many@example.com', true);
  assert.equal(await count(b), 30, 'never more than 30');
});
