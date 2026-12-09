// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/my-access.test.mjs
// GET /api/my-access (the My account page): what a signed-in Trivedi account can open: hotels (Hotel Desk), companies (Ledger Desk), stores (Store POS), apps.
// All names below are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault;
const PW = 'correct horse battery';
let h, L, D;
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body, extra) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(extra || {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) { if (m[2]) this.jar[m[1]] = m[2]; else delete this.jar[m[1]]; } }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { return this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); }
}
async function makeUser(name, extra) {
  const nv = await V.newVault(PW), u = { username: name, name: name.split('@')[0], email: name.includes('@') ? name : '', created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u);
}
const hotel = (id, name, status = 'active') => D.sql.exec('INSERT INTO d_hotels(id,data) VALUES(?,?)', id, JSON.stringify({ id, name, status, tz: 'America/Chicago' }));
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await fetch(h.url + '/hotel/api/auth/setup-needed'); D = h.inst('hotel|directory').dir;
  hotel('h1', 'Sample Inn North'); hotel('h2', 'Sample Inn South'); hotel('h3', 'Sample Suites'); hotel('h4', 'Sample Lodge', 'off'); hotel('h5', 'Sample Retired');
  D.saveUser({ email: 'master@example.com', name: 'Mara Master', role: 'master', hotel: '', created: Date.now() });
  D.saveUser({ email: 'dana@example.com', name: 'Dana Desk', role: 'desk', hotel: 'h1', access: ['h2', 'h4'], roles: { h2: 'manager' }, created: Date.now() });
  D.saveUser({ email: 'off@example.com', name: 'Olly Off', role: 'desk', hotel: 'h1', disabled: true, created: Date.now() });
  await makeUser('master@example.com', { apps: { hotel: true, books: false, pos: false, pdf: true } });
  await makeUser('dana@example.com', { apps: { hotel: true, books: true, pos: true, pdf: false, draft: false, math: false } });
  await makeUser('nohotel@example.com', { apps: { hotel: true, books: false, pos: false, pdf: true } });
  await makeUser('hoteloff@example.com', { apps: { hotel: false, books: false, pos: false, pdf: true } });
  await makeUser('owner1', { admin: true });
  // a company of owner1 shared with Dana, one of Dana's own, and a store Dana belongs to
  const keys = (owner, ms) => JSON.stringify({ owner, members: Object.fromEntries(ms.map(([n, role]) => [n, { key: 'k-' + n, role }])) });
  L.sql.exec('INSERT INTO companies(file, owner, keys, hdr) VALUES(?,?,?,?)', 'c-shared.json', 'owner1', keys('owner1', [['owner1', 'owner'], ['dana@example.com', 'editor']]), '{"iv":"x","ct":"y"}');
  L.sql.exec('INSERT INTO companies(file, owner, keys, hdr) VALUES(?,?,?,?)', 'c-own.json', 'dana@example.com', keys('dana@example.com', [['dana@example.com', 'owner']]), '{"iv":"x","ct":"y"}');
  L.sql.exec('INSERT INTO companies(file, owner, keys, hdr) VALUES(?,?,?,?)', 'c-other.json', 'owner1', keys('owner1', [['owner1', 'owner']]), '{"iv":"x","ct":"y"}');
  L.sql.exec('INSERT INTO stores(id,name,owner,created) VALUES(?,?,?,?)', 'store-sample-0000001', 'Sample Corner Store', 'owner1', Date.now());
  L.sql.exec('INSERT INTO store_members(store_id,user,role,wrapped,created) VALUES(?,?,?,?,?)', 'store-sample-0000001', 'dana@example.com', 'cashier', 'w'.repeat(400), Date.now());
});
after(() => h.close());

test('signed out gets 401 and nothing else', async () => {
  const r = await new B(h.url).call('GET', '/api/my-access'); assert.equal(r.status, 401); assert.deepEqual(Object.keys(r.data), ['error']);
});

test('the master sees every hotel (turned off ones marked), with the Master role', async () => {
  const b = new B(h.url); await b.login('master@example.com');
  const r = await b.call('GET', '/api/my-access'); assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.hotel.master, true);
  assert.deepEqual(r.data.hotel.hotels.map(x => x.id).sort(), ['h1', 'h2', 'h3', 'h4', 'h5']);
  assert.ok(r.data.hotel.hotels.every(x => x.role === 'master'));
  assert.equal(r.data.hotel.hotels.find(x => x.id === 'h4').status, 'off');
  assert.equal(r.data.apps.pdf, true); assert.equal(r.data.apps.books, false);
  assert.deepEqual(r.data.books.companies, []); assert.deepEqual(r.data.pos.stores, []);   // switched off: not listed
  assert.deepEqual(r.data.notes, []);
});

test('a normal login sees only its own hotels, with the role it has in each; companies and stores come with it', async () => {
  const b = new B(h.url); await b.login('dana@example.com');
  const r = await b.call('GET', '/api/my-access'); assert.equal(r.status, 200);
  assert.equal(r.data.hotel.master, false);
  assert.deepEqual(r.data.hotel.hotels.map(x => [x.id, x.role]), [['h1', 'desk'], ['h2', 'manager']], 'home hotel + shared one; the turned-off hotel and h3 are not listed');
  assert.equal(r.data.hotel.hotels[1].roleName, 'Manager');
  assert.deepEqual(r.data.books.companies.map(c => [c.file, c.role, c.own]).sort(), [['c-own.json', 'owner', true], ['c-shared.json', 'editor', false]]);
  assert.equal(r.data.books.companies.find(c => c.file === 'c-shared.json').ownerName, 'owner1');
  assert.deepEqual(r.data.pos.stores, [{ storeId: 'store-sample-0000001', name: 'Sample Corner Store', role: 'cashier', pending: false }]);
  assert.equal(r.data.apps.pdf, false, 'PdfStudio is switched off for this person');
  const txt = JSON.stringify(r.data); assert.ok(!/password|hash|salt|\"vault\"|escrow/i.test(txt), 'no secrets in the answer');
});

test('a login with no hotel login, or Hotel Desk switched off, gets an empty list (and the app is reported off)', async () => {
  const a = new B(h.url); await a.login('nohotel@example.com');
  const ra = (await a.call('GET', '/api/my-access')).data; assert.equal(ra.hotel.linked, false); assert.deepEqual(ra.hotel.hotels, []); assert.equal(ra.apps.pdf, true);
  const b = new B(h.url); await b.login('hoteloff@example.com');
  const rb = (await b.call('GET', '/api/my-access')).data; assert.equal(rb.apps.hotel, false); assert.equal(rb.hotel.allowed, false); assert.deepEqual(rb.hotel.hotels, []);
});

test('a turned-off Hotel Desk login is not linked', async () => {
  await makeUser('off@example.com', { apps: { hotel: true } });
  const b = new B(h.url); await b.login('off@example.com');
  assert.equal((await b.call('GET', '/api/my-access')).data.hotel.linked, false);
});

test('Hotel Desk failing does not break the rest; Ledger Desk parts failing does not break the hotels', async () => {
  const b = new B(h.url); await b.login('dana@example.com');
  const real = D.handle; D.handle = async () => { throw new Error('boom'); };
  const r1 = await b.call('GET', '/api/my-access'); D.handle = real;
  assert.equal(r1.status, 200); assert.equal(r1.data.hotel.error, true); assert.deepEqual(r1.data.hotel.hotels, []);
  assert.ok(r1.data.notes.some(n => /Hotel Desk/.test(n))); assert.equal(r1.data.books.companies.length, 2); assert.equal(r1.data.pos.stores.length, 1);
  const lc = L.listCompanies; L.listCompanies = () => { throw new Error('boom'); };
  const r2 = await b.call('GET', '/api/my-access'); L.listCompanies = lc;
  assert.equal(r2.status, 200); assert.equal(r2.data.books.error, true); assert.ok(r2.data.notes.some(n => /Ledger Desk/.test(n))); assert.equal(r2.data.hotel.hotels.length, 2); assert.equal(r2.data.pos.stores.length, 1);
});

test('the internal hotel list cannot be asked from the internet', async () => {
  const b = new B(h.url); await b.login('dana@example.com');
  const r = await b.call('GET', '/hotel/api/internal/access?email=master@example.com', null, { 'x-hd-internal': '1', 'x-hd-kind': 'dir' });
  assert.ok([401, 404].includes(r.status) && !r.data.hotels, 'refused: ' + r.status);
});
