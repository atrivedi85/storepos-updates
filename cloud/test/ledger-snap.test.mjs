// "Snap receipt": locked photos waiting for the books (cloud/src/ledger-snap.js). Made-up people and companies.
import test from 'node:test'; import assert from 'node:assert/strict'; import crypto from 'node:crypto';
import { start } from './harness.mjs';
import { snapUser, dropSnapsOfUser, dropSnapsOfCompany, SNAP_MAX } from '../src/ledger-snap.js';
const h = await start(); await fetch(h.url + '/api/setup-needed'); const L = h.inst('ledger|main');
test.after(() => h.close && h.close());
const role = { ann: { 'c-1': 'owner', 'c-2': 'view' }, bob: { 'c-1': 'edit' } }, access = L.access;
L.access = (me, f) => { const r = (role[me.username] || {})[f]; if (!r) { const e = new Error('No access'); e.status = 404; throw e; } return { file: f, role: r }; };
test.after(() => { L.access = access; });
const go = (user, path, body) => snapUser(L, { method: body ? 'POST' : 'GET' }, new URL('http://x' + path), { username: user }, { json: (s, d) => ({ s, d }), jbody: async () => body, rnd: n => crypto.randomBytes(n) });
const box = (more = {}) => Object.assign({ key: 'A'.repeat(512), iv: 'A'.repeat(16), ct: 'B'.repeat(400) }, more);
test('sent, listed, opened and removed only by the person who sent it', async () => {
  const r = await go('ann', '/api/snap?file=c-1', box()); assert.equal(r.s, 200);
  assert.deepEqual((await go('ann', '/api/snap/list')).d.list.map(x => [x.id, x.file]), [[r.d.id, 'c-1']]); assert.equal((await go('ann', '/api/snap?id=' + r.d.id)).d.ct, box().ct);
  assert.deepEqual((await go('bob', '/api/snap/list')).d.list, []); assert.equal((await go('bob', '/api/snap?id=' + r.d.id)).s, 404); assert.equal((await go('bob', '/api/snap/delete', { ids: [r.d.id] })).d.removed, 0);
  assert.equal((await go('ann', '/api/snap/delete', { ids: [r.d.id, 'nope', 5] })).d.removed, 1); assert.equal(L.getBlob('snap:' + r.d.id), null);
});
test('a photo that is not locked, a view-only company and a company of someone else are refused', async () => {
  for (const b of [{}, box({ ct: 'data:image/jpeg;base64,/9j/' + 'A'.repeat(100) }), box({ key: 'x' }), box({ iv: '' }), box({ id: '../x' })]) assert.equal((await go('ann', '/api/snap?file=c-1', b)).s, 400);
  assert.equal((await go('ann', '/api/snap?file=c-2', box())).s, 403); await assert.rejects(() => go('bob', '/api/snap?file=c-2', box()));
});
test('the same photo sent twice is kept once; an id of someone else is not taken over', async () => {
  const id = 'a'.repeat(24); assert.equal((await go('ann', '/api/snap?file=c-1', box({ id }))).d.id, id); assert.equal((await go('ann', '/api/snap?file=c-1', box({ id }))).d.had, true);
  assert.equal((await go('bob', '/api/snap?file=c-1', box({ id }))).s, 400); assert.equal((await go('ann', '/api/snap/list')).d.list.length, 1);
});
test('access taken away: no longer listed or opened; a limit; cleaned up with the person or the company', async () => {
  const was = role.ann['c-1']; delete role.ann['c-1']; assert.deepEqual((await go('ann', '/api/snap/list')).d.list, []); assert.equal((await go('ann', '/api/snap?id=' + 'a'.repeat(24))).s, 404); role.ann['c-1'] = was;
  for (let i = 1; i < SNAP_MAX; i++) await go('ann', '/api/snap?file=c-1', box()); assert.equal((await go('ann', '/api/snap?file=c-1', box())).s, 409);
  await go('bob', '/api/snap?file=c-1', box()); dropSnapsOfUser(L, 'ann'); assert.equal(L.rows('SELECT 1 FROM ld_snaps').length, 1); dropSnapsOfCompany(L, 'c-1'); assert.equal(L.rows("SELECT 1 FROM blobs WHERE substr(name,1,5)='snap:'").length, 0);
});
test('a changed sign-in name keeps its waiting photos', async () => { const { NAME_COLUMNS } = await import('../src/account-names.js'); assert.ok(NAME_COLUMNS.some(c => c[0] === 'ld_snaps' && c[1] === 'user')); });
