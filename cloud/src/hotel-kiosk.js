// Hotel Desk: tablet check-in kiosk. A tablet at the front desk runs the Hotel Desk app in "Kiosk" mode. The guest finds their own reservation,
// scans the back of their license, signs, pays the deposit on the card terminal and waits. Nothing is checked in until STAFF tap Approve.
//
// Two doors, kept apart on purpose:
//   the kiosk (public, /pub/kiosk, no cookie): a secret kiosk token that a signed-in staff member makes with "Start kiosk" (hash kept here, 12 hours,
//     revocable). It can only do the guest steps below, for ONE reservation found by last name + (confirmation number or arrival date), arrivals
//     today or tomorrow only. It never lists guests, never shows another guest's name, and wrong guesses are rate limited.
//   the desk (signed in): the waiting list, Approve (the normal check-in with its normal rules), Decline, settings, start / end kiosk.
// Money: the amount of the card payment is worked out HERE (the hotel's deposit rule minus what is already paid). The guest page sends no amount.
// The terminal's answer reaches the server through the signed-in desk session (the existing cardResult), never through the kiosk token, so a leaked
// kiosk token cannot post a payment.
// Pictures and the scan wait in table kioskci until staff approve; Decline erases them. After Approve the signature and ID photo are stored exactly
// like the online pre-check-in ones (table pcfiles, the hotel's ID-photo rules in Setup > Privacy and Data apply).
import { sellRank, isOnlineRes } from './hotel-ari.js';
import * as nc from 'node:crypto';
import { addDays } from './hotel-ari.js';
import * as RU from './hotel-rules.js';
import * as RW from './hotel-rulesrun.js';
import * as CARD from './hotel-card.js';
import { picture, putFile, pcFile, ID_MAX, SIG_MAX, ID_VIEW_ROLES } from './hotel-precheck.js';

const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const sha = s => nc.createHash('sha256').update(s).digest('hex');
function err(code, msg, extra) { const e = new Error(msg); e.code = code; if (extra) e.extra = extra; return e; }
const norm = s => String(s == null ? '' : s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

export const TABLE = 'CREATE TABLE IF NOT EXISTS kioskci(id TEXT PRIMARY KEY, res INTEGER NOT NULL, status TEXT NOT NULL, at INTEGER, upd INTEGER, sess TEXT, bdate TEXT, data TEXT NOT NULL, sig TEXT, idp TEXT)';
export const SESSION_MS = 12 * 3600e3;        // a kiosk token works for 12 hours (the desk starts the kiosk again each morning)
export const GUEST_MS = 30 * 60e3;            // a guest who started and walked away: the half-done entry is erased after 30 minutes
export const KEEP_WAITING_MS = 48 * 3600e3;   // a finished entry nobody approved or declined is erased after two days
export const IDLE_SEC = 120;                  // the kiosk page clears itself after 2 minutes without a touch
const DEFAULTS = { on: false, scan: 'ask', photo: 'off', pay: 'ask', showRoom: false, term: '' };
const CHOICE = ['off', 'ask', 'required'];
const GUEST_ERR = 'We could not find that reservation. Please check the spelling, or see the front desk.';
const SEE_DESK = 'Please see the front desk.';
const OPS = ['kioskStart', 'kioskEnd', 'kioskStopAll', 'kioskSet', 'kioskApprove', 'kioskDecline'];
export const isOp = op => OPS.includes(op);
export const isGet = p => p === '/kiosk/info' || p === '/kiosk/list' || p === '/kiosk/pic';

/* ---------- settings and sessions ---------- */
export const settings = core => { const k = core.kv('kiosk', null) || {}; return { on: k.on === true, scan: CHOICE.includes(k.scan) ? k.scan : DEFAULTS.scan, photo: CHOICE.includes(k.photo) ? k.photo : DEFAULTS.photo, pay: CHOICE.includes(k.pay) ? k.pay : DEFAULTS.pay, showRoom: k.showRoom === true, term: clip(k.term, 20) }; };
const sessions = core => (core.kv('kiosksess', null) || []).filter(s => s && s.exp > now());
const setSessions = (core, l) => core.setKv('kiosksess', l.slice(-6));
const hasManagerPin = core => Object.values(core.kv('pins', {})).some(x => x && ['owner', 'manager'].includes(x.role));
function sessionOf(core, token) {   // the kiosk token -> its session, or a plain refusal (the same words for a wrong, ended or expired token)
  const t = String(token || ''); if (!/^k[a-f0-9]{48}$/.test(t)) throw err(401, SEE_DESK);
  const h = sha('kiosk:' + t), s = sessions(core).find(x => x.hash === h); if (!s) throw err(401, SEE_DESK); return s;
}
const meOf = s => ({ username: s.by, name: s.by, email: s.email || '', role: s.role === 'night' ? 'night' : s.role === 'manager' || s.role === 'owner' ? s.role : 'desk' });   // payments taken at the kiosk are booked under the person who started it

/* ---------- limits (kept in memory, like the pre-check-in ones; a restart forgets them) ---------- */
function limited(core, key, max, ms) { core._rl = core._rl || {}; const t = now(), a = (core._rl[key] = (core._rl[key] || []).filter(x => x > t - ms)); if (a.length >= max) return true; a.push(t); if (Object.keys(core._rl).length > 4000) core._rl = {}; return false; }
const blocked = (core, key, max, ms) => { const t = now(); return ((core._rl || {})[key] || []).filter(x => x > t - ms).length >= max; };   // looks only, does not count
const tooMany = () => err(429, SEE_DESK);

/* ---------- small helpers ---------- */
const row = (core, id) => core.one('SELECT * FROM kioskci WHERE id=?', clip(id, 24));
const dataOf = r => { try { return JSON.parse(r.data); } catch (e) { return {}; } };
const save = (core, r, d) => core.sql.exec('UPDATE kioskci SET data=?, upd=? WHERE id=?', JSON.stringify(d), now(), r.id);
const typeName = (c, r) => (c.types.find(t => t.code === r.type) || {}).name || r.type;
const nightsOf = r => Math.max(1, Math.round((Date.parse(r.depart) - Date.parse(r.arrive)) / 864e5));
// What the hotel's own deposit rule says is still due (the same numbers the desk's check-in rule uses).
export function dueOf(core, c, r) { const dd = r.depositDue != null ? r.depositDue : RW.depositDue(core, c, r); return Math.max(0, (dd || 0) - Math.max(0, RW.paidSoFar(core, r))); }
const termOf = (core, S) => { const l = (core.kv('card', null) || {}).terminals || []; return l.find(t => t.id === S.term) || l[0] || null; };
export function purge(core) {
  const t = now();
  core.sql.exec("DELETE FROM kioskci WHERE status='started' AND upd<?", t - GUEST_MS);
  core.sql.exec("UPDATE kioskci SET status='expired', sig=NULL, idp=NULL, data='{}' WHERE status='waiting' AND upd<?", t - KEEP_WAITING_MS);
  core.sql.exec("DELETE FROM kioskci WHERE status IN ('approved','declined','expired') AND upd<?", t - 14 * 864e5);
}
const dateOfKey = (k, bdate) => {   // "2026-12-20", "12/20/2026", "12/20", "12-20-26" -> "2026-12-20", else ''
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k); if (m) return k;
  m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(k); if (!m) return '';
  const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : bdate.slice(0, 4), d = y + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0');
  return Number.isFinite(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d ? d : '';
};

/* ---------- the kiosk door (public) ---------- */
// POST /pub/kiosk  { token, act, ... }.  Every answer is for the guest standing at the tablet: plain words, nothing about other guests.
export function publicKiosk(core, c, req) {
  const b = req.body || {}, ip = req.ip || ''; if (req.method !== 'POST') throw err(404, 'Not found.');
  if (limited(core, 'kany:' + ip, 400, 10 * 6e4)) throw tooMany();
  purge(core); const s = sessionOf(core, b.token), S = settings(core);
  if (!S.on) throw err(403, 'The kiosk is turned off. ' + SEE_DESK);
  const act = clip(b.act, 12);
  if (act === 'hello') return { status: 200, json: { ok: true, name: c.name, idleSec: IDLE_SEC, today: c.bdate, steps: { scan: S.scan, photo: S.photo, pay: S.pay } } };
  if (act === 'find') return find(core, c, S, s, b, ip);
  const r = row(core, b.sid); if (!r || r.sess !== s.id) throw err(404, 'This check-in has timed out. Please start again.');
  const d = dataOf(r), res = core.getRes(r.res);
  if (act === 'status') return { status: 200, json: { ok: true, ...stateOf(core, c, S, r, d, res) } };
  if (r.status !== 'started') throw err(409, r.status === 'waiting' ? 'Your check-in is already waiting for the front desk.' : SEE_DESK);
  if (res.status !== 'reserved') throw err(409, SEE_DESK);
  if (act === 'scan') return scan(core, c, r, d, res, b);
  if (act === 'photo') { if (S.photo === 'off') throw err(400, 'No ID photo is needed.'); const p = picture(b.image, ID_MAX, 'ID photo'); core.sql.exec('UPDATE kioskci SET idp=?, upd=? WHERE id=?', 'data:' + p.mime + ';base64,' + p.data, now(), r.id); return { status: 200, json: { ok: true } }; }
  if (act === 'sign') {
    if (!b.agree) throw err(400, 'Please tick the box to accept the hotel policies.');
    const p = picture(b.signature, SIG_MAX, 'signature'); if (p.mime !== 'image/png' || p.bytes < 400) throw err(400, 'Please sign in the box.');
    d.agreedAt = now(); save(core, r, d); core.sql.exec('UPDATE kioskci SET sig=? WHERE id=?', 'data:image/png;base64,' + p.data, r.id); return { status: 200, json: { ok: true } };
  }
  if (act === 'paystart') return payStart(core, c, S, s, r, d, res);
  if (act === 'paystatus') return { status: 200, json: { ok: true, ...payView(core, d) } };
  if (act === 'paycancel') return payCancel(core, c, s, r, d);
  if (act === 'finish') return finish(core, c, S, r, d, res);
  if (act === 'cancel') { core.sql.exec('DELETE FROM kioskci WHERE id=?', r.id); return { status: 200, json: { ok: true } }; }   // the guest backs out: nothing is kept
  throw err(404, 'Not found.');
}

function find(core, c, S, s, b, ip) {
  if (blocked(core, 'kbad:' + s.id, 8, 10 * 6e4) || blocked(core, 'kbadip:' + ip, 20, 15 * 6e4) || blocked(core, 'kbadall', 60, 60 * 6e4)) throw tooMany();
  const last = norm(clip(b.last, 60)), k = clip(b.key, 30).toLowerCase(), digits = k.replace(/[^0-9a-z]/g, '');
  const fail = () => { limited(core, 'kbad:' + s.id, 8, 10 * 6e4); limited(core, 'kbadip:' + ip, 20, 15 * 6e4); limited(core, 'kbadall', 60, 60 * 6e4); throw err(404, GUEST_ERR); };   // wrong guesses are counted; right ones are not
  if (last.length < 2 || k.length < 4) return fail();
  const d0 = c.bdate, d1 = addDays(c.bdate, 1), date = /[/.-]/.test(k) ? dateOfKey(k, c.bdate) : '';
  const hits = core.rows("SELECT data FROM res WHERE status='reserved' AND arrive IN (?,?)", d0, d1).map(x => JSON.parse(x.data)).filter(r => !r.erased && !r.dayUse && norm(r.last) === last
    && (date ? r.arrive === date : (/^\d+$/.test(digits) && String(r.conf) === digits) || (r.otaRes && norm(r.otaRes) === digits)));
  if (hits.length !== 1) return fail();   // none, or more than one: the same answer, so nobody learns how many guests share a name
  const r = hits[0], mine = core.one("SELECT id, status FROM kioskci WHERE res=? AND status IN ('started','waiting') ORDER BY at DESC", r.id);
  if (mine && mine.status === 'waiting') return { status: 200, json: { ok: true, waiting: true, first: clip(r.first, 40), message: 'Your check-in is already with the front desk. ' + SEE_DESK } };
  if (mine) { core.sql.exec('DELETE FROM kioskci WHERE id=?', mine.id); }
  const id = nc.randomBytes(12).toString('hex'), t = now(); core.sql.exec("INSERT INTO kioskci(id,res,status,at,upd,sess,bdate,data) VALUES(?,?,'started',?,?,?,?,?)", id, r.id, t, t, s.id, c.bdate, '{}');
  const due = S.pay === 'off' ? 0 : dueOf(core, c, r), term = termOf(core, S);
  return { status: 200, json: { ok: true, sid: id, first: clip(r.first, 40), last: clip(r.last, 40), arrive: r.arrive, depart: r.depart, nights: nightsOf(r), typeName: typeName(c, r), adults: r.adults || 1, today: c.bdate,
    steps: { scan: S.scan, photo: S.photo, pay: due > 0 && term ? S.pay : 'off' }, due: term ? due : 0, policies: core.policyText(c), regText: clip(c.regText, 4000), checkin: c.checkinTime } };
}

function scan(core, c, r, d, res, b) {
  const g = b.scan && typeof b.scan === 'object' ? b.scan : {}, z = { first: clip(g.first, 60), last: clip(g.last, 60), addr1: clip(g.addr1, 100), city: clip(g.city, 60), state: clip(g.state, 4).toUpperCase(), zip: clip(g.zip, 12), guestId: clip(g.guestId, 40), dob: /^\d{4}-\d{2}-\d{2}$/.test(String(g.dob || '')) ? g.dob : '', expires: /^\d{4}-\d{2}-\d{2}$/.test(String(g.expires || '')) ? g.expires : '', idType: g.idType === 'ID card' ? 'ID card' : 'Driver license' };
  if (!z.last) throw err(400, 'That did not read as an ID barcode. Scan the large barcode on the back of the card.');
  const warn = [];   // for the desk only: the guest is never told what did not match (and is never blocked)
  if (norm(z.last) !== norm(res.last)) warn.push('Last name on the ID (' + z.last + ') is not the reservation\'s (' + res.last + ').');
  if (z.first && res.first && !(norm(z.first).startsWith(norm(res.first).slice(0, 3)) || norm(res.first).startsWith(norm(z.first).slice(0, 3)))) warn.push('First name on the ID (' + z.first + ') is not the reservation\'s (' + res.first + ').');
  if (z.dob && res.dob && z.dob !== res.dob) warn.push('Date of birth on the ID is not the one on the reservation.');
  if (z.expires && z.expires < c.bdate) warn.push('The ID expired on ' + z.expires + '.');
  d.scan = z; d.warn = warn; save(core, r, d); return { status: 200, json: { ok: true } };
}

// The card payment. The amount comes from dueOf() only. A second tap on the same try gives the same payment back (the card record is the idempotency key).
function payStart(core, c, S, s, r, d, res) {
  if (S.pay === 'off') throw err(400, 'No payment is needed here. ' + SEE_DESK);
  const cur = d.ecr && core.one('SELECT * FROM cardtx WHERE ecr=?', d.ecr);
  if (cur && ['waiting', 'approved', 'partial'].includes(cur.status)) return { status: 200, json: { ok: true, ...payView(core, d), send: undefined, again: true } };
  const term = termOf(core, S), due = dueOf(core, c, res); if (!term) throw err(409, 'The card terminal is not set up. ' + SEE_DESK); if (!(due > 0)) throw err(400, 'Nothing is due right now.');
  d.payTry = (d.payTry || 0) + 1; const key = ('kiosk' + r.id + '-' + d.payTry).slice(0, 40);
  let x; try { x = CARD.op(core, 'cardStart', { kind: 'sale', res: res.id, amount: due, via: 'app', term: term.id, key }, meOf(s), c, { boss: false }); }
  catch (e) { d.payErr = clip(e.message, 200); save(core, r, d); throw err(409, 'The card terminal is not ready. ' + SEE_DESK); }
  d.ecr = x.json.tx.ecr; d.payAmount = due; delete d.payErr; save(core, r, d);
  return { status: 200, json: { ok: true, ...payView(core, d), send: x.json.send } };   // `send` is what the Android app gives the terminal: the amount in it is the server's
}
function payCancel(core, c, s, r, d) {
  const tx = d.ecr && core.one('SELECT * FROM cardtx WHERE ecr=?', d.ecr); if (!tx || tx.status !== 'waiting') return { status: 200, json: { ok: true, ...payView(core, d) } };
  const x = CARD.op(core, 'cardCancel', { ecr: tx.ecr }, meOf(s), c, { boss: false }); return { status: 200, json: { ok: true, ...payView(core, d), send: x.json.send } };
}
const GUEST_PAY = { waiting: 'Follow the card terminal.', approved: 'Thank you, your payment went through.', partial: 'Only part of the payment went through. ' + SEE_DESK, declined: 'The card was declined. You can try another card, or ' + SEE_DESK.toLowerCase(), cancelled: 'The payment was cancelled.', error: 'The payment could not be taken. ' + SEE_DESK, unknown: 'We could not confirm the payment. Please do not pay again. ' + SEE_DESK };
function payView(core, d) {
  const tx = d.ecr && core.one('SELECT status, amount, approved FROM cardtx WHERE ecr=?', d.ecr); if (!tx) return { pay: 'none', amount: 0, message: '', ecr: '' };
  return { pay: tx.status, amount: tx.amount, approved: tx.approved || 0, message: GUEST_PAY[tx.status] || SEE_DESK, ecr: d.ecr };
}

function finish(core, c, S, r, d, res) {
  const need = [], tx = d.ecr && core.one('SELECT status, approved FROM cardtx WHERE ecr=?', d.ecr), due = S.pay === 'off' ? 0 : dueOf(core, c, res);
  if (tx && tx.status === 'waiting') throw err(409, 'Please finish the payment on the card terminal first.');
  if (!r.sig) need.push('sign the registration card');
  if (S.scan === 'required' && !d.scan) need.push('scan the back of your ID');
  if (S.photo === 'required' && !r.idp) need.push('take a photo of your ID');
  if (S.pay === 'required' && due > 0 && termOf(core, S) && !(tx && tx.status === 'approved')) need.push('pay on the card terminal');
  if (need.length) throw err(400, 'Please ' + need.join(', and ') + '.');
  d.finishedAt = now(); core.sql.exec("UPDATE kioskci SET status='waiting', upd=?, data=? WHERE id=?", now(), JSON.stringify(d), r.id);
  core.log('Kiosk', 'check-in waiting for ' + res.conf); core.note('alerts', 'Kiosk', 'res:' + res.id, 'Kiosk check-in waiting: ' + clip(res.last, 40) + (res.first ? ', ' + clip(res.first, 30) : '') + ' (' + res.conf + ').');
  return { status: 200, json: { ok: true, message: 'Thank you. The front desk will hand you your key.' } };
}
function stateOf(core, c, S, r, d, res) {
  if (r.status === 'approved') return { state: 'approved', message: 'You are checked in. Enjoy your stay!', room: S.showRoom ? (d.room || res.room || '') : '' };
  if (r.status === 'declined') return { state: 'declined', message: SEE_DESK };
  if (r.status === 'waiting') return { state: 'waiting', message: 'Thank you. The front desk will hand you your key.' };
  return { state: r.status === 'started' ? 'started' : 'gone', message: r.status === 'started' ? '' : SEE_DESK };
}

/* ---------- the desk side ---------- */
const canUse = me => !!me && (me.master || !['hk', 'hks'].includes(me.role));
const boss = me => !!me && (me.master || ['owner', 'manager'].includes(me.role));
export function op(core, name, a, me, c) {
  if (!isOp(name)) return null;
  if (!canUse(me)) throw err(403, 'Housekeeping logins can only use the housekeeping screen.');
  const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } }), mgr = () => { if (!boss(me)) throw err(403, 'Only the owner or a manager can do that.'); };
  if (name === 'kioskSet') {
    mgr(); const o = a.settings || {}, S = settings(core), n = { ...S };
    for (const k of ['scan', 'photo', 'pay']) if (k in o) { if (!CHOICE.includes(o[k])) throw err(400, 'Pick off, ask or required for "' + k + '".'); n[k] = o[k]; }
    if ('scan' in o && o.scan === 'off' && S.scan !== 'off') n.scan = 'off';
    if ('on' in o) n.on = !!o.on; if ('showRoom' in o) n.showRoom = !!o.showRoom;
    if ('term' in o) { const t = clip(o.term, 20); if (t && !((core.kv('card', null) || {}).terminals || []).some(x => x.id === t)) throw err(400, 'That card terminal is not set up.'); n.term = t; }
    core.setKv('kiosk', n); if (!n.on) setSessions(core, []);   // turning it off stops every tablet
    core.log(me.username, 'kiosk settings changed: ' + JSON.stringify(n)); return ok({ settings: n });
  }
  if (name === 'kioskStart') {
    const S = settings(core); if (!S.on) throw err(400, 'The kiosk is turned off. A manager turns it on in the Kiosk window (Manage menu).');
    if (!hasManagerPin(core)) throw err(400, 'Set a manager PIN first (Setup > Cashier Security). The PIN is what lets staff leave the kiosk.');
    const token = 'k' + nc.randomBytes(24).toString('hex'), id = nc.randomBytes(6).toString('hex'), l = sessions(core);
    l.push({ id, hash: sha('kiosk:' + token), by: me.username, email: me.email || '', role: me.role || 'desk', at: now(), exp: now() + SESSION_MS }); setSessions(core, l);
    core.log(me.username, 'kiosk started'); return ok({ token, slug: core.hotelSlug || '', name: c.name, idleSec: IDLE_SEC, settings: S, expires: now() + SESSION_MS });
  }
  if (name === 'kioskEnd') {   // leaving the kiosk needs a manager PIN (typed by anyone: a wrong PIN counts against the person at the tablet)
    const m = RU.managerPin(core, c, me, clip(a.pin, 20)); if (!m) throw err(403, 'Type a manager PIN to leave the kiosk.', { need: { pin: true } });
    const h = /^k[a-f0-9]{48}$/.test(String(a.token || '')) ? sha('kiosk:' + a.token) : '', l = sessions(core); setSessions(core, h ? l.filter(x => x.hash !== h) : l.filter(x => x.by !== me.username));
    core.sql.exec("DELETE FROM kioskci WHERE status='started'"); core.log(me.username, 'kiosk ended (PIN of ' + m.name + ')'); return ok();
  }
  if (name === 'kioskStopAll') { mgr(); setSessions(core, []); core.sql.exec("DELETE FROM kioskci WHERE status='started'"); core.log(me.username, 'every kiosk stopped'); return ok(); }
  if (name === 'kioskDecline') {
    const r = row(core, a.id); if (!r || r.status !== 'waiting') throw err(404, 'That kiosk check-in is not waiting any more.');
    const d = dataOf(r), why = clip(a.why, 200); core.sql.exec("UPDATE kioskci SET status='declined', sig=NULL, idp=NULL, upd=?, data=? WHERE id=?", now(), JSON.stringify({ declinedBy: me.username, why, ecr: d.ecr, payAmount: d.payAmount }), r.id);   // the scan, signature and ID photo are erased
    const res = core.getRes(r.res); res.history.push({ at: now(), by: me.username, what: 'Kiosk check-in declined' + (why ? ': ' + why : '') + (d.ecr ? ' (a card payment was taken at the kiosk: void or refund it from the folio if needed)' : '') }); res.history = res.history.slice(-60); core.putRes(res);
    core.log(me.username, 'kiosk check-in declined ' + res.conf); return ok({ paid: !!d.ecr });
  }
  if (name === 'kioskApprove') return approve(core, a, me, c);
  return null;
}

function approve(core, a, me, c) {
  const r = row(core, a.id); if (!r || r.status !== 'waiting') throw err(404, 'That kiosk check-in is not waiting any more.');
  const d = dataOf(r); let res = core.getRes(r.res); if (res.status !== 'reserved') throw err(409, 'This reservation is ' + res.status + ', so it cannot be checked in.');
  if (!d.applied) {   // once: what the guest gave goes onto the stay, the same way the online pre-check-in does it
    const z = d.scan || {}, bits = [];
    if (r.sig) { putFile(core, res.id, 'sig', picture(r.sig, SIG_MAX, 'signature')); res.signed = true; res.policyAccepted = { at: d.agreedAt || now() }; res.pc = { ...(res.pc || {}), sig: true, sigAt: now() }; bits.push('signed the registration card'); }
    if (r.idp) { putFile(core, res.id, 'id', picture(r.idp, ID_MAX, 'ID photo')); res.pc = { ...(res.pc || {}), idPhoto: true, idAt: now() }; bits.push('ID photo'); }
    if (d.scan) {   // fill what is empty; names are never overwritten (a difference was shown to staff as a warning)
      for (const k of ['addr1', 'city', 'state', 'zip', 'guestId']) if (z[k] && !res[k]) res[k] = z[k];
      if (z.dob && !res.dob && RU.dobOk(z.dob, c.bdate)) res.dob = z.dob; bits.push('ID scanned');
    }
    res.history.push({ at: now(), by: 'Kiosk', what: 'Guest used the kiosk: ' + (bits.join(', ') || 'no extras') + (d.ecr ? ', paid on the card terminal' : '') + (d.warn && d.warn.length ? '. Check: ' + d.warn.join(' ') : '') });
    res.history = res.history.slice(-60); core.putRes(res); d.applied = true; save(core, r, d); res = core.getRes(res.id);
  }
  if (a.room && a.room !== res.room) { core.resSave({ id: res.id, room: clip(a.room, 10), otaOk: a.otaOk }, me, c); res = core.getRes(res.id); }
  core.checkIn(res, me, c, { ...a, ok: a.ok, pin: a.pin, mpin: a.mpin, why: a.why });   // the normal check-in rules: room, ready room, deposit, security hold... they may ask the desk first, like any check-in
  core.sql.exec("UPDATE kioskci SET status='approved', sig=NULL, idp=NULL, upd=?, data=? WHERE id=?", now(), JSON.stringify({ approvedBy: me.username, room: res.room, ecr: d.ecr, payAmount: d.payAmount }), r.id);
  core.log(me.username, 'kiosk check-in approved ' + res.conf + ' room ' + res.room); return { status: 200, json: { ok: true, room: res.room } };
}

/* ---------- reads for the desk ---------- */
export function get(core, p, req, me, c) {
  if (!canUse(me)) throw err(403, 'Housekeeping logins can only use the housekeeping screen.');
  purge(core); const S = settings(core), q = req.query || {};
  if (p === '/kiosk/info') return { status: 200, json: { ok: true, settings: S, waiting: core.one("SELECT COUNT(*) n FROM kioskci WHERE status='waiting'").n, tablets: boss(me) ? sessions(core).map(s => ({ by: s.by, since: s.at })) : undefined, pin: hasManagerPin(core), terminals: ((core.kv('card', null) || {}).terminals || []).map(t => ({ id: t.id, name: t.name })), canEdit: boss(me) } };
  if (p === '/kiosk/pic') {   // the signature, or the ID photo, of a waiting entry. An ID photo can only be looked at by the people who may look at any ID photo.
    const r = row(core, q.id); if (!r || r.status !== 'waiting') throw err(404, 'There is no picture to show.'); const kind = q.kind === 'id' ? 'id' : 'sig';
    if (kind === 'id' && !(me.master || ID_VIEW_ROLES.includes(me.role))) throw err(403, 'Only the front desk, night auditor, manager or owner can look at an ID photo.');
    const v = kind === 'id' ? r.idp : r.sig; if (!v) throw err(404, 'There is no picture to show.');
    if (kind === 'id') { const res = core.getRes(r.res); res.history.push({ at: now(), by: me.username, what: 'Looked at the ID photo (kiosk)' }); res.history = res.history.slice(-60); core.putRes(res); core.log(me.username, 'looked at the ID photo of ' + res.conf); }
    return { status: 200, json: { dataUrl: v } };
  }
  const list = core.rows("SELECT * FROM kioskci WHERE status='waiting' ORDER BY upd").map(r => {
    const d = dataOf(r), res = core.getRes(r.res), tx = d.ecr ? core.one('SELECT status, amount, approved, brand, last4, auth FROM cardtx WHERE ecr=?', d.ecr) : null;
    const rooms = res.room ? [] : c.rooms.filter(x => x.type === res.type && !core.roomProblem(c, x.no, c.bdate, res.depart, res.id) && !core.activeRes().some(y => y.status === 'inhouse' && y.room === x.no) && ((core.roomState()[x.no] || {}).cond || 'C') !== 'D').sort((a, b) => sellRank(a, isOnlineRes(res)) - sellRank(b, isOnlineRes(res))).map(x => x.no).slice(0, 40);
    return { id: r.id, at: r.upd, res: { id: res.id, conf: res.conf, first: res.first || '', last: res.last || '', arrive: res.arrive, depart: res.depart, nights: nightsOf(res), type: typeName(c, res), room: res.room || '', adults: res.adults || 1, status: res.status },
      later: res.arrive > c.bdate, scan: d.scan ? { idType: d.scan.idType, name: [d.scan.first, d.scan.last].filter(Boolean).join(' '), state: d.scan.state, expires: d.scan.expires } : null, warn: d.warn || [], sig: !!r.sig, photo: !!r.idp,
      pay: tx ? { status: tx.status, amount: tx.amount, approved: tx.approved || 0, brand: tx.brand || '', last4: tx.last4 || '', auth: tx.auth || '' } : null, due: dueOf(core, c, res), rooms };
  });
  return { status: 200, json: { ok: true, settings: S, list } };
}
