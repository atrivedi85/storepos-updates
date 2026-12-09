// Hotel Desk: Guest photos (owner, Dec 9 2026). A picture from Staff Chat ("104 is smoking" + a photo) can be attached to the guest's stay, so if the same guest
// comes back later the desk has it handy. The desk can also add a picture straight from the reservation window or the folio.
//   - Table guestfiles: one row per picture, a COPY of the bytes (the chat's 60-day clean-up does not touch it). Only inside this one hotel (every hotel has its own database).
//   - Who is "the same guest" later: the same rule the returning-guest banner uses (hotel-core.js guestHistory): same guest ID, or same last + first name, or the same phone.
//     The key (gid, last, first, phone) is copied onto the row when the picture is attached, so it still works after the stay is changed.
//   - Not pictures of ID cards: rooms, damage, pets. They are never sent anywhere, never used for AI, and are part of the hotel backup.
//   - Housekeeping may attach a chat photo (and sees only "Attached"), the desk, night auditor, manager and owner see, add and open them, only owner / manager delete.
//   - Erased with the guest's details (Setup > Privacy and Data > erase old guest details) and with an undone import.
// hotel-core.js calls: TABLES, isOp, op, notice, erase. hotel-chat.js calls: attachedTags, autoAttach.
import { maskCards } from './hotel-backup.js';
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
export const KINDS = ['Smoking', 'Damage', 'Pet', 'Other'];
export const PIC_MAX = 1400 * 1024, THUMB_MAX = 90 * 1024, PER_STAY = 30;
export const TABLES = [
  'CREATE TABLE IF NOT EXISTS guestfiles(id INTEGER PRIMARY KEY AUTOINCREMENT, res INTEGER NOT NULL, msg INTEGER, gid TEXT, last TEXT, first TEXT, phone TEXT, room TEXT, conf TEXT, arrive TEXT, depart TEXT, kind TEXT, note TEXT, by TEXT, at INTEGER, mime TEXT, thumb TEXT, data TEXT)',
  'CREATE INDEX IF NOT EXISTS guestfiles_res ON guestfiles(res)', 'CREATE INDEX IF NOT EXISTS guestfiles_msg ON guestfiles(msg)'];
const OPS = ['guestFileAdd', 'guestFilePick', 'guestFileList', 'guestFileGet', 'guestFileDelete'];
export const isOp = n => OPS.includes(n);
const HK = ['hk', 'hks'];
const isHk = me => HK.includes(me.role);
const boss = me => ['owner', 'manager'].includes(me.role) || !!me.master;
const nameOf = me => clip(me.name || me.username || me.email, 60);
const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });
const idn = x => String(x || '').replace(/[^a-z0-9]/gi, '').toLowerCase(), nm = x => String(x || '').trim().toLowerCase(), dg = x => String(x || '').replace(/\D/g, '');
const sameNo = (a, b) => a === b || (a.length >= 10 && b.length >= 10 && a.slice(-10) === b.slice(-10));
const keyOf = r => ({ gid: idn(r.guestId), last: clip(r.last, 60), first: clip(r.first, 60), phone: dg(r.phone) });   // names keep their capitals (shown on the chat tag); matching lower-cases both sides
// the same test as guestHistory: guest ID, or last + first name, or phone (7 or more digits)
const sameGuest = (k, f) => !!((k.gid && k.gid === idn(f.gid)) || (k.last && k.first && k.last === nm(f.last) && k.first === nm(f.first)) || (k.phone.length >= 7 && dg(f.phone).length >= 7 && sameNo(k.phone, dg(f.phone))));
const listCols = 'id, res, msg, gid, last, first, phone, room, conf, arrive, depart, kind, note, by, at, mime, thumb';

function picture(dataUrl, max, what) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '')); if (!m) throw err(400, 'The ' + what + ' must be a JPEG, PNG or WebP picture.');
  if (m[2].length * 0.75 > max) throw err(413, 'The ' + what + ' is too big. Try again with a smaller picture.');
  return { mime: m[1], data: m[2] };
}
const noteOf = s => maskCards(clip(s, 300).replace(/[<>]/g, ''));
const shapeRow = (x, full) => ({ id: x.id, res: x.res, room: x.room || '', conf: x.conf || '', arrive: x.arrive || '', depart: x.depart || '', kind: x.kind, note: x.note || '', by: x.by, at: x.at, thumb: x.thumb ? 'data:image/jpeg;base64,' + x.thumb : '', ...(full ? { dataUrl: 'data:' + x.mime + ';base64,' + x.data } : {}) });

// Pictures of EARLIER stays of the same guest (not this reservation). f = { gid, last, first, phone }, except = this reservation.
export function earlier(core, f, except) {
  const k = { gid: idn(f.gid || f.guestId), last: nm(f.last), first: nm(f.first), phone: dg(f.phone) };
  if (!k.gid && !(k.last && k.first) && k.phone.length < 7) return [];
  return core.rows('SELECT ' + listCols + ' FROM guestfiles WHERE res <> ? ORDER BY at DESC', Number(except) || 0).filter(x => sameGuest(k, x)).slice(0, 40);
}
// The small yellow notice: how many pictures earlier stays left, and what they were.
export function notice(core, f, except) {
  const l = earlier(core, f, except); if (!l.length) return null;
  const kinds = l.slice(0, 4).map(x => ({ kind: x.kind, at: x.at, arrive: x.arrive, depart: x.depart })); return { n: l.length, kinds, more: Math.max(0, l.length - kinds.length) };
}
// "Attached to 104 · Smith" under a chat photo. Housekeeping only hears "Attached".
export function attachedTags(core, picMsgId, me) {
  const l = core.rows('SELECT id, res, room, last, by FROM guestfiles WHERE msg=? ORDER BY id', Number(picMsgId) || 0); if (!l.length) return undefined;
  return l.map(x => isHk(me) ? { id: x.id } : { id: x.id, res: x.res, room: x.room, last: x.last, by: x.by });
}
export function erase(core, resId) { try { core.sql.exec('DELETE FROM guestfiles WHERE res=?', Number(resId) || 0); } catch (e) { /* nothing to remove */ } }

/* ---------- putting a picture on a stay ---------- */
const histLine = (r, me, what) => { r.history = r.history || []; r.history.push({ at: Date.now(), by: me.username || nameOf(me), what }); r.history = r.history.slice(-60); };
// Copies the picture of chat message `msg` onto reservation `resId`. Used by the picker and by the AI suggestion (YES on the charge).
export function attachFromChat(core, me, resId, msg, kind, note, how) {
  const r = core.getRes(resId); if (r.erased) throw err(400, 'The guest details of that stay were erased.'); if (['cancelled', 'noshow'].includes(r.status)) throw err(400, 'That stay is cancelled. Pick a guest who is staying.');
  const x = core.one('SELECT id, pic, del FROM chat WHERE id=?', Number(msg) || 0); if (!x || x.del || !x.pic) throw err(404, 'That photo is no longer in the chat.');
  const f = core.one('SELECT mime, thumb, data FROM chatfile WHERE id=?', x.pic); if (!f) throw err(404, 'That photo is no longer in the chat.');
  kind = KINDS.includes(kind) ? kind : 'Other';
  if (core.one('SELECT COUNT(*) n FROM guestfiles WHERE res=?', r.id).n >= PER_STAY) throw err(400, 'This stay already has ' + PER_STAY + ' pictures.');
  const k = keyOf(r), now = core.clock ? core.clock() : Date.now();
  core.sql.exec('INSERT INTO guestfiles(res,msg,gid,last,first,phone,room,conf,arrive,depart,kind,note,by,at,mime,thumb,data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', r.id, x.id, k.gid, k.last, k.first, k.phone, r.room || '', r.conf || '', r.arrive, r.depart, kind, noteOf(note), nameOf(me), now, f.mime, f.thumb, f.data);
  const id = core.one('SELECT MAX(id) n FROM guestfiles').n; core.sql.exec('UPDATE chat SET upd=? WHERE id=?', now, x.id);   // open chats redraw the "Attached to" tag
  histLine(r, me, 'Photo (' + kind + ') attached from Staff Chat' + (how ? ' ' + how : '') + ' by ' + nameOf(me)); core.putRes(r); core.log(me.username, 'guest photo ' + kind + ' on ' + (r.conf || r.id));
  return { id, r };
}

/* ---------- who can be picked ---------- */
// In-house first, then today's departures (still in the room), then today's arrivals. Housekeeping gets room numbers only (no names).
function choices(core, c, me, q) {
  const bd = c.bdate, hk = isHk(me), s = nm(q), rows = core.rows("SELECT data FROM res WHERE status IN ('inhouse','reserved') OR (status='out' AND depart=?)", bd).map(x => JSON.parse(x.data));
  const rank = r => r.status === 'inhouse' ? (r.depart === bd ? 1 : 0) : r.status === 'out' ? 2 : r.arrive === bd ? 3 : 9;   // in-house, due out today, left today, arriving today
  const list = rows.filter(r => !r.erased && rank(r) < 9 && (r.status !== 'reserved' || r.room)).filter(r => !s || String(r.room || '').toLowerCase().startsWith(s) || (!hk && (nm(r.last).includes(s) || nm(r.first).includes(s) || (nm(r.first) + ' ' + nm(r.last)).includes(s) || (nm(r.last) + ', ' + nm(r.first)).includes(s))));
  list.sort((a, b) => rank(a) - rank(b) || String(a.room || '').localeCompare(String(b.room || ''), 'en', { numeric: true }));
  return list.slice(0, 40).map(r => ({ res: r.id, room: r.room || '', last: hk ? '' : r.last, first: hk ? '' : r.first, arrive: r.arrive, depart: r.depart, status: r.status, when: rank(r) === 1 ? 'Leaves today' : rank(r) === 2 ? 'Left today' : rank(r) === 3 ? 'Arrives today' : 'In house' }));
}
const KIND_RE = [['Smoking', /smok|cigar|vape|vaping|weed|marijuana/i], ['Pet', /\b(dogs?|cats?|pets?|pupp(y|ies)|animals?|kitten)\b/i], ['Damage', /broke|broken|damag|stain|burn|hole|rip(ped)?|torn|smash|crack|spill|mess|dirty|bed ?bugs?/i]];
const kindOf = t => { for (const [k, re] of KIND_RE) if (re.test(t)) return k; return ''; };
// The messages that tell what a photo is about: its own words, then the same person's messages within 5 minutes before and after it.
function around(core, x) {
  const t = 5 * 60000, near = core.rows('SELECT id, at, text, pic FROM chat WHERE user=? AND del=0 AND id<>? AND at BETWEEN ? AND ? ORDER BY ABS(at-?) LIMIT 6', x.user, x.id, x.at - t, x.at + t, x.at);
  return [{ id: x.id, text: x.text || '' }, ...near.filter(m => m.text).map(m => ({ id: m.id, text: m.text }))];
}
function roomsIn(t, c) { const set = new Map((c.rooms || []).map(r => [String(r.no).toLowerCase(), r.no])); return (String(t || '').match(/\b\d{2,4}[a-z]?\b/gi) || []).map(w => set.get(w.toLowerCase())).filter(Boolean); }

/* ---------- ops ---------- */
export function op(core, name, a, me, c) {
  a = a || {}; const bd = c.bdate;
  if (!me || !me.role && !me.master) throw err(403, 'Sign in first.');
  if (name === 'guestFilePick') {   // who this chat photo is about: a guess from the words around it, and a list to search
    const x = core.one('SELECT * FROM chat WHERE id=?', Number(a.msgId) || 0); if (a.msgId && (!x || x.del || !x.pic)) throw err(404, 'That photo is no longer in the chat.');
    const out = { choices: choices(core, c, me, a.q), pre: 0, kind: '', note: '', text: '', attached: x ? (attachedTags(core, x.id, me) || []) : [] };
    if (x && !a.q) {
      const msgs = around(core, x); out.text = x.text || ''; out.note = clip(x.text, 300);
      out.kind = kindOf(msgs.map(m => m.text).join(' ')) || '';
      for (const m of msgs) { for (const room of roomsIn(m.text, c)) { const g = out.choices.find(ch => ch.room === room && ch.status !== 'reserved') || out.choices.find(ch => ch.room === room); if (g) { out.pre = g.res; break; } } if (out.pre) break; }
      if (!out.note) out.note = (msgs.find(m => m.text) || {}).text ? clip((msgs.find(m => m.text) || {}).text, 300) : '';
    }
    out.note = noteOf(out.note); return ok(out);
  }
  if (name === 'guestFileAdd') {
    if (a.msgId) {   // from the chat: every login that can open the chat, housekeeping too
      const r0 = core.getRes(a.res), already = core.rows('SELECT id FROM guestfiles WHERE msg=? AND res=?', Number(a.msgId) || 0, r0.id);
      if (already.length) throw err(409, 'That photo is already attached to this guest.');
      if (isHk(me) && !['inhouse', 'reserved'].includes(r0.status) && !(r0.status === 'out' && r0.depart === bd)) throw err(403, 'Pick a guest who is in the hotel today.');
      const prior = core.one('SELECT COUNT(*) n FROM guestfiles WHERE msg=?', Number(a.msgId) || 0).n; if (prior && !a.again) throw err(409, 'That photo is already attached to another guest. Attach it to a second guest as well?');
      const g = attachFromChat(core, me, r0.id, a.msgId, a.kind, a.note); return ok({ id: g.id, tags: attachedTags(core, a.msgId, me) });
    }
    if (isHk(me)) throw err(403, 'Housekeeping can attach a photo from Staff Chat.');   // direct upload: the desk and managers
    const r = core.getRes(a.res); if (r.erased) throw err(400, 'The guest details of that stay were erased.');
    const full = picture(a.photo, PIC_MAX, 'photo'), th = picture(a.thumb, THUMB_MAX, 'photo preview'), kind = KINDS.includes(a.kind) ? a.kind : 'Other';
    if (core.one('SELECT COUNT(*) n FROM guestfiles WHERE res=?', r.id).n >= PER_STAY) throw err(400, 'This stay already has ' + PER_STAY + ' pictures.');
    const k = keyOf(r);
    core.sql.exec('INSERT INTO guestfiles(res,msg,gid,last,first,phone,room,conf,arrive,depart,kind,note,by,at,mime,thumb,data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', r.id, 0, k.gid, k.last, k.first, k.phone, r.room || '', r.conf || '', r.arrive, r.depart, kind, noteOf(a.note), nameOf(me), core.clock ? core.clock() : Date.now(), full.mime, th.data, full.data);
    histLine(r, me, 'Photo (' + kind + ') added by ' + nameOf(me)); core.putRes(r); core.log(me.username, 'guest photo ' + kind + ' on ' + (r.conf || r.id));
    return ok({ id: core.one('SELECT MAX(id) n FROM guestfiles').n });
  }
  if (isHk(me)) throw err(403, 'Housekeeping can attach a photo from Staff Chat but cannot open guest photos.');
  if (name === 'guestFileList') {   // a stay's pictures and (for the yellow notice) those from earlier stays of the same guest
    let r = null, f = a; if (a.res) { r = core.getRes(a.res); f = { gid: r.guestId, last: r.last, first: r.first, phone: r.phone }; }
    const mine = r ? core.rows('SELECT ' + listCols + ' FROM guestfiles WHERE res=? ORDER BY at DESC, id DESC', r.id).map(x => shapeRow(x)) : [];
    const old = earlier(core, f, r ? r.id : a.except).map(x => shapeRow(x)), nt = old.length ? { n: old.length, kinds: old.slice(0, 4).map(x => ({ kind: x.kind, at: x.at, arrive: x.arrive, depart: x.depart })), more: Math.max(0, old.length - 4) } : null;
    return ok({ files: mine, earlier: a.full === false ? [] : old, notice: nt, canDelete: boss(me) });
  }
  if (name === 'guestFileGet') { const x = core.one('SELECT * FROM guestfiles WHERE id=?', Number(a.id) || 0); if (!x) throw err(404, 'That photo is no longer there.'); const o = shapeRow(x, true); if (!x.data) { o.dataUrl = o.thumb; o.small = true; } return ok({ file: o }); }
  if (name === 'guestFileDelete') {
    if (!boss(me)) throw err(403, 'Only the owner or a manager can delete a guest photo.');
    const x = core.one('SELECT id, res, kind, msg FROM guestfiles WHERE id=?', Number(a.id) || 0); if (!x) throw err(404, 'That photo is no longer there.');
    core.sql.exec('DELETE FROM guestfiles WHERE id=?', x.id); if (x.msg) { try { core.sql.exec('UPDATE chat SET upd=? WHERE id=?', core.clock ? core.clock() : Date.now(), x.msg); } catch (e) { /* no chat row */ } }
    try { const r = core.getRes(x.res); histLine(r, me, 'Photo (' + x.kind + ') deleted by ' + nameOf(me)); core.putRes(r); } catch (e) { /* the stay is gone: nothing to write on */ }
    core.log(me.username, 'guest photo deleted (' + x.kind + ')'); return ok();
  }
  throw err(400, 'Unknown action.');
}
