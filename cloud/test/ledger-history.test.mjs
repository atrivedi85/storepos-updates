// Ledger Desk change history and automatic backups: who may read them, that only locked content is kept, how long copies stay, keys after a share is removed.
// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ledger-history.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import { toDrop, SNAP_MAX } from '../src/ledger-history.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, HOUR = 36e5, DAY = 24 * HOUR;

test('copies: all of 2 days, one a day for 5 weeks, one a month for a year', () => {
  const now = Date.parse('2026-12-25T18:00:00Z'), list = []; for (let h = 1; h < 500 * 24; h += 3) list.push({ id: h, at: now - h * HOUR });
  const gone = new Set(toDrop(list, now)), left = list.filter(x => !gone.has(x.id)), age = x => (now - x.at) / DAY;
  assert.equal(left.filter(x => age(x) <= 2).length, 16); const days = left.filter(x => age(x) > 2 && age(x) <= 35).length; assert.ok(days >= 32 && days <= 34, String(days)); const months = left.filter(x => age(x) > 35).length; assert.ok(months >= 11 && months <= 13, String(months));
  assert.ok(left.length <= SNAP_MAX); assert.ok(!left.some(x => age(x) > 401));
  assert.deepEqual(toDrop(left, now), [], 'running it again drops nothing');
});

test('history and backups through the website', async t => {
  const h = await start(); t.after(() => h.close()); await fetch(h.url + '/api/setup-needed');
  const ledger = h.inst('ledger|main'), P = {};
  for (const n of ['owner', 'editor', 'viewer', 'stranger']) { const u = P[n] = { username: n, name: n.toUpperCase() }; ledger.saveUser(u); u.session = ledger.newSession(n); u.pub = (await V.newPersonKeys(await V.newCompanyKey())).pub; }
  const call = async (u, method, path, body, extra) => { const r = await fetch(h.url + path, { method, headers: { 'X-LD': '1', 'Content-Type': 'application/json', ...(u ? { Cookie: 'ld_s=' + u.session } : {}), ...extra }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  const file = V.newCompanyFile(); let key = await V.newCompanyKey();
  const sealed = n => V.sealBooks(key, JSON.stringify({ company: 'Sample Bakery LLC', accounts: [], txns: [], n }));
  let ver = (await call(P.owner, 'POST', '/api/companies/create?file=' + file, await sealed(0), { 'X-LD-Key': await V.lockCompanyKeyFor(P.owner.pub, key) })).data.version;
  for (const [n, role] of [['editor', 'edit'], ['viewer', 'view']]) await call(P.owner, 'POST', '/api/share/add', { file, username: n, role, key: await V.lockCompanyKeyFor(P[n].pub, key) });
  assert.equal((await call(P.owner, 'GET', '/api/companies')).data.hist, 1);
  const save = async (u, n, list) => { await new Promise(r => setTimeout(r, 3)); const env = await sealed(n), r = await call(u, 'POST', '/api/books/save?file=' + file + '&if=' + ver, list ? { env, hist: await V.sealJson(key, list) } : env); if (r.data.version) ver = r.data.version; return r; };

  assert.ok((await save(P.owner, 1, [{ n: { 'txn+': 1 } }])).data.ok); assert.ok((await save(P.editor, 2, [{ n: { 'txn-': 1 } }])).data.ok); assert.ok((await save(P.owner, 3)).data.ok, 'an older page still saves');
  const page = (await call(P.viewer, 'GET', '/api/books/history?file=' + file)).data;
  assert.deepEqual(page.rows.map(r => [r.who, r.mine]), [['EDITOR', false], ['OWNER', false]]); assert.deepEqual(await V.openJson(key, page.rows[0]), [{ n: { 'txn-': 1 } }]);
  assert.ok(!JSON.stringify(ledger.rows('SELECT * FROM bk_hist')).includes('txn'), 'only locked content is stored');
  assert.equal((await call(P.stranger, 'GET', '/api/books/history?file=' + file)).status, 403); assert.equal((await call(null, 'GET', '/api/books/history?file=' + file)).status, 401);
  assert.equal((await call(P.viewer, 'POST', '/api/books/save?file=' + file + '&if=' + ver, { env: await sealed(9), hist: await V.sealJson(key, [{}]) })).status, 403);
  assert.equal((await call(P.owner, 'POST', '/api/books/save?file=' + file + '&if=' + ver, { env: '{"company":"not locked"}', hist: {} })).status, 400);
  assert.equal((await call(P.owner, 'POST', '/api/books/history?file=' + file, { file })).status, 405, 'nothing writes to the history but a save');
  const stale = await call(P.owner, 'POST', '/api/books/save?file=' + file + '&if=old', { env: await sealed(8), hist: await V.sealJson(key, [{ lost: 1 }]) }); assert.ok(stale.data.conflict); assert.equal(ledger.one('SELECT COUNT(*) n FROM bk_hist').n, 2, 'a save that was turned down leaves no history');

  // backups: the first change keeps the state before it; the next ones within 2 hours do not
  const list = async () => (await call(P.owner, 'GET', '/api/books/backups?file=' + file)).data; let L = await list();
  assert.equal(L.list.length, 1); const openCopy = async id => JSON.parse(await V.openBooks(key, (await call(P.owner, 'GET', '/api/books/backup?file=' + file + '&id=' + id)).data.text)).n;
  assert.equal(await openCopy(L.list[0].id), 0);
  assert.deepEqual((await call(P.editor, 'POST', '/api/books/backup', { file })).data, { ok: true, made: true }); assert.deepEqual((await call(P.editor, 'POST', '/api/books/backup', { file })).data, { ok: true, made: false }, 'the same state is not kept twice');
  L = await list(); assert.equal(L.list.length, 2); assert.equal(await openCopy(L.list[0].id), 3);
  for (const u of [P.viewer, P.stranger]) { assert.equal((await call(u, 'GET', '/api/books/backups?file=' + file)).status, 403); assert.equal((await call(u, 'GET', '/api/books/backup?file=' + file + '&id=' + L.list[0].id)).status, 403); assert.equal((await call(u, 'POST', '/api/books/backup', { file })).status, 403); }

  // somebody is taken off: new key, and the older copies and rows still open through the old key locked with the new one
  await call(P.owner, 'POST', '/api/share/remove', { file, username: 'editor' }); const k2 = await V.newCompanyKey();
  const rk = await call(P.owner, 'POST', '/api/share/rekey', { file, if: ver, env: await V.sealBooks(k2, JSON.stringify({ company: 'Sample Bakery LLC', accounts: [], txns: [], n: 3 })), keys: { owner: await V.lockCompanyKeyFor(P.owner.pub, k2), viewer: await V.lockCompanyKeyFor(P.viewer.pub, k2) }, old: { 0: await V.lockOldKey(k2, key), 7: { iv: 'x', ct: 'y' } } });
  assert.equal(rk.status, 200); ver = rk.data.version; const k1 = key; key = k2;
  await call(P.owner, 'POST', '/api/share/role', { file, username: 'viewer', role: 'view' });   // writes the key record again: the older keys stay in it
  await save(P.owner, 4, [{ after: 1 }]);
  const pg = (await call(P.owner, 'GET', '/api/books/history?file=' + file)).data; assert.equal(pg.gen, 1); assert.deepEqual(Object.keys(pg.old), ['0']); assert.deepEqual(pg.rows.map(r => r.gen), [1, 0, 0]);
  const back = await V.unlockOldKey(k2, pg.old[0]); assert.deepEqual(await V.openJson(back, pg.rows[2]), [{ n: { 'txn+': 1 } }]); assert.deepEqual(await V.openJson(k2, pg.rows[0]), [{ after: 1 }]);
  await assert.rejects(V.openJson(k1, pg.rows[0])); assert.equal((await call(P.editor, 'GET', '/api/books/history?file=' + file)).status, 403);

  // deleting the company takes both along
  assert.equal((await call(P.owner, 'POST', '/api/companies/delete', { file, version: ver })).status, 200);
  for (const q of ['SELECT COUNT(*) n FROM bk_snap', 'SELECT COUNT(*) n FROM bk_hist', "SELECT COUNT(*) n FROM blobs WHERE name LIKE 'bksnap:%'"]) assert.equal(ledger.one(q).n, 0);
});
