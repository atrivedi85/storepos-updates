// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/rename.test.mjs
// Moving an old user name (e.g. "raj") to the person's email as the sign-in name (cloud/src/accounts.js).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault;
const PW = 'correct horse battery';
let h, L;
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
async function mk(username, extra) { const nv = await V.newVault(PW), u = { username, name: username, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); return nv; }
before(async () => { h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); });
after(() => h.close());

test('old user name moves to the email; books, shares, stores and kids move with it', async () => {
  const nv = await mk('raj', { email: 'Raj@Example.com' }); await mk('sam', { email: 'sam@example.com' });
  // things owned under "raj"
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', 'c-0000000000000001.json', 'raj', JSON.stringify({ owner: 'raj', members: { raj: { key: 'k', role: 'owner' }, sam: { key: 'k2', role: 'edit', by: 'raj' } } }));
  L.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', 'c-0000000000000002.json', 'sam', JSON.stringify({ owner: 'sam', members: { sam: { key: 'k', role: 'owner' }, raj: { key: 'k3', role: 'view', by: 'sam' } } }));
  L.sql.exec('INSERT INTO stores(id,name,owner,created) VALUES(?,?,?,?)', 's1', 'Store', 'raj', Date.now());
  L.sql.exec('INSERT INTO store_members(store_id,user,role,created) VALUES(?,?,?,?)', 's1', 'raj', 'owner', Date.now());
  L.sql.exec('INSERT INTO math_kids(user,name,grade,at) VALUES(?,?,?,?)', 'raj', 'Maya', 5, Date.now());
  const raj = new B(h.url); assert.equal((await raj.login('raj')).status, 200);
  const body = { email: 'raj@example.com', auth: await V.authFor('raj', PW), newAuth: await V.authFor('raj@example.com', PW) };
  assert.equal((await raj.call('POST', '/api/me/rename', { ...body, auth: await V.authFor('raj', 'wrong password!!') })).status, 400);
  assert.equal((await raj.call('POST', '/api/me/rename', { ...body, email: 'sam@example.com' })).status, 409, "someone else's email");
  assert.match((await raj.call('POST', '/api/me/rename', { ...body, email: 'raj.new@example.com' })).data.error, /code/, 'another email needs the emailed code');
  const r = await raj.call('POST', '/api/me/rename', body); assert.equal(r.status, 200, JSON.stringify(r.data));
  // same browser stays signed in, now as the email
  const me = (await raj.call('GET', '/api/me')).data; assert.equal(me.username, 'raj@example.com'); assert.deepEqual(me.formerUsernames, ['raj']);
  assert.equal(L.findUser('raj'), null);
  const k1 = JSON.parse(L.one('SELECT owner, keys FROM companies WHERE file=?', 'c-0000000000000001.json').keys);
  assert.equal(L.one('SELECT owner FROM companies WHERE file=?', 'c-0000000000000001.json').owner, 'raj@example.com');
  assert.equal(k1.owner, 'raj@example.com'); assert.ok(k1.members['raj@example.com']); assert.ok(!k1.members.raj); assert.equal(k1.members.sam.by, 'raj@example.com');
  assert.ok(JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', 'c-0000000000000002.json').keys).members['raj@example.com'], 'shared with him still');
  assert.equal(L.one('SELECT owner FROM stores WHERE id=?', 's1').owner, 'raj@example.com');
  assert.equal(L.one('SELECT user FROM store_members WHERE store_id=?', 's1').user, 'raj@example.com');
  assert.equal(L.one('SELECT user FROM math_kids WHERE name=?', 'Maya').user, 'raj@example.com');
  // sign in with the email, or with the old name (it finds him), same password and same books key
  const b2 = new B(h.url); const lg = await b2.login('raj@example.com'); assert.equal(lg.status, 200);
  assert.ok(await V.unlockWithPassword(lg.data.vault, PW));
  assert.equal((await new B(h.url).call('POST', '/api/login/resolve', { id: 'raj' })).data.username, 'raj@example.com');
  // Dec 22 2026: the old recovery code keeps working until a new one has been saved (its check was made with the old name, which
  // sign-in tells the page: recName). Saving a new one replaces it.
  const found = (await new B(h.url).call('POST', '/api/login/resolve', { id: 'raj@example.com' })).data; assert.equal(found.recName, 'raj');
  const oldOk = async () => (await new B(h.url).call('POST', '/api/recover/check', { username: 'raj@example.com', recAuth: await V.recAuthFor('raj', nv.recovery) })).status;
  assert.equal(await oldOk(), 200);
  const dek = await V.unlockWithPassword(L.findUser('raj@example.com').vault, PW), nr = await V.newRecovery(dek);
  const meNow = (await raj.call('GET', '/api/me')).data;
  assert.equal((await raj.call('POST', '/api/me/own-key', { auth: await V.authFor('raj@example.com', PW), recAuth: await V.recAuthFor('raj@example.com', nr.recovery), vaultRec: nr.rec, name: 'raj@example.com', seen: meNow.codeId })).status, 200);
  assert.equal((await new B(h.url).call('POST', '/api/recover/check', { username: 'raj@example.com', recAuth: await V.recAuthFor('raj@example.com', nr.recovery) })).status, 200);
  assert.equal(await oldOk(), 401);
  assert.equal((await raj.call('POST', '/api/me/rename', body)).status, 400, 'already moved');
});
