// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/owner-reset.test.mjs
// The owner resets someone's password (People and logins). A login with no books signs in with the temporary password and just chooses
// a new one; a login that has books still needs its recovery code (or an e-mail reset). Dec 15 2026.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', TEMP = 'abc234-xyz789', NEW = 'my own new password';
let h, L;
const J = { 'x-ld': '1', 'content-type': 'application/json' };
async function post(path, body, cookie) { const r = await fetch(h.url + path, { method: 'POST', headers: { ...J, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }); const sc = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); let data = {}; try { data = await r.json(); } catch (e) { /* none */ } return { status: r.status, data, cookie: sc }; }
const get = async (path, cookie) => { const r = await fetch(h.url + path, { headers: { 'x-ld': '1', cookie } }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
async function makeUser(username, name, extra) { const nv = await V.newVault(PW), u = { username, name, email: username.includes('@') ? username : '', created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); return nv; }
const login = async (u, pw) => post('/api/login', { username: u, auth: await V.authFor(u, pw) });
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); });
after(() => h.close());

test('owner password reset: a login with no books only chooses a new password; a login with books still needs the recovery code', async () => {
  await makeUser('boss', 'Boss', { admin: true }); await makeUser('clerk@example.com', 'Front Desk', { apps: { hotel: true } }); await makeUser('keeper@example.com', 'Book Keeper', { apps: { books: true } });
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', 'books1', 'keeper@example.com', JSON.stringify({ members: {} }));
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', 'books2', 'boss', JSON.stringify({ members: { 'sharer@example.com': { role: 'edit', key: 'x' } } }));
  await makeUser('sharer@example.com', 'Sharer', { apps: { books: true } });
  const boss = (await login('boss', PW)).cookie;
  for (const u of ['clerk@example.com', 'keeper@example.com', 'sharer@example.com']) assert.equal((await post('/api/admin/reset', { username: u, auth: await V.authFor(u, TEMP) }, boss)).status, 200);

  // no books: the temporary password signs in and says so; nothing else opens until the new password is saved
  assert.equal((await login('clerk@example.com', PW)).status, 401, 'the old password is gone');
  let r = await login('clerk@example.com', TEMP); assert.equal(r.status, 200); assert.equal(r.data.needRecovery, true); assert.equal(r.data.noBooks, true);
  assert.equal((await get('/api/companies', r.cookie)).status, 403);
  const nv = await V.newVault(NEW);
  assert.equal((await post('/api/vault/restart', { old: await V.authFor('clerk@example.com', 'wrong temp pw'), auth: await V.authFor('clerk@example.com', NEW), recAuth: await V.recAuthFor('clerk@example.com', nv.recovery), vault: nv.vault }, r.cookie)).status, 400, 'needs the temporary password');
  assert.equal((await post('/api/vault/restart', { old: await V.authFor('clerk@example.com', TEMP), auth: await V.authFor('clerk@example.com', NEW), recAuth: await V.recAuthFor('clerk@example.com', nv.recovery), vault: nv.vault }, r.cookie)).status, 200);
  assert.equal((await get('/api/companies', r.cookie)).status, 200, 'the same sign-in now works');
  assert.equal((await login('clerk@example.com', TEMP)).status, 401, 'the temporary password stops working');
  r = await login('clerk@example.com', NEW); assert.equal(r.status, 200); assert.equal(r.data.needRecovery, false); assert.equal(r.data.noBooks, false);
  await V.unlockWithPassword(r.data.vault, NEW);   // the new key opens with the new password

  // books of their own, or books shared with them: still the recovery code
  for (const u of ['keeper@example.com', 'sharer@example.com']) { r = await login(u, TEMP); assert.equal(r.status, 200); assert.equal(r.data.needRecovery, true); assert.equal(r.data.noBooks, false, u); }
  assert.equal(L.one("SELECT COUNT(*) n FROM companies WHERE owner='keeper@example.com'").n, 1, 'nobody\'s books were touched');
});
