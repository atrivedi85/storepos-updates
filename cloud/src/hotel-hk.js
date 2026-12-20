// Hotel Desk: the simple housekeeping screen and damage photos (owner, Dec 20 2026). hotel-core.js calls: TABLES, isOp, op, stripState, statusOf.
// Room status words on the housekeeping screen, kept on top of the two conditions the hotel already uses (Clean / Dirty):
//   Dirty     = condition D, no stage          Cleaning  = condition D, stage "cleaning" (the room is being cleaned right now)
//   Clean     = condition C, no stage          Inspected = condition C, stage "inspected" (a supervisor or the desk looked at it)
// So every rule, report and screen that only knows Clean / Dirty keeps working. Any other change of condition (desk, check-out, night audit) clears the stage.
// A change that was made while the phone had no internet is sent later with `seen` = the time stamp the phone had for that room. If the server's room
// has changed since (someone else was faster), the SERVER wins: nothing is changed and the answer says what the room is now, so the person is told.
// Housekeeping logins (hk, hks) never get money, rates, folios, names or phone numbers: stripState() removes them from what /state sends, and every
// other desk action refuses them (hotel-core.js desk()). Damage photos go in the table hkdamage (a copy of the bytes, this hotel only).
import { maskCards } from './hotel-backup.js';
import * as RW from './hotel-rulesrun.js';
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
export const STATUSES = ['dirty', 'cleaning', 'clean', 'inspected'];
const SPEC = { dirty: { cond: 'D', stage: '' }, cleaning: { cond: 'D', stage: 'cleaning' }, clean: { cond: 'C', stage: '' }, inspected: { cond: 'C', stage: 'inspected' } };
const WORD = { dirty: 'Dirty', cleaning: 'Cleaning', clean: 'Clean', inspected: 'Inspected' };
export const PIC_MAX = 1400 * 1024, THUMB_MAX = 90 * 1024, PER_ROOM = 30, KEEP_DAYS = 120;
export const TABLES = ['CREATE TABLE IF NOT EXISTS hkdamage(id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, note TEXT, by TEXT, role TEXT, at INTEGER, bdate TEXT, mime TEXT, thumb TEXT, data TEXT)',
  'CREATE INDEX IF NOT EXISTS hkdamage_room ON hkdamage(room)'];
const OPS = ['hkMark', 'hkDamageAdd', 'hkDamageList', 'hkDamageGet', 'hkDamageDelete'];
export const isOp = n => OPS.includes(n);
const isHk = me => ['hk', 'hks'].includes(me.role);
const boss = me => ['owner', 'manager'].includes(me.role) || !!me.master;
const INSPECTORS = ['hks', 'desk', 'night', 'manager', 'owner'];   // who may say "Inspected" (plain housekeeping may not)
const nameOf = me => clip(me.name || me.username || me.email, 60);
const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });

// What a room's entry in the hotel's room state means in the four words.
export function statusOf(st) {
  st = st || {}; const cond = st.cond === 'D' ? 'D' : 'C';
  return cond === 'D' ? (st.stage === 'cleaning' ? 'cleaning' : 'dirty') : (st.stage === 'inspected' ? 'inspected' : 'clean');
}
const stamp = st => Math.max(+st.markAt || 0, +st.cleanAt || 0, +st.dirtyAt || 0);   // the last time anybody changed this room (the server's clock)

// What /state may carry for a housekeeping login: the rooms, their condition, who is in them (a number, no names) and nothing about money.
const KEEP_CFG = ['name', 'address', 'phone', 'bdate', 'rooms', 'housekeepers', 'checkoutTime', 'checkinTime', 'cleanSchedules', 'woReasons', 'wifiOn'];   // a list of what stays, so a setting added later is left out until someone adds it here
export function stripState(st, bdate) {
  if (!st || !st.config) return st;
  const cfg = {}; for (const k of KEEP_CFG) if (st.config[k] !== undefined) cfg[k] = st.config[k];
  cfg.types = (st.config.types || []).map(t => ({ code: t.code, name: t.name }));
  const priv = ((st.config.rules || {}).privacy || {});   // only this one rule stays: whether housekeeping may look at a guest's ID photo (the owner's own switch)
  if (priv.hkSeeId) cfg.rules = { privacy: { hkSeeId: true } };
  const hkr = (st.config.rules || {}).hkrules; if (hkr) cfg.rules = { ...(cfg.rules || {}), hkrules: { cleanMin: hkr.cleanMin, inspect: hkr.inspect } };
  const res = (st.res || []).filter(r => ['inhouse', 'reserved'].includes(r.status) || (r.status === 'out' && r.depart >= (bdate || ''))).map(r => ({ id: r.id, room: r.room || '', status: r.status, arrive: r.arrive, depart: r.depart, dayUse: !!r.dayUse, crib: !!r.crib, rollaway: !!r.rollaway, type: r.type, aiId: !!r.aiId, last: '', first: '' }));
  return { ...st, config: cfg, res, bal: {}, stats: null, companies: [], arBal: {}, groups: [], members: [], shift: null, lostfound: [], brand: { name: (st.brand || {}).name || '' }, rewards: { enabled: false }, repTop: [], reportCat: [], notify: undefined };
}

/* ---------- the four words ---------- */
function mark(core, c, me, a) {
  const room = clip(a.room, 12), status = clip(a.status, 12);
  if (!c.rooms.some(r => r.no === room)) throw err(400, 'Room not found.');
  if (!STATUSES.includes(status)) throw err(400, 'Pick Dirty, Cleaning, Clean or Inspected.');
  if (status === 'inspected' && !(me.master || INSPECTORS.includes(me.role))) throw err(403, 'Only a supervisor or the front desk can mark a room Inspected.');
  const state = core.roomState(), cur = state[room] || {}, now = core.clock ? core.clock() : Date.now();
  const have = statusOf(cur), seen = a.seen === undefined || a.seen === null ? null : Number(a.seen) || 0;
  if (seen !== null && stamp(cur) > seen && have !== status) {   // somebody changed this room after the phone last looked: the server wins
    return ok({ applied: false, room, status: have, word: WORD[have], by: cur.markBy || '', at: stamp(cur), markAt: stamp(cur) });
  }
  if (have === status) return ok({ applied: true, room, status, word: WORD[status], markAt: stamp(cur), same: true });
  const sp = SPEC[status]; RW.condChange(core, c, me, [room], sp.cond);
  core.setCond([room], { cond: sp.cond, stage: sp.stage, markAt: now, markBy: nameOf(me) }, true);   // setCond also tells hotel-alerts.js: a room that goes from Dirty/Cleaning to Clean or Inspected sends the "room is clean" notification (test in alerts.test.mjs)
  core.log(me.username, 'room ' + room + ' → ' + WORD[status] + (a.queued ? ' (sent after the connection came back)' : ''));
  return ok({ applied: true, room, status, word: WORD[status], markAt: now });
}

/* ---------- damage photos ---------- */
function picture(dataUrl, max, what) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '')); if (!m) throw err(400, 'The ' + what + ' must be a JPEG, PNG or WebP picture.');
  if (m[2].length * 0.75 > max) throw err(413, 'The ' + what + ' is too big. Try again with a smaller picture.');
  return { mime: m[1], data: m[2] };
}
const row = (x, full) => ({ id: x.id, room: x.room, note: x.note || '', by: x.by || '', at: x.at, bdate: x.bdate || '', thumb: x.thumb ? 'data:image/jpeg;base64,' + x.thumb : '', hasPhoto: !!x.mime, ...(full ? { dataUrl: x.mime ? 'data:' + x.mime + ';base64,' + x.data : '' } : {}) });
function damageAdd(core, c, me, a) {
  const room = clip(a.room, 12); if (!c.rooms.some(r => r.no === room)) throw err(400, 'Room not found.');
  const note = maskCards(clip(a.note, 300).replace(/[<>]/g, '')); if (!a.photo && !note) throw err(400, 'Take a photo or write a short note about the damage.');
  const p = a.photo ? picture(a.photo, PIC_MAX, 'photo') : null, t = a.thumb ? picture(a.thumb, THUMB_MAX, 'small photo') : null;
  const now = core.clock ? core.clock() : Date.now(); core.sql.exec('DELETE FROM hkdamage WHERE at < ?', now - KEEP_DAYS * 864e5);
  if (core.one('SELECT COUNT(*) n FROM hkdamage WHERE room=?', room).n >= PER_ROOM) throw err(400, 'Room ' + room + ' already has ' + PER_ROOM + ' damage reports. A manager can delete the old ones.');
  core.sql.exec('INSERT INTO hkdamage(room,note,by,role,at,bdate,mime,thumb,data) VALUES(?,?,?,?,?,?,?,?,?)', room, note, nameOf(me), me.role, now, c.bdate || '', p ? p.mime : '', t ? t.data : '', p ? p.data : '');
  const id = core.one('SELECT MAX(id) n FROM hkdamage').n;
  core.log(me.username, 'damage report room ' + room); core.note('alerts', 'Damage', 'hk', 'Damage reported in room ' + room + (note ? ': ' + clip(note, 80) : '') + ' (' + clip(nameOf(me), 30) + (p ? ', photo' : '') + ')');
  return ok({ id, room });
}

export function op(core, name, a, me, c) {
  a = a || {};
  if (name === 'hkMark') return mark(core, c, me, a);
  if (name === 'hkDamageAdd') return damageAdd(core, c, me, a);
  if (isHk(me)) throw err(403, 'Housekeeping logins can only use the housekeeping screen.');   // only the desk side looks at the reports
  if (name === 'hkDamageList') {
    const room = clip(a.room, 12), l = core.rows('SELECT id, room, note, by, at, bdate, mime, thumb FROM hkdamage' + (room ? ' WHERE room=?' : '') + ' ORDER BY id DESC LIMIT 200', ...(room ? [room] : []));
    return ok({ list: l.map(x => row(x, false)) });
  }
  if (name === 'hkDamageGet') { const x = core.one('SELECT * FROM hkdamage WHERE id=?', Number(a.id) || 0); if (!x) throw err(404, 'That damage report was not found.'); return ok({ item: row(x, true) }); }
  if (name === 'hkDamageDelete') { if (!boss(me)) throw err(403, 'Only the owner or a manager can delete a damage report.'); core.sql.exec('DELETE FROM hkdamage WHERE id=?', Number(a.id) || 0); core.log(me.username, 'deleted damage report ' + (Number(a.id) || 0)); return ok(); }
  throw err(400, 'Unknown action.');
}
