// "Private hotel" (owner approved Dec 22 2026): the seller (the master login, also the site admin) cannot open a private
// hotel or see its guests or numbers, unless the hotel's own owner lets support in for 1 or 24 hours.
// This file holds what a support visitor may NOT do inside a private hotel, and the small rules that go with it.
// The full list of decisions, route by route, is in docs/hotel-private-locks.md. Keep both in step.
//
// (The other way in, "setup help" before a hotel goes live, is separate and far narrower: hotel-setupvisit.js.)
//
// Rule for anything new: it is refused for a support visitor until it is added to one of the ALLOW lists below.
// Allowed = front desk help inside the hotel. Refused = anything that outlives the visit (logins, links, addresses,
// pairing, settings for notifications or connections) or takes data away (downloads, exports, e-mails, secret links, AI).

function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);

export const NOT_IN_VISIT = 'This hotel is private. Support cannot do that here. Only the hotel\'s own owner can.';
export const AI_OFF = 'This hotel is private, so the AI is off. The owner can turn it on in Setup > Who can see my hotel.';
export const CHX_OFF = 'This hotel is private. Its owner has to allow Booking.com / Expedia first, in Setup > Who can see my hotel.';
export const NO_OWN_MAIL = 'This hotel is private, so e-mails with guests or figures are only sent from the hotel\'s own e-mail account. The owner can set it up in Setup > Who can see my hotel.';

// GET routes of one hotel that a support visitor may look at.
export const VISIT_GET = new Set([
  '/state', '/tapehist', '/folio', '/find', '/guest', '/member', '/members', '/company', '/group', '/report', '/rules', '/setlog', '/quote',
  '/hkstats', '/weather', '/budget', '/pcfile', '/ai/plan', '/import/info', '/guest/lookup', '/unifi', '/unifi/authlog', '/auditcheck',
  '/kiosk/list', '/kiosk/pic', '/card/info', '/card/tx', '/card/list', '/ari', '/ota', '/sell', '/conflicts', '/chlog', '/breqs', '/chbookings',
  '/voice/status', '/help/topics']);
// POST routes (besides /op): only the two screen counters.
export const VISIT_POST = new Set(['/repuse', '/ux', '/help/ask']);   // /help/ask: the written guide only, no AI, nothing recorded in a visit
// Operations (POST /op) a support visitor may run.
export const VISIT_OPS = new Set([
  // rooms, housekeeping, maintenance, lost and found, reminders
  'roomCond', 'hkSet', 'hkMark', 'hkDamageAdd', 'hkDamageList', 'hkDamageGet', 'woAdd', 'woDone', 'lfSave', 'remindAdd', 'remindDone', 'remindDel',
  // reservations and the folio
  'folioPrint', 'folioFuture', 'nightRateSet', 'resSave', 'walkIn', 'aiCheckIn', 'checkIn', 'dnrAdd', 'dnrRemove', 'undoCheckIn', 'checkOut', 'recheck', 'undoCheckOut',
  'cancel', 'reinstate', 'noShow', 'lineEdit', 'post', 'voidLine', 'voidFolio', 'history', 'recurAdd', 'recurRemove', 'optimize', 'blockAdd', 'blockAddMany', 'blockRemove',
  // members, companies, groups, shifts
  'memberSave', 'memberAdjust', 'memberLink', 'memberUnlink', 'companySave', 'arPay', 'groupSave', 'groupImport', 'shiftOpen', 'shiftPeek', 'shiftClose',
  // night audit (on screen; a report e-mail to a typed address is not here)
  'auditUndo', 'nightAudit', 'auditMailPreview', 'bdateCatchUp', 'postMissedNights', 'auditHistory', 'auditFolios',
  // setup of rooms and rates (new e-mail addresses are refused below)
  'configSave', 'sellSave', 'mediaSave', 'mediaDelete', 'ariBulk', 'roomSell', 'otaStop', 'otaPrice', 'chPreview', 'chParse', 'breqAccept', 'breqDecline', 'resAgent',
  // staff chat, photos, guest messages (read), activity, grocery drawer, ID cards, kiosk (finish only), Channex (see also the consent rule)
  'chatHintDone', 'chatCount', 'chatList', 'chatPost', 'chatSeen', 'chatTodo', 'chatDone', 'chatPhoto', 'chatReact',
  'guestFileAdd', 'guestFilePick', 'guestFileList', 'guestFileGet', 'gmList', 'gmOpen', 'notifyList', 'notifySeen', 'activityList', 'signedOut',
  'grocAdd', 'grocList', 'grocVoid', 'idPhotoSave', 'idPrinted', 'kioskEnd', 'kioskStopAll', 'kioskApprove', 'kioskDecline',
  'chxStatus', 'chxSwitch', 'chxSync', 'chxFull', 'chxRecover']);

// Uses of the software owner's AI PC.
const AI_PATHS = new Set(['/ai/read', '/assist/ask', '/ai/catchup', '/voice/transcribe', '/gm/suggest', '/help/photo']);
const CHX_OPS = new Set(['chxSwitch', 'chxSync', 'chxFull', 'chxRecover']);

export const isPrivate = req => !!(req.hotel && req.hotel.private);
export const visiting = req => isPrivate(req) && !!(req.me && req.me.master);

const EMAILS = /[^\s@<>()"',;:\\]+@[^\s@<>()"',;:\\]+\.[a-z]{2,}/g;
const emailsIn = x => (JSON.stringify(x == null ? '' : x).toLowerCase().match(EMAILS) || []);

// A support visitor may not type a NEW e-mail address anywhere (a later e-mail would go there). An address passes only when
// it is already on the very record that is being changed. Setup (configSave, sellSave) compares with the setup only: an address
// that a guest's booking brought in does not count, else the software owner could book a stay and then put that address in.
function newAddress(core, op, a) {
  const have = emailsIn(a); if (!have.length) return false;
  const res = id => { const r = id ? core.one('SELECT data FROM res WHERE id=?', Number(id) || 0) : null; return r ? JSON.parse(r.data) : null; };
  let known = null;
  if (op === 'configSave' || op === 'sellSave') known = core.kv('config', null);
  else if (op === 'resSave') known = res(a.id);
  else if (op === 'companySave') { try { known = a.id ? core.company(Number(a.id)) : null; } catch (e) { known = null; } }
  else if (a.res && !a.id) known = res(a.res);
  const ok = new Set(emailsIn(known));
  return have.some(x => !ok.has(x));
}
// Who gets the night audit report is never changed in a support visit, not even to an address the hotel already uses.
const auditMailMoved = (core, a) => { const n = a.config || {}; if (!('auditMail' in n)) return false; const l = v => [...new Set(emailsIn(v))].sort().join(' '); return l(n.auditMail) !== l((core.kv('config', null) || {}).auditMail); };

// Throws when this request must not happen in a private hotel.
export function gate(core, req) {
  if (!isPrivate(req)) return;
  const p = req.path, b = req.body || {}, POST = req.method === 'POST', op = p === '/op' ? String(b.op || '') : '', a = (p === '/op' && b.a) || {};
  // Setup help (hotel-setupvisit.js, only server code sets these): the set-up chat, and the Setup save it makes itself. Nothing else.
  if (req.setupVisit) { if (POST && (op === 'setupChat' || (op === 'configSave' && req.setupSave))) return; throw err(403, NOT_IN_VISIT); }
  if (visiting(req)) {
    if (p === '/op') {
      if (!VISIT_OPS.has(op)) throw err(403, NOT_IN_VISIT);
      if (op === 'configSave' && auditMailMoved(core, a)) throw err(403, NOT_IN_VISIT);
      if (newAddress(core, op, a)) throw err(403, 'This hotel is private. Support cannot type a new e-mail address here. The hotel\'s own staff can.');
    } else if (POST ? !VISIT_POST.has(p) : !VISIT_GET.has(p)) throw err(403, NOT_IN_VISIT);
    // guests' ID pictures are never opened in a support visit (the signature on the registration card may be)
    if ((p === '/pcfile' || p === '/kiosk/pic') && (req.query || {}).kind !== 'sig') throw err(403, NOT_IN_VISIT);
  }
  if (POST && AI_PATHS.has(p) && !req.hotel.aiOk) throw err(403, AI_OFF);
  if (p === '/op' && CHX_OPS.has(op) && !req.hotel.chxOk && !(op === 'chxSwitch' && !a.on && !a.msgOn)) throw err(403, CHX_OFF);
}

// Secret links never go to a support visitor, whatever route they are part of (they would work after the visit).
const SECRET_KEYS = new Set(['pcToken', 'bookingToken', 'token', 'manage', 'pcUrl']);
export function scrub(x, depth) {
  if (!x || typeof x !== 'object' || (depth || 0) > 12) return x;
  if (Array.isArray(x)) return x.map(v => scrub(v, (depth || 0) + 1));
  const out = {}; for (const [k, v] of Object.entries(x)) if (!SECRET_KEYS.has(k)) out[k] = scrub(v, (depth || 0) + 1);
  return out;
}

/* ---------- Setup > Who can see my hotel, inside the hotel's own object (owner of this private hotel only, never the master) ---------- */
const OPS = new Set(['aiConsent', 'channexConsent', 'mailOwnSave', 'mailOwnTest', 'mailOwnClear']);
export const isOp = n => OPS.has(n);
// Dec 29 2026 (owner asked): a hotel that is NOT private may also send from its own e-mail account (the three mailOwn actions only).
// There the hotel's owner or the master sets it; without one, its e-mails keep going through the shared account as before.
const MAIL_OPS = new Set(['mailOwnSave', 'mailOwnTest', 'mailOwnClear']);
function ownerOnly(req, name) {
  if (!isPrivate(req) && MAIL_OPS.has(name)) { if (!(req.me.master || req.me.role === 'owner')) throw err(403, 'Only the owner of this hotel can do that.'); return; }
  if (!isPrivate(req)) throw err(400, 'This hotel is not a private hotel.');
  if (req.me.master || req.me.role !== 'owner' || !req.hotel.mine) throw err(403, 'Only the owner of this hotel can do that.');
}
export function info(core, req) {
  const m = core.kv('ownmail', null), mail = m ? { set: true, user: m.user, host: m.host, port: m.port, fromName: m.fromName } : { set: false, user: '', host: 'smtp.gmail.com', port: 465, fromName: '' };
  if (!isPrivate(req)) { ownerOnly(req, 'mailOwnSave'); return { status: 200, json: { ok: true, own: true, mail } }; }   // not private: only the e-mail part
  ownerOnly(req);
  return { status: 200, json: { ok: true, ai: !!req.hotel.aiOk, channex: !!req.hotel.chxOk, mail: m ? { set: true, user: m.user, host: m.host, port: m.port, fromName: m.fromName } : { set: false, user: '', host: 'smtp.gmail.com', port: 465, fromName: '' } } };
}
export function op(core, name, a, req) {
  ownerOnly(req, name); const me = req.me, ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });
  if (name === 'aiConsent') { const on = !!a.on; core.log(me.username, 'private hotel: the AI was turned ' + (on ? 'on' : 'off')); return { ...ok({ ai: on }), privWrite: { key: 'ai', on, by: me.username } }; }
  if (name === 'channexConsent') {
    const on = !!a.on; core.log(me.username, 'private hotel: Booking.com / Expedia through the provider was ' + (on ? 'allowed' : 'stopped'));
    const out = { ...ok({ channex: on }), privWrite: { key: 'channex', on, by: me.username } };
    if (!on) { const k = core.kv('channex', null); if (k && (k.on || k.msgOn)) { k.on = false; k.msgOn = false; core.setKv('channex', k); out.task = { kind: 'channex', act: 'disable' }; } }   // taking the OK back also switches it off
    return out;
  }
  if (name === 'mailOwnClear') { core.sql.exec("DELETE FROM kv WHERE k='ownmail'"); core.log(me.username, 'own e-mail account removed'); return ok(); }
  if (name === 'mailOwnSave') {
    const old = core.kv('ownmail', null) || {}, user = clip(a.user, 120).toLowerCase(), host = clip(a.host, 100).toLowerCase() || 'smtp.gmail.com', port = Number(a.port) || 465;
    if (!/^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/.test(user)) throw err(400, 'Type the e-mail address that sends the messages.');
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) || !/[a-z]$/.test(host)) throw err(400, 'Check the mail server name (for Gmail: smtp.gmail.com).');
    if (![465, 587].includes(port)) throw err(400, 'The port is 465 or 587.');
    // the old password is only kept for the same account on the same server: it is never sent anywhere else
    const pass = a.pass ? String(a.pass).replace(/\s+/g, '').slice(0, 200) : (old.user === user && old.host === host ? old.pass : '');
    if (!pass) throw err(400, 'Type the app password of that e-mail account.');
    core.setKv('ownmail', { host, port, user, from: user, pass, fromName: clip(a.fromName, 60) }); core.log(me.username, 'own e-mail account saved (' + user + ')'); return ok({ user });
  }
  if (name === 'mailOwnTest') {
    const m = core.kv('ownmail', null); if (!m) throw err(400, 'Save the e-mail account first.');
    return { ...ok({ to: me.email }), task: { kind: 'ownMailTest', to: me.email } };
  }
  throw err(400, 'Unknown action.');
}

// Sends one message with the hotel's own account. -> { set, sent, error }
export async function sendOwn(core, send, m) {
  const cfg = core.kv('ownmail', null); if (!cfg || !send) return { set: false, sent: false };
  try { await send(cfg, { to: clip(m.to, 120), subject: clip(m.subject, 200), text: String(m.text || '').slice(0, 20000), html: m.html ? String(m.html).slice(0, 400000) : undefined, fromName: clip(m.fromName, 60) || cfg.fromName || 'Hotel Desk' }); return { set: true, sent: true }; }
  catch (e) { return { set: true, sent: false, error: String(e && e.message || e).slice(0, 200) }; }
}
