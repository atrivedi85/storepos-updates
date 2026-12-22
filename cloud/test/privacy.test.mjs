// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/privacy.test.mjs
// The owner's privacy rule (Dec 21 2026): he can't set or learn anyone's password. He can send a reset link to the person's own
// e-mail, or turn off their two-step sign-in (their books then stay locked until they confirm with their password). They are told
// about every such action by e-mail and in "Sign-in activity". Made-up people only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import { useFakeMail, sent, body, to, mailBox } from './fake-smtp.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', NEW = 'my own new password';
let h, L, boss;
async function call(method, path, body_, cookie) {
  const r = await fetch(h.url + path, { method, headers: { 'x-ld': '1', ...(body_ ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body_ ? JSON.stringify(body_) : undefined });
  const c = r.headers.getSetCookie().map(x => x.split(';')[0]).join('; '); let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
  return { status: r.status, data, cookie: c };
}
const post = (p, b, c) => call('POST', p, b || {}, c), get = (p, c) => call('GET', p, undefined, c);
async function makeUser(username, extra) { const nv = await V.newVault(PW), u = { username, name: username.split('@')[0], email: username.includes('@') ? username : '', created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); return nv; }
const login = async (u, pw = PW) => post('/api/login', { username: u, auth: await V.authFor(u, pw) });
const mails = async who => { await new Promise(r => setTimeout(r, 150)); return sent.filter(m => to(m).includes(who)).map(body); };
const activity = async cookie => (await get('/api/me/activity', cookie)).data.activity.map(a => a.what);
const tokens = u => L.one("SELECT COUNT(*) n FROM acct_tokens WHERE user=? AND kind='reset'", u).n;

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); useFakeMail(L);
  await makeUser('boss', { admin: true, email: 'owner@example.com' }); boss = (await login('boss')).cookie;
});
after(() => h.close());

test('the owner can only send a reset link, to the person\'s own e-mail, and never sees it', async () => {
  await makeUser('asha@example.com'); await makeUser('nomail'); await makeUser('waiting@example.com', { pending: true });
  const asha = (await login('asha@example.com')).cookie;
  assert.equal((await post('/api/admin/reset', { username: 'asha@example.com', auth: await V.authFor('asha@example.com', 'owner chose this one') }, boss)).status, 410);
  assert.equal((await login('asha@example.com', 'owner chose this one')).status, 401);
  assert.equal((await post('/api/admin/reset-link', { username: 'asha@example.com' }, asha)).status, 403, 'only the owner');
  // a different address in the request is ignored: there is no way to redirect the link
  const r = await post('/api/admin/reset-link', { username: 'asha@example.com', email: 'owner@example.com', to: 'owner@example.com' }, boss);
  assert.equal(r.status, 200); assert.deepEqual(r.data, { ok: true }, 'no link, token or password comes back to the owner');
  assert.equal((await mails('owner@example.com')).length, 0);
  const [m] = await mails('asha@example.com'); assert.match(m, /The site owner sent you a password reset link on .*Central time/);
  const token = /reset=([a-f0-9]{64})/.exec(m)[1];
  assert.equal((await login('asha@example.com')).status, 200, 'the password has not changed');
  assert.equal((await post('/api/reset', { token, auth: await V.authFor('asha@example.com', NEW) })).status, 200);
  assert.equal((await post('/api/reset', { token, auth: await V.authFor('asha@example.com', 'another password 1') })).status, 410, 'single use');
  assert.equal((await post('/api/reset/check', { token })).status, 410);
  const after_ = await mails('asha@example.com'); assert.match(after_.at(-1), /Your password was changed on .*If you did not ask for this/s);
  const list = await activity((await login('asha@example.com', NEW)).cookie);
  assert.match(list[1], /site owner sent a password reset link/); assert.match(list[0], /password was changed with a reset link/);
  for (const u of ['nomail', 'waiting@example.com', 'boss']) assert.equal((await post('/api/admin/reset-link', { username: u }, boss)).status, 400, u);
  assert.match((await post('/api/admin/reset-link', { username: 'nomail' }, boss)).data.error, /no e-mail address/);
});

test('the link lasts 30 minutes and dies when the password or e-mail changes; a failed send leaves nothing behind', async () => {
  await makeUser('bina@example.com'); const realNow = Date.now.bind(Date);
  const link = async () => { L.acctHits = {}; assert.equal((await post('/api/admin/reset-link', { username: 'bina@example.com' }, boss)).status, 200); return /reset=([a-f0-9]{64})/.exec((await mails('bina@example.com')).at(-1))[1]; };
  let t = await link(); Date.now = () => realNow() + 31 * 60e3;
  try { assert.equal((await post('/api/reset/check', { token: t })).status, 410, 'expired'); } finally { Date.now = realNow; }
  t = await link(); const s = (await login('bina@example.com')).cookie, dek = await V.unlockWithPassword((await get('/api/me', s)).data.vault, PW);
  assert.equal((await post('/api/password', { old: await V.authFor('bina@example.com', PW), auth: await V.authFor('bina@example.com', NEW), vaultPw: await V.passwordWrap(dek, NEW) }, s)).status, 200);
  assert.equal((await post('/api/reset/check', { token: t })).status, 410, 'changing the password kills unused links');
  mailBox.down = true;
  try { L.acctHits = {}; const r = await post('/api/admin/reset-link', { username: 'bina@example.com' }, boss); assert.equal(r.status, 502); assert.equal(tokens('bina@example.com'), 0); }
  finally { mailBox.down = false; }
});

test('two-step reset: the person is e-mailed at once and the books stay locked until they confirm with their password', async () => {
  await makeUser('carl@example.com', { tfa: { method: 'app', secret: 'JBSWY3DPEHPK3PXP', trusted: [] } });
  assert.equal((await post('/api/admin/2fa-reset', { username: 'carl@example.com' }, boss)).status, 200);
  const [m] = await mails('carl@example.com'); assert.match(m, /Your sign-in was reset by the site owner on .*If you did not ask for this/s);
  const s = (await login('carl@example.com')).cookie;
  assert.equal((await get('/api/me', s)).data.booksHold, true);
  for (const p of ['/api/companies', '/api/books?file=x', '/api/books/version?file=x', '/api/share/pending', '/api/attach?file=x&id=y']) { const r = await get(p, s); assert.equal(r.status, 403, p); assert.equal(r.data.confirmNeeded, true); }
  assert.equal((await post('/api/me/confirm', { auth: await V.authFor('carl@example.com', 'not my password') }, s)).status, 400);
  assert.equal((await get('/api/companies', s)).status, 403);
  assert.equal((await post('/api/me/confirm', { auth: await V.authFor('carl@example.com', PW) }, s)).status, 200);
  assert.equal((await get('/api/companies', s)).status, 200);
  const list = await activity(s); assert.match(list[1], /site owner reset your two-step sign-in/); assert.match(list[0], /confirmed your password/);
  // the owner resetting his own two-step does not lock his books
  assert.equal((await post('/api/admin/2fa-reset', { username: 'boss' }, boss)).status, 200);
  assert.equal((await get('/api/companies', boss)).status, 200);
});

test('the owner has no route that changes someone\'s e-mail address; activity follows and leaves with the account', async () => {
  await makeUser('dina@example.com'); const s = (await login('dina@example.com')).cookie;
  for (const p of ['/api/admin/apps', '/api/admin/pos-only', '/api/admin/disable']) await post(p, { username: 'dina@example.com', email: 'owner@example.com', apps: {} }, boss);
  await post('/api/admin/disable', { username: 'dina@example.com', disabled: false }, boss);
  assert.equal(L.findUser('dina@example.com').email, 'dina@example.com');
  assert.deepEqual(await activity((await login('dina@example.com')).cookie), []);
  L.sql.exec("INSERT INTO acct_activity(user, at, what) VALUES('dina@example.com', 1, 'x')");
  assert.equal((await post('/api/admin/delete', { username: 'dina@example.com' }, boss)).status, 200);
  assert.equal(L.one("SELECT COUNT(*) n FROM acct_activity WHERE user='dina@example.com'").n, 0);
});
