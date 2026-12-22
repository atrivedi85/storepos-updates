// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/own-key.test.mjs
// The owner's rule (Dec 22 2026): the website keeps no copy of anybody's books key. These repeat the privacy audit's two proofs
// (database-only read recovers the key; an owner reset opens the books) and show they fail once a person has saved a recovery code.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', NEW = 'my own new password';
let h, L;
const J = { 'x-ld': '1', 'content-type': 'application/json' };
async function post(path, body, cookie, more) { const r = await fetch(h.url + path, { method: 'POST', headers: { ...J, ...(cookie ? { cookie } : {}), ...more }, body: typeof body === 'string' ? body : JSON.stringify(body) }); const sc = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); let data = {}; try { data = await r.json(); } catch (e) { /* none */ } return { status: r.status, data, cookie: sc }; }
const get = async (path, cookie) => { const r = await fetch(h.url + path, { headers: { 'x-ld': '1', cookie } }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
const raw = async k => Buffer.from(await crypto.subtle.exportKey('raw', k)).toString('base64');
const login = async (u, pw = PW) => post('/api/login', { username: u, auth: await V.authFor(u, pw) });
const rowOf = u => L.one('SELECT data FROM users WHERE username=?', u).data;

// The copy the website used to make (accounts.js before Dec 22 2026), written into the database the same way.
async function oldCopy(username, dek) {
  const c = L.cfg(); c.escrowKey = c.escrowKey || Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'); L.setCfg(c);
  const k = await crypto.subtle.importKey('raw', Buffer.from(c.escrowKey, 'hex'), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12)), ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, Buffer.from(await raw(dek), 'base64'));
  const u = L.findUser(username); u.escrow = { iv: Buffer.from(iv).toString('base64'), ct: Buffer.from(ct).toString('base64') }; L.saveUser(u);
}
// The audit's proof: nothing but what is in the database. Returns every books key it can recover.
async function databaseOnly() {
  const cfg = JSON.parse(L.one("SELECT v FROM cfg WHERE k='config'").v), out = {};
  if (!cfg.escrowKey) return out;
  const k = await crypto.subtle.importKey('raw', Buffer.from(cfg.escrowKey, 'hex'), 'AES-GCM', false, ['decrypt']);
  for (const r of L.rows('SELECT username, data FROM users')) {
    const e = JSON.parse(r.data).escrow;
    if (e) out[r.username] = Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(e.iv, 'base64') }, k, Buffer.from(e.ct, 'base64'))).toString('base64');
  }
  return out;
}

async function makeUser(username, extra, books) {
  const nv = await V.newVault(PW), u = { username, name: username.split('@')[0], email: username.includes('@') ? username : '', created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
  nv.cookie = (await login(username)).cookie;
  if (books) {   // a person key pair and one company, as the browser makes them
    const pk = await V.newPersonKeys(nv.dek); assert.equal((await post('/api/me/keys', pk, nv.cookie)).status, 200); nv.pub = pk.pub; nv.priv = pk.priv;
    nv.ck = await V.newCompanyKey(); nv.file = V.newCompanyFile(); nv.json = JSON.stringify({ company: books, payee: 'MADE UP PAYEE ' + username });
    const r = await post('/api/companies/create?file=' + nv.file, await V.sealBooks(nv.ck, nv.json), nv.cookie, { 'X-LD-Key': await V.lockCompanyKeyFor(nv.pub, nv.ck) });
    assert.equal(r.status, 200, r.data.error);
  }
  return nv;
}
// what keys.js sends after the code was typed back
async function saveCode(username, nv, cookie, pw = PW) {
  const nr = await V.newRecovery(nv.dek);
  const seen = (await get('/api/me', cookie)).data.codeId;   // the state the page saw, as keys.js sends it
  const r = await post('/api/me/own-key', { auth: await V.authFor(username, pw), recAuth: await V.recAuthFor(username, nr.recovery), vaultRec: nr.rec, name: username, seen }, cookie);
  return { ...r, code: nr.recovery };
}
const openCompany = async (dek, username, file) => {
  const c = await login(username, username === 'amy@example.com' && amyPw !== PW ? amyPw : PW), me = (await get('/api/me', c.cookie)).data;
  const list = (await get('/api/companies', c.cookie)).data.list, co = list.find(x => x.file === file);
  const ck = await V.unlockCompanyKey(await V.openPrivate(dek, me.priv), co.key);
  return V.openBooks(ck, (await get('/api/books?file=' + file, c.cookie)).data.text);
};
let amyPw = PW, boss, amy, bob, cat;

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  boss = await makeUser('boss', { admin: true }, 'Owner Hotel');
  amy = await makeUser('amy@example.com', { apps: { books: true } }, 'Amy Bakery');
  bob = await makeUser('bob@example.com', { apps: { books: true } }, 'Bob Garage');
  cat = await makeUser('cat@example.com', { apps: { books: true } }, 'Cat Salon');
  await makeUser('clerk@example.com', { apps: { hotel: true } });
  for (const [n, u] of [['boss', boss], ['amy@example.com', amy], ['bob@example.com', bob], ['cat@example.com', cat]]) await oldCopy(n, u.dek);
});
after(() => h.close());

test('before: the audit proof works on people who have not saved a code, and the website takes no new copies', async () => {
  const got = await databaseOnly();
  assert.equal(got['amy@example.com'], await raw(amy.dek)); assert.equal(Object.keys(got).length, 4);
  assert.equal((await post('/api/me/escrow', { dek: await raw(amy.dek) }, amy.cookie)).status, 410);
  const nv = await V.newVault(PW);
  await post('/api/signup', { name: 'New Person', email: 'new@example.com', auth: await V.authFor('new@example.com', PW), recAuth: await V.recAuthFor('new@example.com', nv.recovery), vault: nv.vault, dek: await raw(nv.dek) });
  assert.ok(L.findUser('new@example.com'), 'signed up'); assert.ok(!L.findUser('new@example.com').escrow, 'a key sent by an old page is not kept');
});

test('states: who is asked, the sentence, and the owner sees only a number', async () => {
  let r = await login('amy@example.com'); assert.equal(r.data.needsCode, true);
  assert.equal((await login('clerk@example.com')).data.needsCode, false, 'no books: not stopped at sign-in');
  const me = (await get('/api/me', amy.cookie)).data; assert.equal(me.needsCode, true); assert.equal(me.ownKey, false); assert.equal(me.booksPrivacy, 'copy');
  const list = (await get('/api/admin/users', boss.cookie)).data;
  assert.equal(list.waitingForCode, 4); assert.ok(!/escrow|recHash|vault/.test(JSON.stringify(list)), 'no names or keys with the count');
});

test('nothing is erased without the password and good data', async () => {
  const nr = await V.newRecovery(amy.dek), good = { recAuth: await V.recAuthFor('amy@example.com', nr.recovery), vaultRec: nr.rec };
  const before_ = rowOf('amy@example.com');
  assert.equal((await post('/api/me/own-key', { ...good, auth: await V.authFor('amy@example.com', 'wrong password!') }, amy.cookie)).status, 400);
  assert.equal((await post('/api/me/own-key', { auth: await V.authFor('amy@example.com', PW), recAuth: good.recAuth }, amy.cookie)).status, 400);
  assert.equal((await post('/api/me/own-key', good)).status, 401);
  assert.equal(rowOf('amy@example.com'), before_);
});

test('after saving a code: that copy is gone, others are untouched, and the database-only read gets nothing of theirs', async () => {
  const r = await saveCode('amy@example.com', amy, amy.cookie); assert.equal(r.status, 200, r.data.error); assert.equal(r.data.erased, true); assert.equal(r.data.privacy, 'had-copy', 'a copy existed, so it does not claim only you'); assert.ok(r.data.until);
  amy.code = r.code;
  assert.ok(!('escrow' in JSON.parse(rowOf('amy@example.com'))));
  const got = await databaseOnly();
  assert.ok(!got['amy@example.com'], 'the audit proof now fails'); assert.equal(got['bob@example.com'], await raw(bob.dek), 'bob has not saved one yet');
  const all = L.rows('SELECT data FROM users').map(x => x.data).join('') + L.rows('SELECT v FROM cfg').map(x => x.v).join('') + L.rows('SELECT data FROM blobs').map(x => x.data).join('') + L.rows('SELECT line FROM log').map(x => x.line).join('');
  assert.ok(!all.includes(await raw(amy.dek)), 'the key is nowhere'); assert.ok(!all.includes(amy.code) && !all.includes(amy.code.replace(/-/g, '')), 'nor the code');
  assert.equal((await post('/api/me/escrow', { dek: await raw(amy.dek) }, amy.cookie)).status, 410);
  assert.equal((await login('amy@example.com')).data.needsCode, false);
  assert.equal((await get('/api/admin/users', boss.cookie)).data.waitingForCode, 3);
});

test('second device: the password alone opens the books in the browser, with nothing from a server copy', async () => {
  const r = await login('amy@example.com');
  const dek = await V.unlockWithPassword(r.data.vault, PW);
  assert.equal(await openCompany(dek, 'amy@example.com', amy.file), amy.json);
});

test('the server cannot unwrap with what it is sent at sign-in', async () => {
  const auth = await V.authFor('amy@example.com', PW), u = JSON.parse(rowOf('amy@example.com'));
  await assert.rejects(V.unlockWithPassword(u.vault, auth)); await assert.rejects(V.unlockWithPassword(u.vault, u.hash));
  await assert.rejects(V.unlockWithRecovery(u.vault, await V.recAuthFor('amy@example.com', amy.code)));
});

test('owner reset: he cannot set a password; even the state an older reset left behind gives no key and the books stay locked', async () => {
  const TEMP = 'owner chose this';
  assert.equal((await post('/api/admin/2fa-reset', { username: 'amy@example.com' }, boss.cookie)).status, 200);
  assert.equal((await post('/api/admin/reset', { username: 'amy@example.com', auth: await V.authFor('amy@example.com', TEMP) }, boss.cookie)).status, 410);
  const x = L.findUser('amy@example.com'); L.setPw(x, await V.authFor('amy@example.com', TEMP)); x.mustChange = true; x.needRecovery = true; delete x.booksHold; L.saveUser(x); L.dropSessionsOf(x.username);
  const r = await login('amy@example.com', TEMP); assert.equal(r.data.needRecovery, true);
  const o = await post('/api/vault/reopen', {}, r.cookie); assert.equal(o.data.dek, null, 'the audit proof now fails');
  assert.equal((await get('/api/books?file=' + amy.file, r.cookie)).status, 403);
  await assert.rejects(V.unlockWithPassword(r.data.vault, TEMP));
  // nor can he put a recovery code of his own over hers
  const nr = await V.newRecovery(await V.newCompanyKey()), rec = JSON.parse(rowOf('amy@example.com')).vault.rec;
  assert.equal((await post('/api/recovery/new', { auth: await V.authFor('amy@example.com', TEMP), recAuth: await V.recAuthFor('amy@example.com', nr.recovery), vaultRec: nr.rec }, r.cookie)).status, 403);
  assert.equal((await post('/api/me/own-key', { auth: await V.authFor('amy@example.com', TEMP), recAuth: await V.recAuthFor('amy@example.com', nr.recovery), vaultRec: nr.rec }, r.cookie)).status, 403);
  assert.equal((await post('/api/password', { old: await V.authFor('amy@example.com', TEMP), auth: await V.authFor('amy@example.com', TEMP), vaultPw: r.data.vault.pw, vaultRec: nr.rec }, r.cookie)).status, 403);
  assert.deepEqual(JSON.parse(rowOf('amy@example.com')).vault.rec, rec);
  amyPw = TEMP;
});

test('forgotten password with the code: the books open', async () => {
  const recAuth = await V.recAuthFor('amy@example.com', amy.code);
  const c = await post('/api/recover/check', { username: 'amy@example.com', recAuth }); assert.equal(c.status, 200);
  const dek = await V.unlockWithRecovery({ rec: c.data.rec }, amy.code);
  assert.equal((await post('/api/recover', { username: 'amy@example.com', recAuth, auth: await V.authFor('amy@example.com', NEW), vaultPw: await V.passwordWrap(dek, NEW) })).status, 200);
  amyPw = NEW;
  const r = await login('amy@example.com', NEW); assert.equal(r.data.needRecovery, false); assert.equal(r.data.needsCode, false);
  assert.equal(await openCompany(await V.unlockWithPassword(r.data.vault, NEW), 'amy@example.com', amy.file), amy.json);
  amy.cookie = r.cookie;
});

test('e-mail reset link for someone with a saved code carries no key', async () => {
  L.sql.exec("INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)", (await import('node:crypto')).createHash('sha256').update('a'.repeat(64)).digest('hex'), 'amy@example.com', 'reset', Date.now() + 6e5);
  const c = await post('/api/reset/check', { token: 'a'.repeat(64) });
  assert.equal(c.status, 200); assert.equal(c.data.dek, null); assert.equal(c.data.needsRecoveryCode, true);
  // a made-up "new lock" from the link holder is not accepted as opening the books
  const fake = await V.passwordWrap(await V.newCompanyKey(), 'attacker password');
  assert.equal((await post('/api/reset', { token: 'a'.repeat(64), auth: await V.authFor('amy@example.com', 'attacker password'), vaultPw: fake })).status, 200);
  const u = JSON.parse(rowOf('amy@example.com')); assert.equal(u.needRecovery, true); assert.notDeepEqual(u.vault.pw, fake);
});

test('forgot password without the code: the account works again, the old books are set aside and not deleted', async () => {
  const r = await login('amy@example.com', 'attacker password'); assert.equal(r.data.needRecovery, true);
  const nv = await V.newVault(NEW), oldRec = JSON.parse(rowOf('amy@example.com')).vault.rec;
  const text = L.getBlob('books:' + amy.file);
  assert.equal((await post('/api/vault/restart', { old: await V.authFor('amy@example.com', 'attacker password'), auth: await V.authFor('amy@example.com', NEW), recAuth: await V.recAuthFor('amy@example.com', nv.recovery), vault: nv.vault }, r.cookie)).status, 200);
  assert.equal(L.getBlob('books:' + amy.file), text, 'not deleted');
  assert.match(L.one('SELECT owner FROM companies WHERE file=?', amy.file).owner, /^#locked:amy@example\.com:/);
  const u = JSON.parse(rowOf('amy@example.com'));
  assert.ok(!u.pub && !u.priv && !u.noCopy && !u.escrow);
  assert.deepEqual(u.setAside[0].rec, oldRec, 'the old lock is kept');
  // if the old code turns up, what was kept still opens the books
  const oldDek = await V.unlockWithRecovery({ rec: u.setAside[0].rec }, amy.code);
  const priv = await V.openPrivate(oldDek, u.setAside[0].priv), k = JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', amy.file).keys);
  assert.equal(await V.openBooks(await V.unlockCompanyKey(priv, k.members['amy@example.com'].key), text), amy.json);
  const again = await login('amy@example.com', NEW); assert.equal(again.data.needsCode, true, 'a new code is asked for');
  assert.equal((await get('/api/companies', again.cookie)).data.list.length, 0);
  amy.cookie = again.cookie; amy.dek = nv.dek; amyPw = NEW;
  assert.equal((await saveCode('amy@example.com', amy, amy.cookie, NEW)).data.erased, true);
});

test('shared company: opens for the invited person, and the sentence is honest until both have saved a code', async () => {
  assert.equal((await post('/api/share/add', { file: bob.file, username: 'cat@example.com', role: 'edit', key: await V.lockCompanyKeyFor(cat.pub, bob.ck) }, bob.cookie)).status, 200);
  assert.equal((await saveCode('bob@example.com', bob, bob.cookie)).data.privacy, 'shared-copy', 'cat still has a copy, so the website can reach bob\'s company through cat');
  // ... and that is really so: database only, through cat's key to bob's company
  const got = await databaseOnly(), catDek = await crypto.subtle.importKey('raw', Buffer.from(got['cat@example.com'], 'base64'), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const keys = JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', bob.file).keys);
  assert.equal(await V.openBooks(await V.unlockCompanyKey(await V.openPrivate(catDek, cat.priv), keys.members['cat@example.com'].key), L.getBlob('books:' + bob.file)), bob.json);
  assert.equal((await get('/api/me', cat.cookie)).data.booksPrivacy, 'copy');
  assert.equal((await saveCode('cat@example.com', cat, cat.cookie)).data.privacy, 'had-copy');
  assert.equal((await get('/api/me', bob.cookie)).data.booksPrivacy, 'had-copy');
  const list = (await get('/api/companies', cat.cookie)).data.list, co = list.find(x => x.file === bob.file);
  assert.equal(await V.openBooks(await V.unlockCompanyKey(await V.openPrivate(cat.dek, cat.priv), co.key), L.getBlob('books:' + bob.file)), bob.json);
  assert.ok(!(await databaseOnly())['cat@example.com']);
});

test('invited person who starts over waits for the owner to hand the key over again', async () => {
  const u = L.findUser('cat@example.com'); u.needRecovery = true; L.saveUser(u);
  const nv = await V.newVault(NEW);
  assert.equal((await post('/api/vault/restart', { old: await V.authFor('cat@example.com', PW), auth: await V.authFor('cat@example.com', NEW), recAuth: await V.recAuthFor('cat@example.com', nv.recovery), vault: nv.vault }, cat.cookie)).status, 200);
  assert.equal(JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', bob.file).keys).members['cat@example.com'].key, null);
  const pk = await V.newPersonKeys(nv.dek); assert.equal((await post('/api/me/keys', pk, cat.cookie)).status, 200);
  // Dec 22 2026: nothing is handed over by itself any more; the company's owner is asked first
  const wait = (await get('/api/share/pending', bob.cookie)).data;
  assert.deepEqual(wait.pending, []); assert.deepEqual(wait.approvals.map(p => p.username), ['cat@example.com']);
  const key = await V.lockCompanyKeyFor(pk.pub, bob.ck), add = { file: bob.file, username: 'cat@example.com', role: 'edit', key };
  const no = await post('/api/share/add', add, bob.cookie); assert.equal(no.status, 409, 'an old page adding it by itself is refused'); assert.match(no.data.error, /started over/);
  // a re-key (made when somebody else is removed) does not slip it to them either
  const k0 = JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', bob.file).keys), v = (await get('/api/books/version?file=' + bob.file, bob.cookie)).data.version;
  assert.equal((await post('/api/share/rekey', { file: bob.file, if: v, env: await V.sealBooks(bob.ck, bob.json), keys: { 'bob@example.com': k0.members['bob@example.com'].key, 'cat@example.com': key } }, bob.cookie)).status, 200);
  const k1 = JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', bob.file).keys).members['cat@example.com'];
  assert.equal(k1.key, null); assert.ok(k1.again, 'still waiting');
  assert.equal((await post('/api/share/add', { ...add, approve: true }, bob.cookie)).status, 200);
  assert.equal(JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', bob.file).keys).members['cat@example.com'].key, key);
});

test('the owner follows the same rule; with everyone done no key can be read from the database', async () => {
  assert.equal((await saveCode('boss', boss, boss.cookie)).data.erased, true);
  assert.deepEqual(await databaseOnly(), {});
});

test('a backup made before (plain books in a file) is locked again with the company key on restore', async () => {
  const backup = bob.json, v = (await get('/api/books/version?file=' + bob.file, bob.cookie)).data.version;
  const r = await post('/api/books/save?file=' + bob.file + '&if=' + v, await V.sealBooks(bob.ck, backup), bob.cookie);
  assert.equal(r.status, 200); assert.equal(await V.openBooks(bob.ck, L.getBlob('books:' + bob.file)), backup);
});
