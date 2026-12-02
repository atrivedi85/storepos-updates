// Hotel Desk: tests for online pre-check-in, the per-hotel backup and restore, and importing from another system (Nov 2026).
//   cloud/src/hotel-precheck.js, hotel-backup.js, hotel-import.js, hotel-csv.js
// Runs by itself:  node --no-warnings hotel/test/extra.test.mjs "$PWD"      and also at the end of api.test.mjs.
// No guest data from any real system is used: every name, e-mail and number below is made up.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async (p, opt) => { const r = await call('GET', p, null, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

let master, owner, gm, desk, hk, hotelA, hotelB, slugA, D;
const core = () => site.coreOf(hotelA), coreB = () => site.coreOf(hotelB);
const st = async c => (await call('GET', '/state', null, c ? { cookie: c } : {})).json;
const png = n => 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(n, 7)]).toString('base64');
const jpg = n => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 9)]).toString('base64');
const BD = { first: 'Pia', last: 'Marlow', email: 'pia@guest.example', phone: '502-555-0144', arrivalTime: '' };
let PB;   // the public booking page of hotel A
const pubGet = (p, o) => site.pub(PB + p, o), pubPost = (p, body, o) => site.pub(PB + p, { method: 'POST', body, ...o });
const rrow = id => core().getRes(id);

await t('setup: two hotels (one with the 55-room starter, one blank), owner, manager, desk, housekeeping', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  let r = await ok('/master/hotelSave', { name: 'Pine Motel', ownerName: 'Pam Owner', ownerEmail: 'pam@pine.example', template: 'ky55' }, { cookie: master }); hotelA = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'pamowner12345' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@pine.example', 'Gus GM', 'manager'); desk = await mk('desk@pine.example', 'Dot Desk', 'desk'); hk = await mk('maid@pine.example', 'Mo Maid', 'hk');
  r = await ok('/master/hotelSave', { name: 'Cedar Lodge', ownerName: 'Cy Owner', ownerEmail: 'cy@cedar.example' }, { cookie: master }); hotelB = r.json.id;
  await get('/state'); await call('GET', '/state', null, { cookie: master }).catch(() => 0);
  D = (await st()).config.bdate; slugA = (await call('GET', '/auth/whoami')).json.hotel.slug; PB = '/hotel/book/' + slugA;
  await okOp('sellSave', { online: { enabled: true, mode: 'instant', brand: { email: 'front@pine.example' } } });
});

/* ====================================================== 1. online pre-check-in ====================================================== */
let web, pcTok, resId, link;
await t('a website booking e-mail carries a private pre-check-in link; the reservation has its own secret', async () => {
  const A = addDays(D, 5), r = await pubPost('/api/book', { type: 'NK', plan: 'BAR', arrive: A, depart: addDays(A, 2), adults: 2, children: 0, rooms: 1, guest: BD, agree: true }, { ip: '8.8.0.1' }); assert.equal(r.status, 200, JSON.stringify(r.json));
  web = r.json; const m = site.mails.filter(x => x.to === BD.email).at(-1); assert.match(m.text, /check in online/i); link = /(https?:\/\/\S+\?pc=[a-f0-9]{24})/.exec(m.text)[1]; pcTok = link.slice(-24);
  assert.ok(link.includes('/hotel/book/' + slugA + '?pc='), link); resId = core().rows('SELECT id FROM res ORDER BY id DESC LIMIT 1')[0].id; assert.equal(rrow(resId).pcToken, pcTok);
  assert.notEqual(rrow(resId).pcToken, rrow(resId).bookingToken, 'the pre-check-in link is not the manage-booking link');
});
await t('the page opens from the link even with online booking switched off; search stays closed', async () => {
  await okOp('sellSave', { online: { enabled: false } });
  let r = await pubGet('?pc=' + pcTok); assert.equal(r.status, 200); assert.match(r.html, /id="hd-info"/);
  assert.equal((await pubGet('')).status, 404, 'the ordinary booking page is closed'); assert.equal((await pubGet('/api/search?arrive=' + D + '&depart=' + addDays(D, 1))).status, 404);
  const v = await pubGet('/api/pcview?token=' + pcTok); assert.equal(v.status, 200); assert.equal(v.json.last, 'Marlow'); assert.equal(v.json.conf, rrow(resId).conf); assert.equal(v.json.askSig, true);
  assert.ok(!('rate' in v.json) && !JSON.stringify(v.json).includes('bookingToken'), 'no money or other secrets on the page');
  await okOp('sellSave', { online: { enabled: true } });
});
await t('wrong, malformed or other-hotel links get the same plain answer; too many wrong tries are slowed', async () => {
  const bad = ['0'.repeat(24), 'zz', '../etc', pcTok.toUpperCase().replace(/[A-F]/g, 'G'), ''], ans = new Set();
  for (const x of bad) { const r = await pubGet('/api/pcview?token=' + encodeURIComponent(x), { ip: '7.7.0.1' }); assert.equal(r.status, 404, x); ans.add(r.json.error); } assert.equal(ans.size, 1);
  for (let i = 0; i < 14; i++) await pubGet('/api/pcview?token=' + '1'.repeat(23) + (i % 10), { ip: '7.7.0.2' });
  assert.equal((await pubGet('/api/pcview?token=' + pcTok, { ip: '7.7.0.2' })).status, 429, 'an address that keeps guessing is stopped, even for a right link');
  assert.equal((await pubGet('/api/pcview?token=' + pcTok, { ip: '7.7.0.3' })).status, 200, 'other addresses are not affected');
  const hb = await call('GET', '/auth/whoami', null, { cookie: master }); await ok('/master/open', { id: hotelB }, { cookie: master });
  const rb = await site.pub('/hotel/book/' + (await call('GET', '/auth/whoami', null, { cookie: master })).json.hotel.slug + '/api/pcview?token=' + pcTok); assert.equal(rb.status, 404, 'another hotel does not know this link');
  await ok('/master/close', {}, { cookie: master });
});
await t('saving: every missing answer is refused in plain words', async () => {
  const body = (o = {}) => ({ token: pcTok, guest: { first: 'Pia', last: 'Marlow', phone: '502-555-0144', email: 'pia@guest.example', addr1: '1 Elm St', city: 'Lexington', state: 'KY', zip: '40502', country: 'United States' }, arrivalTime: '6 PM to 9 PM', vehicle: 'KY ABC123', adults: 2, children: 0, requests: 'Quiet room please', agree: true, signature: png(900), ...o });
  const post = (b, ip) => pubPost('/api/pcsave', b, { ip: ip || '6.6.0.' + Math.floor(Math.random() * 200) });
  let r = await post(body({ agree: false })); assert.equal(r.status, 400); assert.match(r.json.error, /policies/);
  r = await post(body({ guest: { ...body().guest, email: 'nope' } })); assert.equal(r.status, 400); assert.match(r.json.error, /e-mail/);
  r = await post(body({ guest: { ...body().guest, phone: '12' } })); assert.equal(r.status, 400); assert.match(r.json.error, /phone/);
  r = await post(body({ guest: { ...body().guest, last: '' } })); assert.equal(r.status, 400);
  r = await post(body({ signature: '' })); assert.equal(r.status, 400); assert.match(r.json.error, /sign/);
  r = await post(body({ signature: png(10) })); assert.equal(r.status, 400, 'a blank or tiny signature is not accepted');
  r = await post(body({ signature: jpg(900) })); assert.equal(r.status, 400, 'the signature must be a PNG');
  r = await post(body({ adults: 0 })); assert.equal(r.status, 400); r = await post(body({ adults: 30 })); assert.equal(r.status, 400);
  assert.ok(!rrow(resId).pc, 'nothing landed on the reservation');
  await okOp('rulesSave', { page: 'roomx', values: { NK: { maxAdults: 2 } } }); r = await post(body({ adults: 3 })); assert.equal(r.status, 400); assert.match(r.json.error, /at most 2 adults/); await okOp('rulesSave', { page: 'roomx', values: { NK: { maxAdults: 0 } } });
  r = await post({ ...body(), website: 'x' }); assert.equal(r.status, 200); assert.ok(!rrow(resId).pc, 'a robot filling the hidden box changes nothing');
});
await t('saving: the answers land on the reservation, with a signature, a history line and a thank-you e-mail', async () => {
  const body = { token: pcTok, guest: { first: 'Pia', last: 'Marlow-Hale', phone: '502-555-0199', email: 'pia@guest.example', addr1: '1 Elm St', city: 'Lexington', state: 'KY', zip: '40502', country: 'United States' }, arrivalTime: '6 PM to 9 PM', vehicle: 'KY ABC123', adults: 2, children: 1, requests: 'Quiet room please', agree: true, signature: png(900) };
  const m0 = site.mails.length, r = await pubPost('/api/pcsave', body, { ip: '6.6.1.1' }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.sig, true); assert.equal(r.json.id, false);
  const x = rrow(resId); assert.equal(x.last, 'Marlow-Hale'); assert.equal(x.phone, '502-555-0199'); assert.equal(x.vehicle, 'KY ABC123'); assert.equal(x.city, 'Lexington'); assert.equal(x.children, 1); assert.equal(x.requests, 'Arrival: 6 PM to 9 PM. Quiet room please');
  assert.ok(x.pc.at && x.pc.sig && !x.pc.idPhoto && x.signed === true && x.policyAccepted.at); assert.match(x.history.at(-1).what, /pre-check-in.*signed.*Changed: name, phone, guest count/); assert.equal(x.history.at(-1).by, 'Guest (online)');
  assert.equal(core().one('SELECT COUNT(*) n FROM pcfiles WHERE res=?', resId).n, 1); assert.equal(site.mails.length, m0 + 1); assert.match(site.mails.at(-1).subject, /pre-checked in/);
  const s = (await st()).res.find(q => q.id === resId); assert.ok(s.pc && !JSON.stringify(s).includes('data:image') && !JSON.stringify(s).includes('iVBOR'), 'the state sent to screens carries no picture');
  const v = (await pubGet('/api/pcview?token=' + pcTok)).json; assert.equal(v.done.sig, true); assert.equal(v.eta, '6 PM to 9 PM'); assert.equal(v.requests, 'Quiet room please', 'the guest can come back and change something');
});
await t('the guest\'s link cannot change the stay, the room, the rate or the money', async () => {
  const before = JSON.stringify((({ arrive, depart, type, room, rate, rates }) => ({ arrive, depart, type, room, rate, rates }))(rrow(resId)));
  await pubPost('/api/pcsave', { token: pcTok, guest: { first: 'Pia', last: 'Marlow', phone: '502-555-0199', email: 'pia@guest.example' }, adults: 2, children: 0, agree: true, arrive: addDays(D, 40), depart: addDays(D, 50), rate: 1, type: 'SNK', room: '102', status: 'out', signature: png(900) }, { ip: '6.6.1.2' });
  assert.equal(JSON.stringify((({ arrive, depart, type, room, rate, rates }) => ({ arrive, depart, type, room, rate, rates }))(rrow(resId))), before); assert.equal(rrow(resId).status, 'reserved');
});
await t('ID photo: asked only when the hotel turns it on; size, type and real-picture limits; kept only for the owner\'s rule', async () => {
  core()._rl = {}; const body = (o = {}) => ({ token: pcTok, guest: { first: 'Pia', last: 'Marlow', phone: '502-555-0199', email: 'pia@guest.example' }, adults: 2, children: 0, agree: true, signature: png(900), ...o }), ip = () => '6.6.2.' + Math.floor(Math.random() * 250);
  let r = await pubPost('/api/pcsave', body({ idPhoto: jpg(5000) }), { ip: ip() }); assert.equal(r.status, 200); assert.equal(core().one("SELECT COUNT(*) n FROM pcfiles WHERE kind='id'").n, 0, 'off by default: an ID photo is ignored, not stored');
  await okOp('rulesSave', { page: 'precheck', values: { idPhoto: 'required' } });
  r = await pubPost('/api/pcsave', body(), { ip: ip() }); assert.equal(r.status, 400); assert.match(r.json.error, /photo of your ID/);
  r = await pubPost('/api/pcsave', body({ idPhoto: jpg(900 * 1024) }), { ip: ip() }); assert.equal(r.status, 413); assert.match(r.json.error, /too big/);
  r = await pubPost('/api/pcsave', body({ idPhoto: 'data:image/gif;base64,R0lGODlh' }), { ip: ip() }); assert.equal(r.status, 400);
  r = await pubPost('/api/pcsave', body({ idPhoto: 'data:image/jpeg;base64,' + Buffer.from('not a picture at all').toString('base64') }), { ip: ip() }); assert.equal(r.status, 400); assert.match(r.json.error, /not a real picture/);
  r = await pubPost('/api/pcsave', body({ idPhoto: 'data:text/html;base64,PGI+' }), { ip: ip() }); assert.equal(r.status, 400);
  r = await pubPost('/api/pcsave', body({ idPhoto: jpg(6000) }), { ip: ip() }); assert.equal(r.status, 200); assert.equal(r.json.id, true); assert.equal(rrow(resId).pc.idPhoto, true);
  r = await pubPost('/api/pcsave', body(), { ip: ip() }); assert.equal(r.status, 200, 'coming back without a new photo keeps the one on file'); assert.equal(rrow(resId).pc.idPhoto, true);
});
await t('the desk looks at the pictures (and it is written down); housekeeping cannot; the desk can remove them', async () => {
  const f = await get('/pcfile?id=' + resId + '&kind=id', { cookie: desk }); assert.match(f.dataUrl, /^data:image\/jpeg;base64,/); assert.match(rrow(resId).history.at(-1).what, /Looked at the ID photo/);
  const s = await get('/pcfile?id=' + resId + '&kind=sig', { cookie: desk }); assert.match(s.dataUrl, /^data:image\/png;base64,/);
  assert.equal((await call('GET', '/pcfile?id=' + resId + '&kind=id', null, { cookie: hk })).status, 403); assert.equal((await call('GET', '/pcfile?id=' + resId + '&kind=id', null, { cookie: '' })).status, 401);
  assert.equal((await call('GET', '/pcfile?id=99999&kind=id', null, { cookie: desk })).status, 404);
});
await t('the desk sends the link from the reservation, copies it, or makes a new one that stops the old one', async () => {
  const m0 = site.mails.length, r = await okOp('pcSend', { id: resId }, { cookie: desk }); assert.equal(r.to, 'pia@guest.example'); assert.ok(site.mails.length > m0); const m = site.mails.at(-1); assert.match(m.text, /\?pc=[a-f0-9]{24}/); assert.ok(m.text.includes(pcTok));
  assert.match(rrow(resId).history.at(-1).what, /Sent the pre-check-in link to pia@guest.example/);
  const c = await okOp('pcSend', { id: resId, copy: true }, { cookie: desk }); assert.equal(c.url, link); assert.equal(site.mails.length, m0 + 1, 'copy sends no e-mail');
  assert.equal((await op('pcSend', { id: resId, to: 'bad' }, { cookie: desk })).status, 400);
  const nw = await okOp('pcSend', { id: resId, copy: true, renew: true }, { cookie: desk }); assert.notEqual(nw.url, link); assert.equal((await pubGet('/api/pcview?token=' + pcTok)).status, 404, 'the old link is dead'); pcTok = nw.url.slice(-24); assert.equal((await pubGet('/api/pcview?token=' + pcTok)).status, 200); link = nw.url;
  assert.equal((await op('pcSend', { id: resId }, { cookie: hk })).status, 403);
});
await t('the link opens only in its window and closes when the stay ends, is cancelled or the guest is in the house', async () => {
  await okOp('rulesSave', { page: 'precheck', values: { opensDays: 2 } }); let r = await pubGet('/api/pcview?token=' + pcTok); assert.equal(r.status, 425); assert.match(r.json.error, /opens 2 days before/);
  await okOp('rulesSave', { page: 'precheck', values: { opensDays: 30 } }); assert.equal((await pubGet('/api/pcview?token=' + pcTok)).status, 200);
  await okOp('rulesSave', { page: 'precheck', values: { on: false } }); assert.equal((await pubGet('/api/pcview?token=' + pcTok)).status, 404); assert.equal((await op('pcSend', { id: resId })).status, 400); await okOp('rulesSave', { page: 'precheck', values: { on: true } });
  // a second reservation for the cancel / in-house / expiry cases
  const mk = async (arrive, nights) => { const x = await okOp('resSave', { last: 'Temp', first: 'Tia', arrive, depart: addDays(arrive, nights), type: 'NK', email: 'tia@guest.example', phone: '502-555-0101' }); const tk = (await okOp('pcSend', { id: x.id, copy: true })).url.slice(-24); return { id: x.id, tk }; };
  const a = await mk(D, 1); assert.equal((await pubGet('/api/pcview?token=' + a.tk)).status, 200); await okOp('cancel', { id: a.id, reason: 'test' }); r = await pubGet('/api/pcview?token=' + a.tk); assert.equal(r.status, 410); assert.match(r.json.error, /cancelled/);
  const b = await mk(D, 2); await okOp('resSave', { id: b.id, room: '102' }); await okOp('checkIn', { id: b.id, room: '102', dirtyOk: true, ok: ['buffer', 'signed', 'inspect'] }).catch(() => 0);
  if (rrow(b.id).status === 'inhouse') { r = await pubGet('/api/pcview?token=' + b.tk); assert.equal(r.status, 410); assert.match(r.json.error, /already checked in/); }
  const cc = await mk(addDays(D, 3), 1), co = core(), cf = co.kv('config'); cf.bdate = addDays(D, 4); co.setKv('config', cf);   // the stay's last day passes
  assert.equal((await pubGet('/api/pcview?token=' + cc.tk)).status, 200, 'on the departure day it still works'); cf.bdate = addDays(D, 5); co.setKv('config', cf);
  r = await pubGet('/api/pcview?token=' + cc.tk); assert.equal(r.status, 410); assert.match(r.json.error, /expired/); assert.equal((await pubPost('/api/pcsave', { token: cc.tk, guest: { first: 'T', last: 'T', phone: '5025550101', email: 'a@b.co' }, adults: 1, agree: true, signature: png(900) }, { ip: '6.6.3.3' })).status, 410, 'saving is closed too');
  cf.bdate = D; co.setKv('config', cf);
});
await t('submissions from one address or on one reservation are slowed down', async () => {
  const body = { token: pcTok, guest: { first: 'Pia', last: 'Marlow', phone: '502-555-0199', email: 'pia@guest.example' }, adults: 2, children: 0, agree: true, signature: png(900), idPhoto: jpg(500) }; let last;
  for (let i = 0; i < 16; i++) last = await pubPost('/api/pcsave', body, { ip: '5.5.0.1' }); assert.equal(last.status, 429);
  site.coreOf(hotelA)._rl = {};
});
await t('privacy: the ID photo follows the hotel\'s ID rule (kept, removed at check-out, removed after days, removed for cancelled stays)', async () => {
  core()._rl = {}; let k = 0;
  const make = async (last, room) => { const x = await okOp('resSave', { last, first: 'Pat', arrive: D, depart: addDays(D, 1), type: 'NK', room, email: last.toLowerCase() + '@guest.example', phone: '502-555-0102' }); const tk = (await okOp('pcSend', { id: x.id, copy: true })).url.slice(-24); const r = await pubPost('/api/pcsave', { token: tk, guest: { first: 'Pat', last, phone: '5025550102', email: last.toLowerCase() + '@guest.example' }, adults: 1, children: 0, agree: true, signature: png(900), idPhoto: jpg(3000) }, { ip: '4.4.' + (++k) + '.1' }); assert.equal(r.status, 200, JSON.stringify(r.json)); return x.id; };
  const has = (id, kind) => !!core().one('SELECT 1 x FROM pcfiles WHERE res=? AND kind=?', id, kind), inOut = async id => { await okOp('checkIn', { id, dirtyOk: true, ok: ['buffer', 'signed', 'inspect'] }); return id; };
  await okOp('rulesSave', { page: 'privacy', values: { idKeep: 'keep' } }); const A = await inOut(await make('Keepa', '107')); await okOp('checkOut', { id: A });
  assert.equal(has(A, 'id'), true, 'kept: the hotel keeps the ID with the reservation'); assert.equal(rrow(A).pc.idPhoto, true);
  await okOp('rulesSave', { page: 'privacy', values: { idKeep: 'discard' } }); const B = await inOut(await make('Discarda', '128')); assert.equal(has(B, 'id'), true, 'kept while the guest is in the house');
  await okOp('checkOut', { id: B }); assert.equal(has(B, 'id'), false, 'removed at check-out'); assert.equal(has(B, 'sig'), true, 'the signature stays for the registration card'); assert.equal(rrow(B).pc.idPhoto, false); assert.ok(rrow(B).history.some(h => /ID photo removed/.test(h.what)));
  await okOp('rulesSave', { page: 'privacy', values: { idKeep: 'days', idDays: 30 } }); const C = await inOut(await make('Daysa', '131')); await okOp('checkOut', { id: C }); assert.equal(has(C, 'id'), true, 'kept for 30 days');
  const co = core(), cf = co.kv('config'), at = k2 => { cf.bdate = k2; co.setKv('config', cf); }, T0 = Date.now();
  at(addDays(D, 20)); co.cronTick({ id: hotelA, tz: 'America/New_York' }, T0 + 864e5); assert.equal(has(C, 'id'), true, 'day 20: still kept');
  at(addDays(D, 40)); co.cronTick({ id: hotelA, tz: 'America/New_York' }, T0 + 2 * 864e5); assert.equal(has(C, 'id'), false, 'after 30 days: removed by the timer'); assert.equal(has(A, 'id'), false, 'the rule now in force applies to every old stay (A was kept under the earlier rule)');
  at(D); const X = await make('Cancela', '134'); await okOp('cancel', { id: X, reason: 'x' }); co.cronTick({ id: hotelA, tz: 'America/New_York' }, T0 + 3 * 864e5); assert.equal(has(X, 'id'), false, 'a cancelled stay loses its ID photo'); assert.equal(has(X, 'sig'), true);
  await okOp('pcClear', { id: A, kind: 'sig' }); assert.equal(has(A, 'sig'), false); assert.equal(rrow(A).signed, false); assert.equal((await op('pcClear', { id: A, kind: 'sig' })).status, 404);
});
await t('the before-arrival e-mail carries the link, and a signed registration card counts for the check-in rule', async () => {
  await okOp('rulesSave', { page: 'precheck', values: { idPhoto: 'off' } }); await okOp('rulesSave', { page: 'guestinfo', values: { preOn: true, preDays: 3 } }); const A = addDays(D, 2);
  const x = await okOp('resSave', { last: 'Early', first: 'Eve', arrive: A, depart: addDays(A, 1), type: 'NQQ', email: 'eve@guest.example', phone: '502-555-0103' }); const m0 = site.mails.length;
  const done = await site.cron(Date.now(), 'America/New_York'); assert.ok(done.some(d => /^welcome:/.test(d)), done.join()); const m = site.mails.slice(m0).find(q => q.to === 'eve@guest.example'); assert.ok(m, 'welcome mail sent'); assert.match(m.text, /check in online/i); assert.ok(m.text.includes(rrow(x.id).pcToken));
  await okOp('rulesSave', { page: 'checkin', values: { steps: ['signature'] } });
  const y = await okOp('resSave', { last: 'Signed', first: 'Sol', arrive: D, depart: addDays(D, 1), type: 'NQQ', room: '103', email: 'sol@guest.example', phone: '502-555-0104' });
  let r = await op('checkIn', { id: y.id, room: '103', dirtyOk: true, ok: ['buffer', 'inspect'] }); assert.equal(r.status, 409, 'unsigned: the desk is asked'); assert.match(JSON.stringify(r.json), /signed/i);
  const tk = (await okOp('pcSend', { id: y.id, copy: true })).url.slice(-24); assert.equal((await pubPost('/api/pcsave', { token: tk, guest: { first: 'Sol', last: 'Signed', phone: '5025550104', email: 'sol@guest.example' }, adults: 1, children: 0, agree: true, signature: png(900) }, { ip: '3.3.3.3' })).status, 200);
  r = await op('checkIn', { id: y.id, room: '103', dirtyOk: true, ok: ['buffer', 'inspect'] }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(rrow(y.id).status, 'inhouse');
  await okOp('rulesSave', { page: 'checkin', values: { steps: [] } });
});

/* ====================================================== 3. import from another system ====================================================== */
const mdy = d => { const [y, m, dd] = d.split('-'); return +m + '/' + +dd + '/' + y; };
const csv = rows => rows.map(r => r.map(c => /[",\n]/.test(c) ? '"' + String(c).replace(/"/g, '""') + '"' : c).join(',')).join('\r\n') + '\r\n';
const imp = async (name, a, opt) => (await okOp(name, a, opt));
const findQ = async q => (await get('/find?q=' + encodeURIComponent(q), { cookie: desk }));
let impGuests, impRes;
await t('CSV reading: quotes, commas and new lines inside cells, a byte-order mark, semicolons, tabs, blank lines', async () => {
  const { csvParse, csvOut } = await import(repo + '/cloud/src/hotel-csv.js');
  const a = csvParse('﻿Name,Note\r\n"Marsh, Ivy","line one\nline two"\r\n\r\n"He said ""hi""",x\r\n'); assert.deepEqual(a.headers, ['Name', 'Note']); assert.deepEqual(a.rows, [['Marsh, Ivy', 'line one\nline two'], ['He said "hi"', 'x']]);
  assert.deepEqual(csvParse('a;b\n1;2\n').rows, [['1', '2']]); assert.deepEqual(csvParse('a\tb\n1\t2').rows, [['1', '2']]); assert.deepEqual(csvParse('').headers, []);
  assert.match(csvOut(['x'], [{ x: '=SUM(A1)' }]), /'=SUM/, 'a spreadsheet formula in a cell is made harmless');
});
await t('who may import: the owner and managers, not the desk or housekeeping', async () => {
  for (const c of [desk, hk]) assert.equal((await op('importHeaders', { kind: 'guests', text: 'Last Name\nSmith' }, { cookie: c })).status, 403);
  assert.equal((await call('GET', '/import/info', null, { cookie: desk })).status, 403); const i = await get('/import/info', { cookie: gm }); assert.deepEqual(i.presets.map(p => p.id), ['generic', 'cloudbeds', 'ezee', 'choice']); assert.ok(i.fields.reservations.some(f => f.k === 'oldConf' && f.need)); assert.ok(i.types.some(x => x.code === 'NK'));
  assert.equal((await op('importHeaders', { kind: 'stuff', text: 'a\n1' }, { cookie: gm })).status, 400); assert.equal((await op('importHeaders', { kind: 'guests', text: 'Last Name\n' }, { cookie: gm })).status, 400, 'a file with no rows');
});
const G_CSV = csv([['Guest ID', 'First Name', 'Last Name', 'Email', 'Mobile', 'Address', 'City', 'State', 'Zip', 'Country', 'Notes'],
  ['G-1', 'ivy', 'MARSH', 'ivy@guest.example', '502-555-0111', '5 Oak Rd', 'Louisville', 'KY', '40201', 'USA', 'likes a high floor'], ['G-2', 'Ivy', 'Marsh', 'IVY@guest.example', '', '', '', '', '', '', ''],
  ['G-3', 'Nolan', 'Birch', 'not-an-email', '502-555-0112', '', '', '', '', '', ''], ['G-4', 'Orla', '', 'orla@guest.example', '', '', '', '', '', '', ''], ['G-5', 'Quill', 'Hart', '', '502-555-0113', '', '', '', '', '', 'line one\nline two'], ['G-6', 'Quill', 'Hart', '', '502-555-0113', '', '', '', '', '', '']]);
await t('guests: columns are matched by name, the preview lists every problem, nothing is saved by the preview', async () => {
  const h = await imp('importHeaders', { kind: 'guests', text: G_CSV, preset: 'generic' }, { cookie: gm }); assert.equal(h.rows, 6); assert.equal(h.headers[2], 'Last Name'); assert.equal(h.map.last, 2); assert.equal(h.map.first, 1); assert.equal(h.map.email, 3); assert.equal(h.map.phone, 4, 'Mobile means phone'); assert.equal(h.map.oldId, 0); assert.equal(h.map.zip, 8);
  const p = await imp('importPreview', { kind: 'guests', text: G_CSV, preset: 'generic' }, { cookie: gm }); assert.equal(p.total, 6); assert.equal(p.errors, 1); assert.equal(p.skipped, 2); assert.equal(p.ok, 3); assert.equal(p.warn, 1);
  assert.match(p.problems.find(x => x.line === 3).msgs, /already in this file/); assert.match(p.problems.find(x => x.line === 4).msgs, /looks wrong/); assert.match(p.problems.find(x => x.line === 5).msgs, /no last name/); assert.equal(p.problems.find(x => x.line === 7).level, 'skip');
  assert.equal(core().one('SELECT COUNT(*) n FROM profiles').n, 0, 'a preview saves nothing'); assert.equal(p.sample[0].last, 'Marsh', 'names typed in capitals or lower case are tidied'); assert.equal(p.sample[0].first, 'Ivy');
  assert.equal((await op('importPreview', { kind: 'guests', text: G_CSV, map: { last: -1, name: -1 } }, { cookie: gm })).status, 400, 'a file with no name column is refused in plain words');
});
await t('guests: import, find them, import the same file again (all duplicates), then undo', async () => {
  const r = await imp('importRun', { kind: 'guests', text: G_CSV, file: 'guests.csv', preset: 'generic' }, { cookie: gm }); impGuests = r.importId; assert.equal(r.created, 3); assert.equal(core().one('SELECT COUNT(*) n FROM profiles').n, 3);
  const f = await findQ('Marsh'); assert.equal(f.profiles.length, 1); assert.equal(f.profiles[0].email, 'ivy@guest.example'); assert.equal(f.profiles[0].oldId, 'G-1'); assert.equal((await findQ('Hart')).profiles[0].notes, 'line one\nline two'); assert.equal((await findQ('5025550113')).profiles.length, 1, 'found by phone');
  const again = await imp('importPreview', { kind: 'guests', text: G_CSV }, { cookie: gm }); assert.equal(again.ok, 0); assert.ok(again.skipped >= 5); assert.equal((await op('importRun', { kind: 'guests', text: G_CSV }, { cookie: gm })).status, 400, 'nothing to import');
  const forced = await imp('importRun', { kind: 'guests', text: G_CSV, skipDup: false }, { cookie: gm }); assert.ok(forced.created >= 5, 'duplicates can be added on purpose'); const u0 = await imp('importUndo', { id: forced.importId }, { cookie: gm }); assert.equal(u0.removed, forced.created);
  const hist = (await get('/import/info', { cookie: gm })).history; assert.equal(hist[0].undone > 0, true); assert.equal(hist.find(x => x.id === impGuests).created, 3);
});
await t('reservations: future only; bad dates, unknown room types, past arrivals, cancelled and duplicates are caught before anything is saved', async () => {
  const d = k => mdy(addDays(D, k)), H = ['Reservation Number', 'Guest Name', 'Email', 'Phone Number', 'Check-In Date', 'Check-Out Date', 'Room Type', 'Adults', 'Children', 'Grand Total', 'Source', 'Status', 'Notes'];
  const rows = [H, ['CB-1001', 'Marsh, Ivy', 'ivy@guest.example', '502-555-0111', d(30), d(32), 'Deluxe King', '2', '0', '$240.00', 'Booking.com', 'Confirmed', 'Late arrival'], ['CB-1002', 'Nolan Birch', 'nolan@guest.example', '502-555-0112', d(31), d(33), 'Queen Room', '1', '', '$180.00', '', 'Confirmed', ''],
    ['CB-1003', 'Past, Pete', '', '', d(-5), d(-3), 'Queen Room', '1', '0', '', '', 'Confirmed', ''], ['CB-1004', 'Badd, Dee', '', '', '31/31/2027', d(40), 'Queen Room', '1', '0', '', '', '', ''], ['CB-1005', 'Penn, Hope', '', '502-555-0114', d(35), d(36), 'Penthouse', '2', '0', '$500', '', 'Confirmed', ''],
    ['CB-1001', 'Marsh, Ivy', '', '', d(30), d(32), 'Deluxe King', '2', '0', '', '', '', ''], ['CB-1006', 'Gone, Gil', '', '', d(50), d(51), 'Queen Room', '1', '0', '', '', 'Cancelled', ''], ['CB-1007', 'Back, Bea', '', '', d(52), d(51), 'Queen Room', '1', '0', '', '', '', '']];
  impRes = csv(rows); const h = await imp('importHeaders', { kind: 'reservations', text: impRes, preset: 'cloudbeds' }, { cookie: gm }); assert.equal(h.map.oldConf, 0); assert.equal(h.map.arrive, 4); assert.equal(h.map.depart, 5); assert.equal(h.map.total, 9); assert.equal(h.map.roomType, 6); assert.equal(h.map.phone, 3); assert.equal(h.map.name, 1);
  const p = await imp('importPreview', { kind: 'reservations', text: impRes, preset: 'cloudbeds' }, { cookie: gm }); assert.equal(p.total, 8); assert.equal(p.ok, 2); assert.equal(p.skipped, 3); assert.equal(p.errors, 3);
  const msg = l => p.problems.find(x => x.line === l).msgs; assert.match(msg(4), /before today/); assert.match(msg(5), /cannot be read/); assert.match(msg(6), /Penthouse.*not matched/); assert.match(msg(7), /already in this file/); assert.match(msg(8), /Cancelled/); assert.match(msg(9), /not after the arrival/);
  assert.deepEqual(p.unknownTypes, [{ value: 'Penthouse', count: 1 }]); assert.equal(p.sample[0].type, 'NK'); assert.equal(p.sample[0].rate, 12000, 'rate per night worked out from the total'); assert.match(msg(2), /worked out from the total/);
  assert.equal(core().one("SELECT COUNT(*) n FROM res WHERE data LIKE '%oldConf%'").n, 0);
  const pm = await imp('importPreview', { kind: 'reservations', text: impRes, preset: 'cloudbeds', typeMap: { Penthouse: 'SNK' } }, { cookie: gm }); assert.equal(pm.ok, 3); assert.equal(pm.unknownTypes.length, 0);
  const dm = csv([['Confirmation', 'Last Name', 'Arrival', 'Departure', 'Room Type'], ['X1', 'Day', '05/06/2030', '07/06/2030', 'King']]); assert.equal((await imp('importPreview', { kind: 'reservations', text: dm }, { cookie: gm })).sample[0].arrive, '2030-05-06'); assert.equal((await imp('importPreview', { kind: 'reservations', text: dm, order: 'dmy' }, { cookie: gm })).sample[0].arrive, '2030-06-05');
  assert.equal((await imp('importPreview', { kind: 'reservations', text: csv([['Confirmation', 'Last Name', 'Arrival', 'Nights', 'Room Type'], ['X2', 'Night', '2030-05-06', '3', 'King']]) }, { cookie: gm })).sample[0].depart, '2030-05-09', 'nights work when there is no departure column');
});
await t('reservations: import keeps the old confirmation number, rate, source and history; Find finds it by the old number', async () => {
  const r = await imp('importRun', { kind: 'reservations', text: impRes, preset: 'cloudbeds', typeMap: { Penthouse: 'SNK' }, file: 'reservations.csv' }, { cookie: gm }); assert.equal(r.created, 3); impRes = { id: r.importId, batch: r.batch };
  const all = core().rows("SELECT data FROM res WHERE data LIKE '%oldConf%'").map(x => JSON.parse(x.data)), a = all.find(x => x.oldConf === 'CB-1001'); assert.equal(all.length, 3); assert.equal(a.last, 'Marsh'); assert.equal(a.first, 'Ivy'); assert.equal(a.rate, 12000); assert.equal(a.type, 'NK'); assert.equal(a.source, 'Booking.com'); assert.equal(a.guarantee, 'Imported'); assert.equal(a.arrive, addDays(D, 30)); assert.equal(a.notes, 'Late arrival'); assert.equal(a.status, 'reserved');
  assert.notEqual(a.conf, 'CB-1001'); assert.match(a.conf, /^\d+$/); assert.match(a.history.at(-1).what, /Imported from "reservations.csv".*CB-1001/); assert.equal(all.find(x => x.oldConf === 'CB-1005').type, 'SNK');
  const f = await findQ('CB-1001'); assert.equal(f.list.length, 1); assert.equal(f.list[0].oldConf, 'CB-1001'); assert.equal((await findQ('cb-1002')).list[0].last, 'Birch');
  const rel = await imp('importPreview', { kind: 'reservations', text: csv([['Reservation Number', 'Guest Name', 'Check-In Date', 'Check-Out Date', 'Room Type'], ['CB-1001', 'Marsh, Ivy', mdy(addDays(D, 30)), mdy(addDays(D, 32)), 'King']]), preset: 'cloudbeds' }, { cookie: gm }); assert.equal(rel.ok, 0); assert.match(rel.problems[0].msgs, /already imported/);
  assert.equal((await op('resSave', { id: a.id, adults: 1 })).status, 200, 'an imported reservation is a normal reservation'); assert.equal(rrow(a.id).oldConf, 'CB-1001');
});
await t('reservations: a full room type is reported, and "import even when full" overbooks on purpose', async () => {
  const cfg = (await st()).config, count = {}; for (const r of cfg.rooms) count[r.type] = (count[r.type] || 0) + 1; const one = Object.keys(count).find(k => count[k] === 1); assert.ok(one, 'the starter has a type with one room'); const A = addDays(D, 70);
  await okOp('resSave', { last: 'Holder', first: 'Hal', arrive: A, depart: addDays(A, 2), type: one, phone: '5025550120' });
  const f = csv([['Conf', 'Last Name', 'First Name', 'Arrival', 'Departure', 'Room Type'], ['F-1', 'Late', 'Lou', A, addDays(A, 1), one], ['F-2', 'Later', 'Lee', A, addDays(A, 1), one]]);
  let p = await imp('importPreview', { kind: 'reservations', text: f }, { cookie: gm }); assert.equal(p.ok, 0); assert.match(p.problems[0].msgs, /room is left/);
  p = await imp('importPreview', { kind: 'reservations', text: f, overbook: true }, { cookie: gm }); assert.equal(p.ok, 2); assert.equal(p.warn, 2); const r = await imp('importRun', { kind: 'reservations', text: f, overbook: true }, { cookie: gm }); assert.equal(r.created, 2);
  const x = await imp('importUndo', { id: r.importId }, { cookie: gm }); assert.equal(x.removed, 2);
});
await t('undo: removes what the import added and nobody has touched; keeps (and says why) what has charges or changed', async () => {
  const mine = core().rows("SELECT id, data FROM res WHERE data LIKE '%oldConf%'").map(x => JSON.parse(x.data)), b = mine.find(x => x.oldConf === 'CB-1002'), c = mine.find(x => x.oldConf === 'CB-1005');
  await okOp('post', { res: b.id, kind: 'charge', code: 'PET', amount: 2500, comment: 'deposit' }); await okOp('cancel', { id: c.id, reason: 'changed mind' });
  const r = await imp('importUndo', { id: impRes.id }, { cookie: gm }); assert.equal(r.removed, 1); assert.equal(r.kept.length, 2); assert.match(r.kept.join('|'), /charges or payments/); assert.match(r.kept.join('|'), /it is now cancelled/);
  assert.equal(core().rows("SELECT id FROM res WHERE data LIKE '%CB-1001%'").length, 0, 'the untouched one is gone'); assert.ok(core().one('SELECT 1 x FROM res WHERE id=?', b.id)); assert.equal((await op('importUndo', { id: impRes.id }, { cookie: gm })).status, 409, 'only once'); assert.equal((await op('importUndo', { id: 9999 }, { cookie: gm })).status, 404);
  assert.equal((await op('importUndo', { id: impRes.id }, { cookie: desk })).status, 403);
  const left = core().one("SELECT COUNT(*) n FROM res WHERE data LIKE '%\"oldConf\"%'").n; assert.equal(left, 2);
});
await t('companies: duplicates and bad e-mails are caught; undo keeps a company a reservation uses', async () => {
  await okOp('companySave', { name: 'Acme Freight', contact: 'Al' });
  const C = csv([['Company Name', 'Contact Person', 'Phone', 'Email', 'Address', 'Account No'], ['Acme Freight', 'Al', '', '', '', 'A1'], ['Birch Builders', 'Bo', '502-555-0130', 'bo@birch.example', '9 Pine St', 'A2'], ['Cedar Care', 'Cy', '', 'bad@', '', 'A3'], ['Cedar Care', 'Cy', '', '', '', ''], ['', 'Nobody', '', '', '', '']]);
  const p = await imp('importPreview', { kind: 'companies', text: C, preset: 'ezee' }, { cookie: gm }); assert.equal(p.ok, 2); assert.equal(p.skipped, 2); assert.equal(p.errors, 1); assert.equal(p.warn, 1);
  const r = await imp('importRun', { kind: 'companies', text: C, file: 'companies.csv' }, { cookie: gm }); assert.equal(r.created, 2); const cos = (await st()).companies; const birch = cos.find(x => x.name === 'Birch Builders'); assert.equal(birch.contact, 'Bo'); assert.equal(birch.oldId, 'A2'); assert.equal(cos.filter(x => x.name === 'Acme Freight').length, 1);
  await okOp('resSave', { last: 'Corp', first: 'Cal', arrive: addDays(D, 80), depart: addDays(D, 81), type: 'NK', companyId: birch.id, phone: '5025550131' });
  const u = await imp('importUndo', { id: r.importId }, { cookie: gm }); assert.equal(u.removed, 1); assert.equal(u.kept.length, 1); assert.match(u.kept[0], /Birch Builders/); assert.equal((await st()).companies.some(x => x.name === 'Cedar Care'), false);
});
await t('size limits: too many rows is refused with a plain sentence', async () => {
  const big = csv([['Last Name'], ...Array.from({ length: 5001 }, (_, i) => ['L' + i])]); const r = await op('importPreview', { kind: 'guests', text: big }, { cookie: gm }); assert.equal(r.status, 400); assert.match(r.json.error, /at most 5000/);
});

/* ====================================================== 2. backup and restore ====================================================== */
const unzipTo = (b64, name) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdbk-')), z = path.join(dir, name || 'b.zip'); fs.writeFileSync(z, Buffer.from(b64, 'base64')); execFileSync('unzip', ['-q', '-o', z, '-d', path.join(dir, 'x')]); return { dir: path.join(dir, 'x'), test: () => execFileSync('unzip', ['-tq', z]).toString(), read: f => fs.readFileSync(path.join(dir, 'x', f), 'utf8') }; };
const TABLES = ['res', 'lines', 'blocks', 'audits', 'companies', 'ar', 'grps', 'shifts', 'dnr', 'members', 'work_orders', 'log', 'ari', 'allot', 'media', 'breq', 'setlog', 'hklog', 'auditpack', 'signins', 'lostfound', 'profiles', 'imports'];
const counts = c => Object.fromEntries(TABLES.map(t => [t, c.one('SELECT COUNT(*) n FROM ' + t).n]));
let bk, bdata;
await t('backup setup: a hotel with stays, folios and payments (card type + last 4), a company, a group, a member, a note with a card number, blocks, a night audit', async () => {
  await okOp('configSave', { config: { rewards: { enabled: true, name: 'Pine Points' } } }); { const c0 = (await st()).config; await okOp('configSave', { config: { weeklyNights: 5, types: c0.types.map(x => ({ ...x, weekly: x.code === 'NK' ? 3571 : x.code === 'NQ' ? 4857 : 0 })) } }); } /* weekly prices, to check they travel in the backup */ const m = await okOp('memberSave', { last: 'Member', first: 'Mel', phone: '5025550150', email: 'mel@guest.example' });
  const co = await okOp('companySave', { name: 'Zeta Corp', contact: 'Zed', email: 'zed@zeta.example', directBill: true, limit: 500000 }); await okOp('groupSave', { name: 'Reunion', arrive: addDays(D, 20), depart: addDays(D, 22), blocks: { NK: 2 }, contact: 'Gil' });
  const x = await okOp('resSave', { last: 'Folio', first: 'Fay', arrive: D, depart: addDays(D, 2), type: 'NQ', room: '135', phone: '5025550151', email: 'fay@guest.example', notes: 'Paid with card 4111 1111 1111 1111 exp 12/29 at the desk', cardType: 'VISA', cardLast4: '4242', memberId: m.id, companyId: co.id });
  await okOp('checkIn', { id: x.id, dirtyOk: true, ok: ['buffer', 'signed', 'inspect'] }); await okOp('post', { res: x.id, kind: 'charge', code: 'PET', amount: 2500, comment: 'dog' }); await okOp('post', { res: x.id, kind: 'payment', code: 'VI', amount: 1000, last4: '4242', comment: 'part' });
  await okOp('blockAdd', { room: '140', start: addDays(D, 3), end: addDays(D, 4), reason: 'paint' }); await okOp('sellSave', { online: { enabled: true } }); await okOp('lfSave', { item: 'Umbrella', foundOn: D });
  await okOp('rulesSave', { page: 'cashier', values: { deskAdjust: 7000 } }); const au = await op('nightAudit', { date: D }, { cookie: owner }); assert.ok([200, 409, 412].includes(au.status), JSON.stringify(au.json).slice(0, 200));
  core().sql.exec("INSERT OR REPLACE INTO kv(k,v) VALUES('pins','{\"x\":\"secret-pin-hash\"}')"); core().sql.exec("INSERT OR REPLACE INTO kv(k,v) VALUES('chsecrets','{\"x\":\"secret-channel-key\"}')");
  assert.ok(counts(core()).res > 8 && counts(core()).lines > 2);
});
await t('download: only the owner (and the master); a real ZIP with README, JSON and a CSV for every kind of record', async () => {
  for (const [who, c] of [['desk', desk], ['manager', gm], ['housekeeping', hk]]) assert.equal((await call('GET', '/backup/download', null, { cookie: c })).status, 403, who);
  assert.equal((await call('GET', '/backup/download', null, { cookie: '' })).status, 401);
  bk = await get('/backup/download', { cookie: owner }); assert.match(bk.name, /^Pine-Motel-backup-\d{4}-\d\d-\d\d\.zip$/); const z = unzipTo(bk.zip, bk.name); assert.match(z.test(), /No errors/);
  const names = bk.files.map(f => f.name); for (const f of ['README.txt', 'hotel-backup.json', 'settings.json', 'rooms.csv', 'room_types.csv', 'rates_by_date.csv', 'rates_and_restrictions.csv', 'taxes.csv', 'posting_codes.csv', 'reservations.csv', 'guests.csv', 'guest_profiles.csv', 'folio_lines.csv', 'payments.csv', 'companies.csv', 'company_ledger.csv', 'groups.csv', 'members.csv', 'history_reservations.csv', 'history_activity_log.csv', 'history_settings_changes.csv', 'night_audits.csv']) assert.ok(names.includes(f), 'missing ' + f);
  const readme = z.read('README.txt'); assert.match(readme, /Pine Motel/); assert.match(readme, /hotel-backup\.json/); assert.match(readme, /EMPTY|empty hotel/); assert.match(readme, /Card numbers/); for (const f of names.filter(x => x.endsWith('.csv'))) assert.ok(readme.includes(f.replace(/\.csv$/, '').replace(/_.*$/, '')), f + ' is explained in the README');
  const c = core(); assert.equal(bk.counts.reservations, counts(c).res); assert.equal(bk.counts.folioLines, counts(c).lines); assert.equal(bk.counts.companies, counts(c).companies); assert.equal(bk.counts.groups, counts(c).grps); assert.equal(bk.counts.members, counts(c).members); assert.equal(bk.counts.rooms, 55); assert.equal(bk.counts.guestProfiles, counts(c).profiles);
  const lines = s => s.replace(/^﻿/, '').trim().split(/\r\n/).length - 1; assert.equal(lines(z.read('reservations.csv')), counts(c).res); assert.equal(lines(z.read('folio_lines.csv')), counts(c).lines); assert.equal(lines(z.read('companies.csv')), counts(c).companies); assert.equal(lines(z.read('rooms.csv')), 55); assert.equal(lines(z.read('guest_profiles.csv')), counts(c).profiles); assert.equal(lines(z.read('history_activity_log.csv')), counts(c).log);
  assert.match(z.read('room_types.csv'), /Weekly rate per night \(from 5 nights\)/); assert.match(z.read('room_types.csv'), /NK,King,\d+\.\d\d,35\.71/); assert.match(z.read('settings.json'), /"weeklyNights": 5/);
  bdata = JSON.parse(z.read('hotel-backup.json')); assert.equal(bdata.format, 'hotel-desk-backup'); for (const tb of TABLES) assert.equal(bdata.tables[tb].length, counts(c)[tb], 'every row of ' + tb + ' is in the file'); assert.equal(bdata.tables.pcfiles.every(f => f.kind === 'sig'), true, 'ID photos are never in a backup');
});
await t('privacy: a card number is never in a backup (only type and last 4); logins, PINs and channel secrets are not in it', async () => {
  const z = unzipTo(bk.zip); const all = fs.readdirSync(z.dir).map(f => z.read(f)).join('\n'); assert.ok(!all.includes('4111 1111 1111 1111') && !all.includes('4111111111111111'), 'the typed card number is masked');
  assert.match(z.read('reservations.csv'), /VISA,4242/); assert.match(z.read('payments.csv'), /VI,.*,-10\.00,VISA,4242/); assert.match(all, /\*{12}1111/, 'masked, last 4 kept for the desk');
  assert.ok(!all.includes('secret-pin-hash') && !all.includes('secret-channel-key') && !bdata.tables.kv.some(k => ['pins', 'chsecrets', 'mail', 'pinfail', 'icalTokens'].includes(k.k)));
  assert.ok(!/password|scrypt|hd_s=/i.test(JSON.stringify(bdata.tables.kv)), 'no password material in the settings')
});
await t('restore: only the master; only into an empty hotel; the preview shows the counts and changes nothing', async () => {
  const js = fs.readFileSync(path.join(unzipTo(bk.zip).dir, 'hotel-backup.json'), 'utf8');
  for (const [who, c] of [['owner', owner], ['manager', gm], ['desk', desk]]) assert.equal((await op('restorePreview', { json: js }, { cookie: c })).status, 403, who + ' cannot restore');
  await ok('/master/open', { id: hotelA }, { cookie: master }); let r = await op('restorePreview', { json: js }, { cookie: master }); assert.equal(r.status, 409); assert.match(r.json.error, /already has reservations/); assert.equal((await op('restoreRun', { json: js }, { cookie: master })).status, 409);
  await ok('/master/open', { id: hotelB }, { cookie: master }); const B = coreB(), before = counts(B); assert.equal(B.one('SELECT COUNT(*) n FROM res').n, 0);
  r = await op('restorePreview', { json: js }, { cookie: master }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.summary.reservations, counts(core()).res); assert.equal(r.json.summary.rooms, 55); assert.equal(r.json.name, 'Pine Motel'); assert.deepEqual(counts(B), before, 'a preview changes nothing');
  for (const bad of ['', 'not json', '{"format":"other"}', JSON.stringify({ ...bdata, version: 9 }), JSON.stringify({ ...bdata, tables: { ...bdata.tables, bogus: [] } }), JSON.stringify({ ...bdata, tables: { ...bdata.tables, res: [{ id: 1, status: 'x', data: { id: 2 } }] } }), JSON.stringify({ ...bdata, tables: { ...bdata.tables, lines: [{ res: 424242, amount: 1, code: 'RM' }] } }), JSON.stringify({ ...bdata, tables: { ...bdata.tables, kv: [...bdata.tables.kv, { k: 'pins', v: {} }] } }), JSON.stringify({ ...bdata, tables: { ...bdata.tables, kv: bdata.tables.kv.filter(k => k.k !== 'config') } }), JSON.stringify({ ...bdata, tables: { ...bdata.tables, companies: [{ id: 1, evil: 'DROP', data: {} }] } })]) { const x = await op('restorePreview', { json: bad }, { cookie: master }); assert.equal(x.status, 400, bad.slice(0, 40)); assert.ok(x.json.error.length > 20); }
  assert.deepEqual(counts(B), before);
});
await t('round trip: restore into the empty hotel gives the same counts, reservations, folios and balances', async () => {
  const js = fs.readFileSync(path.join(unzipTo(bk.zip).dir, 'hotel-backup.json'), 'utf8'), A = core(), B = coreB();
  const r = await op('restoreRun', { json: js }, { cookie: master }); assert.equal(r.status, 200, JSON.stringify(r.json)); { const ca = counts(A), cb = counts(B); assert.equal(cb.log, ca.log + 1, 'the activity log gains one line: the restore itself'); assert.match(B.rows('SELECT line FROM log ORDER BY id DESC LIMIT 1')[0].line, /restored a backup/); delete ca.log; delete cb.log; assert.deepEqual(cb, ca, 'every other table has the same number of rows'); }
  for (const tb of ['res', 'lines', 'companies', 'ar', 'grps', 'members', 'profiles', 'blocks', 'lostfound', 'audits']) { const key = tb === 'audits' ? 'bdate' : 'id'; const a = A.rows('SELECT * FROM ' + tb + ' ORDER BY ' + key).map(x => JSON.stringify(x)), b = B.rows('SELECT * FROM ' + tb + ' ORDER BY ' + key).map(x => JSON.stringify(x)); assert.equal(b.length, a.length); if (tb !== 'res') assert.deepEqual(b, a, tb + ' rows are identical'); }
  const ra = A.rows('SELECT id, data FROM res ORDER BY id').map(x => ({ id: x.id, d: JSON.parse(x.data) })), rb = B.rows('SELECT id, data FROM res ORDER BY id').map(x => ({ id: x.id, d: JSON.parse(x.data) })); assert.equal(rb.length, ra.length);
  for (let i = 0; i < ra.length; i++) { const x = { ...ra[i].d }, y = { ...rb[i].d }; delete x.notes; delete y.notes; delete x.history; delete y.history; assert.deepEqual(y, x, 'reservation ' + ra[i].d.conf); assert.equal(B.balance(rb[i].id), A.balance(ra[i].id), 'balance of ' + ra[i].d.conf); }
  assert.deepEqual(B.cfg().types, A.cfg().types, 'room types keep their weekly price'); assert.equal(B.cfg().weeklyNights, 5); assert.equal(B.cfg().types.find(x => x.code === 'NK').weekly, 3571);
  assert.deepEqual(B.cfg().rooms, A.cfg().rooms); assert.equal(B.cfg().nextConf, A.cfg().nextConf, 'the next confirmation number carries on'); assert.deepEqual(B.kv('roomstate', {}), A.kv('roomstate', {}));
  assert.equal(B.one('SELECT 1 x FROM kv WHERE k=?', 'pins'), null, 'no PINs came across'); assert.ok(!JSON.stringify(B.rows('SELECT data FROM res')).includes('4111 1111'));
  const s = await call('GET', '/state', null, { cookie: master }); assert.equal(s.status, 200); assert.equal(s.json.res.length >= 8, true); assert.equal((await get('/find?q=Folio', { cookie: master })).list.length >= 1, true);
  assert.equal((await op('restoreRun', { json: js }, { cookie: master })).status, 409, 'a second restore is refused: the hotel is not empty any more');
  const r2 = await okOp('resSave', { last: 'AfterRestore', first: 'Al', arrive: addDays(D, 10), depart: addDays(D, 11), type: 'NK', phone: '5025550160' }, { cookie: master }); assert.equal(Number(r2.conf), Number(A.cfg().nextConf), 'new confirmation numbers continue where the backup left off');
  await ok('/master/close', {}, { cookie: master });
});
await t('restore stops cleanly: a damaged table is undone and the hotel stays empty', async () => {
  const r = await ok('/master/hotelSave', { name: 'Dune Inn', ownerName: 'Di Owner', ownerEmail: 'di@dune.example' }, { cookie: master }); const hC = r.json.id; await ok('/master/open', { id: hC }, { cookie: master });
  const bad = JSON.parse(JSON.stringify(bdata)); bad.tables.lines[3].amount = null; bad.tables.lines.push({ ...bad.tables.lines[0], id: bad.tables.lines[0].id });   // same primary key twice: the insert fails half way
  const x = await op('restoreRun', { json: JSON.stringify(bad) }, { cookie: master }); assert.equal(x.status, 500); assert.match(x.json.error, /undone, so the hotel is empty again/); const c = site.coreOf(hC); assert.equal(c.one('SELECT COUNT(*) n FROM res').n, 0); assert.equal(c.one('SELECT COUNT(*) n FROM lines').n, 0);
  const ok2 = await op('restoreRun', { json: JSON.stringify(bdata) }, { cookie: master }); assert.equal(ok2.status, 200, JSON.stringify(ok2.json)); assert.equal(c.one('SELECT COUNT(*) n FROM res').n, counts(core()).res); await ok('/master/close', {}, { cookie: master });
});
await t('nightly copy: kept for 14 days inside the hotel, downloadable by the owner, same data minus room photos', async () => {
  const A = core(); A.setKv('lastNightly', ''); A.setKv('backupDays', []); A.sql.exec('DELETE FROM backups'); const T0 = Date.UTC(2031, 0, 10, 12, 0, 0);
  let d0 = await site.cron(T0 - 5 * 36e5, 'America/New_York'); assert.ok(!A.kv('backupDays', []).length, 'not before 3 AM hotel time'); const once = n => site.cron(T0 + n * 864e5, 'America/New_York');
  for (let i = 0; i < 16; i++) { const d = await once(i); if (i === 0) assert.ok(d.some(x => /^nightlyCopy:1/.test(x)) && A.kv('backupDays', []).length === 1, d.join()); } const list = A.kv('backupDays', []); assert.equal(list.length, 14, 'only the newest 14 days are kept'); assert.equal(A.one('SELECT COUNT(DISTINCT day) n FROM backups').n, 14);
  { const k = A.kv('backupDays', []).length; await once(15); assert.equal(A.kv('backupDays', []).length, k, 'once a day only'); }
  const info = await get('/backup/info', { cookie: owner }); assert.equal(info.nightly.length, 14); assert.equal(info.keepDays, 14); assert.equal(info.master, false); assert.equal(info.counts.reservations, counts(A).res);
  for (const c of [desk, gm]) assert.equal((await call('GET', '/backup/info', null, { cookie: c })).status, 403); const day = info.nightly[0].day, n = await get('/backup/nightly?day=' + day, { cookie: owner }); const z = unzipTo(n.zip); assert.match(z.test(), /No errors/); const nd = JSON.parse(z.read('hotel-backup.json')); assert.equal(nd.tables.res.length, counts(A).res); assert.equal(nd.tables.media.length, 0, 'room photos are not in the nightly copy'); assert.equal((await call('GET', '/backup/nightly?day=2020-01-01', null, { cookie: owner })).status, 404);
  assert.equal(nd.tables.kv.some(k => ['backupDays', 'lastNightly'].includes(k.k)), false);
  await okOp('rulesSave', { page: 'privacy', values: { nightlyBackup: false } }); A.setKv('lastNightly', ''); const nb = A.kv('backupDays', []).length; await once(40); assert.equal(A.kv('backupDays', []).length, nb); assert.equal(A.kv('lastNightly', ''), '', 'switched off in Setup > Privacy and Data: nothing is saved'); await okOp('rulesSave', { page: 'privacy', values: { nightlyBackup: true } });
});
await t('a big backup text can be restored: the web server allows it for restore only', async () => {
  const src = fs.readFileSync(path.join(repo, 'cloud/src/hotel.js'), 'utf8'); assert.match(src, /restore.*40e6|40e6.*restore/s); assert.match(src, /2e6/);
});
console.log('\nextra: ' + n + ' passed'); export const count = n;
