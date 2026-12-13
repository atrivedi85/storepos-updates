// Hotel Desk: tests for the AI learning loops (Dec 2026): what staff asked (masked, never the answer, thumbs), the new Ask Hotel Desk lookups, what the AI misread on IDs (counts only), the yellow "check this" boxes.
//   cloud/src/hotel-learn.js, hotel-ai-hints.js, hotel-assist.js, hotel-ai.js. The AI PC is a STAND-IN. Every name, number and picture is made up.
// Runs by itself:  node --no-warnings hotel/test/ailearn.test.mjs "$PWD"      and also at the end of api.test.mjs.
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


const LR = await import(path.join(repo, 'cloud/src/hotel-learn.js')), HINTS = await import(path.join(repo, 'cloud/src/hotel-ai-hints.js'));
const vote = (b, opt) => call('POST', '/assist/vote', b, opt), learn = opt => call('GET', '/ailearn', null, opt);
const asks = () => core().rows('SELECT * FROM asklog ORDER BY id'); const lastAsk = () => asks().pop();
const all = row => JSON.stringify(row);
const aiOff = () => { const e = new Error('off'); e.off = true; throw e; };

await t('stays and names for the tests (made up)', async () => {
  await okOp('resSave', { last: 'Seed', first: 'Sam', arrive: D, depart: addDays(D, 1), type: 'NK' });
  const A = core(), Y = D.slice(0, 4);
  addStay(A, { last: 'Decker', first: 'Dana', room: '155', arrive: Y + '-12-03', depart: Y + '-12-06', phone: '5025550101', guestId: 'T55512345' });
  addStay(A, { last: 'Zimmerman', first: 'Zed', room: '160', arrive: addDays(D, -10), depart: addDays(D, 2), status: 'out' });
});

/* ---------- loop 1: what staff asked ---------- */
await t('every question is kept per hotel with the lookup chosen and the outcome; digits, e-mails and guest names are removed; the answer is never kept', async () => {
  say = tool('find_stays', { guest: 'Dana Decker', room: '155', from: D.slice(0, 4) + '-12-01', to: D.slice(0, 4) + '-12-31' });
  const q = 'Stays for Dana Decker phone 502-555-0101 id T55512345 email dana@example.com room 155 card 4111 1111 1111 1111';
  const r = (await ask(q, { cookie: desk })).json; assert.equal(r.ok, true); assert.equal(r.tool, 'find_stays'); assert.ok(r.qid > 0); assert.ok(r.stays.length >= 1);
  const row = lastAsk(), s = all({ ...row, at: 0 });   // the saved time is a clock number (it can contain "555" by chance), not guest data
  assert.equal(row.id, r.qid); assert.equal(row.tool, 'find_stays'); assert.equal(row.outcome, 'answered'); assert.equal(row.role, 'desk'); assert.ok(row.total >= 1); assert.equal(row.vote, 0);
  for (const bad of ['Dana', 'Decker', '5025550101', '502-555-0101', '555', 'T55512345', '55512345', 'dana@example.com', '4111', 'example.com']) assert.ok(!s.includes(bad), 'kept: ' + bad + ' in ' + s);
  assert.match(row.q, /\[name\]/); assert.match(row.q, /\[#\]/); assert.match(row.q, /\[email\]/); assert.ok(row.q.includes('155'), 'a room number (3 digits) is not a secret');
  const p = JSON.parse(row.params); assert.equal(p.guest, '[given]'); assert.equal(p.room, '155'); assert.match(p.from, /^\d{4}-12-01$/);
  assert.ok(!/Decker|Dana|balance|conf|T\d{4}/.test(s) && !s.includes(r.stays[0].conf), 'no answer data in the row');
  assert.equal(coreB().one('SELECT COUNT(*) n FROM asklog').n, 0, 'only this hotel');
});
await t('masking helpers: runs of 4+ digits, phone-like groups, e-mails and every first or last name of the hotel (guests, profiles); simple "same question" key', async () => {
  const M = x => LR.maskText(core(), x);
  assert.equal(M('room 1234 and 12 3'), 'room [#] and 12 3'); assert.equal(M('call (502) 555-0101 now'), 'call [#] now'); assert.equal(M('x@y.org'), '[email]'); assert.equal(M('Zimmerman, Zed and zed'), '[name], [name] and [name]');
  assert.equal(M('who is in room 155'), 'who is in room 155'); assert.equal(M('4111111111111111'), '[#]'); assert.equal(M('ab 123456 cd').includes('123456'), false);
  assert.equal(LR.normText('Who was in room 155?'), LR.normText('room 155, who was in?')); assert.equal(LR.normText('Dirty rooms 12'), LR.normText('rooms dirty 99')); assert.notEqual(LR.normText('dirty rooms'), LR.normText('clean rooms'));
  assert.equal(LR.keepParams({ guest: 'Dana', company: 'Acme', room: '155', from: '2026-12-01', kind: 'a b;c', junk: '' }), JSON.stringify({ guest: '[given]', company: '[given]', room: '155', from: '2026-12-01', kind: 'a bc' }));
  core().sql.exec("INSERT INTO profiles(data) VALUES(?)", JSON.stringify({ last: 'Quimby', first: 'Quentin' })); core()._nameSet = null; assert.equal(M('Quimby came'), '[name] came');
});
await t('outcomes: empty, no lookup matched, a problem with the words, AI PC off and AI failure are each written down; none of them stops the answer', async () => {
  say = tool('find_stays', { room: '999' }); let j = (await ask('room 999 stays', { cookie: desk })).json; assert.equal(j.total, 0); assert.equal(lastAsk().outcome, 'empty'); assert.ok(j.qid);
  say = tool('nothing_here', {}); j = (await ask('tell me a joke', { cookie: desk })).json; assert.equal(j.understood, false); assert.equal(lastAsk().outcome, 'none'); assert.equal(lastAsk().tool, ''); assert.ok(j.qid);
  say = tool('day_list', { kind: 'bogus' }); j = (await ask('who is around', { cookie: desk })).json; assert.equal(j.problem, true); assert.equal(lastAsk().outcome, 'problem'); assert.equal(lastAsk().tool, 'day_list');
  const keep = site.ai; site.ai = async () => aiOff(); j = (await ask('who was in room 155', { cookie: desk })).json; assert.equal(j.offline, true); assert.equal(lastAsk().outcome, 'ai_off'); assert.ok(j.qid);
  site.ai = async () => { throw new Error('boom'); }; j = (await ask('who was in room 155', { cookie: desk })).json; assert.equal(j.ok, false); assert.equal(lastAsk().outcome, 'error'); site.ai = keep;
});
await t('thumbs: helpful / not helpful with an optional masked line "what did you want?"; housekeeping cannot; a bad id or vote is refused', async () => {
  say = tool('balances', {}); const j = (await ask('guests that owe', { cookie: desk })).json; const id = j.qid;
  assert.equal((await vote({ id, vote: 1 }, { cookie: desk })).status, 200); assert.equal(core().one('SELECT vote, want FROM asklog WHERE id=?', id).vote, 1);
  const r = await vote({ id, vote: -1, want: 'Dana Decker 5025550101 wanted a list of rooms for 4111111111111111' }, { cookie: gm }); assert.equal(r.status, 200);
  const row = core().one('SELECT vote, want FROM asklog WHERE id=?', id); assert.equal(row.vote, -1); assert.equal(row.want, '[name] [name] [#] wanted a list of rooms for [#]');
  assert.equal((await vote({ id, vote: 1, want: 'ignored' }, { cookie: desk })).status, 200); assert.equal(core().one('SELECT want FROM asklog WHERE id=?', id).want, '', 'a thumbs up keeps no line');
  for (const c of [hk, hks]) assert.equal((await vote({ id, vote: 1 }, { cookie: c })).status, 403);
  assert.equal((await vote({ id, vote: 1 }, { cookie: '' })).status, 401);
  assert.equal((await vote({ id: 999999, vote: 1 }, { cookie: desk })).status, 404); assert.equal((await vote({ id, vote: 5 }, { cookie: desk })).status, 400); assert.equal((await vote({ id: 'x', vote: 1 }, { cookie: desk })).status, 400);
  core().sql.exec('UPDATE asklog SET at=? WHERE id=?', Date.now() - 4 * 864e5, id); assert.equal((await vote({ id, vote: 1 }, { cookie: desk })).status, 404, 'too old to rate');
});
await t('"What staff asked": only the owner and managers can open it; similar questions are grouped; counts, last asked, what happened, what they wanted', async () => {
  core().sql.exec('DELETE FROM asklog'); say = tool('none', {});
  const ids = []; for (const q of ['Show the deep clean list for room 201', 'deep clean list, show for room 305?', 'the deep clean list for room 4444']) ids.push((await ask(q, { cookie: desk })).json.qid);
  await vote({ id: ids[0], vote: -1, want: 'rooms needing a deep clean' }, { cookie: desk });
  say = tool('find_stays', { room: '155' }); const good = (await ask('room 155 stays', { cookie: desk })).json.qid; await vote({ id: good, vote: 1 }, { cookie: desk });
  const good2 = (await ask('room 155 stays again', { cookie: desk })).json.qid; await vote({ id: good2, vote: -1 }, { cookie: night });
  for (const c of [desk, night, hk, hks, '']) assert.ok([401, 403].includes((await learn({ cookie: c })).status), 'only boss');
  for (const c of [owner, gm]) { const r = await learn({ cookie: c }); assert.equal(r.status, 200); }
  const d = (await learn({ cookie: owner })).json, g = d.asks.d30.groups; assert.equal(d.asks.d30.totals.asked, 5); assert.equal(d.asks.d30.totals.up, 1); assert.equal(d.asks.d30.totals.down, 2);
  assert.equal(g[0].count, 3); assert.match(g[0].text, /deep clean/); assert.deepEqual(g[0].wants, ['rooms needing a deep clean']); assert.equal(g[0].down, 1); assert.equal(g[0].outcomes.none, 3);
  assert.equal(g.length, 2, 'the answered 👍 one is left out; the answered 👎 one is in'); assert.equal(g[1].count, 1); assert.deepEqual(g[1].tools, ['find_stays']);
  assert.ok(d.asks.d30.tools.find(x => x.tool === 'find_stays').count === 2); assert.ok(!JSON.stringify(d).includes('Decker'));
  core().sql.exec('UPDATE asklog SET at=? WHERE id=?', Date.now() - 50 * 864e5, ids[2]); const d2 = (await learn({ cookie: owner })).json; assert.equal(d2.asks.d30.groups[0].count, 2); assert.equal(d2.asks.d90.groups[0].count, 3, '90 days still has it');
  core().sql.exec('UPDATE asklog SET outcome=? WHERE id=?', 'ai_off', ids[1]); const d3 = (await learn({ cookie: owner })).json; assert.equal(d3.asks.d30.groups[0].count, 1, 'the AI PC being off is not a missing lookup');
});
await t('old rows are deleted after 180 days', async () => {
  core().sql.exec('INSERT INTO asklog(at,bdate,role,q,norm,tool,params,outcome,total,vote,want) VALUES(?,?,?,?,?,?,?,?,?,?,?)', Date.now() - 200 * 864e5, D, 'desk', 'old', 'old', '', '{}', 'none', 0, 0, '');
  core().sql.exec('INSERT INTO aireads(at,bdate,state,idtype,filled,wrong) VALUES(?,?,?,?,?,?)', Date.now() - 200 * 864e5, D, 'KY', '', 'zip', '');
  core()._purged = {}; say = tool('none', {}); await ask('anything at all', { cookie: desk }); assert.equal(core().one("SELECT COUNT(*) n FROM asklog WHERE q='old'").n, 0);
  LR.recordRead(core(), { bdate: D }, { read: true, corr: { issuer: 'KY', idType: 'Driver license', filled: ['zip'], wrong: [] } }); assert.equal(core().one("SELECT COUNT(*) n FROM aireads WHERE at<?", Date.now() - 180 * 864e5).n, 0);
  core().sql.exec('DELETE FROM aireads');
});

/* ---------- the new lookups ---------- */
const look = async (name, params, who = desk) => { core()._rl = {}; say = tool(name, params); return (await ask('x ' + name, { cookie: who })).json; };
const tbl = j => j.doc.blocks.find(b => b.type === 'table');
await t('housekeeping: dirty / clean rooms, rooms out of order, who cleaned; params are checked; housekeeping logins are refused; a long number in a reason is blanked', async () => {
  const A = core(); A.setCond(['101', '102', '103'], { cond: 'D' }, true); A.setCond(['104', '105'], { cond: 'C' }, true);
  let j = await look('housekeeping', { kind: 'dirty' }); assert.equal(j.tool, 'housekeeping'); assert.deepEqual(tbl(j).rows.map(r => r[0]).slice(0, 3), ['101', '102', '103']); assert.match(j.summary, /rooms are dirty/);
  j = await look('housekeeping', { kind: 'clean' }); assert.ok(tbl(j).rows.some(r => r[0] === '104') && tbl(j).rows.some(r => r[0] === '105') && !tbl(j).rows.some(r => r[0] === '101')); j = await look('housekeeping', { kind: 'ready' }); assert.ok(tbl(j).rows.some(r => r[0] === '104') && !tbl(j).rows.some(r => r[0] === '101'), 'ready now means clean');
  A.sql.exec('INSERT INTO blocks(room,start,end,reason) VALUES(?,?,?,?)', '110', D, addDays(D, 2), 'Leak 4111 1111 1111 1111'); A.sql.exec('INSERT INTO blocks(room,start,end,reason) VALUES(?,?,?,?)', '111', addDays(D, 5), addDays(D, 6), 'later');
  j = await look('housekeeping', { kind: 'out_of_order' }); assert.deepEqual(tbl(j).rows.map(r => r[0]), ['110']); assert.ok(!JSON.stringify(j).includes('4111'), 'no card-like digits'); assert.match(JSON.stringify(j), /removed/);
  A.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,'change')", Date.now(), D, '201', 'D', 'C', 'maid@birch.example'); A.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,'change')", Date.now(), D, '202', 'D', 'R', 'maid@birch.example'); A.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,'sys')", Date.now(), D, '203', 'R', 'D', 'system');
  j = await look('housekeeping', { kind: 'cleaned', date: D }); assert.deepEqual(tbl(j).rows, [['maid@birch.example', 2, '201, 202']]); j = await look('housekeeping', { kind: 'cleaned', date: addDays(D, -3) }); assert.match(j.summary, /No cleaning/);
  assert.equal((await look('housekeeping', { kind: 'nonsense' })).problem, true); assert.equal((await look('housekeeping', { kind: 'cleaned', date: 'yesterday-ish' })).problem, true); assert.equal((await look('housekeeping', {})).problem, true);
  for (const c of [hk, hks]) { say = tool('housekeeping', { kind: 'dirty' }); assert.equal((await ask('dirty rooms', { cookie: c })).status, 403); }
  for (const c of [owner, gm, night]) assert.equal((await look('housekeeping', { kind: 'dirty' }, c)).tool, 'housekeeping');
});
await t('dnr_search: finds by name, never shows the ID number, birth date or phone; the whole feature off means no answer; any signed-in desk role may ask, housekeeping may not', async () => {
  const A = core(); A.dnrGroup = { hotelId: hotelA, hotelName: 'Birch Inn', hotels: [], at: Date.now() + 36e5, list: [{ id: 1, last: 'Trouble', first: 'Tim', guestId: 'ZZ998877', dob: '1980-05-06', phone: '5025559999', reason: 'Broke the door, paid with 4111 1111 1111 1111', category: 'Damage', hotelName: 'Birch Inn', by: 'Gus GM', bdate: D }, { id: 2, last: 'Other', first: 'Olga', guestId: '', reason: 'Smoking', category: 'Smoking', hotelName: 'Birch Inn', bdate: D }] };
  let j = await look('dnr_search', { name: 'Trouble' }); assert.equal(tbl(j).rows.length, 1); assert.equal(tbl(j).rows[0][0], 'Trouble, Tim'); const s = JSON.stringify(j);
  for (const bad of ['ZZ998877', '1980-05-06', '5025559999', '4111 1111']) assert.ok(!s.includes(bad), bad); assert.match(lastAsk().params, /"name":"\[given\]"/); assert.ok(!all(lastAsk()).includes('Trouble'));
  j = await look('dnr_search', {}); assert.equal(j.total, 2); j = await look('dnr_search', { name: 'Nobody' }); assert.match(j.summary, /Nobody called/);
  assert.equal((await look('dnr_search', { name: 'Olga' }, night)).total, 1); say = tool('dnr_search', {}); assert.equal((await ask('dnr', { cookie: hk })).status, 403);
  await okOp('rulesSave', { page: 'modules', values: { dnr: false } }); j = await look('dnr_search', { name: 'Trouble' }); assert.equal(j.problem, true); assert.match(j.summary, /switched off/);
  await okOp('rulesSave', { page: 'modules', values: { dnr: true } }); A.dnrGroup = null;
});
await t('weekly_due: weekly guests in house that end within the days asked (1 to 14, default 7); short stays and other days are left out', async () => {
  const A = core(); addStay(A, { last: 'Weekly', first: 'Wes', room: '170', status: 'inhouse', arrive: addDays(D, -4), depart: addDays(D, 3), wk: true });
  addStay(A, { last: 'Stuck', first: 'Sue', room: '171', status: 'inhouse', arrive: addDays(D, -4), depart: addDays(D, 2), wk: true, wkDue: true });
  addStay(A, { last: 'Short', first: 'Sid', room: '172', status: 'inhouse', arrive: addDays(D, -1), depart: addDays(D, 2) }); addStay(A, { last: 'Later', first: 'Lee', room: '173', status: 'inhouse', arrive: addDays(D, -4), depart: addDays(D, 12), wk: true });
  let j = await look('weekly_due', {}); assert.deepEqual(j.stays.map(s => s.name).sort(), ['Stuck, Sue', 'Weekly, Wes']); assert.match(j.stays.find(s => s.room === '171').note, /booked next/);
  j = await look('weekly_due', { days: 2 }); assert.deepEqual(j.stays.map(s => s.name), ['Stuck, Sue']); j = await look('weekly_due', { days: 99 }); assert.equal(j.stays.length, 3, 'days is cut to 14'); j = await look('weekly_due', { days: 'abc' }); assert.equal(j.stays.length, 2);
  say = tool('weekly_due', {}); assert.equal((await ask('weekly', { cookie: hks })).status, 403);
});
await t('revenue_by_type: room charges posted per room type for the dates; other charges are left out; dates are checked', async () => {
  const A = core(), id = addStay(A, { last: 'Rev', first: 'Ray', room: '180', arrive: D, depart: addDays(D, 2), type: 'NK' }), id2 = addStay(A, { last: 'Rev2', first: 'Rae', room: '181', arrive: D, depart: addDays(D, 1), type: 'SNK' });
  const ln = (res, code, n) => A.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user) VALUES(?,?,?,?,?,?,?,?)', res, D, Date.now(), code, code, '', n, 'x');
  ln(id, 'RM', 8000); ln(id, 'RM', 8000); ln(id, 'TX', 500); ln(id2, 'RM', 10500);
  const kinds = A.kindOf(A.cfg()); assert.equal(kinds.RM, 'ROOM');
  const j = await look('revenue_by_type', { from: D, to: D }), rows = tbl(j).rows; const nk = rows.find(r => /King/.test(r[0]) && r[2] === 16000 + (A.one("SELECT COALESCE(SUM(amount),0) n FROM lines l JOIN res r ON r.id=l.res WHERE l.code='RM' AND l.bdate=? AND r.id NOT IN (?,?) AND r.data LIKE '%\"type\":\"NK\"%'", D, id, id2).n));
  assert.ok(nk, JSON.stringify(rows)); assert.ok(rows.some(r => r[2] === 10500 && r[1] === 1 && r[3] === 10500)); assert.ok(!rows.some(r => r[2] === 500)); assert.match(j.summary, /Room revenue \$/);
  assert.equal((await look('revenue_by_type', { from: 'soon' })).problem, true); assert.match((await look('revenue_by_type', { from: addDays(D, -900), to: D })).summary, /two years/);
  say = tool('revenue_by_type', {}); assert.equal((await ask('rev', { cookie: hk })).status, 403); assert.equal((await look('revenue_by_type', { from: addDays(D, 400), to: addDays(D, 401) })).total, 0);
});
await t('the list the AI is shown names the new lookups; nothing here writes (reservations, lines, blocks are unchanged by asking)', async () => {
  const p = (await import(path.join(repo, 'cloud/src/hotel-assist.js'))).promptFor(core().cfg(), { role: 'owner' }, 'x'); for (const k of ['housekeeping', 'dnr_search', 'weekly_due', 'revenue_by_type']) assert.match(p.context, new RegExp('- ' + k + ':'));
  const before = [core().one('SELECT COUNT(*) n FROM res').n, core().one('SELECT COUNT(*) n FROM lines').n, core().one('SELECT COUNT(*) n FROM blocks').n, core().one('SELECT COUNT(*) n FROM hklog').n];
  for (const [k, pr] of [['housekeeping', { kind: 'dirty' }], ['dnr_search', {}], ['weekly_due', {}], ['revenue_by_type', {}]]) await look(k, pr);
  assert.deepEqual([core().one('SELECT COUNT(*) n FROM res').n, core().one('SELECT COUNT(*) n FROM lines').n, core().one('SELECT COUNT(*) n FROM blocks').n, core().one('SELECT COUNT(*) n FROM hklog').n], before);
});

/* ---------- loop 2: what the AI misread ---------- */
const FILLED = ['last', 'first', 'addr1', 'city', 'state', 'zip', 'guestId', 'dob', 'expires'];
const checkin = (extra, corr, who) => op('aiCheckIn', { mode: 'save', last: 'Samplefield', first: 'Alexa', addr1: '100 Test Street', city: 'Exampleville', state: 'KY', zip: '40000', country: 'United States', guestId: 'T123-456-789', dob: '1990-01-02', phone: '502-555-0188', type: 'NK', room: core().cfg().rooms.filter(x => x.type === 'NK')[(checkin.n = (checkin.n || 0) + 1) % 8].no, nights: 2, adults: 1, children: 0, rate: null, idType: 'Driver license', idExpires: '2029-12-31', read: true, ...extra, ...(corr ? { corr } : {}) }, who);
await t('a saved AI card counts only the box names and the issuing state; values and the picture are never kept; bad names are ignored; no count when the desk typed it all', async () => {
  core().sql.exec('DELETE FROM aireads'); const IMGX = jpg(4000, 0x42);
  let r = await checkin({ idImage: IMGX }, { issuer: 'KY', idType: 'Driver license', filled: FILLED, wrong: ['zip', 'city'] }, { cookie: desk }); assert.equal(r.status, 200, JSON.stringify(r.json));
  const row = core().one('SELECT * FROM aireads'); assert.deepEqual([row.state, row.idtype, row.filled], ['KY', 'Driver license', FILLED.join(',')]); assert.deepEqual(row.wrong.split(',').sort(), ['city', 'zip']);
  const s = all({ ...row, at: 0, id: 0 }); for (const bad of ['Samplefield', 'Alexa', 'T123', '40000', 'Exampleville', '1990', IMGX.slice(40, 90)]) assert.ok(!s.includes(bad), bad);
  r = await checkin({}, { issuer: 'ky; DROP', idType: 'Spaceship', filled: ['zip', 'zip', 'hair', '<b>'], wrong: ['zip', 'last', 'sex'] }, { cookie: gm }); assert.equal(r.status, 200); const r2 = core().rows('SELECT * FROM aireads ORDER BY id').pop();
  assert.deepEqual([r2.state, r2.idtype, r2.filled, r2.wrong], ['??', '', 'zip', 'zip'], 'a wrong box that was not filled is ignored; unknown names are dropped');
  const n = core().one('SELECT COUNT(*) n FROM aireads').n; await checkin({ read: false }, { issuer: 'KY', filled: ['zip'], wrong: [] }, { cookie: desk }); await checkin({}, undefined, { cookie: desk }); await checkin({}, { issuer: 'KY', filled: [], wrong: [] }, { cookie: desk });
  assert.equal(core().one('SELECT COUNT(*) n FROM aireads').n, n, 'not read by the AI, no counts sent, nothing filled: nothing counted');
  const dnrBad = await checkin({ last: '' }, { issuer: 'KY', filled: ['zip'], wrong: [] }, { cookie: desk }); assert.equal(dnrBad.status, 400); assert.equal(core().one('SELECT COUNT(*) n FROM aireads').n, n, 'a refused save is not counted');
  assert.equal((await checkin({}, { issuer: 'KY', filled: ['zip'], wrong: [] }, { cookie: hk })).status, 403); assert.equal(core().one('SELECT COUNT(*) n FROM aireads').n, n);
});
const feed = (state, n, wrong, field = 'zip', idtype = 'Driver license') => { for (let i = 0; i < n; i++) core().sql.exec('INSERT INTO aireads(at,bdate,state,idtype,filled,wrong) VALUES(?,?,?,?,?,?)', Date.now() + i, D, state, idtype, 'last,' + field, i < wrong ? field : ''); };
await t('"check this": a box wrong in 30% or more of the last 10 reads of a state (at least 3 filled and 2 wrong) is flagged; below that, or too few reads, it is not', async () => {
  core().sql.exec('DELETE FROM aireads'); feed('OH', 10, 3); assert.deepEqual(LR.weakFields(core(), 'OH'), ['zip'], '3 of 10 = 30%');
  feed('IN', 10, 2); assert.deepEqual(LR.weakFields(core(), 'IN'), [], '2 of 10 = 20%'); feed('TN', 2, 2); assert.deepEqual(LR.weakFields(core(), 'TN'), [], 'only 2 reads'); feed('MO', 3, 1); assert.deepEqual(LR.weakFields(core(), 'MO'), [], '1 wrong is not a trend');
  feed('WV', 3, 2); assert.deepEqual(LR.weakFields(core(), 'WV'), ['zip']);
  core().sql.exec('DELETE FROM aireads'); feed('AL', 10, 10); feed('AL', 10, 0); assert.deepEqual(LR.weakFields(core(), 'AL'), [], 'only the LAST 10 reads count: the newest ten were all right');
  assert.deepEqual(LR.weakFields(core(), ''), []); assert.deepEqual(LR.weakFields(core(), '??'), []); assert.deepEqual(LR.weakFields(core(), "KY'; --"), []);
  core().sql.exec('DELETE FROM aireads'); feed('KY', 10, 4, 'city'); feed('KY', 0, 0); core().sql.exec("UPDATE aireads SET filled='last,city,zip' WHERE state='KY'"); assert.deepEqual(LR.weakFields(core(), 'KY'), ['city']);
});
await t('AI Check-in read: the card says which boxes to check for that state, shows the state\'s hint, and the picture goes to the AI PC with the layout hints', async () => {
  core().sql.exec('DELETE FROM aireads'); feed('KY', 10, 4, 'zip'); const seenV = []; const keep = site.ai;
  site.ai = async (kind, body) => { seenV.push({ kind, body }); return { title: 'Kentucky Driver License', summary: '', review: '', fields: [{ label: 'Last Name', value: 'SAMPLEFIELD' }, { label: 'First Name', value: 'ALEXA' }, { label: 'Address', value: '100 TEST STREET, EXAMPLEVILLE, KY 40000' }, { label: 'DOB', value: '01/02/1990' }, { label: 'DLN', value: 'T123-456-789' }, { label: 'Exp', value: '12/31/2029' }] }; };
  const j = (await call('POST', '/ai/read', { image: jpg(5000, 0x43) }, { cookie: desk })).json; assert.equal(j.ok, true); assert.equal(j.issuer, 'KY'); assert.deepEqual(j.check, ['zip']); assert.ok(j.hints.some(h => h.field === 'zip' && /Kentucky/.test(h.text)));
  assert.equal(seenV[0].kind, 'vision'); assert.match(seenV[0].body.hint, /4b = date it expires/); assert.match(seenV[0].body.hint, /KY: In Kentucky licenses the ZIP/); assert.ok(seenV[0].body.hint.length <= 900); assert.ok(!/SAMPLE|ALEXA/.test(seenV[0].body.hint), 'the hint holds no guest data');
  core().sql.exec('DELETE FROM aireads'); const j2 = (await call('POST', '/ai/read', { image: jpg(5000, 0x43) }, { cookie: desk })).json; assert.deepEqual(j2.check, []); assert.ok(j2.hints.length > 0, 'the table has lines for KY even with no problem yet');
  site.ai = keep;
});
await t('issuing state: from a labelled field, else the name in the title, else the address state; a passport has none; hints table helpers', async () => {
  const AIm = await import(path.join(repo, 'cloud/src/hotel-ai.js')), m = v => AIm.mapId(v).issuer;
  assert.equal(m({ title: 'Ohio Driver License', fields: [{ label: 'Last Name', value: 'X' }, { label: 'Issuing State', value: 'Kentucky' }] }), 'KY'); assert.equal(m({ title: 'Commonwealth of Kentucky Driver License', fields: [] }), 'KY');
  assert.equal(m({ title: 'Driver license', fields: [{ label: 'Address', value: '1 A ST, TOWN, TN 37000' }] }), 'TN'); assert.equal(m({ title: 'Passport', fields: [{ label: 'Address', value: '1 A ST, TOWN, TN 37000' }] }), ''); assert.equal(m({ title: 'West Virginia ID card', fields: [] }), 'WV');
  assert.equal(AIm.stateCode('new york'), 'NY'); assert.equal(AIm.stateCode('Narnia'), ''); assert.equal(HINTS.hintsFor('ky')[0].field, 'zip'); assert.deepEqual(HINTS.hintsFor('ZZ'), []); assert.ok(HINTS.visionHint(['ZZ', 'KY', 'KY']).split('KY:').length === 3 && HINTS.visionHint(['KY']).length < 900);
});
await t('"How well the AI reads IDs": % per box and per state for 30 and 90 days; owner and manager only; counts hold no values', async () => {
  core().sql.exec('DELETE FROM aireads'); feed('KY', 20, 3, 'zip'); feed('OH', 5, 0, 'zip', 'ID card'); core().sql.exec('INSERT INTO aireads(at,bdate,state,idtype,filled,wrong) VALUES(?,?,?,?,?,?)', Date.now() - 60 * 864e5, D, 'KY', 'Driver license', 'last,zip', 'zip');
  for (const c of [desk, hk]) assert.equal((await learn({ cookie: c })).status, 403);
  const d = (await learn({ cookie: gm })).json, k30 = d.ids.d30.states.find(x => x.state === 'KY'), k90 = d.ids.d90.states.find(x => x.state === 'KY');
  assert.equal(d.ids.d30.reads, 25); assert.equal(k30.reads, 20); assert.deepEqual(k30.fields.zip, { filled: 20, wrong: 3 }); assert.equal(k30.fields.last.wrong, 0); assert.equal(d.ids.d90.reads, 26); assert.deepEqual(k90.fields.zip, { filled: 21, wrong: 4 }); assert.deepEqual(d.ids.d30.fields.zip, { filled: 25, wrong: 3 });
  assert.equal(d.ids.d30.states.find(x => x.state === 'OH').idType, 'ID card'); assert.deepEqual(d.weak, [], 'the 3 wrong ones are older than the newest 10 KY reads');
  core().sql.exec("UPDATE aireads SET wrong='zip' WHERE state='KY' AND id IN (SELECT id FROM aireads WHERE state='KY' ORDER BY id DESC LIMIT 4)"); assert.deepEqual((await learn({ cookie: owner })).json.weak, [{ state: 'KY', fields: ['zip'] }]);
  assert.ok(d.hints.states.KY && d.hints.general.length >= 3 && d.fieldNames.zip); assert.ok(!JSON.stringify(d).match(/Samplefield|T123/));
});
await t('where staff get stuck: counts per day, masked messages, never who; guest messages and Staff Chat grouped by topic, masked (Learning Center)', async () => {
  const ux = (ev, c) => call('POST', '/ux', { ev }, { cookie: c });
  // a guest who only messaged (never stayed) is masked too, by the name on the message thread
  core().sql.exec("INSERT INTO gthreads(cx, provider, guest, last_at, last_text, unread) VALUES('t-zq', 'test', 'Zelda Quokka', ?, '', 0)", Date.now());
  const th = core().one("SELECT id FROM gthreads WHERE cx='t-zq'").id;
  for (const txt of ['Hi this is Zelda, can I get a late checkout? 502-555-0199', 'Can I get a late checkout?', 'can i get late checkout please', 'Is there parking for a truck?']) core().sql.exec("INSERT INTO gmsgs(thread, cx, dir, text, sender, at, state, err, att) VALUES(?, '', 'in', ?, 'guest', ?, 'ok', '', '')", th, txt, Date.now());
  core().sql.exec("INSERT INTO chat(at, upd, user, name, role, text, pic, pw, ph, reply, todo, done_at, done_by, del, react) VALUES(?, ?, 'desk@birch.example', 'Dot Desk', 'desk', 'room 112 toilet is leaking again', 0, 0, 0, 0, 0, 0, '', 0, '')", Date.now(), Date.now());
  core()._nameSet = null;   // the list of names is kept for a minute; this test added a guest just now
  let r = await ux([['err', 'Walk-In step 2', 'Pick the room to assign.'], ['err', 'Walk-In step 2', 'Pick the room to assign.', 3], ['cancel', 'Walk-In step 3'], ['back', 'Walk-In step 3 to 2'], ['screen', 'arrivals'], ['err', 'Guest Folio', 'Zelda Quokka owes 4111111111111111 call 502-555-0199 zq@mail.example'], ['nope', 'x'], 'junk'], desk);
  assert.equal(r.status, 200); assert.equal(r.json.n, 6);
  assert.equal((await ux([['screen', 'housekeeping']], hk)).status, 200, 'housekeeping logins are counted too');
  const rows = core().rows('SELECT * FROM uxlog'); assert.ok(rows.every(x => !/desk@|Dot/.test(JSON.stringify(x))), 'never who');
  assert.equal(rows.find(x => x.msg === 'Pick the room to assign.').n, 4, 'the same message on the same day is one row with a count');
  const fol = rows.find(x => x.place === 'Guest Folio').msg; assert.ok(!/Zelda|Quokka|4111|0199|@/.test(fol), 'masked: ' + fol); assert.match(fol, /\[name\]/);
  assert.equal((await learn({ cookie: desk })).status, 403);
  const d = (await learn({ cookie: owner })).json, U = d.ux.d30, T = d.talk.d30;
  assert.equal(U.errors[0].n, 4); assert.equal(U.cancels[0].place, 'Walk-In step 3'); assert.equal(U.backs[0].place, 'Walk-In step 3 to 2'); assert.ok(U.screens.some(x => x.place === 'arrivals'));
  assert.equal(T.guestMsgs, 4); assert.equal(T.guests[0].count, 2, 'the two late checkout questions are grouped'); assert.ok(T.staff.some(x => /toilet is leaking/.test(x.text)));
  assert.ok(!/Zelda|Quokka|0199|Dot Desk/.test(JSON.stringify(d.talk)), 'no guest or staff names, no phone numbers');
  assert.ok(!BK.TABLES.includes('uxlog'), 'not in the backup');
  // Store POS totals: Hotel Desk asks Ledger Desk with the login's e-mail (stand-in here); only that e-mail's stores come back
  const asked = []; site.posTotals = async em => { asked.push(em); return em === 'bea@birch.example' ? [{ name: 'Corner Shop', seen: Date.now(), days: [{ day: D, sales: 3, amount: 30, refunds: 0, refundAmt: 0, tax: 2, discount: 0, pay: { Cash: 30 }, hours: Array(24).fill(0), cats: {}, top: [] }] }] : []; };
  assert.equal((await learn({ cookie: owner })).json.pos[0].name, 'Corner Shop'); assert.deepEqual((await learn({ cookie: gm })).json.pos, []); assert.deepEqual(asked, ['bea@birch.example', 'gm@birch.example']);
  assert.equal((await learn({ cookie: desk })).status, 403); assert.equal(asked.length, 2, 'a desk login never gets as far as asking');
  site.posTotals = null;
});
await t('Guest Messages: Suggest reply asks the AI PC with the conversation and the hotel facts (nothing kept); the training pairs are masked and leave nothing private', async () => {
  const RPLY = await import(path.join(repo, 'cloud/src/hotel-reply.js'));
  const th = core().one("SELECT id FROM gthreads WHERE cx='t-zq'").id, at0 = Date.now() - 3600e3, msg = (dir, text, k) => core().sql.exec("INSERT INTO gmsgs(thread, cx, dir, text, sender, at, state, err, att) VALUES(?, '', ?, ?, 'x', ?, ?, '', '')", th, dir, text, at0 + k * 1000, dir === 'out' ? 'sent' : 'ok');
  core().sql.exec('DELETE FROM gmsgs WHERE thread=?', th);
  msg('in', 'Can I get a late checkout please?', 1); msg('out', 'Checkout is at 11:00 AM. We will check with housekeeping and let you know.', 2);
  msg('in', 'Hi this is Zelda, is breakfast included?', 3); msg('out', 'Yes Zelda, breakfast is 7 to 9.', 4);                     // the reply names the guest: dropped
  msg('in', 'My friend Jonathan Brightwater will pick up the key', 5); msg('out', 'No problem, see you soon.', 6);              // a name the hotel never saw: dropped
  msg('in', 'see www.example.com for my flight', 7); msg('out', 'Thanks!', 8);                                                   // a link: dropped
  msg('in', 'Can we bring our dog?', 9);
  core()._nameSet = null; script.reply = () => ({ reply: '  Dogs   are welcome for a small fee.  ' }); const keepAi = site.ai; site.ai = async (kind, body) => { seen.push({ kind, body }); return script[kind](body); };
  const pairs = RPLY.exportReplies(core()); assert.equal(pairs.length, 1, JSON.stringify(pairs)); assert.equal(pairs[0].convo[0].text, 'Can I get a late checkout please?'); assert.match(pairs[0].reply, /^Checkout is at 11:00 AM/);
  assert.match(pairs[0].facts, /Check-out by: 11:00 AM/); assert.ok(!/Birch|phone|Wi-Fi/i.test(pairs[0].facts), 'no hotel name, phone or Wi-Fi in the training facts: ' + pairs[0].facts);
  assert.equal(RPLY.mergeReplies([pairs, pairs]).rows.length, 1, 'the same pair from two hotels is listed once');
  await okOp('rulesSave', { page: 'privacy', values: { aiLearnMsgs: false } }); assert.deepEqual(RPLY.exportReplies(core()), [], 'the hotel switched it off'); await okOp('rulesSave', { page: 'privacy', values: { aiLearnMsgs: true } });
  const n0 = seen.length; let r = await call('POST', '/gm/suggest', { id: th }, { cookie: desk });
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.suggestion, 'Dogs are welcome for a small fee.', JSON.stringify(r.json));
  const sent = seen.slice(n0).find(x => x.kind === 'reply'); assert.ok(sent, 'the AI PC was asked'); assert.match(sent.body.convo, /Guest: Can we bring our dog\?$/); assert.match(sent.body.convo, /^Front desk: Yes Zelda/, sent.body.convo); assert.equal(sent.body.convo.split('\n').length, 6, 'the last 6 messages'); assert.match(sent.body.facts, /Check-in from: 3:00 PM/);
  assert.equal((await call('POST', '/gm/suggest', { id: th }, { cookie: hk })).status, 403, 'housekeeping never sees guest messages');
  msg('out', 'They are welcome.', 10); assert.equal((await call('POST', '/gm/suggest', { id: th }, { cookie: desk })).status, 400, 'nothing new to answer');
  assert.equal((await call('POST', '/gm/suggest', { id: 99999 }, { cookie: desk })).status, 404);
  script.reply = () => { const e = new Error('off'); e.off = true; throw e; }; msg('in', 'Hello?', 11); r = await call('POST', '/gm/suggest', { id: th }, { cookie: desk }); assert.equal(r.json.ok, false); assert.ok(r.json.offline);
  site.ai = keepAi;
});
await t('the backup does not hold the counts; the restore leaves them alone (they are counts, not hotel records)', async () => {
  assert.ok(!BK.TABLES.includes('asklog') && !BK.TABLES.includes('aireads'));
});
await t('privacy page: says only counts are kept, never the picture or guest details, and that no AI model is trained on guest data', async () => {
  const h = fs.readFileSync(path.join(repo, 'cloud/site/hotel-privacy.html'), 'utf8'); assert.match(h, /<h3>Improving the AI features<\/h3>/); assert.match(h, /Guest ID photos, ID details, card details and payments are never used to train any AI/); assert.match(h, /Let the AI learn from guest messages/); assert.match(h, /never keeps the ID picture/); assert.match(h, /never records who did it or what was typed into a box/);
});

export const count = n; console.log('\nailearn: ' + n + ' passed');
