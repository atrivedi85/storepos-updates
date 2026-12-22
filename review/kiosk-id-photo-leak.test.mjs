// BLOCKER: /kiosk/pic?kind=id leaks a guest's government ID photo to a support visitor on a private hotel.
//
// hotel-private-locks.md (table 1, GET routes) says: "/pcfile with kind id or aiid (guest ID picture): refused".
// hotel-private.js gate() special-cases ONLY `/pcfile`:
//     if (p === '/pcfile' && (req.query || {}).kind !== 'sig') throw err(403, NOT_IN_VISIT);
// But the Kiosk (self-check-in tablet) stores the SAME kind of guest ID photo in its own table (kioskci.idp) and
// serves it through a DIFFERENT route, /kiosk/pic?kind=id, which is in hotel-kiosk.js's VISIT_GET allow-list
// ('/kiosk/list', '/kiosk/pic' are both allowed for a support visit) and whose own handler explicitly lets
// `me.master` view the ID photo:
//     if (kind === 'id' && !(me.master || ID_VIEW_ROLES.includes(me.role))) throw err(403, ...)
// So a support visitor (the seller, granted a 1-hour visit) can read a waiting kiosk check-in's ID photo even
// though the equivalent /pcfile?kind=id route for the SAME guest, once checked in normally, is refused.
// This also means a guest who self-checks in at the kiosk has LESS ID-photo protection during a support visit
// than a guest who was checked in by the front desk, which is an inconsistency inside the private-hotel promise.
//
// Run:  node --no-warnings review/kiosk-id-photo-leak.test.mjs "$PWD"
import assert from 'node:assert/strict';
import { makeSite } from '../hotel/test/site.mjs';

const repo = process.argv[2] || process.cwd();
const site = await makeSite(repo, { privateByDefault: true });

const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (cookie, method, p, body, extra) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie, ...(extra || {}) }); return { ...r, token: tokOf(r) }; };
const post = (c, p, body, extra) => call(c, 'POST', p, body || {}, extra);
const get = (c, p) => call(c, 'GET', p, null);
const ok = async (c, p, body, extra) => { const r = await post(c, p, body, extra); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const okGet = async (c, p) => { const r = await get(c, p); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r.json; };
const op = (c, name, a) => post(c, '/op', { op: name, a: a || {} });
const okOp = async (c, name, a) => { const r = await op(c, name, a); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const lastLink = to => linkToken([...site.mails].reverse().find(m => m.to === to && /[?&]t=/.test(m.text)).text);

let M, O, H, D, slug;

console.log('setup: a private hotel, its owner, the kiosk turned on with a manager PIN');
await ok('', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true });
// (owner: true replays the Ledger-Desk-admin check the real website does via index.js x-hd-owner)
M = (await ok('', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' })).token;
await ok(M, '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' });
const r = await ok(M, '/master/hotelSave', { name: 'Harbor Inn', ownerName: 'Olive Owner', ownerEmail: 'olive@harbor.example', template: 'ky55' });
H = r.json.id;
O = (await ok('', '/auth/reset', { token: lastLink('olive@harbor.example'), password: 'oliveowner123' })).token;
slug = (await okGet(O, '/auth/whoami')).hotel.slug;
D = (await okGet(O, '/state')).config.bdate;
await ok(O, '/account/privacyAck');
await okOp(O, 'pinSet', { pin: '4321' });
await okOp(O, 'kioskSet', { settings: { on: true, photo: 'required', scan: 'off', pay: 'off' } });

console.log('a guest reserves, then self-checks-in at the kiosk and uploads an ID photo');
const resv = await okOp(O, 'resSave', { last: 'Secretguest', first: 'Gail', arrive: D, depart: site.addDays(D, 1), type: 'NK', room: '102', rate: 8000 });
const SID_JPG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(900, 3)]).toString('base64');
const kiosk = await okOp(O, 'kioskStart', {});
const fnd = await site.pub('/hotel/book/' + slug + '/api/kiosk', { method: 'POST', body: { token: kiosk.token, act: 'find', key: resv.conf, last: 'Secretguest' } });
assert.equal(fnd.status, 200, JSON.stringify(fnd.json));
const sid = fnd.json.sid;
const photoRes = await site.pub('/hotel/book/' + slug + '/api/kiosk', { method: 'POST', body: { token: kiosk.token, sid, act: 'photo', image: SID_JPG } });
assert.equal(photoRes.status, 200, JSON.stringify(photoRes.json));
const PNG_SIG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG'), Buffer.alloc(900, 7)]).toString('base64');
const signRes = await site.pub('/hotel/book/' + slug + '/api/kiosk', { method: 'POST', body: { token: kiosk.token, sid, act: 'sign', agree: true, signature: PNG_SIG } });
assert.equal(signRes.status, 200, JSON.stringify(signRes.json));
const finishRes = await site.pub('/hotel/book/' + slug + '/api/kiosk', { method: 'POST', body: { token: kiosk.token, sid, act: 'finish' } });
assert.equal(finishRes.status, 200, JSON.stringify(finishRes.json));

console.log('the owner lets support in for 1 hour (as in the real flow)');
await ok(O, '/account/supportOpen', { hours: 1 });
await ok(M, '/master/open', { id: H });

console.log('CONFIRM the equivalent /pcfile?kind=id route is refused for the support visitor, as documented');
const pcfile = await get(M, '/pcfile?id=' + resv.id + '&kind=id');
assert.equal(pcfile.status, 403, 'expected /pcfile kind=id to be refused for a support visit, got ' + pcfile.status);
console.log('  ok: /pcfile?kind=id -> 403 (matches hotel-private-locks.md)');

console.log('EXPLOIT: /kiosk/pic?kind=id is NOT refused: the support visitor reads the guest\'s ID photo');
const waiting = await okGet(M, '/kiosk/list');
assert.ok(Array.isArray(waiting.list) && waiting.list.length >= 1, 'the waiting kiosk check-in is visible to support (also undocumented, but at least listed as allowed)');
const w0 = waiting.list[0];
const pic = await get(M, '/kiosk/pic?id=' + w0.id + '&kind=id');
assert.equal(pic.status, 200, 'expected this to be refused too, but got ' + pic.status + ' ' + JSON.stringify(pic.json));
assert.equal(pic.json.dataUrl, SID_JPG, 'the master received the guest\'s actual ID photo');
console.log('  LEAK CONFIRMED: master (support, no special ID-view role needed because me.master short-circuits the check) received the ID photo:');
console.log('    dataUrl length ' + pic.json.dataUrl.length + ', matches upload: ' + (pic.json.dataUrl === SID_JPG));

console.log('\nBLOCKER CONFIRMED: hotel-kiosk.js /kiosk/pic?kind=id leaks guest ID photos to a support visitor.');
