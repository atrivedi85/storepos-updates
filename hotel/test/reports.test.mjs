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
const sumOf = l => l.reduce((n, x) => n + x.amount, 0);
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
  { const c = k.kv('config'); c.codes.find(x => x.code === 'MS').tax = ['T1']; k.setKv('config', c); }   // this hotel taxes Miscellaneous (the default is no tax since Dec 12); the numbers below count on it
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
  const s = await rep('roomstatus'); const c = tbl(s, 'Counts'); assert.deepEqual(c.rows.map(x => x[1]), [3, 51, 1, 0]);   // Occupied, Vacant & clean, Vacant & dirty, Out of order assert.equal(c.foot[1], 55); assert.equal(tbl(s, 'Every room').rows.find(x => x[0] === '103')[4], 'Dirty');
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
  const co = tbl(p, 'Every posting code'); assert.deepEqual(co.rows.find(r => r[0] === 'Room Charge (RM)').slice(1, 3), [D1().slice(0, 4) === D.slice(0, 4) ? 16500 : 0, 17500]);   // opening balance, today's total. The opening balance is 'this year, before the date': on Jan 1 the year starts at 0 (this failed only when the test ran on Dec 31)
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


/* ================= seed: money owed by companies, shifts, housekeeping, tickets, lost and found ================= */
const DAY = 864e5, atOf = (d, h = 12) => Date.parse(d + 'T00:00:00Z') + h * 36e5;
await t('Payments by Type: every guest payment in the dates, by one type, all cards or everything; the guest opens the folio; refunds and reversals net out', async () => {
  const k = core(), PAY = "code IN ('CA','CK','VI','MC','AX','DS','DB','GC','GR','PO')", q = 'from=' + D + '&to=' + D3();
  await okOp('post', { res: ids.A, code: 'VI', amount: 4000, kind: 'payment', last4: '4242' }); await okOp('post', { res: ids.A, code: 'AX', amount: 1500, kind: 'payment' }); await okOp('post', { res: ids.A, code: 'VI', amount: 1000, kind: 'payment', refund: true });
  const all = await rep('paytype', q), T = tbl(all, 'Every payment (click a guest to open the folio)'), n = k.one('SELECT COUNT(*) n FROM lines WHERE ' + PAY + " AND par=''").n, tot = -sumLines('SELECT SUM(amount) n FROM lines WHERE ' + PAY + " AND par=''");
  assert.equal(T.rows.length, n); assert.equal(T.foot[8], tot); assert.equal(cardOf(all, 'Total collected'), tot); assert.equal(tbl(all, 'Totals by payment type').foot[4], tot);
  const cash = T.rows.find(r => r[5] === 'Cash' && r[8] === 8500); assert.deepEqual(cash[2], { k: 'res', v: 'Bravo, Bo', id: ids.B }, 'the guest cell carries the stay so the screen can open the folio'); assert.equal(cash[7], 'Payment');
  const vi = await rep('paytype', q + '&pay=VI'), V = tbl(vi, 'Every payment (click a guest to open the folio)'); assert.match(vi.sub, /^Visa · /);
  assert.deepEqual(V.rows.map(r => [r[5], r[6], r[7], r[8]]), [['Visa', '4242', 'Payment', 4000], ['Visa', '', 'Refund', -1000]]); assert.equal(V.foot[8], 3000); assert.ok(!vi.blocks.some(b => b.heading === 'Totals by payment type'), 'one type: no totals table');
  const cards = await rep('paytype', q + '&pay=type:CRED'); assert.equal(tbl(cards, 'Every payment (click a guest to open the folio)').foot[8], 4500); assert.deepEqual(tbl(cards, 'Totals by payment type').rows.map(r => [r[0], r[4]]), [['Visa', 3000], ['American Express', 1500]]);
  assert.equal(tbl(await rep('paytype', q + '&pay=DS'), 'Every payment (click a guest to open the folio)').rows.length, 0); assert.equal(tbl(await rep('paytype', 'from=' + addDays(D, -30) + '&to=' + addDays(D, -20)), 'Every payment (click a guest to open the folio)').rows.length, 0);
  for (const who of [desk, gm]) { const r = await call('GET', '/report?name=paytype&' + q, null, { cookie: who }); assert.equal(r.status, 403, 'owner only (owner\'s choice, Dec 13 2026): front desk and managers cannot open Payments by Type'); }
  assert.equal((await op('deleteStay', { res: ids.A, confirm: 'DELETE', reason: 'test' }, { cookie: gm })).status, 403, 'a manager cannot DELETE a stay (owner only)');
  // the plain list for the Payments screen: live lines, the ones later changed ('gone') and the lines that took them off ('rev')
  const lv = vi.list.find(x => x.amount === 4000); assert.deepEqual([lv.state, lv.what, lv.type, lv.last4, lv.guest, lv.res], ['live', 'Payment', 'CRED', '4242', 'Alpha, Al', ids.A]); assert.deepEqual(vi.list.find(x => x.amount === -1000).what, 'Refund'); assert.equal(all.list.length, T.rows.length); assert.deepEqual([lv.arrive, lv.depart, lv.status], [D, addDays(D, 3), k.one('SELECT status FROM res WHERE id=?', ids.A).status]);
  await okOp('lineEdit', { res: ids.A, id: lv.id, code: 'MC', reason: 'wrong card type' }); const after = (await rep('paytype', q)).list;
  assert.equal(after.find(x => x.id === lv.id).state, 'gone'); assert.equal(after.find(x => x.code === 'VI' && x.amount === -4000).state, 'rev'); const mc = after.find(x => x.code === 'MC'); assert.deepEqual([mc.state, mc.amount, mc.last4], ['live', 4000, '4242']);
  assert.equal(sumOf(after.filter(x => x.state === 'live')), sumOf(after), 'the live lines add up to the same total');
  k.sql.exec("DELETE FROM lines WHERE res=? AND code='MC'", ids.A);
  // "Taken by": the owner's own lines carry a blank user (the folio hides the owner); a front-desk payment carries that clerk's name, so the screen can filter by person
  await okOp('post', { res: ids.A, code: 'CA', amount: 500, kind: 'payment' }, { cookie: desk }); const byUser = (await rep('paytype', q)).list;
  assert.ok(byUser.some(x => x.user === 'Dee Desk' && x.amount === 500), 'a front-desk payment keeps the clerk name'); assert.ok(byUser.some(x => x.code === 'CA' && x.user === '' && x.amount === 8500), "the owner's own payment carries a blank name");
  k.sql.exec("DELETE FROM lines WHERE res=? AND code='CA' AND user='Dee Desk'", ids.A);
  for (const c of ['VI', 'AX']) k.sql.exec("DELETE FROM lines WHERE res=? AND code=? AND bdate=?", ids.A, c, (await cfg()).bdate);   // leave the hotel as the later tests expect
});
await t('seed: a company bill, a shift with a handover note, a laundry charge, a foreign-cash payment, room cleaning history, service tickets and lost items', async () => {
  const k = core(); k.sql.exec("INSERT INTO companies(data) VALUES(?)", JSON.stringify({ name: 'Acme Corp', terms: 30, email: 'ap@acme.com' })); const co = k.rows('SELECT id FROM companies')[0].id;
  k.sql.exec("INSERT INTO ar(company,res,bdate,at,kind,descr,amount,user) VALUES(?,?,?,?,?,?,?,?)", co, null, addDays(D, -70), atOf(addDays(D, -70)), 'invoice', 'Stays', 30000, 'Olive Owner');
  k.sql.exec("INSERT INTO ar(company,res,bdate,at,kind,descr,amount,user) VALUES(?,?,?,?,?,?,?,?)", co, null, addDays(D, -20), atOf(addDays(D, -20)), 'payment', 'Cheque', -10000, 'Olive Owner');
  await okOp('post', { res: ids.A, code: 'LV', amount: 1500, kind: 'charge', comment: 'shirts' });
  k.sql.exec("INSERT INTO shifts(user,open_at,close_at,data) VALUES(?,?,?,?)", 'Dee Desk', atOf(D, 7), atOf(D, 15), JSON.stringify({ bdate: D, openCash: 20000, cashIn: 8500, expected: 28500, counted: 28400, overShort: -100, varianceBy: 'Gina GM', note: 'Safe drop done; drawer 2 sticks' }));
  k.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,?)", atOf(D, 11), D, '103', 'C', 'D', 'Dee Desk', 'sys'); k.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,?)", atOf(D, 12), D, '103', 'D', 'C', 'May Maid', 'change');
  k.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,?)", atOf(D, 13), D, '103', 'C', 'R', 'Gina GM', 'pass');
  k.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,?)", atOf(D1(), 11), D1(), '102', 'C', 'D', 'Dee Desk', 'sys'); k.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,?)", atOf(D1(), 12), D1(), '102', 'D', 'C', 'May Maid', 'change');
  k.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,?)", atOf(D1(), 13), D1(), '102', 'C', 'D', 'Gina GM', 'fail');
  k.sql.exec("INSERT INTO work_orders(room,reason,notes,status,created_at,created_by,created_bdate,done_at,done_by) VALUES(?,?,?,?,?,?,?,?,?)", '104', 'Leaking tap', '', 'done', atOf(D, 9), 'Dee Desk', D, atOf(D, 11), 'May Maid');
  k.sql.exec("INSERT INTO work_orders(room,reason,notes,status,created_at,created_by,created_bdate,done_at,done_by) VALUES(?,?,?,?,?,?,?,?,?)", '105', 'TV dead', '', 'open', atOf(D, 9), 'Dee Desk', D, null, null);
  await okOp('lfSave', { kind: 'found', item: 'Blue umbrella', foundOn: D, room: '102', foundBy: 'May Maid', status: 'held', location: 'Office shelf' });
  await okOp('lfSave', { kind: 'found', item: 'Phone charger', foundOn: D1(), room: '103', status: 'returned', guest: 'Bo Bravo' });
  await okOp('lfSave', { kind: 'missing', item: 'Towel set', foundOn: D2(), room: '107', status: 'held' });
  await okOp('folioPrint', { id: ids.A }, { cookie: desk }); await okOp('folioPrint', { id: ids.B }, { cookie: desk });
});


/* ================= groups, companies, accounting ================= */
await t('Business Source Mix: each source, nights, revenue, ADR, share, commission and net; no-shows and cancellations counted', async () => {
  const m = tbl(await rep('sourcemix', 'from=' + D + '&to=' + D3()), 'Where the business comes from');
  assert.deepEqual(rowOf(m, 'Walk-in'), ['Walk-in', 2, 4, 31500, 7875, 63, 0, 31500, 0, 0]); assert.deepEqual(rowOf(m, 'Website'), ['Website', 1, 2, 10500, 5250, 21, 0, 10500, 0, 0]);
  assert.deepEqual(rowOf(m, 'Booking.com'), ['Booking.com', 1, 1, 8000, 8000, 16, 1200, 6800, 0, 0]); assert.deepEqual(rowOf(m, 'Expedia').slice(1), [0, 0, 0, 0, 0, 0, 0, 0, 1]); assert.deepEqual(m.foot, ['Total', 4, 7, 50000, 7143, 100, 1200, 48800, 1, 1]);
  const ch = tbl(await rep('sourcemix', 'from=' + D + '&to=' + D3() + '&by=channel'), 'Where the business comes from'); assert.ok(ch.rows.length >= 3);
});
await t('Overdue by Company, Payment Reminders and Company Statement: aging from the due date, payments applied oldest first', async () => {
  const o = tbl(await rep('overdue'), 'Direct-bill companies, aged from the day each bill was due'); assert.deepEqual(o.rows[0].slice(0, 2), ['Acme Corp', 30]); assert.equal(o.rows[0][4], 20000); assert.equal(o.rows[0][8], 20000); assert.equal(o.rows[0][9], addDays(D, -40)); assert.equal(o.rows[0][10], 60); assert.equal(o.foot[8], 20000);
  const r = tbl(await rep('reminders'), 'Companies with bills past due'); assert.deepEqual(r.rows[0].slice(0, 5), ['Acme Corp', 20000, addDays(D, -70), 43, 'Second notice']); assert.equal(r.rows[0][7], 'Yes');
  const s = await rep('compstmt', 'company=1&month=' + D3().slice(0, 7)); assert.equal(kvOf(s, 'Account', 'Company'), 'Acme Corp'); const chequeInMonth = addDays(D, -20).slice(0, 7) >= D3().slice(0, 7);   // from the 21st of a month the cheque (D-20) is in the same month as D3, so it is not yet in the start balance
  assert.equal(kvOf(s, 'Account', 'Balance at the start of the month'), chequeInMonth ? 30000 : 20000); assert.equal(kvOf(s, 'Balance', 'Balance at the end of the month'), 20000);
  const s2 = await rep('compstmt', 'company=1&month=' + addDays(D, -20).slice(0, 7)); assert.deepEqual(tbl(s2, 'This month').rows[0].slice(0, 4), [addDays(D, -20), 'Cheque', '', 10000]); assert.equal(kvOf(s2, 'Account', 'Balance at the start of the month'), 30000); assert.equal(kvOf(s2, 'Balance', 'Balance at the end of the month'), 20000);
});
await t('Cash Outlook: guests settling at check-out plus company bills falling due; Accounting Export balances', async () => {
  const k = core(), inh = k.rows("SELECT id FROM res WHERE status='inhouse'").reduce((s, x) => s + Math.max(0, k.balance(x.id)), 0);
  const c = tbl(await rep('cashoutlook', 'days=5'), 'Expected money in'); assert.equal(c.rows.length, 5); assert.equal(c.foot[3], 20000); assert.equal(c.foot[2] + 0, c.rows.reduce((s, r) => s + r[2], 0)); assert.ok(c.foot[2] > 0 && c.foot[2] <= inh); assert.equal(c.rows.at(-1)[5], c.foot[4]);
  const x = tbl(await rep('acctexport', 'from=' + D + '&to=' + D3()), 'Journal lines'); assert.equal(x.foot[2], x.foot[3]); assert.match(x.foot[4], /equal/); assert.ok(x.rows.some(r => /Room revenue/.test(r[1]) && r[0] === D1() && r[3] === 17500)); assert.ok(x.rows.some(r => /Tax payable: State Tax/.test(r[1])));
});
await t('Laundry and Valet, Foreign Currency Log, Shift Handover', async () => {
  const l = await rep('laundry', 'from=' + D + '&to=' + D3()); assert.deepEqual(tbl(l, 'By day').foot, ['Total', 1, 1500]); assert.deepEqual(tbl(l, 'Every charge').rows[0].slice(1, 5), ['102', 'ALPHA, AL', 'shirts', 1500]);
  const f = await rep('fxlog', 'from=' + D + '&to=' + D3()); assert.equal(tbl(f, 'Foreign cash taken').rows.length, 0);
  const h = tbl(await rep('handover', 'from=' + D + '&to=' + D3()), 'What each cashier handed over'); assert.deepEqual([h.rows[0][0], h.rows[0][1], h.rows[0][4], h.rows[0][5], h.rows[0][6], h.rows[0][7], h.rows[0][8], h.rows[0][9], h.rows[0][10]], ['Dee Desk', D, 20000, 8500, 28500, 28400, -100, 'Gina GM', 'Safe drop done; drawer 2 sticks']); assert.equal(h.foot[8], -100);
});

/* ================= housekeeping and maintenance ================= */
await t('Housekeeping Productivity: rooms cleaned and minutes from dirty to clean, by person and day; tasks closed', async () => {
  const h = await rep('hkprod', 'from=' + D + '&to=' + D3()), p = tbl(h, 'By person'); assert.deepEqual([p.rows[0][0], p.rows[0][1], p.rows[0][3], p.rows[0][4], p.rows[0][5], p.rows[0][6], p.rows[0][7]], ['May Maid', 2, 60, 60, 60, 1, 0]); assert.equal(p.rows[0][2], Math.round(2 / 4 * 10) / 10);
  assert.deepEqual(tbl(h, 'By day').rows, [[D, 1, 60], [D1(), 1, 60]]); assert.equal(p.foot[1], 2);
});
await t('Inspection Pass Rate: passes and sends-back by inspector and room type; Room Status Cases; Service Tickets and SLA', async () => {
  const i = await rep('inspect', 'from=' + D + '&to=' + D3()); assert.equal(cardOf(i, 'Pass rate'), 50); assert.equal(cardOf(i, 'Passed'), 1); assert.equal(cardOf(i, 'Failed (sent back)'), 1); assert.deepEqual(tbl(i, 'By inspector').rows, [['Gina GM', 1, 1, 50]]);
  const bt = tbl(i, 'By room type'); assert.deepEqual(rowOf(bt, 'NQQ').slice(1, 4), [1, 0, 100]); assert.deepEqual(rowOf(bt, 'NK').slice(1, 4), [0, 1, 0]);
  const rc = await rep('roomcases', 'from=' + D + '&to=' + D3()); assert.equal(tbl(rc, 'Where the desk and housekeeping disagreed').rows.length, 0);
  const sl = await rep('sla', 'from=' + D + '&to=' + D3()), T = tbl(sl, 'Against the deadlines in Setup'); assert.deepEqual(T.rows[0].slice(0, 5), ['Maintenance task / medium', 2, 1, 1, 0]); assert.equal(T.foot[1], 2);
});
await t('Lost and Found: the screen\'s save and delete, the log, counts by status; only a manager may delete', async () => {
  const L = await rep('lostfound', 'from=' + D + '&to=' + D3()), T = tbl(L, 'Items'); assert.deepEqual(T.rows.map(r => r[3]), ['Towel set', 'Phone charger', 'Blue umbrella']); assert.equal(rowOf(T, 3)[2], 'Reported missing'); assert.equal(T.rows[1][10], D3());
  assert.deepEqual(L.blocks.find(b => b.type === 'kv').rows.map(r => r[1]), [2, 1, 1]);
  const s = await st(); assert.equal(s.lostfound.length, 3); const id = s.lostfound.find(x => x.item === 'Blue umbrella').id;
  await okOp('lfSave', { id, item: 'Blue umbrella', status: 'claimed', guest: 'Al Alpha' }); assert.equal(rowOf(tbl(await rep('lostfound', 'from=' + D + '&to=' + D3()), 'Items'), 1)[7], 'Claimed');
  assert.equal((await op('lfDelete', { id }, { cookie: desk })).status, 403); await okOp('lfDelete', { id }, { cookie: gm }); assert.equal(tbl(await rep('lostfound', 'from=' + D + '&to=' + D3()), 'Items').rows.length, 2);
  assert.equal((await op('lfSave', { item: '' })).status, 400);
});

/* ================= guests, marketing, controls ================= */
await t('Occupancy Forecast: 7, 30 and 90 days from the books, with the same days last year', async () => {
  const bd = D3(); core().sql.exec('INSERT INTO audits(bdate,data) VALUES(?,?)', core().yearAgo(bd), JSON.stringify({ sold: 30, total: 55, ooo: 0 }));
  ids.H = await res({ last: 'Hotel', first: 'Hal', arrive: bd, depart: addDays(bd, 2), type: 'NK', rate: 8000, source: 'Website: fb' }); ids.I = await res({ last: 'India', first: 'Ivy', arrive: addDays(bd, 1), depart: addDays(bd, 3), type: 'NQQ', rate: 9000, source: 'Expedia', phone: '5025550109' }); ids.J = await res({ last: 'Juliet', first: 'Jo', arrive: addDays(bd, 5), depart: addDays(bd, 6), type: 'NK', rate: 7000, source: 'Booking.com' });
  const f = await rep('forecast', 'days=7'), T = tbl(f, 'Day by day'); assert.equal(T.rows.length, 7); assert.deepEqual(T.rows.map(r => r[2]), [1, 2, 1, 0, 0, 1, 0]); assert.deepEqual(T.rows.map(r => r[9]), [8000, 17000, 9000, 0, 0, 7000, 0].map((x, i) => [8000, 17000, 9000, 0, 0, 7000, 0][i]));
  assert.deepEqual(T.rows[0].slice(3, 8), [55, 1.82, 54.55, -52.73, 1]); assert.deepEqual(T.foot.slice(2, 5), [5, 385, 1.3]); assert.equal(T.foot[7], 3); assert.equal(T.foot[8], 6); assert.equal(cardOf(f, 'Same days last year (final)'), 54.55);
  assert.equal(tbl(await rep('forecast', 'days=90'), 'Day by day').rows.length, 90); assert.equal(tbl(await rep('forecast'), 'Day by day').rows.length, 30);
});
await t('Pre-Arrival Readiness, Guest Journey, Repeat No-Show Source Check', async () => {
  await okOp('rulesSave', { page: 'checkin', values: { steps: ['phone', 'email'] } });
  const p = tbl(await rep('prearrival', 'days=3'), 'Arrivals and what is on file'); assert.equal(p.rows.length, 2); assert.deepEqual([p.rows[0][2], p.rows[0][5], p.rows[1][2], p.rows[1][5]], ['Hotel, Hal', 'No', 'India, Ivy', 'Yes']); assert.match(p.rows[0][11], /^Not ready/);
  const g = await rep('guestjourney', 'q=alpha'); assert.equal(cardOf(g, 'Stays found'), 1); assert.equal(cardOf(g, 'Nights'), 3); assert.equal(cardOf(g, 'Room revenue'), 23000); assert.equal((await rep('guestjourney', 'q=nobodyhere')).blocks.length > 0, true);
  const n = await rep('repeatnoshow'); assert.equal(cardOf(n, 'No shows'), 1); assert.deepEqual(rowOf(tbl(n, 'Business source'), 'Expedia').slice(0, 4), ['Expedia', 1, 1, 100]);
});
await t('Unusual Activity, Reason-Coded Voids, Folio Reprint Log, Guest Data Retention', async () => {
  const u = await rep('unusual', 'from=' + D + '&to=' + D3()); assert.ok(u.blocks.length >= 4);
  const r = tbl(await rep('reasons', 'from=' + D + '&to=' + D3()), 'By reason'); assert.deepEqual(r.rows.map(x => x.slice(0, 4)), [['Adjustment / allowance', 'Rate dispute', 1, -6000], ['Void', 'Guest complaint', 1, -2500]]); assert.equal(r.foot[3], -8500);
  const pr = tbl(await rep('reprintlog', 'from=' + D + '&to=' + D3()), 'Every time a folio was printed'); assert.deepEqual(pr.rows.map(x => x.slice(1, 5)), [['Dee Desk', rrow(ids.B).conf, 'Bravo, Bo', '103'], ['Dee Desk', rrow(ids.A).conf, 'Alpha, Al', '102']]);
  const rt = await rep('retention'); assert.equal(kvOf(rt, 'What the hotel has set', 'Erase guest details after (months)'), 'Never'); assert.equal(kvOf(rt, 'What the hotel has set', 'Stays holding guest details past this age'), 0);
});
await t('Activity Log: setting changes with before and after, desk actions, sign-ins and failed tries; filters and manager-only access', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await call('POST', '/auth/login', { email: 'desk@sierra.com', password: 'wrong-' + i })).status, 401);
  const tok = (await ok('/auth/login', { email: 'desk@sierra.com', password: 'password-desk1' }, { keep: true })).token; await call('GET', '/state', null, { cookie: tok });
  const a = await rep('actlog', 'from=' + D + '&to=' + D3()), S = tbl(a, 'Setting changes: who changed what, from what to what'); const row = S.rows.find(x => x[4] === 'Rate difference allowed ($)'); assert.deepEqual([row[1], row[2], row[3], row[5], row[6]], ['Olive Owner', 'owner', 'Night Audit Rules', '0', '100']);
  const A = tbl(a, 'Desk actions (check-ins, payments, voids, audits and so on)'); assert.ok(A.rows.some(x => x[2] === 'night audit for ' + D)); assert.ok(!A.rows.some(x => /^print folio/.test(x[2])));
  const G = tbl(a, 'Staff sign-ins and failed tries'); assert.ok(G.rows.some(x => x[1] === 'Dee Desk' && /Signed in/.test(x[2]))); assert.ok(G.rows.some(x => x[1] === 'Dee Desk' && /^3 wrong password/.test(x[2])), JSON.stringify(G.rows));
  const only = await rep('actlog', 'from=' + D + '&to=' + D3() + '&show=settings&user=gina'); assert.equal(only.blocks.filter(b => b.type === 'table').length, 1); assert.ok(tbl(only, 'Setting changes: who changed what, from what to what').rows.every(x => /gina/i.test(x[1])));
  assert.equal((await call('GET', '/report?name=actlog', null, { cookie: desk })).status, 403);
});

/* ================= compliance and tax ================= */
await t('US Tax Report: taxable and exempt room revenue, tax by authority, and the exempt stay with its certificate', async () => {
  const x = await rep('ustax', 'from=' + D + '&to=' + D3()); assert.equal(cardOf(x, 'Room revenue (before tax)'), 50000); assert.equal(cardOf(x, 'Taxable room revenue'), 41500); assert.equal(cardOf(x, 'Exempt room revenue'), 8500); assert.equal(cardOf(x, 'Tax collected'), 4593);
  const S = tbl(x, 'Taxable and exempt sales'); assert.deepEqual(rowOf(S, 'Room revenue'), ['Room revenue', 41500, 8500, 0, 50000]); assert.equal(rowOf(S, 'Other revenue')[4], 5500);
  const A = tbl(x, 'Tax by authority'); const ky = A.rows.filter(r => r[0] === 'State of Kentucky'), lv = A.rows.filter(r => r[0] === 'Louisville Metro'); assert.equal(ky.length, 1); assert.equal(lv.length, 2); assert.equal(A.foot[6], 4593); assert.equal(sumLines("SELECT SUM(amount) n FROM lines WHERE code IN ('T1','T2','T3')"), A.foot[6]);
  const E = tbl(x, 'Exempt stays by reason and certificate'); assert.equal(E.rows[0][0], 'Government guests'); assert.ok(JSON.stringify(E.rows).includes('GOV-77')); assert.equal(E.foot[3] != null, true);
  assert.ok(JSON.stringify(tbl(x, 'Every exempt stay').rows).includes('Bravo, Bo'));
});
await t('Occupancy Tax Return Worksheet: gross, exempt, taxable, rate, tax due and collected, by month for the year', async () => {
  // Dec 30 2026: the test stays run over a few nights from today. On the last days of a month those nights cross into the next month (and at New Year
  // into the next year), and this test then failed and stopped every publish. The worksheet is right to split them, so the figures are added up over the
  // month lines the nights fall in. In the middle of a month that is one line and exactly the check it always was.
  const span = [...new Set([D, D3()].map(d => d.slice(0, 7)))], years = [...new Set(span.map(m => m.slice(0, 4)))], add = (rows, i) => rows.reduce((n, r) => n + r[i], 0);
  const sheets = async (q, find) => { const out = []; for (const y of years) { const o = await rep('occtax', 'year=' + y + q), T = o.blocks.filter(b => b.type === 'table'); if (!q) assert.equal(T.length, 1); const c = T.find(find); assert.ok(c); assert.equal(c.rows.length, 12); out.push(c); } return out; };
  const check = (tabs, rate, due) => {
    const rows = span.map(m => rowOf(tabs[years.indexOf(m.slice(0, 4))], m));
    assert.deepEqual([1, 2, 3].map(i => add(rows, i)), [50000, 8500, 41500]);
    for (const r of rows) { assert.equal(r[4], rate); assert.equal(r[5], Math.round(r[3] * rate / 100)); }
    if (span.length === 1) assert.equal(rows[0][5], due); else assert.ok(Math.abs(add(rows, 5) - due) <= span.length - 1, 'tax due ' + add(rows, 5) + ' (each month is rounded by itself)');
    assert.deepEqual([1, 2, 3].map(i => tabs.reduce((n, c) => n + c.foot[i], 0)), [50000, 8500, 41500]);   // nothing in any other month
    return rows;
  };
  const cityRows = check(await sheets('', b => /Occupancy Tax \(Louisville Metro\), 1%/.test(b.heading)), 1, 415);
  for (const r of cityRows) { assert.equal(r[6], r[5]); assert.equal(r[7], 0); }   // collected what was due, no difference
  check(await sheets('&tax=T1', b => b.heading === 'State Tax (State of Kentucky), 6.24%'), 6.24, Math.round(41500 * 6.24 / 100));
});

/* ================= who may open what, and every report on the list ================= */
await t('Who may open what: the desk gets the daily reports, night auditors the audit set, managers the controls; housekeeping gets none', async () => {
  const code = async (n, c) => (await call('GET', '/report?name=' + n, null, { cookie: c })).status;
  assert.equal(await code('flash', desk), 200); assert.equal(await code('nightaudit', desk), 403); assert.equal(await code('nightaudit', night), 200); assert.equal(await code('bookscheck', night), 200); assert.equal(await code('ownerview', night), 403); assert.equal(await code('voids', gm), 200); assert.equal(await code('ustax', desk), 403); assert.equal(await code('flash', hk), 403); assert.equal(await code('nope', gm), 404);
  assert.equal((await st(hk)).reportCat.length, 0); assert.equal((await call('GET', '/report?name=voids&from=2010-01-01&to=2026-01-01', null, { cookie: gm })).status, 400);
});
await t('every report on the list opens, every table row has as many cells as columns, and every table exports', async () => {
  const cat = (await st()).reportCat; assert.ok(cat.length >= 45); const seen = new Set();
  for (const r of cat) {
    assert.ok(!seen.has(r.id), 'duplicate ' + r.id); seen.add(r.id); assert.ok(r.name && r.cat && r.desc, r.id); const d = await rep(r.id); assert.ok(d.title && Array.isArray(d.blocks) && d.blocks.length, r.id + ' empty');
    for (const b of d.blocks.filter(x => x.type === 'table')) { for (const row of b.rows.concat(b.foot ? [b.foot] : [])) assert.equal(row.length, b.cols.length, r.id + ' / ' + b.heading); for (const c of b.cols) assert.ok(c.h != null && c.k, r.id); }
  }
  const cats = new Set(cat.map(r => r.cat)); for (const need of ['Front Desk Reports', 'Revenue and Rates Reports', 'Accounting Reports', 'Housekeeping Reports', 'Guest and Marketing Reports', 'Compliance and Tax Reports', 'Accounts Receivable Reports']) assert.ok(cats.has(need), need);
});


/* ================= a 100-room hotel with a year of business: the reports must stay quick ================= */
await t('speed: 100 rooms, one year (about 25,000 stays) - each busy report answers in under 4 seconds', async () => {
  const r = await ok('/master/hotelSave', { name: 'Big Inn', ownerName: 'Bea Big', ownerEmail: 'bea@big.com', template: 'ky55' }, { cookie: master }); const bigId = r.json.id, big = site.coreOf(bigId), bt = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'beabigowner1' }, { keep: true })).token;
  await call('GET', '/state', null, { cookie: bt }); const c = big.kv('config', null), cfgRooms = []; for (let i = 1; i <= 100; i++) cfgRooms.push({ no: String(100 + i), type: i % 3 ? 'NK' : 'NQQ', floor: 1 }); c.rooms = cfgRooms; big.setKv('config', c);
  const bd = c.bdate, start = addDays(bd, -365); let id = 50000; const ins = big.sql;
  ins.exec('BEGIN');
  for (let d = start; d < bd; d = addDays(d, 1)) {
    let sold = 0, rev = 0, tx = 0, cash = 0;
    for (let i = 0; i < 70; i++) { id++; const room = String(101 + ((i * 7 + Date.parse(d) / 864e5) % 100 | 0)), rate = 8000 + (i % 5) * 500, last = 'G' + id, a = d, dep = addDays(d, 1 + (i % 3));
      const x = { id, conf: String(id), status: 'out', arrive: a, depart: dep, room, type: i % 3 ? 'NK' : 'NQQ', last, first: 'X', rate, adults: 2, children: 0, source: ['Walk-In', 'Expedia', 'Booking.com', 'Website', 'Phone'][i % 5], channel: ['', 'expedia', 'booking', 'web', ''][i % 5] };
      ins.exec('INSERT INTO res(id,status,arrive,depart,room,name,data) VALUES(?,?,?,?,?,?,?)', id, 'out', a, dep, room, last.toUpperCase() + ', X', JSON.stringify(x));
      ins.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user,par) VALUES(?,?,?,?,?,?,?,?,?)', id, d, Date.parse(d + 'T00:00:00Z') + 5e7, 'RM', 'Room Charge', '', rate, 'sys', ''); ins.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user,par) VALUES(?,?,?,?,?,?,?,?,?)', id, d, Date.parse(d + 'T00:00:00Z') + 5e7, 'T1', 'State Tax', '', Math.round(rate * .0624), 'sys', 'RM'); if (i % 4 === 0) ins.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user,par) VALUES(?,?,?,?,?,?,?,?,?)', id, d, Date.parse(d + 'T00:00:00Z') + 5e7, 'CA', 'Cash', '', -rate, 'Dee', ''); sold++; rev += rate; tx += Math.round(rate * .0624); if (i % 4 === 0) cash -= rate; }
    ins.exec('INSERT INTO audits(bdate,data) VALUES(?,?)', d, JSON.stringify({ sold, total: 100, ooo: 0, roomRev: rev, adults: sold * 2, children: 0, noShows: 0, totals: [{ code: 'RM', n: rev }, { code: 'T1', n: tx }, { code: 'CA', n: cash }], flags: [] }));
    if (d.slice(8) === '01') ins.exec('INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,?)', Date.parse(d + 'T00:00:00Z'), d, '101', 'C', 'D', 'x', 'sys');
  }
  ins.exec('COMMIT'); const bigCookie = bt, times = {};
  for (const [name, qs] of [['flash', ''], ['monthgrid', 'from=' + start + '&to=' + addDays(bd, -1)], ['roominsight', 'from=' + start + '&to=' + addDays(bd, -1)], ['sourcemix', 'from=' + start + '&to=' + addDays(bd, -1)], ['ustax', 'from=' + start + '&to=' + addDays(bd, -1)], ['occtax', ''], ['deptrev', 'from=' + start + '&to=' + addDays(bd, -1)], ['forecast', 'days=90'], ['bookscheck', 'from=' + start + '&to=' + addDays(bd, -1)], ['arrsource', 'from=' + start + '&to=' + addDays(bd, -1)], ['actlog', ''], ['ownerview', 'mode=ytd']]) {
    const t0 = Date.now(), x = await call('GET', '/report?name=' + name + (qs ? '&' + qs : ''), null, { cookie: bigCookie }); times[name] = Date.now() - t0; assert.equal(x.status, 200, name + ': ' + JSON.stringify(x.json).slice(0, 200)); assert.ok(times[name] < 4000, name + ' took ' + times[name] + ' ms');
  }
  console.log('    times (ms): ' + Object.entries(times).map(([k, v]) => k + ' ' + v).join(', '));
});

/* RPT-TESTS-CONTINUE */
console.log('\nreports: ' + n + ' passed');
export const count = n;
