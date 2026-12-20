// Hotel Desk: phone notifications for the things that matter at the desk (owner's request, Dec 20 2026).
// hotel-core.js calls: TABLES, isOp, op, touch, onRes, onCond, onAudit, tick.  hotel-guestmsg.js calls onGuestMsg, hotel-rulesrun.js calls onAuditHeld.
// The screen is hotel/app/alerts.js ("Notifications" in the person menu and in Setup > People).
//
// Events (each one can be switched on or off by every person, with sensible starting choices for each role):
//   booked      a new booking (the desk, the booking page, Booking.com / Expedia through Channex, calendar links)
//   cancelled   a cancellation
//   guestMsg    a guest wrote to the hotel (Channex guest messages)
//   roomClean   a room was marked clean (so the front desk knows it is ready)
//   notIn       guests who are due today are still not checked in at the hotel's "not checked in by" time (default 8 PM; Off is possible)
//   audit       the night audit finished, with its problems (or it did not run)
//   morning     the owner's 7 AM message (hotel time): yesterday's rooms sold, occupancy, ADR, room revenue and cash taken. Also by e-mail (the hotel's own
//               e-mail settings), so it works before the phone notifications are set up.
// Delivery: the same way as Staff Chat (hotel-push.js): Firebase Cloud Messaging to the Android app, Web Push to browsers. Who is signed in on which phone is kept
// in chatsub (one row per phone / browser, per login, per hotel); signing out removes the row (chatPushOff), so a signed-out phone gets nothing.
// Nothing here is sent when no phone is registered: the events are checked first, so a hotel without phones does no extra work.
// What a message may hold: a guest's LAST NAME, room, dates, a confirmation number, counts and money totals. Never a card number, an ID, a phone number,
// an e-mail address, the words a guest wrote, or what a stay costs. (Owner's rule: the lock screen can be read by anybody.)
// No storms: the same thing is never sent twice within 10 minutes; a cancellation and a new booking of the same guest and dates within a minute (a change made
// as cancel + rebook) give ONE message; more than 6 of a kind within 10 minutes give one "lots of them, open Hotel Desk" message and then silence.
import { localParts, addDays, usd, clip } from './hotel-rules.js';
import * as PU from './hotel-push.js';

export const TABLES = ['CREATE TABLE IF NOT EXISTS alsent(at INTEGER, ev TEXT, key TEXT, pair TEXT)', 'CREATE INDEX IF NOT EXISTS alsent_at ON alsent(at)'];
export const EVENTS = [
  { k: 'booked', label: 'New booking', help: 'A reservation is made: at the desk, on the booking page or by a booking site.' },
  { k: 'cancelled', label: 'Cancellation', help: 'A reservation is cancelled.' },
  { k: 'guestMsg', label: 'Guest message', help: 'A guest wrote to the hotel (Booking.com, Expedia ...). The words are not shown on the lock screen.' },
  { k: 'roomClean', label: 'Room marked clean', help: 'Housekeeping marks a room clean, so the front desk knows it is ready.' },
  { k: 'notIn', label: 'Guest not checked in yet', help: 'Guests due today are still not checked in at the time set below.' },
  { k: 'audit', label: 'Night audit finished', help: 'The night audit is done, with the problems it found (or it could not run).' },
  { k: 'morning', label: 'Morning summary, 7 AM', help: 'Yesterday: rooms sold, occupancy, ADR, room revenue and cash taken.' }
];
const ALL = EVENTS.map(e => e.k), NO_MORNING = ALL.filter(k => k !== 'morning');
// What each role can choose at all, and what is on to begin with.
const ALLOWED = { owner: ALL, manager: ALL, desk: NO_MORNING, night: NO_MORNING, hks: ['roomClean'], hk: [] };
const DEFAULT_ON = { owner: ['booked', 'cancelled', 'guestMsg', 'notIn', 'audit', 'morning'], manager: ['booked', 'cancelled', 'guestMsg', 'notIn', 'audit'], desk: ['booked', 'cancelled', 'guestMsg', 'roomClean', 'notIn'], night: ['guestMsg', 'notIn', 'audit'], hks: [], hk: [] };
export const NOT_IN_DEFAULT = '20:00', MORNING_AT = '07:00', MORNING_UNTIL = '12:00', MORNING_WAIT_AUDIT_UNTIL = '09:00';
const DUP_MS = 10 * 6e4, PAIR_MS = 60e3, WINDOW_MS = 10 * 6e4, CAP = 6, TEST_MS = 20e3;
const LABEL = { booked: 'bookings', cancelled: 'cancellations', guestMsg: 'guest messages', roomClean: 'clean rooms', notIn: 'reminders', audit: 'night audit messages', morning: 'summaries' };

const clock = core => (typeof core.clock === 'function' ? core.clock() : Date.now());
const keyOf = me => String(me.email || me.username || me.name || '').toLowerCase();
const roleOf = me => (me && me.master ? 'owner' : String(me && me.role || ''));
export const allowedFor = role => ALLOWED[role] || [];
const defaultOn = (role, k) => (DEFAULT_ON[role] || []).includes(k);
export const mailOn = u => ['owner', 'manager'].includes(u.role) && (u.mail === undefined ? u.role === 'owner' : !!u.mail);   // the 7 AM e-mail has its own switch; the owner has it on to begin with
const users = core => core.kv('alUsers', {});
const cfgOf = core => ({ notIn: NOT_IN_DEFAULT, ...(core.kv('alCfg', null) || {}) });
export const isOn = (u, k) => !!u && allowedFor(u.role).includes(k) && (u.events && k in u.events ? !!u.events[k] : defaultOn(u.role, k));
const hotelName = core => { try { return clip((core.cfg() || {}).name, 40) || core.hotelName || 'Hotel Desk'; } catch (e) { return core.hotelName || 'Hotel Desk'; } };
const t12 = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); if (!m) return String(t || ''); const h = +m[1]; return ((h % 12) || 12) + ':' + m[2] + (h < 12 ? ' AM' : ' PM'); };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dshort = d => { const m = /^\d{4}-(\d\d)-(\d\d)$/.exec(String(d || '')); return m ? MON[+m[1] - 1] + ' ' + (+m[2]) : String(d || ''); };
const nightsOf = (a, b) => Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 864e5));

/* ---------- who is who (filled in when somebody opens Hotel Desk, so a role is known for everybody who has a phone registered) ---------- */
export function touch(core, me) {
  try {
    const role = roleOf(me), k = keyOf(me); if (!k || !ALLOWED[role]) return;
    const all = users(core), u = all[k], name = clip(me.name || me.username, 60), email = clip(me.email, 120).toLowerCase();
    if (u && u.role === role && u.name === name && u.email === email) return;
    all[k] = { ...(u || { events: {} }), role, name, email }; core.setKv('alUsers', all);
  } catch (e) { /* the screens must open */ }
}

/* ---------- the settings screen's operations ---------- */
export const OPS = ['alertsGet', 'alertsSave', 'alertsTest'];
export const isOp = n => OPS.includes(n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const ok = j => ({ status: 200, json: { ok: true, ...(j || {}) } });
const mineOf = (core, me) => { const k = keyOf(me); touch(core, me); return { k, u: users(core)[k] }; };
const devices = (core, k) => { const rows = core.rows('SELECT endpoint FROM chatsub WHERE user=?', k); return { phones: rows.filter(r => String(r.endpoint).startsWith('fcm:')).length, browsers: rows.filter(r => !String(r.endpoint).startsWith('fcm:')).length }; };
export function op(core, name, a, me) {
  a = a || {}; const { k, u } = mineOf(core, me); if (!u || !allowedFor(u.role).length) throw err(403, 'Notifications are not available for this login.');
  const boss = ['owner', 'manager'].includes(u.role), cfg = cfgOf(core);
  const view = () => ({ role: u.role, events: EVENTS.filter(e => allowedFor(u.role).includes(e.k)).map(e => ({ k: e.k, label: e.label, help: e.help, on: isOn(u, e.k) })), notIn: cfg.notIn, canTime: boss, mail: boss ? { on: mailOn(u), email: u.email } : null, devices: devices(core, k), serverReady: !!core.fcmReady });
  if (name === 'alertsGet') return ok(view());
  if (name === 'alertsSave') {
    const all = users(core), me2 = all[k] || u, ev = { ...(me2.events || {}) };
    if (a.events && typeof a.events === 'object') for (const e of allowedFor(u.role)) if (e in a.events) ev[e] = !!a.events[e];
    me2.events = ev; if (boss && 'mail' in a) me2.mail = !!a.mail;
    if ('notIn' in a) { if (!boss) throw err(403, 'Only the owner or a manager can change this time.'); const v = String(a.notIn || ''); if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw err(400, 'Pick a time.'); core.setKv('alCfg', { ...cfg, notIn: v }); }
    all[k] = me2; core.setKv('alUsers', all); core.log(me.username, 'notification settings saved');
    const u2 = all[k]; const cfg2 = cfgOf(core);
    return ok({ role: u2.role, events: EVENTS.filter(e => allowedFor(u2.role).includes(e.k)).map(e => ({ k: e.k, label: e.label, help: e.help, on: isOn(u2, e.k) })), notIn: cfg2.notIn, canTime: boss, mail: boss ? { on: mailOn(u2), email: u2.email } : null, devices: devices(core, k), serverReady: !!core.fcmReady });
  }
  // alertsTest: one test message to this person's own phones and browsers (at most one every 20 seconds)
  const d = devices(core, k), now = clock(core);
  if (!d.phones && !d.browsers) return ok({ sent: 0, why: 'none' });
  if (core.one('SELECT 1 x FROM alsent WHERE ev=? AND key=? AND at>?', 'test', k, now - TEST_MS)) throw err(429, 'Wait a few seconds, then try again.');
  core.sql.exec('INSERT INTO alsent(at,ev,key,pair) VALUES(?,?,?,?)', now, 'test', k, '');
  queue(core, [k], { title: hotelName(core), body: 'Test: if you can read this, notifications work on this phone.', tag: 'hotel-desk-test', url: urlFor(core, ''), kind: 'test' });
  return ok({ sent: d.phones + d.browsers });
}

/* ---------- sending ---------- */
function urlFor(core, route) { return '/hotel/#go=' + encodeURIComponent(core.hotelId || '') + (route ? '/' + route : ''); }
function queue(core, userKeys, msg) { (core.outbox = core.outbox || []).push({ users: userKeys, msg }); }
// Everyone who wants this event and has a phone or browser registered (not the person who did it themselves).
function recipients(core, ev, by) {
  const all = users(core), b = String(by || '').toLowerCase().trim();   // history lines name the person by the name shown on screen (me.username)
  const want = Object.keys(all).filter(k => isOn(all[k], ev) && !(b && (k === b || all[k].email === b || String(all[k].name || '').toLowerCase().trim() === b))); if (!want.length) return [];
  const have = new Set(core.rows('SELECT DISTINCT user FROM chatsub').map(r => r.user)); return want.filter(k => have.has(k));
}
// o: { key (the same thing twice = once), pair (a cancel and a rebook of the same guest and dates), by, title, body, route, tag }
export function fire(core, ev, o) {
  try {
    const to = recipients(core, ev, o.by); if (!to.length) return false;
    const now = clock(core), key = String(o.key || ''), other = ev === 'booked' ? 'cancelled' : '';   // only a rebook right after a cancel is folded in; a booking that is cancelled a moment later is still told
    if (core.one('SELECT 1 x FROM alsent WHERE ev=? AND key=? AND at>?', ev, key, now - DUP_MS)) return false;
    if (other && o.pair && core.one('SELECT 1 x FROM alsent WHERE ev=? AND pair=? AND at>?', other, o.pair, now - PAIR_MS)) return false;
    core.sql.exec('INSERT INTO alsent(at,ev,key,pair) VALUES(?,?,?,?)', now, ev, key, String(o.pair || ''));
    core.sql.exec('DELETE FROM alsent WHERE at<?', now - 864e5);
    const n = core.one('SELECT COUNT(*) n FROM alsent WHERE ev=? AND at>?', ev, now - WINDOW_MS).n;
    if (n > CAP + 1) return false;
    const msg = n === CAP + 1 ? { title: hotelName(core), body: 'Lots of ' + LABEL[ev] + ' in the last few minutes. Open Hotel Desk to see them all.', tag: 'hotel-desk-' + ev, url: urlFor(core, ''), kind: ev }
      : { title: o.title, body: o.body, tag: o.tag || 'hotel-desk-' + ev + '-' + key, url: urlFor(core, o.route), kind: ev };
    queue(core, to, msg); return true;
  } catch (e) { return false; }   // a notification never stops a booking
}
// hotel.js and the tests call this after a request, an alarm or the timer: it sends what was queued. Never throws.
export async function flush(core, opt) {
  const q = core.outbox || []; core.outbox = []; if (!q.length) return 0; opt = opt || {}; let n = 0;
  try {
    core.fcmKey = opt.fcmKey || ''; const now = opt.now || clock(core), fetchFn = opt.fetchFn || ((a, b) => fetch(a, b));
    for (const it of q) {
      try {
        const subs = core.rows('SELECT * FROM chatsub WHERE user IN (' + it.users.map(() => '?').join(',') + ') LIMIT 100', ...it.users); if (!subs.length) continue;
        await PU.deliver(core, subs, it.msg, now, fetchFn); n++;
      } catch (e) { /* the next message is still tried */ }
    }
  } catch (e) { /* nothing more to do */ }
  return n;
}

/* ---------- the events ---------- */
const lastBy = r => { const h = (r.history || [])[(r.history || []).length - 1]; return h ? String(h.by || '') : ''; };
export function onRes(core, old, r) {
  const isNew = !old, cancelled = !isNew && r.status === 'cancelled' && old.status !== 'cancelled';
  if (!(isNew && ['reserved', 'inhouse'].includes(r.status)) && !cancelled) return;
  const guest = clip(r.last, 30) || 'A guest', pair = guest.toLowerCase() + '|' + r.arrive + '|' + r.depart, by = lastBy(r);
  if (isNew) {
    const walk = r.status === 'inhouse', n = nightsOf(r.arrive, r.depart);
    fire(core, 'booked', { key: 'res:' + r.id, pair, by, route: 'res/' + r.id, title: (walk ? 'New walk-in' : 'New booking') + ' · ' + hotelName(core),
      body: guest + ' · ' + dshort(r.arrive) + ' to ' + dshort(r.depart) + ' (' + n + ' night' + (n > 1 ? 's' : '') + ')' + (r.type ? ' · ' + clip(r.type, 20) : '') + (r.source && !/^(desk|front desk)$/i.test(r.source) ? ' · ' + clip(r.source, 24) : '') });
  } else {
    fire(core, 'cancelled', { key: 'res:' + r.id, pair, by, route: 'res/' + r.id, title: 'Cancelled · ' + hotelName(core),
      body: guest + ' · arrival ' + dshort(r.arrive) + ' (' + nightsOf(r.arrive, r.depart) + ' night' + (nightsOf(r.arrive, r.depart) > 1 ? 's' : '') + ') · #' + clip(r.conf, 12) });
  }
}
// A room goes from dirty (or anything not clean) to clean. `before` = { room: condition it had }.
export function onCond(core, before, rooms, patch) {
  try {
    if (!patch || !['C', 'I'].includes(patch.cond)) return;
    const done = (rooms || []).filter(no => !['C', 'I'].includes(before[no] || 'C')); if (!done.length) return;
    const list = done.slice().sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));
    fire(core, 'roomClean', { key: 'rooms:' + list.join(','), route: list.length === 1 ? 'room/' + list[0] : 'room', title: (list.length === 1 ? 'Room ' + list[0] + ' is clean' : list.length + ' rooms are clean') + ' · ' + hotelName(core),
      body: list.length === 1 ? 'Ready for the next guest.' : list.slice(0, 12).join(', ') + (list.length > 12 ? ' and ' + (list.length - 12) + ' more' : '') + '. Ready for the next guests.' });
  } catch (e) { /* the room is clean anyway */ }
}
export function onGuestMsg(core, t, at) {
  try {
    if (at && clock(core) - at > 30 * 6e4) return;   // an old message read in later is not news
    const who = clip(t && t.guest, 30), from = clip(t && t.provider, 24);
    fire(core, 'guestMsg', { key: 'gm:' + (t && t.id), route: 'gmsg', title: 'Guest message · ' + hotelName(core), body: (who || 'A guest') + (from ? ' wrote on ' + from : ' wrote to the hotel') + '. Open Hotel Desk to read and answer.' });
  } catch (e) { /* the message is saved anyway */ }
}
// The night audit just closed `d`. out = what it found.
export function onAudit(core, c, d, out, by) {
  try {
    const n = x => (Array.isArray(x) ? x.length : 0), P = [];
    const add = (count, one, many) => { if (count) P.push(count + ' ' + (count === 1 ? one : many)); };
    add(n(out.noShows), 'no-show', 'no-shows'); add(n(out.notCheckedOut), 'room not checked out', 'rooms not checked out'); add(n(out.highBalances), 'high balance', 'high balances');
    add(n(out.variances), 'rate that differs', 'rates that differ'); add(n(out.zeroRate), 'room at $0', 'rooms at $0'); add(n(out.unusual), 'unusual item', 'unusual items'); add(n(out.weeklyBlocked), 'weekly stay to check', 'weekly stays to check'); add(n(out.held), 'late arrival kept', 'late arrivals kept');
    if (out.override) P.unshift('it ran with problems');
    fire(core, 'audit', { key: 'audit:' + d, by, route: 'audit/' + d, title: 'Night audit done · ' + hotelName(core),
      body: 'The night of ' + dshort(d) + ' is closed' + (c && c.bdate ? '; the business date is ' + dshort(c.bdate) : '') + '. ' + (P.length ? 'To look at: ' + P.join(', ') + '.' : 'No problems.') });
  } catch (e) { /* the audit is done anyway */ }
}
export function onAuditHeld(core, text) {
  try { const b = (core.kv('config', null) || {}).bdate || ''; fire(core, 'audit', { key: 'held:' + b + ':' + clip(text, 40), route: 'audit', title: 'Night audit did not run · ' + hotelName(core), body: clip(text, 160) }); } catch (e) { /* the bell shows it too */ }
}

/* ---------- the timer (every 15 minutes, from hotel-core.js cronTick) ---------- */
export function tick(core, hotel, ms, mails) {
  const c = core.kv('config', null); if (!c) return;
  const tz = core.hotelTz || (hotel && hotel.tz) || 'America/New_York';
  try { notInJob(core, c, tz, ms); } catch (e) { core.log('timer', 'not-checked-in reminder failed: ' + String(e && e.message || e).slice(0, 120)); }
  try { morningJob(core, c, tz, ms, mails); } catch (e) { core.log('timer', 'morning summary failed: ' + String(e && e.message || e).slice(0, 120)); }
}
function notInJob(core, c, tz, ms) {
  const at = cfgOf(core).notIn; if (!at) return;
  const t = localParts(tz, ms), done = core.kv('alDone', {}); if (t.date !== c.bdate || t.time < at || done.notIn === c.bdate) return;
  done.notIn = c.bdate; core.setKv('alDone', done);
  const due = core.activeRes().filter(r => r.status === 'reserved' && r.arrive === c.bdate && !r.dayUse); if (!due.length) return;
  const names = due.slice(0, 4).map(r => (r.room ? r.room + ' ' : '') + clip(r.last, 20)).join(', ') + (due.length > 4 ? ' and ' + (due.length - 4) + ' more' : '');
  fire(core, 'notIn', { key: 'notin:' + c.bdate, route: 'arrivals', title: (due.length === 1 ? '1 guest' : due.length + ' guests') + ' not checked in · ' + hotelName(core), body: 'Due today and still not here at ' + t12(at) + ': ' + names + '.' });
}
// Yesterday's numbers, read from the saved night audit and the money posted that day. null = that night is not closed yet.
export function summaryFor(core, c, day) {
  const row = core.one('SELECT data FROM audits WHERE bdate=?', day); if (!row) return null;
  const a = JSON.parse(row.data), sellable = (a.total || 0) - (a.ooo || 0), codes = c.codes || [];
  const cashCodes = new Set(codes.filter(k => k.type === 'CASH').map(k => k.code));
  const cash = -core.rows('SELECT code, SUM(amount) n FROM lines WHERE bdate=? GROUP BY code', day).filter(x => cashCodes.has(x.code)).reduce((s, x) => s + (x.n || 0), 0);
  return { day, sold: a.sold || 0, total: a.total || 0, sellable, occ: sellable > 0 ? Math.round((a.sold || 0) / sellable * 100) : 0, adr: a.adr || 0, revenue: a.roomRev || 0, cash };
}
function morningJob(core, c, tz, ms, mails) {
  const t = localParts(tz, ms), done = core.kv('alDone', {}); if (t.time < MORNING_AT || t.time >= MORNING_UNTIL || done.morning === t.date) return;
  const day = addDays(t.date, -1), s = summaryFor(core, c, day);
  if (!s && t.time < MORNING_WAIT_AUDIT_UNTIL) return;   // the automatic audit runs at 6 AM: give it until 9 before saying it is missing
  done.morning = t.date; core.setKv('alDone', done);
  const name = hotelName(core);
  const body = s ? 'Rooms sold ' + s.sold + ' of ' + s.sellable + ' (' + s.occ + '%) · ADR ' + usd(s.adr) + ' · Room revenue ' + usd(s.revenue) + ' · Cash taken ' + usd(s.cash) : "Yesterday's night audit is not done yet, so the numbers are not ready.";
  fire(core, 'morning', { key: 'morning:' + t.date, route: s ? 'audit/' + day : '', title: name + ' · ' + dshort(day), body });
  const all = users(core), to = Object.keys(all).map(k => all[k]).filter(u => u.email && mailOn(u));
  if (!to.length || !Array.isArray(mails)) return;
  const text = 'Good morning. ' + name + ', ' + dshort(day) + ':\n\n' + (s ? 'Rooms sold: ' + s.sold + ' of ' + s.sellable + ' (' + s.occ + '% occupancy)\nADR (average room rate): ' + usd(s.adr) + '\nRoom revenue: ' + usd(s.revenue) + '\nCash taken: ' + usd(s.cash) + '\n' : body + '\n') + '\nYou get this because the morning e-mail is on in Hotel Desk > Notifications.\n';
  for (const u of to) mails.push({ to: u.email, subject: name + ' · yesterday, ' + dshort(day), fromName: c.name, text });
}
