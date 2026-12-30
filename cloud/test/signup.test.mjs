// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/signup.test.mjs
// One Trivedi account (cloud/src/accounts.js): sign up with email, confirm, owner approves with app switches,
// apps are enforced, password reset by email reopens the books (website keeps a locked key copy).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from './harness.mjs';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault;
const PW = 'correct horse battery', PW2 = 'a brand new password';
let h, L;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  login(u, pw = PW) { return V.authFor(u, pw).then(auth => this.call('POST', '/api/login', { username: u, auth })); }
}
const raw = async k => Buffer.from(await crypto.subtle.exportKey('raw', k)).toString('base64');
function token(user, kind) { const t = crypto.randomBytes(32).toString('hex'); L.sql.exec('INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)', sha(t), user, kind, Date.now() + 6e5); return t; }
async function signup(b, email, name) {
  const nv = await V.newVault(PW);
  const r = await b.call('POST', '/api/signup', { name, email, auth: await V.authFor(email, PW), recAuth: await V.recAuthFor(email, nv.recovery), vault: nv.vault, dek: await raw(nv.dek) });
  return { r, nv };
}
before(async () => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  if (!fs.existsSync(path.join(repo, 'cloud/public/books/login.html'))) execSync('bash cloud/build-public.sh', { cwd: repo, stdio: 'ignore' });
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  const nv = await V.newVault(PW), u = { username: 'atrivedi85', name: 'Owner', admin: true, email: 'owner@example.com', created: new Date().toISOString(), vault: nv.vault };
  L.setPw(u, await V.authFor('atrivedi85', PW)); L.setRec(u, await V.recAuthFor('atrivedi85', nv.recovery)); L.saveUser(u);
  const nv2 = await V.newVault(PW), o = { username: 'oldfriend', name: 'Old Friend', created: new Date().toISOString(), vault: nv2.vault, email: 'friend@example.com' };
  L.setPw(o, await V.authFor('oldfriend', PW)); L.setRec(o, await V.recAuthFor('oldfriend', nv2.recovery)); L.saveUser(o);
});
after(() => h.close());

test('the server code uses no node:crypto ciphers (Cloudflare Workers do not have createCipheriv; found live Dec 5)', async () => {
  const fs = await import('node:fs');
  for (const f of fs.readdirSync(new URL('../src/', import.meta.url))) {
    const t = fs.readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
    assert.ok(!/create(De)?[Cc]ipher(iv)?\(/.test(t), f + ' uses createCipheriv / createDecipheriv');
  }
});

test('sign up → confirm email → owner approves with apps → apps enforced', async () => {
  const kim = new B(h.url), boss = new B(h.url);
  const { r, nv } = await signup(kim, 'Kim@Example.com', 'Kim Lee');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let lg = await kim.login('kim@example.com'); assert.equal(lg.status, 403); assert.match(lg.data.error, /confirm your email/);
  assert.equal((await signup(new B(h.url), 'kim@example.com', 'Kim Again')).r.status, 200, 'an unconfirmed sign-up can be redone');
  const again = await signup(kim, 'kim@example.com', 'Kim Lee'); const nvKim = again.nv;
  assert.equal((await signup(new B(h.url), 'owner@example.com', 'Faker')).r.status, 409, 'an email that already has an account');
  const v = await kim.call('POST', '/api/signup/verify', { token: token('kim@example.com', 'verify') });
  assert.equal(v.status, 200); assert.equal(v.data.pending, true);
  assert.equal((await signup(new B(h.url), 'kim@example.com', 'Kim Lee')).r.status, 409, 'confirmed sign-up can no longer be replaced');
  lg = await kim.login('kim@example.com'); assert.equal(lg.status, 403); assert.match(lg.data.error, /approval/);
  // owner list shows the waiting sign-up; only the owner approves
  assert.equal((await boss.login('atrivedi85')).status, 200);
  const list = (await boss.call('GET', '/api/admin/users')).data.users, k = list.find(u => u.username === 'kim@example.com');
  assert.equal(k.pending, true); assert.equal(k.emailVerified, true); assert.deepEqual(k.apps, { books: false, pos: false, pdf: true, draft: true, math: false, hotel: false, ai: false, aimedia: false, aicode: false, aidesk: false, rest: false });
  assert.equal((await boss.call('POST', '/api/admin/approve', { username: 'kim@example.com', apps: { pdf: true, math: true } })).status, 200);
  lg = await kim.login('kim@example.com'); assert.equal(lg.status, 200, JSON.stringify(lg.data)); assert.equal(lg.data.escrow, false, 'the website keeps no copy of the books key (Dec 22 2026)');
  assert.ok(await V.unlockWithPassword(lg.data.vault, PW));
  const me = (await kim.call('GET', '/api/me')).data;
  assert.deepEqual(me.apps, { books: false, pos: false, pdf: true, draft: true, math: true, hotel: false, ai: false, aimedia: false, aicode: false, aidesk: false, rest: false });
  assert.equal((await kim.call('GET', '/api/companies')).status, 403, 'Ledger Desk off');
  assert.equal((await kim.call('GET', '/api/pos/stores')).status, 403, 'POS back office off');
  assert.equal((await kim.call('GET', '/api/math/scores')).status, 200, 'Kids Math on');
  assert.equal((await kim.call('POST', '/api/admin/apps', { username: 'kim@example.com', apps: { books: true } })).status, 403);
  assert.equal((await boss.call('POST', '/api/admin/apps', { username: 'kim@example.com', apps: { books: true, math: false } })).status, 200);
  assert.equal((await kim.call('GET', '/api/companies')).status, 200);
  assert.equal((await kim.call('GET', '/api/math/scores')).status, 403);
  // old logins keep what they had (no switches stored yet)
  const old = (await boss.call('GET', '/api/admin/users')).data.users.find(u => u.username === 'oldfriend');
  assert.deepEqual(old.apps, { books: true, pos: true, pdf: true, draft: true, math: true, hotel: true, ai: false, aimedia: false, aicode: false, aidesk: false, rest: false });
  // a denied sign-up is removed
  await signup(new B(h.url), 'spam@example.com', 'Spammer');
  { const rr = await kim.call('GET', '/api/companies'); assert.equal(rr.status, 200, JSON.stringify(rr.data)); }
  assert.equal(L.findUser('spam@example.com'), null);
  assert.equal((await boss.call('POST', '/api/admin/deny', { username: 'kim@example.com' })).status, 400, 'approved people are not "denied"');

  // ----- forgot password: e-mail link, then the books need the recovery code (Dec 22 2026: no key copy to hand back) -----
  assert.equal((await new B(h.url).call('POST', '/api/forgot', { email: 'nobody@example.com' })).status, 200);
  const t = token('kim@example.com', 'reset'), anon = new B(h.url);
  const chk = await anon.call('POST', '/api/reset/check', { token: t });
  assert.equal(chk.status, 200); assert.equal(chk.data.username, 'kim@example.com'); assert.equal(chk.data.dek, null);
  const rs = await anon.call('POST', '/api/reset', { token: t, auth: await V.authFor('kim@example.com', PW2) });
  assert.equal(rs.status, 200, JSON.stringify(rs.data));
  assert.equal((await anon.call('POST', '/api/reset', { token: t, auth: await V.authFor('kim@example.com', PW2) })).status, 410, 'a link works once');
  assert.equal((await kim.call('GET', '/api/me')).status, 401, 'old sessions are signed out');
  assert.equal((await kim.login('kim@example.com')).status, 401, 'old password no longer works');
  lg = await kim.login('kim@example.com', PW2); assert.equal(lg.status, 200); assert.equal(lg.data.needRecovery, true);
  const dek = await V.unlockWithRecovery(lg.data.vault, nvKim.recovery);
  assert.equal(await raw(dek), await raw(nvKim.dek));
  assert.equal((await kim.call('POST', '/api/password', { old: await V.authFor('kim@example.com', PW2), auth: await V.authFor('kim@example.com', PW2), vaultPw: await V.passwordWrap(dek, PW2) })).status, 200);
  lg = await kim.login('kim@example.com', PW2); assert.equal(lg.data.needRecovery, false);
  assert.equal(await raw(await V.unlockWithPassword(lg.data.vault, PW2)), await raw(nvKim.dek), 'same books key, new password');

  // someone whose key copy isn't stored yet: reset works, books then ask for the recovery code
  const t2 = token('oldfriend', 'reset');
  assert.equal((await anon.call('POST', '/api/reset/check', { token: t2 })).data.dek, null);
  assert.equal((await anon.call('POST', '/api/reset', { token: t2, auth: await V.authFor('oldfriend', PW2) })).status, 200);
  const of = new B(h.url); lg = await of.login('oldfriend', PW2); assert.equal(lg.status, 200); assert.equal(lg.data.needRecovery, true);
  // signing in by email still works for old user names
  assert.equal((await new B(h.url).call('POST', '/api/login/resolve', { id: 'Friend@Example.com' })).data.username, 'oldfriend');
  // no key copy is taken when an existing person opens the app (Dec 22 2026)
  const ob = new B(h.url); await ob.login('atrivedi85');
  assert.equal((await ob.call('POST', '/api/me/escrow', { dek: await raw(await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt'])) })).status, 410);
  assert.equal((await ob.call('GET', '/api/me')).data.escrow, false);
});

test('our own account pages: /signin and /signup serve the Trivedi account card on trivedipos.com (not /books/login), with the shared login code', async () => {
  const get = async (p) => { const r = await fetch(h.url + p, { headers: { 'x-ld': '1' } }); return { status: r.status, body: await r.text() }; };
  for (const p of ['/signin', '/signup']) {
    const r = await get(p);
    assert.equal(r.status, 200, p + ' should serve a page');
    assert.match(r.body, /Email or user name/, p + ' is the sign-in card');
    assert.match(r.body, /\/books\/login\.js/, p + ' loads the shared login code by an absolute path so it works off /books');
  }
  // the home page and the account bar point people at the clean pages, not at /books/login
  const home = await get('/');
  assert.match(home.body, /href="\/signin"/, 'home "Sign in" points at /signin');
  assert.match(home.body, /href="\/signup"/, 'home "Create an account" points at /signup');
  const bar = await get('/account-bar.js');
  assert.match(bar.body, /\/signin\?next=/, 'the account bar signs in via /signin');
  assert.doesNotMatch(bar.body, /\/books\/login\?next=/, 'the account bar no longer sends people to /books/login');
})
