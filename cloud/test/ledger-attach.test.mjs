// Photos kept with a company's entries (scanned bills and receipts): who can put them up and get them back.
// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ledger-attach.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';

globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const vault = globalThis.LDVault;

test('only people on the company can get its photos; viewers cannot add; only locked bytes are kept', async t => {
  const h = await start();
  t.after(() => h.close());
  await fetch(h.url + '/api/setup-needed');
  const ledger = h.inst('ledger|main');
  const people = {};
  for (const name of ['owner', 'viewer', 'stranger']) {
    const user = people[name] = { username: name };
    ledger.saveUser(user);
    user.session = ledger.newSession(name);
    user.pub = (await vault.newPersonKeys(await vault.newCompanyKey())).pub;
  }
  async function call(user, method, path, body, extra) {
    const response = await fetch(h.url + path, { method, headers: { 'X-LD': '1', 'Content-Type': 'application/json', ...(user ? { Cookie: 'ld_s=' + user.session } : {}), ...extra },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  }
  const file = vault.newCompanyFile(), key = await vault.newCompanyKey();
  const locked = await vault.sealBooks(key, JSON.stringify({ company: 'Sample Bakery LLC', accounts: [], txns: [] }));
  assert.equal((await call(people.owner, 'POST', '/api/companies/create?file=' + file, JSON.parse(locked), { 'X-LD-Key': await vault.lockCompanyKeyFor(people.owner.pub, key) })).status, 200);
  assert.equal((await call(people.owner, 'POST', '/api/share/add', { file, username: 'viewer', role: 'view', key: await vault.lockCompanyKeyFor(people.viewer.pub, key) })).status, 200);

  const photo = { iv: 'AAAAAAAAAAAAAAAA', ct: 'bG9ja2VkIGJ5dGVz' };
  const path = '/api/attach?file=' + file;
  assert.equal((await call(null, 'POST', path, photo)).status, 401);
  assert.equal((await call(people.stranger, 'POST', path, photo)).status, 403);
  assert.equal((await call(people.viewer, 'POST', path, photo)).status, 403);
  assert.equal((await call(people.owner, 'POST', path, { image: 'data:image/jpeg;base64,xyz' })).status, 400, 'an unlocked picture is refused');
  assert.equal((await call(people.owner, 'POST', path, { iv: photo.iv, ct: 'x'.repeat(2.1e6) })).status, 413);
  const made = await call(people.owner, 'POST', path, photo);
  assert.equal(made.status, 200);
  assert.match(made.data.id, /^[a-f0-9]{24}$/);
  assert.deepEqual((await call(people.viewer, 'GET', path + '&id=' + made.data.id)).data, photo);
  assert.equal((await call(people.stranger, 'GET', path + '&id=' + made.data.id)).status, 403);
  assert.equal((await call(people.owner, 'GET', path + '&id=../../x')).status, 404);

  const version = (await call(people.owner, 'GET', '/api/books/version?file=' + file)).data.version;
  assert.equal((await call(people.owner, 'POST', '/api/companies/delete', { file, version })).status, 200);
  assert.deepEqual(ledger.rows("SELECT name FROM blobs WHERE substr(name,1,4)='att:'"), []);
});
