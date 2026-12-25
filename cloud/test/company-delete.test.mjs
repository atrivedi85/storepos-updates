import test from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';

globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const vault = globalThis.LDVault;

test('only the company owner can delete books and shared access', async t => {
  const h = await start();
  t.after(() => h.close());
  await fetch(h.url + '/api/setup-needed');
  const ledger = h.inst('ledger|main');
  const owner = { username: 'fixture-owner', admin: false };
  const editor = { username: 'fixture-editor', admin: true };
  for (const user of [owner, editor]) {
    ledger.saveUser(user);
    user.session = ledger.newSession(user.username);
    const keys = await vault.newPersonKeys(await vault.newCompanyKey());
    user.pub = keys.pub;
  }

  async function call(user, method, path, body, extra) {
    const response = await fetch(h.url + path, {
      method, headers: {
        'X-LD': '1', 'Content-Type': 'application/json',
        ...(user ? { Cookie: 'ld_s=' + user.session } : {}), ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }

  async function createCompany(name) {
    const file = vault.newCompanyFile(), key = await vault.newCompanyKey();
    const locked = await vault.sealBooks(key, JSON.stringify({ company: name, accounts: [], txns: [] }));
    const response = await call(owner, 'POST', '/api/companies/create?file=' + file, JSON.parse(locked), {
      'X-LD-Key': await vault.lockCompanyKeyFor(owner.pub, key),
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    return { file, key, locked, version: response.data.version };
  }

  const keep = await createCompany('Keep Company');
  const remove = await createCompany('Delete Company');
  const { file, version } = remove;
  const booksPath = '/api/books?file=' + file;
  const save = expected => call(editor, 'POST', '/api/books/save?file=' + file + '&if=' + expected, JSON.parse(remove.locked));
  const del = (user, expected = version) => call(user, 'POST', '/api/companies/delete', { file, version: expected });
  assert.equal((await call(owner, 'POST', '/api/share/add', {
    file, username: editor.username, role: 'edit', key: await vault.lockCompanyKeyFor(editor.pub, remove.key),
  })).status, 200);
  for (const user of [owner, editor]) {
    assert.equal((await call(user, 'POST', '/api/companies/current', { file })).status, 200);
  }
  assert.equal((await del(null)).status, 401);
  assert.equal((await del(editor)).status, 403, 'a site admin with edit access is not the company owner');
  assert.equal((await del(owner, 'old-version')).status, 409);
  assert.equal((await call(owner, 'GET', booksPath)).status, 200);
  assert.equal((await save('old-version')).data.conflict, true);
  const [{ id }] = ledger.rows('SELECT id FROM conflicts WHERE file=?', file);
  assert.ok(ledger.getBlob('conflict:' + id));

  assert.equal((await del(owner)).status, 200);
  assert.equal((await del(owner)).status, 404);
  assert.equal((await save(version)).status, 404);
  assert.equal((await call(editor, 'GET', booksPath)).status, 404);
  assert.equal(ledger.getBlob('books:' + file), null);
  assert.equal(ledger.getBlob('conflict:' + id), null);
  assert.deepEqual(ledger.rows('SELECT id FROM conflicts WHERE file=?', file), []);
  assert.deepEqual(ledger.usettings(owner.username), {});
  assert.deepEqual(ledger.usettings(editor.username), {});
  const ownCompanies = (await call(owner, 'GET', '/api/companies')).data;
  assert.deepEqual(ownCompanies.list.map(c => c.file), [keep.file]);
  assert.equal(ownCompanies.current, keep.file);
  assert.deepEqual((await call(editor, 'GET', '/api/companies')).data, { list: [], current: null, hist: 1 });
  assert.equal((await call(owner, 'GET', '/api/books?file=' + keep.file)).data.text, keep.locked);
});
