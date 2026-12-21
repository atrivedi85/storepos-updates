// Hotel Desk: the "Deleted hotels" bin (owner's request, Dec 20 2026).
// "Delete this hotel" only MOVES a hotel to the bin for 180 days: nothing of its data is erased, everybody at it is signed out, nobody can open it or
// sign in to it, and it is left out of every list and every timer. Restore brings it back exactly as it was; Erase now needs the Master key and the
// hotel's name; after 180 days the timer erases it for good (never before).
// Runs by itself:  node --no-warnings hotel/test/bin.test.mjs "$PWD"      and also at the end of api.test.mjs.  Every name here is made up.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
let cookie = '';
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (r.cookie) { r.token = tokOf(r); if (!opt.keep) cookie = r.token; } return r; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const okOp = async (name, a, opt) => { const r = await call('POST', '/op', { op: name, a }, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const internal = (method, path, query, body) => site.dir.handle({ method, path, query: query || {}, body, internal: true, cookie: '', origin: 'http://localhost:8791' });
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const TZ = 'America/New_York';
const at = (date, time) => { const f = ms => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms).replace(', ', ' ').replace(/ 24:/, ' 00:');
  for (let ms = Date.parse(date + 'T00:00:00Z') - 12 * 36e5; ms < Date.parse(date + 'T00:00:00Z') + 36 * 36e5; ms += 6e4 * 15) if (f(ms) === date + ' ' + time) return ms; throw new Error('no time ' + date + ' ' + time); };
const DAY = 864e5, realNow = Date.now.bind(Date); let shift = 0; Date.now = () => realNow() + shift;   // the tests pretend that days pass

let binInn, otherInn, ownerTok, deskTok, sharedTok, masterTok, ownerOther, D, guest, shared, confirmName = 'Bin Inn';
const K = id => site.coreOf(id);
const dirHotel = id => { const r = site.dirDb.prepare('SELECT data FROM d_hotels WHERE id=?').get(id); return r ? JSON.parse(r.data) : null; };
const userRow = email => { const r = site.dirDb.prepare('SELECT data FROM d_users WHERE email=?').get(email); return r ? JSON.parse(r.data) : null; };
const logs = () => site.dirDb.prepare('SELECT line FROM d_log').all().map(x => x.line);
const list = async () => (await call('GET', '/master/hotels', null, { cookie: masterTok, keep: true })).json.hotels;
const bin = async () => (await call('GET', '/master/bin', null, { cookie: masterTok, keep: true })).json;
const login = (email, password) => call('POST', '/auth/login', { email, password }, { keep: true });
const MKEY = 'master-key-123';

await t('setup: two hotels, an owner with a guest, a front desk login, a login shared into the other hotel, a Channex connection', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true });
  masterTok = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: masterTok });
  await ok('/master/key', { new: MKEY }, { cookie: masterTok, keep: true });
  let r = await ok('/master/hotelSave', { name: 'Bin Inn', ownerName: 'Olive Owner', ownerEmail: 'olive@bin.com', template: 'ky55' }, { cookie: masterTok, keep: true }); binInn = r.json.id;
  ownerTok = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'oliveowner123' }, { keep: true })).token;
  r = await ok('/master/hotelSave', { name: 'Other Inn', ownerName: 'Otto Owner', ownerEmail: 'otto@other.com', template: 'ky55' }, { cookie: masterTok, keep: true }); otherInn = r.json.id;
  ownerOther = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'ottoowner1234' }, { keep: true })).token;
  r = await ok('/account/userSave', { email: 'desk@bin.com', name: 'Dee Desk', role: 'desk' }, { cookie: ownerTok, keep: true });
  deskTok = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'deskpassword1' }, { keep: true })).token;
  // a login whose home is Bin Inn but who may also open Other Inn (Otto owns it and shares nobody; the master gives the access)
  r = await ok('/account/userSave', { email: 'sam@bin.com', name: 'Sam Shared', role: 'manager' }, { cookie: ownerTok, keep: true });
  sharedTok = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'sampassword12' }, { keep: true })).token;
  await ok('/master/open', { id: binInn }, { cookie: masterTok, keep: true });
  await ok('/account/userSave', { email: 'sam@bin.com', name: 'Sam Shared', role: 'manager', access: [otherInn] }, { cookie: masterTok, keep: true }); await ok('/master/close', {}, { cookie: masterTok, keep: true });
  assert.deepEqual(userRow('sam@bin.com').access, [otherInn], 'Sam may open Other Inn too');
  D = (await call('GET', '/state', null, { cookie: ownerTok, keep: true })).json.config.bdate;
  guest = (await okOp('resSave', { last: 'Binsworth', first: 'Bea', arrive: D, depart: addDays(D, 2), type: 'NK', room: '102', rate: 8000 }, { cookie: ownerTok, keep: true })).id;
  assert.equal((await internal('POST', '/internal/channex/set', {}, { hotel: binInn, propertyId: 'prop-bin', on: true })).status, 200);
  assert.equal((await internal('GET', '/internal/channex/route', { property: 'prop-bin' })).json.hotel, binInn, 'Channex sends this property to Bin Inn');
});

let binned;
await t('Delete this hotel: only the master, only with the name typed exactly; it is MOVED to the bin and all of its data is still there', async () => {
  assert.equal((await call('POST', '/master/hotelDelete', { id: binInn, confirm: 'bin inn' }, { cookie: masterTok, keep: true })).status, 400, 'the name must match exactly');
  assert.equal((await call('POST', '/master/hotelDelete', { id: binInn, confirm: 'Bin Inn' }, { cookie: ownerTok, keep: true })).status, 403, 'an owner cannot');
  assert.ok(dirHotel(binInn) && !dirHotel(binInn).deleted, 'nothing happened yet');
  const d = await ok('/master/hotelDelete', { id: binInn, confirm: 'Bin Inn' }, { cookie: masterTok, keep: true }); binned = Date.now();
  assert.equal(d.json.name, 'Bin Inn'); assert.equal(d.json.wipe, undefined, 'its own data is NOT wiped');
  const h = dirHotel(binInn); assert.ok(h, 'the hotel record is kept'); assert.equal(h.status, 'deleted'); assert.equal(h.deleted.by, 'Seller'); assert.ok(Math.abs(h.deleted.at - binned) < 5000);
  // the hotel's own data is untouched
  assert.ok(K(binInn).one('SELECT * FROM res WHERE id=?', guest), 'the guest is still there'); assert.equal(K(binInn).cfg().name, 'Bin Inn');
  // the logins are kept too (their only hotel is in the bin, so they are blocked, not deleted)
  for (const e of ['olive@bin.com', 'desk@bin.com']) { const u = userRow(e); assert.ok(u && u.hash && u.salt, e + ' is kept with its password hash'); assert.equal(u.hotel, binInn); }
  assert.ok(logs().some(l => /moved hotel Bin Inn .* to Deleted hotels/.test(l)), 'a log line was written');
});

await t('a binned hotel cannot be opened or signed in to: everyone is signed out, "This hotel is turned off", no reset link, the master cannot open it', async () => {
  for (const c of [ownerTok, deskTok]) assert.equal((await call('GET', '/state', null, { cookie: c, keep: true })).status, 401, 'signed out at once');
  for (const [e, p] of [['olive@bin.com', 'oliveowner123'], ['desk@bin.com', 'deskpassword1']]) { const l = await login(e, p); assert.equal(l.status, 403, e); assert.match(l.json.error, /This hotel is turned off/); assert.equal(l.token, undefined, 'no session'); }
  await ok('/auth/forgot', { email: 'olive@bin.com' }, { cookie: '', keep: true });
  const m = site.mails.filter(x => /olive@bin.com/.test(x.to)).at(-1); if (m && /[?&]t=[a-f0-9]{64}/.test(m.text || '')) assert.equal((await call('POST', '/auth/reset', { token: linkToken(m.text), password: 'sneakyback1' }, { keep: true })).status, 403, 'a reset link does not sign in');
  assert.equal((await call('POST', '/master/open', { id: binInn }, { cookie: masterTok, keep: true })).status, 409, 'the master cannot open it either');
  assert.equal((await call('POST', '/master/status', { id: binInn, status: 'active' }, { cookie: masterTok, keep: true })).status, 409, 'Turn on cannot bring it back by the side door');
  assert.equal((await call('POST', '/master/hotelSave', { id: binInn, name: 'Bin Inn', note: 'x' }, { cookie: masterTok, keep: true })).status, 409);
  assert.equal((await call('POST', '/master/ownerInvite', { id: binInn }, { cookie: masterTok, keep: true })).status, 404);
  assert.equal((await call('POST', '/master/hotelDelete', { id: binInn, confirm: 'Bin Inn' }, { cookie: masterTok, keep: true })).status, 404, 'it cannot be deleted twice');
});

await t('a login that can also open another hotel goes there; nobody sees the binned hotel in any list, the owner view, the AI access list or the timer list', async () => {
  const l = await login('sam@bin.com', 'sampassword12'); assert.equal(l.status, 200, 'Sam can still work in Other Inn'); const w = (await call('GET', '/auth/whoami', null, { cookie: l.token, keep: true })).json;
  assert.equal(w.hotel.name, 'Other Inn'); assert.ok(!JSON.stringify(w).includes('Bin Inn'), 'no sign of the binned hotel');
  assert.ok(!(await list()).some(h => h.id === binInn), 'not in the master\'s Hotels list');
  const own = await call('GET', '/auth/overview', null, { cookie: masterTok, keep: true }); assert.ok(!own.json || !JSON.stringify(own.json).includes(binInn), 'not in the owner view');
  const ov = (await call('GET', '/overview', null, { cookie: masterTok, keep: true })); assert.ok(!JSON.stringify(ov.json).includes('Bin Inn'), 'not in the Owner view numbers');
  const acc = j => JSON.stringify(j.json.hotels.map(h => h.id));   // what TrivediAI (cloud/src/ai-apps.js) reads: only hotels with status 'active'
  const mine = await internal('GET', '/internal/access', { email: 'olive@bin.com' }); assert.ok(!mine.json.hotels.some(h => h.id === binInn && h.status === 'active'), 'the owner has no active hotel for the AI');
  const mst = await internal('GET', '/internal/access', { email: 'me@seller.com' }); assert.ok(!acc(mst).includes(binInn), 'the master\'s list leaves it out');
  const sam = await internal('GET', '/internal/access', { email: 'sam@bin.com' }); assert.deepEqual(sam.json.hotels.map(h => h.id), [otherInn]);
  assert.ok(!(await internal('GET', '/internal/hotels')).json.hotels.some(h => h.id === binInn), 'not in the timer list (night audit, Channex, notifications, Back Office picks, AI training)');
  assert.ok((await internal('GET', '/internal/hotels')).json.hotels.some(h => h.id === otherInn), 'other hotels stay');
  assert.equal((await internal('GET', '/internal/lookup', { id: binInn })).json.hotel.status, 'deleted', 'the public booking page and calendar links see a hotel that is not switched on');
  assert.equal((await site.pub('/hotel/book/' + dirHotel(binInn).slug)).status, 404, 'no booking page');
  assert.equal((await internal('GET', '/internal/channex/route', { property: 'prop-bin' })).json.hotel, '', 'Channex bookings and messages for it go nowhere');
  assert.equal(dirHotel(binInn).ownerEmail, 'olive@bin.com');
  // the login record was changed only for the promoted login, and the original is saved in the bin record (never in a list)
  assert.equal(userRow('sam@bin.com').hotel, otherInn);
  assert.ok(!JSON.stringify((await bin()).list).includes('hash'), 'no password data in the Deleted hotels list');
});

await t('the timers do nothing for a binned hotel (no automatic night audit, no calendar / Channex work)', async () => {
  const b0 = K(binInn).cfg().bdate, c0 = K(otherInn).cfg().bdate; assert.equal(b0, c0, 'both hotels are on the same business day');
  await site.cron(at(addDays(c0, 1), '06:00'), TZ);
  assert.equal(K(otherInn).cfg().bdate, addDays(c0, 1), 'the other hotel\'s automatic night audit ran');
  assert.equal(K(binInn).cfg().bdate, b0, 'the binned hotel\'s did not');
});

await t('the Deleted hotels list: name, deleted on, deleted by, "erased for good on" = 180 days later; only the master sees it', async () => {
  assert.equal((await call('GET', '/master/bin', null, { cookie: ownerOther, keep: true })).status, 403);
  const b = await bin(); assert.equal(b.days, 180); assert.equal(b.list.length, 1); const x = b.list[0];
  assert.equal(x.name, 'Bin Inn'); assert.equal(x.deletedBy, 'Seller'); assert.equal(x.eraseOn - x.deletedAt, 180 * DAY); assert.ok(x.users >= 3);
});

await t('Restore: the hotel comes back exactly as it was, with its data, logins, passwords, access and Channex connection; a log line is written', async () => {
  assert.equal((await call('POST', '/master/binRestore', { id: binInn }, { cookie: ownerOther, keep: true })).status, 403, 'only the master');
  assert.equal((await call('POST', '/master/binRestore', { id: otherInn }, { cookie: masterTok, keep: true })).status, 404, 'a hotel that is not in the bin');
  await ok('/master/binRestore', { id: binInn }, { cookie: masterTok, keep: true });
  const h = dirHotel(binInn); assert.equal(h.status, 'active'); assert.equal(h.deleted, undefined);
  assert.equal((await bin()).list.length, 0); assert.ok((await list()).some(x => x.id === binInn));
  const l = await login('olive@bin.com', 'oliveowner123'); assert.equal(l.status, 200, 'the old password works again'); ownerTok = l.token;
  const s = (await call('GET', '/state', null, { cookie: ownerTok, keep: true })).json; assert.equal(s.config.name, 'Bin Inn'); assert.ok(s.res.some(r => r.id === guest), 'the guest is still in the hotel');
  assert.equal((await login('desk@bin.com', 'deskpassword1')).status, 200);
  const sam = userRow('sam@bin.com'); assert.equal(sam.hotel, binInn, 'Sam\'s home is back'); assert.deepEqual(sam.access, [otherInn], 'and so is his access to Other Inn');
  assert.equal((await login('sam@bin.com', 'sampassword12')).status, 200);
  assert.equal((await internal('GET', '/internal/channex/route', { property: 'prop-bin' })).json.hotel, binInn, 'Channex is connected again');
  assert.ok((await internal('GET', '/internal/hotels')).json.hotels.some(x => x.id === binInn), 'the timers run for it again');
  assert.equal((await internal('GET', '/internal/lookup', { id: binInn })).json.hotel.status, 'active');
  assert.ok(logs().some(x => /restored hotel Bin Inn .* from Deleted hotels/.test(x)), 'a log line was written');
});

await t('a hotel that was turned off with the kill switch is still turned off after Delete and Restore', async () => {
  await ok('/master/status', { id: otherInn, status: 'off' }, { cookie: masterTok, keep: true });
  await ok('/master/hotelDelete', { id: otherInn, confirm: 'Other Inn' }, { cookie: masterTok, keep: true });
  await ok('/master/binRestore', { id: otherInn }, { cookie: masterTok, keep: true });
  assert.equal(dirHotel(otherInn).status, 'off'); await ok('/master/status', { id: otherInn, status: 'active' }, { cookie: masterTok, keep: true });
  const lo = await login('otto@other.com', 'ottoowner1234'); assert.equal(lo.status, 200); ownerOther = lo.token;
});

await t('Erase now: only the master, needs the Master key AND the hotel\'s name; then the old full wipe', async () => {
  await ok('/master/hotelDelete', { id: binInn, confirm: 'Bin Inn' }, { cookie: masterTok, keep: true });
  const erase = (body, cookie) => call('POST', '/master/binErase', { id: binInn, ...body }, { cookie: cookie ?? masterTok, keep: true });
  assert.equal((await erase({ confirm: 'Bin Inn', mkey: MKEY }, ownerOther)).status, 403, 'an owner cannot');
  assert.equal((await erase({ confirm: 'Bin Inn' })).status, 403, 'no Master key: refused'); assert.equal((await erase({ confirm: 'Bin Inn', mkey: 'wrong-key-999' })).status, 403, 'wrong Master key: refused');
  assert.equal((await erase({ confirm: 'bin', mkey: MKEY })).status, 400, 'right key but the wrong name: refused');
  assert.equal((await erase({ mkey: MKEY })).status, 400, 'no name: refused');
  assert.ok(dirHotel(binInn) && K(binInn).one('SELECT * FROM res WHERE id=?', guest), 'nothing was erased by the refused tries');
  assert.equal((await call('POST', '/master/binErase', { id: otherInn, confirm: 'Other Inn', mkey: MKEY }, { cookie: masterTok, keep: true })).status, 404, 'a hotel that is not in the bin cannot be erased');
  const e = await erase({ confirm: 'Bin Inn', mkey: MKEY }); assert.equal(e.json.wipe, binInn, 'the server asks hotel.js to wipe the hotel\'s own data');
  assert.equal(dirHotel(binInn), null, 'the hotel record is gone'); assert.equal(userRow('olive@bin.com'), null, 'its logins are gone'); assert.equal(userRow('desk@bin.com'), null);
  assert.equal(userRow('sam@bin.com').hotel, otherInn, 'a login that can open another hotel keeps working there'); assert.equal((await bin()).list.length, 0);
  assert.ok(logs().some(x => /erased hotel Bin Inn .* for good \(Erase now\)/.test(x)));
});

await t('automatic erase: at 181 days the hotel is erased for good, at 179 days it is NOT; the data waits until then', async () => {
  let r = await ok('/master/hotelSave', { name: 'Old Inn', ownerName: 'Ola Owner', ownerEmail: 'ola@old.com', template: 'ky55' }, { cookie: masterTok, keep: true }); const old = r.json.id;
  await ok('/auth/reset', { token: linkToken(r.json.link), password: 'olaowner12345' }, { keep: true });
  r = await ok('/master/hotelSave', { name: 'Young Inn', ownerName: 'Yan Owner', ownerEmail: 'yan@young.com', template: 'ky55' }, { cookie: masterTok, keep: true }); const young = r.json.id;
  await ok('/master/hotelDelete', { id: old, confirm: 'Old Inn' }, { cookie: masterTok, keep: true });
  shift += 100 * DAY; await ok('/master/hotelDelete', { id: young, confirm: 'Young Inn' }, { cookie: masterTok, keep: true });   // 100 days later
  assert.ok(site.hotels.has(old) || K(old), 'its data object exists');
  shift += 79 * DAY - 1000;   // Old Inn: 179 days, Young Inn: 79 days
  assert.deepEqual(await site.sweep(), [], 'at 179 days nothing is erased'); assert.ok(dirHotel(old) && site.hotels.has(old));
  assert.equal((await bin()).list.length, 2);
  shift += 2 * DAY;   // Old Inn: 181 days, Young Inn: 81 days
  assert.deepEqual(await site.sweep(), [old], 'at 181 days the old one is erased and the young one is not');
  assert.equal(dirHotel(old), null); assert.ok(!site.hotels.has(old), 'its own stored data was wiped'); assert.equal(userRow('ola@old.com'), null);
  assert.ok(dirHotel(young) && dirHotel(young).status === 'deleted', 'the younger one waits'); assert.ok(logs().some(x => /erased hotel Old Inn .* for good: 180 days in Deleted hotels/.test(x)), 'a log line was written');
  assert.deepEqual(await site.sweep(), [], 'a second sweep finds nothing');
  shift += 100 * DAY; assert.deepEqual(await site.sweep(), [young], 'the younger one goes once it is past 180 days too');
});

Date.now = realNow;
console.log('\nbin: ' + n + ' passed'); export const count = n;
