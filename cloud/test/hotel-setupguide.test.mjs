// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/hotel-setupguide.test.mjs
// The set-up guide on the real Worker: the percent for a new hotel, the time-zone change reaches the directory (hotel.js -> /internal/hotelTz),
// and nobody outside the hotel gets it: not the master through setup help, and the internal address is closed to browsers.
// Every name is made up. (The rules themselves: hotel/test/setupguide.test.mjs.)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
let h, D, master, owner, H;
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
const guide = (who, a) => who.call('POST', '/hotel/api/op', { op: 'setupGuide', a });

before(async () => {
  h = await start(); await fetch(h.url + '/hotel/api/auth/setup-needed'); D = h.inst('hotel|directory').dir;
  const u = { email: 'boss@seller.com', name: 'Seller', role: 'master', hotel: '', created: Date.now() }; D.setPw(u, 'masterpass1'); D.saveUser(u);
  master = new B(h.url); await master.ok('POST', '/hotel/api/auth/login', { email: 'boss@seller.com', password: 'masterpass1' });
  H = (await master.ok('POST', '/hotel/api/master/hotelSave', { name: 'Quiet Inn', ownerName: 'Olive', ownerEmail: 'olive@quiet.com' })).id;
  const o = D.user('olive@quiet.com'); D.setPw(o, 'ownerpassword1'); D.saveUser(o);
  owner = new B(h.url); await owner.ok('POST', '/hotel/api/auth/login', { email: 'olive@quiet.com', password: 'ownerpassword1' });
  await owner.ok('POST', '/hotel/api/account/privacyAck', {}); await owner.ok('GET', '/hotel/api/state');
});
after(() => h.close());

test('a new private hotel: its owner gets the guide at 0% with the card on', async () => {
  const r = await guide(owner, { act: 'get' }); assert.equal(r.status, 200, JSON.stringify(r.data));
  const g = r.data.guide; assert.deepEqual([g.pct, g.total, g.card, g.private, g.next], [0, 7, true, true, 'hotel']); assert.equal(g.tz, D.hotel(H).tz);
});

test('the owner changes the time zone: the directory has it, and the hotel answers with the new clock', async () => {
  const was = D.hotel(H).tz, to = was === 'America/Denver' ? 'America/Chicago' : 'America/Denver';
  const r = await guide(owner, { act: 'tz', tz: to }); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.tz, to); assert.match(r.data.bdate, /^\d{4}-\d\d-\d\d$/);
  assert.equal(r.data.tzWrite, undefined, 'the note for the server is not sent to the page');
  assert.equal(D.hotel(H).tz, to); assert.equal((await owner.ok('GET', '/hotel/api/state')).tz, to);
  assert.equal((await guide(owner, { act: 'get' })).data.guide.tz, to);
  assert.equal((await guide(owner, { act: 'tz', tz: 'Not/AZone' })).status, 400); assert.equal(D.hotel(H).tz, to);
});

test('nobody outside the hotel: setup help is refused, and the internal address is closed to browsers', async () => {
  for (const a of [{ act: 'get' }, { act: 'tz', tz: 'America/New_York' }, { act: 'mark', key: 'ready' }]) {
    const r = await master.call('POST', '/hotel/api/setupvisit/' + H + '/op', { op: 'setupGuide', a }); assert.equal(r.status, 403, a.act + ' ' + JSON.stringify(r.data)); assert.ok(!/pct|steps/.test(JSON.stringify(r.data)));
  }
  assert.equal((await guide(master, { act: 'get' })).status, 400, 'the master has not opened (and cannot open) this hotel');
  const tz = D.hotel(H).tz;
  for (const who of [master, owner, new B(h.url)]) for (const hd of [{}, { 'x-hd-internal': '1' }, { 'x-hd-internal': '1', 'x-hd-kind': 'dir' }]) {
    const r = await who.call('POST', '/hotel/api/internal/hotelTz', { hotel: H, tz: 'Pacific/Honolulu' }, hd); assert.notEqual(r.status, 200, JSON.stringify(hd)); assert.equal(D.hotel(H).tz, tz);
  }
});
