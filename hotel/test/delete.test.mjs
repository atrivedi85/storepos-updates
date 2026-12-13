// Hotel Desk: tests for DELETE on the Payments screen (Reports > Payments by Type), Dec 13 2026.
// One action takes a stay out for good: the reservation, its charges, its taxes and every payment, so the guest is in no list or report
// and the money in the reports goes down. Owner / manager only, the confirmation number and a reason are asked for, and a guest still
// checked in cannot be deleted.
// Runs by itself:  node --no-warnings hotel/test/delete.test.mjs "$PWD"      and also at the end of api.test.mjs.  Every name here is made up.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (r.cookie) { r.token = tokOf(r); if (!opt.keep) cookie = r.token; } return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt).then(r => r);
const okOp = async (name, a, opt) => { const r = await call('POST', '/op', { op: name, a }, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async (p, opt) => { const r = await call('GET', p, null, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let hotel, D, desk, A, B, C, confA, paid, linesA;
const K = () => site.coreOf(hotel);
const resOf = id => K().one('SELECT * FROM res WHERE id=?', id);
const lineN = id => K().one('SELECT COUNT(*) n FROM lines WHERE res=?', id).n;
const paylist = async () => (await get('/report?name=paytype&from=' + D + '&to=' + D)).list || [];
const total = async () => (await paylist()).reduce((s, r) => s + r.amount, 0);

await t('setup: a hotel, a guest who stayed and paid cash, and a second guest still in the room', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true });
  const master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Delete Inn', ownerName: 'Olive Owner', ownerEmail: 'olive@delete.com', template: 'ky55' }, { cookie: master });
  hotel = r.json.id; cookie = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'oliveowner123' }, { keep: true })).token;
  D = (await call('GET', '/state')).json.config.bdate;
  // guest A: a one-night stay, charged, paid in full in cash, checked out
  const a = await okOp('resSave', { last: 'Testworth', first: 'Tina', arrive: D, depart: addDays(D, 1), type: 'NK', room: '102', rate: 8000 }); A = a.id; confA = a.conf;
  await okOp('roomCond', { rooms: ['102'], cond: 'R' }); await okOp('checkIn', { id: A, dirtyOk: true });
  await okOp('post', { res: A, kind: 'charge', code: 'RM', amount: 8000 });
  paid = (await get('/folio?id=' + A)).balance; assert.equal(paid, 8819, 'room charge and the three taxes');
  await okOp('post', { res: A, kind: 'payment', code: 'CA', amount: paid });
  await okOp('checkOut', { id: A });
  linesA = lineN(A);   // the room charge, its three taxes and the payment
  // guest B: another guest, also paid, who must not be touched by A's delete
  B = (await okOp('resSave', { last: 'Keepsake', first: 'Kim', arrive: D, depart: addDays(D, 1), type: 'NK', room: '104', rate: 5000 })).id;
  await okOp('roomCond', { rooms: ['104'], cond: 'R' }); await okOp('checkIn', { id: B, dirtyOk: true });
  await okOp('post', { res: B, kind: 'charge', code: 'RM', amount: 5000 });
  await okOp('post', { res: B, kind: 'payment', code: 'CA', amount: (await get('/folio?id=' + B)).balance });
  await okOp('checkOut', { id: B });
  // guest C: still in the room
  C = (await okOp('resSave', { last: 'Stillhere', first: 'Sam', arrive: D, depart: addDays(D, 1), type: 'NK', room: '106', rate: 4000 })).id;
  await okOp('roomCond', { rooms: ['106'], cond: 'R' }); await okOp('checkIn', { id: C, dirtyOk: true });
  // a front-desk login, to prove the button is owner / manager only
  const u = await ok('/account/userSave', { email: 'desk@delete.com', name: 'Dee Desk', role: 'desk' });
  desk = (await ok('/auth/reset', { token: linkToken(u.json.link), password: 'deskpassword1' }, { keep: true })).token;
});

await t('the paid stay shows in Payments by Type', async () => {
  const L = await paylist();
  const row = L.find(x => x.res === A); assert.ok(row, 'guest A is listed'); assert.equal(row.amount, paid); assert.equal(row.state, 'live');
  assert.ok(L.find(x => x.res === B), 'guest B is listed too');
});

await t('DELETE is refused for the front desk, for the wrong confirmation number and with no reason', async () => {
  assert.equal((await op('deleteStay', { res: A, confirm: confA, reason: 'test' }, { cookie: desk })).status, 403, 'front desk cannot delete a stay');
  assert.equal((await op('deleteStay', { res: A, confirm: '99999', reason: 'test' })).status, 400, 'the confirmation number must match');
  assert.equal((await op('deleteStay', { res: A, confirm: confA, reason: '' })).status, 400, 'a reason is needed');
  assert.ok(resOf(A), 'nothing was deleted by the refusals'); assert.equal(lineN(A), linesA);
});

await t('a guest still checked in cannot be deleted', async () => {
  assert.equal((await op('deleteStay', { res: C, confirm: 'x', reason: 'test' })).status, 400, 'the guest must be checked out first');
  assert.ok(resOf(C), 'guest C is still there');
});

await t('DELETE takes the stay, its charges, its payment and the guest out for good', async () => {
  const before = await total(), out = await okOp('deleteStay', { res: A, confirm: confA, reason: 'entered for the wrong guest' });
  assert.equal(out.payments, paid); assert.equal(out.charges, 8000); assert.ok(out.taxes > 0);
  assert.equal(resOf(A), null, 'the reservation is gone'); assert.equal(lineN(A), 0, 'every folio line is gone');
  assert.equal(await total(), before - paid, 'the money in the report went down by the whole payment');
  assert.equal((await paylist()).some(x => x.res === A), false, 'the guest is not listed any more');
  assert.equal((await get('/state')).res.some(r => r.id === A), false, 'the stay is not in the hotel any more');
});

await t('the other guest keeps everything; the activity log says a stay was deleted', async () => {
  assert.ok(resOf(B), 'guest B is untouched'); assert.ok((await paylist()).find(x => x.res === B), 'and B is still in the report');
  assert.equal((await op('deleteStay', { res: A, confirm: confA, reason: 'again' })).status, 404, 'a deleted stay cannot be deleted twice');
  const log = K().rows("SELECT line FROM log WHERE line LIKE 'deleted stay%' ORDER BY id DESC LIMIT 1")[0];
  assert.ok(log && log.line.includes(confA) && log.line.includes('entered for the wrong guest'), 'the log keeps what was deleted and why');
});

console.log('\ndelete: ' + n + ' passed'); export const count = n;
