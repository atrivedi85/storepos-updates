// Hotel Desk: Guest Messages (Dec 2026). What guests write on Booking.com, Expedia or Airbnb arrives here through Channex, and the desk answers from Hotel Desk.
// This is NOT Staff Chat (hotel-chat.js: staff only, deleted after 60 days). Guest messages live in their own tables, are part of the hotel backup like reservations,
// and are kept while the reservation exists, at most 2 years.
// A card number in a guest's message is never kept: 13-19 digits that pass the card check are stored as "•••• 1234". Staff are told not to send card numbers or ID pictures,
// and a reply that contains a card number is refused. Only logins that can open reservations see any of it (not housekeeping), and only for a hotel that has
// Channex ON and "Guest messages" ON (two master-only switches, hotel-channex.js).
// hotel-core.js calls: TABLES, isOp, op, counts. hotel-channex.js calls: messageIn, sendReply, catchup, purge.
import * as AL from './hotel-alerts.js';
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const short = (v, n) => { const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const now = () => Date.now();
export const KEEP_MS = 730 * 864e5;
export const TABLES = [
  'CREATE TABLE IF NOT EXISTS gthreads(id INTEGER PRIMARY KEY AUTOINCREMENT, cx TEXT UNIQUE, provider TEXT, res INTEGER, booking TEXT, guest TEXT, arrive TEXT, depart TEXT, last_at INTEGER, last_text TEXT, unread INTEGER DEFAULT 0, created INTEGER)',
  'CREATE TABLE IF NOT EXISTS gmsgs(id INTEGER PRIMARY KEY AUTOINCREMENT, thread INTEGER NOT NULL, cx TEXT, dir TEXT, text TEXT, sender TEXT, at INTEGER, state TEXT, err TEXT, att TEXT)',
  'CREATE INDEX IF NOT EXISTS gmsgs_thread ON gmsgs(thread)', 'CREATE INDEX IF NOT EXISTS gthreads_last ON gthreads(last_at)'];
const OPS = ['gmList', 'gmOpen', 'gmReply'];
export const isOp = n => OPS.includes(n);
const HK = ['hk', 'hks'];
const seeAll = me => !!me && !!me.role && !HK.includes(me.role);

/* ---------- card numbers: never kept ---------- */
const luhn = d => { let s = 0, alt = false; for (let i = d.length - 1; i >= 0; i--) { let n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } s += n; alt = !alt; } return s % 10 === 0; };
export const hasCard = s => { for (const m of String(s).matchAll(/\d(?:[ -]?\d){12,18}/g)) if (luhn(m[0].replace(/\D/g, ''))) return true; return false; };
export const maskCardText = s => String(s == null ? '' : s).replace(/\d(?:[ -]?\d){12,18}/g, m => { const d = m.replace(/\D/g, ''); return luhn(d) ? '•••• ' + d.slice(-4) : m; });

/* ---------- storage ---------- */
const PROV = { bookingcom: 'Booking.com', booking: 'Booking.com', airbnb: 'Airbnb', expedia: 'Expedia', vrbo: 'Vrbo' };
const provName = p => PROV[String(p || '').toLowerCase().replace(/[^a-z]/g, '')] || clip(p, 20) || 'Booking site';
const urlOf = (base, a) => { const u = typeof a === 'string' ? a : a && (a.url || a.link) || ''; if (!u) return ''; if (/^https?:\/\//i.test(u)) return u; try { return new URL(base || 'https://staging.channex.io').origin + (u.startsWith('/') ? u : '/' + u); } catch (e) { return ''; } };
function linkRes(core, bookingId) {
  if (!bookingId) return null;
  const rs = core.rows('SELECT data FROM res WHERE data LIKE ?', '%"otaRes":' + JSON.stringify(String(bookingId)) + '%').map(x => JSON.parse(x.data)).filter(r => r.channel === 'channex' && r.otaRes === String(bookingId));
  return rs[0] || null;
}
function threadFor(core, cxId, info) {
  let t = core.one('SELECT * FROM gthreads WHERE cx=?', cxId);
  const res = linkRes(core, info.booking || (t && t.booking));
  if (!t) {
    core.sql.exec('INSERT INTO gthreads(cx,provider,res,booking,guest,arrive,depart,last_at,last_text,unread,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)', cxId, provName(info.provider), res ? res.id : null, clip(info.booking, 60), clip(res ? res.last + (res.first ? ', ' + res.first : '') : info.title || 'Guest', 80), res ? res.arrive : '', res ? res.depart : '', 0, '', 0, now());
    t = core.one('SELECT * FROM gthreads WHERE cx=?', cxId);
  } else if (!t.res && res) { core.sql.exec('UPDATE gthreads SET res=?, booking=?, guest=?, arrive=?, depart=? WHERE id=?', res.id, clip(info.booking, 60), clip(res.last + (res.first ? ', ' + res.first : ''), 80), res.arrive, res.depart, t.id); t = core.one('SELECT * FROM gthreads WHERE id=?', t.id); }
  return t;
}
// one message into a thread; the same Channex message id twice is stored once. Returns the new row id or 0.
function addMsg(core, t, m, base) {
  if (m.cx && core.one('SELECT 1 x FROM gmsgs WHERE thread=? AND cx=?', t.id, m.cx)) return 0;
  const sender = String(m.sender || 'guest').toLowerCase(), out = sender === 'property', text = clip(maskCardText(m.text), 4000), at = m.at || now();
  const att = (Array.isArray(m.attachments) ? m.attachments : []).map(a => urlOf(base, a)).filter(Boolean).slice(0, 10);
  if (!text && !att.length) return 0;
  core.sql.exec('INSERT INTO gmsgs(thread,cx,dir,text,sender,at,state,err,att) VALUES(?,?,?,?,?,?,?,?,?)', t.id, clip(m.cx, 60), out ? 'out' : 'in', text, clip(sender, 20), at, 'ok', '', att.length ? JSON.stringify(att) : '');
  const id = core.one('SELECT MAX(id) n FROM gmsgs').n, upd = at >= (t.last_at || 0);
  core.sql.exec('UPDATE gthreads SET last_at=?, last_text=?, unread=unread+? WHERE id=?', upd ? at : t.last_at, upd ? short(text || 'Attachment', 140) : t.last_text, sender === 'guest' ? 1 : 0, t.id);
  if (sender === 'guest') AL.onGuestMsg(core, t, at);   // phone notification (hotel-alerts.js)
  return id;
}
export function purge(core, at) {
  const cut = (at || now()) - KEEP_MS;
  core.sql.exec('DELETE FROM gmsgs WHERE thread IN (SELECT id FROM gthreads WHERE last_at>0 AND last_at<?)', cut); core.sql.exec('DELETE FROM gthreads WHERE last_at>0 AND last_at<?', cut);
  core.sql.exec('DELETE FROM gmsgs WHERE thread IN (SELECT id FROM gthreads WHERE res IS NOT NULL AND res NOT IN (SELECT id FROM res))'); core.sql.exec('DELETE FROM gthreads WHERE res IS NOT NULL AND res NOT IN (SELECT id FROM res)');
}

/* ---------- in: a webhook "message" event, and a light catch-up read ---------- */
const attrs = x => (x && x.attributes) || x || {};
async function threadInfo(core, deps, cxId, booking) {
  let info = { booking: booking || '', provider: '', title: '' };
  try { const r = await deps.client.get('/message_threads/' + encodeURIComponent(cxId)), a = attrs(r.data), b = r.data && r.data.relationships && r.data.relationships.booking && r.data.relationships.booking.data; info = { booking: (b && b.id) || booking || '', provider: a.provider || '', title: a.title || '' }; } catch (e) { /* the message is kept even when the thread cannot be read now */ }
  return info;
}
export async function messageIn(core, deps, p) {
  const k = core.kv('channex', null) || {}; p = p || {};
  if (!k.on || !k.msgOn) return { ok: true, skipped: 'off' };
  if (p.property_id && k.propertyId && p.property_id !== k.propertyId) return { ok: true, skipped: 'other property' };
  const tid = clip(p.message_thread_id, 60); if (!tid) return { ok: true, skipped: 'no thread' };
  let t = core.one('SELECT * FROM gthreads WHERE cx=?', tid);
  if (!t) t = threadFor(core, tid, await threadInfo(core, deps, tid, p.booking_id)); else if (!t.res && p.booking_id) t = threadFor(core, tid, { booking: p.booking_id });
  const id = addMsg(core, t, { cx: p.id || p.ota_message_id, text: p.message, sender: p.sender, attachments: p.attachments }, deps.base);
  if (id && String(p.sender || 'guest').toLowerCase() === 'guest') { const t2 = core.one('SELECT * FROM gthreads WHERE id=?', t.id); core.note('bookings', 'Guest message', 'gm:' + t.id, clip(t2.guest, 40) + ' (' + t2.provider + '): ' + short(core.one('SELECT text FROM gmsgs WHERE id=?', id).text, 120)); }
  return { ok: true, thread: t.id, stored: !!id };
}
// Read the newest threads of this property and add what the webhook missed (at most 10 threads a time).
export async function catchup(core, deps) {
  const k = core.kv('channex', null) || {}; if (!k.on || !k.msgOn || !k.propertyId || !deps.client) return { checked: 0, added: 0 };
  let checked = 0, added = 0; const r = await deps.client.get('/message_threads?filter[property_id]=' + k.propertyId + '&pagination[limit]=20&order[inserted_at]=desc'), list = Array.isArray(r.data) ? r.data : [];
  for (const it of list) {
    const a = attrs(it), lm = a.last_message_received_at ? Date.parse(a.last_message_received_at) : 0, have = core.one('SELECT * FROM gthreads WHERE cx=?', String(it.id));
    if (have && lm && lm <= have.last_at) continue; if (checked >= 10) break; checked++;
    const b = it.relationships && it.relationships.booking && it.relationships.booking.data, t = have || threadFor(core, String(it.id), { booking: b && b.id, provider: a.provider, title: a.title });
    const mr = await deps.client.get('/message_threads/' + encodeURIComponent(it.id) + '/messages?pagination[limit]=20'), msgs = (Array.isArray(mr.data) ? mr.data : []).slice().reverse();
    for (const m of msgs) { const x = attrs(m); const id = addMsg(core, core.one('SELECT * FROM gthreads WHERE id=?', t.id), { cx: String(m.id || ''), text: x.message, sender: x.sender, at: x.inserted_at ? Date.parse(x.inserted_at) : 0, attachments: x.attachments }, deps.base); if (id) { added++; if (String(x.sender || 'guest').toLowerCase() === 'guest') { const t2 = core.one('SELECT * FROM gthreads WHERE id=?', t.id); core.note('bookings', 'Guest message', 'gm:' + t.id, clip(t2.guest, 40) + ' (' + t2.provider + '): ' + short(x.message, 120)); } } }
  }
  return { checked, added };
}

/* ---------- out: a staff reply ---------- */
export async function sendReply(core, deps, msgId) {
  const m = core.one('SELECT * FROM gmsgs WHERE id=?', msgId), done = (state, e, cx) => { core.sql.exec('UPDATE gmsgs SET state=?, err=?, cx=COALESCE(NULLIF(?,\'\'), cx) WHERE id=?', state, clip(e, 200), cx || '', msgId); return { gm: { id: msgId, state, error: clip(e, 200) } }; };
  if (!m) return { gm: { id: msgId, state: 'error', error: 'That message was not found.' } };
  if (!deps || !deps.client) return done('error', 'Channex is not set up yet.');
  const t = core.one('SELECT * FROM gthreads WHERE id=?', m.thread);
  try { const r = await deps.client.post('/message_threads/' + encodeURIComponent(t.cx) + '/messages', { message: { message: m.text } }); const id = r.data && (r.data.id || (r.data.attributes || {}).id); return done('sent', '', id ? String(id) : ''); }
  catch (e) { return done('error', deps.client.scrub ? deps.client.scrub(e.message || e) : e.message); }
}

/* ---------- the screens' numbers and actions ---------- */
export function counts(core, me) {
  if (!seeAll(me)) return null; const k = core.kv('channex', null) || {}; if (!k.on || !k.msgOn) return { on: false, unread: 0, byRes: {} };
  const byRes = {}; for (const r of core.rows('SELECT res, id, (SELECT COUNT(*) FROM gmsgs WHERE thread=gthreads.id) n FROM gthreads WHERE res IS NOT NULL ORDER BY last_at DESC LIMIT 300')) byRes[r.res] = { thread: r.id, n: r.n };
  return { on: true, unread: core.one('SELECT COALESCE(SUM(unread),0) n FROM gthreads').n, byRes };
}
const threadView = t => ({ id: t.id, guest: t.guest, provider: t.provider, res: t.res || 0, arrive: t.arrive, depart: t.depart, last: t.last_text, lastAt: t.last_at, unread: t.unread });
export function op(core, name, a, me) {
  if (!seeAll(me)) throw err(403, 'Housekeeping logins cannot open guest messages.');
  const k = core.kv('channex', null) || {}, on = !!(k.on && k.msgOn), ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });
  if (name === 'gmList') {
    const list = on ? core.rows('SELECT * FROM gthreads ORDER BY last_at DESC, id DESC LIMIT 200').map(threadView) : [];
    return ok({ on, channex: !!k.on, threads: list, counts: counts(core, me) });
  }
  if (!on) throw err(400, 'Guest messages are not turned on for this hotel.');
  const t = core.one('SELECT * FROM gthreads WHERE id=?', Number(a.id) || 0); if (!t) throw err(404, 'That conversation was not found.');
  if (name === 'gmOpen') {
    core.sql.exec('UPDATE gthreads SET unread=0 WHERE id=?', t.id);
    const msgs = core.rows('SELECT id, dir, text, sender, at, state, err, att FROM gmsgs WHERE thread=? ORDER BY at, id LIMIT 500', t.id).map(m => ({ id: m.id, dir: m.dir, text: m.text, sender: m.sender, at: m.at, state: m.state, error: m.err, att: m.att ? JSON.parse(m.att) : [] }));
    const r = t.res ? core.one('SELECT data FROM res WHERE id=?', t.res) : null, rr = r ? JSON.parse(r.data) : null;
    return ok({ thread: { ...threadView(t), unread: 0, conf: rr ? rr.conf : '', room: rr ? rr.room || '' : '' }, msgs, counts: counts(core, me) });
  }
  if (name === 'gmReply') {
    let id = Number(a.msgId) || 0, m = id ? core.one('SELECT * FROM gmsgs WHERE id=? AND thread=? AND dir=\'out\' AND state=\'error\'', id, t.id) : null;
    if (id && !m) throw err(404, 'That message cannot be sent again.');
    if (!m) {
      const text = clip(a.text, 1500); if (!text) throw err(400, 'Type your answer first.');
      if (hasCard(text)) throw err(400, 'That looks like a card number. Do not send card numbers here.');
      core.sql.exec('INSERT INTO gmsgs(thread,cx,dir,text,sender,at,state,err,att) VALUES(?,?,?,?,?,?,?,?,?)', t.id, '', 'out', text, clip(me.name || me.username, 40), now(), 'sending', '', '');
      id = core.one('SELECT MAX(id) n FROM gmsgs').n; core.sql.exec('UPDATE gthreads SET last_at=?, last_text=? WHERE id=?', now(), short('You: ' + text, 140), t.id);
    } else core.sql.exec("UPDATE gmsgs SET state='sending', err='' WHERE id=?", id);
    core.log(me.username, 'guest message reply sent to ' + clip(t.guest, 40));
    return { ...ok({ msgId: id }), task: { kind: 'channex', act: 'reply', msgId: id } };
  }
  throw err(400, 'Unknown action.');
}
