// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/hotel-setuphelp.test.mjs
// Setup help on the real Worker: the master's set-up chat for a private hotel goes through trivedipos.com/hotel/api/setupvisit/<id>/...
// and nothing else does. Faked x-hd headers are thrown away. Every name is made up. (The rules themselves: hotel/test/setuphelp.test.mjs.)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './harness.mjs';
let h, D, master, owner, H, SLUG;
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
const visit = (who, body, path, headers) => who.call('POST', '/hotel/api/setupvisit/' + H + (path || '/op'), body, headers);
const STATE = { op: 'setupChat', a: { act: 'state' } };

before(async () => {
  h = await start(); await fetch(h.url + '/hotel/api/auth/setup-needed'); D = h.inst('hotel|directory').dir;
  const u = { email: 'boss@seller.com', name: 'Seller', role: 'master', hotel: '', created: Date.now() }; D.setPw(u, 'masterpass1'); D.saveUser(u);
  master = new B(h.url); await master.ok('POST', '/hotel/api/auth/login', { email: 'boss@seller.com', password: 'masterpass1' });
  H = (await master.ok('POST', '/hotel/api/master/hotelSave', { name: 'Quiet Inn', ownerName: 'Olive', ownerEmail: 'olive@quiet.com' })).id;
  const o = D.user('olive@quiet.com'); D.setPw(o, 'ownerpassword1'); D.saveUser(o);
  owner = new B(h.url); await owner.ok('POST', '/hotel/api/auth/login', { email: 'olive@quiet.com', password: 'ownerpassword1' });
  await owner.ok('POST', '/hotel/api/account/privacyAck', {}); await owner.ok('GET', '/hotel/api/state'); SLUG = D.hotel(H).slug;
});
after(() => h.close());

test('the master reaches the set-up chat and saves rooms; the owner sees it', async () => {
  assert.equal((await visit(master, STATE)).status, 200);
  const r = (await visit(master, { op: 'setupChat', a: { act: 'read', text: '101 to 104 king', changes: [], answers: {} } })).data;
  let j = r; for (let i = 0; j.question && i < 8; i++) j = (await visit(master, { op: 'setupChat', a: { act: 'read', text: '', changes: j.changes, answers: { ...j.answers, ...j.question.buttons[0].answer } } })).data;
  const a = await visit(master, { op: 'setupChat', a: { act: 'apply', changes: j.changes, answers: j.answers, stamp: j.stamp } });
  assert.equal(a.status, 200, JSON.stringify(a.data)); assert.ok(a.data.saved.length);
  assert.ok((await owner.ok('GET', '/hotel/api/setlog')).rows.some(x => x.user === 'Support (setup help)'));
  assert.ok((await owner.ok('GET', '/hotel/api/account/privacy')).visits.some(v => /changed your setup: 4 rooms/.test(v.text)));
});

test('nothing else goes through, and faked headers change nothing', async () => {
  for (const [p, b] of [['/state', STATE], ['/op', { op: 'resSave', a: {} }], ['/setlog', STATE], ['/internal/private/live', { hotel: H }]]) assert.equal((await visit(master, b, p)).status, 403, p);
  const forged = { 'x-hd-kind': 'setup', 'x-hd-internal': '1', 'x-hd-who': encodeURIComponent(JSON.stringify({ user: { master: true, role: 'owner' }, hotel: { id: H, private: true, setup: { open: true } } })) };
  assert.equal((await visit(new B(h.url), STATE, '/op', forged)).status, 401);
  assert.equal((await visit(owner, STATE, '/op', forged)).status, 403);
  assert.notEqual((await master.call('POST', '/hotel/api/op', STATE, forged)).status, 200);
  assert.notEqual((await master.call('GET', '/hotel/api/state', null, forged)).status, 200);
});

test('a stay that reaches the hotel from outside makes it live at the next public request', async () => {
  const core = h.inst('hotel|h:' + H).core, day = core.cfg().bdate;
  const r = core.handle({ method: 'POST', path: '/op', query: {}, body: { op: 'resSave', a: { last: 'Made', first: 'Up', arrive: day, depart: new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10), type: core.cfg().types[0].code, rate: 5000 } }, me: { email: 'olive@quiet.com', name: 'Olive', role: 'owner' }, hotel: { id: H, name: 'Quiet Inn', private: true } });
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(D.hotel(H).live, undefined);
  await fetch(h.url + '/hotel/book/' + SLUG);
  assert.equal(D.hotel(H).live && D.hotel(H).live.why, 'reservation');
  const v = await visit(master, STATE); assert.equal(v.status, 403); assert.match(v.data.error, /live/);
});
