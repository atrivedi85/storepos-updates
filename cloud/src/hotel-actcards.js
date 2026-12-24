// Hotel Desk: the CARDS for the jobs Ask Hotel Desk gained on Dec 24 2026 (hotel-actmore.js reads the sentence, this file builds the card).
// Nothing here changes anything. A card names the ordinary operation(s) the screens use (`op` + `args`, or `ops` = several in a row), or a window to
// open (`open`); the person's own Confirm runs it, so every right and every hotel rule still applies. When something is missing, ONE question comes
// back with buttons (`need` carries the half-done order). Names and notes from the hotel's data are only shown, never read as orders.
import { addDays, clip, isDate } from './hotel-rules.js';
import { liveTypes } from './hotel-types.js';
import { DNR_CATEGORIES } from './hotel-dnr.js';
import * as RP from './hotel-reports.js';
import { money, cap } from './hotel-actwords.js';
import { sellOf, sellRank, isOnlineRes } from './hotel-ari.js';

const nights = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const day = d => { if (!isDate(d)) return String(d || ''); const x = new Date(d + 'T12:00:00Z'); return WD[x.getUTCDay()] + ', ' + MO[x.getUTCMonth()] + ' ' + x.getUTCDate(); };
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const nm = r => (r.last || '') + (r.first ? ', ' + r.first : '');
export const who = r => (r.room ? 'Room ' + r.room + ' · ' : '') + nm(r);
const typeName = (c, code) => (c.types.find(t => t.code === code) || {}).name || code;
const codeName = (c, code) => ((c.codes || []).find(k => k.code === code) || {}).name || code;
const bossOf = me => !!me.master || ['owner', 'manager'].includes(me.role);
const modOff = (c, k) => !!(c.rules && c.rules.modules && c.rules.modules[k] === false);

export function K(x, title, lines, op, args, label, extra) { return { ok: true, understood: true, tool: 'action', summary: title, card: { action: x.a, title, lines: (lines || []).filter(Boolean), warnings: [], ...(op ? { op, args } : {}), label: label || 'Confirm', ...(extra || {}) } }; }
export function ask(x, msg, choices, want) { return { ok: true, understood: true, tool: 'action', problem: true, summary: msg, need: { ...x, kind: 'more', want: want || '' }, ...(choices && choices.length ? { choices } : {}) }; }
export const say = (msg, choices) => ({ ok: true, understood: true, tool: 'action', said: true, summary: msg, ...(choices && choices.length ? { choices } : {}) });
const chip = (label, q) => ({ label, q: q == null ? label : q });
const block = (out, text) => { out.card.warnings.push(text); out.card.blocked = true; return out; };
const warn = (out, text) => { out.card.warnings.push(text); return out; };

/* ---------- a front desk guest and an "OTA only" room ---------- */
// The card says so beforehand. Pressing its button asks the desk's usual question (otaAskBox): the other room, or "Use it anyway"; only
// that answer sends otaOk.
export function otaWarn(core, c, out) {
  const k = out && out.card; if (!k) return out;
  for (const [op, a] of k.ops || (k.op ? [[k.op, k.args]] : [])) {
    if (!['resSave', 'walkIn', 'checkIn'].includes(op) || !a) continue;
    let was = null; if (a.id) { try { was = core.getRes(a.id); } catch (e) { continue; } }
    const r = { ...(was || { source: a.source || 'Walk-In' }), id: a.id || 0, room: a.room !== undefined ? a.room : (was || {}).room, arrive: op === 'walkIn' ? c.bdate : a.arrive || (was || {}).arrive, depart: a.depart || (was || {}).depart };
    if (!r.room || (was && (op === 'checkIn' ? was.otaOkRoom === r.room : was.room === r.room && r.arrive >= was.arrive && r.depart <= was.depart))) continue;
    const w = core.otaAsk(c, r, op === 'checkIn' || (was && was.status === 'inhouse' && c.bdate > r.arrive) ? c.bdate : r.arrive, r.depart);
    if (w) k.warnings.push(w.text + ' When you press the button you are asked first: ' + (w.other ? 'use room ' + w.other + ', or use room ' + w.room + ' anyway.' : 'use it anyway, or not.'));
  }
  return out;
}

/* ---------- which reservation? ---------- */
export function pool(core, statuses) { const q = statuses.map(() => '?').join(','); return core.rows('SELECT data FROM res WHERE status IN (' + q + ') ORDER BY arrive DESC, id DESC LIMIT 1500', ...statuses).map(x => JSON.parse(x.data)); }
const hasName = (r, name) => { const h = ' ' + [r.last, r.first].join(' ').toLowerCase() + ' '; return String(name).toLowerCase().split(/\s+/).filter(Boolean).every(w => h.includes(' ' + w)); };
const LABEL = { inhouse: 'in house', reserved: 'arriving', out: 'checked out', cancelled: 'cancelled', noshow: 'no show' };
export function find(core, c, x, statuses) {
  if (!x.id && !x.room && !x.name) return { out: ask(x, 'Which guest or room?', [], 'who') };
  let list = pool(core, statuses);
  if (x.id) list = list.filter(r => r.id === x.id);
  else {
    if (x.room) list = list.filter(r => String(r.room || '') === String(x.room));
    if (x.name) { const n = list.filter(r => hasName(r, x.name)); if (n.length || !x.room) list = n; }
  }
  if (!list.length) return { out: ask({ ...x, id: 0, room: '', name: '' }, (x.name && !x.room ? 'I could not find "' + cap(x.name) + '"' : 'I found nothing for ' + (x.room ? 'room ' + x.room : 'that')) + ' among the ' + statuses.map(s => LABEL[s]).join(' or ') + ' guests. Which guest or room?', [], 'who') };
  if (list.length > 1 && x.room && list.filter(r => r.status === 'inhouse').length === 1) list = list.filter(r => r.status === 'inhouse');
  if (list.length > 1) return { out: ask({ ...x, room: '', name: '' }, 'More than one fits. Which one?', list.slice(0, 6).map(r => chip(nm(r) + (r.room ? ' · room ' + r.room : '') + ' · ' + day(r.arrive) + ' to ' + day(r.depart) + ' · ' + LABEL[r.status], 'number ' + r.conf)), 'who') };
  return { r: list[0] };
}

/* ---------- helpers for rooms and prices ---------- */
const occupied = core => new Set(core.activeRes().filter(r => r.status === 'inhouse').map(r => r.room));
// `online` = the stay is a booking site's: walk-in only rooms are not offered; for a front desk guest, OTA only rooms are not.
export function freeRooms(core, c, type, from, to, now, online) {
  const st = core.roomState(), inh = now ? occupied(core) : new Set(), dirty = no => (st[no] || {}).cond === 'D' ? 1 : 0;
  return c.rooms.filter(r => r.type === type && sellOf(r) !== (online ? 'walkin' : 'ota') && !inh.has(r.no) && !core.roomProblem(c, r.no, from, to, 0)).sort((a, b) => dirty(a.no) - dirty(b.no) || sellRank(a, online) - sellRank(b, online) || String(a.no).localeCompare(String(b.no), 'en', { numeric: true }));
}
const nightPrices = (core, c, type, from, to) => { const n = nights(from, to), out = []; for (let d = from, i = 0; d < to; d = addDays(d, 1), i++) out.push(core.rateFor(c, type, d, n, i)); return out; };
const priceLine = (list, typed) => { const p = typed ? list.map(() => typed) : list, total = p.reduce((s, v) => s + v, 0), same = p.every(v => v === p[0]); return (same ? money(p[0]) + ' a night' : money(Math.min(...p)) + ' to ' + money(Math.max(...p)) + ' a night') + ', ' + money(total) + ' for ' + plural(p.length, 'night') + ' before tax' + (typed ? ' (the price you said)' : ''); };
const typeChips = (core, c, from, to) => liveTypes(c).map(t => ({ t, n: from ? core.availOfType(c, t.code, from, to, 0) : null })).filter(o => o.n == null || o.n > 0).slice(0, 8).map(o => chip(o.t.name + (o.n == null ? '' : ' (' + o.n + ' free)'), o.t.code));
const WHEN = [chip('Tonight'), chip('Tomorrow'), chip('Friday'), chip('Saturday')], HOWLONG = [chip('1 night'), chip('2 nights'), chip('3 nights'), chip('7 nights')];

/* ---------- the cards ---------- */
const CARDS = {
  /* reservations */
  book(core, c, me, x) {
    if (!x.last) return ask(x, 'What is the guest\'s name?', [], 'name');
    if (!x.from) return ask(x, 'When do they arrive?', WHEN, 'from');
    if (x.from < c.bdate) return ask({ ...x, from: '', to: '' }, day(x.from) + ' is before today. When do they arrive?', WHEN, 'from');
    const to = x.to && x.to > x.from ? x.to : x.nights ? addDays(x.from, x.nights) : ''; if (!to) return ask(x, 'How many nights?', HOWLONG, 'nights');
    const n = nights(x.from, to); if (n > 365) return say('A stay can be at most 365 nights.');
    let type = x.type; const rm = x.room ? c.rooms.find(r => r.no === x.room) : null; if (rm) type = rm.type;
    if (!type) return ask(x, 'What kind of room?', typeChips(core, c, x.from, to), 'type');
    if (rm) { const p = core.roomProblem(c, rm.no, x.from, to, 0); if (p) return ask({ ...x, room: '' }, p + ' What kind of room?', typeChips(core, c, x.from, to), 'type'); }
    else if (core.availOfType(c, type, x.from, to, 0) < 1) return ask({ ...x, type: '' }, 'No ' + typeName(c, type) + ' rooms are left for those dates. Another kind?', typeChips(core, c, x.from, to), 'type');
    const a = { last: cap(x.last), first: cap(x.first || ''), type, room: rm ? rm.no : '', arrive: x.from, depart: to, source: 'Phone', guarantee: 'Credit card', ...(x.phone ? { phone: x.phone } : {}), ...(x.email ? { email: x.email } : {}), ...(x.amount ? { rate: x.amount, rateManual: true } : {}), ...(x.adults ? { adults: x.adults } : {}) };
    const out = K(x, 'New reservation for ' + [a.first, a.last].filter(Boolean).join(' '), [typeName(c, type) + (rm ? ', room ' + rm.no : ', room picked at check-in'), day(x.from) + ' to ' + day(to) + ' (' + plural(n, 'night') + ')', 'Price: ' + priceLine(nightPrices(core, c, type, x.from, to), x.amount), x.phone ? 'Phone: ' + x.phone : '', x.email ? 'E-mail: ' + x.email : '', x.adults ? plural(x.adults, 'adult') : ''], 'resSave', a, 'Book it');
    if (core.dnrMatch({ last: a.last, first: a.first }) && !modOff(c, 'dnr')) warn(out, 'This name is on the Do Not Rent list. You will be asked before it is saved.');
    return out;
  },
  walk_in(core, c, me, x) {
    if (!x.last) return ask(x, 'What is the guest\'s name?', [], 'name');
    const to = x.to && x.to > c.bdate ? x.to : x.nights ? addDays(c.bdate, x.nights) : ''; if (!to) return ask(x, 'How many nights?', HOWLONG, 'nights');
    let rm = x.room ? c.rooms.find(r => r.no === x.room) : null;
    if (!rm) {
      if (!x.type) return ask(x, 'What kind of room?', typeChips(core, c, c.bdate, to), 'type');
      rm = freeRooms(core, c, x.type, c.bdate, to, true)[0]; if (!rm) return ask({ ...x, type: '' }, 'No ' + typeName(c, x.type) + ' room is free for those nights. Another kind?', typeChips(core, c, c.bdate, to), 'type');
    } else { const p = occupied(core).has(rm.no) ? 'Room ' + rm.no + ' has a guest in it.' : core.roomProblem(c, rm.no, c.bdate, to, 0); if (p) return ask({ ...x, room: '', type: rm.type }, p + ' What kind of room instead?', typeChips(core, c, c.bdate, to), 'type'); }
    const a = { last: cap(x.last), first: cap(x.first || ''), type: rm.type, room: rm.no, depart: to, ...(x.phone ? { phone: x.phone } : {}), ...(x.amount ? { rate: x.amount } : {}), ...(x.adults ? { adults: x.adults } : {}) };
    const out = K(x, 'Walk-in: check ' + [a.first, a.last].filter(Boolean).join(' ') + ' in to room ' + rm.no, [typeName(c, rm.type) + ', room ' + rm.no, 'Today to ' + day(to) + ' (' + plural(nights(c.bdate, to), 'night') + ')', 'Price: ' + priceLine(nightPrices(core, c, rm.type, c.bdate, to), x.amount), x.phone ? 'Phone: ' + x.phone : '', 'Take the payment after (say ‘take cash on ' + rm.no + '’).'], 'walkIn', a, 'Check in now');
    if ((core.roomState()[rm.no] || {}).cond === 'D') warn(out, 'Room ' + rm.no + ' is dirty. You will be asked before it checks in.');
    if (core.dnrMatch({ last: a.last, first: a.first }) && !modOff(c, 'dnr')) warn(out, 'This name is on the Do Not Rent list. You will be asked before it checks in.');
    return out;
  },
  res_dates(core, c, me, x) {
    const f = find(core, c, x, ['inhouse', 'reserved']); if (f.out) return f.out; const r = f.r, n = nights(r.arrive, r.depart);
    let arrive = r.arrive, depart = r.depart;
    if (x.side === 'arrive') { arrive = x.from; depart = x.from ? addDays(x.from, x.nights || n) : ''; }
    else if (x.side === 'depart') depart = x.from;
    else if (x.to) { arrive = x.from || arrive; depart = x.to; }
    else if (x.nights) depart = addDays(arrive, x.nights);
    else if (x.from) depart = x.from;
    if (!arrive || !depart) return ask(x, 'What should the new date be?', WHEN, 'from');
    if (r.status === 'inhouse' && arrive !== r.arrive) return say('The guest is already checked in, so the arrival date cannot change.');
    if (arrive < c.bdate && arrive !== r.arrive) return ask({ ...x, from: '', to: '' }, 'The arrival cannot be before today. Which date?', WHEN, 'from');
    if (depart <= arrive) return ask({ ...x, from: '', to: '', nights: 0 }, 'The guest has to leave after arriving (' + day(arrive) + '). Which day do they leave?', [], 'from');
    if (r.status === 'inhouse' && depart < c.bdate) return say('That date has passed.');
    if (arrive === r.arrive && depart === r.depart) return say(nm(r) + ' already has ' + day(arrive) + ' to ' + day(depart) + '.');
    const out = K(x, 'Change the dates of ' + who(r), ['Now: ' + day(r.arrive) + ' to ' + day(r.depart) + ' (' + plural(n, 'night') + ')', 'New: ' + day(arrive) + ' to ' + day(depart) + ' (' + plural(nights(arrive, depart), 'night') + ')', 'Rate now: ' + money(r.rate || 0) + ' a night. The price follows the hotel\'s usual rules.'], 'resSave', { id: r.id, ...(arrive !== r.arrive ? { arrive } : {}), depart }, 'Change the dates', { resId: r.id });
    if (r.room) { const p = core.roomProblem(c, r.room, r.status === 'inhouse' && c.bdate > arrive ? c.bdate : arrive, depart, r.id); if (p) block(out, p + ' Move the guest first.'); }
    else if (core.availOfType(c, r.type, arrive > c.bdate ? arrive : c.bdate, depart, r.id) < 1) block(out, 'No ' + typeName(c, r.type) + ' rooms are left for those dates.');
    if (r.status === 'inhouse' && depart === c.bdate) warn(out, 'This makes the guest due out today.');
    out.card.undoArgs = { id: r.id, arrive: r.arrive, depart: r.depart };
    return out;
  },
  res_type(core, c, me, x) {
    const f = find(core, c, x, ['reserved', 'inhouse']); if (f.out) return f.out; const r = f.r;
    if (!x.type) return ask(x, 'What kind of room?', typeChips(core, c, r.arrive > c.bdate ? r.arrive : c.bdate, r.depart), 'type');
    if (r.status === 'inhouse') return say('This guest is checked in. Say ‘move ' + r.room + ' to a ' + typeName(c, x.type) + '’.', [chip('Move to a ' + typeName(c, x.type), 'move ' + r.room + ' to a ' + typeName(c, x.type))]);
    if (r.type === x.type) return say(nm(r) + ' is already booked in a ' + typeName(c, x.type) + '.');
    const out = K(x, 'Change the room type of ' + who(r), ['Now: ' + typeName(c, r.type) + (r.room ? ', room ' + r.room : ''), 'New: ' + typeName(c, x.type) + (r.room ? ' (room ' + r.room + ' is taken off)' : ''), 'Rate now: ' + money(r.rate || 0) + ' a night. The price follows the new room type unless it was typed by hand.'], 'resSave', { id: r.id, type: x.type, room: '' }, 'Change the room type', { resId: r.id });
    if (core.availOfType(c, x.type, r.arrive > c.bdate ? r.arrive : c.bdate, r.depart, r.id) < 1) block(out, 'No ' + typeName(c, x.type) + ' rooms are left for those dates.');
    out.card.undoArgs = { id: r.id, type: r.type, room: r.room || '' };
    return out;
  },
  res_rate(core, c, me, x) {
    const f = find(core, c, x, ['inhouse', 'reserved']); if (f.out) return f.out; const r = f.r;
    if (!x.amount) return ask(x, 'What should the nightly rate be? (now ' + money(r.rate || 0) + ')', [], 'amount');
    const from = r.arrive > c.bdate ? r.arrive : c.bdate; let old = 0, n = 0; for (let d = from; d < r.depart; d = addDays(d, 1)) { old += core.nightRate(r, d); n++; }
    const out = K(x, 'Change the rate of ' + who(r) + ' to ' + money(x.amount) + ' a night', ['Rate now: ' + money(r.rate || 0), 'Nights still to charge: ' + n + ' (' + day(from) + ' to ' + day(r.depart) + ')', 'Those nights: ' + money(old) + ' now, ' + money(x.amount * n) + ' after (before tax)', r.status === 'inhouse' && from > r.arrive ? 'Nights already charged follow the hotel\'s rule for rate changes (Setup › Stay Rules).' : ''], 'resSave', { id: r.id, rate: x.amount, rateManual: true }, 'Change the rate', { resId: r.id });
    if (!core.permsOf(me).rate) block(out, 'Only the owner, a manager, or a login allowed to change rates, can change a rate.');
    if (r.rate && !(r.rates && Object.values(r.rates).some(v => v !== r.rate))) out.card.undoArgs = { id: r.id, rate: r.rate, rateManual: true };
    return out;
  },
  night_rate(core, c, me, x) {
    const f = find(core, c, x, ['inhouse', 'reserved']); if (f.out) return f.out; const r = f.r, on = x.from || c.bdate;
    if (!(on >= r.arrive && on < r.depart)) return say(day(on) + ' is not a night of this stay (' + day(r.arrive) + ' to ' + day(r.depart) + ').');
    if (!x.amount) return ask(x, 'What rate for that night? (now ' + money(core.nightRate(r, on)) + ')', [], 'amount');
    const out = K(x, 'Rate for one night: ' + money(x.amount) + ' · ' + who(r), ['Night of ' + day(on), 'Now: ' + money(core.nightRate(r, on)), 'New: ' + money(x.amount), 'The other nights stay as they are.'], 'nightRateSet', { id: r.id, on, rate: x.amount, toEnd: false }, 'Change that night', { resId: r.id });
    if (!core.permsOf(me).rate) block(out, 'Only the owner, a manager, or a login allowed to change rates, can change a rate.');
    out.card.undoArgs = { id: r.id, on, rate: core.nightRate(r, on), toEnd: false };
    return out;
  },
  res_field(core, c, me, x) {
    const W = { phone: 'phone number', email: 'e-mail address', notes: 'notes', name: 'name', adults: 'number of adults', vehicle: 'vehicle', requests: 'special requests' };
    const f = find(core, c, x, ['inhouse', 'reserved']); if (f.out) return f.out; const r = f.r;
    if (!x.text) return ask(x, x.field === 'notes' ? 'What should the note say?' : 'What is the new ' + W[x.field] + '?', [], 'text');
    let args, was, now;
    if (x.field === 'notes') { now = clip((r.notes ? r.notes + '\n' : '') + x.text, 1000); args = { id: r.id, notes: now }; was = r.notes || ''; }
    else if (x.field === 'name') { const w = x.text.trim().split(/\s+/), last = cap(w.pop().toLowerCase()), first = cap(w.join(' ').toLowerCase()) || r.first || ''; args = { id: r.id, last, first }; was = nm(r); now = last + (first ? ', ' + first : ''); }
    else if (x.field === 'adults') { args = { id: r.id, adults: Math.max(1, Math.min(20, parseInt(x.text, 10) || 1)) }; was = String(r.adults || 1); now = String(args.adults); }
    else { args = { id: r.id, [x.field]: x.text }; was = r[x.field] || ''; now = x.text; }
    const out = K(x, (x.field === 'notes' ? 'Add a note to ' : 'Change the ' + W[x.field] + ' of ') + who(r), x.field === 'notes' ? ['New note: ' + x.text, was ? 'The notes already there are kept.' : ''] : ['Now: ' + (was || '(none)'), 'New: ' + now], 'resSave', args, 'Save', { resId: r.id });
    out.card.undoArgs = x.field === 'notes' ? { id: r.id, notes: was } : x.field === 'name' ? { id: r.id, last: r.last, first: r.first || '' } : x.field === 'adults' ? { id: r.id, adults: r.adults || 1 } : { id: r.id, [x.field]: was };
    return out;
  },
  assign_room(core, c, me, x) {
    const f = find(core, c, { ...x, room: '' }, ['reserved', 'inhouse']); if (f.out) return f.out; const r = f.r;
    if (!x.to) { const free = freeRooms(core, c, r.type, r.arrive > c.bdate ? r.arrive : c.bdate, r.depart, r.arrive <= c.bdate, isOnlineRes(r)).slice(0, 8); return ask(x, 'Which room for ' + nm(r) + '?', free.map(z => chip('Room ' + z.no, z.no)), 'to'); }
    const to = c.rooms.find(z => z.no === x.to), p = core.roomProblem(c, to.no, r.arrive > c.bdate ? r.arrive : c.bdate, r.depart, r.id);
    if (r.room === to.no) return say(nm(r) + ' already has room ' + to.no + '.');
    const out = K(x, 'Give room ' + to.no + ' to ' + nm(r), [day(r.arrive) + ' to ' + day(r.depart), 'Room now: ' + (r.room || 'none'), 'New room: ' + to.no + ' (' + typeName(c, to.type) + ')'], 'resSave', { id: r.id, room: to.no }, 'Assign the room', { resId: r.id });
    if (p) block(out, p); if (to.type !== r.type) warn(out, 'Room ' + to.no + ' is a ' + typeName(c, to.type) + ', the booking is a ' + typeName(c, r.type) + '. The room type changes with it.');
    out.card.undoArgs = { id: r.id, room: r.room || '', type: r.type };
    return out;
  },
  unassign_room(core, c, me, x) {
    const f = find(core, c, x, ['reserved', 'inhouse']); if (f.out) return f.out; const r = f.r;
    if (r.status === 'inhouse') return say(nm(r) + ' is checked in to room ' + r.room + '. A checked-in guest needs a room: say ‘move ' + r.room + ' to …’ or ‘undo check in ' + r.room + '’.');
    if (!r.room) return say(nm(r) + ' has no room yet.');
    const out = K(x, 'Take room ' + r.room + ' off ' + nm(r), ['The booking stays: ' + day(r.arrive) + ' to ' + day(r.depart) + ', ' + typeName(c, r.type)], 'resSave', { id: r.id, room: '' }, 'Take the room off', { resId: r.id });
    out.card.undoArgs = { id: r.id, room: r.room };
    return out;
  },
  undo_checkin(core, c, me, x) {
    const f = find(core, c, x, ['inhouse']); if (f.out) return f.out; const r = f.r;
    const out = K(x, 'Undo the check-in of ' + who(r), ['The booking goes back to arriving. Money on the folio stays.'], 'undoCheckIn', { id: r.id }, 'Undo check-in', { resId: r.id });
    if (core.one("SELECT 1 x FROM lines WHERE res=? AND code='RM'", r.id)) block(out, 'Room charges were already posted, so the check-in cannot be undone. Check the guest out instead.');
    return out;
  },
  undo_checkout(core, c, me, x) {
    const f = find(core, c, x, ['out']); if (f.out) return f.out; const r = f.r;
    const out = K(x, 'Undo the check-out of ' + who(r), ['The guest is checked in to room ' + r.room + ' again.'], 'undoCheckOut', { id: r.id }, 'Undo check-out', { resId: r.id });
    if (r.depart < c.bdate) block(out, 'This stay ended before today, so it cannot be reopened.'); return out;
  },
  reinstate(core, c, me, x) {
    const f = find(core, c, x, ['cancelled', 'noshow']); if (f.out) return f.out; const r = f.r;
    const out = K(x, 'Reinstate the reservation of ' + who(r), [day(r.arrive) + ' to ' + day(r.depart) + ', ' + typeName(c, r.type)], 'reinstate', { id: r.id }, 'Reinstate', { resId: r.id });
    if (r.depart <= c.bdate) block(out, 'The stay dates have passed.'); return out;
  },

  /* folio */
  recur_remove(core, c, me, x) {
    const f = find(core, c, x, ['inhouse', 'reserved']); if (f.out) return f.out; const r = f.r, all = (r.recur || []).map((v, i) => ({ ...v, i }));
    if (!all.length) return say(who(r) + ' has no recurring charge.');
    let list = x.code ? all.filter(v => v.code === x.code) : all; if (x.index != null) list = all.filter(v => v.i === x.index); if (!list.length) list = all;
    if (list.length > 1) return ask({ ...x, id: r.id }, 'Which recurring charge?', list.map(v => chip(codeName(c, v.code) + ' ' + money(v.amount), 'recurring ' + (v.i + 1))), 'index');
    const v = list[0], out = K(x, 'Stop the recurring ' + codeName(c, v.code) + ' of ' + money(v.amount) + ' · ' + who(r), ['It will not post on any more nights.', 'Charges already posted stay on the folio.'], 'recurRemove', { id: r.id, index: v.i }, 'Stop it', { resId: r.id });
    out.card.undo = { op: 'recurAdd', args: { id: r.id, code: v.code, amount: v.amount, comment: v.comment || '', from: v.from, to: v.to }, title: 'Put the recurring ' + codeName(c, v.code) + ' back on ' + who(r), lines: [money(v.amount) + ' every night'] };
    return out;
  },
  void_line(core, c, me, x) {
    const f = find(core, c, x, ['inhouse', 'reserved', 'out']); if (f.out) return f.out; const r = f.r;
    const all = core.rows('SELECT * FROM lines WHERE res=? ORDER BY id', r.id), isPay = l => (c.codes || []).some(k => k.code === l.code && ['CASH', 'CRED', 'AREC', 'GFTCRD'].includes(k.type));
    const live = all.filter(l => !l.voided && !l.par && !/^(VOID|EDIT #\d+):/.test(l.comment || ''));
    let list = live;
    if (x.line) list = live.filter(l => l.id === x.line);
    else {
      if (x.code) list = list.filter(l => l.code === x.code); else list = list.filter(l => x.pay ? isPay(l) : !isPay(l));
      if (x.amount) list = list.filter(l => Math.abs(l.amount) === x.amount);
      if (x.last) list = list.slice(-1);
    }
    if (!list.length) return say('I found no ' + (x.code ? codeName(c, x.code) + ' ' : x.pay ? 'payment ' : 'charge ') + 'on ' + who(r) + ' to void.');
    if (list.length > 1) return ask({ ...x, id: r.id }, 'Which line?', list.slice(-6).map(l => chip((l.descr || codeName(c, l.code)) + ' ' + money(Math.abs(l.amount)) + ' · ' + day(l.bdate), 'line ' + l.id)), 'line');
    const l = list[0], i = all.findIndex(y => y.id === l.id), kids = []; for (const y of all.slice(i + 1, i + 9)) { if (y.par === l.code && !y.voided) kids.push(y); else break; }
    const tax = kids.reduce((s, y) => s + y.amount, 0), total = l.amount + tax, bal = core.balance(r.id), pay = isPay(l);
    const out = K(x, 'Void ' + (l.descr || codeName(c, l.code)) + ' ' + money(Math.abs(l.amount)) + ' · ' + who(r), ['Posted ' + day(l.bdate) + (l.user ? ' by ' + l.user : ''), tax ? 'Its tax of ' + money(tax) + ' is voided with it: ' + money(total) + ' in all' : '', 'Balance now: ' + money(bal), 'Balance after: ' + money(bal - total), 'The line stays on the folio, struck out, with a VOID line dated today.', pay && /CRED/.test(((c.codes || []).find(k => k.code === l.code) || {}).type) ? 'Do the reversal on the card terminal too.' : ''], 'voidLine', { line: l.id, comment: x.reason || '' }, pay ? 'Void the payment' : 'Void the charge', { resId: r.id });
    if (r.status === 'out' && !bossOf(me)) block(out, 'The guest has checked out. A manager must void this.');
    if (l.bdate !== c.bdate && !bossOf(me)) block(out, 'Only a manager can void a line from an earlier day.');
    return out;
  },
  line_edit(core, c, me, x) {
    const f = find(core, c, x, ['inhouse', 'reserved', 'out']); if (f.out) return f.out; const r = f.r;
    const all = core.rows('SELECT * FROM lines WHERE res=? ORDER BY id', r.id), live = all.filter(l => !l.voided && !l.par && l.amount > 0 && !/^(VOID|EDIT #\d+):/.test(l.comment || '') && !all.some(y => String(y.comment || '').startsWith('EDIT #' + l.id + ':')));
    let list = x.line ? live.filter(l => l.id === x.line) : live.filter(l => x.code ? l.code === x.code : true);
    if (!list.length) return say('I found no ' + (x.code ? codeName(c, x.code) + ' ' : '') + 'charge on ' + who(r) + ' to correct.');
    if (list.length > 1) return ask({ ...x, id: r.id }, 'Which charge?', list.slice(-6).map(l => chip((l.descr || codeName(c, l.code)) + ' ' + money(l.amount) + ' · ' + day(l.bdate), 'line ' + l.id)), 'line');
    const l = list[0]; if (!x.amount) return ask({ ...x, id: r.id, line: l.id }, 'What should the amount be? (now ' + money(l.amount) + ')', [], 'amount');
    if (!x.reason) return ask({ ...x, id: r.id, line: l.id }, 'Why is it changed? (the folio keeps the reason)', [chip('Wrong amount'), chip('Guest complaint'), chip('Posted by mistake')], 'reason');
    const out = K(x, 'Correct ' + (l.descr || codeName(c, l.code)) + ' from ' + money(l.amount) + ' to ' + money(x.amount) + ' · ' + who(r), ['Reason: ' + x.reason, 'The old line and its tax are taken off and posted again with tax on the new amount.', 'Balance now: ' + money(core.balance(r.id))], 'lineEdit', { res: r.id, id: l.id, amount: x.amount, reason: x.reason }, 'Correct the line', { resId: r.id });
    if (!core.permsOf(me).edit) block(out, 'Only an owner, a manager, or a login allowed to edit folio lines, can edit a line.');
    return out;
  },
  print(core, c, me, x) {
    const f = find(core, c, x, x.what === 'folio' ? ['inhouse', 'reserved', 'out'] : ['reserved', 'inhouse', 'out']); if (f.out) return f.out; const r = f.r, W = { folio: 'the folio', reg: 'the registration card', conf: 'the confirmation letter' };
    return K(x, 'Print ' + W[x.what] + ' · ' + who(r), [day(r.arrive) + ' to ' + day(r.depart) + ' · confirmation ' + r.conf], null, null, 'Print', { open: { w: 'print', what: x.what, id: r.id }, resId: r.id });
  },
  email(core, c, me, x) {
    const f = find(core, c, x, x.what === 'folio' ? ['inhouse', 'out', 'reserved'] : x.what === 'pay' ? ['reserved', 'inhouse', 'out'] : ['reserved', 'inhouse', 'cancelled']); if (f.out) return f.out; const r = f.r, to = x.email || r.email || '';
    if (!to) return ask({ ...x, id: r.id }, 'What e-mail address should it go to? (' + nm(r) + ' has none saved)', [], 'email');
    if (x.what === 'pay') { const amt = x.amount || Math.max(0, core.balance(r.id)); if (!amt) return ask({ ...x, id: r.id }, 'How much should the guest be asked to pay?', [], 'amount'); return K(x, 'E-mail a request for ' + money(amt) + ' · ' + who(r), ['To: ' + to, 'It asks for the money; nothing is charged.'], 'emailPay', { id: r.id, amount: amt, to }, 'Send it', { resId: r.id }); }
    const op = x.what === 'folio' ? 'emailFolio' : 'emailConf';
    return K(x, 'E-mail the ' + (x.what === 'folio' ? 'folio' : r.status === 'cancelled' ? 'cancellation' : 'confirmation') + ' · ' + who(r), ['To: ' + to, day(r.arrive) + ' to ' + day(r.depart)], op, { id: r.id, to }, 'Send it', { resId: r.id });
  },

  /* prices and rooms */
  price(core, c, me, x) {
    const types = x.types && x.types.length ? x.types.filter(t => c.types.some(y => y.code === t)) : [];
    if (!types.length) return ask(x, 'Which rooms?', [chip('All rooms'), ...liveTypes(c).slice(0, 7).map(t => chip(t.name, t.code))], 'types');
    if (!x.from) return ask(x, 'For which nights?', [chip('Tonight'), chip('Tomorrow'), chip('This weekend'), chip('Friday')], 'from');
    if (!x.amount && !x.pct) return ask(x, 'What price a night?', [], 'amount');
    const to = x.to && x.to >= x.from ? x.to : x.from; if (x.from < c.bdate) return say(day(x.from) + ' has passed.');
    const span = nights(x.from, to) + 1; if (span > 62) return say('That is more than two months. For long seasons use Setup › Rates, where you can see the whole list.', [chip('Open Setup › Rates', 'open rates setup')]);
    const add = [], lines = []; let bad = '';
    for (const t of types) {
      const list = []; for (let d = x.from; d <= to; d = addDays(d, 1)) { const old = core.rateFor(c, t, d); let v = x.mode === 'up' ? old + x.amount : x.mode === 'down' ? old - x.amount : x.mode === 'pctup' ? Math.round(old * (100 + x.pct) / 100) : x.mode === 'pctdown' ? Math.round(old * (100 - x.pct) / 100) : x.amount; if (v <= 0) bad = 'The new price of ' + typeName(c, t) + ' would be ' + money(v) + '.'; list.push({ d, old, v }); }
      for (const e of list) { const last = add[add.length - 1]; if (last && last.type === t && last.rate === e.v && addDays(last.to, 1) === e.d) last.to = e.d; else add.push({ name: 'Chat ' + day(e.d), from: e.d, to: e.d, days: [], type: t, rate: e.v }); }
      if (list.length <= 7) lines.push(typeName(c, t) + ': ' + list.map(e => day(e.d) + ' ' + money(e.old) + ' → ' + money(e.v)).join('; '));
      else lines.push(typeName(c, t) + ': ' + list.length + ' nights, now ' + money(Math.min(...list.map(e => e.old))) + ' to ' + money(Math.max(...list.map(e => e.old))) + ', new ' + money(Math.min(...list.map(e => e.v))) + ' to ' + money(Math.max(...list.map(e => e.v))));
    }
    if (bad) return say(bad + ' Nothing was changed.');
    // a price far from today's is said on the card, in case it was mistyped or misheard
    const far = []; for (const t of types) { const today = core.rateFor(c, t, c.bdate), v = add.filter(e => e.type === t).map(e => e.rate).find(r => today && (r < today / 2 || r > today * 3)); if (v != null) far.push(typeName(c, t) + ': ' + money(v) + ' is ' + (v < today ? 'less than half of' : 'more than three times') + ' today\'s price of ' + money(today) + '. Check the number before you press.'); }
    const out = K(x, 'Change the price for ' + (span === 1 ? day(x.from) : span + ' nights, ' + day(x.from) + ' to ' + day(to)), [...lines.slice(0, 12), lines.length > 12 ? 'and ' + (lines.length - 12) + ' more room types' : '', 'Reservations already made keep their price. It goes on Setup › Rates, where you can take it off.'], 'configSave', { config: { rateRules: [...(c.rateRules || []), ...add] } }, 'Change the price');
    far.forEach(w => warn(out, w));
    if (!core.permsOf(me).setup) block(out, 'Only the owner, a manager, or a login allowed to change Setup, can change prices.');
    if ((c.rateRules || []).length + add.length > 300) block(out, 'The hotel\'s list of dated prices is full. Remove old lines in Setup › Rates.');
    // "undo" takes off only the lines this card adds, and only while each night still has the price this card gave it
    const prices = []; for (const e of add) for (let d = e.from; d <= e.to; d = addDays(d, 1)) prices.push(['price', e.type, d, String(e.rate)]);
    out.card.undo = { x: { a: 'price_undo', add } }; out.card.sets = prices;
    return out;
  },
  price_undo(core, c, me, x) {
    const list = (c.rateRules || []).slice(), mine = [], same = (a, b) => a.name === b.name && a.from === b.from && a.to === b.to && a.type === b.type && a.rate === b.rate;
    for (const e of x.add || []) { let i = list.length - 1; while (i >= 0 && !same(list[i], e)) i--; if (i < 0) return say('I will not undo it: the dated price for ' + typeName(c, e.type) + ' on ' + day(e.from) + ' was changed or taken off since. Nothing was changed. See Setup › Rates.'); mine.push(list.splice(i, 1)[0]); }
    if (!mine.length) return say('There is nothing to take back.');
    const out = K(x, 'Take that price change back', [...mine.slice(0, 12).map(e => typeName(c, e.type) + ', ' + day(e.from) + (e.to !== e.from ? ' to ' + day(e.to) : '') + ': ' + money(e.rate) + ' comes off, ' + money(core.rateFor({ ...c, rateRules: list }, e.type, e.from)) + ' applies again'), mine.length > 12 ? 'and ' + (mine.length - 12) + ' more' : '', 'Every other dated price stays.'], 'configSave', { config: { rateRules: list } }, 'Put it back');
    if (!core.permsOf(me).setup) block(out, 'Only the owner, a manager, or a login allowed to change Setup, can change prices.');
    return out;
  },
  group_new(core, c, me, x) {
    if (modOff(c, 'groups')) return say('Groups are turned off at this hotel (Setup › Features).');
    if (!x.name) return ask(x, 'What is the group called?', [], 'gname');
    if (!x.from) return ask(x, 'When do they arrive?', WHEN, 'from');
    const to = x.to && x.to > x.from ? x.to : x.nights ? addDays(x.from, x.nights) : ''; if (!to) return ask(x, 'How many nights?', HOWLONG, 'nights');
    if (x.from < c.bdate) return say(day(x.from) + ' has passed.');
    if (!x.count) return ask(x, 'How many rooms?', [], 'count'); if (!x.type) return ask(x, 'What kind of room?', typeChips(core, c, x.from, to), 'type');
    const a = { name: cap(x.name), arrive: x.from, depart: to, blocks: { [x.type]: x.count }, ...(x.amount ? { rates: { [x.type]: x.amount } } : {}) };
    const out = K(x, 'Hold ' + x.count + ' ' + typeName(c, x.type) + ' rooms for ' + a.name, [day(x.from) + ' to ' + day(to) + ' (' + plural(nights(x.from, to), 'night') + ')', x.amount ? 'Group price: ' + money(x.amount) + ' a night' : 'Group price: the normal price', 'These rooms are not sold to others. Add the guests under Groups.'], 'groupSave', a, 'Make the group block');
    const free = core.availOfType(c, x.type, x.from, to, 0); if (free < x.count) block(out, 'Only ' + free + ' ' + typeName(c, x.type) + ' rooms are free for those dates.');
    return out;
  },
  group_end(core, c, me, x) {
    if (modOff(c, 'groups')) return say('Groups are turned off at this hotel (Setup › Features).');
    let list = core.groups().filter(g => g.status !== 'cancelled' && g.depart > c.bdate);
    if (x.id) list = list.filter(g => g.id === x.id); else if (x.name) list = list.filter(g => x.name.split(' ').every(w => g.name.toLowerCase().includes(w)));
    if (!list.length) return say('I found no group block' + (x.name ? ' called "' + cap(x.name) + '"' : '') + '.');
    if (list.length > 1) return ask(x, 'Which group?', list.slice(0, 6).map(g => chip(g.name + ' · ' + day(g.arrive), 'group ' + g.id)), 'group');
    const g = list[0], booked = core.activeRes().filter(r => r.groupId === g.id).length;
    const out = K(x, 'End the group block of ' + g.name, [day(g.arrive) + ' to ' + day(g.depart), 'Rooms held but not booked go back on sale.', booked ? booked + (booked === 1 ? ' reservation of this group stays booked.' : ' reservations of this group stay booked.') : ''], 'groupSave', { id: g.id, status: 'cancelled' }, 'End the block');
    out.card.undo = { op: 'groupSave', args: { id: g.id, status: 'active' }, title: 'Put the group block of ' + g.name + ' back', lines: [] };
    return out;
  },
  block_dates(core, c, me, x) {
    const rooms = x.rooms || []; if (!rooms.length) return ask(x, 'Which room should be blocked?', [], 'rooms');
    const start = x.from || c.bdate, end = x.to && x.to >= start ? x.to : addDays(start, (x.nights || 1) - 1); if (start < c.bdate) return say(day(start) + ' has passed.');
    const out = K(x, 'Take ' + (rooms.length === 1 ? 'room ' + rooms[0] : rooms.length + ' rooms') + ' out of order', ['Rooms: ' + rooms.join(', '), day(start) + ' through ' + day(end), 'Reason: ' + (x.reason || 'Out of order')], 'blockAddMany', { rooms, start, end, reason: x.reason || 'Out of order' }, 'Take out of order');
    const busy = rooms.filter(no => core.activeRes().some(r => r.room === no && r.arrive <= end && start < r.depart)); if (busy.length) block(out, 'These rooms have a guest or reservation in those dates: ' + busy.join(', ') + '. Move them first.');
    return out;
  },
  unblock(core, c, me, x) {
    const rooms = x.rooms || []; if (!rooms.length) return ask(x, 'Which room should go back in order?', [], 'rooms');
    const list = core.blocks().filter(b => rooms.includes(b.room) && b.end >= c.bdate);
    if (!list.length) return say((rooms.length === 1 ? 'Room ' + rooms[0] + ' is' : 'Those rooms are') + ' not out of order.');
    const out = K(x, 'Put ' + (rooms.length === 1 ? 'room ' + rooms[0] : rooms.length + ' rooms') + ' back in order', list.slice(0, 10).map(b => 'Room ' + b.room + ': remove the block ' + day(b.start) + ' to ' + day(b.end) + (b.reason ? ' (' + clip(b.reason, 60) + ')' : '')), null, null, 'Put back in order', { ops: list.map(b => ['blockRemove', { id: b.id }]) });
    out.card.undo = list.length === 1 ? { op: 'blockAdd', args: { room: list[0].room, start: list[0].start < c.bdate ? c.bdate : list[0].start, end: list[0].end, reason: list[0].reason }, title: 'Take room ' + list[0].room + ' out of order again', lines: [] } : null;
    return out;
  },

  /* housekeeping */
  hk_assign(core, c, me, x) {
    if (!x.rooms || !x.rooms.length) return ask(x, 'Which rooms?', [], 'rooms');
    if (!x.name) return ask(x, 'Who should clean them?', (c.housekeepers || []).slice(0, 8).map(h => chip(h)), 'hkname');
    const name = (c.housekeepers || []).find(h => h.toLowerCase() === x.name || h.toLowerCase().split(' ')[0] === x.name) || (x.name === 'nobody' ? '' : cap(x.name)), st = core.roomState();
    const out = K(x, name ? 'Give ' + (x.rooms.length === 1 ? 'room ' + x.rooms[0] : x.rooms.length + ' rooms') + ' to ' + name : 'Take the housekeeper off ' + (x.rooms.length === 1 ? 'room ' + x.rooms[0] : x.rooms.length + ' rooms'), ['Rooms: ' + x.rooms.join(', ')], null, null, 'Assign', { ops: x.rooms.slice(0, 80).map(no => ['hkSet', { room: no, hk: name }]) });
    if (name && (c.housekeepers || []).length && !(c.housekeepers || []).includes(name)) warn(out, name + ' is not on the hotel\'s list of housekeepers.');
    if (x.rooms.length === 1) out.card.undo = { op: 'hkSet', args: { room: x.rooms[0], hk: (st[x.rooms[0]] || {}).hk || '' }, title: 'Put the housekeeper of room ' + x.rooms[0] + ' back', lines: ['Housekeeper: ' + ((st[x.rooms[0]] || {}).hk || 'none')] };
    return out;
  },
  hk_dnd(core, c, me, x) {
    if (!x.rooms || !x.rooms.length) return ask(x, 'Which room?', [], 'rooms');
    const out = K(x, (x.on ? 'Mark ' : 'Take Do Not Disturb off ') + 'room ' + x.rooms.join(', ') + (x.on ? ' Do Not Disturb' : ''), [], null, null, 'Save', { ops: x.rooms.map(no => ['hkSet', { room: no, dnd: !!x.on }]) });
    out.card.undo = x.rooms.length === 1 ? { op: 'hkSet', args: { room: x.rooms[0], dnd: !x.on }, title: (x.on ? 'Take Do Not Disturb off room ' : 'Mark Do Not Disturb on room ') + x.rooms[0], lines: [] } : null;
    return out;
  },
  hk_note(core, c, me, x) {
    if (!x.rooms || !x.rooms.length) return ask(x, 'Which room is the note for?', [], 'rooms'); if (!x.text) return ask(x, 'What should the note say?', [], 'text');
    const was = (core.roomState()[x.rooms[0]] || {}).note || '';
    const out = K(x, 'Housekeeping note for room ' + x.rooms[0], ['Note: ' + x.text, was ? 'It replaces: ' + was : ''], 'hkSet', { room: x.rooms[0], note: x.text }, 'Save the note');
    out.card.undo = { op: 'hkSet', args: { room: x.rooms[0], note: was }, title: 'Put the old housekeeping note of room ' + x.rooms[0] + ' back', lines: [was || '(no note)'] };
    return out;
  },
  hk_mark(core, c, me, x) {
    if (!x.rooms || !x.rooms.length) return ask(x, 'Which room?', [], 'rooms');
    return K(x, 'Mark room ' + x.rooms[0] + ' as being cleaned', ['It shows Cleaning on the housekeeping screen.'], 'hkMark', { room: x.rooms[0], status: 'cleaning' }, 'Mark Cleaning');
  },
  wo_add(core, c, me, x) {
    if (modOff(c, 'workOrders')) return say('Work orders are turned off at this hotel (Setup › Features).');
    if (!x.rooms || !x.rooms.length) return ask(x, 'Which room is the work order for?', [], 'rooms');
    const reasons = (c.woReasons || []).filter(r => r.active).map(r => r.name);
    let reason = reasons.find(r => r.toLowerCase() === String(x.reason || '').toLowerCase()) || reasons.find(r => r.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2).some(w => (' ' + (x.text || '') + ' ').includes(' ' + w)));
    // the words of the problem say what kind it is; a sentence about something broken is not asked about it again
    const said = ' ' + (x.text || '').toLowerCase() + ' ', k = x.reason ? null : [['Plumbing', /\b(toilet|sink|shower|tub|faucet|tap|drain|water|leak\w*|clog\w*|flush\w*|overflow\w*)\b/], ['Heat/Air Conditioning', /\b(ac|a\/c|a c|air|heat|heater|heating|cooling)\b/], ['Television', /\b(tv|television|remote)\b/], ['Door Lock', /\b(lock|door)\b/], ['Glass', /\b(window|glass|mirror)\b/], ['Telephone', /\bphone\b/], ['Drapes', /\b(curtains?|drapes?|blinds?)\b/], ['Painting', /\bpaint/]].find(y => y[1].test(said));
    const guess = !reason && (reasons.find(r => k && r === k[0]) || (/\b(not working|broken|not cooling|clogged|leak\w*)\b/.test(said) ? reasons.find(r => /maintenance|other/i.test(r)) || reasons[0] : ''));
    if (!reason && guess) reason = guess;
    if (!reason) return ask(x, 'What kind of problem is it?', reasons.slice(0, 12).map(r => chip(r)), 'reason');
    return K(x, 'Work order for room ' + x.rooms[0], ['Problem: ' + reason, x.text ? 'Note: ' + x.text : ''], 'woAdd', { room: x.rooms[0], reason, notes: x.text || '' }, 'Open the work order');
  },
  wo_done(core, c, me, x) {
    if (modOff(c, 'workOrders')) return say('Work orders are turned off at this hotel (Setup › Features).');
    let list = core.woList().filter(w => w.status === 'open'); if (x.line) list = list.filter(w => w.id === x.line); else if (x.rooms && x.rooms.length) list = list.filter(w => x.rooms.includes(w.room));
    if (!list.length) return say('I found no open work order' + (x.rooms && x.rooms.length ? ' for room ' + x.rooms[0] : '') + '.');
    if (list.length > 1) return ask(x, 'Which work order?', list.slice(0, 6).map(w => chip('Room ' + w.room + ' · ' + w.reason + (w.notes ? ' · ' + clip(w.notes, 30) : ''), 'work order ' + w.id)), 'line');
    const w = list[0], back = !!w.blockId && me.role !== 'hk';
    return K(x, 'Work order done · room ' + w.room, ['Problem: ' + w.reason, w.notes ? 'Note: ' + w.notes : '', back ? 'The room goes back in order.' : ''], 'woDone', { id: w.id, putBack: back }, 'Mark done');
  },
  lf_add(core, c, me, x) {
    if (!x.text) return ask(x, 'What was found?', [], 'text');
    const room = (x.rooms || [])[0] || '';
    return K(x, 'Lost and found: ' + x.text, [room ? 'Room ' + room : 'No room given', 'Found ' + day(c.bdate), 'Kept until it is returned.'], 'lfSave', { item: x.text, room, kind: 'found', foundOn: c.bdate, status: 'held' }, 'Add to the log');
  },
  lf_done(core, c, me, x) {
    let list = core.lfList().filter(i => i.status === 'held' || i.status === 'claimed');
    if (x.line) list = list.filter(i => i.id === x.line); else { if (x.rooms && x.rooms.length) list = list.filter(i => x.rooms.includes(i.room)); const w = String(x.text || '').toLowerCase().split(/\s+/).filter(k => k.length > 2); if (w.length) list = list.filter(i => w.some(k => String(i.item).toLowerCase().includes(k))); }
    if (!list.length) return say('I found no item like that in Lost and Found.');
    if (list.length > 1) return ask(x, 'Which item?', list.slice(0, 6).map(i => chip(i.item + (i.room ? ' · room ' + i.room : ''), 'item ' + i.id)), 'line');
    const i = list[0], status = x.status || 'returned', keep = {}; for (const k of ['kind', 'item', 'foundOn', 'room', 'foundBy', 'cond', 'guest', 'contact', 'location', 'returnedOn', 'notes']) keep[k] = i[k] || '';
    const out = K(x, 'Lost and found: ' + i.item + ' was ' + status, [i.room ? 'Room ' + i.room : '', x.name ? 'To: ' + cap(x.name) : ''], 'lfSave', { id: i.id, ...keep, status, guest: x.name ? cap(x.name) : keep.guest }, 'Save');
    out.card.undo = { op: 'lfSave', args: { id: i.id, ...keep, status: i.status }, title: 'Put "' + i.item + '" back as ' + i.status, lines: [] };
    return out;
  },

  /* reminders, Do Not Rent, members, companies */
  reminder(core, c, me, x) {
    const f = find(core, c, x, ['inhouse', 'reserved']); if (f.out) return f.out; const r = f.r;
    if (!x.from) return ask({ ...x, id: r.id }, 'Which day should the reminder show?', [chip('Today'), chip('Tomorrow'), chip('Friday'), chip('Saturday')], 'from');
    if (!x.text) return ask({ ...x, id: r.id }, 'What should the reminder say?', [], 'text');
    if (x.from < c.bdate) return say(day(x.from) + ' has passed. Pick today or a later day.');
    const out = K(x, 'Reminder for ' + day(x.from) + ' · ' + who(r), ['"' + x.text + '"', 'It shows on the reservation and on Home from that day until someone marks it done.'], 'remindAdd', { id: r.id, on: x.from, text: x.text }, 'Add the reminder', { resId: r.id });
    return out;
  },
  dnr_add(core, c, me, x) {
    if (modOff(c, 'dnr')) return say('The Do Not Rent list is turned off at this hotel (Setup › Features).');
    let last = x.last, first = x.first, extra = {};
    if (x.room || x.id) { const f = find(core, c, x, ['inhouse', 'out', 'reserved']); if (f.out) return f.out; last = f.r.last; first = f.r.first; extra = { ...(f.r.guestId ? { guestId: f.r.guestId } : {}), ...(f.r.phone ? { phone: f.r.phone } : {}), ...(f.r.dob ? { dob: f.r.dob } : {}) }; }
    if (!last) return ask(x, 'Who should go on the Do Not Rent list?', [], 'name');
    if (!x.reason) return ask(x, 'Why? The reason is kept with the name.', DNR_CATEGORIES.map(v => chip(v)), 'reason');
    const s = x.reason.toLowerCase(), category = DNR_CATEGORIES.find(v => v.toLowerCase() === s) || (/damag|broke|trash/.test(s) ? 'Damage' : /not pay|no pay|unpaid|owe|charge ?back|payment/.test(s) ? 'Non-payment' : /steal|stole|theft|took/.test(s) ? 'Theft' : /violen|threat|fight|police/.test(s) ? 'Violence or threats' : /smok/.test(s) ? 'Smoking' : /too many|people|party/.test(s) ? 'Too many people' : 'Other');
    return K(x, 'Add ' + [cap(first || ''), cap(last)].filter(Boolean).join(' ') + ' to Do Not Rent', ['Reason type: ' + category, 'Reason: ' + x.reason, 'Every front desk that shares this list is warned when this guest books.'], 'dnrAdd', { last: cap(last), first: cap(first || ''), reason: x.reason, category, ...extra }, 'Add to the list');
  },
  dnr_remove(core, c, me, x) {
    if (modOff(c, 'dnr')) return say('The Do Not Rent list is turned off at this hotel (Setup › Features).');
    let list = core.dnrList(); if (x.line) list = list.filter(e => e.id === x.line); else { if (!x.last && !x.name) return ask(x, 'Who should come off the list?', [], 'name'); const n = x.name || [x.first, x.last].join(' '); list = list.filter(e => hasName(e, n)); }
    if (!list.length) return say('Nobody by that name is on the Do Not Rent list.');
    if (list.length > 1) return ask(x, 'Which entry?', list.slice(0, 6).map(e => chip(nm(e) + ' · ' + clip(e.reason, 30), 'entry ' + e.id)), 'line');
    const e = list[0], out = K(x, 'Take ' + nm(e) + ' off Do Not Rent', ['Added for: ' + e.category + (e.reason ? ' · ' + e.reason : ''), e.hotelName ? 'Added by ' + e.hotelName : ''], 'dnrRemove', { id: e.id }, 'Remove from the list');
    if (!bossOf(me)) block(out, 'Only the owner or a manager can remove a name.');
    out.card.undo = { op: 'dnrAdd', args: { last: e.last, first: e.first, reason: e.reason, category: e.category, guestId: e.guestId || '', dob: e.dob || '', phone: e.phone || '', note: e.note || '' }, title: 'Put ' + nm(e) + ' back on Do Not Rent', lines: [e.category + (e.reason ? ' · ' + e.reason : '')] };
    return out;
  },
  member_link(core, c, me, x) {
    if (!(c.rewards && c.rewards.enabled)) return say('The rewards program is not turned on (Setup › Rewards).');
    const f = find(core, c, x, ['inhouse', 'reserved']); if (f.out) return f.out; const r = f.r;
    if (x.off) { if (!r.memberId) return say(who(r) + ' is not linked to a member.'); const out = K(x, 'Remove the rewards member from ' + who(r), ['Member ' + (r.memberNo || '')], 'memberUnlink', { res: r.id }, 'Remove', { resId: r.id }); out.card.undo = { op: 'memberLink', args: { res: r.id, member: r.memberId }, title: 'Link the member to ' + who(r) + ' again', lines: [] }; return out; }
    const all = core.members(); let list = x.member ? all.filter(m => String(m.number).toLowerCase() === x.member.toLowerCase() || String(m.number).replace(/\D/g, '') === x.member.replace(/\D/g, '')) : all.filter(m => hasName(m, r.last + ' ' + (r.first || '')));
    if (!list.length) return say(x.member ? 'There is no member number ' + x.member + '.' : nm(r) + ' is not a member yet. Open the reservation and click Rewards Member to sign them up.');
    if (list.length > 1) return ask({ ...x, id: r.id }, 'Which member?', list.slice(0, 6).map(m => chip(nm(m) + ' · ' + m.number, 'member ' + m.number)), 'member');
    const m = list[0], out = K(x, 'Link member ' + m.number + ' to ' + who(r), ['Member: ' + nm(m) + ' · ' + m.points + ' points'], 'memberLink', { res: r.id, member: m.id }, 'Link the member', { resId: r.id });
    out.card.undo = { op: 'memberUnlink', args: { res: r.id }, title: 'Remove the rewards member from ' + who(r), lines: [] };
    return out;
  },
  member_points(core, c, me, x) {
    if (!(c.rewards && c.rewards.enabled)) return say('The rewards program is not turned on (Setup › Rewards).');
    const all = core.members(); let list = x.member ? all.filter(m => String(m.number).replace(/\D/g, '') === x.member.replace(/\D/g, '')) : x.name ? all.filter(m => hasName(m, x.name)) : [];
    if (!list.length) return ask({ ...x, member: '', name: '' }, 'Which member? Say the member number or name.', [], 'member');
    if (list.length > 1) return ask(x, 'Which member?', list.slice(0, 6).map(m => chip(nm(m) + ' · ' + m.number, 'member ' + m.number)), 'member');
    const m = list[0]; if (!x.points) return ask(x, 'How many points?', [], 'points'); if (!x.reason) return ask(x, 'Why? The reason is kept on the member.', [chip('Goodwill'), chip('Correction'), chip('Promotion')], 'reason');
    const out = K(x, (x.points > 0 ? 'Add ' + x.points + ' points to ' : 'Take ' + (-x.points) + ' points off ') + nm(m), ['Member ' + m.number, 'Points now: ' + m.points, 'After: ' + (m.points + x.points), 'Reason: ' + x.reason], 'memberAdjust', { id: m.id, points: x.points, reason: x.reason }, 'Change the points');
    if (!bossOf(me)) block(out, 'Only the owner or a manager can change points.');
    if (m.points + x.points < 0) block(out, 'The balance cannot go below 0.');
    out.card.undo = { op: 'memberAdjust', args: { id: m.id, points: -x.points, reason: 'Undo: ' + x.reason }, title: 'Take that points change back for ' + nm(m), lines: [String(-x.points) + ' points'] };
    return out;
  },
  company_add(core, c, me, x) {
    if (modOff(c, 'companies')) return say('Companies are turned off at this hotel (Setup › Features).');
    if (!x.name) return ask(x, 'What is the company called?', [], 'gname');
    const name = cap(x.name); if (core.companies().some(k => String(k.name).toLowerCase() === name.toLowerCase())) return say(name + ' is already in Companies.');
    return K(x, 'Add the company ' + name, [x.phone ? 'Phone: ' + x.phone : '', x.email ? 'E-mail: ' + x.email : '', 'Direct bill and terms are set in the company\'s own window.'], 'companySave', { name, ...(x.phone ? { phone: x.phone } : {}), ...(x.email ? { email: x.email } : {}) }, 'Add the company');
  },
  company_pay(core, c, me, x) {
    if (modOff(c, 'companies')) return say('Companies are turned off at this hotel (Setup › Features).');
    const co = core.companies().find(k => k.id === x.id); if (!co) return say('I could not find that company.');
    if (!x.amount) return ask(x, 'How much did ' + co.name + ' pay?', [], 'amount');
    const pays = (c.codes || []).filter(k => ['CASH', 'CRED'].includes(k.type) && !['GR', 'PO'].includes(k.code));
    if (!x.method) return ask(x, 'How did they pay?', pays.slice(0, 8).map(k => chip(k.name)), 'method');
    const bal = core.arBalance(co.id);
    return K(x, 'Record ' + money(x.amount) + ' ' + codeName(c, x.method) + ' from ' + co.name, ['They owe now: ' + money(bal), 'After: ' + money(bal - x.amount)], 'arPay', { company: co.id, code: x.method, amount: x.amount }, 'Record the payment');
  },

  /* desk, staff, settings */
  grocery(core, c, me, x) {
    if (!x.amount) return ask(x, 'How much grocery cash was collected?', [], 'amount');
    return K(x, 'Grocery cash collected: ' + money(x.amount), ['Goes in the grocery log, not on any guest folio.'], 'grocAdd', { amount: (x.amount / 100).toFixed(2) }, 'Log it');
  },
  chat_post(core, c, me, x) {
    if (!x.text) return ask(x, 'What should the message say?', [], 'text');
    return K(x, 'Post in Staff Chat', ['"' + x.text + '"', 'Everyone at this hotel sees it.'], 'chatPost', { text: x.text }, 'Post it');
  },
  audit_mail(core, c, me, x) {
    const d = x.from || addDays(c.bdate, -1); if (!core.one('SELECT 1 x FROM audits WHERE bdate=?', d)) return say('There is no night audit for ' + day(d) + '.');
    const out = K(x, 'E-mail the night audit report of ' + day(d), ['To: ' + (x.email || 'the saved addresses')], 'auditMailSend', { date: d, to: x.email || '' }, 'Send it');
    if (!(['owner', 'manager', 'night'].includes(me.role) || me.master)) block(out, 'Only the owner, a manager or the night auditor can send the night audit report.');
    return out;
  },
  optimize(core, c, me, x) {
    const d = x.from || c.bdate, plan = core.optimizePlan(c, d), ok = plan.filter(p => p.room);
    if (!plan.length) return say('No arrival on ' + day(d) + ' is waiting for a room.');
    if (!ok.length) return say('No free room fits the arrivals without a room on ' + day(d) + '.');
    return K(x, 'Give rooms to ' + plural(ok.length, 'arrival') + ' on ' + day(d), ok.slice(0, 12).map(p => { const r = core.getRes(p.id); return 'Room ' + p.room + ' → ' + nm(r); }).concat(plan.length > ok.length ? [(plan.length - ok.length) + ' cannot be placed.'] : []), 'optimize', { date: d, apply: true }, 'Assign the rooms');
  },
  setting(core, c, me, x) {
    const s = SETTINGS.find(z => z.id === x.set); if (!s) return say('I do not know that setting.');
    if (x.value == null || x.value === '') return ask(x, s.ask || 'What should it be?', (s.choices || []).map(v => chip(v)), 'value');
    const cur = s.page === 'config' ? c[s.key] : s.page === 'policies' ? (c.policies || {})[s.key] : ((c.rules || {})[s.page] || {})[s.key];
    const show = v => s.t === 'money' ? money(v || 0) : s.t === 'time' ? t12(v) : s.t === 'bool' ? (v ? 'On' : 'Off') : s.t === 'hours' ? (v == null ? 24 : v) + ' hours' : s.t === 'pct' ? v + '%' : String(v == null || v === '' ? '(none)' : v);
    // taking back a policy that had no value before: the line comes out again
    if (x.value === 'none' && s.page === 'policies') { const p = { ...(c.policies || {}) }; delete p[s.key]; const back = K(x, 'Change the setting: ' + s.label, ['Now: ' + show(cur), 'New: not set, as it was before'], 'configSave', { config: { policies: p } }, 'Save the setting'); if (!core.permsOf(me).setup) block(back, 'Only the owner, a manager, or a login allowed to change Setup, can do that.'); back.card.sets = [['policy', s.key, '']]; return back; }
    if (cur === x.value) return say(s.label + ' is already ' + show(cur) + '.');
    const args = s.page === 'config' ? { config: { [s.key]: x.value } } : s.page === 'policies' ? { config: { policies: { ...(c.policies || { cancelHours: 24 }), [s.key]: x.value } } } : { page: s.page, values: { [s.key]: x.value } };
    const op = s.page === 'config' || s.page === 'policies' ? 'configSave' : 'rulesSave';
    const out = K(x, 'Change the setting: ' + s.label, ['Now: ' + show(cur), 'New: ' + show(x.value), s.note || ''], op, args, 'Save the setting');
    if (!core.permsOf(me).setup) block(out, 'Only the owner, a manager, or a login allowed to change Setup, can do that.');
    if (s.id === 'depBlock' && x.value && ((c.rules || {}).fees || {}).depMode === 'none') warn(out, 'No deposit amount is set yet. Say for example ‘deposit is 25 percent’ or ‘deposit is $50’.');
    if (cur !== undefined || s.page === 'policies') out.card.undo = { x: { a: 'setting', set: s.id, value: cur !== undefined ? cur : 'none' } };
    out.card.sets = [s.page === 'config' ? ['cfg', s.key, String(x.value)] : s.page === 'policies' ? ['policy', s.key, String(x.value)] : ['rules', s.page, s.key, x.value === false ? '' : String(x.value)]];
    return out;
  },
  window(core, c, me, x) {
    const W = WINDOWS[x.w]; if (!W) return say('I cannot open that.');
    if (x.w === 'nightAudit' && !core.permsOf(me).audit) return say('Only the owner, a manager or the night auditor can run the night audit.');
    if (x.w === 'setup' && !core.permsOf(me).setup) return say('Only the owner, a manager, or a login allowed to change Setup, can open that.');
    if (x.w === 'folio' || x.w === 'payWindow') { const f = find(core, c, x, x.w === 'folio' ? ['inhouse', 'reserved', 'out'] : ['inhouse', 'reserved']); if (f.out) return f.out; return K(x, W[0] + ' · ' + who(f.r), [W[2]], null, null, W[1], { open: { w: x.w, id: f.r.id } }); }
    return K(x, W[0], [W[2]], null, null, W[1], { open: { w: x.w, ...(x.page ? { page: x.page } : {}) } });
  },
  report(core, c, me, x) {
    const r = RP.metaFor(me).find(z => z.id === x.rep);
    if (!r && RP.metaFor({ role: 'owner' }).some(z => z.id === x.rep)) return say('Your login cannot open that report.');
    const from = x.from || '', to = x.to || x.from || '';
    return K(x, 'Open the report: ' + ((r && r.name) || x.title || x.rep), [from ? (from === to ? day(from) : day(from) + ' to ' + day(to)) : 'Today', x.print ? 'Print it from the report screen.' : ''], null, null, 'Open the report', { open: { w: 'report', rep: x.rep, from, to } });
  },
};
const t12 = s => { const m = /^(\d\d):(\d\d)$/.exec(s || ''); if (!m) return String(s || '(none)'); const h = +m[1]; return ((h + 11) % 12 + 1) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM'); };
export const WINDOWS = {
  nightAudit: ['Night audit', 'Open the night audit', 'The usual night audit, with its own question before it runs.'],
  shift: ['My cashier shift', 'Open the shift window', 'You type the money you counted. The chat never fills it in.'],
  folio: ['Guest folio', 'Open the folio', 'Voiding a whole folio and other folio work is done there.'],
  payWindow: ['Take a card payment', 'Open the payment window', 'The card goes on the card terminal from this window. Never type a card number in the chat.'],
  messages: ['Guest Messages', 'Open Guest Messages', 'Write to the guest there; you see it before it is sent.'],
  setup: ['Setup', 'Open Setup', 'The page opens; you make the change there.'],
  kiosk: ['Tablet check-in', 'Open Home', 'Approve or decline the guests waiting from the kiosk on the Home screen.'],
};
export const SETTINGS = [
  { id: 'checkoutTime', page: 'config', key: 'checkoutTime', t: 'time', label: 'Check-out time' },
  { id: 'checkinTime', page: 'config', key: 'checkinTime', t: 'time', label: 'Check-in time' },
  { id: 'petFee', page: 'policies', key: 'petFee', t: 'money', label: 'Pet fee (in the hotel\'s policies)' },
  { id: 'smokingFee', page: 'policies', key: 'smokingFee', t: 'money', label: 'Smoking fee (in the hotel\'s policies)' },
  { id: 'cancelHours', page: 'policies', key: 'cancelHours', t: 'hours', label: 'Free cancellation up to this many hours before arrival' },
  { id: 'pets', page: 'policies', key: 'pets', t: 'word', label: 'Pets allowed' },
  { id: 'depBlock', page: 'fees', key: 'depBlock', t: 'bool', label: 'Ask for the deposit at check-in' },
  { id: 'depMode', page: 'fees', key: 'depMode', t: 'word', label: 'Deposit expected when booking' },
  { id: 'depPct', page: 'fees', key: 'depPct', t: 'pct', label: 'Deposit percent' },
  { id: 'depFixed', page: 'fees', key: 'depFixed', t: 'money', label: 'Deposit amount' },
  { id: 'secDeposit', page: 'fees', key: 'secDeposit', t: 'money', label: 'Security deposit at check-in' },
  { id: 'cleaningFee', page: 'fees', key: 'cleaningFee', t: 'money', label: 'Cleaning fee per stay', note: 'It is posted once at check-in.' },
  { id: 'rollawayFee', page: 'fees', key: 'rollawayFee', t: 'money', label: 'Rollaway bed per night' },
  { id: 'cribFee', page: 'fees', key: 'cribFee', t: 'money', label: 'Crib per night' },
  { id: 'minStay', page: 'stay', key: 'minStay', t: 'int', label: 'Shortest stay (nights)' },
  { id: 'minAge', page: 'checkin', key: 'minAge', t: 'int', label: 'Youngest guest who may check in (years)' },
  { id: 'auditAuto', page: 'audit', key: 'auto', t: 'bool', label: 'Run the night audit automatically' },
  { id: 'auditTime', page: 'audit', key: 'autoTime', t: 'time', label: 'Automatic night audit time' },
];
export function build(core, c, me, x) { const fn = CARDS[x.a]; return fn ? fn(core, c, me, x) : say('I did not understand what to do.'); }
export const ACTS = Object.keys(CARDS);
