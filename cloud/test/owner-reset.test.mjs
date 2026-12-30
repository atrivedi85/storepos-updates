// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/owner-reset.test.mjs
// The owner can no longer set someone's password (Dec 21 2026, owner's privacy rule): /api/admin/reset is refused. Logins that the owner
// reset BEFORE that change are still marked "must choose a new password" with a temporary one, and must be able to finish: a login with no
// books just chooses a new one; a login with
// books that still has an OLD copy of its key (made before Dec 22 2026) gets it back; without a copy the books need the recovery code (own-key.test.mjs).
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
async function oldCopy(username, dek) {   // the copy as the website made it before Dec 22 2026
  const c = L.cfg(); c.escrowKey = c.escrowKey || Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'); L.setCfg(c);
  const k = await crypto.subtle.importKey('raw', Buffer.from(c.escrowKey, 'hex'), 'AES-GCM', false, ['encrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
  const u = L.findUser(username); u.escrow = { iv: Buffer.from(iv).toString('base64'), ct: Buffer.from(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, Buffer.from(dek, 'base64'))).toString('base64') }; L.saveUser(u);
}
const login = async (u, pw) => post('/api/login', { username: u, auth: await V.authFor(u, pw) });
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); });
after(() => h.close());

test('the owner cannot set a password; a login reset before that change still finishes it, and its books open again with the same key', async () => {
  await makeUser('boss', 'Boss', { admin: true }); await makeUser('clerk@example.com', 'Front Desk', { apps: { hotel: true } }); 
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', 'books1', 'keeper@example.com', JSON.stringify({ members: {} }));
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', 'books2', 'boss', JSON.stringify({ members: { 'sharer@example.com': { role: 'edit', key: 'x' } } }));
  await makeUser('sharer@example.com', 'Sharer', { apps: { books: true } });
  // the book keeper signed in before Dec 22 2026, so the website still holds the old copy of the books key
  const kv = await makeUser('keeper@example.com', 'Book Keeper', { apps: { books: true } }); const raw = Buffer.from(await crypto.subtle.exportKey('raw', kv.dek)).toString('base64');
  { const k = await login('keeper@example.com', PW); assert.equal((await post('/api/me/escrow', { dek: raw }, k.cookie)).status, 410, 'no new copies'); await oldCopy('keeper@example.com', raw); assert.equal((await post('/api/vault/reopen', {}, k.cookie)).status, 400, 'the key copy is only handed out right after a reset'); }
  const boss = (await login('boss', PW)).cookie;
  for (const u of ['clerk@example.com', 'keeper@example.com', 'sharer@example.com']) {
    assert.equal((await post('/api/admin/reset', { username: u, auth: await V.authFor(u, TEMP) }, boss)).status, 410, 'the owner cannot choose a password for someone');
    assert.equal((await login(u, TEMP)).status, 401); assert.equal((await login(u, PW)).status, 200, 'their own password still works');
    // the state an older owner reset left behind
    const x = L.findUser(u); L.setPw(x, await V.authFor(u, TEMP)); x.mustChange = true; x.needRecovery = true; L.saveUser(x); L.dropSessionsOf(u);
  }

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

  // books and a key copy: no recovery code either. The same key comes back and is locked with the new password.
  r = await login('keeper@example.com', TEMP); assert.equal(r.status, 200); assert.equal(r.data.needRecovery, true); assert.equal(r.data.noBooks, false);
  let o = await post('/api/vault/reopen', {}, r.cookie); assert.equal(o.status, 200); assert.equal(o.data.dek, raw);
  assert.equal((await post('/api/vault/reopen', {})).status, 401, 'nobody gets a key copy without signing in');
  const dek = await crypto.subtle.importKey('raw', Buffer.from(o.data.dek, 'base64'), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  assert.equal((await post('/api/password', { old: await V.authFor('keeper@example.com', TEMP), auth: await V.authFor('keeper@example.com', NEW), vaultPw: await V.passwordWrap(dek, NEW) }, r.cookie)).status, 200);
  assert.equal((await get('/api/companies', r.cookie)).status, 200);
  r = await login('keeper@example.com', NEW); assert.equal(r.data.needRecovery, false);
  assert.equal(Buffer.from(await crypto.subtle.exportKey('raw', await V.unlockWithPassword(r.data.vault, NEW))).toString('base64'), raw, 'the books key is the same one, so the books open');
  // books but no key copy (a login that has not signed in since the copies began): the only case that still asks for the old recovery code
  r = await login('sharer@example.com', TEMP); assert.equal(r.data.needRecovery, true); assert.equal(r.data.noBooks, false);
  o = await post('/api/vault/reopen', {}, r.cookie); assert.equal(o.status, 200); assert.equal(o.data.dek, null); assert.equal(o.data.noBooks, false);
  assert.equal(L.one("SELECT COUNT(*) n FROM companies WHERE owner='keeper@example.com'").n, 1, 'nobody\'s books were touched');
});
