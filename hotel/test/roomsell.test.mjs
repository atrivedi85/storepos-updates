// Hotel Desk: who may rent a room (OTA only, Walk-in only, Both). Runs by itself: node --no-warnings hotel/test/roomsell.test.mjs "$PWD"   and at the end of api.test.mjs. Made-up data only.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo);
const call = async (method, p, body, c) => site.handle({ method, path: p, query: {}, body, cookie: c || '', owner: p === '/master/setup' });
const ck = r => { const m = /hd_s=([a-f0-9]+)/.exec(r.cookie || ''); return m ? m[0] : ''; };
const op = (c, name, a) => call('POST', '/op', { op: name, a }, c);
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
await call('POST', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }); const m = ck(await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }));
await call('POST', '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, m);
const h = await call('POST', '/master/hotelSave', { name: 'Sample Inn', ownerName: 'Sam Owner', ownerEmail: 'sam@example.com' }, m), o = ck(await call('POST', '/auth/reset', { token: /[?&]t=([a-f0-9]{64})/.exec(h.json.link)[1], password: 'sampassword1' }));
const rooms = async () => (await call('GET', '/state', null, o)).json.config.rooms, sells = async () => (await rooms()).map(r => r.no + ':' + (r.sell || 'both')).join(' ');
await op(o, 'configSave', { config: { types: [{ code: 'K', name: 'King', rate: 6000 }], rooms: ['105', '106', '107'].map(no => ({ no, type: 'K', floor: '1' })) } });
await t('every room starts as Both; OTA only and Walk-in only are kept, also when Setup > Rooms is saved without knowing them', async () => {
  assert.equal(await sells(), '105:both 106:both 107:both');
  assert.equal((await op(o, 'roomSell', { nos: ['105'], sell: 'ota' })).json.changed, 1); await op(o, 'roomSell', { nos: ['106'], sell: 'walkin' }); assert.equal(await sells(), '105:ota 106:walkin 107:both');
  const r = await op(o, 'configSave', { config: { rooms: (await rooms()).map(({ sell, ...x }) => x) } }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(await sells(), '105:ota 106:walkin 107:both');
  await op(o, 'roomSell', { nos: ['105', '106', '107'], sell: 'both' }); assert.equal(await sells(), '105:both 106:both 107:both');
});
await t('a wrong room or word changes nothing; the front desk may not', async () => {
  assert.equal((await op(o, 'roomSell', { nos: ['105', '999'], sell: 'ota' })).status, 404); assert.equal((await op(o, 'roomSell', { nos: ['105'], sell: 'x' })).status, 400); assert.equal((await op(o, 'roomSell', { nos: [], sell: 'ota' })).status, 400); assert.equal(await sells(), '105:both 106:both 107:both');
  const d = await call('POST', '/account/userSave', { email: 'desk@example.com', name: 'Dee', role: 'desk' }, o), dc = ck(await call('POST', '/auth/reset', { token: /[?&]t=([a-f0-9]{64})/.exec(d.json.link)[1], password: 'deskpassword1' })); assert.equal((await op(dc, 'roomSell', { nos: ['105'], sell: 'ota' })).status, 403);
});
export const count = n; console.log(n + ' room sell checks passed');
