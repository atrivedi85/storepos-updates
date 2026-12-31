// Run:  node --no-warnings --import ./cloud/test/hooks.mjs --test cloud/test/rest.test.mjs
// Restaurant Desk accounts (cloud/src/rest.js): the switch, restaurants and approval, people, connecting a PC, daily totals, downloads,
// deleting and renaming a login. The real Worker code; every name and number is made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
import { useFakeMail, sent, body as mailText, to as mailTo } from './fake-smtp.mjs';
import { cleanRestDay } from '../src/rest.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L, ipN = 0;
const realFetch = globalThis.fetch;

class B {   // one browser (its own cookies and address)
  constructor() { this.jar = {}; this.ip = '10.1.0.' + (++ipN); }
  async raw(method, path, body, headers) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await realFetch(h.url + path, { method, redirect: 'manual', headers: { 'x-ld': '1', 'cf-connecting-ip': this.ip, ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) this.jar[m[1]] = m[2]; }
    return r;
  }
  async call(method, path, body, headers) { const r = await this.raw(method, path, body, headers); let data = {}; try { data = await r.json(); } catch (e) { /* none */ } return { status: r.status, data }; }
  get(path) { return this.call('GET', path); }
  post(path, body) { return this.call('POST', path, body || {}); }
}
async function mk(username, extra) { const nv = await V.newVault(PW), u = { username, name: username.split('@')[0], email: username, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); }
async function signIn(name) { const b = new B(); const r = await b.post('/api/login', { username: name, auth: await V.authFor(name, PW) }); assert.equal(r.status, 200, name + ' ' + JSON.stringify(r.data)); return b; }
const person = async (name, extra) => { await mk(name, extra); return signIn(name); };
class PC {   // the restaurant program: no cookie, no x-ld
  constructor() { this.ip = '10.2.0.' + (++ipN); }
  async post(path, body, token) { const r = await realFetch(h.url + '/api/rest/device/' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': this.ip, ...(token ? { 'x-rest-device': token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, data: await r.json() }; }
  start(name = 'Front PC') { return this.post('start', { name, ver: '1.2.0' }).then(r => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; }); }
  poll(s) { return this.post('poll', { poll: s.poll }).then(r => { assert.equal(r.status, 200); return r.data; }); }
}
async function connect(browser, place, name, more) {
  const pc = new PC(), s = await pc.start(name), r = await browser.post('/api/rest/link', { c: s.code, place, ...more }); assert.equal(r.status, 200, JSON.stringify(r.data));
  const got = await pc.poll(s); assert.equal(got.status, 'linked'); return { pc, s, ...got };
}
const q = (s, ...a) => L.sql.exec(s, ...a).toArray();
const today = (n = 0) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const mails = async (n) => { for (let i = 0; i < 100 && sent.length < n; i++) await new Promise(r => setTimeout(r, 10)); return sent; };
const ON = { apps: { rest: true, pdf: true } }, OFF = { apps: { pdf: true } };
let boss;
before(async () => { h = await start(); await realFetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main'); useFakeMail(L); boss = await person('boss@example.com', { admin: true }); });
after(() => { globalThis.fetch = realFetch; delete globalThis.testSmtpConnect; h.close(); });

test('old logins have it off; asking tells the owner once a day; only the owner turns it on', async () => {
  const old = await person('old@example.com', {});   // no switches saved at all, like logins from before
  assert.equal((await old.get('/api/me')).data.apps.rest, false);
  assert.deepEqual((await old.get('/api/rest/me')).data, { on: false, asked: false, admin: false, canAdd: 'no', places: [] });
  assert.equal((await old.post('/api/rest/place', { name: 'Sample Diner' })).status, 403);
  sent.length = 0;
  assert.equal((await old.post('/api/rest/ask')).status, 200); assert.equal((await old.post('/api/rest/ask')).status, 200);
  await mails(1); await new Promise(r => setTimeout(r, 60));
  assert.equal(sent.length, 1, 'one e-mail a day'); assert.equal(mailTo(sent[0]), '<boss@example.com>'); assert.ok(mailText(sent[0]).includes('https://trivedipos.com/account?tab=restaurant'));
  assert.equal((await old.get('/api/rest/me')).data.asked, true);
  assert.deepEqual((await boss.get('/api/rest/admin')).data.asks.map(a => [a.user, a.email]), [['old@example.com', 'old@example.com']]);
  assert.equal((await old.post('/api/admin/apps', { username: 'old@example.com', apps: { rest: true } })).status, 403, 'nobody turns it on for himself');
  assert.equal((await boss.post('/api/admin/apps', { username: 'old@example.com', apps: { rest: true } })).data.apps.rest, true);
  const me = (await old.get('/api/rest/me')).data; assert.deepEqual([me.on, me.asked, me.canAdd], [true, false, 'yes']);
  await mails(2); assert.match(mailText(sent[1]), /now turned on/);
  assert.deepEqual((await boss.get('/api/rest/admin')).data.asks, []);
  assert.equal((await old.post('/api/rest/ask')).status, 400);
  const b = (await boss.get('/api/rest/me')).data; assert.deepEqual([b.on, b.admin, b.canAdd], [true, true, 'yes']);
});

test('needs a sign-in and the page header; only the owner opens the owner\'s list', async () => {
  const stranger = new B(), kim = await person('kim0@example.com', ON);
  for (const p of ['me', 'totals?from=2026-12-01&to=2026-12-02', 'members?place=x', 'link?c=ABCD-EFGH', 'admin']) assert.equal((await stranger.get('/api/rest/' + p)).status, 401, p);
  assert.equal((await stranger.post('/api/rest/place', { name: 'Sample' })).status, 401);
  assert.equal((await kim.call('POST', '/api/rest/place', { name: 'Sample' }, { 'x-ld': '' })).status, 403, 'a page on another website cannot do it');
  for (const [m, p] of [['GET', 'admin'], ['POST', 'admin/decide'], ['POST', 'admin/status']]) assert.equal((await kim.call(m, '/api/rest/' + p, m === 'POST' ? { id: 'a'.repeat(20), ok: true, status: 'off' } : undefined)).status, 403);
  assert.equal((await kim.call('POST', '/api/rest/member', undefined)).status, 404);
  assert.equal((await kim.get('/api/rest/nothing')).status, 404);
});

test('the first restaurant is on at once, the next ones wait for the owner', async () => {
  const kim = await person('kim@example.com', ON); sent.length = 0;
  assert.equal((await kim.post('/api/rest/place', { name: ' ' })).status, 400);
  const one = (await kim.post('/api/rest/place', { name: ' <b>Sample</b>  Grill ' })).data; assert.equal(one.status, 'active'); assert.match(one.id, /^[a-f0-9]{20}$/);
  let me = (await kim.get('/api/rest/me')).data; assert.equal(me.canAdd, 'ask'); assert.equal(me.places[0].name, 'b Sample /b Grill', 'no HTML');
  assert.equal((await kim.post('/api/rest/place/rename', { id: one.id, name: 'Sample Grill' })).status, 200);
  assert.equal((await kim.post('/api/rest/place', { name: 'sample grill' })).status, 409, 'same name twice');
  const two = (await kim.post('/api/rest/place', { name: 'Sample Grill North', note: 'Second shop' })).data; assert.equal(two.status, 'pending');
  await mails(1); assert.match(mailText(sent[0]), /Sample Grill North\s*Second shop/); assert.ok(mailText(sent[0]).includes('https://trivedipos.com/account?tab=restaurant'));
  const three = (await kim.post('/api/rest/place', { name: 'Third' })).data, four = (await kim.post('/api/rest/place', { name: 'Fourth' })).data; assert.equal(four.status, 'pending');
  assert.equal((await kim.get('/api/rest/me')).data.canAdd, 'no'); assert.equal((await kim.post('/api/rest/place', { name: 'Fifth' })).status, 409, 'at most 3 waiting');
  const a = (await boss.get('/api/rest/admin')).data; assert.deepEqual(a.pending.filter(p => p.owner === 'kim@example.com').map(p => [p.name, p.note, p.ownerName]), [['Sample Grill North', 'Second shop', 'kim'], ['Third', '', 'kim'], ['Fourth', '', 'kim']]);
  sent.length = 0;
  assert.equal((await boss.post('/api/rest/admin/decide', { id: two.id, ok: true })).status, 200); assert.equal((await boss.post('/api/rest/admin/decide', { id: three.id, ok: false })).status, 200);
  assert.equal((await boss.post('/api/rest/admin/decide', { id: two.id, ok: false })).status, 409, 'decided once');
  await mails(2); assert.deepEqual(sent.map(mailTo), ['<kim@example.com>', '<kim@example.com>']); assert.match(sent.map(mailText).join(), /was approved[\s\S]*was not approved/);
  me = (await kim.get('/api/rest/me')).data; assert.deepEqual(me.places.map(p => [p.name, p.status]), [['Fourth', 'pending'], ['Sample Grill', 'active'], ['Sample Grill North', 'active'], ['Third', 'denied']]);
  // dropping the first one does not give a second free one
  assert.equal((await kim.post('/api/rest/place/remove', { id: one.id })).status, 200, 'never used with a PC');
  assert.equal((await kim.post('/api/rest/place', { name: 'Again' })).data.status, 'pending');
  assert.equal((await kim.post('/api/rest/place/remove', { id: three.id })).status, 200); assert.equal((await kim.post('/api/rest/place/remove', { id: four.id })).status, 200);
});

test('an unused first restaurant frees its place; a used or turned-off one does not', async () => {
  const lee = await person('lee@example.com', ON);
  const a = (await lee.post('/api/rest/place', { name: 'Typo' })).data; assert.equal((await lee.post('/api/rest/place/remove', { id: a.id })).status, 200);
  const b = (await lee.post('/api/rest/place', { name: 'Real' })).data; assert.equal(b.status, 'active');
  await boss.post('/api/rest/admin/status', { id: b.id, status: 'off' }); assert.equal((await lee.post('/api/rest/place/remove', { id: b.id })).status, 409); await boss.post('/api/rest/admin/status', { id: b.id, status: 'active' });
  const ever = async () => (await lee.get('/api/rest/me')).data.places[0].everLinked; assert.equal(await ever(), false);
  await connect(lee, b.id); assert.equal((await lee.post('/api/rest/place/unlink', { id: b.id })).status, 200); assert.equal(await ever(), true, 'also after its PC is disconnected');
  assert.match((await lee.post('/api/rest/place/remove', { id: b.id })).data.error, /already used/);
  assert.equal((await lee.post('/api/rest/place', { name: 'More' })).data.status, 'pending');
});

test('two people never see or change each other\'s restaurants; people are added by role', async () => {
  const ann = await person('ann@example.com', ON), bob = await person('bob@example.com', ON), cat = await person('cat@example.com', OFF), dan = await person('dan@example.com', OFF);
  await mk('gone@example.com', { ...OFF, disabled: true }); await mk('wait@example.com', { ...OFF, pending: true });
  const A = (await ann.post('/api/rest/place', { name: 'Ann Cafe' })).data.id, Bb = (await bob.post('/api/rest/place', { name: 'Bob Cafe' })).data.id;
  const { pc, token } = await connect(ann, A); await pc.post('totals', { tz: 'America/Chicago', days: [{ day: today(), orders: 2, sales: 31.5 }] }, token);
  const range = '/api/rest/totals?from=' + today(-2) + '&to=' + today(1);
  const none = 'f'.repeat(20);
  for (const id of [A, none, "' OR 1=1", null]) {   // somebody else's place answers exactly like one that does not exist
    for (const [p, b] of [['place/rename', { id, name: 'Mine now' }], ['place/unlink', { id }], ['place/remove', { id }], ['member', { place: id, email: 'bob@example.com', role: 'manager' }], ['member', { place: id, user: 'ann@example.com', remove: true }]]) assert.deepEqual(await bob.post('/api/rest/' + p, b), { status: 404, data: { error: 'That restaurant was not found.' } }, p);
    assert.equal((await bob.get('/api/rest/members?place=' + encodeURIComponent(id))).status, 404);
  }
  assert.deepEqual((await bob.get('/api/rest/me')).data.places.map(p => p.name), ['Bob Cafe']); assert.deepEqual((await bob.get(range)).data.places.map(p => p.name), ['Bob Cafe']);
  // the site owner sees that the place is there, not its numbers
  const seen = (await boss.get('/api/rest/admin')).data.places.find(p => p.id === A); assert.deepEqual(Object.keys(seen).sort(), ['id', 'linked', 'name', 'owner', 'ownerName', 'seen', 'status', 'ver']); assert.equal(seen.linked, true); assert.equal(seen.ver, '1.2.0');
  assert.deepEqual((await boss.get(range)).data.places, []); assert.equal((await boss.get('/api/rest/members?place=' + A)).status, 404);

  // adding people: the same words for no account, a waiting one and one that is turned off
  const said = []; for (const email of ['nobody@example.com', 'gone@example.com', 'wait@example.com']) { const r = await ann.post('/api/rest/member', { place: A, email, role: 'manager' }); assert.equal(r.status, 404); said.push(r.data.error); }
  assert.equal(new Set(said).size, 1); assert.match(said[0], /create an account first/);
  assert.equal((await ann.post('/api/rest/member', { place: A, email: 'cat@example.com', role: 'owner' })).status, 400);
  assert.equal((await ann.post('/api/rest/member', { place: A, email: 'ann@example.com', role: 'reports' })).status, 400, 'she is the owner');
  assert.equal((await ann.post('/api/rest/member', { place: A, email: 'Cat@Example.com', role: 'manager' })).status, 200); assert.equal((await ann.post('/api/rest/member', { place: A, email: 'dan@example.com', role: 'reports' })).status, 200);
  assert.deepEqual((await ann.get('/api/rest/members?place=' + A)).data.members.map(m => [m.user, m.role]), [['ann@example.com', 'owner'], ['cat@example.com', 'manager'], ['dan@example.com', 'reports']]);
  const cm = (await cat.get('/api/rest/me')).data; assert.equal(cm.on, false, 'needs no switch'); assert.equal(cm.canAdd, 'no'); assert.deepEqual([cm.places[0].role, cm.places[0].linked, cm.places[0].devName], ['manager', true, 'Front PC']);
  const dm = (await dan.get('/api/rest/me')).data.places[0]; assert.deepEqual([dm.role, dm.linked, dm.seen, dm.devName, dm.ver], ['reports', false, 0, '', ''], 'reports: no PC status');
  for (const who of [cat, dan]) {
    assert.equal((await who.get(range)).data.places[0].days[0].sales, 31.5);
    for (const [p, b] of [['place/rename', { id: A, name: 'X Cafe' }], ['place/unlink', { id: A }], ['place/remove', { id: A }], ['member', { place: A, email: 'bob@example.com', role: 'manager' }], ['member', { place: A, user: 'ann@example.com', remove: true }]]) assert.equal((await who.post('/api/rest/' + p, b)).status, 404, p);
    assert.equal((await who.get('/api/rest/members?place=' + A)).status, 404);
  }
  assert.deepEqual((await cat.get('/api/my-access')).data.rest, { places: [{ id: A, name: 'Ann Cafe', role: 'manager', status: 'active' }] }); assert.deepEqual((await bob.get('/api/my-access')).data.rest.places.map(p => p.id), [Bb]);
  assert.equal((await ann.post('/api/rest/member', { place: A, user: 'ann@example.com', remove: true })).status, 400);
  assert.equal((await ann.post('/api/rest/member', { place: A, user: 'cat@example.com', remove: true })).status, 200); assert.deepEqual((await cat.get(range)).data.places, []);
  assert.equal((await dan.post('/api/rest/member', { place: A, user: 'dan@example.com', remove: true })).status, 200, 'a person can leave');
  for (let i = 0; i < 30; i++) await ann.post('/api/rest/member', { place: A, email: 'try' + i + '@example.com', role: 'manager' });
  assert.equal((await ann.post('/api/rest/member', { place: A, email: 'dan@example.com', role: 'manager' })).status, 429, 'nobody can test a list of addresses');
});

test('connecting a PC: once, with an expiry, for the right person; the token is never kept readable', async () => {
  const eve = await person('eve@example.com', ON), mal = await person('mal@example.com', ON), off = await person('nope@example.com', OFF);
  const E = (await eve.post('/api/rest/place', { name: 'Eve Diner' })).data.id, M = (await mal.post('/api/rest/place', { name: 'Mal Diner' })).data.id;
  const pc = new PC(), s = await pc.start('Counter <PC>'); assert.match(s.code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/); assert.match(s.poll, /^[a-f0-9]{64}$/); assert.ok(s.url.endsWith('/restaurant/link?c=' + s.code)); assert.ok(Math.abs(s.exp - Date.now() - 15 * 60e3) < 5000);
  const live = await h.env.LEDGER.get(h.env.LEDGER.idFromName('main')).fetch(new Request('https://trivedipos.com/api/rest/device/start', { method: 'POST', body: '{}' })); assert.match((await live.json()).url, /^https:\/\/trivedipos\.com\/restaurant\/link\?c=/);
  assert.deepEqual(await pc.poll(s), { status: 'waiting' });
  assert.deepEqual(await pc.poll({ poll: 'ab'.repeat(32) }), { status: 'expired' }, 'a wrong secret learns nothing'); assert.deepEqual(await pc.poll({ poll: { a: 1 } }), { status: 'expired' });
  const g = await eve.get('/api/rest/link?c=' + s.code.toLowerCase().replace('-', '')); assert.equal(g.status, 200); assert.equal(g.data.devName, 'Counter PC'); assert.deepEqual(g.data.places.map(p => p.id), [E]);
  assert.equal((await off.get('/api/rest/link?c=' + s.code)).data.code, 'not_on'); assert.equal((await off.post('/api/rest/link', { c: s.code, place: E })).status, 403);
  assert.equal((await mal.post('/api/rest/link', { c: s.code, place: E })).status, 404, 'not to somebody else\'s restaurant');
  assert.deepEqual((await eve.post('/api/rest/link', { c: s.code, place: E })).data, { ok: true, place: { id: E, name: 'Eve Diner' } });
  assert.equal((await mal.post('/api/rest/link', { c: s.code, place: M })).status, 404, 'a used code is gone'); assert.equal((await eve.get('/api/rest/link?c=' + s.code)).status, 404);
  const got = await pc.poll(s); assert.equal(got.status, 'linked'); assert.match(got.token, /^[a-f0-9]{64}$/); assert.deepEqual(got.place, { id: E, name: 'Eve Diner' }); assert.deepEqual(got.account, { name: 'eve', email: 'eve@example.com' });
  assert.deepEqual(await pc.poll(s), { status: 'expired' }, 'handed over exactly once');
  const dump = JSON.stringify([q('SELECT * FROM rest_places'), q('SELECT * FROM rest_link'), q('SELECT * FROM log')]); for (const x of [got.token, s.poll, s.code, s.code.replace('-', '')]) assert.ok(!dump.includes(x));
  assert.match(JSON.stringify(q("SELECT what FROM acct_activity WHERE user='eve@example.com'")), /Counter PC/, 'listed under Sign-in activity');
  const hb = await pc.post('heartbeat', { ver: '1.3.0', tz: 'America/New_York' }, got.token); assert.equal(hb.status, 200); assert.deepEqual([hb.data.status, hb.data.place], ['active', { id: E, name: 'Eve Diner' }]); assert.ok(Math.abs(hb.data.now - Date.now()) < 5000);
  const mine = (await eve.get('/api/rest/me')).data.places[0]; assert.deepEqual([mine.linked, mine.ver, mine.tz, mine.devName], [true, '1.3.0', 'America/New_York', 'Counter PC']); assert.ok(mine.seen);
  await pc.post('heartbeat', { ver: '<script>', tz: 'Moon/Base' }, got.token); assert.deepEqual((({ ver, tz }) => [ver, tz])((await eve.get('/api/rest/me')).data.places[0]), ['1.3.0', 'America/New_York'], 'nonsense changes nothing');

  // replacing: only when said so; the old PC works until the new one has its token
  const pc2 = new PC(), s2 = await pc2.start('New PC'), no = await eve.post('/api/rest/link', { c: s2.code, place: E }); assert.equal(no.status, 409); assert.equal(no.data.code, 'replace'); assert.match(no.data.error, /Counter PC/);
  assert.equal((await eve.post('/api/rest/link', { c: s2.code, place: E, replace: true })).status, 200); assert.equal((await pc.post('heartbeat', {}, got.token)).status, 200);
  const s3 = await new PC().start('Third PC'); assert.equal((await eve.post('/api/rest/link', { c: s3.code, place: E })).status, 409, 'one is already on its way');
  const g2 = await pc2.poll(s2); assert.equal(g2.status, 'linked'); const dead = await pc.post('heartbeat', {}, got.token); assert.equal(dead.status, 401); assert.equal(dead.data.code, 'unlinked');

  // expiry
  const s4 = await pc.start(); L.sql.exec('UPDATE rest_link SET exp=? WHERE place=?', Date.now() - 1, ''); assert.deepEqual(await pc.poll(s4), { status: 'expired' }); assert.equal((await eve.get('/api/rest/link?c=' + s4.code)).status, 404);
  // connected on the page, but the restaurant was turned off before the PC asked
  const s5 = await pc.start(); assert.equal((await eve.post('/api/rest/link', { c: s5.code, place: E, replace: true })).status, 200); await boss.post('/api/rest/admin/status', { id: E, status: 'off' }); assert.deepEqual(await pc.poll(s5), { status: 'expired' });
  assert.equal((await pc2.post('heartbeat', {}, g2.token)).data.status, 'off', 'and the PC that was there is still known');
  await boss.post('/api/rest/admin/status', { id: E, status: 'active' });
  // disconnecting: from the website, or by the program
  assert.equal((await eve.post('/api/rest/place/unlink', { id: E })).status, 200); assert.equal((await pc2.post('totals', { days: [{ day: today() }] }, g2.token)).status, 401); assert.equal((await eve.get('/api/rest/me')).data.places[0].linked, false);
  const g6 = await connect(eve, E); assert.equal((await g6.pc.post('unlink', {}, g6.token)).status, 200); assert.equal((await g6.pc.post('heartbeat', {}, g6.token)).data.code, 'unlinked');
  // a place that waits for approval cannot take a PC
  const W = (await eve.post('/api/rest/place', { name: 'Waiting' })).data.id, s7 = await pc.start(), w7 = await eve.post('/api/rest/link', { c: s7.code, place: W }); assert.equal(w7.status, 403, '409 only ever means: another PC is there'); assert.match(w7.data.error, /waiting for approval/);
});

test('guessing codes and starting too many are stopped', async () => {
  const max = await person('max@example.com', ON), pc = new PC(), s = await pc.start();
  for (let i = 0; i < 10; i++) assert.equal((await max.get('/api/rest/link?c=ABCD-EFG' + 'HJKMNPQRST'[i])).status, 404);
  assert.equal((await max.get('/api/rest/link?c=' + s.code)).status, 429, 'even the right code, for a while'); assert.equal((await max.post('/api/rest/link', { c: s.code, place: 'x' })).status, 429);
  for (let i = 1; i < 20; i++) await pc.start(); assert.equal((await pc.post('start', {})).status, 429); assert.equal((await new PC().post('start', {})).status, 200, 'another shop is not affected');
});

test('"off" and "unlinked" are real answers; trouble never looks like them', async () => {
  const fay = await person('fay@example.com', ON), P = (await fay.post('/api/rest/place', { name: 'Fay Bar' })).data.id, { pc, token } = await connect(fay, P), hb = () => pc.post('heartbeat', {}, token);
  const range = '/api/rest/totals?from=' + today(-1) + '&to=' + today(); await pc.post('totals', { days: [{ day: today(), sales: 10 }] }, token);
  await person('gus@example.com', OFF); const gus = await signIn('gus@example.com'); await fay.post('/api/rest/member', { place: P, email: 'gus@example.com', role: 'manager' });
  const hidden = async () => { assert.deepEqual((await fay.get(range)).data.places, []); assert.deepEqual((await gus.get('/api/rest/me')).data.places, []); assert.deepEqual((await gus.get(range)).data.places, []); };
  const shown = async () => { assert.equal((await fay.get(range)).data.places[0].days[0].sales, 10); assert.equal((await gus.get(range)).data.places.length, 1); assert.equal((await hb()).data.status, 'active'); };
  await shown();
  await boss.post('/api/rest/admin/status', { id: P, status: 'off' }); let r = await hb(); assert.deepEqual([r.status, r.data.status], [200, 'off']); await hidden();
  const row = (await fay.get('/api/rest/me')).data.places[0]; assert.deepEqual([row.status, row.seen, row.ver, row.devName], ['off', 0, '', '']);
  assert.equal((await pc.post('totals', { days: [{ day: today(-1), sales: 5 }] }, token)).status, 200, 'kept for when it is on again');
  await boss.post('/api/rest/admin/status', { id: P, status: 'active' }); assert.equal((await fay.get(range)).data.places[0].days.length, 2); await pc.post('totals', { days: [{ day: today(-1), sales: 10 }] }, token); await shown();
  await boss.post('/api/admin/apps', { username: 'fay@example.com', apps: { rest: false } }); assert.equal((await hb()).data.status, 'off'); await hidden(); assert.equal((await fay.get('/api/rest/me')).data.places[0].status, 'off'); assert.equal((await fay.post('/api/rest/place/rename', { id: P, name: 'New name' })).status, 403);
  await boss.post('/api/admin/apps', { username: 'fay@example.com', apps: { rest: true } }); await shown();
  const u = L.findUser('fay@example.com'); L.saveUser({ ...u, disabled: true }); assert.equal((await hb()).data.status, 'off'); assert.deepEqual((await gus.get(range)).data.places, []); L.saveUser(u); await shown();
  // trouble: a 500, a broken request and a wrong key are three different answers
  const one = L.one; L.one = function (s, ...a) { if (/dev_hash=\?/.test(s)) throw new Error('storage trouble'); return one.call(this, s, ...a); }; r = await hb(); delete L.one; assert.equal(r.status, 500); assert.equal(r.data.code, undefined); assert.equal(r.data.status, undefined);
  r = await pc.post('heartbeat', {}); assert.equal(r.status, 400); assert.notEqual(r.data.code, 'unlinked'); r = await pc.post('heartbeat', {}, 'ab'.repeat(32)); assert.deepEqual([r.status, r.data.code], [401, 'unlinked']);
  assert.equal((await hb()).data.status, 'active');
  assert.equal((await fay.call('POST', '/api/rest/device/heartbeat', {})).status, 400, 'a website sign-in is not a PC');
});

test('totals: cleaned, 14 days a call, 400 days kept, only the dates asked for', async () => {
  const dirty = { day: '2026-12-20', orders: '12', guests: -3, sales: 100.456, tax: 'x', tips: 9e99, charges: null, discounts: [5], refunds: { n: 1.4, amount: 5 }, voids: 2, customers: [{ name: 'Secret Person' }], staff: 'Secret Staff',
    pay: { Cash: 40, 'Card 4111 1111 1111 1111': 60.5, 'Card 4111111111111111': 1, '<script>': 1, ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['P' + i, i])) }, types: { dineIn: { n: 3, sales: 60 }, secret: { n: 1 } }, hours: [1, 'a', ...Array(40).fill(2)],
    cats: { ['Long '.repeat(30)]: { qty: 1, net: 2, extra: 'x' }, ...Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['Cat ' + 'abcdefghij'[i % 10] + i, { qty: 1, net: 1 }])) }, top: [{ name: 'Soup\u0000 for pat@example.com 555123456789', qty: 2, net: 9.999, by: 'x' }, ...Array(40).fill({ name: 'Tea', qty: 1, net: 1 })] };
  const c = cleanRestDay(dirty);
  assert.deepEqual(Object.keys(c), ['day', 'orders', 'guests', 'sales', 'tax', 'tips', 'charges', 'discounts', 'refunds', 'voids', 'pay', 'types', 'hours', 'cats', 'top']);
  assert.deepEqual([c.orders, c.guests, c.sales, c.tax, c.tips, c.charges, c.discounts, c.refunds, c.voids], [12, 0, 100.46, 0, 1e9, 0, 0, { n: 1, amount: 5 }, 2]);
  assert.equal(Object.keys(c.pay).length, 12); assert.equal(c.pay['Card #'], 61.5, 'the same name is added up'); assert.deepEqual(c.types, { dineIn: { n: 3, sales: 60 }, takeaway: { n: 0, sales: 0 }, delivery: { n: 0, sales: 0 } });
  assert.equal(c.hours.length, 24); assert.deepEqual(c.hours.slice(0, 3), [1, 0, 2]); assert.equal(Object.keys(c.cats).length, 40); assert.ok(Object.keys(c.cats).every(k => k.length <= 40)); assert.equal(c.top.length, 20); assert.deepEqual(c.top[0], { name: 'Soup for # #', qty: 2, net: 10 });
  assert.ok(!/Secret|\d{6}|script>|extra|pat@/.test(JSON.stringify(c).replace(/1000000000/g, ''))); for (const bad of [null, 5, {}, { day: '2026-02-31' }, { day: 'today' }]) assert.equal(cleanRestDay(bad), null);
  assert.equal(cleanRestDay({ day: '2026-12-20', sales: -4.5 }).sales, -4.5, 'a day of refunds is below zero');
  const pr = cleanRestDay(JSON.parse('{"day":"2026-12-20","pay":{"__proto__":5},"cats":{"constructor":{"qty":1,"net":2}}}')); assert.deepEqual(pr.cats.constructor, { qty: 1, net: 2 });

  const hal = await person('hal@example.com', ON), P = (await hal.post('/api/rest/place', { name: 'Hal Pizza' })).data.id, { pc, token } = await connect(hal, P);
  const when = async () => { const a = (await hal.get('/api/rest/me')).data.places[0], b = (await hal.get('/api/rest/totals?from=' + today() + '&to=' + today())).data.places[0]; assert.deepEqual([a.dayStart, a.totalsAt], [b.dayStart, b.totalsAt]); return [a.dayStart, a.totalsAt]; };
  assert.deepEqual(await when(), [0, null]); await pc.post('heartbeat', {}, token); assert.deepEqual(await when(), [0, null], 'a heartbeat brings no numbers');
  assert.equal((await pc.post('totals', { days: Array.from({ length: 15 }, (_, i) => ({ day: today(-i) })) }, token)).status, 400); assert.equal((await pc.post('totals', { days: 'x' }, token)).status, 400); assert.equal((await when())[1], null, 'refused calls do not count');
  assert.deepEqual((await pc.post('totals', { tz: 'America/Chicago', days: [{ day: today(-3), sales: 1 }, { day: today(), sales: 2 }, { day: today(5), sales: 3 }, { day: today(-401), sales: 4 }, 'junk'] }, token)).data, { ok: true, saved: 2 });
  await pc.post('totals', { dayStart: 240, days: [{ day: today(), sales: 7 }] }, token); let w = await when(); assert.equal(w[0], 240); assert.ok(Math.abs(w[1] - Date.now()) < 5000);
  for (const [v, x] of [['300', 300], [90.4, 90], [720, 720], [721, 0], [-5, 0], ['4am', 0], [null, 0], [{ a: 1 }, 0]]) { await pc.post('totals', { dayStart: v, days: [{ day: today(), sales: 7 }] }, token); assert.equal((await when())[0], x, JSON.stringify(v)); }
  const t = (await hal.get('/api/rest/totals?from=' + today(-3) + '&to=' + today())).data.places[0]; assert.deepEqual([t.id, t.name, t.tz], [P, 'Hal Pizza', 'America/Chicago']); assert.ok(t.seen); assert.deepEqual(t.days.map(d => [d.day, d.sales]), [[today(-3), 1], [today(), 7]], 'a day sent again replaces the old one');
  assert.deepEqual((await hal.get('/api/rest/totals?from=' + today(-2) + '&to=' + today(-1))).data.places[0].days, []);
  L.sql.exec("INSERT INTO rest_daily VALUES(?,'2020-01-01','{}',1)", P); await pc.post('totals', { days: [{ day: today(), sales: 7 }] }, token); assert.equal(q("SELECT COUNT(*) n FROM rest_daily WHERE day='2020-01-01'")[0].n, 0, 'older than 400 days goes');
  for (const x of ['from=x&to=y', 'from=' + today() + '&to=' + today(-1), 'from=' + today(-400) + '&to=' + today()]) assert.equal((await hal.get('/api/rest/totals?' + x)).status, 400, x);
  assert.equal((await hal.get('/api/rest/totals?from=' + today(-399) + '&to=' + today())).status, 200);
});

test('sign-up keeps what the person came for, from a fixed list only', async () => {
  const join = async (email, wants) => { const nv = await V.newVault(PW), b = new B(); const r = await b.post('/api/signup', { name: 'Sam Sample', email, wants, auth: await V.authFor(email, PW), recAuth: await V.recAuthFor(email, nv.recovery), vault: nv.vault }); assert.equal(r.status, 200, JSON.stringify(r.data)); return b; };
  sent.length = 0;
  const sam = await join('sam@example.com', 'rest'); await join('hex@example.com', 'constructor'); await join('obj@example.com', { rest: 1 });
  const list = (await boss.get('/api/admin/users')).data.users, w = n => list.find(u => u.username === n); assert.deepEqual(['sam@example.com', 'hex@example.com', 'obj@example.com', 'boss@example.com'].map(n => w(n).wants), ['rest', '', '', '']); assert.equal(w('sam@example.com').apps.rest, false, 'asking does not turn it on');
  const link = /verify=([a-f0-9]{64})/.exec(mailText(sent.find(m => mailTo(m).includes('sam@')))); assert.equal((await sam.post('/api/signup/verify', { token: link[1] })).status, 200);
  assert.match(mailText(sent[sent.length - 1]), /They want: Restaurant Desk/);
  assert.equal((await boss.post('/api/admin/approve', { username: 'sam@example.com', apps: { rest: true } })).status, 200); assert.match(mailText(sent[sent.length - 1]), /Restaurant Desk/);
  assert.equal((await (await signIn('sam@example.com')).get('/api/rest/me')).data.on, true);
  // a password reset started from the Connect page comes back to it, with the code
  sent.length = 0; await new B().post('/api/forgot', { email: 'sam@example.com', next: '/restaurant/link?c=ABCD-EFGH' }); assert.match(mailText(sent[0]), /&next=%2Frestaurant%2Flink%3Fc%3DABCD-EFGH/);
  sent.length = 0; await new B().post('/api/forgot', { email: 'sam@example.com', next: '/restaurant/link?c=ABCD&x=//evil.example' }); assert.doesNotMatch(mailText(sent[0]), /evil|next=/);
});

test('deleting a login removes its restaurants; other people must be removed first', async () => {
  const ida = await person('ida@example.com', ON), joe = await person('joe@example.com', ON), P = (await ida.post('/api/rest/place', { name: 'Ida Tacos' })).data.id, J = (await joe.post('/api/rest/place', { name: 'Joe Tacos' })).data.id;
  const { pc, token } = await connect(ida, P); await pc.post('totals', { days: [{ day: today(), sales: 3 }] }, token); await joe.post('/api/rest/member', { place: J, email: 'ida@example.com', role: 'reports' }); await ida.post('/api/rest/member', { place: P, email: 'joe@example.com', role: 'manager' });
  const pre = (await ida.get('/api/me/delete')).data; assert.equal(pre.allowed, false); assert.match(pre.blockers.join(), /Ida Tacos/); assert.match(pre.willDelete.join(), /Restaurant Desk: Ida Tacos/);
  const del = async () => ida.post('/api/me/delete', { auth: await V.authFor('ida@example.com', PW), confirm: 'DELETE' });
  assert.equal((await del()).status, 409); assert.equal((await boss.post('/api/admin/delete', { username: 'ida@example.com' })).status, 409);
  await ida.post('/api/rest/member', { place: P, user: 'joe@example.com', remove: true });
  L.sql.exec('INSERT INTO rest_ask(user,at) VALUES(?,1)', 'ida@example.com');
  assert.equal((await del()).status, 200);
  for (const t of ['rest_places', 'rest_members', 'rest_daily', 'rest_link', 'rest_ask']) assert.ok(!JSON.stringify(q('SELECT * FROM ' + t)).match(new RegExp('ida@example|' + P)), t);
  assert.equal((await pc.post('heartbeat', {}, token)).data.code, 'unlinked'); assert.deepEqual((await joe.get('/api/rest/me')).data.places.map(p => p.name), ['Joe Tacos']);
});

test('a login that moves to its e-mail keeps its restaurants and its PC', async () => {
  const kay = await person('kay', { ...ON, email: 'kay@example.com' }), P = (await kay.post('/api/rest/place', { name: 'Kay Noodles' })).data.id, { pc, token } = await connect(kay, P);
  await person('lou@example.com', OFF); await kay.post('/api/rest/member', { place: P, email: 'lou@example.com', role: 'manager' });
  const dek = await V.unlockWithPassword(L.findUser('kay').vault, PW), nr = await V.newRecovery(dek);
  const r = await kay.post('/api/me/rename', { email: 'kay@example.com', auth: await V.authFor('kay', PW), newAuth: await V.authFor('kay@example.com', PW), recAuth: await V.recAuthFor('kay@example.com', nr.recovery), vaultRec: nr.rec }); assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await pc.post('heartbeat', {}, token)).data.status, 'active'); assert.deepEqual((await kay.get('/api/rest/members?place=' + P)).data.members.map(m => [m.user, m.role]), [['kay@example.com', 'owner'], ['lou@example.com', 'manager']]);
  assert.equal(q("SELECT added_by FROM rest_members WHERE user='lou@example.com'")[0].added_by, 'kay@example.com');
});

test('downloads: the program only for people who have it on, the tablet app for anyone', async () => {
  const asked = []; let mode = 'ok';
  globalThis.fetch = async (u, o) => {
    const s = String((u && u.url) || u); if (!s.startsWith('https://github.com/')) return realFetch(u, o); asked.push(s); if (mode === 'down') return new Response('no', { status: 404 });
    return s.endsWith('.json') ? new Response('\uFEFF' + JSON.stringify(s.includes('windows') ? { version: '1.4.0', bytes: 77, secret: 'x' } : {})) : new Response('FILE', { headers: { 'content-length': '4' } });
  };
  try {
    const err = r => { assert.equal(r.status, 303); const l = new URL(r.headers.get('location')); assert.equal(l.pathname, '/restaurant/download'); return l.searchParams.get('err'); };
    const uma = await person('uma@example.com', ON), vic = await person('vic@example.com', OFF), dl = b => b.raw('GET', '/restaurant/dl/windows');
    assert.match(err(await dl(new B())), /Sign in/); assert.match(err(await dl(vic)), /not turned on/); assert.deepEqual(asked, [], 'nothing is fetched for them');
    const r = await dl(uma); assert.equal(r.status, 200); assert.equal(await r.text(), 'FILE'); assert.match(r.headers.get('content-disposition'), /RestaurantDesk-Setup\.exe/); assert.equal(asked[0], 'https://github.com/atrivedi85/storepos-updates/releases/download/restaurant-windows-latest/RestaurantDesk-Setup.exe');
    const P = (await uma.post('/api/rest/place', { name: 'Uma Deli' })).data.id; await uma.post('/api/rest/member', { place: P, email: 'vic@example.com', role: 'reports' }); assert.equal((await dl(vic)).status, 200, 'works in a restaurant that is on');
    await boss.post('/api/rest/admin/status', { id: P, status: 'off' }); assert.match(err(await dl(vic)), /not turned on/);
    const t = await new B().raw('GET', '/restaurant/dl/tablet'); assert.equal(t.status, 200); assert.equal(t.headers.get('content-type'), 'application/vnd.android.package-archive'); assert.match(asked[asked.length - 1], /restaurant-tablet-latest\/RestaurantDesk-tablet\.apk$/);
    assert.deepEqual((await new B().get('/restaurant/dl/info')).data, { windows: { version: '1.4.0', bytes: 77 }, tablet: null });
    mode = 'down'; assert.match(err(await dl(uma)), /being updated/); assert.match(err(await new B().raw('GET', '/restaurant/dl/tablet')), /being updated/); assert.deepEqual((await new B().get('/restaurant/dl/info')).data, { windows: null, tablet: null });
    for (const [from, to] of [['/restaurant/link/?c=ABCD-EFGH', '/restaurant/link?c=ABCD-EFGH'], ['/restaurant/office?x=1', '/restaurant/office/?x=1']]) { const w = await new B().raw('GET', from); if (w.status !== 200) assert.equal(w.headers.get('location'), h.url + to); }
  } finally { globalThis.fetch = realFetch; }
});
