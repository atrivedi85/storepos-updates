// Hotel Desk reports, part 2: housekeeping and maintenance, guests and marketing, controls, compliance and tax (the US tax reports).
import * as K from './hotel-repkit.js';
import * as RW from './hotel-rulesrun.js';
const { addDays, nightsBetween, table, kv, cards, note, doc, pct, per, gname, sum } = K;
const DATES = [{ k: 'from', t: 'date', l: '*Start Date:' }, { k: 'to', t: 'date', l: 'End Date:' }];

/* ---------- housekeeping ---------- */
// Each time a room goes Dirty and then Clean / Ready (the log keeps who changed it and when). Pairs them up.
export function turnEvents(core, from, to) {
  const out = [], st = {};
  for (const x of core.rows('SELECT * FROM hklog WHERE bdate>=? AND bdate<=? ORDER BY id', addDays(from, -4), to)) {
    const s = st[x.room];
    if (x.to_c === 'D') { if (!s) st[x.room] = { at: x.at, orig: x.at, clean: false }; else { s.at = x.at; s.clean = false; } }   // a room sent back dirty starts a new clean
    else if ((x.to_c === 'C' || x.to_c === 'R') && s) {
      if (!s.clean) { s.clean = true; if (x.bdate >= from) out.push({ kind: 'clean', room: x.room, mins: Math.max(0, Math.round((x.at - s.at) / 6e4)), user: x.user, bdate: x.bdate, at: x.at }); }
      if (x.to_c === 'R') { if (x.bdate >= from) out.push({ kind: 'ready', room: x.room, mins: Math.max(0, Math.round((x.at - s.orig) / 6e4)), user: x.user, bdate: x.bdate, at: x.at }); delete st[x.room]; }
    }
  }
  return out;
}
export const turns = (core, from, to) => turnEvents(core, from, to).filter(x => x.kind === 'clean');
const woIn = (core, from, to) => core.rows('SELECT * FROM work_orders WHERE created_bdate>=? AND created_bdate<=? ORDER BY id LIMIT 5000', from, to).map(x => core.woRow(x));
function hkProd(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -7) }), ev = turns(core, from, to), by = {}, days = {};
  for (const x of ev) { const o = by[x.user] = by[x.user] || { user: x.user, n: 0, mins: [], tasks: 0, late: 0 }; o.n++; o.mins.push(x.mins); const d = days[x.bdate] = days[x.bdate] || { n: 0, m: 0 }; d.n++; d.m += x.mins; }
  const wos = woIn(core, from, to).filter(w => w.status === 'done' && w.doneBy); for (const w of wos) { const o = by[w.doneBy] = by[w.doneBy] || { user: w.doneBy, n: 0, mins: [], tasks: 0, late: 0 }; o.tasks++; if (w.late) o.late++; }
  const open = core.rows("SELECT * FROM work_orders WHERE status='open' AND due_at>0 AND due_at<? AND created_bdate<=?", core.clock(), to).length, L = Object.values(by).sort((a, b) => b.n - a.n), dd = Object.keys(days).sort(), nd = nightsBetween(from, to) + 1;
  return doc('Housekeeping Productivity', from + ' to ' + to, [
    table('By person', ['Person', ['Rooms cleaned', 'n'], ['Rooms per day', 'n'], ['Average minutes dirty to clean', 'n'], ['Fastest', 'n'], ['Slowest', 'n'], ['Tasks closed', 'n'], ['Closed late', 'n']], L.map(x => [x.user, x.n, Math.round(x.n / nd * 10) / 10, x.mins.length ? Math.round(sum(x.mins) / x.mins.length) : '', x.mins.length ? Math.min(...x.mins) : '', x.mins.length ? Math.max(...x.mins) : '', x.tasks, x.late]), ['Total', sum(L, x => x.n), '', ev.length ? Math.round(sum(ev, x => x.mins) / ev.length) : '', '', '', sum(L, x => x.tasks), sum(L, x => x.late)]),
    table('By day', [['Date', 'd'], ['Rooms cleaned', 'n'], ['Average minutes', 'n']], dd.map(d => [d, days[d].n, Math.round(days[d].m / days[d].n)])),
    kv('Open now', [['Tasks past their deadline and still open', open, 'n']]),
    note('"Minutes dirty to clean" is the time from a room being marked Dirty (check-out or the night audit) to it being marked Clean or Ready, so it includes waiting time, not only cleaning. It is recorded from the day this report was added.')]);
}
function inspect(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) }), H = RW.hkStats(core, c, { from, to }), rows = core.rows("SELECT * FROM hklog WHERE bdate>=? AND bdate<=? AND kind IN ('pass','fail')", from, to), bt = {};
  for (const x of rows) { const t = K.typeOfRoom(core.cfg(), x.room) || '?', o = bt[t] = bt[t] || { p: 0, f: 0 }; if (x.kind === 'pass') o.p++; else o.f++; }
  const rd = turnEvents(core, from, to).filter(x => x.kind === 'ready'), rt = {}; for (const x of rd) { const t = K.typeOfRoom(core.cfg(), x.room) || '?', o = rt[t] = rt[t] || { n: 0, m: 0 }; o.n++; o.m += x.mins; }
  return doc('Inspection Pass Rate and Turn Time', from + ' to ' + to, [
    note('Rooms are now just Clean or Dirty, so there are no new passes or failures to count. Any older inspection data from before the change still shows below.'),
    cards([['Pass rate', H.passRate == null ? '' : H.passRate, '%'], ['Passed', H.pass, 'n'], ['Failed (sent back)', H.fail, 'n'], ['Average check-out to ready (minutes)', rd.length ? Math.round(sum(rd, x => x.mins) / rd.length) : '', 'n']]),
    table('By inspector', ['Inspector', ['Passed', 'n'], ['Failed', 'n'], ['Pass rate %', '%']], H.people.map(x => [x.user, x.pass, x.fail, pct(x.pass, x.pass + x.fail)])),
    table('By room type', ['Type', ['Passed', 'n'], ['Failed', 'n'], ['Pass rate %', '%'], ['Rooms made ready', 'n'], ['Average minutes check-out to ready', 'n']], Object.keys(Object.assign({}, bt, rt)).sort().map(t => [t, (bt[t] || {}).p || 0, (bt[t] || {}).f || 0, pct((bt[t] || {}).p || 0, ((bt[t] || {}).p || 0) + ((bt[t] || {}).f || 0)), (rt[t] || {}).n || 0, rt[t] ? Math.round(rt[t].m / rt[t].n) : ''])),
    note('From when inspections were used: a "pass" was a cleaned room a supervisor approved; a "fail" was one sent back to Dirty.')]);
}
function roomCases(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) }), H = RW.hkStats(core, c, { from, to }), st = core.roomState(), inh = new Set(core.activeRes().filter(r => r.status === 'inhouse').map(r => r.room));
  const rows = core.rows("SELECT * FROM hklog WHERE bdate>=? AND bdate<=? AND kind='case' ORDER BY id DESC", from, to).map(x => [x.bdate, x.at, x.room, x.to_c === 'in' ? 'A guest was checked in to a room that was still dirty' : 'The desk showed the room Ready but housekeeping found it dirty', x.user]);
  const now = []; for (const r of core.activeRes().filter(r => r.status === 'reserved' && r.arrive <= c.bdate && r.room)) if (((st[r.room] || {}).cond || 'R') === 'D' && !inh.has(r.room)) now.push([r.room, 'Arriving today: ' + gname(r), 'Still dirty']);
  for (const rm of core.cfg().rooms) { const s = st[rm.no] || {}; if (!inh.has(rm.no) && s.cond === 'D' && s.dirtyAt && core.clock() - s.dirtyAt > 864e5) now.push([rm.no, 'Vacant and dirty for ' + Math.floor((core.clock() - s.dirtyAt) / 36e5) + ' hours', 'Dirty']); }
  return doc('Room Status Cases', from + ' to ' + to, [c.rules.hkrules.caseOn ? null : note('Case tracking is off (Setup > Housekeeping Rules). Cases are recorded only while it is on.'), table('Where the desk and housekeeping disagreed', [['Date', 'd'], ['Time', 'dt'], 'Room', 'What happened', 'Recorded by'], rows, ['Total (' + rows.length + ')', '', '', '', '']), table('Needs attention now', ['Room', 'Problem', 'Condition'], now)]);
}
function lostFound(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -90), max: 800 }), kind = q.kind || '', status = q.status || '';
  const L = core.rows('SELECT id, data FROM lostfound').map(x => ({ id: x.id, ...JSON.parse(x.data) })).filter(x => x.foundOn >= from && x.foundOn <= to && (!kind || x.kind === kind) && (!status || x.status === status)).sort((a, b) => b.foundOn.localeCompare(a.foundOn) || b.id - a.id);
  return doc('Lost and Found Log', from + ' to ' + to, [table('Items', ['#', [ 'Date', 'd'], 'Kind', 'Item', 'Room', 'Found by', 'Condition', 'Status', 'Guest', 'Where kept', ['Returned', 'd'], 'Notes'], L.map(x => [x.id, x.foundOn, { found: 'Found', missing: 'Reported missing', damaged: 'Damaged' }[x.kind] || x.kind, x.item, x.room || '', x.foundBy || '', x.cond || '', { held: 'Held', claimed: 'Claimed', returned: 'Returned', shipped: 'Shipped', discarded: 'Discarded' }[x.status] || x.status, x.guest || '', x.location || '', x.returnedOn || '', x.notes || '']), ['Total (' + L.length + ')', '', '', '', '', '', '', '', '', '', '', '']), kv('Counts', [['Still held', L.filter(x => x.status === 'held').length, 'n'], ['Returned or shipped', L.filter(x => ['returned', 'shipped'].includes(x.status)).length, 'n'], ['Reported missing or damaged', L.filter(x => x.kind !== 'found').length, 'n']])]);
}
function sla(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) }), L = woIn(core, from, to), clock = core.clock(), g = {};
  for (const w of L) { const k = (w.kind === 'request' ? 'Guest request' : 'Maintenance task') + ' / ' + w.prio, o = g[k] = g[k] || { k, n: 0, done: 0, ok: 0, late: 0, mins: [], over: 0 }; o.n++; if (w.status === 'done') { o.done++; if (w.dueAt && w.doneAt > w.dueAt) o.late++; else o.ok++; if (w.doneAt && w.createdAt) o.mins.push(Math.round((w.doneAt - w.createdAt) / 6e4)); } else if (w.dueAt && w.dueAt < clock) o.over++; }
  const G = Object.values(g).sort((a, b) => a.k.localeCompare(b.k)), late = L.filter(w => (w.status === 'done' ? w.dueAt && w.doneAt > w.dueAt : w.dueAt && w.dueAt < clock));
  return doc('Service Tickets and SLA', from + ' to ' + to, [table('Against the deadlines in Setup', ['Kind / priority', ['Opened', 'n'], ['Done', 'n'], ['Done on time', 'n'], ['Done late', 'n'], ['Late %', '%'], ['Average minutes to finish', 'n'], ['Open and overdue now', 'n']], G.map(x => [x.k, x.n, x.done, x.ok, x.late, pct(x.late + x.over, x.n), x.mins.length ? Math.round(sum(x.mins) / x.mins.length) : '', x.over]), ['Total', sum(G, x => x.n), sum(G, x => x.done), sum(G, x => x.ok), sum(G, x => x.late), pct(sum(G, x => x.late + x.over), sum(G, x => x.n)), '', sum(G, x => x.over)]),
    table('Late or overdue', ['Room', 'Kind', 'Priority', 'Reason', ['Opened', 'dt'], ['Deadline', 'dt'], ['Finished', 'dt'], 'Opened by'], late.map(w => [w.room, w.kind === 'request' ? 'Guest request' : 'Maintenance task', w.prio, w.reason, w.createdAt, w.dueAt, w.doneAt || 0, w.createdBy]))]);
}

/* ---------- guests and marketing ---------- */
function guestJourney(core, c, q) {
  const s = K.clip(q.q, 60); if (s.length < 2) return doc('Guest Journey', '', [note('Type a name, phone number, e-mail or conf. # on the options page.')]);
  const up = s.toUpperCase(), dg = s.replace(/\D/g, ''), list = (dg.length >= 3 ? core.rows('SELECT data FROM res WHERE name LIKE ? OR data LIKE ? OR data LIKE ? ORDER BY arrive DESC LIMIT 300', '%' + up + '%', '%"conf":"' + dg + '%', '%' + dg + '%') : core.rows('SELECT data FROM res WHERE name LIKE ? OR data LIKE ? ORDER BY arrive DESC LIMIT 300', '%' + up + '%', '%' + s.replace(/[%_"\\]/g, '') + '%')).map(x => JSON.parse(x.data)), bal = id => core.balance(id);
  const rows = list.map(r => ({ r, rev: K.roomValue(core, r), b: bal(r.id) })), done = rows.filter(x => ['out', 'inhouse'].includes(x.r.status));
  return doc('Guest Journey', 'Search: ' + s, [cards([['Stays found', rows.length, 'n'], ['Completed or in house', done.length, 'n'], ['Nights', sum(done, x => nightsBetween(x.r.arrive, x.r.depart)), 'n'], ['Room revenue', sum(done, x => x.rev), '$']]),
    table('Every stay, newest first', ['Conf. #', 'Guest', ['Arrive', 'd'], ['Depart', 'd'], ['Nights', 'n'], 'Room', 'Type', 'Status', 'Source', 'Company', ['Room revenue', '$'], ['Balance', '$'], 'Phone'], rows.map(x => [x.r.conf, gname(x.r), x.r.arrive, x.r.depart, nightsBetween(x.r.arrive, x.r.depart), x.r.room || '', x.r.type, { reserved: 'Reserved', inhouse: 'In house', out: 'Checked out', cancelled: 'Cancelled', noshow: 'No show' }[x.r.status], x.r.source || '', x.r.company || '', x.rev, x.b, x.r.phone || '']))]);
}
function preArrival(core, c, q) {
  const days = [1, 3, 7].includes(+q.days) ? +q.days : 3, to = addDays(c.bdate, days), K2 = c.rules.checkin.steps || [], yn = v => v ? 'Yes' : 'No';
  const rows = core.activeRes().filter(r => r.status === 'reserved' && r.arrive >= c.bdate && r.arrive <= to).sort((a, b) => a.arrive.localeCompare(b.arrive) || (a.last > b.last ? 1 : -1)).map(r => {
    const have = { id: !!r.guestId, payment: !!(r.cardLast4 || ['Cash', 'Check', 'Direct bill'].includes(r.payType) || r.guarantee === 'Direct bill' || r.guarantee === 'Cash deposit' || core.balance(r.id) < 0), phone: !!r.phone, email: !!r.email, vehicle: !!r.vehicle }, need = K2.filter(k => k !== 'signature'), miss = need.filter(k => !have[k]), due = RW.depositDue(core, c, r), paid = RW.paidSoFar(core, r);
    return [r.arrive, r.conf, gname(r), r.type, r.room || '', yn(have.phone), yn(have.email), yn(have.id), yn(have.payment), yn(have.vehicle), due > 0 ? Math.max(0, due - paid) : 0, miss.length || (due > 0 && paid < due) ? 'Not ready: ' + miss.concat(due > 0 && paid < due ? ['deposit'] : []).join(', ') : 'Ready', r.requests || ''];
  });
  return doc('Pre-Arrival Readiness', 'Arriving ' + c.bdate + ' to ' + to, [table('Arrivals and what is on file', [['Arrives', 'd'], 'Conf. #', 'Guest', 'Type', 'Room', 'Phone', 'E-mail', 'ID', 'Payment', 'Vehicle', ['Deposit still due', '$'], 'Ready', 'Requests'], rows, ['Total (' + rows.length + ')', '', '', '', '', '', '', '', '', '', sum(rows, x => x[10]), rows.filter(x => x[11] === 'Ready').length + ' ready', '']), note('"Ready" means everything the check-in steps in Setup ask for (other than the signature, taken at the desk) is on file and any deposit is paid.')]);
}
function repeatNoShow(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -90), defTo: c.bdate, max: 400 }), R0 = K.resOf(core, 'arrive>=? AND arrive<=?', from, to).filter(r => r.status !== 'cancelled'), total = R0.length, ns = R0.filter(r => r.status === 'noshow').length, avg = pct(ns, total), out = [];
  for (const [by, label] of [['mix', 'Business source'], ['company', 'Company'], ['agent', 'Travel agent']]) {
    const g = {}; for (const r of R0) { const k = K.bizSource(r, by), o = g[k] = g[k] || { k, n: 0, ns: 0 }; o.n++; if (r.status === 'noshow') o.ns++; }
    out.push(table(label, [label, ['Bookings', 'n'], ['No shows', 'n'], ['No-show rate %', '%'], 'Flag'], Object.values(g).filter(x => x.ns > 0).sort((a, b) => b.ns - a.ns).map(x => [x.k, x.n, x.ns, pct(x.ns, x.n), x.ns >= 3 && pct(x.ns, x.n) >= Math.max(20, avg * 2) ? 'Check this one' : ''])));
  }
  return doc('Repeat No-Show Source Check', from + ' to ' + to, [cards([['Bookings (not cancelled)', total, 'n'], ['No shows', ns, 'n'], ['Hotel no-show rate', avg, '%']])].concat(out, [note('A source is flagged when it has 3 or more no shows and a no-show rate of at least 20% and twice the hotel\'s own rate.')]));
}
export function unusual(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -7) }), days = nightsBetween(from, to) + 1, hf = addDays(from, -90), out = [];
  const cnt = (a, b) => { const o = {}; for (const x of K.voidRows(core, c, a, b)) if (x.kind !== 'Refund' && x.kind !== 'Cash paid out') { const u = o[x.user] = o[x.user] || { n: 0, rows: [] }; u.n++; u.rows.push(x); } return o; }, now = cnt(from, to), hist = cnt(hf, addDays(from, -1)), flags = [];
  for (const [u, v] of Object.entries(now)) { const usual = (hist[u] ? hist[u].n : 0) / 90 * days; if (v.n >= 3 && v.n > 3 * usual) flags.push([u, 'Voids and adjustments', v.n, Math.round(usual * 10) / 10, 'This person did ' + v.n + ' voids or adjustments; their usual for ' + days + ' days is about ' + (Math.round(usual * 10) / 10) + '.']); }
  const sh = core.rows('SELECT user, data FROM shifts WHERE close_at IS NOT NULL ORDER BY id DESC LIMIT 400').map(x => ({ user: x.user, ...JSON.parse(x.data) })), mine = sh.filter(x => x.bdate >= from && x.bdate <= to), oth = sh.filter(x => x.bdate < from), avg = oth.length ? sum(oth, x => Math.abs(x.overShort || 0)) / oth.length : 0;
  for (const x of mine) if (Math.abs(x.overShort || 0) >= 2000 && Math.abs(x.overShort) > 3 * avg) flags.push([x.user, 'Cash drawer', K.usd(x.overShort), K.usd(Math.round(avg)), 'Drawer closed on ' + x.bdate + ' was ' + (x.overShort < 0 ? 'short ' : 'over ') + K.usd(Math.abs(x.overShort)) + '; the usual is about ' + K.usd(Math.round(avg)) + '.']);
  const rates = []; for (const l of core.rows("SELECT l.bdate, l.amount, l.res, l.user FROM lines l WHERE l.code='RM' AND l.par='' AND l.voided IS NOT 1 AND l.amount>0 AND substr(l.comment,1,5)<>'VOID:' AND l.bdate>=? AND l.bdate<=? LIMIT 40000", from, to)) { const r = core.getRes(l.res), std = core.rateFor(c, r.type, l.bdate, nightsBetween(r.arrive, r.depart), nightsBetween(r.arrive, l.bdate)); if (std > 0 && (l.amount < std * 0.5 || l.amount > std * 2)) rates.push([l.bdate, r.room, gname(r), r.conf, std, l.amount, l.amount < std ? 'Under half the standard rate' : 'Over double the standard rate']); }
  const ns = repeatNoShow(core, c, { from: hf, to: from });
  return doc('Unusual Activity', from + ' to ' + to + ', compared with the hotel\'s own last 90 days', [table('People and drawers out of the ordinary', ['Who', 'What', 'This period', 'Usual', 'Why it is flagged'], flags), table('Room rates far from the standard rate', [['Night', 'd'], 'Room', 'Guest', 'Conf. #', ['Standard', '$'], ['Charged', '$'], 'Why'], rates), table('Voids and adjustments behind the first list', [['Date', 'd'], 'What', 'Room', ['Amount', '$'], 'Done by', 'Approved by', 'Reason'], Object.keys(now).filter(u => flags.some(f => f[0] === u && f[1] === 'Voids and adjustments')).flatMap(u => now[u].rows.map(x => [x.bdate, x.kind, x.room || '', x.amount, x.user, x.appr || '', x.rsn || '']))), ns ? ns.blocks.filter(b => b.type === 'table').slice(0, 1).map(b => ({ ...b, heading: 'No shows by source over the 90 days before (see Repeat No-Show Source Check)' }))[0] : null, note('Nothing here is proof of anything wrong. It lists what is far from the hotel\'s own usual so a manager can look.')]);
}
export function reasonReport(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) }), cat = { 'Void': 'void', 'Payment reversal': 'reversal', 'Adjustment / allowance': 'adjust', 'Refund': 'refund', 'Cash paid out': 'paidOut' }, lists = c.rules.reasons, g = {};
  for (const x of K.voidRows(core, c, from, to)) { const k = x.kind + '|' + (x.rsn || '(no reason picked)'), o = g[k] = g[k] || { kind: x.kind, reason: x.rsn || '(no reason picked)', n: 0, amt: 0 }; o.n++; o.amt += x.amount; }
  const L = Object.values(g).sort((a, b) => a.kind.localeCompare(b.kind) || b.n - a.n);
  return doc('Reason-Coded Voids and Refunds', from + ' to ' + to, [table('By reason', ['What', 'Reason', ['Count', 'n'], ['Total', '$'], 'Needs a manager'], L.map(x => [x.kind, x.reason, x.n, x.amt, ((lists[cat[x.kind]] || []).find(r => r.name === x.reason) || {}).sup ? 'Yes' : '']), ['Total', '', sum(L, x => x.n), sum(L, x => x.amt), ''])]);
}

/* ---------- controls and compliance ---------- */
export function noteSignin(core, me) {
  if (!me || !me.email || me.master) return;
  if (me.lastLogin) core.sql.exec("INSERT OR IGNORE INTO signins(at,user,kind,n) VALUES(?,?,'in',0)", me.lastLogin, me.name || me.email);
  if (me.priorFails > 0 && me.priorFailAt) core.sql.exec("INSERT OR IGNORE INTO signins(at,user,kind,n) VALUES(?,?,'fail',?)", me.priorFailAt, me.name || me.email, me.priorFails);
}
function activityLog(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -7) }), show = q.show || 'all', who = K.clip(q.user, 60), tz = core.hotelTz, inR = at => { const d = K.localDate(at, tz); return d >= from && d <= to; }, mine = u => !who || String(u).toLowerCase().includes(who.toLowerCase()), blocks = [];
  if (show === 'all' || show === 'settings') { const L = core.rows('SELECT * FROM setlog WHERE bdate>=? AND bdate<=? ORDER BY id DESC LIMIT 3000', from, to).filter(x => mine(x.user)); blocks.push(table('Setting changes: who changed what, from what to what', [['When', 'dt'], 'Who', 'Role', 'Area', 'Setting', 'Was', 'Now'], L.map(x => [x.at, x.user, x.role, x.area, x.key, x.old, x.new]))); }
  if (show === 'all' || show === 'actions') { const L = core.rows('SELECT * FROM log WHERE at>=? AND at<? ORDER BY id DESC LIMIT 6000', Date.parse(from + 'T00:00:00Z') - 864e5, Date.parse(to + 'T00:00:00Z') + 2 * 864e5).filter(x => inR(x.at) && mine(x.user) && !/^print folio/.test(x.line)); blocks.push(table('Desk actions (check-ins, payments, voids, audits and so on)', [['When', 'dt'], 'Who', 'What'], L.slice(0, 3000).map(x => [x.at, x.user, x.line]))); }
  if (show === 'all' || show === 'signins') { const L = core.rows('SELECT * FROM signins ORDER BY at DESC LIMIT 3000').filter(x => inR(x.at) && mine(x.user)); blocks.push(table('Staff sign-ins and failed tries', [['When', 'dt'], 'Who', 'What'], L.map(x => [x.at, x.user, x.kind === 'in' ? 'Signed in' : x.n + ' wrong password ' + (x.n === 1 ? 'try' : 'tries') + ' before the next sign-in']), null, 'A sign-in appears here after that person opens the desk. Failed tries are shown with the sign-in that followed them.')); }
  return doc('Activity Log', from + ' to ' + to, blocks);
}
function reprintLog(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) }), tz = core.hotelTz, L = core.rows("SELECT * FROM log WHERE line LIKE 'print folio%' AND at>=? AND at<? ORDER BY id DESC LIMIT 4000", Date.parse(from + 'T00:00:00Z') - 864e5, Date.parse(to + 'T00:00:00Z') + 2 * 864e5).filter(x => { const d = K.localDate(x.at, tz); return d >= from && d <= to; });
  const conf = {}; for (const x of L) { const m = /print folio (\S+)/.exec(x.line); if (m && !conf[m[1]]) { const r = core.one('SELECT data FROM res WHERE json_extract(data,\'$.conf\')=?', m[1]); conf[m[1]] = r ? JSON.parse(r.data) : null; } }
  return doc('Folio Reprint Log', from + ' to ' + to, [table('Every time a folio was printed', [['When', 'dt'], 'Who', 'Conf. #', 'Guest', 'Room'], L.map(x => { const m = /print folio (\S+)/.exec(x.line), r = m && conf[m[1]]; return [x.at, x.user, m ? m[1] : '', r ? gname(r) : '', r ? r.room || '' : '']; }), ['Total (' + L.length + ')', '', '', '', '']), note('The log starts the day this report was added. Printing from the folio window is recorded.')]);
}
function retention(core, c, q) {
  const P = c.rules.privacy, months = Number(q.months) > 0 ? Number(q.months) : (P.eraseMonths || 36), d = new Date(Date.parse(c.bdate + 'T00:00:00Z')); d.setUTCMonth(d.getUTCMonth() - months); const cut = d.toISOString().slice(0, 10);
  const old = K.resOf(core, "status IN ('out','cancelled','noshow') AND depart<=? ORDER BY depart LIMIT 3000", cut).filter(r => !r.erased), ids = core.rows("SELECT data FROM res WHERE status='out' AND data LIKE '%\"guestId\":\"_%' LIMIT 4000").map(x => JSON.parse(x.data)).filter(r => r.guestId && !r.erased);
  const idDue = P.idKeep === 'discard' ? ids : P.idKeep === 'days' ? ids.filter(r => nightsBetween(r.depart, c.bdate) > P.idDays) : [];
  return doc('Guest Data Retention', 'Stays that ended on or before ' + cut + ' (older than ' + months + ' months)', [kv('What the hotel has set', [['Erase guest details after (months)', P.eraseMonths || 'Never', 't'], ['Guest ID', { keep: 'Keep on file', discard: 'Remove at check-out', days: 'Remove ' + P.idDays + ' days after check-out' }[P.idKeep] || P.idKeep, 't'], ['Stays holding guest details past this age', old.length, 'n'], ['Guest IDs still on file for checked-out stays', ids.length, 'n'], ['IDs past the hotel\'s own ID rule', idDue.length, 'n']]),
    table('Stays still holding guest details', ['Conf. #', 'Guest', ['Left', 'd'], 'Status', 'Phone', 'E-mail', 'ID on file'], old.slice(0, 1500).map(r => [r.conf, gname(r), r.depart, r.status, r.phone || '', r.email || '', r.guestId ? 'Yes' : '']), ['Total shown (' + Math.min(old.length, 1500) + ' of ' + old.length + ')', '', '', '', '', '', '']),
    table('Checked-out stays that still have an ID stored', ['Conf. #', 'Guest', ['Left', 'd'], 'Past the ID rule'], ids.slice(0, 500).map(r => [r.conf, gname(r), r.depart, idDue.includes(r) ? 'Yes' : ''])), note('The timer erases names, contact details and IDs by the months and ID rule set in Setup > Privacy and Data. The money lines and dates stay for the books.')]);
}

/* ---------- US tax ---------- */
// Goes through every charge line (room and other) with the tax lines that were posted right after it, so we know what was taxed and what was not.
function scanTax(core, c, from, to, cb) {
  const kinds = core.kindOf(c), T = {}; for (const t of c.taxes) T[t.code] = t;
  const rows = core.rows('SELECT id, res, bdate, code, amount, par FROM lines WHERE bdate>=? AND bdate<=? ORDER BY id', from, to);
  for (let i = 0; i < rows.length; i++) {
    const l = rows[i]; if (l.par) continue; const k = kinds[l.code]; if (k !== 'ROOM' && k !== 'MISC') continue;
    const cfg = c.codes.find(x => x.code === l.code), got = {}; for (let j = i + 1; j < rows.length && rows[j].par === l.code && rows[j].res === l.res && rows[j].bdate === l.bdate; j++) got[rows[j].code] = (got[rows[j].code] || 0) + rows[j].amount;
    const per = {}; for (const tc of (cfg && cfg.tax) || []) { const t = T[tc]; if (!t) continue; const has = got[tc] != null, would = Math.round(Math.abs(l.amount) * t.pct / 100); per[tc] = { taxed: has || !(would > 0), tax: got[tc] || 0 }; }
    cb({ l, kind: k, per, T });
  }
}
function exemptReason(core, c, r, bdate, taxCode) {
  if (r.taxExempt) return ['Marked tax-exempt on the reservation', r.exemptCert || ''];
  if (r.companyId) { const co = core.company(r.companyId); if (co && co.taxExempt && co.exemptCert) return ['Company: ' + co.name, co.exemptCert]; }
  const night = Math.max(1, nightsBetween(r.arrive, bdate) + 1);
  for (const e of c.rules.taxrules.exemptions) { if (e.guestType !== 'any' && e.guestType !== r.guestType) continue; if (night <= e.afterNights) continue; if (e.cert && !r.exemptCert) continue; if (e.taxes.length && !e.taxes.includes(taxCode)) continue; return [e.name, r.exemptCert || '']; }
  return ['Not recorded (it was exempt when charged)', ''];
}
function usTax(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: c.bdate.slice(0, 8) + '01', max: 400 }), by = {}, ex = {}, sum2 = { room: 0, roomEx: 0, roomTax: 0, other: 0, otherEx: 0, otherTax: 0 }, T = {}; for (const t of c.taxes) T[t.code] = t;
  scanTax(core, c, from, to, ({ l, kind, per }) => {
    const codes = Object.keys(per), pos = codes.filter(t => T[t].pct > 0), exT = pos.filter(t => !per[t].taxed), allEx = pos.length > 0 && exT.length === pos.length, g = kind === 'ROOM' ? 'room' : 'other';
    sum2[g] += l.amount; if (allEx) sum2[g + 'Ex'] += l.amount; else if (pos.length) sum2[g + 'Tax'] += l.amount;
    for (const tc of codes) { const o = by[tc] = by[tc] || { base: 0, exempt: 0, coll: 0 }; if (per[tc].taxed) { o.base += l.amount; o.coll += per[tc].tax; } else o.exempt += l.amount; }
    if (exT.length) (ex[l.res] = ex[l.res] || []).push({ bdate: l.bdate, amt: l.amount, allEx, exT });
  });
  const auth = {}; for (const t of c.taxes) { const j = t.jur || '(no authority set)', o = by[t.code] || { base: 0, exempt: 0, coll: 0 }; (auth[j] = auth[j] || []).push({ t, ...o, due: Math.round(o.base * t.pct / 100) }); }
  const taxRows = []; let tc2 = 0, td = 0; for (const [j, L] of Object.entries(auth).sort()) { for (const x of L) taxRows.push([j, x.t.name + ' (' + x.t.code + ')', x.t.pct, x.base, x.exempt, x.due, x.coll, x.coll - x.due]); tc2 += sum(L, x => x.coll); td += sum(L, x => x.due); }
  const ids = Object.keys(ex).map(Number), res = {}; for (let i = 0; i < ids.length; i += 90) for (const x of core.rows('SELECT id, data FROM res WHERE id IN (' + ids.slice(i, i + 90).map(() => '?').join(',') + ')', ...ids.slice(i, i + 90))) res[x.id] = JSON.parse(x.data);
  const stays = {}, why = {};
  for (const id of ids) { const r = res[id]; if (!r) continue; for (const x of ex[id]) { const [reason, cert] = exemptReason(core, c, r, x.bdate, x.exT[0]), o = stays[id + '|' + reason] = stays[id + '|' + reason] || { r, reason, cert, amt: 0, nights: 0, tax: 0 }; if (x.allEx) o.amt += x.amt; o.nights++; o.tax += sum(x.exT, t => Math.round(x.amt * T[t].pct / 100)); } }
  const S = Object.values(stays); for (const o of S) { const w = why[o.reason + '|' + o.cert] = why[o.reason + '|' + o.cert] || { reason: o.reason, cert: o.cert, stays: 0, nights: 0, amt: 0, tax: 0 }; w.stays++; w.nights += o.nights; w.amt += o.amt; w.tax += o.tax; }
  const W = Object.values(why).sort((a, b) => b.amt - a.amt), none = (a, b, c2) => a - b - c2;
  return doc('US Tax Report', from + ' to ' + to, [
    cards([['Room revenue (before tax)', sum2.room, '$'], ['Taxable room revenue', sum2.roomTax, '$'], ['Exempt room revenue', sum2.roomEx, '$'], ['Tax collected', tc2, '$']]),
    table('Taxable and exempt sales', ['', ['Taxable', '$'], ['Exempt', '$'], ['No tax set on the code', '$'], ['Total', '$']], [['Room revenue', sum2.roomTax, sum2.roomEx, none(sum2.room, sum2.roomTax, sum2.roomEx), sum2.room], ['Other revenue', sum2.otherTax, sum2.otherEx, none(sum2.other, sum2.otherTax, sum2.otherEx), sum2.other]], ['Total', sum2.roomTax + sum2.otherTax, sum2.roomEx + sum2.otherEx, none(sum2.room, sum2.roomTax, sum2.roomEx) + none(sum2.other, sum2.otherTax, sum2.otherEx), sum2.room + sum2.other]),
    table('Tax by authority', ['Tax authority', 'Tax', ['Rate %', '%'], ['Taxable sales', '$'], ['Exempt sales', '$'], ['Tax due on taxable sales', '$'], ['Tax collected', '$'], ['Over / (short)', '$']], taxRows, ['Total', '', '', '', '', td, tc2, tc2 - td]),
    table('Exempt stays by reason and certificate', ['Reason', 'Certificate #', ['Stays', 'n'], ['Exempt charges', 'n'], ['Exempt sales', '$'], ['Tax not charged', '$']], W.map(x => [x.reason, x.cert, x.stays, x.nights, x.amt, x.tax]), ['Total', '', sum(W, x => x.stays), sum(W, x => x.nights), sum(W, x => x.amt), sum(W, x => x.tax)]),
    table('Every exempt stay', ['Conf. #', 'Guest', 'Room', ['Arrive', 'd'], ['Depart', 'd'], 'Reason', 'Certificate #', ['Exempt sales', '$'], ['Tax not charged', '$']], S.sort((a, b) => a.r.arrive.localeCompare(b.r.arrive)).slice(0, 1500).map(o => [o.r.conf, gname(o.r), o.r.room || '', o.r.arrive, o.r.depart, o.reason, o.cert, o.amt, o.tax])),
    note('"Tax due" is the taxable sales times the rate; "tax collected" is what was actually posted. Small differences come from rounding each night. Exempt means the tax line was not posted for that charge.')]);
}
function occTax(core, c, q) {
  const yr = /^\d{4}$/.test(String(q.year || '')) ? q.year : c.bdate.slice(0, 4), want = q.tax || '', pick = c.taxes.filter(t => want ? t.code === want : /occup|lodg|hotel|transient|tourism/i.test(t.name) || !c.taxes.some(z => /occup|lodg|hotel|transient|tourism/i.test(z.name)));
  const from = yr + '-01-01', to = yr + '-12-31', m = {}; for (const t of pick) { m[t.code] = {}; for (let i = 1; i <= 12; i++) m[t.code][yr + '-' + String(i).padStart(2, '0')] = { gross: 0, exempt: 0, coll: 0 }; }
  scanTax(core, c, from, to, ({ l, kind, per }) => { if (kind !== 'ROOM') return; const mo = l.bdate.slice(0, 7); for (const t of pick) { const p = per[t.code]; if (!p) continue; const o = m[t.code][mo]; o.gross += l.amount; if (p.taxed) o.coll += p.tax; else o.exempt += l.amount; } });
  return doc('Occupancy Tax Return Worksheet', 'Calendar year ' + yr, pick.map(t => { const L = Object.entries(m[t.code]).map(([mo, o]) => { const tx = o.gross - o.exempt, due = Math.round(tx * t.pct / 100); return [mo, o.gross, o.exempt, tx, t.pct, due, o.coll, o.coll - due]; });
    return table(t.name + (t.jur ? ' (' + t.jur + ')' : '') + ', ' + t.pct + '%', [['Month', 't'], ['Gross room revenue', '$'], ['Exempt room revenue', '$'], ['Taxable room revenue', '$'], ['Rate %', '%'], ['Tax due', '$'], ['Tax collected', '$'], ['Over / (short)', '$']], L, ['Year', sum(L, x => x[1]), sum(L, x => x[2]), sum(L, x => x[3]), t.pct, sum(L, x => x[5]), sum(L, x => x[6]), sum(L, x => x[7])]); }).concat([note('Gross room revenue is every room charge (room, no-show and cancellation fees) net of adjustments. Exempt revenue is room charges where this tax was not posted. Check the filing form for your state or county: some places allow other deductions that this worksheet does not know about.')]));
}

/* ---------- Room Sale Statistics (owner, Dec 13 2026: the per-room report his old system printed for the accountant) ---------- */
// One line per room for the dates: nights it could be sold, nights sold, free (comp) nights, occupancy, ADR, RevPAR, guests, and the money
// posted to it: room charges, extra charges, tax and payments received. Money is counted by posting date like Hotel Statistics, so the
// Grand Total matches that report for the same dates. Each night's room charge carries its room ("#107 ..."), so a guest who moved rooms
// counts under the right room each night; other lines go to the room the guest was in that day.
const PAY_KINDS = ['CASH', 'CRED', 'AREC', 'GFTCRD'];
function roomSales(core, c, q) {
  const { from, to } = K.span(q, c, { max: 400, defFrom: c.bdate.slice(0, 8) + '01', defTo: c.bdate }), kinds = core.kindOf(c), days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  // which rooms were out of order on which day: saved by each night audit since Dec 13 2026; the open day and later use today's list
  const oooOn = {}, blks = core.blocks(); let unknown = 0;
  for (const x of core.rows('SELECT bdate, data FROM audits WHERE bdate>=? AND bdate<=?', from, to)) { const a = JSON.parse(x.data); if (Array.isArray(a.oooRooms)) oooOn[x.bdate] = new Set(a.oooRooms); else if (a.ooo) unknown++; }
  for (const d of days) if (!oooOn[d] && d >= c.bdate) oooOn[d] = new Set(blks.filter(b => b.start <= d && d <= b.end).map(b => b.room));
  const L = core.rows("SELECT l.id, l.res, l.bdate, l.code, l.comment, l.amount, IFNULL(l.par,'') par, l.voided, r.room resRoom, json_extract(r.data,'$.adults') ad, json_extract(r.data,'$.children') ch FROM lines l LEFT JOIN res r ON r.id=l.res WHERE l.bdate>=? AND l.bdate<=? ORDER BY l.id", from, to);
  const roomOfLine = l => { const m = /^#(\S+)\s/.exec(l.comment || ''); return m ? m[1] : ''; };
  // the room each guest was in on each day, from their room-charge lines (a few weeks back too, for payments made on the first days)
  const ids = [...new Set(L.map(l => l.res))], stayRoom = {};
  for (let i = 0; i < ids.length; i += 90) for (const l of core.rows("SELECT res, bdate, comment FROM lines WHERE code='RM' AND IFNULL(par,'')='' AND bdate>=? AND bdate<=? AND res IN (" + ids.slice(i, i + 90).map(() => '?').join(',') + ') ORDER BY bdate', addDays(from, -62), to, ...ids.slice(i, i + 90))) {   // 90 at a time: the website's database takes at most 100 values per question
    const rm = roomOfLine(l); if (rm) (stayRoom[l.res] = stayRoom[l.res] || []).push([l.bdate, rm]);
  }
  const roomFor = l => { const own = l.code === 'RM' && !l.par ? roomOfLine(l) : ''; if (own) return own; let rm = ''; for (const [d, r] of stayRoom[l.res] || []) { if (d <= l.bdate) rm = r; else break; } return rm || l.resRoom || ''; };
  const by = {}, row = no => by[no] = by[no] || { no, nights: 0, sold: 0, comp: 0, pax: 0, room: 0, extra: 0, tax: 0, paid: 0 };
  for (const rm of c.rooms) row(rm.no).nights = days.filter(d => !(oooOn[d] && oooOn[d].has(rm.no))).length;
  for (const l of L) {
    const k = kinds[l.code] || '', o = row(roomFor(l) || '(no room)');
    if (k === 'ROOM') { o.room += l.amount; if (!l.par && !l.voided && !/^(VOID|EDIT #\d+):/.test(l.comment || '')) { if (l.amount > 0) { o.sold++; o.pax += (Number(l.ad) || 0) + (Number(l.ch) || 0) || 1; } else if (l.amount === 0) o.comp++; } }
    else if (k === 'MISC') o.extra += l.amount;
    else if (k === 'TAX') o.tax += l.amount;
    else if (PAY_KINDS.includes(k)) o.paid -= l.amount;
  }
  const num = s => String(s).replace(/\D/g, '').padStart(8, '0') + s, R = Object.values(by).sort((a, b) => (a.no === '(no room)') - (b.no === '(no room)') || num(a.no).localeCompare(num(b.no)));
  const line = o => [o.no, o.nights, o.sold, o.comp, pct(o.sold, o.nights), per(o.room, o.sold), per(o.room, o.nights), o.pax, o.room, o.extra, o.tax, o.paid];
  const T = R.reduce((t, o) => { for (const k of ['nights', 'sold', 'comp', 'pax', 'room', 'extra', 'tax', 'paid']) t[k] += o[k]; return t; }, { no: 'Grand Total', nights: 0, sold: 0, comp: 0, pax: 0, room: 0, extra: 0, tax: 0, paid: 0 });
  return doc('Room Sale Statistics', 'From ' + from + ' to ' + to, [
    table('', ['Room', ['Total room nights', 'n'], ['Rooms sold', 'n'], ['Complimentary', 'n'], ['Occ %', '%'], ['ADR', '$'], ['RevPAR', '$'], ['Pax', 'n'], ['Room charges', '$'], ['Extra charges', '$'], ['Tax', '$'], ['Receipt', '$']], R.map(line), line(T)),
    note('Total room nights: the nights in the dates that the room was not out of order. Rooms sold: nights charged for that room (a voided night is not counted). Complimentary: nights charged at $0.00. ADR: room charges ÷ rooms sold. RevPAR: room charges ÷ total room nights. Pax: guests (adults and children) on the nights sold. Room charges, extra charges and tax are what was posted in the dates, voids and adjustments included, so the Grand Total matches Hotel Statistics for the same dates. Receipt: payments taken in the dates (cash, cards, gift cards and bills moved to a company account).'
      + (unknown ? ' Out-of-order rooms are recorded room by room only from December 13, 2026: on ' + unknown + ' earlier night' + (unknown === 1 ? '' : 's') + ' in these dates some rooms were out of order, and those nights are counted as available here.' : ''))]);
}

export const RUN = { roomsales: roomSales, hkprod: hkProd, inspect, roomcases: roomCases, lostfound: lostFound, sla, guestjourney: guestJourney, prearrival: preArrival, repeatnoshow: repeatNoShow, unusual, reasons: reasonReport, actlog: activityLog, reprintlog: reprintLog, retention, ustax: usTax, occtax: occTax };
export const CATALOG = [
  { id: 'hkprod', cat: 'Housekeeping Reports', name: 'Housekeeping Productivity', desc: 'Rooms cleaned and minutes per room for each housekeeper, tasks closed and how many were late.', who: 'boss', opts: DATES, back: 7 },
  { id: 'inspect', cat: 'Housekeeping Reports', name: 'Inspection Pass Rate and Turn Time', desc: 'Percent of cleans that passed inspection, by inspector and room type, and how long a room takes from check-out to ready.', who: 'boss', opts: DATES, back: 30 },
  { id: 'roomcases', cat: 'Housekeeping Reports', name: 'Room Status Mismatches', desc: 'Rooms where the desk and housekeeping disagreed, and rooms that need attention now.', who: 'desk', opts: DATES, back: 30 },
  { id: 'lostfound', cat: 'Housekeeping Reports', name: 'Lost and Found Log', desc: 'Items found, missing or damaged, with status, guest and when they were returned. Add items on the Lost and Found screen (Manage menu).', who: 'desk', opts: DATES.concat([{ k: 'kind', t: 'select', l: 'Kind:', o: [['', 'Select All'], ['found', 'Found'], ['missing', 'Reported missing'], ['damaged', 'Damaged']], d: '' }, { k: 'status', t: 'select', l: 'Status:', o: [['', 'Select All'], ['held', 'Held'], ['claimed', 'Claimed'], ['returned', 'Returned'], ['shipped', 'Shipped'], ['discarded', 'Discarded']], d: '' }]), back: 90 },
  { id: 'sla', cat: 'Housekeeping Reports', name: 'Service Tickets and SLA', desc: 'Work orders and guest requests against their deadlines: how many were late, how long they took, and what is overdue now.', who: 'desk', opts: DATES, back: 30 },
  { id: 'guestjourney', cat: 'Guest and Marketing Reports', name: 'Guest Journey', desc: 'One guest\'s stays over time: dates, rooms, source, revenue and balances. Search by name, phone, e-mail or conf. #.', who: 'desk', opts: [{ k: 'q', t: 'text', l: 'Guest (name, phone, e-mail or conf. #):' }] },
  { id: 'prearrival', cat: 'Guest and Marketing Reports', name: 'Pre-Arrival Readiness', desc: 'Arrivals in the next days and what is on file for each: phone, e-mail, ID, payment, vehicle and any deposit still due.', who: 'desk', opts: [{ k: 'days', t: 'select', l: 'Days ahead:', o: [['1', 'Tomorrow'], ['3', '3 days'], ['7', '7 days']], d: '3' }] },
  { id: 'repeatnoshow', cat: 'Guest and Marketing Reports', name: 'Repeat No-Show Source Check', desc: 'Sources, companies and travel agents with many no shows compared with the hotel\'s own rate.', who: 'boss', opts: DATES, back: 90 },
  { id: 'unusual', cat: 'Accounting Reports', name: 'Unusual Activity', desc: 'People with many more voids or adjustments than usual, odd cash-drawer differences and room rates far from standard, compared with the hotel\'s own last 90 days.', who: 'boss', opts: DATES, back: 7 },
  { id: 'reasons', cat: 'Compliance and Tax Reports', name: 'Reason-Coded Voids and Refunds', desc: 'Voids, adjustments, refunds and paid-outs counted by the reason picked, and which reasons need a manager.', who: 'boss', opts: DATES, back: 30 },
  { id: 'actlog', cat: 'Compliance and Tax Reports', name: 'Activity Log', desc: 'Who changed which setting (from what to what), what staff did at the desk, and staff sign-ins and failed tries.', who: 'boss', opts: DATES.concat([{ k: 'show', t: 'select', l: 'Show:', o: [['all', 'Everything'], ['settings', 'Setting changes'], ['actions', 'Desk actions'], ['signins', 'Sign-ins']], d: 'all' }, { k: 'user', t: 'text', l: 'Person (part of the name):' }]), back: 7, top: 1 },
  { id: 'reprintlog', cat: 'Compliance and Tax Reports', name: 'Folio Reprint Log', desc: 'Who printed which folio and when.', who: 'boss', opts: DATES, back: 30 },
  { id: 'retention', cat: 'Compliance and Tax Reports', name: 'Guest Data Retention', desc: 'Old stays that still hold guest names, contact details or IDs, against the hotel\'s privacy settings.', who: 'boss', opts: [{ k: 'months', t: 'num', l: 'Older than (months, blank = the hotel\'s setting):', d: '' }] },
  { id: 'roomsales', cat: 'Accounting Reports', name: 'Room Sale Statistics', desc: 'Every room for the dates chosen: nights available and sold, complimentary nights, occupancy, ADR, RevPAR, guests, room and extra charges, tax and payments received, with a grand total. For the accountant.', who: 'boss', opts: DATES, monthStart: 1 },
  { id: 'ustax', cat: 'Compliance and Tax Reports', name: 'US Tax Report', desc: 'Taxable and exempt room revenue, tax by each tax authority, and exempt stays by reason and certificate number.', who: 'boss', opts: DATES, monthStart: 1 },
  { id: 'occtax', cat: 'Compliance and Tax Reports', name: 'Occupancy Tax Return Worksheet', desc: 'By month for a year: gross, exempt and taxable room revenue, tax due and tax collected, ready for the occupancy or lodging tax return.', who: 'boss', opts: [{ k: 'year', t: 'select', l: 'Year:', o: 'years', d: '' }, { k: 'tax', t: 'select', l: 'Tax:', o: 'taxes', d: '' }] }];
