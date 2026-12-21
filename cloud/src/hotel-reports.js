// Hotel Desk reports, part 1: manager and owner pages, front desk, revenue and rates, accounting and night audit; the list of every report (CATALOG),
// how a report is run (run), and the saved night audit pack. Part 2 (housekeeping, guests, compliance and tax) is hotel-reports2.js.
// Every number comes from what is stored (folio lines, reservations, the night audit snapshots, setup). Nothing is guessed.
import * as K from './hotel-repkit.js';
import * as RW from './hotel-rulesrun.js';
import * as R2 from './hotel-reports2.js';
const { addDays, nightsBetween, table, kv, cards, note, doc, pct, per, gname, sum, bizSource, voidRows } = K;
const PAYK = ['CASH', 'CRED', 'AREC', 'GFTCRD'];
const ST = { reserved: 'Reserved', inhouse: 'In house', out: 'Checked out', cancelled: 'Cancelled', noshow: 'No show' };

/* ---------- shared numbers ---------- */
// One period (a day, a month to date, a year to date): room nights from the night audit snapshots (and the open day, live), money from the folio lines.
export function agg(core, c, f, t) {
  let total = 0, ooo = 0, sold = 0, adults = 0, children = 0, days = 0, seen = new Set(), estimated = 0;
  const add = a => { total += a.total || 0; ooo += a.ooo || 0; sold += a.sold || 0; adults += a.adults || 0; children += a.children || 0; days++; };
  for (const x of core.rows('SELECT bdate, data FROM audits WHERE bdate>=? AND bdate<=?', f, t)) { add(JSON.parse(x.data)); seen.add(x.bdate); }
  if (c.bdate && f <= c.bdate && c.bdate <= t && !seen.has(c.bdate)) { const s = core.stats(c); add(s); estimated = s.roomRev; }
  const kinds = core.kindOf(c); let roomRev = 0, otherRev = 0, tax = 0, payments = 0, adj = 0;
  for (const x of core.rows("SELECT code, SUM(amount) n, SUM(CASE WHEN substr(comment,1,4)='ADJ:' THEN amount ELSE 0 END) a FROM lines WHERE bdate>=? AND bdate<=? GROUP BY code", f, t)) { const k = kinds[x.code]; if (k === 'ROOM') { roomRev += x.n; adj += x.a; } else if (k === 'MISC') { otherRev += x.n; adj += x.a; } else if (k === 'TAX') tax += x.n; else if (PAYK.includes(k)) payments += x.n; }
  roomRev += estimated; const avail = total - ooo, guests = adults + children;
  return { days, total, ooo, avail, sold, adults, children, guests, roomRev, otherRev, tax, payments, adj, estimated, occ: pct(sold, avail), adr: per(roomRev, sold), revpar: per(roomRev, total), revpg: per(roomRev, guests) };
}
// A row for each day: rooms sold, occupancy, ADR, RevPAR, revenue. (The open business date shows tonight's expected room charge.)
export function dailyRows(core, c, from, to) {
  const au = {}, kinds = core.kindOf(c), mo = {};
  for (const x of core.rows('SELECT bdate, data FROM audits WHERE bdate>=? AND bdate<=?', from, to)) au[x.bdate] = JSON.parse(x.data);
  let est = 0; if (c.bdate >= from && c.bdate <= to && !au[c.bdate]) { au[c.bdate] = core.stats(c); est = au[c.bdate].roomRev; }
  for (const x of core.rows("SELECT bdate, code, SUM(amount) n, SUM(CASE WHEN substr(comment,1,4)='ADJ:' THEN amount ELSE 0 END) a FROM lines WHERE bdate>=? AND bdate<=? GROUP BY bdate, code", from, to)) { const m = mo[x.bdate] = mo[x.bdate] || { room: 0, other: 0, tax: 0, adj: 0 }, k = kinds[x.code]; if (k === 'ROOM') { m.room += x.n; m.adj += x.a; } else if (k === 'MISC') { m.other += x.n; m.adj += x.a; } else if (k === 'TAX') m.tax += x.n; }
  const out = []; for (let d = from; d <= to; d = addDays(d, 1)) {
    const a = au[d] || {}, m = mo[d] || { room: 0, other: 0, tax: 0, adj: 0 }, total = a.total || 0, avail = total - (a.ooo || 0), sold = a.sold || 0, guests = (a.adults || 0) + (a.children || 0), room = m.room + (d === c.bdate && est ? est : 0);
    out.push({ date: d, total, avail, sold, guests, occ: pct(sold, avail), adr: per(room, sold), revpar: per(room, total), revpg: per(room, guests), room, other: m.other, tax: m.tax, adj: m.adj, totalRev: room + m.other, live: d === c.bdate && !!est });
  }
  return out;
}
// Rooms held by reservations still to come (and in house) for each night in the range.
export function onBooks(core, c, from, to) {
  const days = {}; for (let d = from; d <= to; d = addDays(d, 1)) days[d] = { held: 0, arr: 0, dep: 0, rev: 0, guests: 0, ooo: 0, oooRooms: new Set() };
  for (const r of core.rows("SELECT data FROM res WHERE status IN ('reserved','inhouse') AND arrive<=? AND depart>=?", to, from).map(x => JSON.parse(x.data))) {
    if (r.dayUse) continue; if (r.status === 'reserved' && days[r.arrive]) days[r.arrive].arr++; if (days[r.depart]) days[r.depart].dep++;
    for (let d = r.arrive > from ? r.arrive : from; d < r.depart && d <= to; d = addDays(d, 1)) { const x = days[d]; x.held++; x.rev += core.nightRate(r, d); x.guests += (r.adults || 0) + (r.children || 0); }
  }
  for (const b of core.blocks()) for (let d = b.start > from ? b.start : from; d <= b.end && d <= to; d = addDays(d, 1)) days[d].oooRooms.add(b.room);
  for (const d of Object.keys(days)) days[d].ooo = days[d].oooRooms.size; return days;
}
// The three ledgers on a date: guest (stays that have arrived), deposits (stays still to come) and the city ledger (direct-bill companies).
export function ledgerAt(core, d) {
  const o = { guest: 0, deposit: 0, city: 0 };
  for (const x of core.rows('SELECT r.arrive a, SUM(l.amount) n FROM lines l JOIN res r ON r.id=l.res WHERE l.bdate<=? GROUP BY l.res', d)) { if (x.a > d) o.deposit += x.n; else o.guest += x.n; }
  o.city = core.one('SELECT COALESCE(SUM(amount),0) n FROM ar WHERE bdate<=?', d).n; return o;
}
export function ledgerMove(core, d) {
  const o = { guest: { deb: 0, cred: 0 }, deposit: { deb: 0, cred: 0 }, city: { deb: 0, cred: 0 } };
  for (const x of core.rows('SELECT l.amount n, r.arrive a FROM lines l JOIN res r ON r.id=l.res WHERE l.bdate=?', d)) { const g = x.a > d ? o.deposit : o.guest; if (x.n > 0) g.deb += x.n; else g.cred -= x.n; }
  for (const x of core.rows('SELECT amount n FROM ar WHERE bdate=?', d)) { if (x.n > 0) o.city.deb += x.n; else o.city.cred -= x.n; } return o;
}
const payRows = (core, c, d) => {   // what was collected on a business date, by payment code (guest folios and company payments), refunds netted
  const names = K.codeNames(c), by = {};
  for (const x of core.rows('SELECT code, COUNT(*) cnt, SUM(amount) n FROM lines WHERE bdate=? GROUP BY code', d)) { const k = (c.codes.find(z => z.code === x.code) || {}).type; if (PAYK.includes(k)) by[x.code] = { name: names[x.code] || x.code, cnt: x.cnt, amt: -x.n }; }
  for (const x of core.rows("SELECT descr, COUNT(*) cnt, SUM(amount) n FROM ar WHERE bdate=? AND kind='payment' GROUP BY descr", d)) { const code = String(x.descr).split(' ')[0], o = by[code + ' (company)'] = by[code + ' (company)'] || { name: (names[code] || code) + ' (company payments)', cnt: 0, amt: 0 }; o.cnt += x.cnt; o.amt += -x.n; }
  return Object.values(by);
};
export const lastAudited = core => { const a = core.one('SELECT bdate FROM audits ORDER BY bdate DESC LIMIT 1'); return a ? a.bdate : ''; };
const morningDate = (core, c) => { const l = lastAudited(core); return l && l < c.bdate ? l : c.bdate; };

/* ---------- manager pages ---------- */
function flash(core, c, q) {
  const d = K.isDate(q.from) ? q.from : morningDate(core, c), m0 = d.slice(0, 7) + '-01', y0 = RW.fyStartOf(c, d), ly = x => core.yearAgo(x);
  const day = agg(core, c, d, d), mtd = agg(core, c, m0, d), lyM = agg(core, c, ly(m0), ly(d)), ytd = agg(core, c, y0, d);
  const live = core.stats(c), cols = [['', 't'], ['Day', '$'], ['Month to date', '$'], ['Last year month to date', '$'], ['Year to date', '$']];
  const row = (label, f, k) => [label, f(day), f(mtd), f(lyM), f(ytd)].map((v, i) => i ? { v, k } : v);
  const T = [row('Rooms available', x => x.avail, 'n'), row('Rooms sold', x => x.sold, 'n'), row('Occupancy %', x => x.occ, '%'), row('ADR', x => x.adr, '$'), row('RevPAR', x => x.revpar, '$'), row('Room revenue per guest', x => x.revpg, '$'), row('Guests', x => x.guests, 'n'), row('Room revenue', x => x.roomRev, '$'), row('Other revenue', x => x.otherRev, '$'), row('Total revenue (room + other)', x => x.roomRev + x.otherRev, '$'), row('Tax collected', x => x.tax, '$')];
  const tdays = dailyRows(core, c, addDays(d, -13), d), owed = ledgerAt(core, c.bdate), pays = payRows(core, c, d), bk = onBooks(core, c, c.bdate, addDays(c.bdate, 6));
  const mov = [['Arrivals still to come today', live.arrivalsLeft], ['Checked in today', live.checkedIn], ['Due out today (still in house)', live.dueOut], ['In house now', live.sold], ['Staying over', live.stayovers], ['Vacant rooms', live.vacant], ['Out of order', live.ooo], ['Guests in house (adults + children)', live.adults + live.children]];
  const au = core.one('SELECT data FROM audits WHERE bdate=?', d), a = au ? JSON.parse(au.data) : null;
  return doc('Manager Flash', 'Day: ' + d + (day.estimated ? ' (open day: room revenue is tonight\'s expected room charge)' : ''), [
    cards([['Rooms sold', day.sold, 'n'], ['Occupancy', day.occ, '%'], ['ADR', day.adr, '$'], ['RevPAR', day.revpar, '$'], ['Room revenue', day.roomRev, '$'], ['Total revenue', day.roomRev + day.otherRev, '$']]),
    { type: 'table', heading: 'Day, month and year', cols: cols.map(x => ({ h: x[0], k: x[1] })), rows: T, foot: null, note: '', mixed: true },
    table('Last 14 days', [['Date', 'd'], 'Day', ['Sold', 'n'], ['Occ %', '%'], ['ADR', '$'], ['Room revenue', '$'], ['Other revenue', '$']], tdays.map(x => [x.date, K.dowName(x.date), x.sold, x.occ, x.adr, x.room, x.other]), ['Total', '', sum(tdays, x => x.sold), '', '', sum(tdays, x => x.room), sum(tdays, x => x.other)]),
    kv('Front desk now (business date ' + c.bdate + ')', mov.map(x => [x[0], x[1], 'n']).concat(a ? [['No shows at the last audit', a.noShows || 0, 'n']] : [])),
    table('Collected on ' + d + ' by payment type', [['Payment', 't'], ['Count', 'n'], ['Collected', '$']], pays.map(x => [x.name, x.cnt, x.amt]), ['Total', sum(pays, x => x.cnt), sum(pays, x => x.amt)]),
    kv('Money owed to the hotel (end of ' + c.bdate + ')', [['Guest ledger (in-house balances)', owed.guest, '$'], ['Advance deposits held', owed.deposit, '$'], ['City ledger (direct-bill companies)', owed.city, '$']]),
    table('Next 7 days on the books', [['Date', 'd'], 'Day', ['Rooms held', 'n'], ['Occ %', '%'], ['Arrivals', 'n'], ['Departures', 'n']], Object.entries(bk).map(([dt, x]) => [dt, K.dowName(dt), x.held, pct(x.held, core.cfg().rooms.length - x.ooo), x.arr, x.dep]))], { page: true });
}
function ownerView(core, c, q) {
  const mode = ['today', 'yesterday', 'mtd'].includes(q.mode) ? q.mode : 'yesterday', ly = morningDate(core, c);
  const d = mode === 'today' ? c.bdate : ly, f = mode === 'mtd' ? d.slice(0, 7) + '-01' : d, p = agg(core, c, f, d), live = core.stats(c), owed = ledgerAt(core, c.bdate), bk = onBooks(core, c, c.bdate, addDays(c.bdate, 6)), n = core.cfg().rooms.length;
  const audits = core.rows('SELECT bdate, data FROM audits ORDER BY bdate DESC LIMIT 5').map(x => ({ d: x.bdate, ...JSON.parse(x.data) }));
  return doc('Owner View', { today: 'Today (' + d + ')', yesterday: 'Last audited day (' + d + ')', mtd: 'Month to date through ' + d }[mode], [
    cards([['Room revenue', p.roomRev, '$'], ['Occupancy', p.occ, '%'], ['ADR', p.adr, '$'], ['RevPAR', p.revpar, '$'], ['Rooms sold', p.sold, 'n'], ['Total revenue', p.roomRev + p.otherRev, '$'], ['Guests in house now', live.adults + live.children, 'n'], ['Arrivals to come', live.arrivalsLeft, 'n'], ['Due out', live.dueOut, 'n'], ['Owed by guests', owed.guest, '$'], ['Owed by companies', owed.city, '$'], ['Deposits held', owed.deposit, '$']]),
    table('Next 7 days', [['Date', 'd'], ['Occ %', '%'], ['Rooms', 'n']], Object.entries(bk).map(([dt, x]) => [dt, pct(x.held, n - x.ooo), x.held])),
    table('Last 5 night audits', [['Night', 'd'], ['Sold', 'n'], ['Room revenue', '$'], ['No shows', 'n']], audits.map(a => [a.d, a.sold, a.roomRev, a.noShows || 0]))], { owner: true });
}
function forecast(core, c, q) {
  const days = [7, 30, 90].includes(+q.days) ? +q.days : 30, from = c.bdate, to = addDays(from, days - 1), bk = onBooks(core, c, from, to), n = core.cfg().rooms.length, lyOf = {};
  for (const x of core.rows('SELECT bdate, data FROM audits WHERE bdate>=? AND bdate<=?', core.yearAgo(from), core.yearAgo(to))) lyOf[x.bdate] = JSON.parse(x.data);
  const rows = []; let held = 0, avail = 0, lyS = 0, lyA = 0, rev = 0, arr = 0, dep = 0;
  for (const [dt, x] of Object.entries(bk)) { const sell = n - x.ooo, a = lyOf[core.yearAgo(dt)], lyOcc = a ? pct(a.sold, a.total - a.ooo) : null; held += x.held; avail += sell; rev += x.rev; arr += x.arr; dep += x.dep; if (a) { lyS += a.sold; lyA += a.total - a.ooo; } rows.push([dt, K.dowName(dt), x.held, sell, pct(x.held, sell), lyOcc == null ? '' : lyOcc, lyOcc == null ? '' : Math.round((pct(x.held, sell) - lyOcc) * 100) / 100, x.arr, x.dep, x.rev]); }
  return doc('Occupancy Forecast (' + days + ' days)', 'From ' + from + ' to ' + to + ', from reservations on the books', [
    cards([['Rooms on the books', held, 'n'], ['Occupancy on the books', pct(held, avail), '%'], ['Same days last year (final)', lyA ? pct(lyS, lyA) : '', '%'], ['Room revenue on the books', rev, '$']]),
    table('Day by day', [['Date', 'd'], 'Day', ['Rooms held', 'n'], ['Sellable', 'n'], ['Occ %', '%'], ['Last year final %', '%'], ['Difference (points)', '%'], ['Arrivals', 'n'], ['Departures', 'n'], ['Room revenue', '$']], rows, ['Total', '', held, avail, pct(held, avail), lyA ? pct(lyS, lyA) : '', '', arr, dep, rev]),
    note('Occupancy on the books counts reservations and in-house guests only (not unsold group rooms). "Last year final" is what the hotel actually did on the same date a year ago, from the night audit; it is blank where there was no audit.')]);
}
function monthGrid(core, c, q) {
  const { from, to } = K.span(q, c, { max: 366, defFrom: c.bdate.slice(0, 8) + '01', defTo: K.monthEnd(c.bdate.slice(0, 7)) }), rows = dailyRows(core, c, from, to), t = agg(core, c, from, to);
  return doc('Occupancy and Revenue by Day', from + ' to ' + to, [table('Day by day', [['Date', 'd'], 'Day', ['Rooms sold', 'n'], ['Occ %', '%'], ['ADR', '$'], ['RevPAR', '$'], ['Per guest', '$'], ['Guests', 'n'], ['Room revenue', '$'], ['Other revenue', '$'], ['Allowances', '$'], ['Total revenue', '$']],
    rows.map(x => [x.date, K.dowName(x.date), x.sold, x.occ, x.adr, x.revpar, x.revpg, x.guests, x.room, x.other, x.adj, x.totalRev]), ['Total', '', t.sold, t.occ, t.adr, t.revpar, t.revpg, t.guests, t.roomRev, t.otherRev, t.adj, t.roomRev + t.otherRev]),
    note('Allowances are adjustments posted against room and other charges (already taken off the revenue). The totals row works out occupancy, ADR and RevPAR from the totals, not by averaging the days.' + (t.estimated ? ' The open business date shows tonight\'s expected room charge.' : ''))]);
}
function earlyDep(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) });
  const rows = K.resOf(core, "status='out' AND depart>=? AND depart<=?", from, to).filter(r => r.origDepart && r.origDepart > r.depart).sort((a, b) => a.depart.localeCompare(b.depart)).map(r => ({ r, short: nightsBetween(r.depart, r.origDepart), lost: K.roomValue(core, { ...r, depart: r.origDepart }, r.depart, r.origDepart), fee: r.earlyFee && !r.earlyFee.waived ? r.earlyFee.amount : 0, waived: r.earlyFee && r.earlyFee.waived ? r.earlyFee.amount : 0 }));
  return doc('Early Departures', from + ' to ' + to, [table('Guests who left before their booked date', ['Conf. #', 'Guest', 'Room', ['Booked to leave', 'd'], ['Left', 'd'], ['Nights short', 'n'], 'Source', ['Room value lost', '$'], ['Fee charged', '$'], ['Fee waived', '$'], 'Checked out by'],
    rows.map(x => [x.r.conf, gname(x.r), x.r.room, x.r.origDepart, x.r.depart, x.short, x.r.source || '', x.lost, x.fee, x.waived, x.r.coBy || '']), ['Total (' + rows.length + ')', '', '', '', '', sum(rows, x => x.short), '', sum(rows, x => x.lost), sum(rows, x => x.fee), sum(rows, x => x.waived), ''])]);
}
function arrBySource(core, c, q) {
  const { from, to } = K.span(q, c, { defTo: addDays(c.bdate, 7) }), by = {};
  for (const r of K.resOf(core, 'arrive>=? AND arrive<=?', from, to)) { const k = r.source || '(not recorded)', o = by[k] = by[k] || { k, n: 0, nights: 0, adults: 0, children: 0, rev: 0, cx: 0, ns: 0 }; if (r.status === 'cancelled') { o.cx++; continue; } if (r.status === 'noshow') { o.ns++; continue; } o.n++; o.nights += nightsBetween(r.arrive, r.depart); o.adults += r.adults || 0; o.children += r.children || 0; o.rev += K.roomValue(core, r); }
  const L = Object.values(by).sort((a, b) => b.n - a.n);
  return doc('Arrivals by Source', 'Arrival dates ' + from + ' to ' + to, [table('Arrivals grouped by where the booking came from', ['Source', ['Arrivals', 'n'], ['Room nights', 'n'], ['Adults', 'n'], ['Children', 'n'], ['Room revenue', '$'], ['Cancelled', 'n'], ['No shows', 'n']], L.map(x => [x.k, x.n, x.nights, x.adults, x.children, x.rev, x.cx, x.ns]), ['Total', sum(L, x => x.n), sum(L, x => x.nights), sum(L, x => x.adults), sum(L, x => x.children), sum(L, x => x.rev), sum(L, x => x.cx), sum(L, x => x.ns)])]);
}
function inhByType(core, c, q) {
  const d = K.isDate(q.from) ? q.from : c.bdate, past = d <= c.bdate, rs = K.resOf(core, 'arrive<=? AND depart>=? AND status IN (' + (past ? "'inhouse','out'" : "'reserved','inhouse'") + ')', d, d).filter(r => !r.dayUse && (r.depart > d || (r.status === 'inhouse' && d === c.bdate))), cfg = core.cfg(), by = {};
  for (const t of cfg.types) by[t.code] = { code: t.code, name: t.name, rooms: cfg.rooms.filter(r => r.type === t.code).length, n: 0, adults: 0, children: 0, rev: 0, bal: 0 };
  for (const r of rs) { const o = by[r.type] = by[r.type] || { code: r.type, name: r.type, rooms: 0, n: 0, adults: 0, children: 0, rev: 0, bal: 0 }; o.n++; o.adults += r.adults || 0; o.children += r.children || 0; o.rev += core.nightRate(r, d); if (r.status === 'inhouse') o.bal += core.balance(r.id); }
  const L = Object.values(by);
  return doc('In House by Room Type', d + (past ? '' : ' (reservations expected)'), [table('Guests in the rooms', ['Type', 'Name', ['Rooms in hotel', 'n'], ['Occupied', 'n'], ['Occ %', '%'], ['Adults', 'n'], ['Children', 'n'], ['Room revenue (night)', '$'], ['Balance owed', '$']], L.map(x => [x.code, x.name, x.rooms, x.n, pct(x.n, x.rooms), x.adults, x.children, x.rev, x.bal]), ['Total', '', sum(L, x => x.rooms), sum(L, x => x.n), pct(sum(L, x => x.n), sum(L, x => x.rooms)), sum(L, x => x.adults), sum(L, x => x.children), sum(L, x => x.rev), sum(L, x => x.bal)])]);
}
function handover(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -7) }), rows = core.rows('SELECT * FROM shifts WHERE open_at>=? AND open_at<? ORDER BY id DESC LIMIT 1000', Date.parse(from + 'T00:00:00Z') - 864e5, Date.parse(to + 'T00:00:00Z') + 2 * 864e5).map(x => ({ user: x.user, openAt: x.open_at, closeAt: x.close_at, ...JSON.parse(x.data) })).filter(x => x.bdate >= from && x.bdate <= to);
  return doc('Shift Handover', from + ' to ' + to, [table('What each cashier handed over', ['Cashier', ['Business date', 'd'], ['Opened', 'dt'], ['Closed', 'dt'], ['Opening cash', '$'], ['Cash taken in', '$'], ['Expected', '$'], ['Counted', '$'], ['Over / short', '$'], 'Approved by', 'Handover note'],
    rows.map(x => [x.user, x.bdate, x.openAt, x.closeAt || 0, x.openCash || 0, x.closeAt ? x.cashIn : '', x.closeAt ? x.expected : '', x.closeAt ? x.counted : '', x.closeAt ? x.overShort : '', x.varianceBy || '', x.closeAt ? (x.note || x.varianceWhy || '') : 'Shift still open']), ['Total (' + rows.length + ' shifts)', '', '', '', sum(rows, x => x.openCash || 0), sum(rows, x => x.cashIn || 0), sum(rows, x => x.expected || 0), sum(rows, x => x.counted || 0), sum(rows, x => x.overShort || 0), '', ''])]);
}
function roomInsight(core, c, q) {
  const { from, to } = K.span(q, c, { max: 366, defFrom: addDays(c.bdate, -90), defTo: addDays(c.bdate, -1) }), cfg = core.cfg(), days = nightsBetween(from, to) + 1, by = {};
  for (const rm of cfg.rooms) by[rm.no] = { no: rm.no, type: rm.type, n: 0, rev: 0, wo: 0, woDays: 0, mins: [] };
  for (const r of K.resOf(core, "arrive<=? AND depart>? AND status IN ('inhouse','out')", to, from)) { const o = by[r.room]; if (!o || r.dayUse) continue; for (let d = r.arrive > from ? r.arrive : from; d < r.depart && d <= to && d <= c.bdate; d = addDays(d, 1)) { o.n++; o.rev += core.nightRate(r, d); } }
  for (const w of core.rows('SELECT * FROM work_orders WHERE created_bdate<=?', to)) { const o = by[w.room]; if (!o) continue; const end = w.status === 'done' && w.done_at ? K.localDate(w.done_at, core.hotelTz) : c.bdate, s = w.created_bdate > from ? w.created_bdate : from, e = end < to ? end : to; if (end >= from) { if (w.created_bdate >= from) o.wo++; if (e >= s) o.woDays += nightsBetween(s, e) + 1; } }
  for (const t of R2.turns(core, from, to)) if (by[t.room]) by[t.room].mins.push(t.mins);
  const L = Object.values(by).sort((a, b) => b.n - a.n || a.no.localeCompare(b.no, 'en', { numeric: true }));
  return doc('Room Insights', from + ' to ' + to + ' (' + days + ' days)', [table('Each room, best seller first', ['Room', 'Type', ['Nights sold', 'n'], ['Occ %', '%'], ['Room revenue', '$'], ['ADR', '$'], ['Work orders opened', 'n'], ['Days with an open work order', 'n'], ['Times cleaned', 'n'], ['Average minutes dirty to clean', 'n']],
    L.map(x => [x.no, x.type, x.n, pct(x.n, days), x.rev, per(x.rev, x.n), x.wo, x.woDays, x.mins.length, x.mins.length ? Math.round(sum(x.mins) / x.mins.length) : '']), ['Total', '', sum(L, x => x.n), pct(sum(L, x => x.n), days * L.length), sum(L, x => x.rev), per(sum(L, x => x.rev), sum(L, x => x.n)), sum(L, x => x.wo), sum(L, x => x.woDays), sum(L, x => x.mins.length), '']),
    note('Occupancy is nights sold divided by the days chosen. Cleaning times are counted from the time a room was marked Dirty to the time it was marked Clean or Ready, and exist only from the day this report was added.')]);
}
function roomStatus(core, c) {
  const cfg = core.cfg(), st = core.roomState(), inh = {}; for (const r of core.activeRes()) if (r.status === 'inhouse') inh[r.room] = r;
  const ooo = new Set(core.blocks().filter(b => b.start <= c.bdate && c.bdate <= b.end).map(b => b.room)), CN = { R: 'Clean', C: 'Clean', D: 'Dirty' }, rows = cfg.rooms.map(rm => { const s = st[rm.no] || {}, cond0 = s.cond || 'C', cond = cond0 === 'R' ? 'C' : cond0; return { rm, cond, occ: !!inh[rm.no], ooo: ooo.has(rm.no), g: inh[rm.no] ? inh[rm.no].last : '', hk: s.hk || '', dnd: !!s.dnd }; });
  const cnt = (f) => rows.filter(f).length;
  return doc('Room Status Now', 'Business date ' + c.bdate, [
    table('Counts', ['Status', ['Rooms', 'n']], [['Occupied', cnt(x => x.occ)], ['Vacant and clean', cnt(x => !x.occ && !x.ooo && x.cond !== 'D')], ['Vacant and dirty', cnt(x => !x.occ && !x.ooo && x.cond === 'D')], ['Out of order', cnt(x => x.ooo)]], ['Total rooms', rows.length]),
    table('Every room', ['Room', 'Type', ['Floor', 't'], 'Status', 'Condition', 'Guest', 'Housekeeper', 'Do not disturb'], rows.map(x => [x.rm.no, x.rm.type, x.rm.floor || '', x.ooo ? 'Out of order' : x.occ ? 'Occupied' : 'Vacant', CN[x.cond], x.g, x.hk, x.dnd ? 'Yes' : '']))]);
}

/* ---------- revenue and rates ---------- */
function budget(core, c, q) {
  const m = /^\d{4}-\d{2}$/.test(String(q.month || '')) ? q.month : c.bdate.slice(0, 7), b = RW.budgetVsActual(core, c, m), B = b.budget, dim = +K.monthEnd(m).slice(8), el = nightsBetween(b.from, b.to) + 1, A = b.actual;
  const at = agg(core, c, b.from, b.to), proj = el > 0 ? Math.round(A.roomRev / el * dim) : 0, pr = (a, t) => t ? Math.round(a / t * 1000) / 10 : '';
  const rows = [['Room revenue', B ? B.roomRev : '', A.roomRev, B ? A.roomRev - B.roomRev : '', B ? pr(A.roomRev, B.roomRev) : '', '$'], ['Occupancy %', B ? B.occ : '', A.occ, B ? Math.round((A.occ - B.occ) * 100) / 100 : '', B ? pr(A.occ, B.occ) : '', '%'], ['ADR', B ? B.adr : '', A.adr, B ? A.adr - B.adr : '', B ? pr(A.adr, B.adr) : '', '$'], ['RevPAR', B ? B.revpar : '', A.revpar, B ? A.revpar - B.revpar : '', B ? pr(A.revpar, B.revpar) : '', '$']];
  const year = m.slice(0, 4), yr = (RW.budgetVsActual && core.cfg().rules.budget.months || []).filter(x => x.month.startsWith(year)).map(x => { const z = RW.budgetVsActual(core, c, x.month); return [x.month, z.budget.roomRev, z.actual.roomRev, z.actual.roomRev - z.budget.roomRev, pr(z.actual.roomRev, z.budget.roomRev), z.actual.occ, z.budget.occ]; });
  return doc('Budget vs Actual', K.monthOf(b.from) + ': ' + b.from + ' to ' + b.to + ' (month to date)', [
    B ? null : note('No budget is set for ' + m + '. Type the targets in Setup > Night Audit > Monthly Budget.'),
    { type: 'table', heading: 'Month to date against the budget', cols: [{ h: 'Measure', k: 't' }, { h: 'Budget', k: 'x' }, { h: 'Actual', k: 'x' }, { h: 'Difference', k: 'x' }, { h: '% of budget reached', k: '%' }], rows: rows.map(r => [r[0], { v: r[1], k: r[5] }, { v: r[2], k: r[5] }, { v: r[3], k: r[5] }, r[4]]), foot: null, note: '', mixed: true },
    kv('Where the month is heading', [['Days counted', el, 'n'], ['Days in the month', dim, 'n'], ['Room revenue so far', A.roomRev, '$'], ['Room revenue if the rest of the month matches the days so far', proj, '$'], ['Budget for the month', B ? B.roomRev : '', '$'], ['Room nights sold so far', at.sold, 'n']]),
    yr.length ? table('Every month with a budget in ' + year + ' (actual is month to date for the current month)', [['Month', 't'], ['Budget room revenue', '$'], ['Actual', '$'], ['Difference', '$'], ['% reached', '%'], ['Actual occ %', '%'], ['Budget occ %', '%']], yr) : null]);
}
function sourceMix(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) }), by = ['mix', 'source', 'company', 'agent', 'channel'].includes(q.by) ? q.by : 'mix', g = {};
  for (const r of K.resOf(core, 'arrive>=? AND arrive<=?', from, to)) { const k = bizSource(r, by), o = g[k] = g[k] || { k, b: 0, nights: 0, rev: 0, com: 0, cx: 0, ns: 0 }; if (r.status === 'cancelled') { o.cx++; continue; } if (r.status === 'noshow') { o.ns++; continue; } o.b++; o.nights += r.dayUse ? 0 : nightsBetween(r.arrive, r.depart); o.rev += K.roomValue(core, r); o.com += r.commission ? r.commission.amount || 0 : 0; }
  const L = Object.values(g).sort((a, b) => b.rev - a.rev), tr = sum(L, x => x.rev), cn = { mix: 'Business source', source: 'Booking source', company: 'Company', agent: 'Travel agent', channel: 'Channel' }[by];
  return doc('Business Source Mix', 'Arrival dates ' + from + ' to ' + to + ', grouped by ' + cn.toLowerCase(), [table('Where the business comes from', [cn, ['Bookings', 'n'], ['Room nights', 'n'], ['Room revenue', '$'], ['ADR', '$'], ['Share of revenue %', '%'], ['Commission', '$'], ['Revenue after commission', '$'], ['Cancelled', 'n'], ['No shows', 'n']],
    L.map(x => [x.k, x.b, x.nights, x.rev, per(x.rev, x.nights), pct(x.rev, tr), x.com, x.rev - x.com, x.cx, x.ns]), ['Total', sum(L, x => x.b), sum(L, x => x.nights), tr, per(tr, sum(L, x => x.nights)), tr ? 100 : 0, sum(L, x => x.com), tr - sum(L, x => x.com), sum(L, x => x.cx), sum(L, x => x.ns)]),
    note('Revenue is the room charge for the whole stay at the booked rates (cancelled and no-show bookings are counted separately). Commission is what was saved on the booking: the travel agent\'s percent, or what the booking site reported or the percent set in Channels.')]);
}
function deptRev(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: c.bdate.slice(0, 8) + '01' }), kinds = core.kindOf(c), names = K.codeNames(c), by = {};
  for (const x of core.rows("SELECT code, COUNT(*) cnt, SUM(CASE WHEN amount>0 THEN amount ELSE 0 END) posted, SUM(CASE WHEN amount<0 AND substr(comment,1,4)='ADJ:' THEN amount ELSE 0 END) adj, SUM(CASE WHEN amount<0 AND substr(comment,1,4)<>'ADJ:' THEN amount ELSE 0 END) vd, SUM(amount) net FROM lines WHERE bdate>=? AND bdate<=? GROUP BY code", from, to)) by[x.code] = x;
  const grp = (label, t) => { const L = Object.keys(by).filter(k => (kinds[k] || 'ADMIN') === t).map(k => by[k]); return table(label, ['Code', 'Description', ['Lines', 'n'], ['Charges posted', '$'], ['Allowances', '$'], ['Voids and other credits', '$'], ['Net', '$']], L.map(x => [x.code, names[x.code] || x.code, x.cnt, x.posted, x.adj, x.vd, x.net]), ['Total', '', sum(L, x => x.cnt), sum(L, x => x.posted), sum(L, x => x.adj), sum(L, x => x.vd), sum(L, x => x.net)]); };
  const r = sum(Object.keys(by).filter(k => kinds[k] === 'ROOM'), k => by[k].net), o = sum(Object.keys(by).filter(k => kinds[k] === 'MISC'), k => by[k].net);
  return doc('Revenue by Department', from + ' to ' + to, [kv('Summary', [['Rooms', r, '$'], ['Other departments', o, '$'], ['Total revenue (before tax)', r + o, '$']]), grp('Rooms', 'ROOM'), grp('Other departments', 'MISC'), grp('Tax', 'TAX'),
    note('A voided charge stays in "Charges posted" and the opposite line that cancelled it is in "Voids and other credits", so "Net" is what the hotel really earned (or owes for tax).')]);
}
function linkSources(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -90) }), g = {};
  for (const r of K.resOf(core, 'arrive>=? AND arrive<=?', from, to).filter(r => /^Website/i.test(r.source || ''))) { const m = /^Website: (.+)$/.exec(r.source || ''), k = m ? m[1] : '(no link tag)', o = g[k] = g[k] || { k, b: 0, nights: 0, rev: 0, cx: 0 }; if (r.status === 'cancelled' || r.status === 'noshow') { o.cx++; continue; } o.b++; o.nights += nightsBetween(r.arrive, r.depart); o.rev += K.roomValue(core, r); }
  const L = Object.values(g).sort((a, b) => b.rev - a.rev), on = core.cfg().rules.profile && core.cfg().rules.profile.trackLinks;
  return doc('Booking Link Sources', 'Arrival dates ' + from + ' to ' + to, [on ? null : note('Link tags are not being saved. Turn on "Remember which link a booking came from" in Setup > Guests > Guest Information, and give out links ending in ?src=name.'), table('Website bookings by link tag', ['Link tag', ['Bookings', 'n'], ['Room nights', 'n'], ['Room revenue', '$'], ['Cancelled / no show', 'n']], L.map(x => [x.k, x.b, x.nights, x.rev, x.cx]), ['Total', sum(L, x => x.b), sum(L, x => x.nights), sum(L, x => x.rev), sum(L, x => x.cx)])]);
}
function rateVar(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -7) }), tolSet = q.tol != null && q.tol !== '' ? Math.round(Number(q.tol) * 100) : c.rules.audit.variance, tol = Number.isFinite(tolSet) ? tolSet : 0, byRes = {}, rows = [], zero = [], noBook = { n: 0 };
  for (const l of core.rows("SELECT l.id, l.res, l.bdate, l.amount, l.user FROM lines l WHERE l.code='RM' AND l.par='' AND l.voided IS NOT 1 AND l.amount>=0 AND substr(l.comment,1,5)<>'VOID:' AND l.bdate>=? AND l.bdate<=? ORDER BY l.id LIMIT 60000", from, to)) {
    const r = byRes[l.res] || (byRes[l.res] = core.getRes(l.res)), booked = r.bookRates ? r.bookRates[l.bdate] : null;
    if (l.amount === 0) zero.push([l.bdate, r.room, gname(r), r.conf, booked == null ? '' : booked, r.source || '', l.user]);
    if (booked == null) { noBook.n++; continue; } if (Math.abs(l.amount - booked) > tol && l.amount !== booked) rows.push([l.bdate, r.room, gname(r), r.conf, booked, l.amount, l.amount - booked, booked ? Math.round((l.amount - booked) / booked * 1000) / 10 : '', l.user]);
  }
  const live = core.activeRes().filter(r => r.status === 'inhouse' && !r.dayUse && !r.noPost && r.depart > c.bdate && core.nightRate(r, c.bdate) === 0).map(r => [r.room, gname(r), r.conf, r.arrive, r.depart, r.source || '', r.rewards ? '' : '']);
  return doc('Rate Variance and Zero-Rate Rooms', from + ' to ' + to + ' (allowed difference ' + K.usd(tol) + ')', [
    table('Nights charged at a different rate than booked', [['Night', 'd'], 'Room', 'Guest', 'Conf. #', ['Booked rate', '$'], ['Charged', '$'], ['Difference', '$'], ['Difference %', '%'], 'Posted by'], rows, ['Total (' + rows.length + ')', '', '', '', sum(rows, x => x[4]), sum(rows, x => x[5]), sum(rows, x => x[6]), '', '']),
    table('Room nights charged at $0.00', [['Night', 'd'], 'Room', 'Guest', 'Conf. #', ['Booked rate', '$'], 'Source', 'Posted by'], zero),
    table('Guests in house tonight whose rate is $0.00', ['Room', 'Guest', 'Conf. #', ['Arrive', 'd'], ['Depart', 'd'], 'Source'], live.map(x => x.slice(0, 6))),
    noBook.n ? note(noBook.n + ' room charges had no booked rate saved (stays made before this report was added), so they could not be compared.') : null]);
}

/* ---------- accounting and night audit ---------- */
export function nightAudit(core, c, q) {
  const d = K.isDate(q.from) ? q.from : morningDate(core, c), m0 = d.slice(0, 7) + '-01', y0 = RW.fyStartOf(c, d), day = agg(core, c, d, d), mtd = agg(core, c, m0, d), ytd = agg(core, c, y0, d);
  const bf = ledgerAt(core, addDays(d, -1)), cf = ledgerAt(core, d), mv = ledgerMove(core, d), au = core.one('SELECT data FROM audits WHERE bdate=?', d), a = au ? JSON.parse(au.data) : null, F = (a && a.flags) || {};
  const lg = (label, k) => [label, bf[k], mv[k].deb, mv[k].cred, cf[k] - bf[k] - mv[k].deb + mv[k].cred, cf[k]];
  const R = (label, f, k) => [label, { v: f(day), k }, { v: f(mtd), k }, { v: f(ytd), k }];
  const pays = payRows(core, c, d);
  return doc('Night Audit Report', 'Night of ' + d + (a ? '' : ' (not audited yet: figures are live)'), [
    a ? kv('The audit', [['Run by', a.by + (F.auto ? ' (automatic)' : ''), 't'], ['Run at', a.at, 'dt'], ['No shows', a.noShows || 0, 'n'], ['Late arrivals kept for the next night', (F.held || []).length, 'n'], ['Guests who did not check out', (F.notCheckedOut || []).length, 'n'], ['Rate differences flagged', (F.variances || []).length, 'n'], ['Rooms at $0', (F.zeroRate || []).length, 'n'], ['High balances flagged', (F.highBalances || []).length, 'n'], ['Unusual activity flags', (F.unusual || []).length, 'n'], ['Went ahead despite problems', F.override ? F.override.why : 'No', 't']]) : null,
    { type: 'table', heading: 'Day, month to date, year to date', cols: [{ h: '', k: 't' }, { h: 'Day', k: 'x' }, { h: 'Month to date', k: 'x' }, { h: 'Year to date', k: 'x' }], rows: [R('Rooms available', x => x.avail, 'n'), R('Rooms sold', x => x.sold, 'n'), R('Occupancy %', x => x.occ, '%'), R('ADR', x => x.adr, '$'), R('RevPAR', x => x.revpar, '$'), R('Room revenue', x => x.roomRev, '$'), R('Other revenue', x => x.otherRev, '$'), R('Tax', x => x.tax, '$'), R('Total revenue (with tax)', x => x.roomRev + x.otherRev + x.tax, '$'), R('Payments received (net)', x => -x.payments, '$')], foot: null, note: '', mixed: true },
    table('Ledgers: brought forward, moved, carried forward', ['Ledger', ['Brought forward', '$'], ['Debits (charges)', '$'], ['Credits (payments, adjustments)', '$'], ['Moved between ledgers', '$'], ['Carried forward', '$']], [lg('Guest ledger (stays that have arrived)', 'guest'), lg('Deposit ledger (stays still to come)', 'deposit'), lg('City ledger (direct-bill companies)', 'city')], ['Total', bf.guest + bf.deposit + bf.city, mv.guest.deb + mv.deposit.deb + mv.city.deb, mv.guest.cred + mv.deposit.cred + mv.city.cred, cf.guest + cf.deposit + cf.city - bf.guest - bf.deposit - bf.city - (mv.guest.deb + mv.deposit.deb + mv.city.deb) + (mv.guest.cred + mv.deposit.cred + mv.city.cred), cf.guest + cf.deposit + cf.city], 'A stay moves from the deposit ledger to the guest ledger on its arrival date, and a direct-bill payment moves money from the guest ledger to the city ledger. Those moves show in "Moved between ledgers".'),
    table('Collected this night by payment type', ['Payment', ['Count', 'n'], ['Collected', '$']], pays.map(x => [x.name, x.cnt, x.amt]), ['Total', sum(pays, x => x.cnt), sum(pays, x => x.amt)])]);
}
function closeoutDoc(core, c, q) {
  const d = K.isDate(q.from) ? q.from : morningDate(core, c), R = core.closeout2({ date: d }, c), rows = [];
  for (const g of R.groups) { rows.push([g.label, '', '', '', '', '', '']); for (const x of g.rows) rows.push([x.name + ' (' + x.code + ')', x.opening, x.today, x.adj, x.net, x.ptd, x.ytd]); rows.push(['Total for ' + g.label, g.total.opening, g.total.today, g.total.adj, g.total.net, g.total.ptd, g.total.ytd]); }
  return doc('Final Transaction Closeout', d, [table('Every posting code', ['Description', ['Opening balance', '$'], ["Today's totals", '$'], ['Adjustments', '$'], ['Net', '$'], ['Month to date', '$'], ['Year to date', '$']], rows, R.groups.length ? ['Grand total', R.grand.opening, R.grand.today, R.grand.adj, R.grand.net, R.grand.ptd, R.grand.ytd] : null)]);
}
function paymentsDoc(core, c, q) {
  const d = K.isDate(q.from) ? q.from : morningDate(core, c), R = core.shift2({ date: d }, c), users = {};
  for (const g of R.codes) for (const x of g.rows) { const u = users[x.user] = users[x.user] || { user: x.user, n: 0, amt: 0 }; u.n++; u.amt += x.amount; }
  return doc('Payments by Cashier', d, [table('By payment code', ['Code', 'Description', ['Count', 'n'], ['Total', '$']], R.codes.map(g => [g.code, g.name, g.rows.length, g.total]), ['Grand total', '', sum(R.codes, g => g.rows.length), R.grand]), table('By cashier', ['Cashier', ['Count', 'n'], ['Total', '$']], Object.values(users).map(u => [u.user, u.n, u.amt]))]);
}
function auditList(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30), max: 800 }), packs = new Set(core.rows('SELECT bdate FROM auditpack WHERE bdate>=? AND bdate<=?', from, to).map(x => x.bdate));
  const rows = core.rows('SELECT bdate, data FROM audits WHERE bdate>=? AND bdate<=? ORDER BY bdate DESC', from, to).map(x => ({ d: x.bdate, ...JSON.parse(x.data) }));
  return doc('Night Audit History', from + ' to ' + to, [table('Every night audit', [['Night', 'd'], 'Run by', ['Run at', 'dt'], ['Rooms sold', 'n'], ['Room revenue', '$'], ['ADR', '$'], ['No shows', 'n'], ['Flags', 'n'], 'Went ahead despite problems', 'Pack saved'],
    rows.map(a => { const F = a.flags || {}; return [a.d, a.by + (F.auto ? ' (automatic)' : ''), a.at, a.sold, a.roomRev, a.adr, a.noShows || 0, (F.variances || []).length + (F.zeroRate || []).length + (F.highBalances || []).length + (F.unusual || []).length + (F.notCheckedOut || []).length, F.override ? F.override.why : '', packs.has(a.d) ? 'Yes' : 'No']; }), ['Total (' + rows.length + ' nights)', '', '', sum(rows, a => a.sold), sum(rows, a => a.roomRev), '', sum(rows, a => a.noShows || 0), '', '', '']),
    note('To print everything from one night exactly as it was when the audit ran, open "Saved Night Audit Pack" and pick the date.')]);
}
export const PACK = [['nightaudit', 'Night Audit Report'], ['closeoutdoc', 'Final Transaction Closeout'], ['paymentsdoc', 'Payments by Cashier'], ['depledger', 'Guest Ledger and Deposits'], ['bookscheck', 'Books Check'], ['flash', 'Manager Flash'], ['ratevar', 'Rate Variance and Zero-Rate Rooms'], ['voids', 'Voids, Allowances and Adjustments']];
// Called by the night audit once the night's postings are done and before the date moves on: freezes the reports so any night can be printed again exactly.
export function savePack(core, c, me, d, out) {
  const docs = [], q = { from: d, to: d, date: d };
  for (const [id] of PACK) { try { const x = RUN[id](core, c, id === 'bookscheck' ? { from: addDays(d, -6), to: d } : q); docs.push({ id, ...x }); } catch (e) { docs.push({ id, title: id, sub: '', blocks: [note('This report could not be saved: ' + String(e.message || e).slice(0, 120))] }); } }
  const run = { title: 'Night Audit Run', sub: d, blocks: [kv('What the audit did', [['Room charges posted', out.posted, 'n'], ['Room revenue posted', out.revenue, '$'], ['Recurring charges posted', out.recurring || 0, 'n'], ['Extra-person, rollaway, crib and pet charges', out.extras || 0, '$'], ['No shows', (out.noShows || []).length, 'n'], ['Stays extended (not checked out)', (out.extended || []).length, 'n'], ['Late arrivals kept', (out.held || []).length, 'n'], ['Run by', me.username, 't']]),
    table('No shows', ['Guest'], (out.noShows || []).map(x => [x])), table('Not checked out', ['Room and guest'], (out.extended || []).concat(out.notCheckedOut || []).map(x => [x])), table('Late arrivals kept for the next night', ['Guest'], (out.held || []).map(x => [x])), table('Weekly guests extended another week (automatic)', ['Room and guest'], (out.weeklyExtended || []).map(x => [x])), table('Weekly guest due out \u2014 room is booked next', ['Room and guest'], (out.weeklyBlocked || []).map(x => [x]))] };
  storePack(core, d, me.username, [run].concat(docs));
}
// One row of the auditpack table stays under PACK_ROW_MAX bytes (a Durable Object row may hold 2 MB). A bigger pack goes over several rows, the way the backups table does it:
// the first row is the night itself, the next ones are "<night>#01", "<night>#02" ... whole reports in each. One single report that is too big on its own loses its last lines.
export const PACK_ROW_MAX = 900000;
const bytes = s => new TextEncoder().encode(s).length;
function fitDoc(dd, max) {
  dd = JSON.parse(JSON.stringify(dd)); let cut = false;
  while (bytes(JSON.stringify(dd)) > max) {
    let big = null; for (const b of dd.blocks || []) if (Array.isArray(b.rows) && b.rows.length > 1 && (!big || b.rows.length > big.rows.length)) big = b;
    if (!big) { dd.blocks = [note('This report was too big to keep.')]; cut = true; break; }
    big.rows = big.rows.slice(0, Math.floor(big.rows.length / 2)); cut = true;
  }
  if (cut) dd.blocks.push(note('The end of this report was left out because it was too big to keep. Run the report for this date to see everything.'));
  return dd;
}
export function packRows(docs, max) {
  max = max || PACK_ROW_MAX; const rows = []; let cur = [], len = 20;
  for (let dd of docs) {
    let n = bytes(JSON.stringify(dd)); if (n > max - 40) { dd = fitDoc(dd, max - 40); n = bytes(JSON.stringify(dd)); }
    if (cur.length && len + n + 1 > max) { rows.push(cur); cur = []; len = 20; }
    cur.push(dd); len += n + 1;
  }
  if (cur.length) rows.push(cur); return rows;
}
export function storePack(core, d, by, docs) {
  const rows = packRows(docs), at = core.clock();
  core.sql.exec('DELETE FROM auditpack WHERE bdate=? OR (bdate>? AND bdate<?)', d, d + '#', d + '$');
  try { for (let i = rows.length - 1; i >= 1; i--) core.sql.exec('INSERT INTO auditpack(bdate, at, by, data) VALUES(?,?,?,?)', d + '#' + String(i).padStart(2, '0'), at, by, JSON.stringify({ docs: rows[i] }));
    core.sql.exec('INSERT INTO auditpack(bdate, at, by, data) VALUES(?,?,?,?)', d, at, by, JSON.stringify({ docs: rows[0] || [], parts: rows.length })); }
  catch (e) { core.sql.exec('DELETE FROM auditpack WHERE bdate=? OR (bdate>? AND bdate<?)', d, d + '#', d + '$'); throw e; }   // no half pack is left behind
}
// The saved pack of one night: { at, by, docs } (all the rows put together), or null.
export function readPack(core, d) {
  const p = core.one('SELECT at, by, data FROM auditpack WHERE bdate=?', d); if (!p) return null;
  const x = JSON.parse(p.data), docs = (x.docs || []).slice();
  for (const r of core.rows('SELECT data FROM auditpack WHERE bdate>? AND bdate<? ORDER BY bdate', d + '#', d + '$')) docs.push(...(JSON.parse(r.data).docs || []));
  return { at: p.at, by: p.by, docs };
}
function auditPack(core, c, q) {
  const d = K.isDate(q.from) ? q.from : morningDate(core, c), p = readPack(core, d);
  if (!p) { const a = core.one('SELECT data FROM audits WHERE bdate=?', d); const base = a ? nightAudit(core, c, { from: d }) : null; return doc('Saved Night Audit Pack', d, [note(a ? 'No pack was saved for this night (it was audited before packs were kept). The Night Audit Report below is worked out again from the stored postings, so it can differ from what was printed then.' : 'There is no night audit for ' + d + '.')].concat(base ? base.blocks : [])); }
  const x = p, blocks = [kv('Saved when the audit ran', [['Night', d, 'd'], ['Saved at', p.at, 'dt'], ['Run by', p.by, 't']])];
  for (const dd of x.docs) { blocks.push({ type: 'note', text: dd.title.toUpperCase(), head: true }); for (const b of dd.blocks) blocks.push(b); }
  return doc('Saved Night Audit Pack', d + ' (frozen when the audit ran)', blocks);
}
export function booksCheck(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -7), max: 400 }), checks = [], bad = [];
  const diff = (name, exp, got, extra) => { checks.push([name, exp, got, got - exp, got === exp ? 'Agrees' : 'DIFFERS', extra || '']); };
  const tot = core.one('SELECT COALESCE(SUM(amount),0) n FROM lines').n, per = core.rows('SELECT l.res, SUM(l.amount) n, r.arrive a, r.status s FROM lines l JOIN res r ON r.id=l.res GROUP BY l.res'), perAll = sum(per, x => x.n);
  diff('All folio balances added up = every line ever posted', tot, perAll, 'Folios with a balance: ' + per.filter(x => x.n).length);
  const g = sum(per.filter(x => x.a <= c.bdate), x => x.n), dp = sum(per.filter(x => x.a > c.bdate), x => x.n); diff('Guest ledger + deposit ledger = all folios', tot, g + dp, 'Guest ' + K.usd(g) + ', deposits ' + K.usd(dp));
  const dbCodes = c.codes.filter(k => k.type === 'AREC').map(k => k.code), ph = dbCodes.map(() => '?').join(','), billed = dbCodes.length ? -core.one('SELECT COALESCE(SUM(l.amount),0) n FROM lines l WHERE l.code IN (' + ph + ')', ...dbCodes).n : 0, inv = core.one("SELECT COALESCE(SUM(amount),0) n FROM ar WHERE kind='invoice'").n;
  diff('Direct bill taken on folios = invoices on the city ledger', billed, inv, 'Voided direct-bill lines are not taken off the city ledger automatically; difference means a company ledger needs a correction.');
  const dbRes = dbCodes.length ? core.rows('SELECT l.res, -SUM(l.amount) n FROM lines l WHERE l.code IN (' + ph + ') GROUP BY l.res', ...dbCodes) : [], arRes = {}; for (const x of core.rows("SELECT res, SUM(amount) n FROM ar WHERE kind='invoice' AND res IS NOT NULL GROUP BY res")) arRes[x.res] = x.n;
  for (const x of dbRes) if ((arRes[x.res] || 0) !== x.n) bad.push([x.res, 'Direct bill on folio ' + K.usd(x.n) + ' but city ledger invoice ' + K.usd(arRes[x.res] || 0)]);
  const out = per.filter(x => x.s === 'out' && x.n !== 0); diff('Checked-out folios all end at zero', 0, sum(out, x => x.n), out.length + ' folios have a balance'); for (const x of out) bad.push([x.res, 'Checked out with a balance of ' + K.usd(x.n)]);
  const cx = per.filter(x => ['cancelled', 'noshow'].includes(x.s) && x.n !== 0); diff('Cancelled and no-show folios end at zero', 0, sum(cx, x => x.n), cx.length + ' folios have a balance'); for (const x of cx) bad.push([x.res, 'Cancelled or no show, balance ' + K.usd(x.n)]);
  const known = new Set(c.codes.map(k => k.code).concat((c.taxes || []).map(t => t.code))), unk = core.rows('SELECT code, SUM(amount) n, COUNT(*) k FROM lines GROUP BY code').filter(x => !known.has(x.code)); diff('Every posted line uses a posting code that is set up', 0, sum(unk, x => x.k), unk.length ? 'Unknown codes: ' + unk.map(x => x.code).join(', ') : '');
  let nAud = 0, aDiff = 0; for (const x of core.rows('SELECT bdate, data FROM audits WHERE bdate>=? AND bdate<=?', from, to)) { const a = JSON.parse(x.data); if (!a.totals) continue; nAud++; const now = {}; for (const y of core.rows('SELECT code, SUM(amount) n FROM lines WHERE bdate=? GROUP BY code', x.bdate)) now[y.code] = y.n; const was = {}; for (const y of a.totals) was[y.code] = y.n; for (const k of new Set(Object.keys(now).concat(Object.keys(was)))) if ((now[k] || 0) !== (was[k] || 0)) { aDiff++; bad.push([x.bdate, 'Code ' + k + ' was ' + K.usd(was[k] || 0) + ' when the audit ran, now ' + K.usd(now[k] || 0)]); } }
  checks.push(['Each audited night still has the totals it had at audit time (' + nAud + ' nights)', 0, aDiff, aDiff, aDiff ? 'DIFFERS' : 'Agrees', '']);
  const wrong = checks.filter(x => x[4] !== 'Agrees').length, names = {}; for (const x of bad) if (typeof x[0] === 'number') { try { const r = core.getRes(x[0]); names[x[0]] = r.room + ' ' + gname(r) + ' #' + r.conf; } catch (e) { names[x[0]] = 'Folio ' + x[0]; } }
  return doc('Books Check', from + ' to ' + to, [cards([['Result', wrong ? wrong + ' check' + (wrong === 1 ? '' : 's') + ' differ' : 'All agree', 't']]), table('Do the folios and the ledgers agree?', ['Check', ['Should be', 'x'], ['Found', 'x'], ['Difference', 'x'], 'Result', 'Notes'], checks.map((x, i) => { const m = /zero|Every posted|Each audited/.test(x[0]) ? 'n' : '$'; return [x[0], { v: x[1], k: m }, { v: x[2], k: m }, { v: x[3], k: m }, x[4], x[5]]; }), null, '', true),
    table('The folios and nights behind a difference', ['Folio or night', 'What is wrong'], bad.slice(0, 300).map(x => [typeof x[0] === 'number' ? names[x[0]] : x[0], x[1]])), note('"Differs" lines are the ones to look at before filing the night audit. Cancelled and no-show folios may legitimately hold an unpaid fee.')]);
}
function depLedger(core, c, q) {
  const inh = core.activeRes().filter(r => r.status === 'inhouse').map(r => ({ r, b: core.balance(r.id) })).sort((a, b) => b.b - a.b), dep = core.activeRes().filter(r => r.status === 'reserved').map(r => ({ r, b: core.balance(r.id) })).filter(x => x.b < 0).sort((a, b) => a.b - b.b);
  return doc('Guest Ledger and Deposit Ledger', 'Business date ' + c.bdate, [table('In-house balances, biggest first', ['Room', 'Guest', ['Arrive', 'd'], ['Depart', 'd'], ['Balance', '$']], inh.filter(x => x.b !== 0).map(x => [x.r.room, gname(x.r), x.r.arrive, x.r.depart, x.b]), ['Total owed by in-house guests', '', '', '', sum(inh, x => x.b)]),
    table('Advance deposits held for guests still to arrive', ['Conf. #', 'Guest', ['Arrives', 'd'], 'Type', ['Deposit held', '$']], dep.map(x => [x.r.conf, gname(x.r), x.r.arrive, x.r.type, -x.b]), ['Total deposits held', '', '', '', -sum(dep, x => x.b)])]);
}
function voids(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -7) }), f = q.kind || 'all', L0 = voidRows(core, c, from, to), L = f === 'all' ? L0 : L0.filter(x => ({ void: ['Void', 'Payment reversal'], adjust: ['Adjustment / allowance'], refund: ['Refund', 'Cash paid out'] }[f] || []).includes(x.kind)), names = K.codeNames(c), by = {};
  for (const x of L) { const o = by[x.user] = by[x.user] || { user: x.user, n: 0, amt: 0 }; o.n++; o.amt += x.amount; }
  return doc('Voids, Allowances and Adjustments', from + ' to ' + to, [table('Every one, with who did it and who approved', [['Date', 'd'], ['Time', 'dt'], 'What', 'Room', 'Guest', 'Conf. #', 'Posting code', ['Amount', '$'], 'Done by', 'Approved by', 'Reason', 'Comment'],
    L.map(x => [x.bdate, x.at, x.kind, x.room || '', String(x.name || '').replace(/,\s*$/, ''), x.conf || '', (names[x.code] || x.code), x.amount, x.user, x.appr || '', x.rsn || '', String(x.comment || '').replace(/^(VOID|ADJ):\s*/, '')]), ['Total (' + L.length + ')', '', '', '', '', '', '', sum(L, x => x.amount), '', '', '', '']),
    table('By person', ['Person', ['Count', 'n'], ['Total', '$']], Object.values(by).sort((a, b) => b.n - a.n).map(x => [x.user, x.n, x.amt]))]);
}
// Payments by Type (owner, Dec 10): every payment on a guest folio in the dates, for one payment type, every card, or all of them.
// The guest cell carries the stay's id ({ k: 'res', v: name, id }), so the screen makes it a link that opens the folio.
// q.pay: '' = all, 'type:CRED' = every code of that kind (all credit cards), or one payment code ('VI').
function payType(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -6) }), names = K.codeNames(c), want = String(q.pay || '');
  const codes = c.codes.filter(k => PAYK.includes(k.type) && (!want || (want.startsWith('type:') ? k.type === want.slice(5) : k.code === want))), set = new Set(codes.map(k => k.code));
  const label = !want ? 'All payment types' : want.startsWith('type:') ? ({ CASH: 'Cash and checks', CRED: 'All credit cards', AREC: 'Direct bill', GFTCRD: 'Gift cards and rewards' }[want.slice(5)] || want.slice(5)) : (names[want] || want);
  const L = set.size ? core.rows("SELECT l.id, l.res, l.bdate, l.at, l.code, l.descr, l.comment, l.amount, l.user, l.own, l.voided, r.status rstatus, r.arrive, r.depart, r.room, json_extract(r.data,'$.last') last, json_extract(r.data,'$.first') first, json_extract(r.data,'$.conf') conf FROM lines l LEFT JOIN res r ON r.id=l.res WHERE l.bdate>=? AND l.bdate<=? AND l.par='' ORDER BY l.bdate, l.at, l.id", from, to).filter(l => set.has(l.code)) : [];
  const by = {}, rows = L.map(l => {
    const com = String(l.comment || ''), rev = /^VOID:/.test(com), refund = !rev && l.amount > 0, last4 = (/…(\d{4})\b/.exec(com) || [])[1] || '', amt = -l.amount;
    const o = by[l.code] = by[l.code] || { code: l.code, n: 0, paid: 0, back: 0 }; o.n++; if (amt >= 0) o.paid += amt; else o.back += amt;
    return [l.bdate, l.at, { k: 'res', v: gname(l) || 'Stay ' + l.res, id: l.res }, l.room || '', l.conf || '', names[l.code] || l.code, last4, rev ? 'Reversed' : refund ? 'Refund' : 'Payment', amt, l.own ? '' : l.user,
      com.replace(/^VOID:\s*/, '').replace(/^…\d{4}\s*/, '')];
  });
  // The same lines for the Payments screen (hotel/app/paylist.js), as plain data. state: 'live' = stands as posted; 'gone' = later voided or changed;
  // 'rev' = the line that took one off (VOID: / EDIT #n:). The screen lists the live ones and lets a manager change or refund several at once.
  const edited = new Set(set.size ? core.rows("SELECT comment FROM lines WHERE bdate>=? AND substr(comment,1,6)='EDIT #'", from).map(x => +(/^EDIT #(\d+):/.exec(x.comment) || [])[1]) : []), types = Object.fromEntries(c.codes.map(k => [k.code, k.type]));
  const list = L.map((l, i) => { const com = String(l.comment || ''), rev = /^(VOID:|EDIT #\d+:)/.test(com);
    return { id: l.id, res: l.res, bdate: l.bdate, at: l.at, guest: rows[i][2].v, room: l.room || '', conf: l.conf || '', status: l.rstatus || '', arrive: l.arrive || '', depart: l.depart || '', code: l.code, type: types[l.code] || '', name: names[l.code] || l.code, last4: rows[i][6], amount: -l.amount, user: l.own ? '' : l.user, comment: rows[i][10].replace(/^EDIT #\d+:\s*/, ''),
      what: l.amount > 0 && !rev ? 'Refund' : 'Payment', state: rev ? 'rev' : l.voided || edited.has(l.id) ? 'gone' : 'live' }; });
  const tot = sum(L, l => -l.amount), co = set.size ? core.rows("SELECT descr, amount FROM ar WHERE kind='payment' AND bdate>=? AND bdate<=?", from, to).filter(x => set.has(String(x.descr).split(' ')[0])) : [];
  return doc('Payments by Type', label + ' · ' + from + ' to ' + to, [
    cards([['Payments listed', L.length, 'n'], ['Total collected', tot, '$']]),
    Object.keys(by).length > 1 && table('Totals by payment type', ['Payment type', ['Lines', 'n'], ['Paid', '$'], ['Refunded / reversed', '$'], ['Net', '$']], Object.values(by).sort((a, b) => (b.paid + b.back) - (a.paid + a.back)).map(o => [names[o.code] || o.code, o.n, o.paid, o.back, o.paid + o.back]), ['Total', L.length, sum(Object.values(by), o => o.paid), sum(Object.values(by), o => o.back), tot]),
    table('Every payment (click a guest to open the folio)', [['Date', 'd'], ['Time', 'dt'], 'Guest', 'Room', 'Conf. #', 'Paid with', 'Card ending', 'What', ['Amount', '$'], 'Taken by', 'Comment'], rows, ['Total (' + L.length + ')', '', '', '', '', '', '', '', tot, '', '']),
    co.length && note('Not listed here: ' + co.length + ' payment' + (co.length === 1 ? '' : 's') + ' made by companies on their direct-bill accounts (' + K.usd(-sum(co, x => x.amount)) + '). See Company Statement.')], { list });
}
function journalCode(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -1) }), names = K.codeNames(c), rows = core.rows('SELECT user, code, COUNT(*) n, SUM(amount) t FROM lines WHERE bdate>=? AND bdate<=? GROUP BY user, code ORDER BY user, code', from, to), by = {};
  for (const x of rows) (by[x.user] = by[x.user] || []).push(x);
  return doc('Journal by Cashier and Transaction Code', from + ' to ' + to, Object.keys(by).sort().map(u => table(u || '(no user)', ['Code', 'Description', ['Lines', 'n'], ['Total', '$']], by[u].map(x => [x.code, names[x.code] || x.code, x.n, x.t]), ['Total for ' + u, '', sum(by[u], x => x.n), sum(by[u], x => x.t)])).concat(rows.length ? [] : [note('Nothing was posted in these dates.')]));
}
function folioHistory(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) }), s = K.clip(q.q, 40).toUpperCase(), kinds = core.kindOf(c);
  let list = K.resOf(core, "status IN ('out') AND depart>=? AND depart<=? ORDER BY depart DESC LIMIT 3000", from, to); if (s) list = list.filter(r => (gname(r) + ' ' + r.conf + ' ' + r.room + ' ' + (r.company || '')).toUpperCase().includes(s));
  const sums = {}; for (const x of core.rows("SELECT res, SUM(CASE WHEN amount>0 THEN amount ELSE 0 END) ch, SUM(CASE WHEN amount<0 THEN amount ELSE 0 END) cr, SUM(amount) b FROM lines WHERE res IN (SELECT id FROM res WHERE status='out' AND depart>=? AND depart<=?) GROUP BY res", from, to)) sums[x.res] = x;
  const rows = list.slice(0, 1500).map(r => { const z = sums[r.id] || { ch: 0, cr: 0, b: 0 }; return [r.conf, gname(r), r.room, r.arrive, r.depart, nightsBetween(r.arrive, r.depart), r.company || '', z.ch, -z.cr, z.b, r.coBy || '']; });
  return doc('Folio History', from + ' to ' + to + (s ? ', search "' + s + '"' : ''), [table('Closed folios', ['Conf. #', 'Guest', 'Room', ['Arrived', 'd'], ['Left', 'd'], ['Nights', 'n'], 'Company', ['Charges + tax', '$'], ['Payments and credits', '$'], ['Balance', '$'], 'Checked out by'], rows, ['Total (' + rows.length + ')', '', '', '', '', sum(rows, x => x[5]), '', sum(rows, x => x[7]), sum(rows, x => x[8]), sum(rows, x => x[9]), '']), note('Print any folio again from its reservation (Find, then Folio).')]);
}
function overdue(core, c, q) {
  const B = c.rules.billing, only = q.only === '1' || q.only === true || q.only === 'true', rows = [];
  for (const co of core.companies()) {
    const ar = core.rows('SELECT bdate, amount, kind FROM ar WHERE company=? ORDER BY id', co.id); if (!ar.length) continue; const terms = co.terms != null && co.terms !== '' ? Number(co.terms) : B.terms; let credit = -sum(ar.filter(x => x.amount < 0), x => x.amount); const b = [0, 0, 0, 0, 0]; let oldest = '', billed90 = 0;
    for (const x of ar.filter(x => x.amount > 0)) { if (nightsBetween(x.bdate, c.bdate) <= 90) billed90 += x.amount; const pay = Math.min(credit, x.amount); credit -= pay; const open = x.amount - pay; if (!open) continue; const dueOn = addDays(x.bdate, terms), late = nightsBetween(dueOn, c.bdate) - B.grace; b[late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4] += open; if (late > 0 && (!oldest || dueOn < oldest)) oldest = dueOn; }
    const bal = sum(b) - credit; if (!bal && !ar.length) continue; if (only && !(b[1] + b[2] + b[3] + b[4])) continue;
    rows.push({ name: co.name, terms, b, credit, bal, oldest, dso: billed90 ? Math.round(Math.max(bal, 0) / billed90 * 90) : '' });
  }
  rows.sort((a, z) => z.bal - a.bal); const T = i => sum(rows, x => x.b[i]);
  return doc('Overdue by Company', 'As of ' + c.bdate + (only ? ' (overdue only)' : ''), [table('Direct-bill companies, aged from the day each bill was due', ['Company', ['Terms (days)', 'n'], ['Not yet due', '$'], ['1-30 days late', '$'], ['31-60 days late', '$'], ['61-90 days late', '$'], ['Over 90 days late', '$'], ['Unapplied credit', '$'], ['Balance', '$'], ['Oldest due date', 'd'], ['Days sales outstanding', 'n']],
    rows.map(x => [x.name, x.terms, x.b[0], x.b[1], x.b[2], x.b[3], x.b[4], x.credit, x.bal, x.oldest, x.dso]), ['Total', '', T(0), T(1), T(2), T(3), T(4), sum(rows, x => x.credit), sum(rows, x => x.bal), '', '']), note('Days sales outstanding = balance owed divided by what was billed in the last 90 days, times 90. Payments pay off the oldest bills first. "Days late" start after the terms and the days of grace in Setup.')]);
}
function companyStmt(core, c, q) {
  const co = core.company(q.company), m = /^\d{4}-\d{2}$/.test(String(q.month || '')) ? q.month : K.monthOf(c.bdate); if (!co) return doc('Company Statement', '', [note('Pick a company on the options page.')]);
  const a = m + '-01', z = K.monthEnd(m), op = core.one('SELECT COALESCE(SUM(amount),0) n FROM ar WHERE company=? AND bdate<?', co.id, a).n, rows = core.rows('SELECT * FROM ar WHERE company=? AND bdate>=? AND bdate<=? ORDER BY id', co.id, a, z), cl = op + sum(rows, x => x.amount);
  return doc('Company Statement: ' + co.name, 'Month of ' + m, [kv('Account', [['Company', co.name, 't'], ['Address', co.address || '', 't'], ['Payment terms (days)', co.terms != null && co.terms !== '' ? Number(co.terms) : c.rules.billing.terms, 'n'], ['Balance at the start of the month', op, '$']]),
    table('This month', [['Date', 'd'], 'What', ['Billed', '$'], ['Paid', '$'], 'By'], rows.map(x => [x.bdate, x.descr, x.amount > 0 ? x.amount : '', x.amount < 0 ? -x.amount : '', x.user || '']), ['Total', '', sum(rows.filter(x => x.amount > 0), x => x.amount), -sum(rows.filter(x => x.amount < 0), x => x.amount), '']), kv('Balance', [['Balance at the end of the month', cl, '$']])]);
}
function reminders(core, c) {
  const B = c.rules.billing, rows = [];
  for (const co of core.companies()) { if (co.inactive) continue; const od = RW.overdue(core, c, co); if (!od.amount) continue; const late = nightsBetween(od.oldest, c.bdate) - od.terms, last = co.lastReminder || { at: 0, n: 0 }; rows.push([co.name, od.amount, od.oldest, late, late > 60 ? 'Final notice' : late > 30 ? 'Second notice' : 'First reminder', last.n, last.at || 0, co.email ? 'Yes' : 'No e-mail on file', B.reminders ? 'Automatic' : 'Off (send by hand)']); }
  rows.sort((a, b) => b[3] - a[3]);
  return doc('Payment Reminders', 'As of ' + c.bdate, [table('Companies with bills past due', ['Company', ['Overdue', '$'], ['Oldest bill dated', 'd'], ['Days past terms', 'n'], 'Stage', ['Reminders sent', 'n'], ['Last sent', 'dt'], 'E-mail', 'Reminders'], rows, ['Total', sum(rows, x => x[1]), '', '', '', '', '', '', ''])]);
}
function acctExport(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: c.bdate.slice(0, 8) + '01' }), kinds = core.kindOf(c), names = K.codeNames(c), rows = [], bal = {};
  for (const x of core.rows('SELECT bdate, code, SUM(amount) n FROM lines WHERE bdate>=? AND bdate<=? GROUP BY bdate, code ORDER BY bdate, code', from, to)) {
    const k = kinds[x.code] || 'ADMIN'; if (!x.n) continue; const memo = k === 'TAX' ? 'Tax collected' : PAYK.includes(k) ? 'Payments' : k === 'ADMIN' ? 'Administrative' : 'Sales', acct = k === 'TAX' ? 'Tax payable: ' + names[x.code] + ((c.taxes.find(t => t.code === x.code) || {}).jur ? ' (' + c.taxes.find(t => t.code === x.code).jur + ')' : '') : PAYK.includes(k) ? (k === 'AREC' ? 'Accounts receivable (city ledger)' : 'Cash and cards: ' + names[x.code]) : (k === 'ROOM' ? 'Room revenue: ' : k === 'MISC' ? 'Other revenue: ' : 'Adjustments: ') + names[x.code];
    // charges and tax are credits (they raise income and tax owed); payments are debits (they bring money in)
    const v = Math.abs(x.n), isCredit = x.n > 0;
    rows.push([x.bdate, acct, isCredit ? 0 : v, isCredit ? v : 0, memo]); bal[x.bdate] = (bal[x.bdate] || 0) + (isCredit ? v : -v);
  }
  const out = []; for (const d of [...new Set(rows.map(r => r[0]))]) { for (const r of rows.filter(x => x[0] === d)) out.push(r); const b = bal[d]; out.push([d, 'Guest ledger (change for the day)', b > 0 ? b : 0, b < 0 ? -b : 0, 'Balancing line: charges not yet paid']); }
  const D = sum(out, x => x[2]), Cr = sum(out, x => x[3]);
  return doc('Accounting Export', from + ' to ' + to + ' (a daily journal any bookkeeping program can import as CSV)', [table('Journal lines', [['Date', 'd'], 'Account', ['Debit', '$'], ['Credit', '$'], 'Memo'], out, ['Total', '', D, Cr, D === Cr ? 'Debits equal credits' : 'DIFFERENT']), note('For each day: sales and tax are credits, payments are debits, and the "guest ledger" line balances the day. Ledger Desk does the books; this is the bridge.')]);
}
function cashOutlook(core, c, q) {
  const days = [5, 15, 30].includes(+q.days) ? +q.days : 15, to = addDays(c.bdate, days - 1), B = c.rules.billing, by = {}; for (let d = c.bdate; d <= to; d = addDays(d, 1)) by[d] = { g: 0, co: 0 };
  for (const r of core.activeRes().filter(r => r.status === 'inhouse')) { const b = core.balance(r.id), d = r.depart < c.bdate ? c.bdate : r.depart; if (b > 0 && by[d]) by[d].g += b; }
  for (const co of core.companies()) { const terms = co.terms != null && co.terms !== '' ? Number(co.terms) : B.terms, ar = core.rows('SELECT bdate, amount FROM ar WHERE company=? ORDER BY id', co.id); let credit = -sum(ar.filter(x => x.amount < 0), x => x.amount); for (const x of ar.filter(x => x.amount > 0)) { const pay = Math.min(credit, x.amount); credit -= pay; const open = x.amount - pay; if (!open) continue; const due = addDays(x.bdate, terms + B.grace), d = due < c.bdate ? c.bdate : due; if (by[d]) by[d].co += open; } }
  let run = 0; const rows = Object.entries(by).map(([d, x]) => { run += x.g + x.co; return [d, K.dowName(d), x.g, x.co, x.g + x.co, run]; });
  return doc('Cash Outlook (money coming in)', 'Next ' + days + ' days', [table('Expected money in', [['Date', 'd'], 'Day', ['Guests settling at check-out', '$'], ['Company bills falling due', '$'], ['Total in', '$'], ['Running total', '$']], rows, ['Total', '', sum(rows, x => x[2]), sum(rows, x => x[3]), sum(rows, x => x[4]), '']), note('Only money coming in is shown: balances of guests due out and company bills falling due (overdue ones are counted today). Hotel Desk does not hold supplier bills, so money going out is not in this report. Use Ledger Desk for that.')]);
}
function fxLog(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) }), L = core.rows("SELECT l.*, r.room, r.name FROM lines l LEFT JOIN res r ON r.id=l.res WHERE l.bdate>=? AND l.bdate<=? AND (l.code='FXA' OR l.comment GLOB '[A-Z][A-Z][A-Z] [0-9]*') ORDER BY l.id", from, to);
  const pays = L.filter(x => x.code !== 'FXA'), fx = L.filter(x => x.code === 'FXA');
  return doc('Foreign Currency Log', from + ' to ' + to, [table('Foreign cash taken', [['Date', 'd'], ['Time', 'dt'], 'Room', 'Guest', 'Foreign amount and rate', ['Dollars credited', '$'], 'Taken by'], pays.map(x => [x.bdate, x.at, x.room || '', String(x.name || '').replace(/,\s*$/, ''), String(x.comment).replace(/^[^ ]+ /, (m) => m).split(' · ')[0], -x.amount, x.user]), ['Total', '', '', '', '', -sum(pays, x => x.amount), '']), table('Exchange margin kept by the hotel', [['Date', 'd'], 'Room', 'Comment', ['Margin', '$']], fx.map(x => [x.bdate, x.room || '', x.comment, x.amount]), ['Total', '', '', sum(fx, x => x.amount)])]);
}
function laundry(core, c, q) {
  const { from, to } = K.span(q, c, { defFrom: addDays(c.bdate, -30) }), L = core.rows("SELECT l.*, r.room, r.name FROM lines l LEFT JOIN res r ON r.id=l.res WHERE l.code='LV' AND l.par='' AND l.bdate>=? AND l.bdate<=? ORDER BY l.id", from, to), by = {};
  for (const x of L) { const o = by[x.bdate] = by[x.bdate] || { n: 0, amt: 0 }; o.n++; o.amt += x.amount; }
  return doc('Laundry and Valet', from + ' to ' + to, [table('By day', [['Date', 'd'], ['Orders', 'n'], ['Charged', '$']], Object.entries(by).map(([d, x]) => [d, x.n, x.amt]), ['Total', sum(L, () => 1), sum(L, x => x.amount)]), table('Every charge', [['Date', 'd'], 'Room', 'Guest', 'Comment', ['Amount', '$'], 'Posted by'], L.map(x => [x.bdate, x.room || '', String(x.name || '').replace(/,\s*$/, ''), x.comment, x.amount, x.user]))]);
}

/* ---------- the list of reports ---------- */
const DATES = [{ k: 'from', t: 'date', l: '*Start Date:' }, { k: 'to', t: 'date', l: 'End Date:' }], DAY = l => [{ k: 'from', t: 'date', l: l || 'Date:' }];
const RUN = { flash, ownerview: ownerView, forecast, monthgrid: monthGrid, earlydep: earlyDep, arrsource: arrBySource, inhtype: inhByType, handover, roominsight: roomInsight, roomstatus: roomStatus, budget, sourcemix: sourceMix, deptrev: deptRev, linksrc: linkSources, ratevar: rateVar,
  nightaudit: nightAudit, closeoutdoc: closeoutDoc, paymentsdoc: paymentsDoc, auditlist: auditList, auditpack: auditPack, bookscheck: booksCheck, depledger: depLedger, voids, paytype: payType, journalcode: journalCode, folios: folioHistory, overdue, compstmt: companyStmt, reminders, acctexport: acctExport, cashoutlook: cashOutlook, fxlog: fxLog, laundry, ...R2.RUN };
export const CATALOG = [
  { id: 'flash', lastDay: 1, cat: 'Front Desk Reports', name: 'Manager Flash', desc: 'The one-page morning report: yesterday and the month so far, the last 14 days, the front desk now, what was collected, money owed and the next 7 days.', who: 'desk', opts: DAY('Day:'), top: 1 },
  { id: 'ownerview', cat: 'Front Desk Reports', name: 'Owner View (phone page)', desc: 'The main figures in one column that reads well on a phone: revenue, occupancy, who owes money, the next 7 days and the last five audits.', who: 'boss', opts: [{ k: 'mode', t: 'select', l: 'Show:', o: [['yesterday', 'Last audited day'], ['today', 'Today so far'], ['mtd', 'Month to date']], d: 'yesterday' }], top: 1 },
  { id: 'earlydep', cat: 'Front Desk Reports', name: 'Early Departures', desc: 'Guests who checked out before their booked date, the nights lost and any early-departure fee.', who: 'desk', opts: DATES, back: 30 },
  { id: 'arrsource', cat: 'Front Desk Reports', name: 'Arrivals by Source', desc: 'Arrivals in the dates chosen, grouped by where the booking came from, with nights, guests and revenue.', who: 'desk', opts: DATES, fwd: 7 },
  { id: 'inhtype', cat: 'Front Desk Reports', name: 'In House by Room Type', desc: 'Guests in the rooms, grouped by room type: rooms, guests, revenue and balances.', who: 'desk', opts: DAY() },
  { id: 'handover', cat: 'Front Desk Reports', name: 'Shift Handover', desc: 'What each cashier shift handed over: opening cash, cash taken, counted, over or short, who approved it and the handover note.', who: 'desk', opts: DATES, back: 7 },
  { id: 'roominsight', cat: 'Front Desk Reports', name: 'Room Insights', desc: 'Which rooms sell the most and the least, work orders per room and how long a room takes to clean.', who: 'desk', opts: DATES, back: 90, endBack: 1 },
  { id: 'roomstatus', cat: 'Front Desk Reports', name: 'Room Status Now', desc: 'Every room right now: occupied, vacant, out of order, and its cleaning condition, with counts.', who: 'desk', opts: [] },
  { id: 'forecast', cat: 'Revenue and Rates Reports', name: 'Occupancy Forecast (7 / 30 / 90 days)', desc: 'Percent full for each coming day from the reservations on the books, beside what the hotel did on the same days last year.', who: 'desk', opts: [{ k: 'days', t: 'select', l: 'Days ahead:', o: [['7', '7 days'], ['30', '30 days'], ['90', '90 days']], d: '30' }] },
  { id: 'monthgrid', cat: 'Revenue and Rates Reports', name: 'Occupancy and Revenue by Day', desc: 'A grid with a line for every day: rooms sold, occupancy, ADR, RevPAR, revenue and allowances, with totals.', who: 'desk', opts: DATES, monthStart: 1 },
  { id: 'budget', cat: 'Revenue and Rates Reports', name: 'Budget vs Actual', desc: 'Month to date against the monthly budget for room revenue, occupancy, ADR and RevPAR, with the difference and where the month is heading.', who: 'boss', opts: [{ k: 'month', t: 'month', l: 'Month:' }] },
  { id: 'sourcemix', cat: 'Revenue and Rates Reports', name: 'Business Source Mix', desc: 'Where the business comes from (website, Expedia, Booking.com, Agoda, walk-in, company, travel agent): bookings, nights, revenue, commission and share.', who: 'boss', opts: DATES.concat([{ k: 'by', t: 'select', l: 'Group by:', o: [['mix', 'Business source'], ['source', 'Booking source'], ['channel', 'Channel'], ['company', 'Company'], ['agent', 'Travel agent']], d: 'mix' }]), back: 30 },
  { id: 'deptrev', cat: 'Revenue and Rates Reports', name: 'Revenue by Department', desc: 'Rooms and each other department by posting code: charges, allowances, voids and net revenue.', who: 'boss', opts: DATES, monthStart: 1 },
  { id: 'linksrc', cat: 'Revenue and Rates Reports', name: 'Booking Link Sources', desc: 'Website bookings by the link tag they came from (for example your Facebook page).', who: 'boss', opts: DATES, back: 90 },
  { id: 'ratevar', cat: 'Revenue and Rates Reports', name: 'Rate Variance and Zero-Rate Rooms', desc: 'Room nights charged at a rate different from the booked rate, and rooms charged at $0.00.', who: 'audit', opts: DATES.concat([{ k: 'tol', t: 'money', l: 'Allowed difference ($):', d: '' }]), back: 7 },
  { id: 'nightaudit', lastDay: 1, cat: 'Accounting Reports', name: 'Night Audit Report', desc: 'The night in one report: day, month and year side by side, the three ledgers brought forward and carried forward, and what was collected.', who: 'audit', opts: DAY('Night:') },
  { id: 'auditlist', cat: 'Accounting Reports', name: 'Night Audit History', desc: 'Every night audit: who ran it, rooms, revenue, no shows, flags and whether its pack was saved.', who: 'audit', opts: DATES, back: 30 },
  { id: 'auditpack', lastDay: 1, cat: 'Accounting Reports', name: 'Saved Night Audit Pack', desc: 'Print any past night exactly as it was when the audit ran: audit report, closeout, payments, ledgers, books check, flash and exceptions.', who: 'audit', opts: DAY('Night:') },
  { id: 'bookscheck', cat: 'Accounting Reports', name: 'Books Check', desc: 'Proves the folios and the ledgers agree, and lists every folio or night that does not.', who: 'audit', opts: DATES, back: 7, top: 1 },
  { id: 'depledger', cat: 'Accounting Reports', name: 'Guest Ledger and Deposit Ledger', desc: 'Who owes what in house, biggest first, and the advance deposits held for guests still to arrive.', who: 'desk', opts: [] },
  { id: 'voids', cat: 'Accounting Reports', name: 'Voids, Allowances and Adjustments', desc: 'Every void, allowance, adjustment, refund and paid-out with who did it, who approved it and why.', who: 'boss', opts: DATES.concat([{ k: 'kind', t: 'select', l: 'Show:', o: [['all', 'Everything'], ['void', 'Voids and reversals'], ['adjust', 'Adjustments and allowances'], ['refund', 'Refunds and paid-outs']], d: 'all' }]), back: 7, top: 1 },
  { id: 'paytype', cat: 'Accounting Reports', name: 'Payments by Type (Cash, Visa, MC, Amex…)', desc: 'Every payment guests made in the dates chosen, for one payment type, all credit cards or everything. Click a guest to open the folio.', who: 'owner', opts: DATES.concat([{ k: 'pay', t: 'select', l: 'Payment type:', o: 'paytypes', d: '' }]), back: 6, top: 1 },
  { id: 'journalcode', cat: 'Accounting Reports', name: 'Journal by Cashier and Code', desc: 'The money by person and posting code: how many lines and the total.', who: 'boss', opts: DATES, back: 1 },
  { id: 'folios', cat: 'Accounting Reports', name: 'Folio History', desc: 'Closed folios in the dates chosen, with charges, payments and who checked the guest out. Search by name, room, conf. # or company.', who: 'desk', opts: DATES.concat([{ k: 'q', t: 'text', l: 'Search:' }]), back: 30 },
  { id: 'acctexport', cat: 'Accounting Reports', name: 'Accounting Export', desc: 'A daily journal (sales, tax and payments as debits and credits) for bookkeeping software. Choose CSV to save it.', who: 'boss', opts: DATES, monthStart: 1 },
  { id: 'cashoutlook', cat: 'Accounting Reports', name: 'Cash Outlook (money coming in)', desc: 'Money expected in over the next 5, 15 or 30 days: guest balances at check-out and company bills falling due.', who: 'boss', opts: [{ k: 'days', t: 'select', l: 'Days:', o: [['5', '5 days'], ['15', '15 days'], ['30', '30 days']], d: '15' }] },
  { id: 'fxlog', cat: 'Accounting Reports', name: 'Foreign Currency Log', desc: 'Foreign cash taken at the desk, the rate used, the dollars credited and the margin the hotel kept.', who: 'boss', opts: DATES, back: 30 },
  { id: 'laundry', cat: 'Accounting Reports', name: 'Laundry and Valet', desc: 'Laundry and valet orders charged to rooms, by day and one by one.', who: 'desk', opts: DATES, back: 30 },
  { id: 'overdue', cat: 'Accounts Receivable Reports', name: 'Overdue by Company', desc: 'Direct-bill companies aged from the day each bill was due, with days sales outstanding.', who: 'boss', opts: [{ k: 'only', t: 'check', l: 'Only companies with overdue bills:', d: false }] },
  { id: 'compstmt', cat: 'Accounts Receivable Reports', name: 'Company Statement (monthly bill)', desc: 'A company\'s bills and payments for one month, with the opening and closing balance.', who: 'boss', opts: [{ k: 'company', t: 'select', l: 'Company:', o: 'companies', d: '' }, { k: 'month', t: 'month', l: 'Month:' }] },
  { id: 'reminders', cat: 'Accounts Receivable Reports', name: 'Payment Reminders', desc: 'Companies with bills past due, how late they are, the reminder stage and how many reminders went out.', who: 'boss', opts: [] },
  ...R2.CATALOG];
// who may open a report: desk = everyone; audit = owner, manager, night auditor; boss = owner or manager; owner = the owner only (owner's choice, Dec 13 2026: Payments by Type)
// me.can (Setup > Logins switches, Dec 20 2026): "See manager reports" opens the manager reports, "Run the night audit" the audit reports. Owner-only stays owner-only.
const canOpen = (e, me) => e.who === 'desk' || (e.who === 'audit' && (['owner', 'manager', 'night'].includes(me.role) || !!(me.can && (me.can.audit || me.can.reports)))) || (e.who === 'boss' && (['owner', 'manager'].includes(me.role) && !(me.can && me.can.reports === false) || !!(me.can && me.can.reports))) || (e.who === 'owner' && me.role === 'owner');
export const metaFor = me => CATALOG.filter(x => !x.hidden && canOpen(x, me)).map(({ id, cat, name, desc, opts, back, fwd, endBack, monthStart, top, lastDay }) => ({ id, cat, name, desc, opts, back, fwd, endBack, monthStart, top, lastDay }));
// Runs a report. Returns null when the name is not one of these. `me` is checked against who may see it.
export function run(core, c, q, me) {
  const e = CATALOG.find(x => x.id === q.name) || (q.name === 'closeoutdoc' || q.name === 'paymentsdoc' || q.name === 'depledger' ? { who: 'audit' } : null); if (!e || !RUN[q.name]) return null;
  if (!canOpen(e, me)) throw K.err(403, 'Only ' + (e.who === 'owner' ? 'the owner' : e.who === 'boss' ? 'the owner or a manager' : 'the owner, a manager or the night auditor') + ' can open this report.');
  return RUN[q.name](core, c, q, me);
}
