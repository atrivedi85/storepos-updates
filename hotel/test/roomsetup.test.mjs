// Hotel Desk: setting up rooms and room types (Dec 24 2026, a new hotel owner got stuck): a room number typed over, a type's code changed.
// Runs by itself:  node --no-warnings hotel/test/roomsetup.test.mjs "$PWD"      and also at the end of api.test.mjs. Made-up data only.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
const call = async (method, p, body, c) => site.handle({ method, path: p, query: {}, body, cookie: c || '', owner: p === '/master/setup' });
const ck = r => { const m = /hd_s=([a-f0-9]+)/.exec(r.cookie || ''); return m ? m[0] : ''; };
const op = (c, name, a) => call('POST', '/op', { op: name, a }, c);
const okOp = async (c, name, a) => { const r = await op(c, name, a); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const no = async (c, config, re, code) => { const r = await op(c, 'configSave', { config }); assert.ok(r.status >= 400, 'should be refused'); if (code) assert.equal(r.status, code); assert.match(r.json.error, re); };
const cfg = async c => (await call('GET', '/state', null, c)).json.config, st = async c => (await call('GET', '/state', null, c)).json;
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let c, id, core, D;
const rooms = async () => (await cfg(c)).rooms.map(r => ({ no: r.no, type: r.type, floor: r.floor, nosmoke: r.nosmoke, accessible: r.accessible, rentLast: r.rentLast, sched: r.sched }));
const types = async () => (await cfg(c)).types.map(x => ({ code: x.code, name: x.name, rate: x.rate, weekly: x.weekly || 0 }));

await t('setup: a hotel with rooms', async () => {
  await call('POST', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }); const m = ck(await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }));
  await call('POST', '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, m);
  const r = await call('POST', '/master/hotelSave', { name: 'Sample Inn', ownerName: 'Sam Owner', ownerEmail: 'sam@example.com' }, m); assert.equal(r.status, 200, JSON.stringify(r.json)); id = r.json.id;
  c = ck(await call('POST', '/auth/reset', { token: /[?&]t=([a-f0-9]{64})/.exec(r.json.link)[1], password: 'sampassword1' }));
  await okOp(c, 'configSave', { config: { types: [{ code: 'K', name: 'King', rate: 9000 }, { code: 'QQ', name: 'Two Queens', rate: 9500 }], rooms: ['101', '102', '103', '104', 'A1'].map((no, i) => ({ no, type: i === 1 ? 'QQ' : 'K', floor: '1' })) } });
  core = site.coreOf(id); D = (await cfg(c)).bdate;
});
await t('a room number is typed over: condition, out of order dates, open work order, damage and connecting room go along', async () => {
  let r = await rooms(); r.find(x => x.no === '103').connects = '104'; await okOp(c, 'configSave', { config: { rooms: r } });
  core.setKv('roomstate', { ...core.roomState(), 103: { cond: 'D' }, 999: { cond: 'D' } });
  await okOp(c, 'blockAdd', { room: '103', start: addDays(D, 3), end: addDays(D, 4), reason: 'Paint' });
  core.sql.exec("INSERT INTO hkdamage(room,note) VALUES('103','Scratch')"); core.sql.exec("INSERT INTO work_orders(room,reason,status) VALUES('103','Plumbing','open')");
  r = await rooms(); r.find(x => x.no === '103').was = '103'; r.find(x => x.no === '103').no = '303'; await okOp(c, 'configSave', { config: { rooms: r } });
  const k = await cfg(c); assert.ok(k.rooms.some(x => x.no === '303') && !k.rooms.some(x => x.no === '103')); assert.equal(k.rooms.find(x => x.no === '104').connects, '303'); assert.equal(k.rooms.find(x => x.no === '303').connects, '104');
  assert.equal(core.roomState()['303'].cond, 'D'); assert.equal(core.roomState()['103'], undefined);
  for (const tb of ['blocks', 'hkdamage', 'work_orders']) assert.equal(core.one('SELECT room FROM ' + tb).room, '303', tb);
});
await t('two rooms can swap numbers, and an old leftover never lands on a new number', async () => {
  let r = await rooms(); const a = r.find(x => x.no === '101'), b = r.find(x => x.no === '102'); a.was = '101'; a.no = '102'; b.was = '102'; b.no = '101'; await okOp(c, 'configSave', { config: { rooms: r } });
  const k = await cfg(c); assert.equal(k.rooms.find(x => x.no === '101').type, 'QQ'); assert.equal(k.rooms.find(x => x.no === '102').type, 'K');
  r = await rooms(); const x = r.find(y => y.no === 'A1'); x.was = 'A1'; x.no = '999'; await okOp(c, 'configSave', { config: { rooms: r } }); assert.equal(core.roomState()['999'], undefined, 'the dirty mark of a room 999 of long ago is dropped');
});
await t('a room with a guest or a reservation keeps its number; the same number twice is not saved twice', async () => {
  await okOp(c, 'resSave', { last: 'Sample', first: 'Pat', arrive: addDays(D, 1), depart: addDays(D, 2), type: 'K', room: '102' });
  const r = await rooms(); const x = r.find(y => y.no === '102'); x.was = '102'; x.no = '202'; await no(c, { rooms: r }, /Room 102 has a guest or reservation, so its number cannot be changed/, 409);
  assert.ok((await cfg(c)).rooms.some(y => y.no === '102'));
});
await t('a type code nobody booked yet: its rooms, special rates and rules follow', async () => {
  await okOp(c, 'configSave', { config: { rateRules: [{ name: 'Fair', from: D, to: D, days: [], type: 'QQ', rate: 12000 }] } }); const k0 = core.kv('config'); k0.rules = { ...(k0.rules || {}), roomx: { QQ: { baseOcc: 4 } } }; core.setKv('config', k0);
  const T = await types(); T.find(x => x.code === 'QQ').code = 'NQQ'; await okOp(c, 'configSave', { config: { types: T, typeCodes: { QQ: 'NQQ' } } });
  const k = core.kv('config'); assert.equal(k.rooms.find(x => x.no === '101').type, 'NQQ'); assert.equal(k.rateRules[0].type, 'NQQ'); assert.equal(k.rules.roomx.NQQ.baseOcc, 4); assert.equal(k.rules.roomx.QQ, undefined);
});
await t('a code with a reservation is refused with the way out; two codes cannot swap; nothing is half saved', async () => {
  let T = await types(); T.find(x => x.code === 'K').code = 'NK'; await no(c, { types: T, typeCodes: { K: 'NK' } }, /already used by reservations.*change the name/, 409);
  T = await types(); T[0].code = 'NQQ'; T[1].code = 'K'; await no(c, { types: T, typeCodes: { K: 'NQQ', NQQ: 'K' } }, /cannot swap codes/, 400);
  T = await types(); assert.deepEqual(T.map(x => x.code), ['K', 'NQQ']); assert.ok((await cfg(c)).rooms.every(r => ['K', 'NQQ'].includes(r.type)));
});
await t('without the new words nothing changed: a type with rooms still cannot go, a booked room cannot be removed', async () => {
  await no(c, { types: [{ code: 'NQQ', name: 'Two Queens', rate: 1 }] }, /./); await no(c, { rooms: (await rooms()).filter(r => r.no !== '102') }, /cannot be removed/, 409);
});
export const count = n; console.log(n + ' room setup checks passed');
