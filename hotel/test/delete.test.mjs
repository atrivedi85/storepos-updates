// PROTECTED CODE (owner's rule, Dec 20 2026): these checks guard the DELETE button on Payments by Type and the master-only switch for it
// (payDelete). Do not delete, weaken or skip them without the owner's OK in so many words — see HANDOFF.md "Protected code".
// Hotel Desk: tests for DELETE on the Payments screen (Reports > Payments by Type), Dec 13 2026, and the master's per-hotel switch (Dec 20 2026).
// One action takes a stay out for good: the reservation, its charges, its taxes and every payment, so the guest is in no list or report
// and the money in the reports goes down. Owner / manager only, the confirmation number and a reason are asked for, and a guest still
// checked in cannot be deleted.
// The master can turn the DELETE button on or off per hotel from the master's Hotels page (Edit hotel), stored with the hotel in the
// directory: new hotels start OFF, a hotel made before the switch keeps it ON, only the master can change it, OFF hides the button in the
// screen and the server refuses deleteStay with a plain message, and nothing already saved is deleted.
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
let hotel, D, desk, masterTok, A, B, C, confA, confB, paid, linesA;
const K = () => site.coreOf(hotel);
const resOf = id => K().one('SELECT * FROM res WHERE id=?', id);
const lineN = id => K().one('SELECT COUNT(*) n FROM lines WHERE res=?', id).n;
const paylist = async () => (await get('/report?name=paytype&from=' + D + '&to=' + D)).list || [];
const total = async () => (await paylist()).reduce((s, r) => s + r.amount, 0);

await t('setup: a hotel, a guest who stayed and paid cash, and a second guest still in the room', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true });
  masterTok = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: masterTok });
  const r = await ok('/master/hotelSave', { name: 'Delete Inn', ownerName: 'Olive Owner', ownerEmail: 'olive@delete.com', template: 'ky55' }, { cookie: masterTok });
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
  const b = await okOp('resSave', { last: 'Keepsake', first: 'Kim', arrive: D, depart: addDays(D, 1), type: 'NK', room: '104', rate: 5000 }); B = b.id; confB = b.conf;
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

const SWITCH_MSG = 'Delete button in report and then payments by type (cash, Visa, MC, Amex...) is not turned on for this hotel. Ask Hotel Desk support.';
await t('the master\'s switch: a new hotel starts OFF, the owner cannot change it, and OFF refuses the DELETE with a plain message', async () => {
  const st0 = await get('/state');
  assert.equal(st0.masterFlags.payDelete, false, 'a new hotel starts with the DELETE button OFF');
  assert.equal(JSON.stringify((st0.config.rules || {}).modules || {}).includes('payDelete'), false, 'not in the hotel\'s own Setup > Features');
  // only the master can change the switch
  assert.equal((await call('POST', '/master/hotelSave', { id: hotel, name: 'Delete Inn', payDelete: true })).status, 403, 'an owner cannot change the master switch');
  assert.equal((await get('/state')).masterFlags.payDelete, false, 'still OFF after the owner tried');
  // the hotel's own Setup cannot change it either: the switch is not one of Setup > Features' fields
  const rs = await call('POST', '/op', { op: 'rulesSave', a: { page: 'modules', values: { payDelete: true } } });
  assert.equal(rs.status, 400, 'the hotel Setup has no such setting'); assert.match(rs.json.error, /Unknown setting "payDelete"/);
  assert.equal((await get('/state')).masterFlags.payDelete, false, 'the hotel Setup cannot turn the master switch on');
  // OFF: the server refuses the DELETE and nothing is deleted
  const r = await op('deleteStay', { res: A, confirm: confA, reason: 'test' });
  assert.equal(r.status, 403, 'OFF refuses deleteStay'); assert.equal(r.json.error, SWITCH_MSG);
  assert.ok(resOf(A), 'the stay is still there'); assert.equal(lineN(A), linesA, 'no folio line was deleted');
  // the Master key: only the master can make it or change it, and changing the switch needs it (owner's rule, Dec 20 2026)
  assert.equal((await call('POST', '/master/key', { new: 'owner-key-123' })).status, 403, 'an owner cannot make the Master key');
  assert.equal((await get('/state')).masterFlags.payDelete, false, 'still OFF');
  await ok('/master/key', { new: 'master-key-123' }, { cookie: masterTok, keep: true });
  assert.equal((await call('GET', '/master/hotels', null, { cookie: masterTok, keep: true })).json.mkSet, true, 'the Master key is made');
  // the Master key is stored hashed, never in plain words
  assert.equal(site.dirDb.prepare("SELECT data FROM d_users WHERE hotel=''").get().data.includes('master-key-123'), false, 'the Master key is not stored in plain words');
  // changing the switch without (or with the wrong) Master key is refused and changes nothing
  assert.equal((await call('POST', '/master/hotelSave', { id: hotel, name: 'Delete Inn', paidThrough: '', note: '', payDelete: true }, { cookie: masterTok, keep: true })).status, 403, 'the Master key is required');
  assert.equal((await call('POST', '/master/hotelSave', { id: hotel, name: 'Delete Inn', paidThrough: '', note: '', payDelete: true, mkey: 'wrong-key-123' }, { cookie: masterTok, keep: true })).status, 403, 'a wrong Master key is refused');
  assert.equal((await get('/state')).masterFlags.payDelete, false, 'still OFF');
  // the master turns it ON with the Master key
  await ok('/master/hotelSave', { id: hotel, name: 'Delete Inn', paidThrough: '', note: '', payDelete: true, mkey: 'master-key-123' }, { cookie: masterTok, keep: true });
  assert.equal((await get('/state')).masterFlags.payDelete, true, 'ON after the master turned it on with the Master key');
  const h = (await call('GET', '/master/hotels', null, { cookie: masterTok, keep: true })).json.hotels.find(x => x.id === hotel);
  assert.equal(h.payDelete, true, 'the master\'s hotel list carries the switch');
});

await t('a hotel made before the switch keeps the DELETE button ON', async () => {
  const row = site.dirDb.prepare('SELECT data FROM d_hotels WHERE id=?').get(hotel), old = JSON.parse(row.data), had = 'payDelete' in old;
  assert.equal(had, true, 'a new hotel stores the switch'); delete old.payDelete; site.dirDb.prepare('UPDATE d_hotels SET data=? WHERE id=?').run(JSON.stringify(old), hotel);
  assert.equal((await get('/state')).masterFlags.payDelete, true, 'no value = ON, so nothing changes for hotels that have it today');
});

await t('the screen hides the DELETE button while the switch is OFF and shows it again when ON', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), { createRequire } = await import('node:module');
  const { JSDOM } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
  const dom = new JSDOM('<!doctype html><body><div id="plOut"></div></body>', { runScripts: 'dangerously' }); const w = dom.window;
  w.eval(`var S = { masterFlags: { payDelete: true }, config: { codes: [] }, me: { role: 'owner' } };
    var boss = () => true; var payDeleteOn = () => !(S && S.masterFlags && S.masterFlags.payDelete === false);
    var $ = q => document.querySelector(q); var esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    var mm = n => (n / 100).toFixed(2); var dshort = d => d;`);
  const s = w.document.createElement('script'); s.textContent = fs.readFileSync(path.join(repo, 'hotel/app/paylist.js'), 'utf8'); w.document.body.appendChild(s);
  w.eval(`PL.rows = [{ id: 1, res: 1, guest: 'Sample, Gina', room: '102', conf: '10001', name: 'Cash', last4: '', what: 'Payment', amount: 1000, code: 'CA', type: 'CASH', user: 'Olive Owner', comment: '', state: 'live', bdate: '2026-12-20', at: 0, arrive: '2026-12-20', depart: '2026-12-21', status: 'out' }]; payDraw();`);
  const html = () => w.document.getElementById('plOut').innerHTML;
  assert.match(html(), /data-act="plDelete"/, 'ON: the DELETE button is drawn');
  w.eval('S.masterFlags.payDelete = false; payDraw();'); assert.doesNotMatch(html(), /data-act="plDelete"/, 'OFF: the DELETE button is hidden');
  w.eval('S.masterFlags.payDelete = true; payDraw();'); assert.match(html(), /data-act="plDelete"/, 'ON again: the button is back');
  const app = fs.readFileSync(path.join(repo, 'hotel/app/app.js'), 'utf8');
  assert.match(app, /id="mh_paydel"/, 'the master Edit hotel window has the switch');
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

await t('switching the switch OFF deletes nothing; switching it ON again lets the DELETE work', async () => {
  const nb = lineN(B), before = await paylist();
  // the master key is needed for the change; a switch change without it is refused and changes nothing
  assert.equal((await call('POST', '/master/hotelSave', { id: hotel, name: 'Delete Inn', paidThrough: '', note: '', payDelete: false }, { cookie: masterTok, keep: true })).status, 403, 'the Master key is needed to turn it off');
  await ok('/master/hotelSave', { id: hotel, name: 'Delete Inn', paidThrough: '', note: '', payDelete: false, mkey: 'master-key-123' }, { cookie: masterTok, keep: true });
  assert.equal((await get('/state')).masterFlags.payDelete, false, 'OFF for the hotel');
  const r = await op('deleteStay', { res: B, confirm: confB, reason: 'test OFF' });
  assert.equal(r.status, 403); assert.equal(r.json.error, SWITCH_MSG);
  assert.ok(resOf(B), 'guest B is still there'); assert.equal(lineN(B), nb, 'no folio line was deleted');
  assert.deepEqual((await paylist()).map(x => x.id), before.map(x => x.id), 'the report still shows the same payments');
  await ok('/master/hotelSave', { id: hotel, name: 'Delete Inn', paidThrough: '', note: '', payDelete: true, mkey: 'master-key-123' }, { cookie: masterTok, keep: true });
  assert.equal((await get('/state')).masterFlags.payDelete, true, 'ON again');
  await okOp('deleteStay', { res: B, confirm: confB, reason: 'switched on again' });
  assert.equal(resOf(B), null, 'with it ON the DELETE works as before');
});

console.log('\ndelete: ' + n + ' passed'); export const count = n;
