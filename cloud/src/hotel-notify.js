// Hotel Desk: the notification bell (Dec 2026). hotel-core.js calls: TABLE, INDEXES, note, isOp, op, counts, tabsFor.
// Three tabs, newest first:
//   Bookings  new, changed and cancelled reservations from booking sites, the hotel's own booking page, calendar links, booking requests, and bookings we could not match.
//   Changes   settings changes (the setlog history), rate and price changes, room blocks. Owner and managers only.
//   Alerts    channel errors, night audit problems, Do Not Rent matches, work orders, card terminal errors, rooms still dirty late in the day.
// Most items are read straight from tables that already exist (setlog, chlog). Events that were not recorded anywhere go into the small `notes` table
// (last 5000 rows). Who has read what is kept per login (kv "nfseen": login e-mail -> time of the newest item seen, per tab).
// Notes never hold ID pictures, card numbers or anything secret: a guest name and a confirmation number at most.
const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }

export const TABLE = 'CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, tab TEXT, kind TEXT, ref TEXT, text TEXT)';
export const INDEXES = ['CREATE INDEX IF NOT EXISTS notes_tab_at ON notes(tab, at)', 'CREATE INDEX IF NOT EXISTS setlog_at ON setlog(at)', 'CREATE INDEX IF NOT EXISTS chlog_at ON chlog(at)', 'CREATE INDEX IF NOT EXISTS log_at ON log(at)', 'CREATE INDEX IF NOT EXISTS signins_at ON signins(at)'];
export const TABS = ['bookings', 'changes', 'alerts'];
const ACT_TYPES = ['signins', 'money', 'rates', 'reservations', 'settings', 'other'];
const KEEP = 5000, GROUP_MS = 10000, REPEAT_MS = 6 * 36e5, COUNT_CAP = 99;

// Which tabs a person may see. Housekeeping: none (no bell). Owner and manager: all. Everyone else (front desk, night auditor, ...): Bookings and Alerts.
export function tabsFor(me) {
  if (!me || !me.role || ['hk', 'hks'].includes(me.role)) return [];
  return ['owner', 'manager'].includes(me.role) ? TABS.concat('activity') : ['bookings', 'alerts'];   // Activity (the log book) is for managers; it has no unread badge
}

// Writes one note. Never throws: a notification must not stop a booking.
export function note(core, tab, kind, ref, text, at) {
  try {
    core.sql.exec('INSERT INTO notes(at,tab,kind,ref,text) VALUES(?,?,?,?,?)', at || now(), tab, clip(kind, 30), clip(ref, 30), clip(text, 220));
    core.sql.exec('DELETE FROM notes WHERE id < (SELECT MAX(id) - ?  FROM notes)', KEEP);
  } catch (e) { /* the bell is a convenience */ }
}

const short = (v, n) => { const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const rowsOf = (core, q, ...p) => core.rows(q, ...p);

/* ---------- what each tab is made of ---------- */
function fromNotes(core, tab, after, before, lim) {
  const w = ['tab=?'], a = [tab]; if (after != null) { w.push('at>?'); a.push(after); } if (before != null) { w.push('at<?'); a.push(before); }
  return rowsOf(core, 'SELECT id, at, kind, ref, text FROM notes WHERE ' + w.join(' AND ') + ' ORDER BY at DESC, id DESC LIMIT ' + lim, ...a)
    .map(x => ({ key: 'n' + x.id, label: x.kind, text: x.text, at: x.at, cur: x.at, ref: x.ref }));
}
// Settings changes: the rows one Save wrote (same person, same area, within a few seconds) become one card.
function fromSetlog(core, after, before, lim) {
  const w = [], a = []; if (after != null) { w.push('at>?'); a.push(after); } if (before != null) { w.push('at<?'); a.push(before); }
  const rows = rowsOf(core, 'SELECT id, at, user, area, key, old, new FROM setlog' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY id DESC LIMIT ' + (lim * 6 + 30), ...a), out = [];
  for (const r of rows) {
    const g = out[out.length - 1];
    if (g && g.user === r.user && g.area === r.area && g.cur - r.at <= GROUP_MS) { g.n++; g.cur = r.at; g.firstRow = r; continue; }
    out.push({ key: 's' + r.id, user: r.user, area: r.area, at: r.at, cur: r.at, n: 1, firstRow: r });
  }
  return out.map(g => {
    const r = g.firstRow, one = short(r.key, 40) + ': ' + short(r.old, 40) + ' → ' + short(r.new, 40);
    return { key: g.key, label: short(g.area, 30), text: (g.n > 1 ? short(g.firstRow.key, 40) + ' and ' + (g.n - 1) + ' more change' + (g.n > 2 ? 's' : '') : one) + (g.user ? ' (' + short(g.user, 30) + ')' : ''), at: g.at, cur: g.cur, ref: 'setlog' };
  });
}
// Channel errors. The same error again and again (a calendar link that stays broken) shows once every few hours.
function fromChlog(core, after, before, lim) {
  const w = ['ok=0'], a = []; if (after != null) { w.push('at>?'); a.push(after); } if (before != null) { w.push('at<?'); a.push(before); }
  const rows = rowsOf(core, 'SELECT id, at, channel, kind, msg FROM chlog WHERE ' + w.join(' AND ') + ' ORDER BY id DESC LIMIT ' + (lim * 4 + 20), ...a), last = new Map(), out = [];
  for (const r of rows) {
    const k = r.channel + '|' + r.kind + '|' + short(r.msg, 60), prev = last.get(k); if (prev != null && prev - r.at < REPEAT_MS) continue; last.set(k, r.at);
    const name = { ical: 'Calendar link', booking: 'Booking.com', expedia: 'Expedia', agoda: 'Agoda', channex: 'Channex', test: 'Test channel' }[r.channel] || short(r.channel, 20);
    out.push({ key: 'c' + r.id, label: name, text: short(r.msg, 160), at: r.at, cur: r.at, ref: 'channels' });
  }
  return out;
}
const SOURCES = {
  bookings: (core, af, bf, lim) => fromNotes(core, 'bookings', af, bf, lim),
  changes: (core, af, bf, lim) => fromSetlog(core, af, bf, lim).concat(fromNotes(core, 'changes', af, bf, lim)),
  alerts: (core, af, bf, lim) => fromChlog(core, af, bf, lim).concat(fromNotes(core, 'alerts', af, bf, lim)),
};
function gather(core, tab, after, before, lim) {
  return SOURCES[tab](core, after, before, lim).sort((a, b) => b.cur - a.cur || (a.key < b.key ? 1 : -1));
}

/* ---------- who has seen what ---------- */
const who = me => String(me.email || me.username || '').toLowerCase();
// The time of the newest thing the person has seen, per tab. A person's first look starts from now (the old history is not "new").
function seenOf(core, me, tabs) {
  const all = core.kv('nfseen', {}), k = who(me); let mine = all[k], dirty = false;
  if (!mine) { mine = {}; dirty = true; }
  for (const t of tabs) if (mine[t] == null) { mine[t] = core.clock(); dirty = true; }
  if (dirty) { all[k] = mine; if (Object.keys(all).length > 400) for (const x of Object.keys(all).slice(0, 100)) delete all[x]; core.setKv('nfseen', all); }
  return mine;
}
// { bookings: 2, alerts: 0, ... } for the tabs this person may see (99 means 99 or more)
export function counts(core, me) {
  const tabs = tabsFor(me).filter(t => t !== 'activity'); if (!tabs.length) return null;
  const seen = seenOf(core, me, tabs), out = {};
  for (const t of tabs) out[t] = Math.min(COUNT_CAP, gather(core, t, seen[t], null, COUNT_CAP).length);
  return out;
}

/* ---------- Activity: the log book of what people did ---------- */
const usd = c => '$' + (Math.abs(Number(c) || 0) / 100).toFixed(2);
const KIND = { charge: 'charge', payment: 'payment', refund: 'refund', adjust: 'adjustment', adjustment: 'adjustment', writeoff: 'write-off' };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
// One line of the `log` table in plain words, and what kind of action it was.
export function human(line) {
  const L = String(line || ''); let m;
  if ((m = /^post (\w+) (\S+) (-?\d+) on (\S+)/.exec(L))) return { type: 'money', text: 'Posted a ' + (KIND[m[1]] || m[1]) + ' ' + m[2] + ' of ' + usd(m[3]) + ' on reservation ' + m[4] };
  if ((m = /^void (\S+) (-?\d+) on (\S+)/.exec(L))) return { type: 'money', text: 'Voided ' + m[1] + ' ' + usd(m[2]) + ' on reservation ' + m[3] };
  if ((m = /^company payment (.*) (-?\d+)$/.exec(L))) return { type: 'money', text: 'Took a company payment of ' + usd(m[2]) + ' from ' + m[1] };
  if (/^card /.test(L)) return { type: 'money', text: 'Card terminal: ' + L.slice(5).replace(/\b[a-f0-9]{16,}\b/g, '').trim() };
  if (/^(opened|closed) shift/.test(L)) return { type: 'money', text: cap(L) };
  if ((m = /^rate changed (\S+) (.*)$/.exec(L))) return { type: 'rates', text: 'Changed the rate on reservation ' + m[1] + ': ' + m[2] };
  if (/^rates and availability changed/.test(L)) return { type: 'rates', text: 'Changed rates or availability' + L.slice('rates and availability changed'.length) };
  if ((m = /^new reservation (\S+)/.exec(L))) return { type: 'reservations', text: 'Made reservation ' + m[1] };
  if ((m = /^changed reservation (\S+)/.exec(L))) return { type: 'reservations', text: 'Changed reservation ' + m[1] };
  if ((m = /^room moved (\S+) (.*)$/.exec(L))) return { type: 'reservations', text: 'Moved the guest on reservation ' + m[1] + ' ' + m[2] };
  if ((m = /^cancel (\S+)/.exec(L))) return { type: 'reservations', text: 'Cancelled reservation ' + m[1] };
  if ((m = /^check in (\S+)(.*)$/.exec(L))) return { type: 'reservations', text: 'Checked in reservation ' + m[1] + m[2] };
  if ((m = /^check out (\S+)/.exec(L))) return { type: 'reservations', text: 'Checked out reservation ' + m[1] };
  if ((m = /^(no show|reinstated|undo check out) (\S+)/.exec(L))) return { type: 'reservations', text: { 'no show': 'Marked no show', reinstated: 'Brought back', 'undo check out': 'Undid the check out of' }[m[1]] + ' reservation ' + m[2] };
  if (/^online booking/.test(L)) return { type: 'reservations', text: 'Online booking ' + L.slice(15) };
  if (/^signed out/.test(L)) return { type: 'signins', text: 'Signed out' };
  if (/^night audit/.test(L)) return { type: 'other', text: 'Ran the ' + L };
  if (/^(changed setup|online selling settings changed|changed settings|out of order|block |channel settings|do not rent|login )/.test(L)) return { type: 'settings', text: cap(L) };
  return { type: 'other', text: cap(L) };
}
const localDay = (at, tz) => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'America/New_York' }).format(new Date(at)); } catch (e) { return new Date(at).toISOString().slice(0, 10); } };
const isDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
// Everything people did, newest first. a = { from, to, user, type, q, before }. `before` is the "next" value of the page before.
function activity(core, a, lim) {
  const tz = core.hotelTz, hotel = core.hotelName || '', from = isDay(a.from) ? a.from : '', to = isDay(a.to) ? a.to : '', user = clip(a.user, 60).toLowerCase(), type = ACT_TYPES.includes(a.type) ? a.type : '', q = clip(a.q, 60).toLowerCase();
  const lo = from ? Date.parse(from + 'T00:00:00Z') - 864e5 : 0, hi = to ? Date.parse(to + 'T00:00:00Z') + 2 * 864e5 : null, win = hi == null ? 'at>=?' : 'at>=? AND at<?', wa = hi == null ? [lo] : [lo, hi];
  const items = [], CAP = 6000;
  for (const r of rowsOf(core, 'SELECT id, at, user, line FROM log WHERE ' + win + ' ORDER BY id DESC LIMIT ' + CAP, ...wa)) { const h = human(r.line); items.push({ at: r.at, rank: 2, id: r.id, user: r.user, type: h.type, text: h.text }); }
  for (const r of rowsOf(core, 'SELECT id, at, user, area, key, old, new FROM setlog WHERE ' + win + ' ORDER BY id DESC LIMIT ' + CAP, ...wa)) items.push({ at: r.at, rank: 1, id: r.id, user: r.user, type: 'settings', text: 'Changed setting ' + short(r.area, 40) + ' / ' + short(r.key, 40) + ': ' + short(r.old, 50) + ' → ' + short(r.new, 50) });
  for (const r of rowsOf(core, 'SELECT id, at, user, kind, n FROM signins WHERE ' + win + ' ORDER BY id DESC LIMIT ' + CAP, ...wa)) items.push({ at: r.at, rank: 0, id: r.id, user: r.user, type: 'signins', text: r.kind === 'fail' ? (r.n || 1) + ' wrong password attempt' + (r.n > 1 ? 's' : '') + ' before signing in' : 'Signed in' });
  nameRes(core, items);
  let cur = null; if (a.before) { const m = /^(\d+)\.(\d)\.(\d+)$/.exec(String(a.before)); if (m) cur = [Number(m[1]), Number(m[2]), Number(m[3])]; }
  const less = x => !cur || x.at < cur[0] || (x.at === cur[0] && (x.rank < cur[1] || (x.rank === cur[1] && x.id < cur[2])));
  return items.filter(x => (!from || localDay(x.at, tz) >= from) && (!to || localDay(x.at, tz) <= to) && (!user || String(x.user).toLowerCase().includes(user)) && (!type || x.type === type) && (!q || (x.text + ' ' + x.user).toLowerCase().includes(q)) && less(x))
    .sort((x, y) => y.at - x.at || y.rank - x.rank || y.id - x.id).slice(0, lim)
    .map(x => ({ key: 'a' + x.rank + '_' + x.id, at: x.at, cur: x.at + '.' + x.rank + '.' + x.id, user: x.user, hotel, type: x.type, label: x.user || 'System', text: x.text, ref: x.ref || '' }));
}
// Room and last name in place of the reservation number (owner, Dec 4), and where a click goes: money lines open the guest folio,
// other reservation lines open the reservation. Reservation numbers are found by looking them up (only numbers that are real reservations change).
function nameRes(core, items) {
  const want = new Set(); for (const x of items) if (x.rank === 2) for (const m of String(x.text).matchAll(/\b\d{5,}\b/g)) want.add(m[0]);
  const map = new Map(), list = [...want];
  for (let i = 0; i < list.length; i += 200) { const part = list.slice(i, i + 200); if (!part.length) break;
    for (const r of rowsOf(core, "SELECT id, room, json_extract(data,'$.conf') conf, json_extract(data,'$.last') last FROM res WHERE json_extract(data,'$.conf') IN (" + part.map(() => '?').join(',') + ')', ...part)) map.set(String(r.conf), r); }
  if (!map.size) return;
  const tc = v => String(v || '').toLowerCase().replace(/(^|[\s'-])\S/g, c => c.toUpperCase());
  for (const x of items) { if (x.rank !== 2) continue; let hit = null;
    x.text = String(x.text).replace(/(reservation )?\b(\d{5,})\b( room (\S+))?/g, (all, rw, conf, rm, rno) => { const r = map.get(conf); if (!r) return all; hit = hit || r; const room = r.room || rno || '';
      return (room ? 'Room ' + room : 'Res #' + conf) + (r.last ? ' · ' + tc(r.last) : ''); });
    if (hit) x.ref = (x.type === 'money' || /^Print folio/i.test(x.text) ? 'folio:' : 'res:') + hit.id; }
}
const csvCell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const TYPE_NAME = { signins: 'Sign in / out', money: 'Money', rates: 'Rates', reservations: 'Reservations', settings: 'Settings', other: 'Other' };
const clockOf = (at, tz) => { try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'America/New_York', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(at)); } catch (e) { return new Date(at).toISOString().slice(11, 19); } };

/* ---------- the actions ---------- */
export const isOp = name => ['notifyList', 'notifySeen', 'activityList', 'activityCsv', 'signedOut'].includes(name);
export function op(core, name, a, me) {
  if (name === 'signedOut') { core.log(me.username, 'signed out'); return { status: 200, json: { ok: true } }; }   // any role: the screen says so just before it signs out
  if (name === 'activityList' || name === 'activityCsv') {
    if (!['owner', 'manager'].includes(me.role)) throw err(403, 'Only the owner or a manager can see the activity log.');
    if (name === 'activityCsv') {
      const rows = activity(core, { ...a, before: '' }, 5000), tz = core.hotelTz;
      const csv = ['Date,Time,User,Hotel,Type,What they did'].concat(rows.map(x => [localDay(x.at, tz), clockOf(x.at, tz), x.user, x.hotel, TYPE_NAME[x.type], x.text].map(csvCell).join(','))).join('\r\n') + '\r\n';
      return { status: 200, json: { ok: true, csv, rows: rows.length, name: 'activity-' + localDay(now(), tz) + '.csv' } };
    }
    const lim = Math.max(1, Math.min(200, Math.round(Number(a.limit)) || 50)), rows = activity(core, a, lim + 1), items = rows.slice(0, lim);
    return { status: 200, json: { ok: true, items, more: rows.length > lim, next: items.length ? items[items.length - 1].cur : null, hotel: core.hotelName || '', types: ACT_TYPES.map(k => [k, TYPE_NAME[k]]) } };
  }
  const tabs = tabsFor(me); if (!tabs.length) throw err(403, 'There is nothing to show for this login.');
  const tab = clip(a.tab, 12); if (!tabs.includes(tab)) throw err(403, 'You cannot see that list.');
  if (tab === 'activity') {
    if (name === 'notifySeen') return { status: 200, json: { ok: true, counts: counts(core, me) } };
    const lim = Math.max(1, Math.min(100, Math.round(Number(a.limit)) || 20)), rows = activity(core, { before: a.before }, lim + 1), items = rows.slice(0, lim).map(x => ({ ...x, tab, unread: false }));
    return { status: 200, json: { ok: true, tab, items, more: rows.length > lim, next: items.length ? items[items.length - 1].cur : null, counts: counts(core, me), tabs } };
  }
  const seen = seenOf(core, me, tabs.filter(t => t !== 'activity'));
  if (name === 'notifySeen') {
    const t = Math.min(core.clock() + 1000, Math.max(0, Number(a.upTo) || core.clock())), all = core.kv('nfseen', {}), mine = all[who(me)] || seen;
    mine[tab] = Math.max(mine[tab] || 0, t); all[who(me)] = mine; core.setKv('nfseen', all);
    return { status: 200, json: { ok: true, counts: counts(core, me) } };
  }
  const lim = Math.max(1, Math.min(100, Math.round(Number(a.limit)) || 20)), before = a.before == null || a.before === '' ? null : Number(a.before);
  const rows = gather(core, tab, null, Number.isFinite(before) ? before : null, lim + 1), more = rows.length > lim, items = rows.slice(0, lim).map(x => ({ ...x, tab, unread: x.at > seen[tab] }));
  return { status: 200, json: { ok: true, tab, items, more, next: items.length ? items[items.length - 1].cur : null, seenAt: seen[tab], counts: counts(core, me), tabs } };
}
