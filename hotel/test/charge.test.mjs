// Hotel Desk: tests for posting a charge with "the amount already includes tax" and the no-tax "Deposit Kept" charge (Dec 2026).
// Runs by itself:  node --no-warnings hotel/test/charge.test.mjs "$PWD"      Every name here is made up.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo);
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const r = await site.handle({ method, path: p, query: opt.query || {}, body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (opt.keep) r.token = tokOf(r); return r; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const okOp = async (name, a) => (await ok('/op', { op: name, a })).json;
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let hotel, core, id, cfg;
const lines = () => core.rows('SELECT code, amount, par, comment FROM lines WHERE res=? ORDER BY id', id), bal = () => core.balance(id);

await t('setup: a hotel and a guest in house', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); const master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Charge Inn', ownerName: 'Olga Owner', ownerEmail: 'olga@charge.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  cookie = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'olgaowner123' }, { keep: true })).token;
  cfg = (await call('GET', '/state')).json.config; core = site.coreOf(hotel); const D = cfg.bdate;
  id = (await okOp('resSave', { last: 'Sample', first: 'Sam', arrive: D, depart: site.addDays(D, 1), type: 'NK', room: '102', rate: 8000 })).id; await okOp('roomCond', { rooms: ['102'], cond: 'R' }); await okOp('checkIn', { id, dirtyOk: true });
});

await t('"Deposit Kept (no tax)" is a charge every hotel has: exactly the amount typed, no tax lines', async () => {
  const k = cfg.codes.find(x => x.code === 'DEPK'); assert.ok(k, 'a new hotel has it'); assert.deepEqual(k.tax, []); assert.equal(k.type, 'MISC');
  await okOp('post', { res: id, kind: 'charge', code: 'DEPK', amount: 5000, comment: 'not collected' }); assert.deepEqual(lines().map(l => [l.code, l.amount]), [['DEPK', 5000]]); assert.equal(bal(), 5000);
  // a hotel made before this change gets the charge once; one that already has a "deposit" charge, or removed it later, is left alone
  const c = core.kv('config'); c.codes = c.codes.filter(x => x.code !== 'DEPK'); core.setKv('config', c); core.sql.exec("DELETE FROM kv WHERE k='depCode'"); core.addDepositCode(); assert.ok(core.kv('config').codes.some(x => x.code === 'DEPK'));
  const c2 = core.kv('config'); c2.codes = c2.codes.filter(x => x.code !== 'DEPK'); core.setKv('config', c2); core.addDepositCode(); assert.ok(!core.kv('config').codes.some(x => x.code === 'DEPK'), 'only once');
  c2.codes.push({ code: 'SECD', name: 'Security deposit forfeited', type: 'MISC', tax: [] }); core.setKv('config', c2); core.sql.exec("DELETE FROM kv WHERE k='depCode'"); core.addDepositCode(); assert.ok(!core.kv('config').codes.some(x => x.code === 'DEPK'));
});

await t('early check-in fee (owner, Dec 20 2026): never taxed, whatever is ticked; every hotel gets one', async () => {
  const k = cfg.codes.find(x => x.code === 'ECI'); assert.ok(k, 'a new hotel has it'); assert.deepEqual(k.tax, []); assert.equal(k.type, 'MISC');
  const n0 = lines().length, b0 = bal(); await okOp('post', { res: id, kind: 'charge', code: 'ECI', amount: 2500, comment: 'in at 10 am' });
  assert.deepEqual(lines().slice(n0).map(l => [l.code, l.amount]), [['ECI', 2500]]); assert.equal(bal() - b0, 2500);
  // someone ticks the taxes in Setup > Posting Codes: the save takes them off again
  const c0 = (await call('GET', '/state')).json.config; const codes = c0.codes.map(x => x.code === 'ECI' ? { ...x, tax: c0.taxes.map(t => t.code) } : x);
  await okOp('configSave', { config: { codes } }); assert.deepEqual(core.kv('config').codes.find(x => x.code === 'ECI').tax, []);
  // even if the stored setting has taxes (an old hotel, a hand-made code), posting adds none, also with "the amount already includes tax"
  const c = core.kv('config'); c.codes.push({ code: 'EARLY', name: 'Early check-in', type: 'ROOM', tax: c.taxes.map(t => t.code) }); core.setKv('config', c);
  const n1 = lines().length; await okOp('post', { res: id, kind: 'charge', code: 'EARLY', amount: 3000 }); assert.deepEqual(lines().slice(n1).map(l => [l.code, l.amount]), [['EARLY', 3000]]);
  const n2 = lines().length; await okOp('post', { res: id, kind: 'charge', code: 'EARLY', amount: 3000, inclTax: true }); assert.deepEqual(lines().slice(n2).map(l => [l.code, l.amount]), [['EARLY', 3000]]);
  // a hotel made before this change: its taxed early check-in charge loses the tax once; the room charge and late check-out keep theirs
  const c2 = core.kv('config'); c2.codes = c2.codes.filter(x => x.code !== 'ECI' && x.code !== 'EARLY'); c2.codes.push({ code: 'ECI', name: 'Early Check-in', type: 'MISC', tax: ['T1', 'T2'] }, { code: 'LCO', name: 'Late Check-out', type: 'MISC', tax: ['T1', 'T2'] }); core.setKv('config', c2);
  core.sql.exec("DELETE FROM kv WHERE k='eciNoTax'"); core.earlyCheckinNoTax(); const c3 = core.kv('config');
  assert.deepEqual(c3.codes.find(x => x.code === 'ECI').tax, []); assert.deepEqual(c3.codes.find(x => x.code === 'LCO').tax, ['T1', 'T2']); assert.ok(c3.codes.find(x => x.code === 'RM').tax.length > 0);
  assert.equal(c3.codes.filter(x => x.code === 'ECI').length, 1, 'no second one added');
  // a hotel with no early check-in charge gets one, only once
  c3.codes = c3.codes.filter(x => x.code !== 'ECI'); core.setKv('config', c3); core.sql.exec("DELETE FROM kv WHERE k='eciNoTax'"); core.earlyCheckinNoTax();
  assert.deepEqual(core.kv('config').codes.find(x => x.code === 'ECI'), { code: 'ECI', name: 'Early Check-in Fee (no tax)', type: 'MISC', tax: [] });
  const c4 = core.kv('config'); c4.codes = c4.codes.filter(x => x.code !== 'ECI'); core.setKv('config', c4); core.earlyCheckinNoTax(); assert.ok(!core.kv('config').codes.some(x => x.code === 'ECI'), 'only once');
});

await t('"the amount already includes tax": the pre-tax amount is worked out so the folio grows by exactly what was typed', async () => {
  const k = cfg.codes.find(x => x.code === 'PET'); assert.ok(k.tax.length >= 2, 'the pet charge is taxed');
  for (const total of [2500, 10000, 11024, 1999, 33333, 7, 100]) {
    const b0 = bal(), n0 = lines().length; await okOp('post', { res: id, kind: 'charge', code: 'PET', amount: total, inclTax: true }); const added = lines().slice(n0), grew = bal() - b0;
    assert.equal(grew, total, total + ': the folio grew by ' + grew); assert.equal(added[0].code, 'PET'); assert.ok(added[0].amount <= total); assert.ok(added.slice(1).every(l => l.par === 'PET'));
  }
  const b0 = bal(); await okOp('post', { res: id, kind: 'charge', code: 'PET', amount: 10000 }); assert.ok(bal() - b0 > 10000, 'without the tick the tax goes on top, as before');
  const b1 = bal(); await okOp('post', { res: id, kind: 'charge', code: 'DAMG', amount: 4000, inclTax: true }); assert.equal(bal() - b1, 4000, 'a charge with no tax stays as typed');
  const b2 = bal(), pay = cfg.codes.find(x => x.type === 'CASH').code; await okOp('post', { res: id, kind: 'payment', code: pay, amount: 3000, inclTax: true }); assert.equal(bal() - b2, -3000, 'a payment is never changed');
});

await t('pet fees and recurring charges get sales tax AND the room (innkeeper\'s) taxes (owner, Dec 7)', async () => {
  const rmTax = cfg.codes.find(x => x.code === 'RM').tax; assert.ok(rmTax.length >= 2, 'the room is taxed');
  // a hotel whose pet charge had fewer taxes gets the room taxes added, once
  const c = core.kv('config'); c.codes.find(x => x.code === 'PET').tax = []; c.codes.find(x => x.code === 'MS').tax = rmTax.slice(0, 1); core.setKv('config', c); core.sql.exec("DELETE FROM kv WHERE k='petTax'");
  core.petRoomTax(); assert.deepEqual([...core.kv('config').codes.find(x => x.code === 'PET').tax].sort(), [...rmTax].sort());
  // a recurring charge on a code with only one tax: the night audit adds every room tax
  await okOp('recurAdd', { id, code: 'MS', amount: 2000, comment: 'Parking', from: cfg.bdate, to: '' });
  await okOp('recurAdd', { id, code: 'DAMG', amount: 1000, comment: 'Daily fee', from: cfg.bdate, to: '' });
  const n0 = lines().length; await okOp('nightAudit', { date: cfg.bdate }); const added = lines().slice(n0);
  for (const [code, amt] of [['MS', 2000], ['DAMG', 1000]]) {
    const i = added.findIndex(l => l.code === code && /^Recurring/.test(l.comment)); assert.ok(i >= 0, code + ' posted');
    const tx = []; for (let j = i + 1; j < added.length && added[j].par === code; j++) tx.push(added[j].code);
    assert.deepEqual(tx.sort(), [...rmTax].sort(), code + ': ' + tx.join(','));
  }
});

await t('a night that is already closed cannot be closed again by hand (owner, Dec 8: manual audit after the 6:00 automatic one)', async () => {
  const c = (await call('GET', '/state')).json.config, D = c.bdate, tz = core.hotelTz, clock0 = core.clock; core.auditClockCheck = true;
  const at = (day, hhmm) => { for (let h = -14; h <= 14; h++) { const ms = Date.parse(day + 'T' + hhmm + ':00Z') + h * 36e5; const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms), g = k => p.find(x => x.type === k).value; if (g('year') + '-' + g('month') + '-' + g('day') === day && g('hour') + ':' + g('minute') === hhmm) return ms; } };
  try {
    for (const [day, hhmm] of [[D, '07:15'], [D, '11:59'], [site.addDays(D, -1), '23:00']]) {   // the morning after the night was closed, or the business date ahead of the hotel
      core.clock = () => at(day, hhmm); const r = await call('POST', '/op', { op: 'nightAudit', a: { date: D } });
      assert.equal(r.status, 409, day + ' ' + hhmm); assert.match(r.json.error, new RegExp('night audit for ' + site.addDays(D, -1) + ' is already done')); assert.equal((await call('GET', '/state')).json.config.bdate, D, 'nothing changed');
    }
    core.clock = () => at(D, '23:30'); await okOp('nightAudit', { date: D }); assert.equal((await call('GET', '/state')).json.config.bdate, site.addDays(D, 1), 'tonight\'s audit before midnight still works');
    const D2 = site.addDays(D, 1); core.clock = () => at(site.addDays(D2, 1), '02:00'); await okOp('nightAudit', { date: D2 }); assert.equal((await call('GET', '/state')).json.config.bdate, site.addDays(D2, 1), 'and after midnight too');
  } finally { core.clock = clock0; core.auditClockCheck = false; }
});

await t('the owner can undo a night audit that closed a day too early (One life, Dec 8)', async () => {
  const D = (await call('GET', '/state')).json.config.bdate, clock0 = core.clock, N = site.addDays(D, 1);
  const g2 = (await okOp('resSave', { last: 'Stayer', first: 'Sue', arrive: D, depart: N, type: 'NK', room: '104', rate: 9000 })).id;   // made into: due out today, still in house
  { const r = core.getRes(g2); r.arrive = site.addDays(D, -1); r.depart = D; r.status = 'inhouse'; core.putRes(r); }
  const g3 = (await okOp('resSave', { last: 'Later', first: 'Lou', arrive: D, depart: N, type: 'NK', rate: 7000 })).id;   // arrives today, not here yet
  const before = core.rows('SELECT id FROM lines').length, ms = Date.now();
  await okOp('nightAudit', { date: D }); assert.equal((await call('GET', '/state')).json.config.bdate, N);   // the audit that should not have run yet
  await okOp('post', { res: id, kind: 'payment', code: 'CA', amount: 1000, comment: 'paid this morning' });
  core.clock = () => Date.parse(N + 'T18:00:00Z'); assert.equal((await call('POST', '/op', { op: 'auditUndo', a: { date: N } })).status, 409, 'not when the business date is not ahead');
  core.clock = () => Date.parse(D + 'T18:00:00Z'); core.auditClockCheck = true;   // the hotel's own date is still D
  try {
    const u = (await okOp('auditUndo', { date: N })).undo; assert.equal(u.date, D); assert.ok(u.lines > 0); assert.ok(u.extended.includes('104 Stayer')); assert.deepEqual(u.noShows, ['Later, Lou']); assert.equal(u.moved, 1);
    assert.equal((await call('GET', '/state')).json.config.bdate, D);
    assert.equal(core.getRes(g2).depart, D); assert.equal(core.getRes(g3).status, 'reserved'); assert.ok(!core.one("SELECT 1 x FROM lines WHERE bdate=? AND user='night audit' AND at>=?", D, ms - 1000));
    assert.equal(core.rows('SELECT id FROM lines').length, before + 1, 'only the morning payment is left'); assert.ok(core.one("SELECT 1 x FROM lines WHERE comment='paid this morning' AND bdate=?", D));
    assert.ok(!core.one('SELECT 1 x FROM audits WHERE bdate=?', D)); assert.match(core.getRes(g2).history.at(-1).what, /undone/);
  } finally { core.clock = clock0; core.auditClockCheck = false; }
});

await t('reminders on a reservation: add for a day, shown with the reservation, done or deleted; checks (owner, Dec 8)', async () => {
  const D = (await call('GET', '/state')).json.config.bdate, N = site.addDays(D, 1);
  for (const bad of [{ on: '', text: 'x' }, { on: N, text: '  ' }, { on: site.addDays(D, -1), text: 'x' }, { on: '2026-13-40', text: 'x' }]) assert.equal((await call('POST', '/op', { op: 'remindAdd', a: { id, ...bad } })).status, 400, JSON.stringify(bad));
  const j = await okOp('remindAdd', { id, on: N, text: 'Change the rate to the weekly rate' }); assert.equal(j.reminders.length, 1); const rid = j.reminders[0].id;
  const st = (await call('GET', '/state')).json, r = st.res.find(x => x.id === id); assert.equal(r.reminders[0].on, N); assert.equal(r.reminders[0].text, 'Change the rate to the weekly rate'); assert.match(core.getRes(id).history.at(-1).what, /^Reminder for /);
  const d = await okOp('remindDone', { id, rid }); assert.ok(d.reminders[0].done && d.reminders[0].done.by);
  const k = (await okOp('remindAdd', { id, on: D, text: 'Collect the next payment' })).reminders.at(-1).id; await okOp('remindDel', { id, rid: k }); assert.equal(core.getRes(id).reminders.filter(x => !x.done).length, 0);
  assert.equal((await call('POST', '/op', { op: 'remindDone', a: { id, rid: 999 } })).status, 404);
});

await t('future folio: what the audit will post to check-out, night by night with taxes, and nothing is posted (owner, Dec 8)', async () => {
  const D = (await call('GET', '/state')).json.config.bdate, g = (await okOp('resSave', { last: 'Future', first: 'Fay', arrive: D, depart: site.addDays(D, 3), type: 'NK', rate: 5652 })).id;
  await okOp('recurAdd', { id: g, code: 'MS', amount: 500, comment: 'Parking', from: D, to: '' });
  const n0 = core.rows('SELECT id FROM lines').length, f = await okOp('folioFuture', { id: g });
  assert.equal(core.rows('SELECT id FROM lines').length, n0, 'nothing posted');
  const rooms = f.lines.filter(x => x.code === 'RM' && !x.par); assert.deepEqual(rooms.map(x => x.bdate), [D, site.addDays(D, 1), site.addDays(D, 2)]); assert.ok(rooms.every(x => x.amount === 5652));
  assert.ok(f.lines.some(x => x.par === 'RM'), 'room taxes'); assert.equal(f.lines.filter(x => x.code === 'MS' && !x.par).length, 3, 'recurring every night');
  assert.equal(f.total, f.lines.reduce((t, x) => t + x.amount, 0));
});

await t('whole stay: a two-week guest who paid one night ahead still owes the rest (owner, Dec 17)', async () => {
  const D = (await call('GET', '/state')).json.config.bdate, g = (await okOp('resSave', { last: 'Bailey', first: 'Lisa', arrive: D, depart: site.addDays(D, 14), type: 'NK', rate: 5700 })).id;
  const r = core.getRes(g); r.status = 'inhouse'; core.putRes(r);
  core.addLine(g, { ...core.cfg() }, 'CA', -6555, 'cash', 'CH', 'Cash', {});
  const f = (await call('GET', '/folio', null, { query: { id: g } })).json, fut = await okOp('folioFuture', { id: g });
  assert.equal(f.balance, -6555, 'the folio alone shows a credit'); assert.equal(f.stay.nights, 14); assert.equal(f.stay.toPost, fut.total);
  assert.equal(f.stay.owed, fut.total + f.balance, 'still owed = nights to come minus what is paid'); assert.ok(f.stay.owed > 0);
  assert.deepEqual(fut.stay, f.stay);
  const r2 = core.getRes(g); r2.status = 'out'; core.putRes(r2); assert.equal((await call('GET', '/folio', null, { query: { id: g } })).json.stay, null, 'nothing for a stay that is over');
});

await t('future folio: editing last night\'s room charge today does not hide tonight (owner, Dec 16)', async () => {
  const D = (await call('GET', '/state')).json.config.bdate, Y = site.addDays(D, -1), g = (await okOp('resSave', { last: 'Robling', first: 'Rob', arrive: D, depart: site.addDays(D, 3), type: 'NK', rate: 4000 })).id;
  const r = core.getRes(g); r.status = 'inhouse'; r.arrive = Y; core.putRes(r);   // in house since last night
  core.addLine(g, { ...core.cfg(), bdate: Y }, 'RM', 4000, '#test', 'NA', 'Room Charge', {}); const L = core.rows("SELECT id FROM lines WHERE res=? AND code='RM' ORDER BY id DESC", g)[0].id;
  const nights = async () => (await okOp('folioFuture', { id: g })).lines.filter(x => x.code === 'RM' && !x.par).map(x => x.bdate);
  assert.deepEqual(await nights(), [D, site.addDays(D, 1), site.addDays(D, 2)]);
  await okOp('lineEdit', { res: g, id: L, amount: 4124, reason: 'rate fix' });
  assert.ok(core.rows("SELECT id FROM lines WHERE res=? AND code='RM' AND bdate=? AND repl=?", g, D, L).length, 'the corrected line is posted today');
  assert.deepEqual(await nights(), [D, site.addDays(D, 1), site.addDays(D, 2)], 'tonight is still to post');
  const r2 = core.getRes(g); r2.status = 'out'; core.putRes(r2);   // this made-up stay has no room: take it out of the house so the night audits below are not disturbed
});

await t('future folio: a manager changes the rate of one night, or that night and every night after; posted nights cannot be changed here (owner, Dec 9)', async () => {
  const D = (await call('GET', '/state')).json.config.bdate, g = (await okOp('resSave', { last: 'Edit', first: 'Ed', arrive: D, depart: site.addDays(D, 4), type: 'NK', rate: 6000 })).id;
  let f = await okOp('nightRateSet', { id: g, on: site.addDays(D, 1), rate: 4844 });
  const rm = f => f.lines.filter(x => x.code === 'RM' && !x.par).map(x => x.amount); assert.deepEqual(rm(f), [6000, 4844, 6000, 6000]);
  assert.ok(f.lines.some(x => x.par === 'RM' && x.bdate === site.addDays(D, 1)), 'taxes on the new rate');
  f = await okOp('nightRateSet', { id: g, on: site.addDays(D, 2), rate: 4500, toEnd: true }); assert.deepEqual(rm(f), [6000, 4844, 4500, 4500]);
  assert.equal(core.getRes(g).rates[site.addDays(D, 3)], 4500); assert.match(core.getRes(g).history.at(-1).what, /^Rate for .* changed to 45\.00/);
  assert.equal((await call('POST', '/op', { op: 'nightRateSet', a: { id: g, on: site.addDays(D, 9), rate: 100 } })).status, 400, 'not a night of this stay');
  assert.equal((await call('POST', '/op', { op: 'nightRateSet', a: { id: g, on: site.addDays(D, -1), rate: 100 } })).status, 400);
  // Setup > Logins switches (owner, Dec 20 2026): a front desk login cannot change a rate until the owner turns "Change room rates" on for that person
  { const as = (role, email) => ({ email, name: role + ' person', role }), run = (me, opn, a) => { try { core.route({ path: '/op', method: 'POST', body: { op: opn, a }, me }); return 200; } catch (e) { return e.status || e.code || 500; } };
    const desk = as('desk', 'dee@example.com'), mgr = as('manager', 'max@example.com');
    assert.equal(run(desk, 'nightRateSet', { id: g, on: site.addDays(D, 3), rate: 4400 }), 403, 'front desk: off by default');
    assert.equal(run(desk, 'permsSave', { email: 'dee@example.com', role: 'desk', can: { rate: true } }), 403, 'only the owner turns switches');
    await okOp('permsSave', { email: 'dee@example.com', role: 'desk', can: { rate: true } });
    assert.equal(run(desk, 'nightRateSet', { id: g, on: site.addDays(D, 3), rate: 4400 }), 200, 'front desk with "Change room rates" on'); assert.equal(core.getRes(g).rates[site.addDays(D, 3)], 4400);
    assert.equal(run(as('desk', 'other@example.com'), 'nightRateSet', { id: g, on: site.addDays(D, 3), rate: 4300 }), 403, 'only that person');
    assert.equal(run(mgr, 'nightRateSet', { id: g, on: site.addDays(D, 3), rate: 4500 }), 200, 'manager: on by default');
    await okOp('permsSave', { email: 'max@example.com', role: 'manager', can: { rate: false } });
    assert.equal(run(mgr, 'nightRateSet', { id: g, on: site.addDays(D, 3), rate: 4300 }), 403, 'manager with the switch turned off');
    assert.deepEqual((await call('GET', '/state')).json.perms, { 'dee@example.com': { rate: true }, 'max@example.com': { rate: false } }, 'only the changes from the role are kept');
    assert.equal(run(desk, 'configSave', { config: {} }), 403, 'front desk still cannot change Setup');
    await okOp('permsSave', { email: 'dee@example.com', role: 'desk', can: {} }); await okOp('permsSave', { email: 'max@example.com', role: 'manager', can: { rate: true, edit: true, money: true, audit: true, reports: true, setup: true } });
    assert.deepEqual((await call('GET', '/state')).json.perms, {}, 'back to how the roles work'); }
  // saving the reservation again (no change) keeps the nights as typed
  const r0 = (await call('GET', '/state')).json.res.find(x => x.id === g); await okOp('resSave', { ...r0, rate: null, rateManual: false });
  assert.deepEqual(rm(await okOp('folioFuture', { id: g })), [6000, 4844, 4500, 4500]);
});

await t('card fee on payments: a card payment adds the hotel\'s fee as a "Credit Card Fee" charge with no tax, and the payment is amount + fee (owner, Dec 9)', async () => {
  const st = (await call('GET', '/state')).json, D = st.config.bdate, card = st.config.codes.find(k => k.type === 'CRED');
  await okOp('configSave', { config: { payFeePct: 3 } });
  const g = (await okOp('resSave', { last: 'Fee', first: 'Fran', arrive: D, depart: site.addDays(D, 1), type: 'NK', rate: 10000 })).id;
  const out = await okOp('post', { res: g, kind: 'payment', code: card.code, amount: 10000, cardFee: true, last4: '4242' }); assert.equal(out.fee, 300);
  const L = core.rows('SELECT code, amount, par, comment FROM lines WHERE res=? ORDER BY id', g); const fee = L.find(x => x.code === 'CCF');
  assert.equal(fee.amount, 300); assert.match(fee.comment, /Card fee 3% on \$100\.00/); assert.ok(!L.some(x => x.par === 'CCF'), 'no tax on the fee');
  assert.equal(L.find(x => x.code === card.code).amount, -10300);
  // no box ticked, cash, or a refund: no fee
  await okOp('post', { res: g, kind: 'payment', code: card.code, amount: 1000 }); await okOp('post', { res: g, kind: 'payment', code: 'CA', amount: 1000, cardFee: true });
  assert.equal(core.rows("SELECT id FROM lines WHERE res=? AND code='CCF'", g).length, 1);
  await okOp('configSave', { config: { payFeePct: 0 } }); await okOp('post', { res: g, kind: 'payment', code: card.code, amount: 1000, cardFee: true });
  assert.equal(core.rows("SELECT id FROM lines WHERE res=? AND code='CCF'", g).length, 1, 'setting off: no fee');
});

await t('void whole folio: one action takes off room charges, their taxes and every payment; balance 0, revenue, tax and payments all drop (owner, Dec 11)', async () => {
  const st = (await call('GET', '/state')).json, D = st.config.bdate, card = st.config.codes.find(k => k.type === 'CRED');
  const g = (await okOp('resSave', { last: 'Void', first: 'Vera', arrive: D, depart: site.addDays(D, 2), type: 'NK', rate: 5700 })).id;
  await okOp('post', { res: g, kind: 'charge', code: 'RM', amount: 5700 }); await okOp('post', { res: g, kind: 'charge', code: 'RM', amount: 5700 });
  await okOp('post', { res: g, kind: 'payment', code: 'CA', amount: 6000 }); const pv = await okOp('post', { res: g, kind: 'payment', code: card.code, amount: 2000 });
  const cash = core.rows("SELECT id FROM lines WHERE res=? AND code='CA'", g)[0].id; await okOp('voidLine', { line: cash, comment: 'first by hand' });
  const rm1 = core.rows("SELECT id FROM lines WHERE res=? AND code='RM'", g)[0].id; await okOp('voidLine', { line: rm1, comment: 'one night by hand' });   // one payment was already voided by hand
  const sums = () => { const o = {}; for (const x of core.rows('SELECT code, par, SUM(amount) n FROM lines WHERE res=? GROUP BY code, par', g)) o[x.code + (x.par ? '/' + x.par : '')] = x.n; return o; };
  assert.ok(sums().RM === 5700 && core.balance(g) !== 0);
  assert.equal((await call('POST', '/op', { op: 'voidFolio', a: { res: g } })).status, 400, 'a reason is needed');
  const out = await okOp('voidFolio', { res: g, comment: 'guest refunded' }); assert.equal(out.balance, 0); assert.equal(out.charges, 5700); assert.equal(out.payments, 2000);
  for (const [k, n] of Object.entries(sums())) assert.equal(n, 0, k + ' nets to zero');
  assert.equal(core.rows("SELECT id FROM lines WHERE res=? AND comment LIKE 'VOID: Whole folio voided%'", g).length, 2, 'the room charge that still stood and the card payment; taxes carry no comment');
  assert.equal((await call('POST', '/op', { op: 'voidFolio', a: { res: g, comment: 'again' } })).status, 400, 'nothing left');
  assert.match(core.getRes(g).history.at(-1).what, /^Whole folio voided/);
});

await t('out of order follows the guest: extending pushes the block back, the night audit does too, leaving early pulls it up, and nobody else gets the room (owner, Dec 11)', async () => {
  const st = (await call('GET', '/state')).json, D = st.config.bdate, ad = site.addDays;
  const busy = new Set(st.res.filter(r => ['reserved', 'inhouse'].includes(r.status)).map(r => r.room)), blk0 = new Set(core.blocks().map(b => b.room));
  const room = st.config.rooms.find(r => r.type === 'NK' && !busy.has(r.no) && !blk0.has(r.no)).no;
  const g = (await okOp('resSave', { last: 'Gragert', first: 'Ron', arrive: D, depart: ad(D, 2), type: 'NK', room, rate: 5000 })).id;
  await okOp('blockAdd', { room, start: ad(D, 2), end: ad(D, 40), reason: 'ob' }); const blk = () => core.blocks().find(b => b.room === room);
  // somebody else cannot book into the out-of-order room
  assert.equal((await call('POST', '/op', { op: 'resSave', a: { last: 'Other', first: 'O', arrive: ad(D, 5), depart: ad(D, 6), type: 'NK', room, rate: 5000 } })).status, 409);
  // the guest extends 3 nights: the block now starts on the new check-out date
  const r0 = () => (core.getRes(g)); await okOp('resSave', { ...r0(), depart: ad(D, 5) }); assert.equal(blk().start, ad(D, 5)); assert.equal(blk().end, ad(D, 40));
  assert.match(r0().history.at(-1).what, /^Out of order on room .* moved to start .* \(stay extended\)/);
  // the stay is shortened: the block comes up with it, no gap
  await okOp('resSave', { ...r0(), depart: ad(D, 3) }); assert.equal(blk().start, ad(D, 3));
  // a block that does not touch the stay stays where it is when the stay is shortened
  await okOp('blockRemove', { id: blk().id }); await okOp('blockAdd', { room, start: ad(D, 10), end: ad(D, 40), reason: 'ob' }); await okOp('resSave', { ...r0(), depart: ad(D, 2) }); assert.equal(blk().start, ad(D, 10));
  // early check-out: a block right after the stay moves up to today / the block is never removed when the stay passes its end
  await okOp('blockRemove', { id: blk().id }); await okOp('blockAdd', { room, start: ad(D, 2), end: ad(D, 3), reason: 'ob' });
  await okOp('resSave', { ...r0(), depart: ad(D, 6) }); assert.equal(blk().start, ad(D, 6)); assert.equal(blk().end, ad(D, 6), 'kept as one day, never removed');
  await okOp('roomCond', { rooms: [room], cond: 'R' }).catch(() => {}); await okOp('checkIn', { id: g, dirtyOk: true }); await okOp('post', { res: g, kind: 'payment', code: 'CA', amount: core.balance(g) }).catch(() => {});
  await okOp('checkOut', { id: g, force: true }); assert.equal(r0().status, 'out'); assert.equal(blk().start, r0().depart, 'block starts on the actual check-out date');
});

await t('Room Sale Statistics: one line per room, a guest who moves rooms counts under each room, comp nights, payments, and the grand total matches Hotel Statistics (owner, Dec 13)', async () => {
  const st = (await call('GET', '/state')).json, D = st.config.bdate, ad = site.addDays, card = st.config.codes.find(k => k.type === 'CRED');
  const busy = new Set(st.res.filter(r => ['reserved', 'inhouse'].includes(r.status)).map(r => r.room)), blk0 = new Set(core.blocks().map(b => b.room));
  const free = st.config.rooms.filter(r => r.type === 'NK' && !busy.has(r.no) && !blk0.has(r.no)).map(r => r.no), [r1, r2, r3] = free;
  const a = (await okOp('resSave', { last: 'Mover', first: 'Mo', arrive: D, depart: ad(D, 3), type: 'NK', room: r1, rate: 5000, adults: 2 })).id;
  await okOp('roomCond', { rooms: [r1, r3], cond: 'R' }).catch(() => {}); await okOp('checkIn', { id: a, dirtyOk: true });
  await okOp('blockAdd', { room: r2, start: D, end: D, reason: 'test' });
  await okOp('post', { res: a, kind: 'payment', code: card.code, amount: 3000, last4: '1111' });
  await okOp('nightAudit', { date: D });   // night 1 in r1
  const D1 = ad(D, 1); await okOp('blockRemove', { id: core.blocks().find(b => b.room === r2).id }); await okOp('roomMove', { id: a, room: r2 }).catch(async () => okOp('resSave', { ...core.getRes(a), room: r2 }));
  await okOp('nightAudit', { date: D1 });   // night 2 in r2
  const D2 = ad(D, 2), b = (await okOp('resSave', { last: 'Comp', first: 'Cy', arrive: D2, depart: ad(D2, 1), type: 'NK', room: r3, rate: 0, rateManual: true })).id;
  await okOp('checkIn', { id: b, dirtyOk: true }); await okOp('nightAudit', { date: D2 });
  const R = (await call('GET', '/report', null, { query: { name: 'roomsales', from: D, to: D2 } })).json, tb = R.blocks[0], row = no => tb.rows.find(x => x[0] === no);
  assert.equal(R.title, 'Room Sale Statistics');
  assert.equal(row(r1)[2], 1, 'one night sold in the first room'); assert.equal(row(r1)[8], 5000);
  assert.equal(row(r2)[1], 2, 'out of order on the first night: 2 of 3 nights available'); assert.equal(row(r2)[2], 2, 'nights 2 and 3 count under the new room'); assert.equal(row(r2)[7], 4, 'two guests on each night'); assert.equal(row(r2)[4], 100, 'sold both nights it could be sold');
  assert.equal(row(r3)[3], 1, 'a $0.00 night is complimentary'); assert.equal(row(r3)[2], 0);
  assert.equal(row(r1)[11], 3000, 'the payment goes to the room the guest was in that day');
  const S = (await call('GET', '/report', null, { query: { name: 'stats2', from: D, to: D2 } })).json.cols.day, G = tb.foot;
  assert.equal(G[0], 'Grand Total'); assert.equal(G[8], S.roomRev); assert.equal(G[9], S.otherRev); assert.equal(G[10], S.tax); assert.equal(G[11], -S.payments, 'totals match Hotel Statistics');
  assert.ok(Array.isArray(JSON.parse(core.one('SELECT data FROM audits WHERE bdate=?', D).data).oooRooms), 'the night audit now keeps the out-of-order rooms');
});

await t('Reports: the TOP 10 LIST follows the reports the hotel opens most', async () => {
  for (const id of ['roomsales', 'journal', 'journal', 'journal', 'vacant', 'vacant']) assert.equal((await call('POST', '/repuse', { id })).status, 200);
  assert.equal((await call('POST', '/repuse', { id: 'DROP TABLE; --' })).status, 200, 'a bad id is ignored, never an error');
  const st = (await call('GET', '/state')).json;
  assert.deepEqual(st.repTop, ['journal', 'vacant', 'roomsales'], 'most used first');
});

await t('Check Out & Re-Check In: new confirmation number, same rate and guest, ID copied, damages first, deposit moves (or stays), all or nothing', async () => {
  const S0 = (await call('GET', '/state')).json, D = S0.config.bdate, used = new Set(core.activeRes().map(r => r.room)), far = new Date(Date.parse(D) + 9 * 864e5).toISOString().slice(0, 10), rooms = S0.config.rooms.filter(r => r.type === 'NK' && !used.has(r.no) && !core.roomProblem(core.cfg(), r.no, D, far, 0)).map(r => r.no);
  const D2x = new Date(Date.parse(D) + 2 * 864e5).toISOString().slice(0, 10);
  const walk = async (room, last) => (await okOp('walkIn', { last, first: 'Pat', phone: '5550001', vehicle: 'KY 123', depart: D2x, type: 'NK', room, rate: 5100, dirtyOk: true, ok: ['signed', 'steps', 'deposit', 'secHold', 'buffer', 'sameDay', 'minStay'] })).id;
  const a = await walk(rooms[0], 'Recheck'); core.sql.exec("INSERT OR REPLACE INTO pcfiles(res,kind,mime,data,at) VALUES(?,?,?,?,?)", a, 'aiid', 'image/jpeg', 'QUJD', 1); { const r = core.getRes(a); r.aiId = true; core.putRes(r); }
  await okOp('post', { res: a, kind: 'payment', code: 'CA', amount: 10000 });   // a $100 deposit
  const P = await okOp('recheck', { id: a, preview: true }); assert.equal(P.balance, -10000); assert.equal(P.rate, 5100); assert.equal(P.hasId, true);
  const oldConf = core.getRes(a).conf;
  // a room that is not free for the new dates: nothing is left half done
  const blockRes = await okOp('resSave', { last: 'Later', arrive: new Date(Date.parse(D) + 3 * 864e5).toISOString().slice(0, 10), depart: new Date(Date.parse(D) + 5 * 864e5).toISOString().slice(0, 10), type: 'NK', room: rooms[0], oversell: true }).catch(() => null);
  if (blockRes) { const bad = await call('POST', '/op', { op: 'recheck', a: { id: a, nights: 7, damage: '30', move: true } }); assert.notEqual(bad.status, 200); assert.equal(core.getRes(a).status, 'inhouse', 'still in house'); assert.equal(core.balance(a), -10000, 'the damage charge was taken back'); await okOp('cancel', { id: blockRes.id, reason: 'test' }); }
  // damages $30 first, the $70 left moves
  core.setCond([rooms[0]], { cond: 'C' });
  const X = await okOp('recheck', { id: a, nights: 7, damage: '30.00', damageNote: 'broken lamp', move: true });
  const o = core.getRes(a), nu = core.getRes(X.id);
  assert.equal(o.status, 'out'); assert.equal(o.recheckTo, nu.conf); assert.equal(core.balance(a), 0, 'old folio ends at zero');
  assert.notEqual(nu.conf, oldConf, 'a new confirmation number'); assert.equal(nu.status, 'inhouse'); assert.equal(nu.room, rooms[0]); assert.equal(nu.rate, 5100, 'same rate'); assert.equal(nu.last, 'Recheck'); assert.equal(nu.vehicle, 'KY 123'); assert.equal(nu.recheckFrom, oldConf);
  assert.equal(nu.arrive, D); assert.equal(nu.depart, new Date(Date.parse(D) + 7 * 864e5).toISOString().slice(0, 10));
  assert.equal(core.balance(X.id), -7000, 'the $70 that was left is on the new folio');
  assert.ok(core.one("SELECT 1 x FROM pcfiles WHERE res=? AND kind='aiid'", X.id), 'ID photo copied'); assert.equal(nu.aiId, true);
  assert.notEqual(((core.roomState()[rooms[0]] || {}).cond), 'D', 'the room is not marked dirty');
  const tr = core.rows("SELECT res, amount FROM lines WHERE code='TRF'"); assert.equal(tr.reduce((s, l) => s + l.amount, 0), 0, 'the two transfer lines cancel out');
  // money owed and "do not move": refused; credit left on the old folio when not moved
  const b2 = await walk(rooms[1], 'Owes'); await okOp('post', { res: b2, kind: 'charge', code: 'MS', amount: 2000 });
  const no = await call('POST', '/op', { op: 'recheck', a: { id: b2, nights: 1, move: false } }); assert.equal(no.status, 412); assert.equal(core.getRes(b2).status, 'inhouse');
  const Y = await okOp('recheck', { id: b2, nights: 1, move: true }); assert.equal(core.balance(b2), 0); assert.ok(core.balance(Y.id) > 0, 'the amount owed moved to the new folio');
  const b3 = await walk(rooms[2], 'Keeps'); await okOp('post', { res: b3, kind: 'payment', code: 'CA', amount: 5000 });
  const Z = await okOp('recheck', { id: b3, nights: 2, move: false }); assert.equal(core.balance(b3), -5000, 'the credit stays on the old folio'); assert.equal(core.balance(Z.id), 0);
  // Ask Hotel Desk: the same job by typing it; the card's Confirm runs the same op
  const b4 = await walk(rooms[3], 'Asker'); await okOp('post', { res: b4, kind: 'payment', code: 'CA', amount: 8000 });
  const ACT = await import('../../cloud/src/hotel-act.js'), cfg = core.cfg(), meD = { username: 'desk@example.com', role: 'desk' };
  const p1 = ACT.parseLocal('check out and check back in room ' + rooms[3] + ' and transfer the deposit to the new folio', cfg); assert.equal(p1.action, 'recheck'); assert.equal(p1.room, rooms[3]); assert.equal(p1.move, true);
  assert.equal(ACT.parseLocal('re-check in ' + rooms[3] + ' for 7 nights, $30 damage, do not move the deposit', cfg).move, false);
  assert.equal(ACT.parseLocal('recheck ' + rooms[3] + ' for 7 nights', cfg).nights, 7);
  assert.equal(ACT.parseLocal('check out ' + rooms[3], cfg).action, 'check_out', 'a plain check out is still a check out');
  assert.equal(ACT.parseLocal('check in Jones', cfg).action, 'check_in');
  const cd = ACT.card(core, cfg, meD, ACT.parseLocal('check in and check out room ' + rooms[3] + ' and transfer the deposit to the new room for 3 nights', cfg)).card;
  assert.equal(cd.op, 'recheck'); assert.equal(cd.args.nights, 3); assert.equal(cd.args.move, true); assert.ok(cd.lines.some(l => /\$80\.00 credit moves/.test(l)), JSON.stringify(cd.lines));
  const W = await okOp(cd.op, cd.args); assert.equal(core.balance(W.id), -8000); assert.equal(core.getRes(b4).status, 'out');
  assert.equal(ACT.fromAi({ action: 'recheck', room: rooms[2], nights: 2, move: false }, cfg).move, false);
});

await t('Check Out & Re-Check In: an out of order that starts on the check-out day (or later) moves back to the new check-out date; one from before today is still refused; nothing half done', async () => {
  const S0 = (await call('GET', '/state')).json, D = S0.config.bdate, day = k => new Date(Date.parse(D) + k * 864e5).toISOString().slice(0, 10);
  const used = new Set(core.activeRes().map(r => r.room)), free = S0.config.rooms.filter(r => r.type === 'NK' && !used.has(r.no) && !core.roomProblem(core.cfg(), r.no, D, day(80), 0) && !core.blocks().some(b => b.room === r.no)).map(r => r.no);
  assert.ok(free.length >= 3, 'three free rooms for this test');
  const walk = async (room, last, k) => (await okOp('walkIn', { last, first: 'Pat', phone: '5550002', vehicle: 'IN 77', depart: day(k), type: 'NK', room, rate: 5217, dirtyOk: true, ok: ['signed', 'steps', 'deposit', 'secHold', 'buffer', 'sameDay', 'minStay'] })).id;
  const blk = room => core.blocks().filter(b => b.room === room).map(b => [b.start, b.end]);
  // the picture from the hotel: the guest is due out today... here tomorrow, and the room is out of order from that day for two months
  const [r1, r2, r3] = free, a = await walk(r1, 'Follows', 1);
  await okOp('blockAdd', { room: r1, start: day(1), end: day(63), reason: 'ob' }); assert.deepEqual(blk(r1), [[day(1), day(63)]]);
  const P = await okOp('recheck', { id: a, preview: true }); assert.deepEqual(P.blocks, [{ start: day(1), end: day(63), reason: 'ob' }], 'the card is told about the block'); assert.deepEqual(blk(r1), [[day(1), day(63)]], 'the preview moves nothing');
  const X = await okOp('recheck', { id: a, nights: 20, move: true }); const nu = core.getRes(X.id);
  assert.equal(nu.status, 'inhouse'); assert.equal(nu.room, r1); assert.equal(nu.depart, day(20)); assert.equal(X.blockMoved, day(20));
  assert.deepEqual(blk(r1), [[day(20), day(63)]], 'the out of order now starts on the new check-out date and still ends the same day');
  assert.ok(nu.history.some(h => /Out of order on room .* moved to start/.test(h.what)), 'written on the stay');
  assert.match(core.roomProblem(core.cfg(), r1, day(20), day(22), 0), /out of order/, 'the room is still not for sale after the stay');
  // again, this time past the end of the block: it is never removed, it becomes that one day
  const X2 = await okOp('recheck', { id: X.id, nights: 70, move: true }); assert.equal(core.getRes(X2.id).depart, day(70)); assert.deepEqual(blk(r1), [[day(70), day(70)]]);
  // a plain extension already followed the guest (Dec 11): still does
  const b = await walk(r2, 'Extends', 2); await okOp('blockAdd', { room: r2, start: day(2), end: day(30), reason: 'paint' });
  const rb = core.getRes(b); await okOp('resSave', { ...rb, depart: day(6) }); assert.equal(core.getRes(b).depart, day(6)); assert.deepEqual(blk(r2), [[day(6), day(30)]]);
  // a later block that is not in the way stays where it is
  await okOp('recheck', { id: b, nights: 3, move: true }); assert.deepEqual(blk(r2), [[day(3), day(30)]], 'a shorter new stay: the block moves up to the new check-out date, the room is never open in between');
  // all or nothing: the new stay runs into another guest's reservation, so it is refused and the block is exactly where it was
  const c3 = await walk(r3, 'Refused', 1); await okOp('blockAdd', { room: r3, start: day(1), end: day(4), reason: 'leak' });
  await okOp('resSave', { last: 'Later', arrive: day(6), depart: day(8), type: 'NK', room: r3 });
  const bad = await call('POST', '/op', { op: 'recheck', a: { id: c3, nights: 9, move: true } }); assert.equal(bad.status, 409); assert.match(bad.json.error, /taken by Later/);
  assert.equal(core.getRes(c3).status, 'inhouse'); assert.equal(core.getRes(c3).depart, day(1)); assert.deepEqual(blk(r3), [[day(1), day(4)]], 'the block is back exactly where it was');
  // a block that started BEFORE today is a room that is out of order now: never pushed
  core.sql.exec('UPDATE blocks SET start=? WHERE room=?', day(-1), r3);
  const P3 = await okOp('recheck', { id: c3, preview: true }); assert.deepEqual(P3.blocks, []);
  const bad2 = await call('POST', '/op', { op: 'recheck', a: { id: c3, nights: 2, move: true } }); assert.equal(bad2.status, 409); assert.match(bad2.json.error, /out of order/); assert.deepEqual(blk(r3), [[day(-1), day(4)]]);
});

console.log('\ncharge: ' + n + ' passed'); export const count = n;
