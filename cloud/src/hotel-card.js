// Hotel Desk: card terminal (PAX A35, processor Kurv, POSLink over TCP port 10009).
//
// The server never talks to the terminal (it lives on the hotel's Wi-Fi). Two things do:
//   - the Hotel Desk Card Helper (hotel-cardhelper/), a small program on the front-desk PC that keeps a websocket open to this server, or
//   - the Hotel Desk Android app, which opens the TCP connection itself (android-hotel/.../PaxLink.java).
// Either one answers with ONLY the fields in terminal/poslink.js toHotelResult(): status, amount approved, card brand, last 4, entry mode,
// authorization code, terminal transaction number, ECR reference. This file checks them again and keeps nothing else: no card number, track data or PIN.
//
// Table cardtx: one row per request, keyed by the ECR reference (folio id + random, at most 16 letters/digits). The row is the idempotency key:
// a payment line is posted once, when the row first becomes approved/partial. "unknown" posts nothing and tells the desk to look at the terminal.
// Settings: kv 'card' (terminals, wait time) and kv 'cardsecrets' (paired helpers as hashes, the pairing code as a hash: never in a backup).
import * as nc from 'node:crypto';

const now = () => Date.now();
const sha = s => nc.createHash('sha256').update(s).digest('hex');
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const cents = v => { const n = Math.round(Number(v)); if (!Number.isFinite(n)) throw err(400, 'That amount is not a number.'); return n; };

export const PAIR_MS = 10 * 60e3;          // a pairing code works for 10 minutes
export const GRACE_MS = 90e3;              // after the terminal's own wait, the helper may still cancel and look the payment up
const DEFAULT_WAIT = 300;                  // seconds the terminal may take (the customer taps, enters a PIN...)
const MAX_TERMS = 6, MAX_HELPERS = 8;
const OPS = ['cardTermSave', 'cardPairNew', 'cardUnpair', 'cardStart', 'cardResult', 'cardLookup', 'cardCancel', 'cardDismiss'];
export const isOp = op => OPS.includes(op);
export const isGet = p => p === '/card/info' || p === '/card/setup' || p === '/card/tx' || p === '/card/list';
const MONEY = ['sale', 'refund', 'void'], KINDS = ['sale', 'refund', 'void', 'test', 'batch'];
const FINAL = ['approved', 'partial', 'declined', 'cancelled', 'error', 'ok'];
export const TABLE = 'CREATE TABLE IF NOT EXISTS cardtx(ecr TEXT PRIMARY KEY, res INTEGER, term TEXT, kind TEXT, amount INTEGER, orig TEXT, via TEXT, status TEXT, msg TEXT, approved INTEGER, due INTEGER, brand TEXT, last4 TEXT, entry TEXT, auth TEXT, txn TEXT, bdate TEXT, started INTEGER, done INTEGER, deadline INTEGER, user TEXT, line INTEGER, posted INTEGER, idem TEXT, helper TEXT, code TEXT, fee INTEGER)';
export const ADDED = 'fee INTEGER';   // Dec 25 2026: the hotel's card fee inside this payment (cents); older hotels get the column on start

/* ---------- settings ---------- */
const cfg = core => { const k = core.kv('card', null) || {}; return { terminals: Array.isArray(k.terminals) ? k.terminals : [], timeoutSec: Math.min(900, Math.max(30, Number(k.timeoutSec) || DEFAULT_WAIT)) }; };
const sec = core => { const k = core.kv('cardsecrets', null) || {}; return { helpers: Array.isArray(k.helpers) ? k.helpers : [], pair: k.pair || null }; };
const setSec = (core, s) => core.setKv('cardsecrets', s);
const live = core => { try { return core.cardLive ? core.cardLive() : []; } catch (e) { return []; } };
const termView = t => ({ id: t.id, name: t.name, ip: t.ip, port: t.port, version: t.version, helper: t.helper || '' });
const privateIp = ip => { const p = ip.split('.').map(Number); return p[0] === 10 || p[0] === 127 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31); };
const rand36 = n => { const b = nc.randomBytes(n); let s = ''; for (const x of b) s += (x % 36).toString(36); return s; };

function saveTerminals(core, a, me) {
  const old = cfg(core), list = Array.isArray(a.terminals) ? a.terminals : null; if (!list) throw err(400, 'Send the list of terminals.');
  if (list.length > MAX_TERMS) throw err(400, 'At most ' + MAX_TERMS + ' terminals.');
  const helpers = sec(core).helpers, ids = new Set(), names = new Set();
  const terminals = list.map(t => {
    t = t || {}; const name = clip(t.name, 30); if (!name) throw err(400, 'Give each terminal a name, for example "Front desk".');
    if (names.has(name.toLowerCase())) throw err(400, 'Two terminals are called "' + name + '".'); names.add(name.toLowerCase());
    const ip = clip(t.ip, 15); if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || ip.split('.').some(x => Number(x) > 255)) throw err(400, 'Type the terminal\'s IP address like 192.168.1.50 (terminal "' + name + '").');
    if (!privateIp(ip)) throw err(400, 'The terminal must be on your own network (an address starting 192.168., 10. or 172.16 to 172.31). ' + ip + ' is not.');
    const port = t.port === '' || t.port == null ? 10009 : Number(t.port); if (!Number.isInteger(port) || port < 1 || port > 65535) throw err(400, 'The port must be a number from 1 to 65535 (normally 10009).');
    const version = clip(t.version, 6) || '1.28'; if (!/^\d{1,2}\.\d{1,3}$/.test(version)) throw err(400, 'The protocol version looks like 1.28.');
    let id = /^t[a-z0-9]{3,12}$/.test(String(t.id || '')) && old.terminals.some(x => x.id === t.id) ? t.id : ''; if (!id || ids.has(id)) { do id = 't' + rand36(5); while (ids.has(id)); } ids.add(id);
    const helper = clip(t.helper, 20); if (helper && !helpers.some(h => h.id === helper)) throw err(400, 'That helper PC is not paired.');
    return { id, name, ip, port, version, helper };
  });
  for (const t of old.terminals.filter(t => !terminals.some(x => x.id === t.id))) if (core.one("SELECT 1 x FROM cardtx WHERE term=? AND status='waiting'", t.id)) throw err(409, 'Terminal "' + t.name + '" is in the middle of a card payment. Wait for it to finish first.');
  const timeoutSec = 'timeoutSec' in a ? Math.round(Number(a.timeoutSec)) : old.timeoutSec; if (!(timeoutSec >= 30 && timeoutSec <= 900)) throw err(400, 'The wait time is 30 to 900 seconds (normally 300).');
  core.setKv('card', { terminals, timeoutSec }); core.log(me.username, 'card terminals changed: ' + terminals.map(t => t.name + ' ' + t.ip + ':' + t.port).join(', '));
  return { terminals: terminals.map(termView), timeoutSec };
}

/* ---------- pairing the helper PC ---------- */
// The code is "<hotel id>-<6 digits>": the hotel id says which hotel's object to ask, the digits are the secret (kept as a hash, 10 minutes, 5 wrong tries).
export function pairNew(core, me) {
  const s = sec(core), digits = String(nc.randomInt(0, 1e6)).padStart(6, '0'), exp = now() + PAIR_MS;
  if (!core.hotelId) throw err(500, 'The hotel is not known yet. Reload the page.');
  s.pair = { hash: sha('cardpair:' + digits), exp, tries: 0 }; setSec(core, s); core.log(me.username, 'made a card helper pairing code');
  return { code: core.hotelId + '-' + digits, expires: exp };
}
const WRONG = 'That pairing code is wrong or has run out. Make a new one in Hotel Desk (Setup, Card Terminal).';
// Called by the helper (no sign-in): trades a valid code for its device token. Token = "<hotel id>.<64 hex>"; only a hash is kept here.
export function pairClaim(core, code, name) {
  const s = sec(core), m = /^([a-f0-9]{18})-(\d{6})$/.exec(String(code || '').trim().toLowerCase());
  if (!m || !s.pair || s.pair.exp < now()) throw err(404, WRONG);
  if (sha('cardpair:' + m[2]) !== s.pair.hash) { s.pair.tries = (s.pair.tries || 0) + 1; if (s.pair.tries >= 5) s.pair = null; setSec(core, s); throw err(404, WRONG); }
  if (s.helpers.length >= MAX_HELPERS) throw err(409, 'This hotel already has ' + MAX_HELPERS + ' paired helpers. Remove one first.');
  const secret = nc.randomBytes(32).toString('hex'), id = 'h' + rand36(6);
  s.helpers.push({ id, name: clip(name, 40) || 'Front desk PC', hash: sha('cardhelper:' + secret), created: now(), seen: 0 }); s.pair = null; setSec(core, s);
  core.log('card helper', 'paired ' + id); return { token: (core.hotelId || '') + '.' + secret, helper: id };
}
export function helperAuth(core, token) {
  const m = /^[a-f0-9]{18}\.([a-f0-9]{64})$/.exec(String(token || '')); if (!m) return null;
  const h = sec(core).helpers.find(x => x.hash === sha('cardhelper:' + m[1])); return h ? { id: h.id, name: h.name } : null;
}
export function helperSeen(core, id, info) {
  const s = sec(core), h = s.helpers.find(x => x.id === id); if (!h) return false; h.seen = now();
  if (info && info.name) h.name = clip(info.name, 40) || h.name; if (info && info.v) h.v = clip(info.v, 20); setSec(core, s); return true;
}
function unpair(core, id, me) {
  const s = sec(core); if (!s.helpers.some(h => h.id === id)) throw err(404, 'That helper is not paired.');
  s.helpers = s.helpers.filter(h => h.id !== id); setSec(core, s);
  const k = core.kv('card', null); if (k && Array.isArray(k.terminals) && k.terminals.some(t => t.helper === id)) { k.terminals = k.terminals.map(t => t.helper === id ? { ...t, helper: '' } : t); core.setKv('card', k); }
  core.log(me.username, 'unpaired card helper ' + id); return id;
}

/* ---------- requests ---------- */
const getTx = (core, ecr) => core.one('SELECT * FROM cardtx WHERE ecr=?', clip(ecr, 16));
function view(core, r) {
  if (!r) return null; const t = cfg(core).terminals.find(x => x.id === r.term);
  return { ecr: r.ecr, kind: r.kind, term: r.term, termName: t ? t.name : '', res: r.res, amount: r.amount, orig: r.orig || '', via: r.via, status: r.status, msg: r.msg || '', approved: r.approved || 0, due: r.due || 0, fee: r.fee || 0, brand: r.brand || '', last4: r.last4 || '', entry: r.entry || '', auth: r.auth || '', txn: r.txn || '', bdate: r.bdate || '', at: r.started, done: r.done || 0, posted: !!r.posted, line: r.line || 0, by: r.user };
}
const UNKNOWN_TEXT = 'No answer came back from the card terminal. The card may or may not have been charged. Check the terminal screen and the batch before trying again.';
// A request that waited longer than the terminal's own wait plus the helper's clean-up time is "unknown": nothing was posted, the desk must look at the terminal.
function expire(core) {
  const t = now(); for (const r of core.rows("SELECT ecr, kind FROM cardtx WHERE status='waiting' AND deadline<?", t))
    core.sql.exec("UPDATE cardtx SET status='unknown', msg=?, done=0 WHERE ecr=?", MONEY.includes(r.kind) ? UNKNOWN_TEXT : 'No answer came back from the card terminal.', r.ecr);
}
const termOf = (core, id) => cfg(core).terminals.find(t => t.id === id);
// What a helper or the app needs to talk to the terminal.
function sendOf(core, r, op, tranNo) {
  const t = termOf(core, r.term) || {}, C = cfg(core);
  return { ecr: r.ecr, op: op || r.kind, ip: t.ip, port: t.port, version: t.version, timeoutSec: r.kind === 'batch' ? 120 : C.timeoutSec, cents: r.amount, tranNo: tranNo || '' };
}

// The card fee, worked out exactly like Post Payment does it (hotel-core.js post()).
export const feeOf = (c, amt) => (c.payFeePct > 0 && amt > 0 ? Math.round(amt * Math.round(c.payFeePct * 100) / 10000) : 0);
const usd = n => '$' + (n / 100).toFixed(2);
// How much of an earlier payment's fee goes back with this void or refund: all of it with a void, its share with a refund. Shares always add up to the whole fee.
function feeBack(core, row, approved) {
  const o = row.orig ? getTx(core, row.orig) : null; if (!o || !(o.fee > 0) || !(o.approved > 0)) return 0;
  const before = core.rows("SELECT approved FROM cardtx WHERE orig=? AND kind='refund' AND posted=1", o.ecr).reduce((s, x) => s + (x.approved || 0), 0);
  if (row.kind === 'void') return o.fee;
  const part = n => Math.round(o.fee * Math.min(n, o.approved) / o.approved); return part(before + approved) - part(before);
}

function start(core, a, me, c, P) {
  expire(core);
  const kind = clip(a.kind, 8); if (!KINDS.includes(kind)) throw err(400, 'Pick Sale, Refund or Void.');
  const C = cfg(core), term = C.terminals.find(t => t.id === a.term) || (C.terminals.length === 1 ? C.terminals[0] : null);
  if (!term) throw err(400, C.terminals.length ? 'Pick the card terminal.' : 'No card terminal is set up yet. A manager adds it in Setup, Card Terminal.');
  if (!MONEY.includes(kind) && !P.boss) throw err(403, 'Only the owner or a manager can test the terminal or close the batch.');
  const via = a.via === 'app' ? 'app' : 'helper';
  const key = clip(a.key, 40);
  if (key) { const had = core.one('SELECT * FROM cardtx WHERE idem=?', key); if (had) return { status: 200, json: { ok: true, tx: view(core, had), send: had.via === 'app' && had.status === 'waiting' ? sendOf(core, had) : undefined, again: true } }; }
  if (core.one("SELECT ecr FROM cardtx WHERE term=? AND status='waiting'", term.id)) throw err(409, 'This terminal is busy with another card request. Wait for it to finish (or press Cancel on the window that is waiting).');
  let res = 0, amount = 0, orig = '', tranNo = '', code = '', fee = 0;
  if (MONEY.includes(kind)) {
    const r = core.getRes(a.res); res = r.id;
    if (kind === 'sale') {
      amount = cents(a.amount); if (!(amount > 0)) throw err(400, 'Type an amount above zero.'); if (amount > 5000000) throw err(400, 'That amount is too large.');
      if (c.requireShift && !P.boss && !core.openShift(me)) throw err(400, 'Open your cashier shift first (the Shift button at the top).');
      if (a.cardFee) { fee = feeOf(c, amount); amount += fee; }   // the hotel's card fee (Setup: "Card fee on payments"), the same as on Post Payment: the card is charged the amount plus the fee
    } else {
      const o = getTx(core, clip(a.orig, 16)); if (!o || o.kind !== 'sale' || !['approved', 'partial'].includes(o.status) || o.res !== res) throw err(400, 'Pick the card payment on this folio to ' + kind + '.');
      const used = core.rows("SELECT kind, approved, status FROM cardtx WHERE orig=? AND status IN ('approved','partial','waiting')", o.ecr);
      if (used.some(x => x.status === 'waiting')) throw err(409, 'Another request on that payment is still running.');
      if (used.some(x => x.kind === 'void')) throw err(400, 'That card payment was already voided.');
      const refunded = used.filter(x => x.kind === 'refund').reduce((s, x) => s + (x.approved || 0), 0);
      if (kind === 'void') {
        if (o.bdate !== c.bdate) throw err(400, 'A void works only on the day of the payment (business date ' + o.bdate + '). Use Refund instead.');
        if (refunded) throw err(400, 'Part of that payment was already refunded, so it cannot be voided.');
        amount = o.approved; tranNo = o.txn; if (!tranNo) throw err(400, 'That payment has no terminal transaction number, so it cannot be voided here. Use Refund.');
      } else {
        if (!P.boss) throw err(403, 'Only the owner or a manager can refund to a card.');
        amount = cents(a.amount); if (!(amount > 0)) throw err(400, 'Type the amount to refund.'); const left = o.approved - refunded; if (amount > left) throw err(400, 'At most ' + (left / 100).toFixed(2) + ' can still be refunded on that payment.');
      }
      orig = o.ecr; code = o.code || '';
    }
  } else if (a.res) res = core.getRes(a.res).id;
  const ecr = MONEY.includes(kind) ? 'H' + res.toString(36) + rand36(6) : 'T' + rand36(8);
  core.sql.exec('INSERT INTO cardtx(ecr,res,term,kind,amount,orig,via,status,msg,approved,due,brand,last4,entry,auth,txn,bdate,started,done,deadline,user,line,posted,idem,helper,code,fee) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    ecr, res, term.id, kind, amount, orig, via, 'waiting', '', 0, 0, '', '', '', '', '', c.bdate, now(), 0, now() + (kind === 'batch' ? 120 : C.timeoutSec) * 1000 + GRACE_MS, me.username, 0, 0, key || null, '', code, fee);
  core.log(me.username, 'card ' + kind + ' started on ' + term.name + (res ? ' for folio ' + res : '') + ' ' + ecr + (amount ? ' ' + amount : ''));
  const row = getTx(core, ecr);
  return { status: 200, json: { ok: true, tx: view(core, row), send: via === 'app' ? sendOf(core, row, kind, tranNo) : undefined }, task: via === 'helper' ? { kind: 'cardSend', ecr, op: kind, tranNo } : undefined };
}

// Runs inside hotel.js / the test site (task kind 'cardSend', see hotel-ai.js runAny): hands the request to a connected helper.
export function dispatch(core, task) {
  const r = getTx(core, task.ecr); if (!r) return {};
  const t = termOf(core, r.term), online = live(core);
  const hid = t && t.helper ? (online.includes(t.helper) ? t.helper : '') : (online[0] || '');
  const msg = Object.assign({ t: 'job' }, sendOf(core, r, task.op, task.tranNo));
  let ok = false; if (hid && core.cardSend) { try { ok = core.cardSend(hid, msg) === true; } catch (e) { ok = false; } }
  if (ok) { if (task.op !== 'cancel' && task.op !== 'lookup') core.sql.exec('UPDATE cardtx SET helper=? WHERE ecr=?', hid, r.ecr); }
  else if (task.op === 'cancel' || task.op === 'lookup') { /* the payment itself keeps its state; the desk sees the message below */ return { tx: view(core, getTx(core, r.ecr)), notSent: true }; }
  else {   // nothing was sent: this is safe to try again, so it is an error, not "unknown"
    const why = t && t.helper && !online.includes(t.helper) ? 'The card helper PC for this terminal is not connected.' : 'The Card Helper is not running on the front-desk PC (or it is not paired). Start "Hotel Desk Card Helper" there.';
    core.sql.exec("UPDATE cardtx SET status='error', msg=?, done=? WHERE ecr=? AND status='waiting'", why + ' Nothing was sent to the terminal.', now(), r.ecr);
  }
  return { tx: view(core, getTx(core, r.ecr)) };
}
export function runTask(core, task) { return task && task.kind === 'cardSend' ? dispatch(core, task) : null; }

/* ---------- an answer arrives (from the helper over its websocket, or from the app through the page) ---------- */
const MSG_UNKNOWN = 'The terminal did not give a clear answer. The card may or may not have been charged. Check the terminal screen and the batch before trying again.';
function clean(row, op, r) {
  r = r && typeof r === 'object' ? r : {};
  const money = MONEY.includes(row.kind) || op === 'lookup', okSet = money ? ['approved', 'partial', 'declined', 'cancelled', 'unknown', 'error'] : ['ok', 'unknown', 'error'];
  let status = clip(r.status, 12); if (!okSet.includes(status)) status = 'unknown';
  const o = { status, msg: clip(r.message, 300), approved: 0, fee: 0, extra: 0, brand: '', last4: '', entry: '', auth: '', txn: '', notFound: r.notFound === true };
  if (status === 'approved' || status === 'partial') {
    o.approved = Math.max(0, Math.min(5000000, Math.round(Number(r.approvedCents) || 0)));
    o.brand = clip(r.brand, 20).replace(/[^A-Za-z0-9 ]/g, ''); o.last4 = String(r.last4 || '').replace(/\D/g, '').slice(-4); o.entry = clip(r.entry, 10).replace(/[^A-Za-z ]/g, '');
    o.auth = String(r.authCode || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12); o.txn = String(r.tranNo || '').replace(/\D/g, '').slice(0, 12);
    o.extra = row.kind === 'sale' ? Math.max(0, o.approved - row.amount) + Math.max(0, Math.min(5000000, Math.round(Number(r.surchargeCents) || 0))) : 0;   // the terminal took more than it was asked to (its own fee, or a tip)
    if (row.kind === 'void') o.status = 'approved', o.approved = row.amount;   // a void takes back the whole payment, whatever amount the terminal repeats
    else if (o.approved <= 0) { o.status = 'unknown'; o.msg = MSG_UNKNOWN; }
    else { if (o.approved > row.amount) o.approved = row.amount; o.status = o.approved < row.amount ? 'partial' : 'approved'; }
  }
  return o;
}
const CODE_OF = { VISA: 'VI', MASTERCARD: 'MC', AMEX: 'AX', DISCOVER: 'DS' };
function creditCode(c, brand) {
  const want = CODE_OF[String(brand || '').toUpperCase().replace(/\s*(CREDIT|DEBIT)$/, '')], list = c.codes.filter(k => k.type === 'CRED');
  return (want && list.find(k => k.code === want)) || list.find(k => k.code === 'VI') || list[0] || null;
}
function postLine(core, row, o, c) {
  const r = core.getRes(row.res), sale = row.kind === 'sale', orig = row.orig ? getTx(core, row.orig) : null;
  const k = (row.code && c.codes.find(x => x.code === row.code)) || creditCode(c, o.brand || (orig && orig.brand)); if (!k) throw err(400, 'This hotel has no credit card posting code. Add one in Setup, Posting Codes.');
  const l4 = o.last4 || (orig && orig.last4) || '', bits = [l4 ? '…' + l4 : '', (o.brand || (orig && orig.brand) || '').slice(0, 12), o.auth ? 'auth ' + o.auth : '', o.txn ? 'term #' + o.txn : '', o.entry ? o.entry.toLowerCase() : ''].filter(Boolean);
  const fee = o.fee || 0;   // the fee is a charge of its own ("Credit Card Fee", no tax), posted right before the payment; a void or refund takes its share off again
  if (fee > 0) {
    if (!c.codes.some(x => x.code === 'CCF')) { c.codes.push({ code: 'CCF', name: 'Credit Card Fee', type: 'MISC', tax: [] }); core.setKv('config', c); core.log('system', 'added the charge "Credit Card Fee"'); }
    core.postCharge(r, c, 'CCF', sale ? fee : -fee, (sale ? 'Card fee ' + (c.payFeePct || 0) + '% on ' + usd(o.approved - fee) + ' paid by ' + k.name : 'Card fee given back with the card ' + row.kind) + (l4 ? ' …' + l4 : ''), row.user);
  }
  const text = (row.kind === 'void' ? 'VOID ' : row.kind === 'refund' ? 'REFUND ' : '') + bits.join(' ') + ' ref ' + row.ecr;
  core.addLine(r.id, c, k.code, sale ? -o.approved : o.approved, text.slice(0, 200), row.user, sale ? '' : k.name + (row.kind === 'void' ? ' void' : ' refund'));
  const ln = core.one('SELECT MAX(id) n FROM lines WHERE res=?', r.id); return { line: ln ? ln.n : 0, code: k.code };
}
export function finish(core, row, op, rr) {
  if (FINAL.includes(row.status)) return view(core, row);   // already settled: the first answer wins and nothing is posted twice
  const o = clean(row, op, rr), c = core.cfg(), t = now(), keep = text => { core.sql.exec('UPDATE cardtx SET msg=? WHERE ecr=?', clip(text, 300), row.ecr); return view(core, getTx(core, row.ecr)); };
  if (op === 'lookup') {   // a look-up that finds nothing, or fails, changes nothing about the payment
    if (o.notFound) return keep('The terminal has no record of this payment. If the terminal screen and its receipt show nothing was charged, press "Not charged".');
    if (['error', 'unknown', 'cancelled'].includes(o.status)) return keep(o.msg || MSG_UNKNOWN);
  }
  const status = o.status; let msg = o.msg;
  if (status === 'approved' || status === 'partial') {
    // Only part approved: that part holds its share of the fee, and what is still due is told without a fee (the fee is added again when the rest is taken).
    o.fee = row.kind === 'sale' ? (status === 'partial' ? Math.round((row.fee || 0) * o.approved / row.amount) : row.fee || 0) : feeBack(core, row, o.approved);
    if (o.extra > 0) {
      msg = 'CHECK THE RECEIPT: the terminal charged the guest ' + usd(o.extra) + ' more than Hotel Desk asked for (a fee or a tip added by the terminal). Only ' + usd(o.approved) + ' was posted here. Tell a manager.';
      core.note('alerts', 'Card terminal', '', 'The terminal added ' + usd(o.extra) + ' of its own to a card payment on folio ' + row.res + '. Ask Kurv to turn off the fee and the tip on the terminal.');
    }
    const p = postLine(core, row, o, c);
    core.sql.exec('UPDATE cardtx SET status=?, msg=?, approved=?, due=?, brand=?, last4=?, entry=?, auth=?, txn=?, done=?, line=?, posted=1, code=?, fee=? WHERE ecr=?',
      status, msg || (status === 'partial' ? 'Only part of the amount was approved.' : 'Approved'), o.approved, status === 'partial' ? (row.amount - (row.fee || 0)) - (o.approved - o.fee) : 0, o.brand, o.last4, o.entry, o.auth, o.txn, t, p.line, p.code, o.fee, row.ecr);
    core.log(row.user, 'card ' + row.kind + ' ' + status + ' ' + o.approved + ' folio ' + row.res + ' ' + row.ecr);
  } else {
    if (status === 'unknown' && !msg) msg = MSG_UNKNOWN; if (status === 'declined' && !msg) msg = 'Declined'; if (status === 'error' && !msg) msg = 'Nothing was charged.';
    core.sql.exec('UPDATE cardtx SET status=?, msg=?, done=? WHERE ecr=?', status, msg, status === 'unknown' ? 0 : t, row.ecr);
    core.log(row.user, 'card ' + row.kind + ' ' + status + ' ' + row.ecr); core.note('alerts', 'Card terminal', '', 'Card ' + row.kind + ' ' + status + (row.res ? ' on folio ' + row.res : '') + (msg ? ': ' + String(msg).slice(0, 100) : '') + '.');
  }
  return view(core, getTx(core, row.ecr));
}
const acceptable = row => !!row && (row.status === 'waiting' || row.status === 'unknown');   // a late answer for a request already marked "unknown" is accepted too

// The helper's websocket messages. Returns the messages to send back to that helper.
export function onHelperMessage(core, helper, m) {
  const out = [];
  if (!m || typeof m !== 'object') return out;
  if (m.t === 'hello') { helperSeen(core, helper.id, { name: m.name, v: m.v }); out.push({ t: 'welcome', helper: helper.id }); return out; }
  if (m.t === 'ping') { out.push({ t: 'pong' }); return out; }
  if (m.t === 'result') {
    const row = getTx(core, m.ecr), op = clip(m.op, 8);
    if (row && row.via === 'helper' && op !== 'cancel') { expire(core); const fresh = getTx(core, row.ecr); if (acceptable(fresh)) finish(core, fresh, op === 'lookup' ? 'lookup' : fresh.kind, m.result); }
    out.push({ t: 'ack', ecr: clip(m.ecr, 16), op });
  }
  return out;
}

/* ---------- operations from the desk ---------- */
export function op(core, name, a, me, c, P) {
  if (!isOp(name)) return null;
  const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } }), mgr = () => { if (!P.boss) throw err(403, 'Only the owner or a manager can do that.'); };
  if (name === 'cardTermSave') { mgr(); return ok(saveTerminals(core, a, me)); }
  if (name === 'cardPairNew') { mgr(); return ok(pairNew(core, me)); }
  if (name === 'cardUnpair') { mgr(); const id = unpair(core, clip(a.id, 20), me); return { status: 200, json: { ok: true }, cardKick: [id] }; }
  if (name === 'cardStart') return start(core, a, me, c, P);
  expire(core);
  const row = getTx(core, a.ecr); if (!row) throw err(404, 'That card request was not found.');
  if (name === 'cardResult') {
    if (row.via !== 'app') throw err(400, 'That request is answered by the Card Helper, not by this device.');
    if (!acceptable(row)) return ok({ tx: view(core, row) });
    return ok({ tx: finish(core, row, clip(a.op, 8) === 'lookup' ? 'lookup' : row.kind, a.result) });
  }
  if (name === 'cardLookup') {
    if (!MONEY.includes(row.kind) || !['unknown', 'waiting'].includes(row.status)) throw err(400, 'Only a payment that is waiting or unknown can be looked up.');
    if (row.via === 'app') return ok({ tx: view(core, row), send: sendOf(core, row, 'lookup', row.txn) });
    return { status: 200, json: { ok: true, tx: view(core, row) }, task: { kind: 'cardSend', ecr: row.ecr, op: 'lookup', tranNo: row.txn } };
  }
  if (name === 'cardCancel') {
    if (row.status !== 'waiting') return ok({ tx: view(core, row) });
    core.log(me.username, 'card cancel pressed ' + row.ecr);
    if (row.via === 'app') return ok({ tx: view(core, row), send: sendOf(core, row, 'cancel') });
    return { status: 200, json: { ok: true, tx: view(core, row) }, task: { kind: 'cardSend', ecr: row.ecr, op: 'cancel' } };
  }
  if (name === 'cardDismiss') {   // the desk looked at the terminal and the batch: nothing was charged
    if (row.status !== 'unknown') throw err(400, 'Only a request marked unknown can be cleared.');
    core.sql.exec("UPDATE cardtx SET status='error', msg=?, done=? WHERE ecr=?", 'Cleared by ' + me.username + ': the terminal showed nothing was charged.', now(), row.ecr);
    core.log(me.username, 'card request ' + row.ecr + ' cleared as not charged'); return ok({ tx: view(core, getTx(core, row.ecr)) });
  }
  return null;
}

/* ---------- reads ---------- */
export function get(core, p, req, me, c, P) {
  expire(core); const q = req.query || {}, ok = j => ({ status: 200, json: j }), C = cfg(core), on = live(core);
  if (p === '/card/info') return ok({ terminals: C.terminals.map(termView), timeoutSec: C.timeoutSec, helperOnline: on.length > 0, helpers: sec(core).helpers.map(h => ({ id: h.id, online: on.includes(h.id) })), bdate: c.bdate, feePct: c.payFeePct || 0 });
  if (p === '/card/setup') {
    if (!P.boss) throw err(403, 'Only the owner or a manager can do that.'); const s = sec(core);
    return ok({ terminals: C.terminals.map(termView), timeoutSec: C.timeoutSec, helpers: s.helpers.map(h => ({ id: h.id, name: h.name, created: h.created, seen: h.seen, v: h.v || '', online: on.includes(h.id) })), pairing: s.pair && s.pair.exp > now() ? { expires: s.pair.exp } : null, recent: core.rows("SELECT * FROM cardtx WHERE kind IN ('test','batch') ORDER BY started DESC LIMIT 6").map(r => view(core, r)) });
  }
  if (p === '/card/tx') { const r = getTx(core, q.ecr); if (!r) throw err(404, 'That card request was not found.'); return ok({ tx: view(core, r) }); }
  if (p === '/card/list') {   // the card payments of one folio (Refund and Void pick from these)
    const res = core.getRes(q.res).id, rows = core.rows("SELECT * FROM cardtx WHERE res=? AND kind='sale' AND status IN ('approved','partial') ORDER BY started DESC", res);
    return ok({ payments: rows.map(r => {
      const used = core.rows("SELECT kind, approved FROM cardtx WHERE orig=? AND status IN ('approved','partial','waiting')", r.ecr), voided = used.some(x => x.kind === 'void'), refunded = used.filter(x => x.kind === 'refund').reduce((s, x) => s + (x.approved || 0), 0);
      return { ...view(core, r), voided, refunded, left: voided ? 0 : r.approved - refunded, canVoid: !voided && !refunded && r.bdate === c.bdate && !!r.txn };
    }) });
  }
  throw err(404, 'Not found.');
}
