// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/my-menu.test.mjs
// "My menu" (GET/POST /api/me/menu): each person's own menu order, sign-in and x-ld needed, only the known shape is kept. Made-up people.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L, erin, pat;

class B {
  constructor() { this.jar = ''; }
  async call(method, p, body, headers = { 'x-ld': '1' }) {
    const r = await fetch(h.url + p, { method, headers: { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.jar ? { cookie: this.jar } : {}) }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const sc = r.headers.getSetCookie(); if (sc.length) this.jar = sc.map(c => c.split(';')[0]).join('; ');
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async signIn(u) { assert.equal((await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) })).status, 200); return this; }
}
async function makeUser(username) { const nv = await V.newVault(PW), u = { username, name: username, created: new Date().toISOString(), vault: nv.vault, apps: { books: true } }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); }
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('erin'); await makeUser('pat');
  erin = await new B().signIn('erin'); pat = await new B().signIn('pat');
});
after(() => h.close());

const menu = { v: 1, groups: [{ id: 'overview', items: ['dashboard', 'accounts'] }, { id: 'sales-purchases', items: ['salesQuotes'] }, { id: 'more', items: [] }], hidden: ['storePos'] };

test('a menu is saved for that person only, and can be put back', async () => {
  assert.deepEqual((await erin.call('GET', '/api/me/menu')).data, { menu: null });
  L.setUsettings({ username: 'erin' }, { current: 'c-aaaaaaaaaaaaaaaa.json' });
  assert.equal((await erin.call('POST', '/api/me/menu', { menu })).status, 200);
  assert.deepEqual((await erin.call('GET', '/api/me/menu')).data.menu, menu);
  assert.deepEqual((await pat.call('GET', '/api/me/menu')).data.menu, null, 'another person is not affected');
  assert.equal(L.usettings('erin').current, 'c-aaaaaaaaaaaaaaaa.json', 'the other settings are kept');
  assert.equal((await erin.call('POST', '/api/me/menu', { menu: null })).status, 200);
  assert.equal((await erin.call('GET', '/api/me/menu')).data.menu, null);
});

test('sign-in and the x-ld header are needed', async () => {
  assert.equal((await new B().call('GET', '/api/me/menu')).status, 401);
  assert.equal((await new B().call('POST', '/api/me/menu', { menu })).status, 401);
  assert.equal((await erin.call('POST', '/api/me/menu', { menu }, {})).status, 403);
});

test('only the known shape, short ids and a small size are accepted', async () => {
  await erin.call('POST', '/api/me/menu', { menu });
  const g = items => ({ v: 1, groups: [{ id: 'books', items }], hidden: [] });
  const bad = [{}, { menu: 'x' }, { menu: [] }, { menu, extra: 1 }, { menu: { ...menu, v: 2 } }, { menu: { ...menu, company: 'Made Up Co' } },
    { menu: { v: 1, groups: [], hidden: [] } }, { menu: { v: 1, groups: [{ id: 'books', items: [], name: 'x' }], hidden: [] } },
    { menu: g(['a b']) }, { menu: g(['x'.repeat(41)]) }, { menu: g([5]) }, { menu: g(['rules', 'rules']) },
    { menu: { v: 1, groups: [{ id: 'books', items: ['rules'] }, { id: 'company', items: ['rules'] }], hidden: [] } },
    { menu: { v: 1, groups: [{ id: 'books', items: [] }, { id: 'books', items: [] }], hidden: [] } },
    { menu: { ...menu, hidden: ['settings'] } }, { menu: { ...menu, hidden: 'storePos' } },
    { menu: g(Array.from({ length: 101 }, (_, i) => 'i' + i)) }];
  for (const b of bad) assert.equal((await erin.call('POST', '/api/me/menu', b)).status, 400, JSON.stringify(b).slice(0, 120));
  assert.equal((await erin.call('POST', '/api/me/menu', JSON.stringify({ menu, pad: 'x'.repeat(9000) }))).status, 413);
  assert.equal((await erin.call('POST', '/api/me/menu', 'not json')).status, 400);
  assert.deepEqual((await erin.call('GET', '/api/me/menu')).data.menu, menu, 'nothing refused changed what is kept');
});
