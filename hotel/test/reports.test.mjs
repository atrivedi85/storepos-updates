// Hotel Desk: tests for the reports added in Nov 2026 (cloud/src/hotel-reports.js and hotel-reports2.js).
// Runs by itself:  node --no-warnings hotel/test/reports.test.mjs "$PWD"      and also at the end of api.test.mjs.
// It makes its own website stand-in and its own hotel ("Sierra Inn", the 55-room starter) and plays three nights, then checks every report's numbers against sums worked out here by hand.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async (p, opt) => { const r = await call('GET', p, null, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const rep = (name, q = '', opt) => get('/report?name=' + name + (q ? '&' + q : ''), opt);
// What a document holds, for the tests: a table by heading, a cell by row label.
const tbl = (d, head) => { const b = d.blocks.find(x => x.type === 'table' && x.heading === head); assert.ok(b, 'no table "' + head + '" in ' + d.title + ': ' + d.blocks.filter(x => x.heading).map(x => x.heading).join(' | ')); return b; };
const rowOf = (b, first) => { const r = b.rows.find(x => (x[0] && typeof x[0] === 'object' ? x[0].v : x[0]) === first); assert.ok(r, 'no row "' + first + '" in ' + b.heading); return r; };
const cv = x => x && typeof x === 'object' ? x.v : x;
const kvOf = (d, head, label) => { const b = d.blocks.find(x => x.type === 'kv' && x.heading === head); assert.ok(b, 'no list "' + head + '"'); const r = b.rows.find(x => x[0] === label); assert.ok(r, 'no line "' + label + '"'); return r[1]; };
const cardOf = (d, label) => { const b = d.blocks.find(x => x.type === 'cards'); const r = b.rows.find(x => x[0] === label); assert.ok(r, 'no card ' + label); return r[1]; };
const taxOf = amt => [6.24, 3, 1].reduce((s, p) => s + Math.round(amt * p / 100), 0);   // the three starter taxes on one charge

/* ---------- one hotel, played for three nights ---------- */
let master, owner, gm, desk, night, hk, hotel, D;
const st = async c => (await call('GET', '/state', null, c ? { cookie: c } : {})).json;
const cfg = async () => (await st()).config;
const core = () => site.coreOf(hotel);
let ids = {};
await t('setup: a hotel, a manager, front desk, night auditor and housekeeper, taxes with authorities, reason lists', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Sierra Inn', ownerName: 'Olive Owner', ownerEmail: 'olive@sierra.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'oliveowner123' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@sierra.com', 'Gina GM', 'manager'); desk = await mk('desk@sierra.com', 'Dee Desk', 'desk'); night = await mk('night@sierra.com', 'Nina Night', 'night'); hk = await mk('maid@sierra.com', 'May Maid', 'hk');
  D = (await cfg()).bdate;
  await okOp('rulesSave', { page: 'taxrules', values: { jurisdictions: [{ name: 'State of Kentucky' }, { name: 'Louisville Metro' }], exemptions: [{ name: 'Government guests', guestType: 'government', afterNights: 0, taxes: [], cert: true }] } });
  const c = await cfg(); await okOp('configSave', { config: { taxes: c.taxes.map(x => ({ ...x, jur: x.code === 'T1' ? 'State of Kentucky' : 'Louisville Metro' })) } });
  await okOp('rulesSave', { page: 'reasons', values: { void: [{ name: 'Guest complaint', active: true, sup: false }], adjust: [{ name: 'Rate dispute', active: true, sup: false }] } });
  await okOp('rulesSave', { page: 'cashier', values: { deskAdjust: 5000 } });
  await okOp('rulesSave', { page: 'audit', values: { variance: 100, highBalance: 0 } });
  await okOp('pinSet', { pin: '4321' }, { cookie: gm });
  await okOp('rulesSave', { page: 'budget', values: { months: [{ month: D.slice(0, 7), roomRev: 1000000, occ: 50, adr: 8000, revpar: 4000 }] } });
});
const res = async (a, opt) => (await okOp('resSave', a, opt)).id;
const rrow = id => core().getRes(id);
await t('play the three nights: walk-ins, a government stay, a no show, an Expedia and a website booking, a void, an adjustment, an early check-out, a rate change, a comp night', async () => {
  const k = core();
  ids.A = (await okOp('walkIn', { last: 'Alpha', first: 'Al', room: '102', type: 'NK', depart: addDays(D, 3), adults: 2, children: 1, source: 'Walk-In', guarantee: 'Credit Card', payType: 'Card', cardType: 'VI', cardLast4: '4242', phone: '5025550101', email: 'a@x.com' })).id;
  ids.B = (await okOp('walkIn', { last: 'Bravo', first: 'Bo', room: '103', type: 'NQQ', depart: addDays(D, 2), adults: 1, source: 'Walk-In', guarantee: 'Cash', guestType: 'government', exemptCert: 'GOV-77' })).id;
  ids.C = await res({ last: 'Charlie', first: 'Cy', arrive: D, depart: addDays(D, 1), type: 'NK', rate: 8000, source: 'Expedia', phone: '5025550103' });
  { const x = rrow(ids.C); x.channel = 'expedia'; x.commission = { pct: 18, amount: 1440, who: 'Expedia' }; k.putRes(x); }
  ids.E = await res({ last: 'Echo', first: 'Ed', arrive: addDays(D, 1), depart: addDays(D, 3), type: 'SNK', rate: 10500, source: 'Website: fb' });
  { const x = rrow(ids.E); x.channel = 'web'; k.putRes(x); }
  ids.F = await res({ last: 'Foxtrot', first: 'Fi', arrive: addDays(D, 2), depart: addDays(D, 3), type: 'NK', rate: 8000, source: 'Booking.com' });
  { const x = rrow(ids.F); x.channel = 'booking'; x.commission = { pct: 15, amount: 1200, who: 'Booking.com' }; k.putRes(x); }
  ids.G = await res({ last: 'Golf', first: 'Gi', arrive: addDays(D, 1), depart: addDays(D, 2), type: 'NQQ', rate: 8500, source: 'Phone' }); await okOp('cancel', { id: ids.G, reason: 'Changed plans' });
  // money on Alpha: a $25 pet fee that is voided with a reason, a $100 misc charge and a $60 adjustment that needs the manager's PIN
  await okOp('post', { res: ids.A, code: 'PET', amount: 2500, kind: 'charge', comment: 'dog' });
  const pet = k.rows("SELECT id FROM lines WHERE res=? AND code='PET' AND par=''", ids.A)[0].id; await okOp('voidLine', { line: pet, reasonCode: 'Guest complaint', comment: 'no dog after all' }, { cookie: desk });
  await okOp('post', { res: ids.A, code: 'MS', amount: 10000, kind: 'charge', comment: 'fruit basket' });
  const r = await op('post', { res: ids.A, code: 'MS', amount: 6000, kind: 'adjust', comment: 'late room', reasonCode: 'Rate dispute', mpin: '4321' }, { cookie: desk }); assert.equal(r.status, 200, JSON.stringify(r.json));
  await okOp('nightAudit', { date: D }, { cookie: night });
  // night 2: Echo checks in; Bravo pays and leaves early; Alpha's rate drops for the night; Echo has a booked 10500
  ids.Eroom = '136'; await okOp('checkIn', { id: ids.E, room: '136' });
  await okOp('post', { res: ids.B, code: 'CA', amount: 8500, kind: 'payment' }); await okOp('checkOut', { id: ids.B, ok: ['earlyFee'] });
  { const x = rrow(ids.A); x.rates = { ...x.rates, [addDays(D, 1)]: 7000 }; k.putRes(x); }
  await okOp('nightAudit', { date: addDays(D, 1) }, { cookie: night });
  // night 3: Foxtrot arrives, Echo's last night is comped ($0)
  await okOp('checkIn', { id: ids.F, room: '107' });
  { const x = rrow(ids.E); x.rates = { ...x.rates, [addDays(D, 2)]: 0 }; k.putRes(x); }
  await okOp('nightAudit', { date: addDays(D, 2) }, { cookie: night });
  assert.equal((await cfg()).bdate, addDays(D, 3));
});
const D1 = () => addDays(D, 1), D2 = () => addDays(D, 2), D3 = () => addDays(D, 3);


/* ================= the numbers, night by night ================= */
const NIGHTS = () => [{ d: D, sold: 2, room: 16500, other: 4000, adj: -6000, tax: 1069, rm: 2 }, { d: D1(), sold: 2, room: 17500, other: 0, adj: 0, tax: 1792, rm: 2 }, { d: D2(), sold: 3, room: 16000, other: 0, adj: 0, tax: 1638, rm: 3 }];
const sumLines = (sql, ...p) => core().rows(sql, ...p)[0].n;
await t('Manager Flash: the day, the month so far, the last 14 days, the front desk now, what was collected, money owed', async () => {
  const f = await rep('flash', 'from=' + D);
  assert.equal(cardOf(f, 'Rooms sold'), 2); assert.equal(cardOf(f, 'Occupancy'), 3.64); assert.equal(cardOf(f, 'ADR'), 8250); assert.equal(cardOf(f, 'RevPAR'), 300); assert.equal(cardOf(f, 'Room revenue'), 16500); assert.equal(cardOf(f, 'Total revenue'), 20500);
  const b = tbl(f, 'Day, month and year'); assert.equal(cv(rowOf(b, 'Tax collected')[1]), 1069); assert.equal(cv(rowOf(b, 'Guests')[1]), 4); assert.equal(cv(rowOf(b, 'Room revenue per guest')[1]), 4125); assert.equal(cv(rowOf(b, 'Room revenue')[2]), 16500);
  const l14 = tbl(f, 'Last 14 days'); assert.equal(l14.rows.length, 14); const last = l14.rows.at(-1); assert.deepEqual([last[0], last[2], last[3], last[4], last[5], last[6]], [D, 2, 3.64, 8250, 16500, 4000]);
  assert.equal(kvOf(f, 'Front desk now (business date ' + D3() + ')', 'In house now'), 3); assert.equal(kvOf(f, 'Front desk now (business date ' + D3() + ')', 'Vacant rooms'), 52);
  const f1 = await rep('flash', 'from=' + D1()); const pay = tbl(f1, 'Collected on ' + D1() + ' by payment type'); assert.deepEqual(pay.rows[0], ['Cash', 1, 8500]); assert.equal(pay.foot[2], 8500);
  const owed = sumLines('SELECT SUM(amount) n FROM lines'); assert.equal(kvOf(f, 'Money owed to the hotel (end of ' + D3() + ')', 'Guest ledger (in-house balances)'), owed); assert.equal(owed, 21569 + 19292 - 8500 + 16000 + 1638);
  const dflt = await rep('flash'); assert.match(dflt.sub, new RegExp('Day: ' + D2()));   // with no date the morning report is for the last audited night
});
await t('Owner View: the main figures, three ways; only the owner and managers may open it', async () => {
  const y = await rep('ownerview'); assert.equal(y.owner, true); assert.equal(cardOf(y, 'Room revenue'), 16000); assert.equal(cardOf(y, 'Rooms sold'), 3); assert.equal(cardOf(y, 'Occupancy'), 5.45); assert.equal(cardOf(y, 'ADR'), 5333);
  const mtd = await rep('ownerview', 'mode=mtd'); const inMonth = NIGHTS().filter(x => x.d.slice(0, 7) === D2().slice(0, 7)); assert.equal(cardOf(mtd, 'Room revenue'), inMonth.reduce((s, x) => s + x.room, 0));
  assert.equal(cardOf(y, 'Guests in house now'), 5); assert.equal(tbl(y, 'Last 5 night audits').rows.length, 3); assert.equal(tbl(y, 'Last 5 night audits').rows[0][2], 16000);
  assert.equal((await call('GET', '/report?name=ownerview', null, { cookie: desk })).status, 403); assert.equal((await call('GET', '/report?name=ownerview', null, { cookie: gm })).status, 200);
});
await t('Occupancy and Revenue by Day: a line for every day, totals worked out from the totals', async () => {
  const g = tbl(await rep('monthgrid', 'from=' + D + '&to=' + D2()), 'Day by day');
  assert.deepEqual(g.rows.map(r => r[2]), [2, 2, 3]); assert.deepEqual(g.rows.map(r => r[3]), [3.64, 3.64, 5.45]); assert.deepEqual(g.rows.map(r => r[4]), [8250, 8750, 5333]); assert.deepEqual(g.rows.map(r => r[5]), [300, 318, 291]);
  assert.deepEqual(g.rows.map(r => r[8]), [16500, 17500, 16000]); assert.deepEqual(g.rows.map(r => r[9]), [4000, 0, 0]); assert.deepEqual(g.rows.map(r => r[10]), [-6000, 0, 0]); assert.deepEqual(g.rows.map(r => r[11]), [20500, 17500, 16000]);
  assert.deepEqual(g.foot.slice(2), [7, 4.24, 7143, 303, 3846, 13, 50000, 4000, -6000, 54000]); assert.equal((await call('GET', '/report?name=monthgrid&from=2020-01-01&to=2026-12-31')).status, 400);
});
await t('Early Departures: the guest, the nights short, the room value lost and the fee', async () => {
  const e = tbl(await rep('earlydep', 'from=' + D + '&to=' + D3()), 'Guests who left before their booked date'); assert.equal(e.rows.length, 1);
  assert.deepEqual(e.rows[0].slice(0, 9), [rrow(ids.B).conf, 'Bravo, Bo', '103', D2(), D1(), 1, 'Walk-In', 8500, 0]);
});
await t('Arrivals by Source and In House by Room Type', async () => {
  const a = tbl(await rep('arrsource', 'from=' + D + '&to=' + D3()), 'Arrivals grouped by where the booking came from');
  assert.deepEqual(rowOf(a, 'Walk-In'), ['Walk-In', 2, 4, 3, 1, 31500, 0, 0]); assert.deepEqual(rowOf(a, 'Website: fb'), ['Website: fb', 1, 2, 1, 0, 10500, 0, 0]); assert.deepEqual(rowOf(a, 'Booking.com'), ['Booking.com', 1, 1, 1, 0, 8000, 0, 0]); assert.deepEqual(rowOf(a, 'Expedia').slice(1), [0, 0, 0, 0, 0, 0, 1]); assert.deepEqual(rowOf(a, 'Phone').slice(1), [0, 0, 0, 0, 0, 1, 0]); assert.equal(a.foot[5], 50000);
  const h = tbl(await rep('inhtype'), 'Guests in the rooms'); assert.deepEqual(rowOf(h, 'NK').slice(2, 5), [19, 2, 10.53]); assert.deepEqual(rowOf(h, 'SNK').slice(2, 4), [5, 1]); assert.equal(h.foot[3], 3); assert.equal(h.foot[8], sumLines('SELECT SUM(amount) n FROM lines'));
});
await t('Room Insights and Room Status Now', async () => {
  const r = tbl(await rep('roominsight', 'from=' + D + '&to=' + D2()), 'Each room, best seller first');
  assert.deepEqual(rowOf(r, '102').slice(2, 6), [3, 100, 23000, 7667]); assert.deepEqual(rowOf(r, '136').slice(2, 5), [2, 66.67, 10500]); assert.deepEqual(rowOf(r, '103').slice(2, 5), [1, 33.33, 8500]); assert.deepEqual(rowOf(r, '107').slice(2, 5), [1, 33.33, 8000]); assert.equal(r.rows[0][0], '102'); assert.equal(r.foot[2], 7); assert.equal(r.foot[4], 50000);
  const s = await rep('roomstatus'); const c = tbl(s, 'Counts'); assert.deepEqual(c.rows.map(x => x[1]), [3, 51, 0, 1, 0]); assert.equal(c.foot[1], 55); assert.equal(tbl(s, 'Every room').rows.find(x => x[0] === '103')[4], 'Dirty');
});
await t('Budget vs Actual: against the month\'s targets, the percent reached, and where the month is heading', async () => {
  const m = D.slice(0, 7), inM = NIGHTS().filter(x => x.d.slice(0, 7) === m), act = inM.reduce((s, x) => s + x.room, 0), b = await rep('budget', 'month=' + m), T = tbl(b, 'Month to date against the budget');
  assert.deepEqual([cv(T.rows[0][1]), cv(T.rows[0][2]), cv(T.rows[0][3])], [1000000, act, act - 1000000]); assert.equal(T.rows[0][4], Math.round(act / 1000000 * 1000) / 10); assert.equal(cv(T.rows[1][1]), 50); assert.equal(cv(T.rows[2][1]), 8000);
  assert.equal(kvOf(b, 'Where the month is heading', 'Budget for the month'), 1000000); const none = await rep('budget', 'month=2031-02'); assert.ok(none.blocks.some(x => x.type === 'note' && /No budget is set/.test(x.text)));
});
await t('Rate Variance and Zero-Rate: a night charged below the booked rate, a comped night, and the allowed difference', async () => {
  const r = await rep('ratevar', 'from=' + D + '&to=' + D3()), v = tbl(r, 'Nights charged at a different rate than booked');
  assert.deepEqual(v.rows.map(x => [x[0], x[1], x[4], x[5], x[6], x[7]]), [[D1(), '102', 8000, 7000, -1000, -12.5], [D2(), '136', 10500, 0, -10500, -100]]); assert.equal(v.foot[6], -11500);
  const z = tbl(r, 'Room nights charged at $0.00'); assert.deepEqual([z.rows.length, z.rows[0][0], z.rows[0][1], z.rows[0][4]], [1, D2(), '136', 10500]);
  const r2 = await rep('ratevar', 'from=' + D + '&to=' + D3() + '&tol=20'); assert.equal(tbl(r2, 'Nights charged at a different rate than booked').rows.length, 1);   // $20 allowed: Alpha's $10 drop is fine, the comp night is not
});
await t('Voids, Allowances and Adjustments: who, who approved, why; filters; managers only', async () => {
  const H = 'Every one, with who did it and who approved', v = tbl(await rep('voids', 'from=' + D + '&to=' + D3()), H);
  assert.deepEqual(v.rows.map(x => [x[2], x[3], x[7], x[8], x[9], x[10]]), [['Void', '102', -2500, 'Dee Desk', '', 'Guest complaint'], ['Adjustment / allowance', '102', -6000, 'Dee Desk', 'Gina GM', 'Rate dispute']]); assert.equal(v.foot[7], -8500);
  assert.equal(tbl(await rep('voids', 'from=' + D + '&to=' + D3() + '&kind=void'), H).rows.length, 1); assert.equal(tbl(await rep('voids', 'from=' + D + '&to=' + D3() + '&kind=refund'), H).rows.length, 0);
  assert.deepEqual(tbl(await rep('voids', 'from=' + D + '&to=' + D3()), 'By person').rows, [['Dee Desk', 2, -8500]]);
  assert.equal((await call('GET', '/report?name=voids', null, { cookie: desk })).status, 403); assert.equal((await call('GET', '/report?name=voids', null, { cookie: night })).status, 403);
});
await t('Revenue by Department: charges, allowances, voids and net for rooms, other and tax', async () => {
  const d = await rep('deptrev', 'from=' + D + '&to=' + D3()); assert.equal(kvOf(d, 'Summary', 'Rooms'), 50000); assert.equal(kvOf(d, 'Summary', 'Other departments'), 4000); assert.equal(kvOf(d, 'Summary', 'Total revenue (before tax)'), 54000);
  assert.deepEqual(rowOf(tbl(d, 'Rooms'), 'RM'), ['RM', 'Room Charge', 7, 50000, 0, 0, 50000]); const o = tbl(d, 'Other departments'); assert.deepEqual(rowOf(o, 'MS'), ['MS', 'Miscellaneous', 2, 10000, -6000, 0, 4000]); assert.deepEqual(rowOf(o, 'PET'), ['PET', 'Pet Charge', 2, 2500, 0, -2500, 0]);
  const T1 = rowOf(tbl(d, 'Tax'), 'T1'); assert.equal(T1[6], 499 + 437 + 499 + 655 + 499 + 624 - 374); assert.equal(T1[5], -156 - 374);
});
await t('Booking Link Sources: website bookings by their link tag', async () => {
  const l = await rep('linksrc', 'from=' + D + '&to=' + D3()); assert.deepEqual(tbl(l, 'Website bookings by link tag').rows, [['fb', 1, 2, 10500, 0]]); assert.ok(l.blocks.some(b => b.type === 'note' && /not being saved/.test(b.text)));
  await okOp('rulesSave', { page: 'profile', values: { trackLinks: true } }); assert.ok(!(await rep('linksrc', 'from=' + D + '&to=' + D3())).blocks.some(b => b.type === 'note' && /not being saved/.test(b.text)));
});
await t('Night Audit Report: day, month, year side by side; the three ledgers add up', async () => {
  const a = await rep('nightaudit', 'from=' + D1()), T = tbl(a, 'Day, month to date, year to date'); const dv = (lab, i) => cv(rowOf(T, lab)[i]);
  assert.deepEqual(['Rooms sold', 'Occupancy %', 'ADR', 'RevPAR', 'Room revenue', 'Other revenue', 'Tax', 'Payments received (net)'].map(l => dv(l, 1)), [2, 3.64, 8750, 318, 17500, 0, 1792, 8500]);
  assert.equal(dv('Total revenue (with tax)', 1), 17500 + 1792);
  const L = tbl(a, 'Ledgers: brought forward, moved, carried forward'), g = L.rows[0], bf = 16500 + 4000 + 1069, deb = 17500 + 1792; assert.deepEqual(g.slice(1), [bf, deb, 8500, 0, bf + deb - 8500]); assert.equal(L.foot[5], bf + deb - 8500);
  assert.equal(kvOf(a, 'The audit', 'Run by'), 'Nina Night'); assert.equal(kvOf(a, 'The audit', 'Rate differences flagged'), 1); assert.equal(kvOf(await rep('nightaudit', 'from=' + D2()), 'The audit', 'Rooms at $0'), 1);
  assert.equal(tbl(a, 'Collected this night by payment type').rows[0][2], 8500);
});
await t('Night Audit History and the Saved Night Audit Pack: every audit listed, a pack saved for each', async () => {
  const h = tbl(await rep('auditlist', 'from=' + D + '&to=' + D3()), 'Every night audit'); assert.deepEqual(h.rows.map(r => [r[0], r[1], r[3], r[4], r[6], r[9]]), [[D2(), 'Nina Night', 3, 16000, 0, 'Yes'], [D1(), 'Nina Night', 2, 17500, 0, 'Yes'], [D, 'Nina Night', 2, 16500, 1, 'Yes']]); assert.equal(h.foot[3], 7);
  const p = await rep('auditpack', 'from=' + D1()); const heads = p.blocks.filter(b => b.head).map(b => b.text); assert.deepEqual(heads, ['NIGHT AUDIT RUN', 'NIGHT AUDIT REPORT', 'FINAL TRANSACTION CLOSEOUT', 'PAYMENTS BY CASHIER', 'GUEST LEDGER AND DEPOSIT LEDGER', 'BOOKS CHECK', 'MANAGER FLASH', 'RATE VARIANCE AND ZERO-RATE ROOMS', 'VOIDS, ALLOWANCES AND ADJUSTMENTS']);
  assert.equal(kvOf(p, 'What the audit did', 'Room revenue posted'), 17500); assert.match(p.sub, /frozen/);
  const co = tbl(p, 'Every posting code'); assert.deepEqual(co.rows.find(r => r[0] === 'Room Charge (RM)').slice(1, 3), [16500, 17500]);   // opening balance, today's total
});
await t('the saved pack stays exactly as it was when the audit ran, even after a late correction; Books Check then flags the night', async () => {
  const before = JSON.stringify(await rep('auditpack', 'from=' + D1())), nowFresh = JSON.stringify(await rep('nightaudit', 'from=' + D1()));
  core().sql.exec("INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user,par,rsn,appr) VALUES(?,?,?,?,?,?,?,?,?,?,?)", ids.A, D1(), Date.now(), 'MS', 'Miscellaneous', 'late correction', 1234, 'tester', '', '', '');
  assert.equal(JSON.stringify(await rep('auditpack', 'from=' + D1())), before); assert.notEqual(JSON.stringify(await rep('nightaudit', 'from=' + D1())), nowFresh);
  const b = await rep('bookscheck', 'from=' + D + '&to=' + D3()); const row = tbl(b, 'Do the folios and the ledgers agree?').rows.find(r => /Each audited night/.test(r[0])); assert.deepEqual([cv(row[3]), row[4]], [1, 'DIFFERS']); assert.match(JSON.stringify(tbl(b, 'The folios and nights behind a difference').rows), /Code MS was \$0\.00 when the audit ran, now \$12\.34/); assert.equal(cardOf(b, 'Result'), '1 check differ');
  core().sql.exec("DELETE FROM lines WHERE comment='late correction'");
  assert.equal(cardOf(await rep('bookscheck', 'from=' + D + '&to=' + D3()), 'Result'), 'All agree');
  const old = await rep('auditpack', 'from=' + addDays(D, -300)); assert.ok(old.blocks[0].type === 'note' && /no night audit/.test(old.blocks[0].text));
});
await t('Books Check: a city ledger invoice with no folio behind it, and a checked-out folio with a balance, are found', async () => {
  const k = core(); k.sql.exec("INSERT INTO ar(company,res,bdate,at,kind,descr,amount,user) VALUES(1,NULL,?,?,'invoice','stray invoice',777,'tester')", D1(), Date.now());
  let b = await rep('bookscheck', 'from=' + D + '&to=' + D3()), T = tbl(b, 'Do the folios and the ledgers agree?'); const r = T.rows.find(x => /Direct bill taken/.test(x[0])); assert.deepEqual([cv(r[3]), r[4]], [777, 'DIFFERS']); k.sql.exec("DELETE FROM ar WHERE descr='stray invoice'");
  k.sql.exec("INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user,par,rsn,appr) VALUES(?,?,?,?,?,?,?,?,?,?,?)", ids.B, D1(), Date.now(), 'MS', 'Miscellaneous', 'oops', 500, 'tester', '', '', '');
  b = await rep('bookscheck', 'from=' + D + '&to=' + D3()); T = tbl(b, 'Do the folios and the ledgers agree?'); const co = T.rows.find(x => /Checked-out folios/.test(x[0])); assert.deepEqual([cv(co[3]), co[4]], [500, 'DIFFERS']); assert.match(JSON.stringify(tbl(b, 'The folios and nights behind a difference').rows), /Bravo, Bo.*Checked out with a balance of \$5\.00/);
  k.sql.exec("DELETE FROM lines WHERE comment='oops'"); assert.equal(cardOf(await rep('bookscheck', 'from=' + D + '&to=' + D3()), 'Result'), 'All agree');
});
await t('Journal by Cashier and Code, Folio History, Guest Ledger', async () => {
  const j = await rep('journalcode', 'from=' + D + '&to=' + D3()); assert.deepEqual(rowOf(tbl(j, 'night audit'), 'RM'), ['RM', 'Room Charge', 7, 50000]); assert.equal(tbl(j, 'Dee Desk').foot[3], sumLines("SELECT SUM(amount) n FROM lines WHERE user='Dee Desk'"));
  const f = tbl(await rep('folios', 'from=' + D + '&to=' + D3()), 'Closed folios'); assert.deepEqual([f.rows.length, f.rows[0][1], f.rows[0][7], f.rows[0][8], f.rows[0][9], f.rows[0][10]], [1, 'Bravo, Bo', 8500, 8500, 0, 'Olive Owner']); assert.equal(tbl(await rep('folios', 'from=' + D + '&to=' + D3() + '&q=bravo'), 'Closed folios').rows.length, 1); assert.equal(tbl(await rep('folios', 'from=' + D + '&to=' + D3() + '&q=zzz'), 'Closed folios').rows.length, 0);
  const g = tbl(await rep('depledger'), 'In-house balances, biggest first'); assert.deepEqual(g.rows.map(r => r[0]), ['102', '136', '107']); assert.deepEqual(g.rows.map(r => r[4]), [ids.A, ids.E, ids.F].map(i => core().balance(i)).sort((a, b) => b - a)); assert.equal(g.foot[4], sumLines('SELECT SUM(amount) n FROM lines'));
});

/* RPT-TESTS-CONTINUE */
console.log('\nreports: ' + n + ' passed');
export const count = n;
