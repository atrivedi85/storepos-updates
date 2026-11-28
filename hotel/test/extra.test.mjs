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
