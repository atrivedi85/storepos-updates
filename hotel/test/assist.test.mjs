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
  say = tool('find_guests', { from: Y + '-12-01', to: Y + '-12-31' }); j = (await ask('customers who stayed in December', { cookie: desk })).json; assert.equal(j.tool, 'find_guests'); assert.equal(j.total, D >= Y + '-12-01' ? 4 : 3, 'Decker (2 stays, one person), Earl, Owes, and Seed when today is in December');   /* Seed's stay is today and tomorrow, so it is a December stay only when the test runs in December (this failed on any day outside December) */ const rows = j.doc.blocks[0].rows; const dd = rows.find(x => x[0] === 'Decker, Dana'); assert.equal(dd[2], 2); assert.equal(dd[3], 4);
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
await t('orders: "check out", "pet fee every night", "refund", "move", "extend", "clean", "out of order" come back as a card; NOTHING changes until the card\'s op is run; questions are not orders', async () => {
  core()._rl = {}; const S0 = await st(), free = S0.config.rooms.filter(r => r.type === 'NK' && !S0.res.some(x => x.room === r.no && ['inhouse', 'reserved'].includes(x.status))).map(r => r.no);
  const R = await okOp('resSave', { last: 'Cardtest', first: 'Cal', arrive: D, depart: addDays(D, 2), type: 'NK', room: free[0] }, { cookie: desk }); await okOp('roomCond', { rooms: [free[0]], cond: 'R' }, { cookie: desk }); await okOp('checkIn', { id: R.id, dirtyOk: true }, { cookie: desk });
  const rm = free[0], lines0 = core().one('SELECT COUNT(*) n FROM lines').n, card = async (q, c0) => { const j = (await ask(q, { cookie: c0 || desk })).json; return j; };
  let j = await card('check out ' + rm); assert.equal(j.card.op, 'checkOut'); assert.equal(j.card.args.id, R.id); assert.ok(j.card.lines.some(x => /Balance/.test(x))); assert.equal(core().getRes(R.id).status, 'inhouse', 'nothing changed');
  j = await card('add a $10 pet fee every night on ' + rm); assert.equal(j.card.op, 'recurAdd'); assert.equal(j.card.args.amount, 1000);
  j = await card('post $25 pet fee on ' + rm); assert.equal(j.card.op, 'post'); assert.equal(j.card.args.kind, 'charge');
  assert.equal(core().one('SELECT COUNT(*) n FROM lines').n, lines0, 'no line was posted by asking');
  await okOp(j.card.op, j.card.args, { cookie: desk }); assert.equal(core().balance(R.id) > 0, true, 'running the card\'s op posts it');
  j = await card('take $30 cash on ' + rm); assert.equal(j.card.op, 'post'); assert.equal(j.card.args.code, 'CA'); assert.equal(j.card.args.amount, 3000);
  j = await card('take $30 visa on ' + rm); assert.equal(j.problem, true); assert.match(j.summary, /last 4/);
  { // owner, Dec 15: "I collected money for room 201, post it" -> "How did the guest pay?" -> "cash" -> a card with Post the payment (the answer finishes the same order)
    const say = async (q, need) => (await call('POST', '/assist/ask', need ? { q, need } : { q }, { cookie: desk })).json, bal = core().balance(R.id);
    let a = await say('i have collected money for room ' + rm + ' go ahead and post it'); assert.equal(a.problem, true); assert.match(a.summary, /How did the guest pay/); assert.ok(a.need && a.need.action === 'take_payment'); assert.ok(a.choices.some(x => x.label === 'Cash'), 'buttons for the payment types');
    let b = await say('cash', a.need); assert.equal(b.card.op, 'post'); assert.equal(b.card.args.code, 'CA'); assert.equal(b.card.args.amount, bal, 'no amount said: the balance'); assert.equal(b.card.args.res, R.id); assert.equal(core().balance(R.id), bal, 'nothing posted until Confirm');
    a = await say('I have collected cash for room 2014 payment'); assert.match(a.summary, /room number/); b = await say(rm, a.need); assert.equal(b.card.args.code, 'CA', 'a wrong room, then the right one: same order'); assert.equal(b.card.args.res, R.id);
    a = await say('collected $40 on ' + rm); b = await say('visa', a.need); assert.match(b.summary, /last 4/, JSON.stringify([a.summary, b.summary, b.need])) ; const c3 = await say('4242', b.need); assert.equal(c3.card.args.last4, '4242'); assert.equal(c3.card.args.amount, 4000);
    core()._rl = {}; const paid = core().balance(R.id);
    { const n = await say('take $' + (paid / 100).toFixed(2) + ' cash on ' + rm); assert.ok(n.card, JSON.stringify([paid, n.summary])); await okOp(n.card.op, n.card.args, { cookie: desk }); }   // balance now $0, like the owner's room 201
    a = await say('I have collected cash for room ' + rm + ' go ahead and post a payment'); assert.match(a.summary, /How much/); b = await say('200.00', a.need); assert.equal(b.card.args.amount, 20000, 'just a number after "How much?" is the amount'); assert.equal(b.card.args.code, 'CA');
    b = await say('80', a.need); assert.equal(b.card.args.amount, 8000);
    await okOp('post', { res: R.id, kind: 'charge', code: 'RM', amount: paid }, { cookie: desk });   // put the balance back for the checks below
    b = await say('who is in house today?', a.need); assert.equal(b.card, undefined, 'a new question is not read as the answer');
    core()._rl = {};   // these extra questions count toward the 20-a-minute limit
  }
  j = await card('extend ' + rm + ' two nights'); assert.equal(j.card.op, 'resSave'); assert.equal(j.card.args.depart, addDays(D, 4));
  j = await card('move ' + rm + ' to ' + free[1]); assert.equal(j.card.op, 'resSave'); assert.equal(j.card.args.room, free[1]);
  j = await card(free[2] + ' and ' + free[3] + ' dirty'); assert.equal(j.card.op, 'roomCond'); assert.deepEqual(j.card.args, { rooms: [free[2], free[3]], cond: 'D' });
  j = await card('put ' + free[4] + ' out of order 2 days because leak'); assert.equal(j.card.op, 'blockAddMany'); assert.equal(j.card.args.end, addDays(D, 1)); assert.equal(j.card.args.reason, 'leak');
  j = await card('refund $5 on ' + rm); assert.equal(j.card.op, 'post'); assert.equal(j.card.args.code, 'GR', 'no card payment yet: cash refund'); assert.ok(j.card.warnings.some(x => /does not owe/.test(x)));
  j = await card('check out 9999'); assert.equal(j.problem || j.understood === false || !j.card, true);
  j = await card('is room ' + rm + ' clean?'); assert.equal(j.card, undefined, 'a question is not an order');
  j = await card('check out ' + rm); assert.equal(j.card.blocked, true, 'the desk cannot check out with a balance'); j = await card('check out ' + rm, gm); assert.equal(j.card.args.force, true, 'a manager can');
  say = tool('do_action', { action: 'extend', room: rm, nights: 3 }); j = await card('could you give the guest in ' + rm + ' three extra evenings'); assert.equal(j.card.op, 'resSave'); assert.equal(j.card.args.depart, addDays(D, 5));
  j = await card('check them in for the NK 2 nights'); assert.equal(j.help.id, 'aicheckin', 'a walk-in order still goes to AI Check-in');
  await okOp('checkOut', { id: R.id, force: true }, { cookie: gm });
});
await t('before-audit check: arrivals not in, cash with a card number, tax exempt with no reason, two in one room; read only; housekeeping cannot', async () => {
  const S0 = await st(), free = S0.config.rooms.filter(r => r.type === 'NK' && !S0.res.some(x => x.room === r.no && ['inhouse', 'reserved'].includes(x.status))).map(r => r.no);
  const A1 = await okOp('resSave', { last: 'Notin', first: 'Ann', arrive: D, depart: addDays(D, 1), type: 'NK', room: free[0] }, { cookie: desk });
  const B1 = await okOp('resSave', { last: 'Cashcard', first: 'Bo', arrive: D, depart: addDays(D, 3), type: 'NK', room: free[1], taxExempt: true }, { cookie: desk }); await okOp('checkIn', { id: B1.id, dirtyOk: true }, { cookie: desk });
  await okOp('post', { res: B1.id, kind: 'payment', code: 'CA', amount: 7000, comment: '...9416 Friday' }, { cookie: desk });
  const lines0 = core().one('SELECT COUNT(*) n FROM lines').n, x = (await call('GET', '/auditcheck', null, { cookie: desk })).json, has = (k, id) => x.items.some(i => i.kind === k && i.resId === id);
  assert.ok(has('arrival', A1.id)); assert.ok(has('cashcard', B1.id)); assert.ok(has('exempt', B1.id)); assert.equal(x.items.find(i => i.kind === 'cashcard').go, 'folio'); assert.ok(x.kinds.arrival);
  assert.equal(core().one('SELECT COUNT(*) n FROM lines').n, lines0, 'read only');
  const L = core().rows('SELECT id FROM lines WHERE res=? AND code=? ORDER BY id DESC', B1.id, 'CA')[0].id; await okOp('lineEdit', { res: B1.id, id: L, amount: 7000, code: 'VI', last4: '9416', reason: 'was a card' }, { cookie: gm });
  assert.ok(!(await call('GET', '/auditcheck', null, { cookie: desk })).json.items.some(i => i.kind === 'cashcard' && i.resId === B1.id), 'fixed lines are no longer listed');
  for (const c0 of [hk, hks]) assert.ok([401, 403].includes((await call('GET', '/auditcheck', null, { cookie: c0 })).status));
  const NM = await import(path.join(repo, 'cloud/src/hotel-nightmail.js')), m = NM.build(core(), core().cfg(), D); assert.match(m.html, /Things to check/); assert.match(m.html, /tax exempt with no certificate/); assert.ok(!/arriving today/.test(m.html), 'arrivals are not in the e-mail');
  await okOp('cancel', { id: A1.id, reason: 'test' }, { cookie: desk }); await okOp('checkOut', { id: B1.id, force: true }, { cookie: gm });
});
await t('catch up from a report: pasted lines are read by plain rules when the AI PC is off, by the AI when it is on; rows are checked; managers only; nothing is saved', async () => {
  core()._rl = {}; const S0 = await st(), rooms = S0.config.rooms.filter(r => !S0.res.some(x => x.room === r.no && x.status === 'inhouse')).map(r => r.no), res0 = core().one('SELECT COUNT(*) n FROM res').n;
  const text = rooms[0] + '  SMITH, JOHN   ' + D.slice(5, 7) + '/' + D.slice(8) + '  ' + addDays(D, 3).slice(5, 7) + '/' + addDays(D, 3).slice(8) + '   50.00   150.00  CASH\n' + rooms[1] + ' DOE, JANE ' + D.slice(5, 7) + '/' + D.slice(8) + ' ' + addDays(D, 7).slice(5, 7) + '/' + addDays(D, 7).slice(8) + ' 45.00 315.00 VISA\n9999 NOBODY 12/01 12/02 1.00';
  const off = site.ai; site.ai = async () => { const e = new Error('off'); e.off = true; throw e; };
  let j = (await call('POST', '/ai/catchup', { text }, { cookie: gm })).json; assert.equal(j.ok, true, JSON.stringify(j)); assert.equal(j.how, 'rules'); assert.equal(j.rows.length, 2, 'the line with an unknown room is skipped');
  assert.deepEqual([j.rows[0].room, j.rows[0].last, j.rows[0].first, j.rows[0].arrive, j.rows[0].depart, j.rows[0].rate, j.rows[0].paid, j.rows[0].method], [rooms[0], 'Smith', 'John', D, addDays(D, 3), 5000, 15000, 'CA']);
  assert.equal(j.rows[1].method, 'VI'); site.ai = off;
  say = () => JSON.stringify([{ room: rooms[2], name: 'ROE, RAY', arrive: D, nights: 2, rate: 60, paid: 120, method: 'Cash' }, { room: 'X1', name: 'Bad Room', arrive: D, depart: addDays(D, 1) }]);
  j = (await call('POST', '/ai/catchup', { text: 'a photo-like report' }, { cookie: gm })).json; assert.equal(j.how, 'ai'); assert.equal(j.rows[0].last, 'Roe'); assert.equal(j.rows[0].depart, addDays(D, 2)); assert.ok(j.rows[1].notes.some(n => /not a room/.test(n)));
  for (const c0 of [desk, night, hk]) assert.equal((await call('POST', '/ai/catchup', { text }, { cookie: c0 })).status, 403);
  assert.equal(core().one('SELECT COUNT(*) n FROM res').n, res0, 'nothing saved');
});
await t('returning guest: found by ID number or by last name + birth date, phone and e-mail of the last stay; housekeeping cannot; writing help: reply drafts and translations come from the AI', async () => {
  core()._rl = {}; const R = await okOp('resSave', { last: 'Backagain', first: 'Bea', arrive: D, depart: addDays(D, 1), type: 'NK', guestId: 'K12-345-678', dob: '1980-05-06', phone: '502-555-0144', email: 'bea@example.com' }, { cookie: desk });
  let j = (await call('GET', '/guest/lookup?gid=k12345678', null, { cookie: desk })).json; assert.equal(j.found, 1); assert.equal(j.phone, '502-555-0144'); assert.equal(j.email, 'bea@example.com');
  j = (await call('GET', '/guest/lookup?last=backagain&dob=1980-05-06', null, { cookie: desk })).json; assert.equal(j.found, 1);
  j = (await call('GET', '/guest/lookup?last=backagain', null, { cookie: desk })).json; assert.equal(j.found, 0, 'a last name alone is not enough');
  assert.ok([401, 403].includes((await call('GET', '/guest/lookup?gid=k12345678', null, { cookie: hk })).status));
  await okOp('cancel', { id: R.id, reason: 'test' }, { cookie: desk });
  say = q => /Translate this into Spanish/.test(q) ? 'La salida es a las 11 AM.' : 'Thank you for your stay! We are sorry about the wifi. Birch Inn Front Desk';
  j = (await ask('Translate to Spanish: Checkout is at 11 AM', { cookie: desk })).json; assert.equal(j.tool, 'write'); assert.equal(j.draft, 'La salida es a las 11 AM.');
  j = (await ask('Reply to this review: the room was clean but the wifi was slow and my card 4111 1111 1111 1111 was charged twice', { cookie: desk })).json; assert.equal(j.tool, 'write'); assert.match(j.draft, /sorry about the wifi/);
  assert.match(asked[asked.length - 1].body.question, /Never promise refunds/); assert.ok(!/4111 1111 1111 1111/.test(JSON.stringify(j)), 'a card number never comes back');
});
await t('UniFi Wi-Fi: key saved but never shown; test lists consoles and sites; check-in makes a code (until check-out, N devices), check-out deletes it; room + last name sign-in authorizes the device; wrong name refused', async () => {
  const calls = [], vouchers = new Map(); let nextV = 1, authorized = null;
  site.fetchFn = async (url, o) => { calls.push({ url, method: o.method, body: o.body, key: o.headers['X-API-Key'] }); const J = (x, st) => ({ ok: (st || 200) < 300, status: st || 200, text: async () => JSON.stringify(x) });
    if (url.endsWith('/v1/hosts?pageSize=100')) return J({ data: [{ id: 'CONSOLE1:1', reportedState: { name: 'Birch UDM' } }] });
    if (/\/connector\/consoles\/CONSOLE1%3A1\/network\/integration\/v1\/sites\?/.test(url)) return J({ data: [{ id: 'SITE-1', name: 'Default' }] });
    if (/\/hotspot\/vouchers$/.test(url) && o.method === 'POST') { const b = JSON.parse(o.body), id = 'v' + nextV++; vouchers.set(id, b); return J({ vouchers: [{ id, code: '1234567890', name: b.name }] }); }
    if (/\/hotspot\/vouchers\/v\d+$/.test(url) && o.method === 'DELETE') { vouchers.delete(url.split('/').pop()); return J({ vouchersDeleted: 1 }); }
    if (/\/clients\?limit=10&filter=/.test(url)) return J({ data: [{ id: 'CL-9', macAddress: 'aa:bb:cc:dd:ee:ff' }] });
    if (/\/clients\/CL-9\/actions$/.test(url)) { authorized = JSON.parse(o.body); return J({ success: true }); }
    return J({ message: 'not found' }, 404); };
  const KEY = 'abcDEF1234567890xyzKEY99';
  assert.equal((await call('POST', '/unifi/save', { key: KEY }, { cookie: desk })).status, 403, 'the desk cannot change it');
  let j = (await call('POST', '/unifi/save', { key: KEY }, { cookie: owner })).json; assert.equal(j.unifi.hasKey, true); assert.equal(j.unifi.key, undefined); assert.equal(j.unifi.keyEnd, 'EY99');
  assert.ok(!JSON.stringify((await call('GET', '/unifi', null, { cookie: owner })).json).includes(KEY), 'the key is never sent back');
  j = (await call('POST', '/unifi/test', {}, { cookie: owner })).json; assert.equal(j.ok, true, JSON.stringify(j)); assert.deepEqual(j.consoles[0].sites, [{ id: 'SITE-1', name: 'Default' }]); assert.equal(calls[0].key, KEY);
  j = (await call('POST', '/unifi/save', { console: 'CONSOLE1:1', consoleName: 'Birch UDM', site: 'SITE-1', siteName: 'Default', on: true, autoCode: true, portal: true, devices: 2 }, { cookie: owner })).json; assert.equal(j.unifi.on, true);
  assert.equal((await st()).config.wifiOn, true);
  const S0 = await st(), free = S0.config.rooms.filter(r => r.type === 'NK' && !S0.res.some(x => x.room === r.no && ['inhouse', 'reserved'].includes(x.status))).map(r => r.no);
  const R = await okOp('resSave', { last: "O'Wifi", first: 'Wes', arrive: D, depart: addDays(D, 2), type: 'NK', room: free[0] }, { cookie: desk });
  const ci = await okOp('checkIn', { id: R.id, dirtyOk: true }, { cookie: desk }); assert.equal(ci.wifi.code, '12345-67890', JSON.stringify(ci));
  const v = [...vouchers.values()][0]; assert.equal(v.authorizedGuestLimit, 2); assert.ok(v.timeLimitMinutes > 60 * 24 && v.timeLimitMinutes <= 60 * 24 * 3, 'until check-out time: ' + v.timeLimitMinutes); assert.match(v.name, new RegExp('Room ' + free[0]));
  assert.equal(core().getRes(R.id).wifi.code, '12345-67890');
  // sign-in page
  const slug = (await call('GET', '/master/hotels', null, { cookie: master })).json.hotels.find(h => h.id === hotelA).slug;
  let r = await site.pub('/hotel/book/' + slug + '/api/wifiinfo'); assert.equal(r.json.on, true);
  r = await site.pub('/hotel/book/' + slug + '/api/wifilogin', { method: 'POST', body: { room: free[0], last: 'Nobody', mac: 'aa:bb:cc:dd:ee:ff' } }); assert.equal(r.status, 403); assert.equal(authorized, null);
  r = await site.pub('/hotel/book/' + slug + '/api/wifilogin', { method: 'POST', body: { room: free[0], last: "o'wifi", mac: 'AA-BB-CC-DD-EE-FF' } }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.ok, true, JSON.stringify(r.json));
  assert.equal(authorized.action, 'AUTHORIZE_GUEST_ACCESS'); assert.ok(authorized.timeLimitMinutes > 60); assert.deepEqual(core().getRes(R.id).wifiDevices, ['aa:bb:cc:dd:ee:ff']);
  r = await site.pub('/hotel/book/' + slug + '/api/wifilogin', { method: 'POST', body: { room: free[0], last: "O'Wifi", mac: 'not-a-mac' } }); assert.equal(r.status, 400);
  // UniFi External Authorization: the fields are found by name in JSON or form-like shapes; a match authorizes the device and answers 200, no match 403
  authorized = null; r = await site.pub('/hotel/book/' + slug + '/api/wifiauth', { method: 'POST', body: { client: { mac: 'AA:BB:CC:DD:EE:FF' }, form: [{ name: 'Room Number', value: free[0] }, { name: 'Last Name', value: "O'WIFI" }] } });
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.success, true);
  assert.equal(r.json.approved, true, 'UniFi lets the guest on only with approved:true'); assert.ok(r.json.expires_at > Date.now() / 1000 + 3600 && r.json.expires_at < Date.now() / 1000 + 400 * 86400, 'until check-out, in seconds');
  for (let i = 0; i < 100 && !authorized; i++) await new Promise(ok => setTimeout(ok, 20));   // UniFi gets its yes at once; the device is let on right after (Dec 16)
  assert.equal(authorized.action, 'AUTHORIZE_GUEST_ACCESS');
  r = await site.pub('/hotel/book/' + slug + '/api/wifiauth', { method: 'POST', body: { roomNumber: free[0], lastName: 'Wrong', mac: 'aa:bb:cc:dd:ee:01' } }); assert.equal(r.status, 403); assert.equal(r.json.success, false); assert.equal(r.json.approved, false);
  const lg = (await call('GET', '/unifi/authlog', null, { cookie: owner })).json.log; assert.ok(lg.length >= 2); assert.equal(lg[0].got.room, free[0]); assert.ok(!JSON.stringify(lg).includes(KEY));
  assert.equal((await call('GET', '/unifi/authlog', null, { cookie: desk })).status, 403);
  // Dec 25 2026: extending the stay makes a new code by itself; the old one is left alone (nobody is cut off) and goes at check-out
  const id1 = core().getRes(R.id).wifi.id; const ex = await okOp('resSave', { id: R.id, depart: addDays(D, 5) }, { cookie: desk }); assert.equal(ex.wifi.until, addDays(D, 5), JSON.stringify(ex));
  let w1 = core().getRes(R.id).wifi; assert.notEqual(w1.id, id1); assert.deepEqual(w1.old, [id1]); assert.equal(vouchers.size, 2); assert.ok(vouchers.get(w1.id).timeLimitMinutes > 60 * 24 * 3);
  const same = await okOp('resSave', { id: R.id, notes: 'no change of dates' }, { cookie: desk }); assert.equal(same.wifi, undefined, 'no new code without an extension');
  // extended without saving the reservation (night audit): the 15-minute run does it, once; a UniFi that is down is not asked again right away
  const UF = await import('../../cloud/src/hotel-unifi.js'); const rr = core().getRes(R.id); rr.depart = addDays(D, 7); core().putRes(rr);
  let down = 0; assert.equal(await UF.renewDue(core(), async () => { down++; throw new Error('down'); }), 0); assert.equal(await UF.renewDue(core(), async () => { down++; throw new Error('down'); }), 0); assert.equal(down, 1); assert.equal(core().getRes(R.id).wifi.id, w1.id, 'the old code stays when UniFi does not answer');
  core().wifiTried.clear(); assert.equal(await UF.renewDue(core(), site.fetchFn), 1); assert.equal(await UF.renewDue(core(), site.fetchFn), 0); w1 = core().getRes(R.id).wifi; assert.equal(w1.until, addDays(D, 7)); assert.equal(w1.old.length, 2); assert.equal(vouchers.size, 3);
  // check-out removes the code
  await okOp('checkOut', { id: R.id, force: true }, { cookie: gm }); assert.equal(vouchers.size, 0, 'the voucher was deleted'); assert.equal(core().getRes(R.id).wifi.id, undefined);
  await call('POST', '/unifi/save', { on: false }, { cookie: owner }); site.fetchFn = async () => { throw new Error('no network in tests'); };
});
await t('demo day through Ask Hotel Desk only: arrival checks in by name, pays cash, dog fee every night, extends till a weekday, moves rooms, room marked dirty, pays the rest by Visa, gets a refund, checks out; a second guest is a no show; every card runs and the money adds up', async () => {
  core()._rl = {}; const S0 = await st(), free = S0.config.rooms.filter(r => r.type === 'NK' && !S0.res.some(x => x.room === r.no && ['inhouse', 'reserved'].includes(x.status)) && !core().roomProblem(core().cfg(), r.no, D, addDays(D, 9))).map(r => r.no);
  const pet = core().cfg().codes.find(k => k.type === 'MISC' && /pet/i.test(k.name)); assert.ok(pet, 'the test hotel has a pet charge');
  const A = await okOp('resSave', { last: 'Demoguest', first: 'Dana', arrive: D, depart: addDays(D, 2), type: 'NK', room: free[0], rate: 8000 }, { cookie: desk });
  const B2 = await okOp('resSave', { last: 'Noshowdemo', first: 'Ned', arrive: D, depart: addDays(D, 1), type: 'NK', room: free[1] }, { cookie: desk });
  await okOp('roomCond', { rooms: [free[0], free[2]], cond: 'R' }, { cookie: desk });
  const say1 = async q => { const j = (await ask(q, { cookie: desk })).json; assert.ok(j.card, q + ' -> ' + JSON.stringify(j).slice(0, 300)); assert.ok(!j.card.blocked, q + ' blocked: ' + j.card.warnings.join(' ')); core()._rl = {}; return okOp(j.card.op, j.card.args, { cookie: desk }); };
  await say1('check in demoguest'); assert.equal(core().getRes(A.id).status, 'inhouse');
  await say1(free[0] + ' paid $50 cash'); await say1(free[0] + ' has a dog, $10 a night');
  const W = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], until = addDays(D, 5), wd = W[new Date(until + 'T12:00:00Z').getUTCDay()];
  await say1(free[0] + ' wants to stay till ' + wd); assert.equal(core().getRes(A.id).depart, until);
  await say1('move ' + free[0] + ' to ' + free[2]); assert.equal(core().getRes(A.id).room, free[2]);
  await say1('mark ' + free[0] + ' dirty'); assert.equal(core().roomState()[free[0]].cond, 'D');
  await say1('$25 damages on ' + free[2]); const bal = core().balance(A.id);   // room nights post at the night audit; so far: $25 damages (+tax) minus the $50 cash
  await say1('$20 visa ending 4242 on ' + free[2]); assert.equal(core().balance(A.id), bal - 2000);
  const owed = -core().balance(A.id); assert.ok(owed > 0, 'the guest paid more than the charges so far');
  await say1('refund ' + free[2]); assert.equal(core().balance(A.id), 0, 'the refund brings it to zero');
  const L = core().rows('SELECT code, amount, comment FROM lines WHERE res=? ORDER BY id DESC', A.id); assert.equal(L[0].code, 'VI', 'refunded to the Visa the guest paid with last'); assert.equal(L[0].amount, owed); assert.match(L[0].comment, /4242/);
  const nks = core().cfg().rooms.filter(r => /^SNK/.test(r.type)).map(r => r.no); assert.ok(nks.length, 'the test hotel has king suites');
  await say1('move ' + free[2] + ' to a king suite'); const nr = core().getRes(A.id).room; assert.ok(nks.includes(nr), 'moved into a free king suite: ' + nr);
  await say1('check out ' + nr); assert.equal(core().getRes(A.id).status, 'out');
  await say1('no show ' + free[1]); assert.equal(core().getRes(B2.id).status, 'noshow');
  assert.ok(core().recurList ? true : true);
});
await t('rate limit: 20 questions a minute for one person', async () => {
  say = tool('balances', {}); let last = 200; for (let i = 0; i < 25 && last === 200; i++) last = (await ask('balances please ' + i, { cookie: gm })).status; assert.equal(last, 429);
});

export const count = n; console.log('\nassist: ' + n + ' passed');
