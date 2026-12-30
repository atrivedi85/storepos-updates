// Hotel Desk: "Ask Hotel Desk" (the assistant, Part 2). A person types a question in plain words ("who was in room 155 in December?").
// The owner's AI PC (the same text job AI Check-in uses) only turns the sentence into ONE request from the fixed list TOOLS below:
//   {"tool": "find_stays", "params": {"room": "155", "from": "2026-12-01", "to": "2026-12-31"}}
// THIS file then checks every parameter, runs the request here on the website's own data (read only, no SQL from the AI, no writes), as the person who asked:
// housekeeping logins get nothing; reports follow the same who-may-open-it rule as the Reports screen; only this hotel's data is ever reachable.
// The answer is a real list or table made from the stored data. The AI never sees the answer and never writes a number: the one-line summary is built here.
// No card data: only the fields named below leave the database, and any long run of digits in a report is blanked as a last safety net.
import { addDays, clip, now, err, isDate } from './hotel-rules.js';
import * as RP from './hotel-reports.js';
import * as LR from './hotel-learn.js';
import * as HP from './hotel-help.js';
import * as ACT from './hotel-act.js';
import * as OC from './hotel-otachat.js';
import * as MORE from './hotel-actmore.js';
import * as BOTH from './hotel-actboth.js';
import { otaWarn } from './hotel-actcards.js';

const HK = ['hk', 'hks'];
export const assistAllowed = me => !!(me && me.role && !HK.includes(me.role));
export const MAX_ROWS = 100;
const nightsBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const dg = s => String(s || '').replace(/\D/g, '');
const STATUS = { reserved: 'Reserved', inhouse: 'In house', out: 'Checked out', cancelled: 'Cancelled', noshow: 'No show' };

/* ---------- the fixed list the AI chooses from ---------- */
export const TOOLS = {
  find_stays: { about: 'Stays (reservations) that touch a date range. Use for "who was in room 155 in December", "stays for John Smith", "stays for company Acme".', params: 'room, from, to, guest (name or phone), company, status (stayed | any | in_house | checked_out | reserved | cancelled | no_show)' },
  find_guests: { about: 'Customers (guests) who stayed in a date range, with how many stays and nights. Use for "customers who stayed between Dec 1 and Dec 15".', params: 'from, to, guest (name or phone)' },
  day_list: { about: 'Who arrives, leaves, is in house or checked out on one day.', params: 'kind (arrivals | departures | in_house | checked_out), date' },
  balances: { about: 'Guests who owe money (a balance on the folio).', params: 'scope (in_house | all)' },
  hotel_numbers: { about: 'Rooms sold, occupancy, ADR, RevPAR and revenue for a date range. Use for "how many rooms did we sell last week and the revenue".', params: 'from, to' },
  housekeeping: { about: 'Room cleaning status. Use for "which rooms are dirty", "rooms that are clean but not ready", "ready rooms", "rooms out of order", "who cleaned rooms yesterday".', params: 'kind (dirty | clean | ready | out_of_order | cleaned), date (only for cleaned)' },
  dnr_search: { about: 'Search the hotel\'s Do Not Rent list by a guest name. Use for "is John Smith on the do not rent list", "who is on the do not rent list". Leave name out to list everyone (first 100).', params: 'name' },
  weekly_due: { about: 'Weekly (long stay) guests in house whose stay ends within the next few days, so they are due to extend or leave. Use for "which weekly guests are due this week".', params: 'days (1 to 14, default 7)' },
  revenue_by_type: { about: 'Room revenue and room nights for each room type for a date range. Use for "revenue by room type last month".', params: 'from, to' },
  do_action: { about: 'The employee wants something DONE (not looked up): check in or check out a guest, extend a stay, move a guest to another room, post a charge (one time or every night), take a payment, give a refund, mark rooms clean/dirty/ready, take a room out of order, cancel a reservation, mark a no show, or check a guest out and straight back in on a NEW folio with a new confirmation number (recheck: "check out and re-check in 105 and move the deposit"). Nothing is changed until the employee presses Confirm.', params: 'action (check_in | check_out | extend | move | post_charge | take_payment | refund | room_status | out_of_order | cancel_res | no_show | recheck), room, to (new room for move), rooms (list, for room_status / out_of_order), nights, until (weekday name, for "stay till Friday"), days, amount (dollars), method (payment type code or name), code (charge code or name), last4, recurring (true/false), cond (clean | dirty | ready), reason, name (guest name when no room), move (recheck only: false when the deposit or balance must stay on the old folio; for recheck, amount = a damages charge)' },
  how_to: { about: 'The employee asks HOW to do something in Hotel Desk ("how do I refund", "where do I close my shift", "how to move a guest"). Pick the topic id from HELP.', params: 'topic (an id from HELP)' },
  run_report: { about: 'Open one of the hotel\'s reports (the list is under REPORTS). Use for "run the night audit report for Dec 1", "manager flash for yesterday".', params: 'report (an id from REPORTS), from, to' },
};
const clipDate = (v, name) => { if (v == null || v === '') return ''; if (!isDate(v)) throw err(400, 'I could not understand the date for "' + name + '". Try writing it like 2026-12-01.'); return v; };
const dshort = d => { const [y, m, x] = d.split('-'); return ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m] + ' ' + +x + ', ' + y; };
const range = (p, c, dflt) => { let from = clipDate(p.from, 'from'), to = clipDate(p.to, 'to'); if (!from && !to) { from = dflt ? dflt[0] : ''; to = dflt ? dflt[1] : ''; } if (from && !to) to = from; if (to && !from) from = to; if (from && to < from) [from, to] = [to, from]; if (from && nightsBetween(from, to) > 732) throw err(400, 'That is more than two years. Ask for a shorter time.'); return { from, to }; };
const said = r => r.from ? (r.from === r.to ? dshort(r.from) : dshort(r.from) + ' to ' + dshort(r.to)) : 'any date';
const nm = r => (r.last || '') + (r.first ? ', ' + r.first : '');

function allowedReports(me) { return RP.metaFor(me).filter(x => x.id !== 'compstmt' && x.id !== 'auditpack').map(x => ({ id: x.id, name: x.name, takes: (x.opts || []).some(o => o.k === 'from' && (x.opts || []).some(p => p.k === 'to')) ? 'dates' : (x.opts || []).some(o => o.k === 'from') ? 'day' : 'none' })); }

// The words the AI PC gets: the list above, the reports this person may open, today's date. Nothing about guests.
export function promptFor(c, me, text) {
  const tools = Object.entries(TOOLS).map(([k, t]) => '- ' + k + ': ' + t.about + ' Params: ' + t.params).join('\n');
  const reps = allowedReports(me).map(x => x.id + ' = ' + x.name + ' (' + x.takes + ')').join('\n');
  return { question: 'A hotel employee asked: "' + String(text).replace(/"/g, "'") + '"\nPick the ONE tool from TOOLS that answers it and reply with ONLY one JSON object and no other words, like {"tool":"find_stays","params":{"room":"155","from":"2026-12-01","to":"2026-12-31"}}. Dates are written YYYY-MM-DD; work them out from TODAY ("last week" is the 7 days before this week, "December" with no year is the nearest December, "in December" is the 1st to the 31st). Leave out a param that was not asked for. If no tool fits, reply {"tool":"none"}. Never invent a tool name.',
    context: 'TODAY: ' + c.bdate + '\nTOOLS:\n' + tools + '\nREPORTS:\n' + reps + '\nHELP:\n' + HP.topicsFor(me).map(t => t.id + ' = ' + t.title).join('\n') };
}
const parseJson = t => { t = String(t || ''); try { return JSON.parse(t); } catch (e) { const m = /\{[\s\S]*\}/.exec(t); if (m) { try { return JSON.parse(m[0]); } catch (x) { /* none */ } } return null; } };

/* ---------- the tools (read only) ---------- */
const stayRow = (core, r, money) => ({ id: r.id, conf: r.conf, name: nm(r), room: r.room || '', arrive: r.arrive, depart: r.depart, nights: nightsBetween(r.arrive, r.depart), status: STATUS[r.status] || r.status, company: r.company || '', ...(money ? { balance: core.balance(r.id) } : {}) });
function guestOk(q) { const t = String(q || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean), d = dg(q); return r => { if (!t.length) return true; if (d.length >= 7 && dg(r.phone).endsWith(d.slice(-10))) return true; const h = ' ' + [r.last, r.first, r.company].join(' ').toLowerCase().replace(/[^a-z0-9 ]+/g, ' '); return t.every(w => h.includes(' ' + w) || (w.length >= 3 && h.includes(w))); }; }
function staysIn(core, f, t) { return (f ? core.rows('SELECT data FROM res WHERE arrive<=? AND depart>? ORDER BY arrive, id LIMIT 4000', t, f) : core.rows('SELECT data FROM res ORDER BY arrive DESC, id DESC LIMIT 4000')).map(x => JSON.parse(x.data)); }
const STATUS_MAP = { stayed: ['reserved', 'inhouse', 'out'], any: null, in_house: ['inhouse'], checked_out: ['out'], reserved: ['reserved'], cancelled: ['cancelled'], no_show: ['noshow'] };

const RUNNERS = {
  do_action(core, c, me, p) { const x = ACT.fromAi(p, c); if (!x) throw err(400, 'I did not understand what to do. Try for example "check out 202" or "refund $40 on 108".'); return { ...otaWarn(core, c, ACT.card(core, c, me, x)), total: 1 }; },
  how_to(core, c, me, p) { const tp = HP.topicsFor(me).find(t => t.id === p.topic); if (!tp) throw err(400, 'I do not have steps for that yet. Ask a manager, or try other words.'); return { ...HP.answer(tp), total: 1 }; },
  find_stays(core, c, me, p) {
    const { from, to } = range(p, c), room = clip(p.room, 10), guest = clip(p.guest, 60), company = clip(p.company, 60).toLowerCase(), st = Object.prototype.hasOwnProperty.call(STATUS_MAP, p.status) ? p.status : 'stayed', allow = STATUS_MAP[st];
    if (!room && !guest && !company && !from) throw err(400, 'Tell me a room, a guest, a company or a date.');
    const ok = guestOk(guest); const list = staysIn(core, from, to).filter(r => (!room || String(r.room || '').toLowerCase() === room.toLowerCase()) && (!allow || allow.includes(r.status)) && (!company || String(r.company || '').toLowerCase().includes(company)) && ok(r));
    const parts = [room && 'room ' + room, guest && 'guest "' + guest + '"', company && 'company "' + company + '"', from && said({ from, to })].filter(Boolean);
    return { asked: 'Stays: ' + parts.join(', '), stays: list.slice(0, MAX_ROWS).map(r => stayRow(core, r, true)), total: list.length, summary: list.length ? list.length + (list.length === 1 ? ' stay' : ' stays') + ' found.' + (list.length > MAX_ROWS ? ' Showing the first ' + MAX_ROWS + '.' : '') : 'No stays found for that.' };
  },
  find_guests(core, c, me, p) {
    const { from, to } = range(p, c), guest = clip(p.guest, 60); if (!from && !guest) throw err(400, 'Tell me the dates or a name.');
    const ok = guestOk(guest), by = new Map();
    for (const r of staysIn(core, from, to).filter(r => ['inhouse', 'out', 'reserved'].includes(r.status) && ok(r))) {
      const key = dg(r.phone).length >= 7 ? 'p' + dg(r.phone).slice(-10) : (r.guestId ? 'i' + String(r.guestId).toLowerCase() : 'n' + (r.last + '|' + r.first).toLowerCase()); const g = by.get(key) || { name: nm(r), phone: r.phone || '', stays: 0, nights: 0, last: '', rooms: new Set() };
      g.stays++; g.nights += nightsBetween(from && r.arrive < from ? from : r.arrive, to && r.depart > addDays(to, 1) ? addDays(to, 1) : r.depart); if (r.depart > g.last) g.last = r.depart; if (r.room) g.rooms.add(r.room); by.set(key, g);
    }
    const rows = [...by.values()].sort((a, b) => b.nights - a.nights || a.name.localeCompare(b.name)); const shown = rows.slice(0, MAX_ROWS);
    return { asked: 'Guests: ' + [guest && '"' + guest + '"', from && said({ from, to })].filter(Boolean).join(', '), doc: { title: 'Guests', sub: from ? said({ from, to }) : '', blocks: [RP_table('Guests', [['Guest'], ['Phone'], ['Stays', 'n'], ['Nights', 'n'], ['Rooms'], ['Last day', 'd']], shown.map(g => [g.name, g.phone, g.stays, g.nights, [...g.rooms].join(', '), g.last]))] }, total: rows.length, summary: rows.length ? rows.length + (rows.length === 1 ? ' guest' : ' guests') + ' found.' + (rows.length > MAX_ROWS ? ' Showing the first ' + MAX_ROWS + '.' : '') : 'No guests found for that.' };
  },
  day_list(core, c, me, p) {
    const kind = ['arrivals', 'departures', 'in_house', 'checked_out'].includes(p.kind) ? p.kind : ''; if (!kind) throw err(400, 'Ask for arrivals, departures, guests in house or guests checked out.');
    const d = clipDate(p.date, 'date') || c.bdate; let list;
    if (kind === 'arrivals') list = core.rows('SELECT data FROM res WHERE arrive=? ORDER BY room, id', d).map(x => JSON.parse(x.data)).filter(r => ['reserved', 'inhouse', 'out'].includes(r.status));
    else if (kind === 'departures') list = core.rows('SELECT data FROM res WHERE depart=? ORDER BY room, id', d).map(x => JSON.parse(x.data)).filter(r => ['inhouse', 'out'].includes(r.status));
    else if (kind === 'checked_out') list = core.rows("SELECT data FROM res WHERE depart=? AND status='out' ORDER BY room, id", d).map(x => JSON.parse(x.data));
    else list = core.rows('SELECT data FROM res WHERE arrive<=? AND depart>? ORDER BY room, id', d, d).map(x => JSON.parse(x.data)).filter(r => r.status === 'inhouse' || r.status === 'out' || (r.status === 'reserved' && d >= c.bdate));
    const label = { arrivals: 'Arrivals', departures: 'Departures', in_house: 'In house', checked_out: 'Checked out' }[kind];
    return { asked: label + ' · ' + dshort(d), stays: list.slice(0, MAX_ROWS).map(r => stayRow(core, r, true)), total: list.length, summary: list.length + (list.length === 1 ? ' guest' : ' guests') + ' (' + label.toLowerCase() + ', ' + dshort(d) + ').' };
  },
  balances(core, c, me, p) {
    const all = p.scope === 'all'; const rows = core.rows(`SELECT r.data, SUM(l.amount) n FROM lines l JOIN res r ON r.id=l.res WHERE ${all ? "r.status IN ('inhouse','out')" : "r.status='inhouse'"} GROUP BY l.res HAVING SUM(l.amount)<>0 ORDER BY n DESC LIMIT 400`);
    const list = rows.map(x => ({ ...stayRow(core, JSON.parse(x.data), false), balance: x.n })); const sum = list.reduce((s, r) => s + r.balance, 0);
    return { asked: all ? 'Balances: in house and checked out' : 'Balances: in house', stays: list.slice(0, MAX_ROWS), total: list.length, summary: list.length ? list.length + (list.length === 1 ? ' guest owes' : ' guests have a balance') + ' — total ' + (sum < 0 ? '-' : '') + '$' + (Math.abs(sum) / 100).toFixed(2) + '.' : 'Nobody has a balance.' };
  },
  hotel_numbers(core, c, me, p) {
    const { from, to } = range(p, c, [c.bdate, c.bdate]); const a = RP.agg(core, c, from, to);
    return { asked: 'Hotel numbers · ' + said({ from, to }), doc: { title: 'Hotel numbers', sub: said({ from, to }), blocks: [{ type: 'kv', heading: '', rows: [['Rooms sold', a.sold, 'n'], ['Rooms available', a.avail, 'n'], ['Occupancy', a.occ, '%'], ['ADR (average room rate)', a.adr, '$'], ['RevPAR', a.revpar, '$'], ['Room revenue', a.roomRev, '$'], ['Other revenue', a.otherRev, '$'], ['Tax', a.tax, '$'], ['Payments taken', a.payments, '$']] }, ...(a.estimated ? [{ type: 'note', text: 'Today is not audited yet, so today\'s room revenue is what the night audit is expected to post.' }] : [])] }, summary: a.sold + ' room nights sold, occupancy ' + a.occ + '%, room revenue $' + (a.roomRev / 100).toFixed(2) + ' (' + said({ from, to }) + ').' };
  },
  housekeeping(core, c, me, p) {
    const kind = ['dirty', 'clean', 'ready', 'out_of_order', 'cleaned'].includes(p.kind) ? p.kind : ''; if (!kind) throw err(400, 'Ask for dirty, clean or ready rooms, rooms out of order, or who cleaned rooms.');
    if (kind === 'cleaned') {
      const d = clipDate(p.date, 'date') || c.bdate, by = new Map(), seen = new Set();
      for (const x of core.rows("SELECT room, user FROM hklog WHERE bdate=? AND from_c='D' AND to_c IN ('C','R') AND kind IN ('change','pass') ORDER BY id", d)) { const k = x.user + '|' + x.room; if (seen.has(k)) continue; seen.add(k); const g = by.get(x.user) || { rooms: [] }; g.rooms.push(x.room); by.set(x.user, g); }
      const rows = [...by.entries()].map(([u, g]) => [u, g.rooms.length, g.rooms.join(', ')]).sort((a, b) => b[1] - a[1]);
      return { asked: 'Who cleaned rooms · ' + dshort(d), doc: { title: 'Rooms cleaned', sub: dshort(d), blocks: [RP_table('Rooms marked clean or ready', [['Staff'], ['Rooms', 'n'], ['Room numbers']], rows)] }, total: rows.length, summary: rows.length ? rows.reduce((s, r) => s + r[1], 0) + ' rooms marked clean or ready by ' + rows.length + (rows.length === 1 ? ' person' : ' people') + ' on ' + dshort(d) + '.' : 'No cleaning was written down for ' + dshort(d) + '.' };
    }
    if (kind === 'out_of_order') {
      const list = core.blocks().filter(b => b.start <= c.bdate && b.end >= c.bdate).sort((a, b) => String(a.room).localeCompare(String(b.room), 'en', { numeric: true }));
      return { asked: 'Rooms out of order', doc: { title: 'Out of order', sub: dshort(c.bdate), blocks: [RP_table('Out of order today', [['Room'], ['From', 'd'], ['Through', 'd'], ['Reason']], list.slice(0, MAX_ROWS).map(b => [b.room, b.start, b.end, clip(b.reason, 80)]))] }, total: list.length, summary: list.length ? list.length + (list.length === 1 ? ' room is' : ' rooms are') + ' out of order today.' : 'No room is out of order today.' };
    }
    const want = { dirty: 'D', clean: 'C', ready: 'C' }[kind], st = core.roomState(), inh = new Set(core.activeRes().filter(r => r.status === 'inhouse' && r.room).map(r => r.room)), CW = { D: 'Dirty', C: 'Clean' };
    const rooms = c.rooms.filter(r => { const cv = (st[r.no] || {}).cond || 'C'; return (cv === 'R' ? 'C' : cv) === want; }).sort((a, b) => String(a.no).localeCompare(String(b.no), 'en', { numeric: true }));
    return { asked: CW[want] + ' rooms', doc: { title: CW[want] + ' rooms', sub: dshort(c.bdate), blocks: [RP_table(CW[want] + ' rooms', [['Room'], ['Type'], ['Guest in room']], rooms.slice(0, MAX_ROWS).map(r => [r.no, (c.types.find(t => t.code === r.type) || {}).name || r.type, inh.has(r.no) ? 'In house' : 'Empty']))] }, total: rooms.length, summary: rooms.length + (rooms.length === 1 ? ' room is ' : ' rooms are ') + CW[want].toLowerCase() + '.' };
  },
  dnr_search(core, c, me, p) {
    if (c.rules && c.rules.modules && c.rules.modules.dnr === false) throw err(403, 'The Do Not Rent list is switched off for this hotel.');
    const name = clip(p.name, 60), ok = guestOk(name), all = core.dnrList().filter(e => ok({ last: e.last, first: e.first, company: '', phone: '' }));
    const rows = all.slice(0, MAX_ROWS).map(e => [(e.last || '') + (e.first ? ', ' + e.first : '') || '(by ID only)', e.category || 'Other', clip(e.reason, 120), e.bdate || '', e.hotelName || '']);   // never the ID number, birth date or phone
    return { asked: 'Do Not Rent' + (name ? ' · "' + name + '"' : ''), doc: { title: 'Do Not Rent', sub: name ? '"' + name + '"' : 'all entries', blocks: [RP_table('Do Not Rent list', [['Name'], ['Reason type'], ['Reason'], ['Added', 'd'], ['Hotel']], rows)] }, total: all.length, summary: all.length ? all.length + (all.length === 1 ? ' entry' : ' entries') + (name ? ' match "' + name + '".' : ' on the list.') + (all.length > MAX_ROWS ? ' Showing the first ' + MAX_ROWS + '.' : '') : (name ? 'Nobody called "' + name + '" is on the Do Not Rent list.' : 'The Do Not Rent list is empty.') };
  },
  weekly_due(core, c, me, p) {
    const days = Math.max(1, Math.min(14, Math.round(Number(p.days)) || 7)), last = addDays(c.bdate, days);
    const list = core.rows("SELECT data FROM res WHERE status='inhouse' AND depart>=? AND depart<=? ORDER BY depart, room", c.bdate, last).map(x => JSON.parse(x.data)).filter(r => r.wk || nightsBetween(r.arrive, r.depart) >= (c.weeklyNights || 7));
    return { asked: 'Weekly guests due · next ' + days + ' days', stays: list.slice(0, MAX_ROWS).map(r => ({ ...stayRow(core, r, true), note: r.wkDue ? 'Could not extend: the room is booked next' : '' })), total: list.length, summary: list.length ? list.length + (list.length === 1 ? ' weekly guest is' : ' weekly guests are') + ' due to extend or leave by ' + dshort(last) + '.' : 'No weekly guest is due in the next ' + days + ' days.' };
  },
  revenue_by_type(core, c, me, p) {
    const { from, to } = range(p, c, [addDays(c.bdate, -6), c.bdate]), kinds = core.kindOf(c), codes = Object.keys(kinds).filter(k => kinds[k] === 'ROOM'); if (!codes.length) return { asked: 'Revenue by room type', total: 0, summary: 'This hotel has no room charge code.' };
    const per = core.rows('SELECT res, SUM(amount) n, COUNT(*) k FROM lines WHERE bdate>=? AND bdate<=? AND code IN (' + codes.map(() => '?').join(',') + ') GROUP BY res LIMIT 20000', from, to, ...codes), by = {};
    for (let i = 0; i < per.length; i += 200) { const ch = per.slice(i, i + 200), ty = new Map(core.rows('SELECT id, data FROM res WHERE id IN (' + ch.map(() => '?').join(',') + ')', ...ch.map(x => x.res)).map(x => [x.id, JSON.parse(x.data).type])); for (const x of ch) { const t = ty.get(x.res) || '?'; const g = by[t] = by[t] || { rev: 0, nights: 0 }; g.rev += x.n; g.nights += x.k; } }
    const rows = Object.entries(by).map(([t, g]) => [(c.types.find(x => x.code === t) || {}).name || t, g.nights, g.rev, g.nights ? Math.round(g.rev / g.nights) : 0]).sort((a, b) => b[2] - a[2]); const tot = rows.reduce((s, r) => s + r[2], 0);
    return { asked: 'Revenue by room type · ' + said({ from, to }), doc: { title: 'Revenue by room type', sub: said({ from, to }), blocks: [RP_table('Room charges posted', [['Room type'], ['Room nights', 'n'], ['Room revenue', '$'], ['Average rate', '$']], rows), { type: 'note', text: 'Posted room charges only. Tonight\'s room charge posts at the night audit.' }] }, total: rows.length, summary: rows.length ? 'Room revenue $' + (tot / 100).toFixed(2) + ' across ' + rows.length + (rows.length === 1 ? ' room type' : ' room types') + ' (' + said({ from, to }) + ').' : 'No room charges were posted for that time.' };
  },
  run_report(core, c, me, p) {
    const e = allowedReports(me).find(x => x.id === p.report); if (!e) throw err(403, 'I cannot open that report for you. Pick it from the Reports menu, or ask for something else.');
    const q = { name: e.id }, { from, to } = range(p, c, e.takes === 'none' ? null : [c.bdate, c.bdate]); if (from) { q.from = from; q.to = to; q.date = from; q.month = from.slice(0, 7); }
    const d = RP.run(core, c, q, me); if (!d || !d.blocks) throw err(400, 'That report cannot be shown here. Open it from the Reports menu.');
    const blocks = d.blocks.map(b => b.type === 'table' && b.rows.length > 200 ? { ...b, rows: b.rows.slice(0, 200), note: ((b.note || '') + ' Showing the first 200 lines. Open the report for all of them.').trim() } : b);
    return { asked: e.name + (from ? ' · ' + said({ from, to }) : ''), doc: { ...d, blocks }, report: e.id, from, to, summary: e.name + (from ? ', ' + said({ from, to }) : '') + '.' };
  },
};
const RP_table = (heading, cols, rows) => ({ type: 'table', heading, cols: cols.map(x => ({ h: x[0], k: x[1] || 't' })), rows, foot: null, note: '' });

// Blank any long run of digits (a card number could only ever get here by being typed into a free-text box) in everything that is sent back.
const CARDISH = /(?:\d[ -]?){13,19}/g;
export function scrub(v) { if (typeof v === 'string') return v.replace(CARDISH, '[removed]'); if (Array.isArray(v)) return v.map(scrub); if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = scrub(v[k]); return o; } return v; }

/* ---------- TrivediAI app connections (Dec 20 2026): a SHORT, read-only version of the lookups above for the TrivediAI chat ----------
   cloud/src/ai-apps.js asks the hotel's own object (hotel.js kind 'aiq', only our own Worker can) as the signed-in person, with the role that person has at THIS hotel.
   Only these four lookups, never do_action / how_to / run_report / dnr / housekeeping. Nothing is written or logged here. The answer is plain text: no guest ID,
   phone, e-mail, card or reservation id, and any long run of digits is blanked. */
export const AI_TOOLS = ['hotel_numbers', 'day_list', 'find_stays', 'balances'];
const money = c => (c < 0 ? '-' : '') + '$' + (Math.abs(Number(c) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kvText = ([label, v, kind]) => label + ': ' + (kind === '$' ? money(v) : kind === '%' ? v + '%' : v);
export function lookup(core, me, tool, params) {
  if (!assistAllowed(me)) throw err(403, 'This login cannot look things up in Hotel Desk (housekeeping logins use the housekeeping screen).');
  if (!AI_TOOLS.includes(tool)) throw err(400, 'That lookup is not available.');
  const c = core.cfg(); if (!core.kv('config', null)) throw err(404, 'This hotel is not set up yet.');
  const out = RUNNERS[tool](core, c, me, params && typeof params === 'object' ? params : {}), lines = [];
  if (out.summary) lines.push(out.summary);
  for (const b of ((out.doc && out.doc.blocks) || [])) {
    if (b.type === 'kv') for (const r of b.rows) lines.push(kvText(r));
    else if (b.type === 'table') { lines.push((b.heading || 'Table') + ':'); for (const r of b.rows.slice(0, 25)) lines.push('- ' + b.cols.map((col, i) => col.h + ' ' + (col.k === '$' ? money(r[i]) : r[i])).join(', ')); }
    else if (b.type === 'note') lines.push('Note: ' + b.text);
  }
  const st = out.stays || [];
  for (const r of st.slice(0, 25)) lines.push('- Room ' + (r.room || '(none yet)') + ', ' + r.name + ', ' + r.arrive + ' to ' + r.depart + ' (' + r.nights + ' nights), ' + r.status + (r.company ? ', company ' + r.company : '') + (typeof r.balance === 'number' ? ', balance ' + money(r.balance) : ''));
  if (st.length > 25) lines.push('(Showing the first 25 of ' + (out.total || st.length) + '.)');
  return { text: scrub(lines.join('\n')).slice(0, 5000), total: out.total == null ? null : out.total, asked: scrub(out.asked || '') };
}

/* ---------- step 1: the person asked. Check them, then hotel.js asks the AI PC (task 'assistAsk'). ---------- */
export function prepare(core, c, me, b, limited) {
  if (!assistAllowed(me)) throw err(403, 'Ask Hotel Desk is for the front desk, the night auditor, a manager or the owner. Housekeeping logins use the housekeeping screen.');
  if (limited(core, 'ai:assist:' + me.username, 20, 60e3)) throw err(429, 'Too many questions this minute. Wait a moment and ask again.');
  const text = clip(b.q, /^\s*(?:please\s+)?(translate|reply|respond|answer|draft|write)\b/i.test(String(b.q || '')) ? 2000 : 300); if (text.length < (b.need ? 1 : 3)) throw err(400, 'Type your question.');   /* an answer to a question back can be short: "80", "MC" */
  core.log(me.username, 'Ask Hotel Desk: "' + clip(text.replace(/(?:\d[ -]?){13,19}/g, '[removed] '), 120) + '"');
  const prev = b.prev && typeof b.prev === 'object' && !Array.isArray(b.prev) && JSON.stringify(b.prev).length <= 20000 ? JSON.parse(JSON.stringify(b.prev)) : null;
  const mixed = BOTH.mixed(core, c, me, text); if (mixed) return { status: 200, json: mixed };   // desk work and online selling in one sentence
  const ota = BOTH.ota(core, c, me, text); if (ota && !ota.unsure) return { status: 200, json: ota };   // selling online: our own rules, no AI (hotel-otachat.js)
  return { status: 200, json: { ok: true }, task: { kind: 'assistAsk', ...(ota ? { ota } : {}), q: text, prev, need: b.need && typeof b.need === 'object' && !Array.isArray(b.need) ? JSON.parse(JSON.stringify(b.need).slice(0, 2000)) : null, who: me.username, me: { username: me.username, role: me.role, master: !!me.master, name: me.name, email: me.email } } };
}
// Step 2 (hotel.js): the AI turns the sentence into a tool + parameters; the tool runs here. `fail` turns an AI PC trouble into plain words.
export async function run(core, task, aiFn, fail) {
  const c = core.cfg(), me = task.me, rec = (o, resp) => ({ ...resp, qid: LR.recordAsk(core, c, me, { q: task.q, ...o }) });   // the question is kept (masked) for "What staff asked"; never the answer
  // A sentence about selling online that our rules did not understand: the AI PC may only name one of the fixed requests, checked like typed words.
  if (task.ota) {
    if (typeof aiFn !== 'function') return rec({ outcome: 'ai_off' }, task.ota);
    let order = null; try { const x = await aiFn('text', OC.aiPrompt(c, task.q)); order = OC.fromAi(x && x.answer, task.q, c); } catch (e) { /* our own answer then */ }
    return rec({ outcome: order ? 'answered' : 'none', tool: 'ota' }, order ? OC.aiCard(core, c, me, order) : task.ota);
  }
  // "How do I ...?" and orders this chat cannot carry out ("check them in for the NK", "refund room 202") get the written steps at once,
  // without the AI PC (so they work even when it is off). Check-in orders also get a button that opens AI Check-in with the same words.
  // The chat's own orders (hotel-actmore.js): new reservations, changes, several jobs, follow-ups ... our rules only, a card comes back.
  const writing = /^\s*(?:please\s+)?(translate|reply|respond|answer|draft)\b|^\s*(?:please\s+)?write (a |an )?(short )?(reply|response|e-?mail|letter|answer)\b/i.test(task.q);
  const more = !writing && BOTH.guard(MORE.handle(core, c, me, task.q, { need: task.need, prev: task.prev }), task.q);
  if (more) { core.log(task.who, 'Ask Hotel Desk prepared ' + (more.card ? more.card.action : more.cards ? 'several jobs' : 'an answer')); return rec({ outcome: more.problem && !more.card ? 'problem' : 'answered', tool: 'do_more', total: 1 }, more); }
  // Writing help (owner, Dec 4): "reply to this review: ...", "write a reply to this guest e-mail: ...", "translate to Spanish: ...".
  // The AI PC writes a draft; it is shown with a Copy button. Nothing is sent: the person copies it into the e-mail or the review site.
  const wm = /^\s*(?:please\s+)?(translate|reply|respond|answer|draft|write)\b/i.exec(task.q);
  if (wm) {
    if (typeof aiFn !== 'function') return rec({ outcome: 'ai_off' }, fail({ off: true }));
    const tr = wm[1].toLowerCase() === 'translate', lang = (/\b(?:to|into|in)\s+(spanish|english|french|german|portuguese|chinese|vietnamese|arabic|hindi|gujarati|korean|japanese|russian|haitian creole|tagalog)\b/i.exec(task.q) || [])[1] || (tr ? 'Spanish' : '');
    const body = task.q.replace(/^[^:]*:\s*/, '') || task.q;
    const question = tr ? 'Translate this into ' + lang + '. Reply with ONLY the translation, nothing else:\n' + body
      : 'You work at the front desk of ' + c.name + ', a hotel. Write a short, friendly and professional reply to the guest message or online review below. If it is a complaint, thank them, say sorry for the trouble without arguing, and invite them to contact the hotel. Never promise refunds or money. Reply with ONLY the reply text, ready to paste, signed "' + c.name + ' Front Desk".\n\nMESSAGE:\n' + body;
    try { const a = await aiFn('text', { question, context: '' }); const draft = String((a && a.answer) || '').trim().slice(0, 3000); if (!draft) throw new Error('The AI gave no text.');
      core.log(task.who, 'Ask Hotel Desk wrote a ' + (tr ? 'translation' : 'draft reply')); return rec({ outcome: 'answered', tool: tr ? 'translate' : 'draft_reply', total: 1 }, scrub({ ok: true, understood: true, tool: 'write', asked: tr ? 'Translation into ' + lang : 'Draft reply', summary: tr ? 'Translation into ' + lang + ':' : 'Here is a draft. Read it, change anything you like, then copy it:', draft })); }
    catch (e) { const f = fail(e); return rec({ outcome: f.offline ? 'ai_off' : 'error' }, f); }
  }
  // An order ("check out 202", "refund $40 on 108", "214 clean"): plain rules read it and a CARD comes back; nothing changes until Confirm (hotel-act.js).
  const asking = /^\s*(who|which|what|whats|is|are|was|were|how|does|did|do|when|where|show|list|find|any|has|have|had|why|should|if)\b/i.test(task.q) || /\?\s*$/.test(task.q);
  // The answer to "How did the guest pay?" / "Tell me the room number": the half-done order (task.need, checked again by fromAi) gets the new piece.
  const prevNeed = task.need ? ACT.fromAi(task.need, c) : null, own = !asking && ACT.parseLocal(task.q, c);
  const px = own || (prevNeed && ACT.fill(task.q, prevNeed, c));
  if (px) { const out = MORE.actCard(core, c, me, px); if (!(px.action === 'check_in' && !px.room && out.problem)) { core.log(task.who, 'Ask Hotel Desk prepared ' + px.action); return rec({ outcome: out.problem ? 'problem' : 'answered', tool: 'do_' + px.action, total: 1 }, out); } }
  const how = HP.isHowTo(task.q), cmd = HP.isCommand(task.q), hm = (how || cmd) && HP.match(task.q, me);
  // Our rules did not understand an order: the AI PC may pick from a short list and copy words; hotel-actmore.js checks every one of them.
  const pick = !asking && !how && !writing && typeof aiFn === 'function' && MORE.aiAsk(task.q);
  if (pick) { let out = null; try { const a = await aiFn('text', pick.prompt); out = MORE.aiCard(core, c, me, task.q, pick, a && a.answer); } catch (e) { /* the AI PC is off: the older answers below still work */ }
    if (out) { core.log(task.who, 'Ask Hotel Desk prepared ' + (out.card ? out.card.action : 'a question') + ' (AI PC helped)'); return rec({ outcome: out.problem ? 'problem' : 'answered', tool: 'do_more_ai', total: 1 }, out); } }
  if (hm) { const ci = cmd && ['checkin', 'walkin', 'aicheckin'].includes(hm.topic.id), out = HP.answer(ci ? HP.TOPICS.find(t => t.id === 'aicheckin') : hm.topic, cmd ? { note: ci ? 'I cannot check guests in from this chat: I only look things up. Open AI Check-in with what you typed, or follow these steps.' : 'I cannot do that from this chat: I only look things up. Here is how to do it.', aiText: ci ? task.q : '' } : {});
    core.log(task.who, 'Ask Hotel Desk answered with how_to'); return rec({ outcome: 'answered', tool: 'how_to', params: { topic: out.help.id }, total: 1 }, out); }
  if (typeof aiFn !== 'function') return rec({ outcome: 'ai_off' }, fail({ off: true }));
  let raw; try { const a = await aiFn('text', promptFor(c, me, task.q.replace(/(?:\d[ -]?){13,19}/g, '[removed] '))); raw = parseJson(a && a.answer); } catch (e) { const f = fail(e); return rec({ outcome: f.offline ? 'ai_off' : 'error' }, { ...f, error: f.offline ? 'The AI PC is off, so I cannot answer questions now. Use Find and Reports in the menu for now.' : f.error }); }
  const tool = raw && typeof raw === 'object' && typeof raw.tool === 'string' ? raw.tool : '', params = raw && raw.params && typeof raw.params === 'object' && !Array.isArray(raw.params) ? raw.params : {};
  if (!tool || tool === 'none' || !Object.prototype.hasOwnProperty.call(RUNNERS, tool)) { const m = HP.match(task.q, me); if (m && m.score >= 4) return rec({ outcome: 'answered', tool: 'how_to', params: { topic: m.topic.id }, total: 1 }, HP.answer(m.topic)); }
  if (!tool || tool === 'none' || !Object.prototype.hasOwnProperty.call(RUNNERS, tool)) return rec({ outcome: 'none', tool: '' }, { ok: true, understood: false, summary: 'I could not match that to something I can look up or explain. You can ask me how to do things ("how do I give a refund"). I can also find stays by room, date, guest or company, list arrivals and departures, show balances, give hotel numbers, check housekeeping and Do Not Rent, show weekly guests due and revenue by room type, and open reports. Try again with one of those, or use Find and Reports in the menu.' });
  try {
    const out = RUNNERS[tool](core, c, me, params); core.log(task.who, 'Ask Hotel Desk answered with ' + tool);
    const empty = out.total === 0 || (out.total == null && !out.doc && !(out.stays && out.stays.length));
    return scrub(rec({ outcome: empty ? 'empty' : 'answered', tool, params, total: out.total }, { ok: true, understood: true, tool, ...out }));
  } catch (e) { if (e && e.code) return rec({ outcome: 'problem', tool, params }, { ok: true, understood: true, tool, problem: true, summary: e.message }); throw e; }
}
