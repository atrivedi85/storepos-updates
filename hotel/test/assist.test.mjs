// Hotel Desk: tests for "Ask Hotel Desk" (Dec 2026): a question in plain words -> the AI PC picks ONE read-only lookup from a fixed list -> the website runs it as the person who asked.
//   cloud/src/hotel-assist.js. The AI PC is a STAND-IN (site.ai) that returns the tool a script says; no real guest or card data is used.
// Runs by itself:  node --no-warnings hotel/test/assist.test.mjs "$PWD"      and also at the end of api.test.mjs.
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
// what the stand-in AI PC says. vision = the fields it "read" off a made-up ID (it also "reads" a birth date, which must be thrown away).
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

const ask = (q, opt) => call('POST', '/assist/ask', { q }, opt);
let say = null; const asked = [];   // say(question) -> what the stand-in AI answers (a JSON string)
site.ai = async (kind, body) => { asked.push({ kind, body }); return { answer: typeof say === 'function' ? say(body.question) : say }; };
const tool = (name, params) => JSON.stringify({ tool: name, params });
const addStay = (core, o) => { const x = core.rows('SELECT data FROM res LIMIT 1'); assert.ok(x.length); const id = 9000 + core.one('SELECT COUNT(*) n FROM res').n; const d = { ...JSON.parse(x[0].data), history: [], id, conf: 'T' + id, status: 'out', last: 'X', first: 'Y', room: '', company: '', phone: '', guestId: '', ...o }; core.sql.exec('INSERT INTO res(id,status,arrive,depart,room,name,data) VALUES(?,?,?,?,?,?,?)', id, d.status, d.arrive, d.depart, d.room, d.last + ', ' + d.first, JSON.stringify(d)); return id; };
const bal = (core, id, n) => core.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user) VALUES(?,?,?,?,?,?,?,?)', id, D, Date.now(), 'RM', 'Room', '', n, 'x');

await t('setup: a few made-up stays (room 155 in December, a guest who owes money, one cancelled)', async () => {
  await okOp('resSave', { last: 'Seed', first: 'Sam', arrive: D, depart: addDays(D, 1), type: 'NK' });
  const A = core(), Y = D.slice(0, 4);
  addStay(A, { last: 'Decker', first: 'Dana', room: '155', arrive: Y + '-12-03', depart: Y + '-12-06', phone: '5025550101' });
  addStay(A, { last: 'Earl', first: 'Eve', room: '155', arrive: Y + '-12-20', depart: Y + '-12-22', company: 'Acme Roofing' });
  addStay(A, { last: 'Nover', first: 'Nina', room: '155', arrive: Y + '-11-20', depart: Y + '-11-25' });
  addStay(A, { last: 'Gone', first: 'Gil', room: '155', arrive: Y + '-12-10', depart: Y + '-12-12', status: 'cancelled' });
  const owe = addStay(A, { last: 'Owes', first: 'Otto', room: '160', arrive: Y + '-12-01', depart: Y + '-12-02', status: 'out', phone: '+1 (502) 555-0199' }); bal(A, owe, 12345);
  addStay(A, { last: 'Decker', first: 'Dana', room: '160', arrive: Y + '-12-15', depart: Y + '-12-16', phone: '5025550101' });
});

await t('"who was in room 155 in December": the AI picks find_stays, the website runs it, cancelled stays are left out, November is not December', async () => {
  const Y = D.slice(0, 4); say = tool('find_stays', { room: '155', from: Y + '-12-01', to: Y + '-12-31' }); asked.length = 0;
  const r = await ask('who was in room 155 in December', { cookie: desk }); assert.equal(r.status, 200, JSON.stringify(r.json)); const j = r.json;
  assert.equal(j.ok, true); assert.equal(j.understood, true); assert.equal(j.tool, 'find_stays'); assert.deepEqual(j.stays.map(s => s.name), ['Decker, Dana', 'Earl, Eve']); assert.equal(j.total, 2); assert.match(j.summary, /2 stays found/);
  assert.equal(j.stays[0].room, '155'); assert.equal(j.stays[0].nights, 3); assert.ok(j.stays[0].id > 0 && j.stays[0].conf);
  assert.equal(asked.length, 1); assert.equal(asked[0].kind, 'text'); assert.match(asked[0].body.question, /who was in room 155 in December/); assert.match(asked[0].body.context, /TODAY: /); assert.match(asked[0].body.context, /find_stays/);
  assert.ok(!/Decker|\bEarl\b|Owes|5025550101/.test(JSON.stringify(asked)), 'the AI never sees guest data');
  say = tool('find_stays', { room: '155', from: Y + '-12-01', to: Y + '-12-31', status: 'any' }); assert.equal((await ask('room 155 December including cancelled', { cookie: desk })).json.total, 3);
  say = tool('find_stays', { room: '155', from: Y + '-11-01', to: Y + '-11-30' }); assert.deepEqual((await ask('room 155 in November', { cookie: desk })).json.stays.map(s => s.name), ['Nover, Nina']);
});

await t('a stay that starts before and ends inside the dates counts; one that ends on the first day does not', async () => {
  const Y = D.slice(0, 4); say = tool('find_stays', { room: '155', from: Y + '-11-24', to: Y + '-11-24' }); assert.equal((await ask('room 155 on Nov 24', { cookie: desk })).json.total, 1);
  say = tool('find_stays', { room: '155', from: Y + '-11-25', to: Y + '-11-25' }); assert.equal((await ask('room 155 on Nov 25', { cookie: desk })).json.total, 0, 'checked out that morning');
});

await t('guest name and phone, company, customers by dates', async () => {
  const Y = D.slice(0, 4); say = tool('find_stays', { guest: 'dana decker' }); let j = (await ask("Find Dana Decker's stays", { cookie: desk })).json; assert.equal(j.total, 2);
  say = tool('find_stays', { guest: '(502) 555-0101' }); assert.equal((await ask('stays for phone 502 555 0101', { cookie: desk })).json.total, 2);
  say = tool('find_stays', { company: 'acme' }); assert.deepEqual((await ask('stays for Acme', { cookie: desk })).json.stays.map(s => s.name), ['Earl, Eve']);
  say = tool('find_guests', { from: Y + '-12-01', to: Y + '-12-31' }); j = (await ask('customers who stayed in December', { cookie: desk })).json; assert.equal(j.tool, 'find_guests'); assert.equal(j.total, 4, 'Decker (2 stays, one person), Earl, Owes, Seed'); const rows = j.doc.blocks[0].rows; const dd = rows.find(x => x[0] === 'Decker, Dana'); assert.equal(dd[2], 2); assert.equal(dd[3], 4);
  say = tool('find_guests', { from: Y + '-12-03', to: Y + '-12-03' }); assert.deepEqual((await ask('customers on Dec 3', { cookie: desk })).json.doc.blocks[0].rows.map(x => x[0]).filter(n => n !== 'Seed, Sam'), ['Decker, Dana']);
});

await t('who arrives, leaves, is in house, or checked out on a day; guests with a balance', async () => {
  const Y = D.slice(0, 4); say = tool('day_list', { kind: 'checked_out', date: Y + '-12-02' }); let j = (await ask('Who checked out Dec 2?', { cookie: desk })).json; assert.deepEqual(j.stays.map(s => s.name), ['Owes, Otto']); assert.equal(j.stays[0].balance, 12345);
  say = tool('day_list', { kind: 'arrivals', date: Y + '-12-03' }); assert.deepEqual((await ask('arrivals Dec 3', { cookie: desk })).json.stays.map(s => s.name).filter(n => n !== 'Seed, Sam'), ['Decker, Dana']);
  say = tool('day_list', { kind: 'in_house', date: Y + '-12-04' }); assert.deepEqual((await ask('in house Dec 4', { cookie: desk })).json.stays.map(s => s.name).filter(n => n !== 'Seed, Sam'), ['Decker, Dana']);
  say = tool('day_list', { kind: 'bogus' }); j = (await ask('whatever', { cookie: desk })).json; assert.equal(j.problem, true);
  say = tool('balances', { scope: 'all' }); j = (await ask('guests with a balance', { cookie: desk })).json; assert.deepEqual(j.stays.map(s => [s.name, s.balance]), [['Owes, Otto', 12345]]); assert.match(j.summary, /\$123\.45/);
  say = tool('balances', {}); assert.equal((await ask('who owes money in house', { cookie: desk })).json.total, 0, 'in house only: Otto has left');
});

await t('hotel numbers and reports: numbers come from the data; a report follows the Reports screen rule for who may open it', async () => {
  say = tool('hotel_numbers', { from: D, to: D }); let j = (await ask('how many rooms did we sell today', { cookie: desk })).json; assert.equal(j.tool, 'hotel_numbers'); const kv = Object.fromEntries(j.doc.blocks[0].rows.map(r => [r[0], r[1]])); assert.equal(typeof kv['Rooms sold'], 'number'); assert.ok('RevPAR' in kv);
  const direct = (await get('/report?name=flash&from=' + D + '&to=' + D, { cookie: desk })); say = tool('run_report', { report: 'flash', from: D }); j = (await ask('manager flash for today', { cookie: desk })).json; assert.equal(j.tool, 'run_report'); assert.equal(j.doc.title, direct.title, 'the same report the Reports screen shows'); assert.ok(j.doc.blocks.length >= 1);
  say = tool('run_report', { report: 'voids', from: D, to: D }); j = (await ask('voids today', { cookie: desk })).json; assert.equal(j.problem, true); assert.match(j.summary, /cannot open that report/);
  j = (await ask('voids today', { cookie: gm })).json; assert.equal(j.problem, undefined); assert.equal(j.tool, 'run_report');
  say = tool('run_report', { report: 'nightaudit', from: D }); assert.equal((await ask('night audit', { cookie: desk })).json.problem, true); assert.equal((await ask('night audit', { cookie: night })).json.problem, undefined);
  say = tool('run_report', { report: 'drop table res' }); assert.equal((await ask('x report', { cookie: owner })).json.problem, true);
});

await t('housekeeping cannot ask; the AI cannot name a tool of its own; no card digits come back; bad dates are said in plain words', async () => {
  say = tool('find_stays', { room: '155' }); for (const c of [hk, hks]) { const r = await ask('who is in 155', { cookie: c }); assert.equal(r.status, 403); assert.match(r.json.error, /housekeeping screen/); }
  say = tool('delete_everything', {}); let j = (await ask('delete all stays', { cookie: owner })).json; assert.equal(j.understood, false); assert.match(j.summary, /could not match/);
  say = 'sorry, I am a model and talk too much'; assert.equal((await ask('hello there', { cookie: owner })).json.understood, false);
  say = tool('none', {}); assert.equal((await ask('what is the weather', { cookie: owner })).json.understood, false);
  say = tool('find_stays', { room: '155', from: 'last Tuesday' }); j = (await ask('room 155 last tuesday', { cookie: owner })).json; assert.equal(j.problem, true); assert.match(j.summary, /could not understand the date/);
  say = tool('find_stays', {}); assert.match((await ask('stays', { cookie: owner })).json.summary, /Tell me a room/);
  const A = core(); addStay(A, { last: 'Typed', first: 'Tim', room: '170', arrive: D.slice(0, 4) + '-12-08', depart: D.slice(0, 4) + '-12-09', company: '4111 1111 1111 1111' });
  say = tool('find_stays', { room: '170' }); j = (await ask('room 170', { cookie: owner })).json; assert.equal(j.total, 1); assert.ok(!/4111/.test(JSON.stringify(j)), 'a card-like number is blanked'); assert.match(j.stays[0].company, /\[removed\]/);
  assert.equal((await ask('hi', { cookie: owner })).status, 400, 'too short');
});

await t('the AI PC is off: a plain message that points to Find and Reports; the failure of the AI is not a crash', async () => {
  const keep = site.ai; site.ai = async () => { const e = new Error('x'); e.off = true; throw e; }; let j = (await ask('who was in room 155', { cookie: owner })).json; assert.equal(j.ok, false); assert.equal(j.offline, true); assert.match(j.error, /AI PC is off/); assert.match(j.error, /Find and Reports/);
  site.ai = async () => { throw new Error('model not loaded'); }; j = (await ask('who was in room 155', { cookie: owner })).json; assert.equal(j.ok, false); assert.match(j.error, /could not read this just now/);
  site.ai = keep;
});

await t('only this hotel: another hotel\'s logins and data never mix; every question is written in the log with who asked', async () => {
  say = tool('find_stays', { room: '155' }); const j = (await ask('room 155', { cookie: owner })).json; assert.ok(j.total >= 3);
  const B = coreB(); assert.equal(B.one("SELECT COUNT(*) n FROM res WHERE room='155'").n, 0);
  const lg = core().rows("SELECT user, line FROM log WHERE line LIKE 'Ask Hotel Desk%'"); assert.ok(lg.length >= 8); assert.ok(lg.some(x => x.user === 'Dot Desk' && /who was in room 155 in December/.test(x.line)) && lg.some(x => /answered with find_stays/.test(x.line)));
  assert.equal(core().rows("SELECT COUNT(*) n FROM res WHERE name LIKE 'Seed%'")[0].n, 1, 'asking changes nothing');
});

await t('"how do I ..." gets written steps without the AI (even when it is off); a check-in order gets the AI Check-in button; manager-only topics stay hidden; the AI can pick how_to', async () => {
  core()._rl = {}; const before = asked.length, offAi = site.ai; site.ai = undefined;
  let j = (await ask('how do I give a refund to balance a guest ledger to zero', { cookie: desk })).json; assert.equal(j.tool, 'how_to', JSON.stringify(j)); assert.equal(j.help.id, 'refund'); assert.ok(j.help.steps.some(x => /Guest Refund/.test(x))); assert.ok(j.qid);
  j = (await ask('how do I refund a guests balance', { cookie: desk })).json; assert.equal(j.help.id, 'refund');
  j = (await ask('where do I close my shift?', { cookie: desk })).json; assert.equal(j.help.id, 'shift');
  j = (await ask('check them in for the NK 2 nights', { cookie: desk })).json; assert.equal(j.help.id, 'aicheckin'); assert.equal(j.help.aiText, 'check them in for the NK 2 nights'); assert.match(j.help.note, /cannot check guests in from this chat/);
  j = (await ask('how do I move a guest to another room', { cookie: desk })).json; assert.equal(j.help.id, 'changestay');
  j = (await ask('how do I add an employee login', { cookie: desk })).json; assert.notEqual(j.help && j.help.id, 'logins', 'desk does not get manager steps');
  j = (await ask('how do I add an employee login', { cookie: gm })).json; assert.equal(j.help.id, 'logins');
  site.ai = offAi; assert.equal(asked.length, before, 'the AI PC was not asked');
  say = tool('how_to', { topic: 'nightaudit' }); j = (await ask('the end of day thing, what are the steps for that', { cookie: night })).json; assert.equal(j.help.id, 'nightaudit');
  say = tool('how_to', { topic: 'nightaudit' }); j = (await ask('the end of day thing, what are the steps for that', { cookie: desk })).json; assert.equal(j.problem, true, 'desk cannot get the night audit steps');
  assert.match(asked[asked.length - 1].body.context, /HELP:\nrefund = /);
  say = tool('find_stays', { room: '155' }); j = (await ask('who checked out of room 155', { cookie: desk })).json; assert.equal(j.tool, 'find_stays', 'a question about data is not taken for a how-to');
});
await t('rate limit: 20 questions a minute for one person', async () => {
  say = tool('balances', {}); let last = 200; for (let i = 0; i < 25 && last === 200; i++) last = (await ask('balances please ' + i, { cookie: gm })).status; assert.equal(last, 429);
});

export const count = n; console.log('\nassist: ' + n + ' passed');
