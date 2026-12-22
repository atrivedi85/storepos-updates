// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/hotel-private.test.mjs
// Private hotels on the real Worker: the site admin (who is also the Hotel Desk master) tries the ways in from OUTSIDE Hotel Desk
// (Trivedi sign-in with an address he typed, faked headers, Back Office, AI training, My account) and is refused.
// Also "add your own hotel" after the Hotel Desk box is switched on. Every name is made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L, D, admin, master, H, OPEN;
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body, headers) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) { if (m[2]) this.jar[m[1]] = m[2]; else delete this.jar[m[1]]; } }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async ok(method, path, body) { const r = await this.call(method, path, body); assert.equal(r.status, 200, path + ' ' + JSON.stringify(r.data)); return r.data; }
}
async function makeUser(username, name, extra) {
  const nv = await V.newVault(PW), u = { username, name, email: username.includes('@') ? username : '', created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
}
async function signedIn(username) { const b = new B(h.url); const r = await b.call('POST', '/api/login', { username, auth: await V.authFor(username, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); return b; }
const proven = { signup: true, emailVerified: true };

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await fetch(h.url + '/hotel/api/auth/setup-needed'); D = h.inst('hotel|directory').dir;
  await makeUser('boss', 'Boss', { admin: true, email: 'boss@seller.com' }); admin = await signedIn('boss');
  const u = { email: 'boss@seller.com', name: 'Seller', role: 'master', hotel: '', created: Date.now() }; D.setPw(u, 'masterpass1'); D.saveUser(u);
  master = new B(h.url); await master.ok('POST', '/hotel/api/auth/login', { email: 'boss@seller.com', password: 'masterpass1' });
  H = (await master.ok('POST', '/hotel/api/master/hotelSave', { name: 'Quiet Inn', ownerName: 'Olive', ownerEmail: 'olive@quiet.com' })).id;
  OPEN = (await master.ok('POST', '/hotel/api/master/hotelSave', { name: 'Open Lodge', ownerName: 'Bob', ownerEmail: 'bob@open.com', own: true })).id;
});
after(() => h.close());

test('a Trivedi account the site admin made with the owner\'s address does not open the private hotel', async () => {
  await makeUser('fakeolive', 'Fake', { email: 'olive@quiet.com', posOnly: true, apps: { hotel: true, pos: true } });   // like a Store POS invite to that address
  const fake = await signedIn('fakeolive');
  for (const hdr of [undefined, { 'x-hd-sso-proved': '1', 'x-hd-sso-id': 'x|y' }]) { const r = await fake.call('POST', '/hotel/api/auth/sso', {}, hdr); assert.equal(r.status, 403, JSON.stringify(r.data)); assert.match(r.data.error, /private/); }
  assert.equal((await fake.ok('GET', '/api/me')).emailProved, '');
  L.sql.exec("DELETE FROM users WHERE username='fakeolive'");
  // the account a Hotel Desk sign-in makes is not proof either
  await makeUser('olive@quiet.com', 'Olive', { fromHotel: true, emailVerified: true, apps: { hotel: true } });
  const o = await signedIn('olive@quiet.com');
  assert.equal((await o.call('POST', '/hotel/api/auth/sso', {})).status, 403);
  // a reset link sent to that address and opened proves it
  const t = crypto.randomBytes(32).toString('hex'); L.sql.exec('INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)', crypto.createHash('sha256').update(t).digest('hex'), 'olive@quiet.com', 'reset', Date.now() + 6e5);
  const nv = await V.newVault(PW);
  const r = await new B(h.url).call('POST', '/api/reset', { token: t, auth: await V.authFor('olive@quiet.com', PW), vaultPw: nv.vault.pw });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const o2 = await signedIn('olive@quiet.com'); await o2.ok('POST', '/hotel/api/auth/sso', {});
  const w = await o2.ok('GET', '/hotel/api/auth/whoami'); assert.equal(w.hotel.private, true); assert.equal(w.user.role, 'owner');
});

test('the master: Open, My account, the widget and the AI lists leave the private hotel out; browser headers do nothing', async () => {
  assert.equal((await master.call('POST', '/hotel/api/master/open', { id: H })).status, 403);
  for (const p of ['/hotel/api/state', '/hotel/api/money?from=2026-12-01&to=2026-12-02', '/hotel/api/grocery?from=2026-12-01&to=2026-12-02', '/hotel/api/train', '/hotel/api/aiq', '/hotel/api/internal/hotels'])
    assert.notEqual((await master.call('GET', p, null, { 'x-hd-kind': 'money', 'x-hd-internal': '1', 'x-hd-who': encodeURIComponent(JSON.stringify({ user: { role: 'owner' }, hotel: { id: H } })) })).status, 200, p);
  const acc = await admin.ok('GET', '/api/my-access'); assert.deepEqual(acc.hotel.hotels.map(x => x.name), ['Open Lodge']);
  assert.ok(!JSON.stringify(await master.ok('GET', '/hotel/api/overview')).includes('Quiet Inn'));
});

test('Back Office cannot list, link or read a private hotel, also one linked before', async () => {
  assert.deepEqual((await admin.ok('GET', '/api/bo/hotels')).hotels.map(x => x.name), ['Open Lodge']);
  assert.equal((await admin.call('POST', '/api/bo/place', { name: 'Peek', hotel: H, openDay: '2026-12-01', openCash: '0' })).status, 403);
  await admin.ok('POST', '/api/bo/place', { name: 'Linked before', openDay: '2026-12-01', openCash: '0' });
  L.sql.exec('UPDATE bo_place SET hotel=?', H);
  const core = () => h.inst('hotel|h:' + H); await h.env.HOTEL.get(h.env.HOTEL.idFromName('h:' + H)).fetch(new Request('https://x/hotel/api/money?from=2026-12-01&to=2026-12-01', { headers: { 'x-hd-kind': 'money' } }));
  const c = core().core; c.setKv('config', { ...c.cfg(), bdate: '2026-12-03' });
  c.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user) VALUES(1,?,?,?,?,?,?,?)', '2026-12-01', 1, 'CA', 'CA', '', -12345, 't');
  const place = (await admin.ok('GET', '/api/bo/me')).places[0].id;
  for (const p of ['book', 'grocery', 'gsafe']) { const r = await admin.ok('GET', '/api/bo/' + p + '?place=' + place + '&from=2026-12-01&to=2026-12-03'); assert.match(r.hotelError, /private/, p); assert.ok(!JSON.stringify(r).includes('12345'), p); }
});

test('AI training never gets a private hotel, consent or not', async () => {
  D.saveHotel({ ...D.hotel(H), aiOk: true });
  const asked = [], real = h.env.HOTEL; L.env.HOTEL = { idFromName: n => real.idFromName(n), get: id => { const s = real.get(id); return { fetch: req => { if (/\/api\/train/.test(req.url)) asked.push(id); return s.fetch(req); } }; } };
  const got = []; await L.trainExport({ send: x => got.push(JSON.parse(x)) }, { id: '1', kind: 'hotel' }); L.env.HOTEL = real;
  assert.equal(got[0].ok, true, JSON.stringify(got)); assert.ok(asked.length >= 1 && !asked.some(id => String(id).includes(H)), String(asked));
});

test('a private hotel\'s own e-mail account is what the sign-in e-mail uses (real wiring between the two objects)', async () => {
  const hosts = []; globalThis.testSmtpConnect = a => { hosts.push(a.hostname); throw new Error('stop here'); };
  await h.env.HOTEL.get(h.env.HOTEL.idFromName('h:' + H)).fetch(new Request('https://x/hotel/api/money?from=2026-12-01&to=2026-12-01', { headers: { 'x-hd-kind': 'money' } }));
  h.inst('hotel|h:' + H).core.setKv('ownmail', { host: 'smtp.own.example', port: 465, user: 'q@own.example', from: 'q@own.example', pass: 'x' });
  await new B(h.url).ok('POST', '/hotel/api/auth/forgot', { email: 'olive@quiet.com' });   // she uses the Trivedi account: nothing is sent by Hotel Desk
  await master.ok('POST', '/hotel/api/master/ownerInvite', { id: H });
  assert.deepEqual(hosts, ['smtp.own.example']); delete globalThis.testSmtpConnect;
});

test('add your own hotel: only after the admin switches the box on; old logins that had it on by default cannot', async () => {
  await makeUser('legacy@new.com', 'Legacy', { ...proven });   // an old login: Hotel Desk is "on" without anyone having ticked it
  const legacy = await signedIn('legacy@new.com'); const me0 = await legacy.ok('GET', '/api/me'); assert.equal(me0.apps.hotel, true); assert.equal(me0.canAddHotel, false);
  for (const hdr of [undefined, { 'x-hd-own': '1', 'x-hd-sso': 'legacy@new.com', 'x-hd-sso-proved': '1' }]) {
    const r = await legacy.call('POST', '/hotel/api/auth/own', { hotelName: 'Sneaky' }, hdr); assert.equal(r.status, 403, JSON.stringify(r.data));
  }
  assert.equal((await legacy.call('POST', '/hotel/api/auth/sso', {})).status, 403);
  await admin.ok('POST', '/api/admin/apps', { username: 'legacy@new.com', apps: { pdf: true, hotel: true } }); assert.equal((await legacy.ok('GET', '/api/me')).canAddHotel, false, 'it was already on');

  await makeUser('nina@new.com', 'Nina New', { ...proven, apps: { pdf: true, hotel: false } });
  await admin.ok('POST', '/api/admin/apps', { username: 'nina@new.com', apps: { pdf: true, hotel: true } });
  const nina = await signedIn('nina@new.com'); assert.equal((await nina.ok('GET', '/api/me')).canAddHotel, true);
  assert.equal((await nina.ok('GET', '/api/my-access')).hotel.canAddHotel, true);
  await admin.ok('POST', '/api/admin/apps', { username: 'nina@new.com', apps: { pdf: true, hotel: false } }); assert.equal(L.findUser('nina@new.com').hotelGrant, undefined);
  assert.equal((await nina.call('POST', '/hotel/api/auth/own', { hotelName: 'Off' })).status, 403);
  await admin.ok('POST', '/api/admin/apps', { username: 'nina@new.com', apps: { pdf: true, hotel: true } });
  const s = await nina.ok('POST', '/hotel/api/auth/sso', {}); assert.equal(s.setup, true); assert.equal(s.email, 'nina@new.com'); assert.ok(!nina.jar.hd_s);
  const made = await nina.ok('POST', '/hotel/api/auth/own', { hotelName: 'Nina Inn', rooms: 8, tz: 'America/Chicago' }); assert.ok(nina.jar.hd_s);
  const w = await nina.ok('GET', '/hotel/api/auth/whoami'); assert.equal(w.user.role, 'owner'); assert.equal(w.hotel.private, true); assert.equal(w.hotel.payDelete, false); assert.equal(w.hotel.trial, null);
  assert.equal((await nina.ok('GET', '/hotel/api/state')).config.rooms.length, 8);
  assert.equal((await nina.call('POST', '/hotel/api/auth/own', { hotelName: 'Two' })).status, 409);
  assert.equal((await master.call('POST', '/hotel/api/master/open', { id: made.hotel })).status, 403);
  assert.equal((await nina.ok('GET', '/api/my-access')).hotel.canAddHotel, undefined);
});
