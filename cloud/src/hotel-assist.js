// Hotel Desk: "Ask Hotel Desk" (the assistant, Part 2). A person types a question in plain words ("who was in room 155 in December?").
// The owner's AI PC (the same text job AI Check-in uses) only turns the sentence into ONE request from the fixed list TOOLS below:
//   {"tool": "find_stays", "params": {"room": "155", "from": "2026-12-01", "to": "2026-12-31"}}
// THIS file then checks every parameter, runs the request here on the website's own data (read only, no SQL from the AI, no writes), as the person who asked:
// housekeeping logins get nothing; reports follow the same who-may-open-it rule as the Reports screen; only this hotel's data is ever reachable.
// The answer is a real list or table made from the stored data. The AI never sees the answer and never writes a number: the one-line summary is built here.
// No card data: only the fields named below leave the database, and any long run of digits in a report is blanked as a last safety net.
import { addDays, clip, now, err, isDate } from './hotel-rules.js';
import * as RP from './hotel-reports.js';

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
    context: 'TODAY: ' + c.bdate + '\nTOOLS:\n' + tools + '\nREPORTS:\n' + reps };
}
const parseJson = t => { t = String(t || ''); try { return JSON.parse(t); } catch (e) { const m = /\{[\s\S]*\}/.exec(t); if (m) { try { return JSON.parse(m[0]); } catch (x) { /* none */ } } return null; } };

/* ---------- the tools (read only) ---------- */
const stayRow = (core, r, money) => ({ id: r.id, conf: r.conf, name: nm(r), room: r.room || '', arrive: r.arrive, depart: r.depart, nights: nightsBetween(r.arrive, r.depart), status: STATUS[r.status] || r.status, company: r.company || '', ...(money ? { balance: core.balance(r.id) } : {}) });
function guestOk(q) { const t = String(q || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean), d = dg(q); return r => { if (!t.length) return true; if (d.length >= 7 && dg(r.phone).endsWith(d.slice(-10))) return true; const h = ' ' + [r.last, r.first, r.company].join(' ').toLowerCase().replace(/[^a-z0-9 ]+/g, ' '); return t.every(w => h.includes(' ' + w) || (w.length >= 3 && h.includes(w))); }; }
function staysIn(core, f, t) { return (f ? core.rows('SELECT data FROM res WHERE arrive<=? AND depart>? ORDER BY arrive, id LIMIT 4000', t, f) : core.rows('SELECT data FROM res ORDER BY arrive DESC, id DESC LIMIT 4000')).map(x => JSON.parse(x.data)); }
const STATUS_MAP = { stayed: ['reserved', 'inhouse', 'out'], any: null, in_house: ['inhouse'], checked_out: ['out'], reserved: ['reserved'], cancelled: ['cancelled'], no_show: ['noshow'] };

const RUNNERS = {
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

/* ---------- step 1: the person asked. Check them, then hotel.js asks the AI PC (task 'assistAsk'). ---------- */
export function prepare(core, c, me, b, limited) {
  if (!assistAllowed(me)) throw err(403, 'Ask Hotel Desk is for the front desk, the night auditor, a manager or the owner. Housekeeping logins use the housekeeping screen.');
  if (limited(core, 'ai:assist:' + me.username, 20, 60e3)) throw err(429, 'Too many questions this minute. Wait a moment and ask again.');
  const text = clip(b.q, 300); if (text.length < 3) throw err(400, 'Type your question.');
  core.log(me.username, 'Ask Hotel Desk: "' + text + '"');
  return { status: 200, json: { ok: true }, task: { kind: 'assistAsk', q: text, who: me.username, me: { username: me.username, role: me.role, master: !!me.master, name: me.name, email: me.email } } };
}
// Step 2 (hotel.js): the AI turns the sentence into a tool + parameters; the tool runs here. `fail` turns an AI PC trouble into plain words.
export async function run(core, task, aiFn, fail) {
  const c = core.cfg(), me = task.me; if (typeof aiFn !== 'function') return fail({ off: true });
  let raw; try { const a = await aiFn('text', promptFor(c, me, task.q)); raw = parseJson(a && a.answer); } catch (e) { const f = fail(e); return { ...f, error: f.offline ? 'The AI PC is off, so I cannot answer questions now. Use Find and Reports in the menu for now.' : f.error }; }
  const tool = raw && typeof raw === 'object' && typeof raw.tool === 'string' ? raw.tool : '', params = raw && raw.params && typeof raw.params === 'object' && !Array.isArray(raw.params) ? raw.params : {};
  if (!tool || tool === 'none' || !Object.prototype.hasOwnProperty.call(RUNNERS, tool)) return { ok: true, understood: false, summary: 'I could not match that to something I can look up. I can find stays by room, date, guest or company, list arrivals and departures, show balances, give hotel numbers and open reports. Try again with one of those, or use Find and Reports in the menu.' };
  try {
    const out = RUNNERS[tool](core, c, me, params); core.log(task.who, 'Ask Hotel Desk answered with ' + tool);
    return scrub({ ok: true, understood: true, tool, ...out });
  } catch (e) { if (e && e.code) return { ok: true, understood: true, tool, problem: true, summary: e.message }; throw e; }
}
