// Hotel Desk: tests for AI Check-in (Dec 2026): a photo of an ID plus a sentence ("king for a week") becomes a card a person confirms.
//   cloud/src/hotel-ai.js (rules), hotel-precheck.js (ID photo storage, viewing, clean-up), hotel-backup.js (backup), pos.js (the internal AI path, tested in cloud/test/hotel-ai.test.mjs)
// The AI PC is a STAND-IN here (site.ai): it answers from a script and records what it was asked. No real guest, ID or photo is used: every name, number and picture below is made up.
// Runs by itself:  node --no-warnings hotel/test/aicheckin.test.mjs "$PWD"      and also at the end of api.test.mjs.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
const PC = await import(path.join(repo, 'cloud/src/hotel-precheck.js')), BK = await import(path.join(repo, 'cloud/src/hotel-backup.js')), AI = await import(path.join(repo, 'cloud/src/hotel-ai.js'));
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async (p, opt) => { const r = await call('GET', p, null, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const IN = ['buffer', 'signed', 'inspect'];

// a made-up "photo": a few JPEG header bytes and filler. IMG_MARK is a piece of its text form that must never turn up in a log.
const jpg = (n, fill = 9) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, fill)]).toString('base64');
const IMG = jpg(6000, 0x41), IMG_B64 = IMG.split(',')[1], IMG_MARK = IMG_B64.slice(400, 480);
// what the stand-in AI PC says. vision = the fields it "read" off a made-up ID (it also "reads" a birth date, which is now kept, and sex, which must be thrown away).
const FIELDS = [{ label: 'Last Name', value: 'SAMPLEFIELD' }, { label: 'First Name', value: 'ALEXA' }, { label: 'Address', value: '100 TEST STREET, EXAMPLEVILLE, KY 40000' }, { label: 'DOB', value: '01/02/1990' }, { label: 'Date of Birth', value: '1990-01-02' }, { label: 'Sex', value: 'F' },
  { label: 'DLN', value: 'T123-456-789' }, { label: 'Exp', value: '12/31/2029' }, { label: 'Class', value: 'D' }];
const script = { vision: () => ({ title: 'Kentucky Driver License', summary: 'A sample driver license', review: '', fields: FIELDS }), text: () => ({ answer: JSON.stringify({ roomType: 'NK', nights: 7, adults: 2, children: 0 }) }) };
site.ai = async (kind, body) => { seen.push({ kind, body }); return script[kind](body); };
const seen = [];
let master, owner, gm, desk, night, hk, hks, hotelA, hotelB, D; const core = () => site.coreOf(hotelA), coreB = () => site.coreOf(hotelB); const st = async c => (await call('GET', '/state', null, c ? { cookie: c } : {})).json;
const read = (body, opt) => call('POST', '/ai/read', body, opt), plan = (q, opt) => call('GET', '/ai/plan?' + new URLSearchParams(q), null, opt);
const counts = () => ({ res: core().one('SELECT COUNT(*) n FROM res').n, files: core().one('SELECT COUNT(*) n FROM pcfiles').n });

await t('setup: a hotel with the 55-room starter, a weekly price on King (80.00 normal, 50.00 weekly from 7 nights), owner, manager, desk, night, housekeeping', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  let r = await ok('/master/hotelSave', { name: 'Birch Inn', ownerName: 'Bea Owner', ownerEmail: 'bea@birch.example', template: 'ky55' }, { cookie: master }); hotelA = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'beaowner12345' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@birch.example', 'Gus GM', 'manager'); desk = await mk('desk@birch.example', 'Dot Desk', 'desk'); night = await mk('night@birch.example', 'Nan Night', 'night'); hk = await mk('maid@birch.example', 'Mo Maid', 'hk'); hks = await mk('sup@birch.example', 'Sue Supervisor', 'hks');
  r = await ok('/master/hotelSave', { name: 'Cedar Lodge', ownerName: 'Cy Owner', ownerEmail: 'cy@cedar.example' }, { cookie: master }); hotelB = r.json.id;
  D = (await st()).config.bdate; const c0 = (await st()).config; await okOp('configSave', { config: { weeklyNights: 7, types: c0.types.map(x => ({ ...x, weekly: x.code === 'NK' ? 5000 : 0 })) } });
  assert.equal(c0.types.find(x => x.code === 'NK').rate, 8000);
});

await t('a license prints the family name first: "TRIVEDI ARPIT DILIPKUMAR" is last Trivedi, first Arpit (not the other way round)', async () => {
  const lic = { title: 'Indiana Operator License', summary: 'driver license' }, nm = (name, x) => { const g = AI.mapId({ ...(x || lic), fields: [{ label: 'Name', value: name }] }); return g.last + '|' + g.first; };
  assert.equal(nm('TRIVEDI ARPIT DILIPKUMAR'), 'Trivedi|Arpit'); assert.equal(nm('TRIVEDI\nARPIT DILIPKUMAR'), 'Trivedi|Arpit'); assert.equal(nm('VAN DYKE / MARY ANN'), 'Van Dyke|Mary'); assert.equal(nm('SMITH JOHN'), 'Smith|John');
  assert.equal(nm('Trivedi, Arpit Dilipkumar'), 'Trivedi|Arpit'); assert.equal(nm('JOHN MICHAEL SMITH', { title: 'United States Passport' }), 'Smith|John');
  const g = AI.mapId({ ...lic, fields: [{ label: 'Last Name', value: 'TRIVEDI' }, { label: 'First Name', value: 'ARPIT DILIPKUMAR' }, { label: 'Middle Name', value: 'DILIPKUMAR' }] }); assert.equal(g.last + '|' + g.first, 'Trivedi|Arpit');
});
await t('room-type shorthand: NK = non-smoking king, NKS = non-smoking king suite, plus plain words', async () => {
  const c = { types: [{ code: 'NK', name: 'Non-Smoking King' }, { code: 'NKS', name: 'Non-Smoking King Suite' }, { code: 'NDD', name: 'Non-Smoking Two Doubles' }, { code: 'NDDS', name: 'Non-Smoking Two Doubles Suite' }, { code: 'NHK', name: 'Non-Smoking Accessible King' }, { code: 'K', name: 'King' }],
    rooms: [{ no: '101', type: 'NK' }, { no: '102', type: 'NKS' }, { no: '103', type: 'NDD' }, { no: '104', type: 'NDDS' }, { no: '105', type: 'NHK' }] };
  for (const [q, want] of [['NK', 'NK'], ['check in an nk for 2 nights', 'NK'], ['NKS', 'NKS'], ['nks 3 nights', 'NKS'], ['king suite', 'NKS'], ['a king', 'NK'], ['two doubles', 'NDD'], ['2 doubles suite', 'NDDS'], ['accessible king', 'NHK'], ['handicap king', 'NHK']])
    assert.equal(AI.typeMatch(q, c), want, q);
  assert.equal(AI.localIntent('NK for 2 nights', c).type, 'NK'); assert.equal(AI.localIntent('NKS for a week', c).type, 'NKS');
});
await t('the AI PC is off: a clear message, nothing is made', async () => {
  const standIn = site.ai; site.ai = async () => { const e = new Error('x'); e.off = true; throw e; };
  const c0 = counts(); let r = await read({ image: IMG, text: 'king for a week' }); assert.equal(r.status, 200); assert.equal(r.json.ok, false); assert.equal(r.json.offline, true); assert.equal(r.json.error, 'The AI PC is off. Check in the usual way.'); assert.deepEqual(counts(), c0);
  site.ai = async () => { const e = new Error('The AI PC needs its program updated before it can read pictures.'); e.update = true; throw e; }; r = await read({ image: IMG, text: '' }); assert.equal(r.json.ok, false); assert.match(r.json.error, /needs its program updated/);
  site.ai = async () => { throw new Error('Ollama: model not loaded'); }; r = await read({ image: IMG }); assert.equal(r.json.ok, false); assert.match(r.json.error, /could not read this just now/); assert.match(r.json.error, /Check in the usual way/);
  site.ai = standIn;
});

await t('read an ID and "king for a week": guest fields, King, 7 nights, the weekly price, a ready room, tax and total; nothing is saved; the birth date is read, sex is thrown away', async () => {
  await okOp('roomCond', { rooms: ['102'], cond: 'D' }); await okOp('roomCond', { rooms: ['107'], cond: 'C' });   // 128 is the first Ready King room
  seen.length = 0; const c0 = counts(), r = await read({ image: IMG, text: 'King for a week' }); assert.equal(r.status, 200, JSON.stringify(r.json)); const j = r.json;
  assert.equal(j.ok, true); assert.equal(j.idRead, true); assert.deepEqual(j.guest, { first: 'Alexa', last: 'Samplefield', addr1: '100 Test Street', city: 'Exampleville', state: 'KY', zip: '40000', country: 'United States', guestId: 'T123-456-789', dob: '1990-01-02' });
  assert.equal(j.idType, 'Driver license'); assert.equal(j.expires, '2029-12-31');
  assert.ok(!/"sex"|"F"/i.test(JSON.stringify(j)), 'sex is not in the answer'); assert.equal(j.guest.dob, '1990-01-02');
  assert.deepEqual(seen.map(x => x.kind), ['vision', 'text']); assert.equal(seen[0].body.image, IMG_B64); assert.ok(!/1990|birth/i.test(JSON.stringify(seen[1])), 'the text AI never sees the ID or the date of birth'); assert.match(seen[1].body.question, /King for a week/); assert.match(seen[1].body.context, /NK \| King \| sleeps/);
  const p = j.plan; assert.equal(p.type, 'NK'); assert.equal(p.nights, 7); assert.equal(p.arrive, D); assert.equal(p.depart, addDays(D, 7)); assert.equal(p.adults, 2); assert.equal(p.weekly, true); assert.equal(p.rate, 5000); assert.equal(p.subtotal, 35000);
  assert.equal(p.tax, 7 * (312 + 150 + 50)); assert.equal(p.total, 35000 + 3584); assert.equal(p.room, '128', 'a Ready room before the Clean and Dirty ones'); assert.deepEqual(p.rooms.slice(0, 3).map(x => [x.no, x.cond]), [['128', 'R'], ['131', 'R'], ['134', 'R']]); assert.ok(p.rooms.every(x => x.no !== '102' || x.cond === 'D'));
  assert.equal(p.rooms.at(-1).cond, 'D', 'the dirty room is last'); assert.deepEqual(counts(), c0, 'nothing is saved by reading');
  assert.ok(j.intent.assumed.length === 0 && j.types.some(x => x.code === 'NK'));
});

await t('the same sentence for 6 nights: normal price, no weekly flag; a typed rate wins; rooms already taken are not offered', async () => {
  let p = (await plan({ type: 'NK', nights: 6, adults: 2 })).json.plan; assert.equal(p.weekly, false); assert.equal(p.rate, 8000); assert.equal(p.subtotal, 48000);
  p = (await plan({ type: 'NK', nights: 7, adults: 2 })).json.plan; assert.equal(p.weekly, true); assert.equal(p.rate, 5000);
  p = (await plan({ type: 'NK', nights: 7, adults: 2, rate: '4500' })).json.plan; assert.equal(p.weekly, false); assert.equal(p.custom, true); assert.equal(p.rate, 4500); assert.equal(p.subtotal, 31500);
  p = (await plan({ type: 'NK', nights: 2, room: '131' })).json.plan; assert.equal(p.room, '131', 'a room picked from the list is kept');
  await okOp('resSave', { last: 'Taken', first: 'Tom', arrive: D, depart: addDays(D, 3), type: 'NK', room: '128' }); await okOp('blockAdd', { room: '131', start: D, end: addDays(D, 1), reason: 'paint' });
  p = (await plan({ type: 'NK', nights: 7 })).json.plan; assert.ok(!p.rooms.some(x => x.no === '128' || x.no === '131'), 'a booked room and an out-of-order room are left out'); assert.equal(p.room, '134');
  assert.equal((await plan({ type: 'NOPE', nights: 2 })).status, 400); assert.equal((await plan({ type: 'NK', nights: 0 })).status, 400); assert.equal((await plan({ type: 'NK', nights: 400 })).status, 400);
  const w = (await plan({ type: 'NK', nights: 2, adults: 5 })).json.plan; assert.equal(w.warnings.length, 0, 'no limit set for this type, so no warning');
});

await t('room types with no rooms are never picked (One life: old empty "K · King" next to "NK · King"); a code the clerk typed wins over the AI', async () => {
  const c = { bdate: '2026-12-04', types: [{ code: 'K', name: 'King' }, { code: 'QQ', name: 'Two Queens' }, { code: 'NK', name: 'King' }, { code: 'NDD', name: 'Two Doubles' }, { code: 'NKS', name: 'King Suite' }], rooms: [{ no: '101', type: 'NK' }, { no: '102', type: 'NDD' }, { no: '103', type: 'NKS' }] };
  assert.deepEqual(AI.liveTypes(c).map(t => t.code), ['NK', 'NDD', 'NKS']);
  assert.equal(AI.checkIntent({ roomType: 'King', nights: 2 }, c, 'check them in for the NK').type, 'NK');
  assert.equal(AI.checkIntent({ roomType: 'K', nights: 2 }, c, 'check them in for the NK').type, 'NK', 'the typed code beats the AI');
  assert.equal(AI.checkIntent({ roomType: 'King', nights: 2 }, c, 'a king for two nights').type, 'NK', 'the name finds the type that has rooms');
  assert.equal(AI.checkIntent({ roomType: 'NK' }, c, 'NKS for a week').type, 'NKS', 'NKS is not read as NK');
  assert.equal(AI.checkIntent({}, c, 'two queens 3 nights').type, '', 'an empty type is not offered');
});
await t('an unknown room type is not guessed: the card asks; plain-rule reading of the sentence works when the AI answers badly', async () => {
  const keep = script.text;
  script.text = () => ({ answer: JSON.stringify({ roomType: 'PRESIDENTIAL', nights: 3, adults: 1, children: 0 }) }); let j = (await read({ text: 'presidential 3 nights' })).json; assert.equal(j.ok, true); assert.equal(j.needType, true); assert.equal(j.plan, null); assert.match(j.notes.join(' '), /could not match "PRESIDENTIAL"/); assert.equal(j.intent.nights, 3);
  script.text = () => ({ answer: 'Sure! I think a king room would be nice.' }); j = (await read({ text: 'NQQ 3 nights 2 adults 1 child' })).json; assert.equal(j.needType, undefined); assert.equal(j.plan.type, 'NQQ'); assert.equal(j.plan.nights, 3); assert.equal(j.plan.adults, 2); assert.equal(j.plan.children, 1); assert.equal(j.plan.weekly, false); assert.equal(j.plan.rate, 8500);
  script.text = () => ({ answer: JSON.stringify({ roomType: 'king suite', nights: null, departure: addDays(D, 14), adults: 99, children: -1 }) }); j = (await read({ text: 'king suite 2 weeks' })).json; assert.equal(j.plan.type, 'SNK', 'matched by name'); assert.equal(j.plan.nights, 14, 'the departure date gives the nights'); assert.equal(j.plan.adults, 1, 'a silly number of adults is ignored'); assert.equal(j.plan.children, 0);
  script.text = () => ({ answer: JSON.stringify({ roomType: 'NK', nights: 9999, adults: 2 }) }); j = (await read({ text: 'king' })).json; assert.equal(j.plan.nights, 1); assert.deepEqual(j.intent.assumed.includes('nights'), true); assert.match(j.notes.join(' '), /used 1 night/);
  script.text = () => { const e = new Error('model busy'); throw e; }; j = (await read({ text: 'king suite 2 weeks 2 adults' })).json; assert.equal(j.ok, true); assert.equal(j.plan.type, 'SNK'); assert.equal(j.plan.nights, 14); assert.equal(j.plan.adults, 2);
  script.text = keep; j = (await read({ image: IMG })).json; assert.equal(j.needType, true, 'a photo alone: the card asks for the room type'); assert.equal(j.idRead, true); assert.equal(j.intent.type, '');
  assert.equal((await read({})).status, 400); assert.equal((await read({ image: 'data:image/png;base64,iVBORw0KGgo=' })).status, 400); assert.equal((await read({ image: 'data:image/jpeg;base64,' + Buffer.from('not a picture').toString('base64') })).status, 400); assert.equal((await read({ image: jpg(900 * 1024) })).status, 413);
});

await t('Check in now: the stay is made and checked in with the usual rules (weekly price on every night, the room), the ID photo is kept, nothing about a card', async () => {
  const c0 = counts(), r = await okOp('aiCheckIn', { mode: 'now', last: 'Samplefield', first: 'Alexa', addr1: '100 Test Street', city: 'Exampleville', state: 'KY', zip: '40000', country: 'United States', guestId: 'T123-456-789', phone: '502-555-0188', type: 'NK', room: '134', nights: 7, adults: 2, children: 0, rate: null, idImage: IMG, idType: 'Driver license', idExpires: '2029-12-31', read: true, dirtyOk: false, ok: IN });
  const x = core().getRes(r.id); assert.equal(r.mode, 'now'); assert.equal(x.status, 'inhouse'); assert.equal(x.room, '134'); assert.equal(x.arrive, D); assert.equal(x.depart, addDays(D, 7)); assert.equal(x.last, 'Samplefield'); assert.equal(x.guestId, 'T123-456-789'); assert.equal(x.wk, true); assert.deepEqual(Object.values(x.rates), Array(7).fill(5000));
  assert.equal(x.aiId, true); assert.ok(!x.aiReady); assert.equal(x.ai.by, 'Bea Owner'); assert.equal(x.ai.read, true); assert.match(x.history.map(h => h.what).join('|'), /AI Check-in: guest details read from an ID photo by the AI and checked by Bea Owner/); assert.match(x.history.map(h => h.what).join('|'), /Checked in to 134/);
  assert.equal(core().one("SELECT COUNT(*) n FROM pcfiles WHERE res=? AND kind='aiid'", r.id).n, 1); assert.equal(counts().res, c0.res + 1); assert.ok(!('cardLast4' in x) || !x.cardLast4); assert.equal(core().balance(r.id), 0, 'payment is the normal folio step: nothing is charged by the AI');
  assert.equal(core().one("SELECT COUNT(*) n FROM pcfiles WHERE res=? AND kind='id'", r.id).n, 0, 'kept as its own kind of picture, apart from the ones guests send online');
});

await t('a check-in that the rules stop leaves nothing behind (room already taken: 409; confirmation numbers are not wasted)', async () => {
  const c0 = counts(), conf0 = core().cfg().nextConf; let r = await op('aiCheckIn', { mode: 'now', last: 'Late', first: 'Lou', type: 'NK', room: '134', nights: 2, adults: 1, idImage: IMG, ok: IN }); assert.equal(r.status, 409, JSON.stringify(r.json));
  r = await op('aiCheckIn', { mode: 'save', last: 'Late', first: 'Lou', type: 'NK', room: '134', nights: 2, adults: 1, idImage: IMG }); assert.equal(r.status, 409);
  await okOp('roomCond', { rooms: ['140'], cond: 'D' }); r = await op('aiCheckIn', { mode: 'now', last: 'Dirty', first: 'Dan', type: 'NK', room: '140', nights: 1, adults: 1, idImage: IMG, ok: IN }); assert.equal(r.status, 412); assert.match(r.json.error, /dirty/);
  assert.deepEqual(counts(), c0); assert.equal(core().cfg().nextConf, conf0); await okOp('roomCond', { rooms: ['140'], cond: 'R' });
  for (const bad of [{ mode: 'x' }, { type: 'NOPE' }, { nights: 0 }, { last: '' }, { room: '' }, { idImage: 'data:image/png;base64,iVBORw0KGgo=' }]) assert.equal((await op('aiCheckIn', { mode: 'save', last: 'Bad', type: 'NK', room: '140', nights: 1, ...bad })).status, 400, JSON.stringify(Object.keys(bad)));
  assert.deepEqual(counts(), c0);
});

let savedId;
await t('Save for the desk: a reservation for today with the room, NOT checked in, flagged "ready at desk (AI)"; the desk later checks it in the normal way and the flag goes', async () => {
  const c0 = counts().res, r = await okOp('aiCheckIn', { mode: 'save', last: 'Phoneside', first: 'Pat', guestId: 'S999', type: 'NQQ', room: '103', nights: 3, adults: 2, children: 1, rate: null, idImage: IMG, read: true }); savedId = r.id;
  const x = core().getRes(r.id); assert.equal(x.status, 'reserved'); assert.equal(x.room, '103'); assert.equal(x.aiReady, true); assert.equal(x.aiId, true); assert.equal(x.arrive, D); assert.equal(x.depart, addDays(D, 3)); assert.equal(x.children, 1); assert.equal(x.wk, false); assert.deepEqual(Object.values(x.rates), Array(3).fill(8500)); assert.equal(counts().res, c0 + 1);
  const s = await st(); const row = s.res.find(q => q.id === r.id); assert.equal(row.aiReady, true, 'the screens get the flag (badge on Arrivals, Home, Find)'); assert.equal(row.status, 'reserved'); assert.equal(s.stats.arrivalsLeft >= 1, true);
  const f = (await get('/find?q=PHONESIDE')).list.find(q => q.id === r.id); assert.equal(f.aiReady, true);
  assert.equal((await get('/pcfile?id=' + r.id + '&kind=aiid')).dataUrl, IMG, 'opening it at the PC shows the same ID photo');
  await okOp('roomCond', { rooms: ['103'], cond: 'R' }); await okOp('checkIn', { id: r.id, ok: IN }); const y = core().getRes(r.id); assert.equal(y.status, 'inhouse'); assert.ok(!y.aiReady, 'checked in: no more "ready at desk"'); assert.equal(y.aiId, true, 'the ID photo stays on file');
  const x2 = (await okOp('aiCheckIn', { mode: 'save', last: 'Cancelme', first: 'Cy', type: 'NK', room: '202', nights: 1, adults: 1 })).id; await okOp('cancel', { id: x2, reason: 'changed mind' }); assert.ok(!core().getRes(x2).aiReady);
});

await t('guest history points at the ID on file (the guest profile reference)', async () => {
  const h = await get('/guest?last=Phoneside&first=Pat'); assert.equal(h.idRes, savedId); assert.equal(h.idOn, D); const none = await get('/guest?last=Taken&first=Tom'); assert.equal(none.idRes, 0);
});

await t('who may use it: owner, manager, desk and night yes; housekeeping and the housekeeping supervisor no (reading, price, saving, ID photo)', async () => {
  for (const [who, c] of [['owner', owner], ['manager', gm], ['desk', desk], ['night', night]]) { assert.equal((await read({ text: 'king 2 nights' }, { cookie: c })).status, 200, who + ' reads'); assert.equal((await plan({ type: 'NK', nights: 2 }, { cookie: c })).status, 200, who + ' prices'); assert.equal((await call('GET', '/pcfile?id=' + savedId + '&kind=aiid', null, { cookie: c })).status, 200, who + ' views the ID'); }
  for (const [who, c] of [['hk', hk], ['hks', hks]]) {
    assert.equal((await read({ text: 'king 2 nights' }, { cookie: c })).status, 403, who + ' cannot read'); assert.equal((await plan({ type: 'NK', nights: 2 }, { cookie: c })).status, 403, who + ' cannot price');
    const x = await op('aiCheckIn', { mode: 'save', last: 'Sneaky', type: 'NK', room: '202', nights: 1, idImage: IMG }, { cookie: c }); assert.equal(x.status, 403, who + ' cannot save');
    for (const k of ['aiid', 'id']) assert.equal((await call('GET', '/pcfile?id=' + savedId + '&kind=' + k, null, { cookie: c })).status, 403, who + ' cannot view an ID photo (' + k + ')');
    assert.equal((await op('pcClear', { id: savedId, kind: 'aiid' }, { cookie: c })).status, 403, who + ' cannot remove one');
  }
  assert.equal((await call('GET', '/pcfile?id=' + savedId + '&kind=aiid', null, { cookie: '' })).status, 401);
  assert.equal(core().one("SELECT COUNT(*) n FROM res WHERE name LIKE 'SNEAKY%'").n, 0);
});

await t('every look at an ID photo is written down (who, when) on the reservation and in the hotel\'s log; the picture is never in them', async () => {
  const before = core().getRes(savedId).history.filter(h => /Looked at the ID photo \(AI Check-in\)/.test(h.what)).length, L0 = core().rows("SELECT * FROM log WHERE line LIKE 'looked at the ID photo of %'").length;
  await get('/pcfile?id=' + savedId + '&kind=aiid', { cookie: desk }); await get('/pcfile?id=' + savedId + '&kind=aiid', { cookie: gm });
  const h = core().getRes(savedId).history.filter(x => /Looked at the ID photo \(AI Check-in\)/.test(x.what)); assert.equal(h.length, before + 2); assert.deepEqual(h.slice(-2).map(x => x.by), ['Dot Desk', 'Gus GM']); assert.ok(h.at(-1).at > 0);
  const lg = core().rows("SELECT * FROM log WHERE line LIKE 'looked at the ID photo of %' ORDER BY id"); assert.equal(lg.length, L0 + 2); assert.deepEqual(lg.slice(-2).map(x => x.user), ['Dot Desk', 'Gus GM']); assert.ok(lg.at(-1).at > 0);
});

await t('every AI call is in the log (who, when, what kind) and no picture is in any log, history or setting', async () => {
  const lg = core().rows("SELECT user, line FROM log WHERE line LIKE 'AI Check-in:%'"); assert.ok(lg.some(x => x.user === 'Bea Owner' && /asked the AI PC to read an ID photo and an instruction/.test(x.line))); assert.ok(lg.some(x => x.user === 'Dot Desk')); assert.ok(lg.some(x => /checked in .* room 134/.test(x.line)) && lg.some(x => /saved for the desk .* room 103/.test(x.line)));
  const all = ['log', 'setlog', 'hklog', 'signins', 'chlog', 'kv', 'res', 'audits', 'auditpack'].map(tb => core().rows('SELECT * FROM ' + tb).map(r => JSON.stringify(r)).join('\n')).join('\n');
  assert.ok(!all.includes(IMG_MARK) && !all.includes(IMG_B64.slice(0, 120)), 'no picture text anywhere but the stored ID photo'); assert.ok(!/01\/02\/1990/.test(all), 'the raw birth date text was never kept (only the clean date on a reservation that was saved with it)');
  assert.equal(core().rows('SELECT * FROM pcfiles').every(f => f.data === IMG_B64 || f.kind === 'sig'), true);
});

await t('ID photo retention: 0 days (the default) keeps it; with 30 days it is deleted 30 days after check-out, and at once for a cancelled stay; the stay and the guest stay', async () => {
  const c = core().cfg(); assert.equal(c.rules.privacy.aiIdDays, 0); const has = id => !!core().one("SELECT 1 x FROM pcfiles WHERE res=? AND kind='aiid'", id);
  const out = (await okOp('aiCheckIn', { mode: 'now', last: 'Leaver', first: 'Lee', type: 'NQQ', room: '105', nights: 2, adults: 1, idImage: IMG, ok: IN })).id; await okOp('checkOut', { id: out, force: true });
  const can = (await okOp('aiCheckIn', { mode: 'save', last: 'Cancelled', first: 'Cass', type: 'NQQ', room: '105', nights: 1, adults: 1, idImage: IMG })).id; await okOp('cancel', { id: can, reason: 'test' });
  const later = days => { const cc = core().cfg(); cc.bdate = addDays(D, days); core().setKv('config', cc); return PC.pcCleanup(core(), core().cfg()); };
  assert.equal(has(out), true); assert.equal(has(can), false, 'a cancelled stay loses it at once'); assert.equal(later(400), 0, 'with 0 days nothing else is deleted'); assert.equal(has(out), true, 'keep for ever');
  { const cc = core().cfg(); cc.bdate = D; core().setKv('config', cc); } await okOp('rulesSave', { page: 'privacy', values: { aiIdDays: 30 } }); assert.equal(core().cfg().rules.privacy.aiIdDays, 30);
  assert.equal((await op('rulesSave', { page: 'privacy', values: { aiIdDays: 9999 } })).status, 400, 'too big a number is refused');
  const dep = core().getRes(out).depart; assert.equal(later(0), 0); assert.equal(has(out), true); { const cc = core().cfg(); cc.bdate = addDays(dep, 29); core().setKv('config', cc); } assert.equal(PC.pcCleanup(core(), core().cfg()), 0, 'day 29: still kept'); assert.equal(has(out), true);
  { const cc = core().cfg(); cc.bdate = addDays(dep, 30); core().setKv('config', cc); } assert.equal(PC.pcCleanup(core(), core().cfg()) >= 1, true, 'day 30: deleted'); assert.equal(has(out), false); const y = core().getRes(out); assert.equal(y.aiId, false); assert.equal(y.status, 'out'); assert.equal(y.last, 'Leaver'); assert.match(y.history.at(-1).what, /ID photo removed \(the ID photo was kept 30 days after check-out\)/); assert.equal(y.history.at(-1).by, 'timer');
  assert.equal(has(savedId), true, 'a guest still in the house keeps theirs');
  { const cc = core().cfg(); cc.bdate = D; core().setKv('config', cc); } await okOp('rulesSave', { page: 'privacy', values: { aiIdDays: 0 } });
});

await t('the night audit also runs the clean-up (not only the daily timer)', async () => {
  await okOp('rulesSave', { page: 'privacy', values: { aiIdDays: 1 } }); const x = (await okOp('aiCheckIn', { mode: 'now', last: 'Audited', first: 'Al', type: 'NQQ', room: '105', nights: 1, adults: 1, idImage: IMG, ok: IN, dirtyOk: true })).id; await okOp('checkOut', { id: x, force: true });
  const has = () => core().rows("SELECT 1 FROM pcfiles WHERE res=? AND kind='aiid'", x).length; assert.equal(has(), 1);
  let au = await op('nightAudit', { date: core().cfg().bdate, override: { why: 'test' } }, { cookie: owner }); assert.equal(au.status, 200, JSON.stringify(au.json).slice(0, 300)); assert.equal(has(), 1, 'one day later is not enough');
  au = await op('nightAudit', { date: core().cfg().bdate, override: { why: 'test' } }, { cookie: owner }); assert.equal(au.status, 200, JSON.stringify(au.json).slice(0, 300)); assert.equal(has(), 0, 'the audit that moves the date past the limit removes it');
  await okOp('rulesSave', { page: 'privacy', values: { aiIdDays: 0 } }); D = core().cfg().bdate;
});

let bk, js;
await t('backup keeps the ID photos (the owner\'s download), the nightly copy does not; restore into an empty hotel brings the photos back and the same rules still apply', async () => {
  const kept = core().rows("SELECT res, kind, data FROM pcfiles WHERE kind='aiid' ORDER BY res"); assert.ok(kept.length >= 2);
  bk = await get('/backup/download', { cookie: owner }); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdai-')); fs.writeFileSync(path.join(dir, 'b.zip'), Buffer.from(bk.zip, 'base64')); execFileSync('unzip', ['-q', '-o', path.join(dir, 'b.zip'), '-d', path.join(dir, 'x')]); js = fs.readFileSync(path.join(dir, 'x', 'hotel-backup.json'), 'utf8');
  const data = JSON.parse(js); assert.deepEqual(data.tables.pcfiles.filter(f => f.kind === 'aiid').map(f => f.res).sort((a, b) => a - b), kept.map(f => f.res)); assert.equal(data.idPhotosLeftOut, 0); assert.equal(data.tables.pcfiles.find(f => f.kind === 'aiid').data, IMG_B64);
  assert.ok(!fs.readdirSync(path.join(dir, 'x')).filter(f => f.endsWith('.csv')).some(f => fs.readFileSync(path.join(dir, 'x', f), 'utf8').includes(IMG_MARK)), 'not in the spreadsheet files');
  BK.nightlySave(core(), D, Date.now()); const nt = JSON.parse(BK.nightlyText(core(), D)); assert.equal(nt.tables.pcfiles.filter(f => f.kind === 'aiid').length, 0, 'the 14 nightly copies leave ID photos out');
  await ok('/master/open', { id: hotelB }, { cookie: master }); const r = await op('restoreRun', { json: js }, { cookie: master }); assert.equal(r.status, 200, JSON.stringify(r.json));
  const B = coreB(), back = B.rows("SELECT res, kind, data FROM pcfiles WHERE kind='aiid' ORDER BY res"); assert.deepEqual(back, kept, 'the same photos come back, for the same reservations'); assert.equal(B.getRes(savedId).aiId, true);
  const v = await get('/pcfile?id=' + savedId + '&kind=aiid', { cookie: master }); assert.equal(v.dataUrl, IMG);
  assert.ok(B.getRes(savedId).history.some(h => /Looked at the ID photo/.test(h.what)));
});

await t('a very large pile of ID photos is cut at a size the backup can be restored with, newest first, and says so', async () => {
  const A = core(), mk = i => { A.sql.exec("INSERT INTO pcfiles(res,kind,mime,data,at) VALUES(?,?,?,?,?)", savedId + 1000 + i, 'aiid', 'image/jpeg', 'A'.repeat(6e6), Date.now() + i); };
  const resRow = A.one('SELECT data FROM res WHERE id=?', savedId); for (let i = 0; i < 6; i++) { const d = JSON.parse(resRow.data); d.id = savedId + 1000 + i; d.conf = 'X' + i; A.sql.exec('INSERT INTO res(id,status,arrive,depart,room,name,data) VALUES(?,?,?,?,?,?,?)', d.id, 'out', d.arrive, d.depart, d.room, 'BIG', JSON.stringify(d)); mk(i); }
  const data = BK.readAll(A); const n = data.tables.pcfiles.filter(f => f.kind === 'aiid').length; assert.ok(data.idPhotosLeftOut >= 1 && n >= 1, 'some were left out: ' + data.idPhotosLeftOut + ' / kept ' + n);
  assert.ok(data.tables.pcfiles.filter(f => f.kind === 'aiid').reduce((s, f) => s + f.data.length, 0) <= BK.ID_BACKUP_MAX + 6.1e6); assert.ok(data.tables.pcfiles.some(f => f.res === savedId + 1005), 'the newest photos are the ones kept');
  A.sql.exec('DELETE FROM pcfiles WHERE res>=?', savedId + 1000); A.sql.exec('DELETE FROM res WHERE id>=?', savedId + 1000);
});

await t('at most 30 AI readings a minute for one hotel (the website\'s own limit sits in front of the AI PC as well)', async () => {
  core()._rl = {}; let last = 0; const calls = seen.length; for (let i = 0; i < 40; i++) { const r = await read({ text: 'king 1 night' }, { cookie: owner }); if (r.status === 429) { last = i; break; } }
  assert.equal(last, 30, 'the 31st reading in a minute is refused'); assert.ok(seen.length - calls <= 30); const r = await read({ text: 'king' }, { cookie: owner }); assert.equal(r.status, 429); assert.match(r.json.error, /Too many AI requests/); core()._rl = {};
});

await t('the setting is on the Privacy and Data page, 0 = keep for ever', async () => {
  const v = await get('/rules', { cookie: owner }); const page = JSON.stringify(v); assert.match(page, /aiIdDays/); assert.match(page, /Delete ID photos after check-out \(days\)/);
});

/* ---------- date of birth and the youngest guest who may check in (minAge) ---------- */
const yrs = (day, n) => String(+day.slice(0, 4) - n) + day.slice(4);   // the same day, n years earlier
await t('mapId reads the date of birth (any common label, 2-digit years) and still drops sex, height, weight, eyes, hair, donor, veteran, race, organ and plain age', async () => {
  const f = (label, value) => ({ label, value }), base = [f('Last Name', 'TESTER'), f('First Name', 'TINA')];
  for (const [label, v, want] of [['Date of Birth', '1990-01-02', '1990-01-02'], ['DOB', '01/02/1990', '1990-01-02'], ['Birth Date', '3/4/1985', '1985-03-04'], ['Born', '12.31.1970', '1970-12-31'], ['DOB', '05/06/90', '1990-05-06'], ['DOB', '05/06/12', '2012-05-06']])
    assert.equal(AI.mapId({ fields: [...base, f(label, v)] }).dob, want, label + ' ' + v);
  for (const bad of ['02/30/1990', 'not a date', '1850-01-01', '12/31/2999', '']) assert.equal(AI.mapId({ fields: [...base, f('DOB', bad)] }).dob, '', 'refused: ' + bad);
  assert.equal(AI.mapId({ fields: [...base, f('Place of Birth', 'LOUISVILLE')] }).dob, '', 'a birth place is not a date');
  const g = AI.mapId({ fields: [...base, f('DOB', '01/02/1990'), f('Sex', 'F'), f('Height', "5'-06\""), f('Weight', '140 lb'), f('Eyes', 'BRO'), f('Hair', 'BLK'), f('Organ Donor', 'Y'), f('Veteran', 'Y'), f('Race', 'X'), f('Age', '36')] });
  assert.equal(g.dob, '1990-01-02'); assert.equal(g.last, 'Tester'); assert.ok(!/F|5'|140|BRO|BLK|36/.test(JSON.stringify(g).replace(/Tester|Tina/g, '')), JSON.stringify(g));
  assert.deepEqual(Object.keys(g).sort(), ['address1', 'city', 'country', 'dob', 'expires', 'first', 'idNumber', 'idType', 'issuer', 'last', 'state', 'zip']);
});

await t('resSave: dob is stored, changed, cleared; a made-up, future, too-old or non-date value is refused; the reservations CSV backup lists it', async () => {
  const mk = { last: 'Dobby', first: 'Dee', type: 'NK', arrive: D, depart: addDays(D, 1), adults: 1 };
  let r = await op('resSave', { ...mk, dob: '1990-02-03' }); assert.equal(r.status, 200, JSON.stringify(r.json)); const id = r.json.id; assert.equal(core().getRes(id).dob, '1990-02-03');
  await okOp('resSave', { id, last: 'Dobby', type: 'NK' }); assert.equal(core().getRes(id).dob, '1990-02-03', 'not sent = not changed');
  await okOp('resSave', { id, dob: '1991-04-05' }); assert.equal(core().getRes(id).dob, '1991-04-05');
  const csv = BK.makeFiles(BK.readAll(core()), {}).find(x => x.name === 'reservations.csv'); assert.ok(csv && /Date of birth/.test(csv.text) && /1991-04-05/.test(csv.text), 'the CSV has a Date of birth column');
  for (const bad of ['2030-01-01', D, '1899-12-31', '1990-02-30', '02/03/1990', 'abc']) { const x = await op('resSave', { id, dob: bad }); assert.equal(x.status, 400, bad); assert.match(x.json.error, /date of birth/i); }
  assert.equal(core().getRes(id).dob, '1991-04-05'); await okOp('resSave', { id, dob: '' }); assert.equal(core().getRes(id).dob, ''); assert.equal((await op('resSave', { ...mk, last: 'Nodob' })).status, 200);
  assert.equal((await op('resSave', { ...mk, last: 'Baddob', dob: '3000-01-01' })).status, 400);
});

const freeRoom = async () => (await get('/ai/plan?' + new URLSearchParams({ type: 'NK', nights: 1, adults: 1 }), { cookie: owner })).plan.rooms.filter(r => r.cond === 'R').pop().no;
const mkRes = async (last, dob, room) => (await okOp('resSave', { last, first: 'Test', type: 'NK', room, arrive: D, depart: addDays(D, 1), adults: 1, dob, phone: '502-555-0101', email: 'x@y.example', vehicle: 'ABC123', guestId: 'ID-' + last, payType: 'Cash' })).id;
await t('check-in of a guest under the minimum age asks a manager: desk needs a manager PIN, manager/owner can allow it; just old enough, no date of birth, or minAge 0 = no question', async () => {
  await okOp('pinSet', { pin: '4321' }, { cookie: gm }); const set = v => okOp('rulesSave', { page: 'checkin', values: { minAge: v, steps: [] } });
  assert.equal(core().cfg().rules.checkin.minAge, 21, 'the default is 21'); await set(21); const room = await freeRoom(), over = (extra, who) => op('checkIn', { room, ok: IN, ...extra }, who ? { cookie: who } : {});
  const A19 = await mkRes('Teen', yrs(D, 19), room), body = x => ({ id: A19, ...x });
  let r = await op('checkIn', body({ ok: IN })); assert.equal(r.status, 409, JSON.stringify(r.json)); assert.equal(r.json.need.key, 'underAge'); assert.equal(r.json.need.mgr, true); assert.equal(r.json.error, 'This guest is 19. The youngest guest who may check in is 21. A manager can allow it.'); assert.equal(core().getRes(A19).status, 'reserved');
  r = await op('checkIn', body({ ok: [...IN, 'underAge'] }), { cookie: desk }); assert.equal(r.status, 403, 'the desk cannot allow it alone'); assert.equal(r.json.need.pin, true);
  r = await op('checkIn', body({ ok: [...IN, 'underAge'], mpin: '0000' }), { cookie: desk }); assert.equal(r.status, 403, 'a wrong PIN');
  r = await op('checkIn', body({ ok: [...IN, 'underAge'], mpin: '4321' }), { cookie: desk }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(core().getRes(A19).status, 'inhouse');
  // a manager (or the owner) may allow it without a PIN
  const room2 = (await get('/ai/plan?' + new URLSearchParams({ type: 'NK', nights: 1, adults: 1 }), { cookie: owner })).plan.rooms.filter(x => x.cond === 'R' && x.no !== room).pop().no, B20 = await mkRes('Almost', yrs(addDays(D, 1), 21), room2);   // turns 21 tomorrow = still 20 today
  r = await op('checkIn', { id: B20, ok: IN }); assert.equal(r.status, 409); assert.match(r.json.error, /This guest is 20\./);
  r = await op('checkIn', { id: B20, ok: [...IN, 'underAge'], why: 'ok' }, { cookie: gm }); assert.equal(r.status, 200, JSON.stringify(r.json));
  // exactly 21 today: no question; no date of birth: no question; minAge 0: no question
  const room3 = (await get('/ai/plan?' + new URLSearchParams({ type: 'NK', nights: 1, adults: 1 }), { cookie: owner })).plan.rooms.filter(x => x.cond === 'R' && ![room, room2].includes(x.no)).pop().no;
  const C21 = await mkRes('Exact', yrs(D, 21), room3); assert.equal((await op('checkIn', { id: C21, ok: IN })).status, 200, '21 today is old enough');
  const rooms = (await get('/ai/plan?' + new URLSearchParams({ type: 'NK', nights: 1, adults: 1 }), { cookie: owner })).plan.rooms.filter(x => x.cond === 'R').map(x => x.no);
  const E = await mkRes('Nodob', '', rooms.pop()); assert.equal((await op('checkIn', { id: E, ok: IN })).status, 200, 'no date of birth = no check');
  await set(0); const F0 = await mkRes('Zerocheck', yrs(D, 5), rooms.pop()); assert.equal((await op('checkIn', { id: F0, ok: IN })).status, 200, 'minAge 0 = no check');
  await set(18); const G = await mkRes('Eighteen', yrs(D, 19), rooms.pop()); assert.equal((await op('checkIn', { id: G, ok: IN })).status, 200, '19 is fine when the youngest is 18');
  assert.equal((await op('rulesSave', { page: 'checkin', values: { minAge: 100 } })).status, 400); await set(21);
  assert.ok(core().getRes(A19).history.some(h => /Checked in/.test(h.what)));
});

await t('AI Check-in keeps the date of birth: saved for the desk, checked in now, a bad date is refused, an under-age guest stops "Check in now" and leaves nothing behind', async () => {
  const room = await freeRoom(); let r = await okOp('aiCheckIn', { mode: 'save', last: 'Keeper', first: 'Kay', type: 'NK', room, nights: 1, adults: 1, dob: '1990-01-02', read: true }); assert.equal(core().getRes(r.id).dob, '1990-01-02');
  assert.equal((await op('aiCheckIn', { mode: 'save', last: 'Badd', type: 'NK', room, nights: 1, dob: '2999-01-01' })).status, 400); assert.equal((await op('aiCheckIn', { mode: 'save', last: 'Badd', type: 'NK', room, nights: 1, dob: 'junk' })).status, 400);
  r = await okOp('aiCheckIn', { mode: 'save', last: 'Nodob', type: 'NK', room: await freeRoom(), nights: 1 }); assert.equal(core().getRes(r.id).dob || '', '');
  const kid = { mode: 'now', last: 'Young', first: 'Yan', type: 'NK', room: await freeRoom(), nights: 1, adults: 1, dob: yrs(D, 18), ok: IN, idImage: IMG }, c0 = counts(), conf0 = core().cfg().nextConf;
  r = await op('aiCheckIn', kid); assert.equal(r.status, 409, JSON.stringify(r.json)); assert.equal(r.json.need.key, 'underAge'); assert.match(r.json.error, /This guest is 18\. The youngest guest who may check in is 21/);
  assert.deepEqual(counts(), { res: c0.res, files: c0.files }, 'nothing left behind'); assert.equal(core().cfg().nextConf, conf0);
  r = await op('aiCheckIn', { ...kid, ok: [...IN, 'underAge'] }, { cookie: desk }); assert.equal(r.status, 403, 'the desk needs the manager PIN');
  r = await okOp('aiCheckIn', { ...kid, ok: [...IN, 'underAge'], mpin: '4321' }, { cookie: desk }); const x = core().getRes(r.id); assert.equal(x.status, 'inhouse'); assert.equal(x.dob, yrs(D, 18));
});

await t('ID photo on any reservation (op idPhotoSave): save, replace, every look is logged, housekeeping 403, the desk cannot remove but a manager can, bad pictures 400, cancel removes it, kept for ever at 0 days, repeat guest shows the earlier ID', async () => {
  const IMG2 = jpg(5000, 0x42), room = await freeRoom(), id = await mkRes('Walkerson', '', room), has = i => !!core().one("SELECT 1 x FROM pcfiles WHERE res=? AND kind='aiid'", i);
  assert.equal(core().getRes(id).aiId || false, false); assert.equal(has(id), false);
  const L0 = core().rows('SELECT * FROM log').length;
  await okOp('idPhotoSave', { id, image: IMG }, { cookie: desk }); assert.equal(has(id), true); assert.equal(core().getRes(id).aiId, true);
  assert.ok(core().getRes(id).history.some(h => h.what === 'ID photo added by Dot Desk'), 'history line names the user');
  const lg = core().rows('SELECT * FROM log').slice(L0); assert.ok(lg.some(x => /ID photo added on /.test(x.line)), 'a log line'); assert.ok(!JSON.stringify(lg).includes(IMG_MARK) && !JSON.stringify(core().getRes(id).history).includes(IMG_MARK), 'the picture is in neither');
  assert.equal(core().one("SELECT COUNT(*) n FROM pcfiles WHERE res=? AND kind='aiid'", id).n, 1);
  assert.equal((await st()).res.find(q => q.id === id).aiId, true, 'the screens get aiId (ID badge)');
  const v0 = core().getRes(id).history.filter(h => /Looked at the ID photo/.test(h.what)).length; assert.equal((await get('/pcfile?id=' + id + '&kind=aiid', { cookie: night })).dataUrl, IMG);
  assert.equal(core().getRes(id).history.filter(h => /Looked at the ID photo/.test(h.what)).length, v0 + 1, 'the view is logged');
  await okOp('idPhotoSave', { id, image: IMG2 }, { cookie: night }); assert.equal((await get('/pcfile?id=' + id + '&kind=aiid', { cookie: gm })).dataUrl, IMG2, 'replaced'); assert.equal(core().one("SELECT COUNT(*) n FROM pcfiles WHERE res=? AND kind='aiid'", id).n, 1);
  assert.ok(core().getRes(id).history.some(h => h.what === 'ID photo replaced by Nan Night'));
  for (const [who, c] of [['hk', hk], ['hks', hks]]) assert.equal((await op('idPhotoSave', { id, image: IMG }, { cookie: c })).status, 403, who + ' cannot add one');
  await okOp('idPrinted', { id }, { cookie: desk }); assert.ok(core().getRes(id).history.some(h => h.what === 'Printed the ID photo'), 'the print is written down');
  for (const c of [hk, hks]) assert.equal((await op('idPrinted', { id }, { cookie: c })).status, 403, 'housekeeping cannot print');
  assert.equal((await op('pcClear', { id, kind: 'aiid' }, { cookie: desk })).status, 403, 'the desk cannot remove'); assert.equal((await op('pcClear', { id, kind: 'aiid' }, { cookie: night })).status, 403); assert.equal(has(id), true);
  for (const bad of ['', 'nonsense', 'data:image/jpeg;base64,AAAA', 'data:image/png;base64,iVBORw0KGgo=', jpg(900 * 1024)]) { const r = await op('idPhotoSave', { id, image: bad }, { cookie: desk }); assert.ok([400, 413].includes(r.status), 'bad picture refused: ' + r.status); }
  assert.equal((await op('idPhotoSave', { id, image: 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(50)]).toString('base64') }, { cookie: desk })).status, 400, 'PNG is not accepted (JPEG only, like AI Check-in)');
  assert.equal((await get('/pcfile?id=' + id + '&kind=aiid', { cookie: desk })).dataUrl, IMG2, 'still the good picture');
  // kept for ever at 0 days
  await okOp('checkIn', { id, ok: IN }).catch(() => {}); const D0 = core().cfg().bdate; { const cc = core().cfg(); cc.bdate = addDays(D0, 400); core().setKv('config', cc); } PC.pcCleanup(core(), core().cfg()); { const cc = core().cfg(); cc.bdate = D0; core().setKv('config', cc); } assert.equal(has(id), true, 'aiIdDays 0 keeps it');
  await okOp('pcClear', { id, kind: 'aiid' }, { cookie: gm }); assert.equal(has(id), false); assert.equal(core().getRes(id).aiId, false); assert.ok(core().getRes(id).history.some(h => /ID photo removed/.test(h.what)));
  assert.equal((await op('pcClear', { id, kind: 'aiid' }, { cookie: owner })).status, 404, 'nothing left to remove');
  // a cancelled stay loses it, and cannot take a new one
  const room2 = await freeRoom(), c2 = await mkRes('Cancelone', '', room2); await okOp('idPhotoSave', { id: c2, image: IMG }, { cookie: desk }); assert.equal(has(c2), true); await okOp('cancel', { id: c2, reason: 'test' }); assert.equal(has(c2), false, 'cancel removes it'); assert.equal((await op('idPhotoSave', { id: c2, image: IMG })).status, 400);
  // a repeat guest: the earlier stay's ID is offered
  const earlier = await mkRes('Repeater', '', await freeRoom()); await okOp('idPhotoSave', { id: earlier, image: IMG }, { cookie: desk });
  const h = await get('/guest?last=Repeater&first=Test'); assert.equal(h.idRes, earlier); assert.equal(h.idOn, D);
  const none = await get('/guest?last=Walkerson&first=Test'); assert.equal(none.idRes, 0, 'a removed photo is not offered');
});

await t('housekeeping looking at an ID photo (Privacy and Data > hkSeeId): refused when off; when on only for a guest in the house, every look logged, never add / replace / remove', async () => {
  const rooms = (await get('/ai/plan?' + new URLSearchParams({ type: 'NK', nights: 1, adults: 1 }), { cookie: owner })).plan.rooms.filter(r => r.cond === 'R'), room = rooms[rooms.length - 2].no;
  const id = await mkRes('Hkseen', '', room), view = (c, i = id) => call('GET', '/pcfile?id=' + i + '&kind=aiid', null, { cookie: c });
  await okOp('idPhotoSave', { id, image: IMG }, { cookie: desk }); assert.equal(core().cfg().rules.privacy.hkSeeId, false, 'off by default');
  const page = JSON.stringify(await get('/rules', { cookie: owner })); assert.match(page, /Housekeeping may look at ID photos/); assert.match(page, /Every look is recorded/);
  for (const [w, c] of [['hk', hk], ['hks', hks]]) { assert.equal((await view(c)).status, 403, w + ' off'); }
  await okOp('rulesSave', { page: 'privacy', values: { hkSeeId: true } }); assert.equal(core().cfg().rules.privacy.hkSeeId, true);
  for (const [w, c] of [['hk', hk], ['hks', hks]]) assert.equal((await view(c)).status, 403, w + ' on, but the guest has not arrived yet');
  await okOp('roomCond', { rooms: [room], cond: 'R' }); await okOp('checkIn', { id, ok: IN }); assert.equal(core().getRes(id).status, 'inhouse');
  const n0 = core().getRes(id).history.filter(h => /Looked at the ID photo \(housekeeping\)/.test(h.what)).length;
  for (const [w, c] of [['hk', hk], ['hks', hks]]) { const r = await view(c); assert.equal(r.status, 200, w + ' in house'); assert.equal(r.json.dataUrl, IMG); }
  const hist = core().getRes(id).history.filter(h => /Looked at the ID photo \(housekeeping\)/.test(h.what)); assert.equal(hist.length, n0 + 2, 'both looks logged'); assert.ok(core().rows("SELECT * FROM log WHERE line LIKE 'looked at the ID photo of %'").length >= 2);
  assert.equal((await call('GET', '/pcfile?id=' + id + '&kind=id', null, { cookie: hk })).status, 403, 'only the kept ID photo, not the online pre-check-in one');
  assert.equal((await call('GET', '/pcfile?id=' + id + '&kind=sig', null, { cookie: hk })).status, 403);
  for (const [w, c] of [['hk', hk], ['hks', hks]]) { assert.equal((await op('idPhotoSave', { id, image: IMG }, { cookie: c })).status, 403, w + ' cannot add'); assert.equal((await op('pcClear', { id, kind: 'aiid' }, { cookie: c })).status, 403, w + ' cannot remove'); }
  const s = await st(hk); assert.equal(s.res.find(q => q.id === id).aiId, true, 'the housekeeping screen knows there is a photo'); assert.equal(s.config.rules.privacy.hkSeeId, true, 'and that the setting is on');
  await okOp('checkOut', { id }).catch(() => {}); if (core().getRes(id).status === 'out') assert.equal((await view(hk)).status, 403, 'after check-out housekeeping cannot look');
  await okOp('rulesSave', { page: 'privacy', values: { hkSeeId: false } });
});

export const count = n; console.log('\naicheckin: ' + n + ' passed');
