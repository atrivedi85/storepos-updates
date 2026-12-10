// Hotel Desk: Staff Chat (owner, Dec 5 2026). One group chat per hotel for everyone who can sign in to that hotel (housekeeping too).
// hotel-core.js calls: TABLES, isOp, op, counts, purge.   Screen: hotel/app/chat.js.
//   - Messages, photos and to-dos are DELETED 60 days after they were written (purge, run on every chat request and by the 15-minute timer).
//     The chat tables are not part of the backups (hotel-backup.js lists its tables), so nothing lives on after the 60 days.
//   - A message can be a "to do": it stays pinned at the top of the chat until somebody taps Done.
//   - Who has read up to where is kept per login (chatread), so the same person sees the same unread count on every device.
//   - A photo can be attached to a guest's stay (hotel-gphoto.js): that makes a COPY, so it stays after the 60 days. The photo then shows "Attached to 104 · Smith".
//   - A deleted message leaves "This message was deleted" (its words and its photo are removed at once).
// Never put card numbers or ID pictures in the chat; the screen says so. Nothing here is sent anywhere outside the hotel's own storage.
import * as PU from './hotel-push.js';
import * as CALL from './hotel-call.js';
import * as GP from './hotel-gphoto.js';
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }

export const KEEP_DAYS = 60;
const KEEP_MS = KEEP_DAYS * 864e5, TEXT_MAX = 2000, PIC_MAX = 1400 * 1024, THUMB_MAX = 90 * 1024, PAGE = 40, PER_MIN = 40;
const REACTS = ['👍', '❤️', '😂', '😮', '🙏', '✅'];
export const TABLES = [
  'CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, upd INTEGER, user TEXT, name TEXT, role TEXT, text TEXT, pic INTEGER, pw INTEGER, ph INTEGER, reply INTEGER, todo INTEGER, done_at INTEGER, done_by TEXT, del INTEGER, react TEXT)',
  'CREATE TABLE IF NOT EXISTS chatfile(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, mime TEXT, thumb TEXT, data TEXT)',
  'CREATE TABLE IF NOT EXISTS chatread(user TEXT PRIMARY KEY, name TEXT, last INTEGER, at INTEGER)',
  'CREATE TABLE IF NOT EXISTS chathint(id INTEGER PRIMARY KEY, by TEXT, at INTEGER, what TEXT)', 'CREATE INDEX IF NOT EXISTS chat_upd ON chat(upd)', 'CREATE INDEX IF NOT EXISTS chat_at ON chat(at)', ...PU.TABLES];
const OPS = ['chatHintDone', 'chatPushKey', 'chatPushSub', 'chatPushOff', 'chatCount', 'chatList', 'chatPost', 'chatSeen', 'chatTodo', 'chatDone', 'chatDelete', 'chatPhoto', 'chatReact'];
export const isOp = n => OPS.includes(n) || CALL.isOp(n);

const who = me => String(me.email || me.username || me.name || '').toLowerCase();
const nameOf = me => clip(me.name || me.username || me.email, 60);
const clock = core => (typeof core.clock === 'function' ? core.clock() : Date.now());

// Everything older than 60 days goes: messages, their photos, and the read marks of people who have not opened the chat for that long.
export function purge(core, at) {
  const cut = (at || clock(core)) - KEEP_MS;
  try { core.sql.exec('DELETE FROM chat WHERE at < ?', cut); core.sql.exec('DELETE FROM chatfile WHERE at < ?', cut); core.sql.exec('DELETE FROM chatread WHERE at < ?', cut); core.sql.exec('DELETE FROM chathint WHERE at < ?', cut); } catch (e) { /* the next run tries again */ }
}

const lastRead = (core, me) => { const r = core.one('SELECT last FROM chatread WHERE user=?', who(me)); return r ? r.last : 0; };
// The numbers for the chat button: messages from other people I have not read yet, and to-dos nobody has done.
export function counts(core, me) {
  try {
    const u = who(me), last = lastRead(core, me);
    const unread = core.one('SELECT COUNT(*) n FROM chat WHERE id > ? AND user <> ? AND del = 0', last, u).n, out = { unread, todo: core.one('SELECT COUNT(*) n FROM chat WHERE todo = 1 AND done_at = 0 AND del = 0').n };
    if (unread) { const x = core.one('SELECT id, name, text, pic FROM chat WHERE id > ? AND user <> ? AND del = 0 ORDER BY id DESC LIMIT 1', last, u); if (x) out.last = { id: x.id, name: x.name, text: x.text ? short(x.text, 120) : (x.pic ? 'Photo' : '') }; }   // for the pop-up notification
    const ring = CALL.ringFor(core, u, clock(core)); if (ring) out.ring = ring;
    const ctx = hintCtx(core, me), t0 = clock(core) - 6 * 3600e3;   // the newest suggestion nobody acted on yet (last 6 hours), for the AI pop-up on every desk screen
    if (ctx) for (const x of core.rows('SELECT id, at, text, user, name FROM chat WHERE del = 0 AND done_at = 0 AND at > ? ORDER BY id DESC LIMIT 12', t0)) { if (x.user === 'system' || hintDone(core, x.id)) continue; const h = hintFor(x.text, ctx, prevTexts(core, x)); if (h) { out.hint = { id: x.id, name: x.name, text: short(x.text, 120), ...h }; break; } }   // somebody is calling (hotel-call.js)
    return out;
  } catch (e) { return { unread: 0, todo: 0 }; }
}

function picture(dataUrl, max, what) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '')); if (!m) throw err(400, 'The ' + what + ' must be a JPEG, PNG or WebP picture.');
  if (m[2].length * 0.75 > max) throw err(413, 'The ' + what + ' is too big. Try again with a smaller picture.');
  return { mime: m[1], data: m[2] };
}
function short(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

// The chat "listens" for things the front desk should act on (owner, Dec 5): plain rules, nothing leaves the hotel and nothing happens by itself.
// A message that names a room and smoking, a pet, or something broken gets a suggestion under it for the desk; tapping it opens Ask Hotel Desk
// with the order filled in, and the usual card still asks before anything is charged. Housekeeping logins see no suggestions.
const HINTS = [
  { k: 'smoke', re: /\b(smok(e|es|ed|ing)|cigar(ette)?s?|weed|marijuana|vap(e|ing))\b/i, not: /\b(non[- ]?smoking|no smoking|smoke (detector|alarm))\b/i, fee: 'smokingFee', word: 'smoking fee', label: 'Charge the smoking fee' },
  { k: 'pet', re: /\b(dogs?|cats?|pets?|pupp(y|ies)|animals?)\b/i, not: /\b(service (dog|animal))\b/i, fee: 'petFee', word: 'pet fee', label: 'Charge the pet fee' },
  { k: 'fix', re: /\b(leak(s|ing)?|broken|broke|not working|doesn'?t work|won'?t (turn on|flush|lock|open)|clogged|no hot water|no heat|ac (is )?(out|down)|tv (is )?(out|down))\b/i, wo: true, label: 'Open a work order' }];
// The amount written in the message ("$50", "50 dollars", "charge 75") wins over the hotel's fee in Setup > Policies.
const amountIn = t => { const m = /\$\s?(\d{1,4}(?:\.\d{1,2})?)\b|\b(\d{1,4}(?:\.\d{1,2})?)\s?(?:dollars|bucks|usd)\b/i.exec(t) || /\b(?:charge|fee of|fine)\D{0,12}?(\d{2,4}(?:\.\d{1,2})?)\b/i.exec(t); const v = m ? Number(m[1] || m[2]) : 0; return v > 0 && v <= 2000 ? Math.round(v * 100) : 0; };
const roomIn = (t, ctx) => (String(t || '').match(/\b\d{2,4}[a-z]?\b/gi) || []).map(x => ctx.rooms.get(x.toLowerCase())).find(Boolean) || '';
// Housekeeping status in a chat line, e.g. "Room 230 is clean and vacant", "214 cleaned", "215 dirty", "301 ready".
// Same words the housekeeping voice/typing bar already uses (voice.js). A room number, then within the next few words a status word.
const HK_WORDS = { clean: 'C', cleaned: 'C', spotless: 'C', serviced: 'C', ready: 'C', inspected: 'C', dirty: 'D', filthy: 'D', trashed: 'D', messy: 'D' };   // two states: Clean / Dirty
const HK_WORD = { C: 'clean', D: 'dirty' };
function hkStatusIn(t, ctx) {
  const words = String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const rm = ctx.rooms.get(words[i]); if (!rm) continue;
    for (let j = i + 1; j <= Math.min(words.length - 1, i + 4); j++) {
      const w = words[j], p = words[j - 1] || '';
      if (ctx.rooms.get(w)) break;   // the next room number starts a new group; this room had no status word
      if ((w === 'clean' || w === 'cleaned' || w === 'cleaning') && /^(not|isn|isnt|un|need|needs|still)$/.test(p)) return { room: rm, cond: 'D', word: 'dirty' };   // "not clean", "needs cleaning"
      if (HK_WORDS[w]) return { room: rm, cond: HK_WORDS[w], word: HK_WORD[HK_WORDS[w]] };
    }
  }
  return null;
}
// prev: up to 3 earlier messages (newest first) from the last 20 minutes: "104 is smoking" then "charge him $50" is one suggestion for 104.
export function hintFor(text, ctx, prev) {
  const t = String(text || ''); if (!t || !ctx) return null;
  let room = roomIn(t, ctx), from = '';
  for (const h of HINTS) {
    const ok = p => h.re.test(p) && !(h.not && h.not.test(p)), said = ok(t), feeWords = /\b(charge|fee|bill|fine)\b/i.test(t);
    // the room can come from a message just before ("104 is smoking" ... "charge him $50 for smoking"), but only one that is about the same thing
    const earlier = !h.wo && !room && (said || feeWords) ? (prev || []).find(p => ok(p) && roomIn(p, ctx)) : null;
    if (!said && !earlier) continue;
    const rm = room || (earlier ? roomIn(earlier, ctx) : ''); if (!rm) continue; from = earlier ? 'earlier' : '';
    if (h.wo) return { kind: h.k, room: rm, label: h.label + ' for room ' + rm, wo: true };
    const g = ctx.inhouse.get(String(rm)) || ctx.leftToday.get(String(rm)); if (!g) continue;   // a fee needs a guest in that room (or one who checked out today)
    const amt = amountIn(t) || Number((ctx.policies || {})[h.fee]) || 0, usd = amt ? '$' + (amt / 100).toFixed(2).replace(/\.00$/, '') : '';
    return { kind: h.k, room: rm, res: g.id, guest: g.last, out: !!g.out, amount: amt, code: ctx.codeFor[h.k] || '', note: h.k === 'smoke' ? 'Smoking fee' : 'Pet fee',
      label: h.label + (usd ? ' (' + usd + ')' : '') + ' to room ' + rm + ' · ' + g.last + (g.out ? ' (checked out today)' : ''), ask: 'charge ' + rm + (usd ? ' ' + usd : '') + ' ' + h.word, from };
  }
  const hk = hkStatusIn(t, ctx);   // "Room 230 is clean and vacant" -> ask the desk to mark the room clean / dirty / ready
  if (hk) return { kind: 'hk', room: hk.room, hk: true, cond: hk.cond, word: hk.word, label: 'Mark room ' + hk.room + ' ' + hk.word };
  return null;
}
function hintCtx(core, me) {
  if (!me || ['hk', 'hks'].includes(me.role)) return null;
  try {
    const c = core.cfg(), byRoom = sql => new Map(core.rows(sql, c.bdate).map(r => { let d = {}; try { d = JSON.parse(r.data); } catch (e) { /* no name */ } return [String(r.room), { id: r.id, last: d.last || r.name || 'guest', out: r.status === 'out' }]; }));
    const pick = (re, type) => (c.codes.find(k => ['ROOM', 'MISC'].includes(k.type) && re.test(k.name)) || {}).code;
    return { policies: c.policies || {}, rooms: new Map((c.rooms || []).map(r => [String(r.no).toLowerCase(), r.no])),
      inhouse: byRoom("SELECT id, room, name, status, data FROM res WHERE status='inhouse' AND ?<>'x'"), leftToday: byRoom("SELECT id, room, name, status, data FROM res WHERE status='out' AND depart=? ORDER BY id DESC"),
      codeFor: { smoke: pick(/smok/i) || pick(/damage/i) || pick(/misc/i) || '', pet: pick(/pet/i) || pick(/misc/i) || '' } };
  } catch (e) { return null; }
}
// The photo that goes with a suggestion: on the same message, or the same person's photo within 5 minutes of it (before or after).
const hintPic = (core, x, room, ctx) => {
  if (x.pic) return x.id; const n = core.one('SELECT id, at, user FROM chat WHERE user=? AND del=0 AND pic>0 AND at BETWEEN ? AND ? ORDER BY ABS(at-?) LIMIT 1', x.user, x.at - 5 * 60000, x.at + 5 * 60000, x.at); if (!n) return 0;
  // a photo that came with words about ANOTHER room ("104 is smoking" + photo, then "103 has a dog") is not this room's photo
  const rooms = core.rows('SELECT text FROM chat WHERE user=? AND del=0 AND id<>? AND at BETWEEN ? AND ?', n.user, x.id, n.at - 5 * 60000, n.at + 5 * 60000).flatMap(r => (String(r.text || '').match(/\b\d{2,4}[a-z]?\b/gi) || []).map(w => ctx.rooms.get(w.toLowerCase())).filter(Boolean));
  return rooms.length && !rooms.includes(room) ? 0 : n.id;
};
const prevTexts = (core, x) => core.rows('SELECT text FROM chat WHERE id < ? AND del = 0 AND at > ? ORDER BY id DESC LIMIT 3', x.id, x.at - 20 * 60000).map(r => r.text || '');
// A suggestion that was acted on (the charge was posted from it, or someone tapped "No") is marked here, for every screen; gone with the 60 days.
const hintDone = (core, id) => { try { return core.one('SELECT by, at, what FROM chathint WHERE id=?', id); } catch (e) { return null; } };

// One message the way the screen wants it. `me` decides "mine"; photos travel as a small preview (the full picture is asked for when it is opened).
function shape(core, x, me, thumbs) {
  const u = who(me), del = !!x.del, o = { id: x.id, at: x.at, upd: x.upd, mine: x.user === u, name: x.name, role: x.role, del };
  if (del) return o;
  o.text = x.text || ''; o.todo = !!x.todo; if (!x.done_at && x.user !== 'system') { if (core._chatHintFor !== me) { core._chatHintFor = me; core._chatHint = hintCtx(core, me); } const h = core._chatHint && hintFor(o.text, core._chatHint, prevTexts(core, x)); if (h) { const d = hintDone(core, x.id); if (d) h.done = { by: d.by, at: d.at, what: d.what }; o.hint = h; } } if (x.done_at) o.done = { at: x.done_at, by: x.done_by };
  if (x.pic) { o.pic = { id: x.pic, w: x.pw, h: x.ph }; if (thumbs !== false) { const f = core.one('SELECT thumb, mime FROM chatfile WHERE id=?', x.pic); if (f) { o.pic.thumb = 'data:image/jpeg;base64,' + f.thumb; const at = GP.attachedTags(core, x.id, me); if (at) o.pic.att = at; } else delete o.pic; } }
  if (x.reply) { const r = core.one('SELECT id, name, text, pic, del FROM chat WHERE id=?', x.reply); o.reply = r && !r.del ? { id: r.id, name: r.name, text: short(r.text, 120), pic: !!r.pic } : { id: x.reply, gone: true }; }
  if (x.react) { try { const R = JSON.parse(x.react), out = {}; for (const k of Object.keys(R)) if (R[k].length) out[k] = R[k].map(p => ({ name: p.n, mine: p.u === u })); if (Object.keys(out).length) o.react = out; } catch (e) { /* no reactions */ } }
  return o;
}
const reads = (core, me) => core.rows('SELECT user, name, last FROM chatread ORDER BY name').filter(r => r.user !== who(me)).map(r => ({ name: r.name, last: r.last }));
const touch = (core, id) => core.sql.exec('UPDATE chat SET upd=? WHERE id=?', clock(core), id);
const getMsg = (core, id) => { const x = core.one('SELECT * FROM chat WHERE id=?', Number(id) || 0); if (!x || x.del) throw err(404, 'That message is no longer there.'); return x; };
const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });

export function op(core, name, a, me) {
  a = a || {}; const now = clock(core), u = who(me), boss = ['owner', 'manager'].includes(me.role) || !!me.master;
  if (CALL.isOp(name)) return CALL.op(core, name, a, me, u, nameOf, now);   // video calls (hotel-call.js): nothing is stored
  purge(core, now); core._chatHintFor = null;
  // Notifications when Hotel Desk is closed (hotel-push.js): the screen asks for the public key, then says which browser wants them.
  if (name === 'chatPushKey') return { status: 200, json: { ok: true }, task: { kind: 'push', act: 'key' } };
  if (name === 'chatPushSub') { if (!PU.saveSub(core, u, a.sub, now)) throw err(400, 'This browser cannot get notifications.'); return ok(); }
  if (name === 'chatPushOff') { PU.dropSub(core, a.endpoint); return ok(); }
  if (name === 'chatHintDone') {   // the suggestion under these messages was acted on (charge posted) or turned down: no more pop-ups for it on any screen
    const ids = (Array.isArray(a.ids) ? a.ids : [a.id]).map(Number).filter(n => n > 0).slice(0, 10), what = a.what === 'no' ? 'no' : 'done';
    const ctx = hintCtx(core, me) || hintCtx(core, { role: 'gm' }), all = new Set(ids);
    for (const id of ids) {   // "104 is smoking" + "charge him $50" are one suggestion: closing one closes the other messages about that room from the 20 minutes before
      const x = core.one('SELECT id, at, text FROM chat WHERE id=?', id), h = x && ctx && hintFor(x.text, ctx, prevTexts(core, x)); if (!h) continue;
      for (const y of core.rows('SELECT id, at, text FROM chat WHERE id < ? AND del = 0 AND at > ? ORDER BY id DESC LIMIT 3', x.id, x.at - 20 * 60000)) { const g = hintFor(y.text, ctx, prevTexts(core, y)); if (g && g.room === h.room && !!g.wo === !!h.wo && !!g.hk === !!h.hk) all.add(y.id); }
    }
    for (const id of all) { const x = core.one('SELECT id FROM chat WHERE id=?', id); if (x) { core.sql.exec('INSERT OR REPLACE INTO chathint(id,by,at,what) VALUES(?,?,?,?)', id, nameOf(me), now, what); touch(core, id); } }
    // YES on the charge: the picture sent with "104 is smoking" goes onto that guest's stay (only now, never before the desk said yes)
    let attached = 0;
    if (a.attach && what === 'done' && ctx && !['hk', 'hks'].includes(me.role)) {
      const done = new Set();
      for (const id of all) {
        const x = core.one('SELECT * FROM chat WHERE id=?', id), h = x && hintFor(x.text, ctx, prevTexts(core, x)); if (!h || h.wo || !h.res) continue;
        const pm = hintPic(core, x, h.room, ctx); if (!pm || done.has(pm + ':' + h.res)) continue; done.add(pm + ':' + h.res);
        if (core.one('SELECT 1 x FROM guestfiles WHERE msg=? AND res=?', pm, h.res)) continue;
        try { GP.attachFromChat(core, me, h.res, pm, h.kind === 'pet' ? 'Pet' : 'Smoking', x.text, 'with the charge'); touch(core, pm); attached++; } catch (e) { /* the charge is posted either way */ }
      }
    }
    return ok({ counts: counts(core, me), attached });
  }
  if (name === 'chatCount') return ok({ counts: counts(core, me) });   // the closed chat asks this every few seconds: two numbers and the newest unread line
  if (name === 'chatList') {
    // since: everything that is new or changed after that time (the open chat asks every few seconds). before: one older page. Neither: the newest page.
    let rows;
    if (a.since) rows = core.rows('SELECT * FROM chat WHERE upd >= ? ORDER BY id LIMIT 300', Number(a.since) || 0);
    else if (a.before) rows = core.rows('SELECT * FROM chat WHERE id < ? ORDER BY id DESC LIMIT ?', Number(a.before) || 0, PAGE + 1).reverse();
    else rows = core.rows('SELECT * FROM chat ORDER BY id DESC LIMIT ?', PAGE + 1).reverse();
    let more = false; if (!a.since && rows.length > PAGE) { more = true; rows = rows.slice(1); }
    const todos = a.since ? undefined : core.rows('SELECT * FROM chat WHERE todo = 1 AND done_at = 0 AND del = 0 ORDER BY id').map(x => shape(core, x, me, false));
    return ok({ msgs: rows.map(x => shape(core, x, me)), more, todos, reads: reads(core, me), myLast: lastRead(core, me), now, keepDays: KEEP_DAYS, reacts: REACTS, counts: counts(core, me) });
  }
  if (name === 'chatSeen') {
    const top = core.one('SELECT MAX(id) n FROM chat').n || 0, upTo = Math.min(Math.max(0, Number(a.upTo) || 0), top), was = lastRead(core, me);
    core.sql.exec('INSERT OR REPLACE INTO chatread(user,name,last,at) VALUES(?,?,?,?)', u, nameOf(me), Math.max(was, upTo), now);
    return ok({ counts: counts(core, me) });
  }
  if (name === 'chatPhoto') { const x = getMsg(core, a.id), f = x.pic ? core.one('SELECT mime, data FROM chatfile WHERE id=?', x.pic) : null; if (!f) throw err(404, 'That photo is no longer there.'); return ok({ dataUrl: 'data:' + f.mime + ';base64,' + f.data, name: x.name, at: x.at }); }
  if (name === 'chatPost') {
    const text = clip(a.text, TEXT_MAX); if (!text && !a.photo) throw err(400, 'Type a message first.');
    core._chatRl = core._chatRl || {}; const rl = (core._chatRl[u] || []).filter(t => t > now - 60000); if (rl.length >= PER_MIN) throw err(429, 'That is a lot of messages. Wait a minute and try again.'); rl.push(now); core._chatRl[u] = rl;
    let pic = 0, pw = 0, ph = 0;
    if (a.photo) {
      const full = picture(a.photo, PIC_MAX, 'photo'), th = picture(a.thumb, THUMB_MAX, 'photo preview');
      core.sql.exec('INSERT INTO chatfile(at,mime,thumb,data) VALUES(?,?,?,?)', now, full.mime, th.data, full.data); pic = core.one('SELECT MAX(id) n FROM chatfile').n;
      pw = Math.min(8000, Math.max(1, Number(a.w) || 0)); ph = Math.min(8000, Math.max(1, Number(a.h) || 0));
    }
    let reply = 0; if (a.reply) { const r = core.one('SELECT id, del FROM chat WHERE id=?', Number(a.reply) || 0); if (r && !r.del) reply = r.id; }
    core.sql.exec('INSERT INTO chat(at,upd,user,name,role,text,pic,pw,ph,reply,todo,done_at,done_by,del,react) VALUES(?,?,?,?,?,?,?,?,?,?,?,0,\'\',0,\'\')', now, now, u, nameOf(me), clip(me.role, 12), text, pic, pw, ph, reply, a.todo ? 1 : 0);
    const id = core.one('SELECT MAX(id) n FROM chat').n;
    core.sql.exec('INSERT OR REPLACE INTO chatread(user,name,last,at) VALUES(?,?,?,?)', u, nameOf(me), id, now);   // what I wrote, I have read (and everything above it)
    const res = ok({ msg: shape(core, core.one('SELECT * FROM chat WHERE id=?', id), me) });
    if (PU.hasOthers(core, u, now)) res.task = { kind: 'push', act: 'send', from: nameOf(me), text: text ? short(text, 140) : '📷 Photo', todo: !!a.todo, except: u };   // other people's browsers hear about it (hotel.js runs this)
    return res;
  }
  if (name === 'chatTodo') { const x = getMsg(core, a.id); core.sql.exec('UPDATE chat SET todo=?, done_at=0, done_by=\'\' WHERE id=?', a.on === false ? 0 : 1, x.id); touch(core, x.id); return ok({ msg: shape(core, getMsg(core, x.id), me), counts: counts(core, me) }); }
  if (name === 'chatDone') {
    const x = getMsg(core, a.id); if (!x.todo) throw err(400, 'That message is not a to-do.');
    if (a.undo) core.sql.exec('UPDATE chat SET done_at=0, done_by=\'\' WHERE id=?', x.id); else core.sql.exec('UPDATE chat SET done_at=?, done_by=? WHERE id=?', now, nameOf(me), x.id);
    touch(core, x.id); return ok({ msg: shape(core, getMsg(core, x.id), me), counts: counts(core, me) });
  }
  if (name === 'chatReact') {
    const x = getMsg(core, a.id), e = REACTS.includes(a.emoji) ? a.emoji : ''; let R = {}; try { R = JSON.parse(x.react || '{}') || {}; } catch (er) { R = {}; }
    const had = e && (R[e] || []).some(p => p.u === u); for (const k of Object.keys(R)) R[k] = R[k].filter(p => p.u !== u);   // one reaction per person; the same one again takes it off
    if (e && !had) (R[e] = R[e] || []).push({ u, n: nameOf(me) });
    core.sql.exec('UPDATE chat SET react=? WHERE id=?', JSON.stringify(R), x.id); touch(core, x.id); return ok({ msg: shape(core, getMsg(core, x.id), me) });
  }
  if (name === 'chatDelete') {
    const x = getMsg(core, a.id); if (x.user !== u && !boss) throw err(403, 'You can only delete your own messages. A manager can delete any message.');
    if (x.pic) core.sql.exec('DELETE FROM chatfile WHERE id=?', x.pic);
    core.sql.exec('UPDATE chat SET del=1, text=\'\', pic=0, todo=0, react=\'\', upd=? WHERE id=?', now, x.id);
    if (x.user !== u) core.log(me.username, 'staff chat: deleted a message written by ' + x.name);
    return ok({ id: x.id, counts: counts(core, me) });
  }
  throw err(400, 'Unknown action.');
}
