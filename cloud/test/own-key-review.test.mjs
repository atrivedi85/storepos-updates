// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/own-key-review.test.mjs
// The findings of the review of the recovery-code step (Dec 22 2026), as tests. Made-up people only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', NEW = 'my own new password';
let h, L, boss;
const J = { 'x-ld': '1', 'content-type': 'application/json' };
async function post(path, body, cookie, more) { const r = await fetch(h.url + path, { method: 'POST', headers: { ...J, ...(cookie ? { cookie } : {}), ...more }, body: typeof body === 'string' ? body : JSON.stringify(body || {}) }); const sc = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); let data = {}; try { data = await r.json(); } catch (e) { /* none */ } return { status: r.status, data, cookie: sc }; }
const get = async (path, cookie) => { const r = await fetch(h.url + path, { headers: { 'x-ld': '1', cookie } }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
const login = async (u, pw = PW) => post('/api/login', { username: u, auth: await V.authFor(u, pw) });
const user = u => L.findUser(u);
const codeWorks = async (u, code, as) => (await post('/api/recover/check', { username: u, recAuth: await V.recAuthFor(as || u, code) })).status === 200;
async function oldCopy(username, dek) {
  const c = L.cfg(); c.escrowKey = c.escrowKey || crypto.randomBytes(32).toString('hex'); L.setCfg(c);
  const iv = crypto.randomBytes(12), k = await crypto.webcrypto.subtle.importKey('raw', Buffer.from(c.escrowKey, 'hex'), 'AES-GCM', false, ['encrypt']);
  const u = user(username); delete u.noCopy; delete u.hadCopy;
  u.escrow = { iv: iv.toString('base64'), ct: Buffer.from(await crypto.webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, await crypto.webcrypto.subtle.exportKey('raw', dek))).toString('base64') }; L.saveUser(u);
}
async function person(username, extra = {}, company) {
  const nv = await V.newVault(PW), u = { username, name: username.split('@')[0], email: username.includes('@') ? username : '', apps: { books: true }, created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
  nv.username = username; nv.cookie = (await login(username)).cookie;
  if (company) await addCompany(nv, company);
  return nv;
}
async function addCompany(nv, name) {
  if (!user(nv.username).pub) { const pk = await V.newPersonKeys(nv.dek); assert.equal((await post('/api/me/keys', pk, nv.cookie)).status, 200); }
  nv.ck = await V.newCompanyKey(); nv.file = V.newCompanyFile(); nv.json = JSON.stringify({ company: name, payee: 'MADE UP PAYEE ' + name });
  const r = await post('/api/companies/create?file=' + nv.file, await V.sealBooks(nv.ck, nv.json), nv.cookie, { 'X-LD-Key': await V.lockCompanyKeyFor(user(nv.username).pub, nv.ck) });
  assert.equal(r.status, 200, r.data.error);
}
// what keys.js sends after the code was typed back
async function makeSave(nv, cookie, more = {}, pw = PW) {
  const seen = (await get('/api/me', cookie)).data.codeId;
  const nr = await V.newRecovery(nv.dek);
  const body = { auth: await V.authFor(nv.username, pw), recAuth: await V.recAuthFor(nv.username, nr.recovery), vaultRec: nr.rec, name: nv.username, seen, ...more };
  return { body, code: nr.recovery, send: () => post('/api/me/own-key', body, cookie) };
}
const save = async (nv, cookie, more, pw) => { const s = await makeSave(nv, cookie, more, pw); return { ...(await s.send()), code: s.code }; };
// an e-mail reset by somebody who has neither password nor code, then "I lost my recovery code"
async function resetAndStartOver(username, pw) {
  const t = crypto.randomBytes(32).toString('hex');
  L.sql.exec('INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)', crypto.createHash('sha256').update(t).digest('hex'), username, 'reset', Date.now() + 6e5);
  assert.equal((await post('/api/reset', { token: t, auth: await V.authFor(username, pw) })).status, 200);
  const lg = await login(username, pw), nv = await V.newVault(pw);
  assert.equal((await post('/api/vault/restart', { old: await V.authFor(username, pw), auth: await V.authFor(username, pw), recAuth: await V.recAuthFor(username, nv.recovery), vault: nv.vault }, lg.cookie)).status, 200);
  nv.username = username; nv.cookie = (await login(username, pw)).cookie; return nv;
}

before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); boss = await person('boss@example.com', { admin: true }); });
after(() => h.close());

test('B1: two devices: the second first-time save is refused and the first code stays the valid one', async () => {
  const a = await person('two@example.com', {}, 'Two Co'); await oldCopy(a.username, a.dek);
  const c2 = (await login(a.username)).cookie;
  const one = await makeSave(a, a.cookie), two = await makeSave(a, c2);   // both screens opened before either finished
  assert.equal((await one.send()).status, 200);
  const r = await two.send();
  assert.equal(r.status, 409); assert.equal(r.data.error, 'A recovery code was already saved on another device. Use that one.');
  assert.equal(await codeWorks(a.username, one.code), true); assert.equal(await codeWorks(a.username, two.code), false);
  // an old tab that claims to have seen the current state still cannot replace it without "New recovery code"
  assert.equal((await save(a, c2)).status, 409);
  // the same request again (the answer got lost) is fine and changes nothing
  const before_ = JSON.stringify(user(a.username).noCopy);
  assert.equal((await one.send()).status, 200); assert.equal(JSON.stringify(user(a.username).noCopy), before_);
});

test('B1: "New recovery code" needs the password, what the screen saw, and keeps the old code until then', async () => {
  const a = await person('new-code@example.com', {}, 'N Co'), first = await save(a, a.cookie); assert.equal(first.status, 200);
  const stale = await makeSave(a, a.cookie, { replace: true });
  assert.equal((await save(a, a.cookie, { replace: true, auth: await V.authFor(a.username, 'wrong password!') })).status, 400);
  assert.equal(await codeWorks(a.username, first.code), true, 'nothing changed yet');
  const second = await save(a, a.cookie, { replace: true }); assert.equal(second.status, 200);
  assert.equal(await codeWorks(a.username, second.code), true); assert.equal(await codeWorks(a.username, first.code), false);
  assert.equal((await stale.send()).status, 409, 'a screen opened before that cannot replace it');
  // the older ways of replacing a code without typing it back are closed
  assert.equal((await post('/api/recovery/new', { auth: await V.authFor(a.username, PW), recAuth: stale.body.recAuth, vaultRec: stale.body.vaultRec }, a.cookie)).status, 410);
  assert.equal((await post('/api/password', { old: await V.authFor(a.username, PW), auth: await V.authFor(a.username, PW), vaultPw: user(a.username).vault.pw, vaultRec: stale.body.vaultRec }, a.cookie)).status, 410);
  assert.equal(await codeWorks(a.username, second.code), true);
});

test('B2: the off switch stops asking, keeps saved codes, and takes no key copy back', async () => {
  const done = await person('done@example.com', {}, 'D Co'), todo = await person('todo@example.com', {}, 'T Co');
  await oldCopy(done.username, done.dek); await oldCopy(todo.username, todo.dek);
  const s = await save(done, done.cookie);
  h.env.BOOKS_CODE_STEP = 'off';
  try {
    assert.equal((await login(todo.username)).data.needsCode, false);
    assert.equal((await get('/api/me', todo.cookie)).data.needsCode, false);
    assert.ok(user(todo.username).escrow, 'their copy is left as it was');
    assert.equal((await login(done.username)).data.needsCode, false);
    assert.equal(await codeWorks(done.username, s.code), true);
    assert.equal((await post('/api/me/escrow', { dek: Buffer.alloc(32, 1).toString('base64') }, done.cookie)).status, 410);
    assert.equal((await post('/api/me/escrow', { dek: Buffer.alloc(32, 1).toString('base64') }, todo.cookie)).status, 410);
    assert.ok(!user(done.username).escrow);
  } finally { delete h.env.BOOKS_CODE_STEP; }
  assert.equal((await login(todo.username)).data.needsCode, true, 'on again: asked again');
  h.env.BOOKS_CODE_STEP = 'on'; assert.equal((await login(todo.username)).data.needsCode, true); delete h.env.BOOKS_CODE_STEP;
});

test('S1/S2: "only you" is never claimed for somebody whose key was ever on the website', async () => {
  const fresh = await person('fresh@example.com', {}, 'F Co'), r1 = await save(fresh, fresh.cookie);
  assert.equal(r1.data.privacy, 'only-you');
  const old = await person('old@example.com', {}, 'O Co'); await oldCopy(old.username, old.dek);
  const r2 = await save(old, old.cookie); assert.equal(r2.data.privacy, 'had-copy'); assert.equal(r2.data.until, user(old.username).hadCopy);
  // sharing with somebody who had one spreads it
  const pk = user(old.username).pub;
  await post('/api/share/add', { file: fresh.file, username: old.username, role: 'edit', key: await V.lockCompanyKeyFor(pk, fresh.ck) }, fresh.cookie);
  assert.equal((await get('/api/me', fresh.cookie)).data.booksPrivacy, 'had-copy');
});

test('S7: a sign-in name change keeps the old code until the new one is typed back', async () => {
  const e = await person('emil', { email: 'emil@example.com' }, 'E Co'); await oldCopy('emil', e.dek);
  const s = await save(e, e.cookie), to = 'emil@example.com';
  const base = { email: to, auth: await V.authFor('emil', PW), newAuth: await V.authFor(to, PW) };
  const nr = await V.newRecovery(e.dek);
  assert.equal((await post('/api/me/rename', { ...base, recAuth: await V.recAuthFor(to, nr.recovery), vaultRec: nr.rec }, e.cookie)).status, 410, 'an old page is told to reload, nothing changes');
  assert.ok(user('emil'));
  assert.equal((await post('/api/me/rename', base, e.cookie)).status, 200);
  const found = (await post('/api/login/resolve', { id: 'emil' })).data; assert.deepEqual([found.username, found.recName], [to, 'emil']);
  assert.equal(await codeWorks(to, s.code, found.recName), true, 'the old code still works');
  const me = (await get('/api/me', e.cookie)).data; assert.equal(me.needsCode, true); assert.equal(me.renewCode, true);
  e.username = to;
  assert.equal((await save(e, e.cookie)).status, 200);
  assert.equal(await codeWorks(to, s.code, 'emil'), false); assert.ok(!user(to).recName && !user(to).renewCode);
});

test('S4: set-aside books open again with the old code or the old password; nothing is thrown away', async () => {
  const a = await person('aside@example.com', {}, 'Aside Co'), s = await save(a, a.cookie), file = a.file, json = a.json;
  const nv = await resetAndStartOver(a.username, NEW);
  const pk = await V.newPersonKeys(nv.dek); await post('/api/me/keys', pk, nv.cookie);
  assert.equal((await get('/api/me', nv.cookie)).data.setAside, 1);
  const [set] = (await get('/api/setaside', nv.cookie)).data.sets;
  const oldDek = await V.unlockWithRecovery({ rec: set.rec }, s.code);
  assert.ok(await V.unlockWithPassword({ pw: set.pw }, PW), 'the old password lock is kept too');
  const ck = await V.unlockCompanyKey(await V.openPrivate(oldDek, set.priv), set.companies[0].key);
  const files = [{ file, key: await V.lockCompanyKeyFor(pk.pub, ck) }];
  assert.equal((await post('/api/setaside/restore', { auth: await V.authFor(a.username, PW), stamp: set.stamp, files }, nv.cookie)).status, 400, 'needs today\'s password');
  assert.equal((await post('/api/setaside/restore', { auth: await V.authFor(a.username, NEW), stamp: set.stamp, files }, boss.cookie)).status, 400, 'nobody else');
  assert.equal((await post('/api/setaside/restore', { auth: await V.authFor(a.username, NEW), stamp: set.stamp, files }, nv.cookie)).status, 200);
  const list = (await get('/api/companies', nv.cookie)).data.list; assert.equal(list.length, 1);
  assert.equal(await V.openBooks(await V.unlockCompanyKey(await V.openPrivate(nv.dek, pk.priv), list[0].key), (await get('/api/books?file=' + file, nv.cookie)).data.text), json);
  assert.ok(user(a.username).setAside[0].restored[file], 'the old lock of the company key is kept');
  assert.equal((await get('/api/me', nv.cookie)).data.setAside, 0);
});

test('S9: a store-only owner who starts over is waiting for the store PC again, not stuck with a dead key', async () => {
  const s = await person('store@example.com', { apps: { pos: true } });
  await post('/api/me/keys', await V.newPersonKeys(s.dek), s.cookie);
  L.sql.exec("INSERT INTO stores(id,name,owner,created,dev_hash,seen) VALUES('st1','Sample',?,1,?,1)", s.username, crypto.createHash('sha256').update('b'.repeat(64)).digest('hex'));
  L.sql.exec("INSERT INTO store_members(store_id,user,role,wrapped,added_by,created) VALUES('st1',?,'owner','OLDWRAP',?,1)", s.username, s.username);
  const nv = await resetAndStartOver(s.username, NEW);
  assert.equal(L.one("SELECT wrapped FROM store_members WHERE store_id='st1'").wrapped, null);
  const pk = await V.newPersonKeys(nv.dek); await post('/api/me/keys', pk, nv.cookie);   // the store sign-in makes a new pair
  const r = await post('/api/pos/device/pending', {}, undefined, { 'x-pos-device': 'b'.repeat(64) });
  assert.deepEqual(r.data.pending.map(p => p.username), [s.username], 'the store PC sees them and makes a new locked copy');
});

test('weak passwords: an older lock is remade with more rounds, only by the person, only stronger', async () => {
  const a = await person('weak@example.com');
  const old = { ...user(a.username).vault };
  // as it was made before: 600,000 rounds
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const base = await crypto.webcrypto.subtle.importKey('raw', Buffer.from(PW), 'PBKDF2', false, ['deriveKey']);
  const kek = await crypto.webcrypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey']);
  const u = user(a.username); u.vault = { pw: { salt: salt.toString('base64'), iter: 600000, iv: iv.toString('base64'), ct: Buffer.from(await crypto.webcrypto.subtle.wrapKey('raw', a.dek, kek, { name: 'AES-GCM', iv })).toString('base64') }, rec: old.rec }; L.saveUser(u);
  assert.equal(V.weakWrap(user(a.username).vault), true);
  const vault = user(a.username).vault;
  assert.equal(await V.upgradeWrap(async (p, b) => { const r = await post(p, b, a.cookie); if (r.status !== 200) throw new Error(r.data.error); return r.data; }, a.username, PW, vault, a.dek), true);
  const now = user(a.username).vault; assert.equal(now.pw.iter, 1500000); assert.deepEqual(now.rec, old.rec);
  const raw = async k => Buffer.from(await crypto.webcrypto.subtle.exportKey('raw', k)).toString('base64');
  assert.equal(await raw(await V.unlockWithPassword(now, PW)), await raw(a.dek), 'same books key');
  assert.equal((await post('/api/me/rewrap', { auth: await V.authFor(a.username, 'wrong password!'), vaultPw: now.pw }, a.cookie)).status, 400);
  assert.equal((await post('/api/me/rewrap', { auth: await V.authFor(a.username, PW), vaultPw: { ...now.pw, iter: 200000 } }, a.cookie)).data.changed, false, 'never weaker');
});

test('choosing a password: common ones are refused, a passphrase is welcome, no capital or symbol rules', () => {
  for (const bad of ['password123', 'sunshine12', 'Sunshine2024!', 'P@ssw0rd123', 'qwertyuiop', '1234567890', '8125551234', 'aaaaaaaaaaaa', 'abcabcabcabc', 'trustno1trustno1', 'welcome123!', 'footballfootball', 'mayapatel1', 'short'])
    assert.ok(V.newPasswordProblem(bad, 'maya.patel@example.com'), bad + ' is refused');
  for (const good of ['correct horse battery', 'maria bakes bread', 'purple-tiger-lamp', 'seven blue kettles', 'a brand new password', 'x7#qLm2!vRp9'])
    assert.equal(V.newPasswordProblem(good, 'maya.patel@example.com'), '', good);
  assert.equal(V.passwordProblem('password123'), '', 'signing in with an old password is unchanged');
});

test('S8: old copies of people without books are counted for the owner (a number only), never erased on their own', async () => {
  const before_ = (await get('/api/admin/users', boss.cookie)).data.otherCopies;
  const c = await person('nobooks@example.com'); await oldCopy(c.username, c.dek);
  const list = (await get('/api/admin/users', boss.cookie)).data;
  assert.equal(list.otherCopies, before_ + 1);
  assert.equal((await login(c.username)).data.needsCode, false);
  assert.ok(user(c.username).escrow);
});

test('N1: a damaged old copy: the reset page says the recovery code is needed', async () => {
  const d = await person('damaged@example.com', {}, 'Damaged Co'); await oldCopy(d.username, d.dek);
  const t = crypto.randomBytes(32).toString('hex');
  L.sql.exec('INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)', crypto.createHash('sha256').update(t).digest('hex'), d.username, 'reset', Date.now() + 6e5);
  assert.equal((await post('/api/reset/check', { token: t })).data.needsRecoveryCode, false);
  const u = user(d.username); u.escrow = { iv: u.escrow.iv, ct: Buffer.from('not the real copy, damaged').toString('base64') }; L.saveUser(u);
  const r = (await post('/api/reset/check', { token: t })).data;
  assert.equal(r.dek, null); assert.equal(r.needsRecoveryCode, true);
});
