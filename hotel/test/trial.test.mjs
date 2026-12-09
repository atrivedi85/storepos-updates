// Free trial (Dec 2026): anyone starts their own hotel from the sign-in screen; 7 days later it is read-only until the master turns it on.
// node --no-warnings hotel/test/trial.test.mjs "$PWD"
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2]; const site = await makeSite(repo); const { addDays } = site;
const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = (method, p, body, cookie = '', opt = {}) => { const [pp, qs] = p.split('?'); return site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie, owner: !!opt.owner, ip: opt.ip }); };
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const setUntil = (id, ms) => { const r = site.dirDb.prepare('SELECT data FROM d_hotels WHERE id=?').get(id); const h = JSON.parse(r.data); h.trial.until = ms; site.dirDb.prepare('UPDATE d_hotels SET data=? WHERE id=?').run(JSON.stringify(h), id); };
let master, trial, hid;
const form = (o = {}) => ({ hotelName: 'Sunny Motel', name: 'Sam Sunny', email: 'sam@sunny.com', password: 'sunnypass12', password2: 'sunnypass12', rooms: '12', phone: '555-0100', tz: 'America/Chicago', ...o });

await t('master account and e-mail set up', async () => {
  const r = await call('POST', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, '', { owner: true }); master = tokOf(r);
  assert.equal((await call('POST', '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, master)).status, 200);
});
await t('trial form checks its boxes', async () => {
  assert.equal((await call('POST', '/auth/trial', form({ hotelName: '' }), '', { ip: '9.9.9.1' })).status, 400);
  assert.equal((await call('POST', '/auth/trial', form({ email: 'nope' }), '', { ip: '9.9.9.1' })).status, 400);
  assert.equal((await call('POST', '/auth/trial', form({ password: 'short', password2: 'short' }), '', { ip: '9.9.9.1' })).status, 400);
  assert.equal((await call('POST', '/auth/trial', form({ password2: 'different1' }), '', { ip: '9.9.9.1' })).status, 400);
});
await t('start a free trial: own hotel with the rooms asked for, signed in at once, master gets an e-mail', async () => {
  const before = site.mails.length;
  const r = await call('POST', '/auth/trial', form(), '', { ip: '9.9.9.1' }); assert.equal(r.status, 200, JSON.stringify(r.json)); trial = tokOf(r); hid = r.json.hotel; assert.ok(trial);
  const w = (await call('GET', '/auth/whoami', null, trial)).json; assert.equal(w.user.role, 'owner'); assert.equal(w.hotel.name, 'Sunny Motel'); assert.equal(w.hotel.trial.ended, false); assert.equal(w.hotel.trial.daysLeft, 7); assert.equal(w.hotel.contact, 'me@seller.com');
  const s = (await call('GET', '/state', null, trial)).json; assert.equal(s.config.rooms.length, 12); assert.equal(s.config.rooms[0].no, '101'); assert.equal(s.config.name, 'Sunny Motel');
  const m = site.mails.slice(before).find(x => x.to === 'me@seller.com'); assert.ok(m && /free trial/i.test(m.subject) && m.text.includes('sam@sunny.com'));
  assert.equal((await call('POST', '/auth/login', { email: 'sam@sunny.com', password: 'sunnypass12' })).status, 200);
});
await t('the same e-mail cannot start a second trial', async () => { assert.equal((await call('POST', '/auth/trial', form({ hotelName: 'Again' }), '', { ip: '9.9.9.2' })).status, 409); });
await t('during the trial everything works (book a guest)', async () => {
  const D = (await call('GET', '/state', null, trial)).json.config.bdate;
  const r = await call('POST', '/op', { op: 'resSave', a: { last: 'Guest', first: 'Gil', arrive: D, depart: addDays(D, 1), type: 'K', room: '101', rate: 9000 } }, trial); assert.equal(r.status, 200, JSON.stringify(r.json));
});
await t('master sees the trial in the hotel list', async () => {
  const h = (await call('GET', '/master/hotels', null, master)).json.hotels.find(x => x.id === hid); assert.equal(h.trial.ended, false); assert.equal(h.note, 'Free trial');
});
await t('after 7 days: read-only. Looking works, changes are refused with a clear message; the public booking page takes no bookings', async () => {
  setUntil(hid, Date.now() - 1000);
  const w = (await call('GET', '/auth/whoami', null, trial)).json; assert.equal(w.hotel.trial.ended, true); assert.equal(w.hotel.trial.daysLeft, 0);
  assert.equal((await call('GET', '/state', null, trial)).status, 200);
  const D = (await call('GET', '/state', null, trial)).json.config.bdate;
  const r = await call('POST', '/op', { op: 'resSave', a: { last: 'Late', arrive: D, depart: addDays(D, 1), type: 'K' } }, trial); assert.equal(r.status, 403); assert.equal(r.json.trialEnded, true); assert.match(r.json.error, /free trial has ended/);
  const slug = w.hotel.slug; const p = await site.pub('/hotel/book/' + slug + '/api/book', { method: 'POST', body: {} }); assert.equal(p.status, 403);
});
await t('the master can still change things inside the hotel (to help)', async () => {
  await call('POST', '/master/open', { id: hid }, master); const s = (await call('GET', '/state', null, master)).json; assert.equal(s.config.name, 'Sunny Motel');
  assert.notEqual((await call('POST', '/op', { op: 'roomCond', a: { rooms: ['101'], cond: 'C' } }, master)).status, 403);
  await call('POST', '/master/close', {}, master);
});
await t('master gives 3 more days: works again', async () => {
  const r = await call('POST', '/master/trialEnd', { id: hid, days: 3 }, master); assert.equal(r.status, 200); assert.equal(r.json.trial.ended, false); assert.equal(r.json.trial.daysLeft, 3);
  assert.equal((await call('POST', '/op', { op: 'roomCond', a: { rooms: ['102'], cond: 'C' } }, trial)).status, 200);
});
await t('master makes it a paid hotel: no trial any more, never read-only', async () => {
  const r = await call('POST', '/master/trialEnd', { id: hid }, master); assert.equal(r.status, 200); assert.equal(r.json.trial, null);
  const w = (await call('GET', '/auth/whoami', null, trial)).json; assert.equal(w.hotel.trial, null);
  assert.equal((await call('POST', '/master/trialEnd', { id: hid }, master)).status, 400);
  const h = (await call('GET', '/master/hotels', null, master)).json.hotels.find(x => x.id === hid); assert.equal(h.trial, null); assert.equal(h.note, 'Was a free trial');
});
await t('only the master can end or extend a trial', async () => { assert.equal((await call('POST', '/master/trialEnd', { id: hid, days: 30 }, trial)).status, 403); });
await t('at most 3 trials a day from one address', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await call('POST', '/auth/trial', form({ email: 'x' + i + '@spam.com' }), '', { ip: '7.7.7.7' })).status, 200);
  assert.equal((await call('POST', '/auth/trial', form({ email: 'x9@spam.com' }), '', { ip: '7.7.7.7' })).status, 429);
});
console.log(n + ' trial tests passed');
