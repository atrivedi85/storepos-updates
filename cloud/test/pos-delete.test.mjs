// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/pos-delete.test.mjs
// Deleting a login (or unlinking a store) also removes its store memberships, phone tokens, notification choices and the daily
// summaries of stores that were its alone, and never takes anything away from the other people of a shared store. All made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', W = 'w'.repeat(400);
const SOLO = 'store-sample-solo-000001', CO = 'store-sample-coowned-002', STAFF = 'store-sample-staffed-003', ELSE = 'store-sample-elsewhere-4';
let h, L, boss;
async function call(jar, method, path, body) {
  const cookie = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
  const r = await fetch(h.url + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) jar[m[1]] = m[2]; }
  let data = {}; try { data = await r.json(); } catch (e) { /* none */ } return { status: r.status, data };
}
async function makeUser(name, more) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, apps: { pos: true }, ...more }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
const count = (t, where, ...a) => L.one('SELECT COUNT(*) n FROM ' + t + ' WHERE ' + where, ...a).n;
function store(id, owner, members) {
  L.sql.exec('INSERT INTO stores(id,name,owner,created,seen) VALUES(?,?,?,?,?)', id, 'Sample ' + id, owner, Date.now(), Date.now());
  for (const [u, r] of members) { L.sql.exec('INSERT INTO store_members(store_id,user,role,wrapped,created) VALUES(?,?,?,?,?)', id, u, r, W, Date.now()); L.sql.exec('INSERT INTO pos_push_pref(store_id,user,data) VALUES(?,?,?)', id, u, '{}'); }
  L.sql.exec("INSERT INTO pos_daily(store_id,day,data,at) VALUES(?,'2026-12-20','{}',1)", id);
  L.sql.exec("INSERT INTO pos_push_sent(store_id,day,kind,at) VALUES(?,'2026-12-20','eod',1)", id);
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('boss', { admin: true }); for (const n of ['olivia', 'partner', 'staff', 'other']) await makeUser(n);
  store(SOLO, 'olivia', [['olivia', 'owner']]);
  store(CO, 'olivia', [['olivia', 'owner'], ['partner', 'owner'], ['staff', 'cashier']]);
  store(ELSE, 'other', [['other', 'owner'], ['olivia', 'manager']]);
  for (const u of ['olivia', 'partner', 'other']) L.sql.exec('INSERT INTO pos_push_sub(token,user,at) VALUES(?,?,?)', 'tok_sample_phone_of_' + u + '_000000', u, 1);
  L.sql.exec("INSERT INTO tai_mem(user,id,fact,made) VALUES('olivia','m1','made up',1)");
  boss = {}; assert.equal((await call(boss, 'POST', '/api/login', { username: 'boss', auth: await V.authFor('boss', PW) })).status, 200);
});
after(() => h.close());

test('the only owner of a store that other people use cannot be deleted yet, and nothing is touched', async () => {
  store(STAFF, 'olivia', [['olivia', 'owner'], ['staff', 'manager']]);
  const r = await call(boss, 'POST', '/api/admin/delete', { username: 'olivia' });
  assert.equal(r.status, 409); assert.match(r.data.error, /only owner/);
  assert.ok(L.findUser('olivia')); assert.equal(count('store_members', 'user=?', 'olivia'), 4); assert.equal(count('pos_daily', 'store_id=?', SOLO), 1); assert.equal(count('pos_push_sub', 'user=?', 'olivia'), 1);
});
test('unlinking a store removes its summaries and notification choices, and only its', async () => {
  const jar = {}; await call(jar, 'POST', '/api/login', { username: 'olivia', auth: await V.authFor('olivia', PW) });
  assert.equal((await call(jar, 'POST', '/api/pos/store/unlink', { storeId: STAFF })).status, 200);
  for (const t of ['pos_daily', 'pos_push_pref', 'pos_push_sent', 'store_members']) assert.equal(count(t, 'store_id=?', STAFF), 0, t);
  assert.equal(count('pos_daily', 'store_id=?', SOLO), 1);
});
test('deleting the login removes their data and their own store, and leaves everyone else alone', async () => {
  const r = await call(boss, 'POST', '/api/admin/delete', { username: 'olivia' });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.stores, 1);
  assert.equal(L.findUser('olivia'), null);
  for (const t of ['store_members', 'pos_push_sub', 'pos_push_pref', 'tai_mem', 'sessions']) assert.equal(count(t, 'user=?', 'olivia'), 0, t);
  for (const t of ['pos_daily', 'pos_push_pref', 'pos_push_sent', 'store_members']) assert.equal(count(t, 'store_id=?', SOLO), 0, t);
  assert.equal(count('stores', 'id=?', SOLO), 0);
  // the co-owned store stays, now under the other owner
  assert.equal(L.one('SELECT owner FROM stores WHERE id=?', CO).owner, 'partner'); assert.equal(count('pos_daily', 'store_id=?', CO), 1); assert.equal(count('pos_push_sent', 'store_id=?', CO), 1);
  assert.equal(count('store_members', 'store_id=?', CO), 2); assert.equal(count('pos_push_pref', 'store_id=?', CO), 2);
  // somebody else's store where they worked: untouched
  assert.equal(count('pos_daily', 'store_id=?', ELSE), 1); assert.equal(count('store_members', 'store_id=?', ELSE), 1); assert.equal(count('pos_push_pref', 'store_id=?', ELSE), 1);
  for (const u of ['partner', 'other']) assert.equal(count('pos_push_sub', 'user=?', u), 1, u);
});
test('the privacy and delete-account pages are served and say what the app needs', async () => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');   // the pages are copied into cloud/public by build-public.sh (CI runs tests before building)
  if (!fs.existsSync(path.join(repo, 'cloud/public/posoffice-privacy.html'))) execSync('bash cloud/build-public.sh', { cwd: repo, stdio: 'ignore' });
  for (const [p, want] of [['/posoffice-privacy', /Store POS Back Office Privacy Policy/], ['/delete-account', /Store POS Back Office/]]) {
    const r = await fetch(h.url + p); assert.equal(r.status, 200, p); const t = await r.text(); assert.match(t, want); assert.match(t, /atrivedi2508@gmail\.com/);
  }
});
