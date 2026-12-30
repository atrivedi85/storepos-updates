// Ledger Desk on trivedipos.com (moved from "Ledger Desk Server" on the owner's PC).
// One Durable Object ("Ledger") keeps the logins, invites, sessions and the LOCKED company books in its own SQLite.
// Books are locked (AES-256-GCM) in each person's browser with a key made from their password; this server stores the locked files.
// Where it also holds a copy of a person's key for password resets (accounts.js), it is able to open those books.
// The AI runs on the site owner's AI PC ("Ledger Desk AI"), which connects out
// to this server; the server passes AI requests to it.
import { histInit, histUser, keepCopy, addHist, unpackSave, nextKeys, dropHistory } from './ledger-history.js';   // change history and automatic backups
import { DurableObject } from 'cloudflare:workers';
import { Buffer } from 'node:buffer';
import * as nodeCrypto from 'node:crypto';
import { connect } from 'cloudflare:sockets';
import { posInit, posPublic, posUser, posAcceptInvite, posKick } from './pos.js';
import { mergeAsks } from './hotel-train.js';
import { mergeReplies } from './hotel-reply.js';
import { mathInit, mathUser, mathPublic } from './math.js';
import { boInit, boUser } from './office.js';
import { eraseRetired } from './retired.js';
import { restInit, restDevice, restUser } from './rest.js';   // Restaurant Desk accounts (Dec 23 2026)
import { studioAgent, studioUser } from './studio.js';
import { aiUser, taiInit } from './ai.js';
import { pdfAsk } from './pdf-intent.js';
import { aiOpenAI } from './ai-openai.js';   // Dec 22 2026: TrivediAI for Restaurant Desk (its own key, never the website sign-in)
import * as SPEECH from './speech.js';
import { schedTick } from './ai-sched.js';
import { acctInit, migrateMedia, acctPublic, acctUser, acctAdmin, appsOf, appOn, canAddHotel, escrowDekOf } from './accounts.js';
import { saved, booksPrivacyOf, waitingCount, ownKeyUser, startOver, askForCode, codeId, setAsideCount, otherCopiesCount } from './own-key.js';   // the website keeps no copy of books keys (Dec 22 2026)
import { poscodeInit, poscodePublic, poscodeAdmin } from './poscode.js';
import { myMenu } from './my-menu.js';
import { aiLoadUser, loadAnswer } from './ledger-load.js';   // "How busy is the AI computer?" (Dec 23 2026)
import { aiConsentInit, aiConsentUser, aiGate, trainAllowed, trained, forgetCompany, flushForget } from './ai-consent.js';
import { payeeLookupUser, payeeReady } from './payee-lookup.js';
import { snapUser, dropSnapsOfCompany, dropSnapsOfUser } from './ledger-snap.js';
import { privacyInit, privacyUser, ownerReset2fa, note, dropResetLinks, emailProved } from './privacy.js';   // Sign-in activity, owner resets (Dec 21 2026)
import { delInit, delPublic, delUser, eraseUser, blockersFor, runPurges, purgePdf, purgeComputer, pendingFor, goneBefore } from './account-delete.js';   // deleting an account removes everything of that person (Dec 21 2026)
import { connForget } from './ai-connect.js';   // a reset also erases the person's e-mail / calendar connections and the chats that used them
import { runJobDeletes } from './ai-private.js';
import { oldNameOfSomeone } from './account-names.js';

const VERSION = '3.0.0-web';
// The very first login (the owner) needs this one-time code, so nobody else can claim the owner login on the public website.
const OWNER_SETUP_HASH = '27e4aa6461035bfb3696c37c2efaae91f0a33baa6c67304aa92ac4b231ad40f6';
// Stay signed in (owner's rule, Dec 19 2026): a session and a trusted device last about 400 days (the most a browser keeps a cookie)
// and slide: every day of use pushes them out again, and the cookie is re-sent, so people who keep using Trivedi apps are never signed out.
const SESSION_DAYS = 400, TRUST_DAYS = 400;
const CHUNK = 900000;
const ATTACH_MAX = 5000;   // photos kept per company
const ROLES = ['edit', 'view'];
const now = () => Date.now();
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const sha = s => nodeCrypto.createHash('sha256').update(s).digest('hex');
const rnd = n => Buffer.from(crypto.getRandomValues(new Uint8Array(n)));
const randInt = (lo, hi) => { const r = new Uint32Array(1); crypto.getRandomValues(r); return lo + (r[0] % (hi - lo)); };
const normUser = u => String(u || '').trim().toLowerCase();
const validUser = u => /^[a-z0-9][a-z0-9._-]{1,31}$/.test(u);
const validEmail = s => /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[A-Za-z]{2,}$/.test(String(s || '').trim());
const emailKey = s => String(s || '').trim().toLowerCase();
function httpErr(code, msg) { const e = new Error(msg); e.code = code; return e; }

/* ---------- scrypt (same settings as Ledger Desk Server, so existing passwords keep working) ---------- */
function salsa(B) {
  const x = new Uint32Array(B); const R = (a, b) => (a << b) | (a >>> (32 - b));
  for (let i = 0; i < 8; i += 2) {
    x[4] ^= R(x[0] + x[12], 7); x[8] ^= R(x[4] + x[0], 9); x[12] ^= R(x[8] + x[4], 13); x[0] ^= R(x[12] + x[8], 18);
    x[9] ^= R(x[5] + x[1], 7); x[13] ^= R(x[9] + x[5], 9); x[1] ^= R(x[13] + x[9], 13); x[5] ^= R(x[1] + x[13], 18);
    x[14] ^= R(x[10] + x[6], 7); x[2] ^= R(x[14] + x[10], 9); x[6] ^= R(x[2] + x[14], 13); x[10] ^= R(x[6] + x[2], 18);
    x[3] ^= R(x[15] + x[11], 7); x[7] ^= R(x[3] + x[15], 9); x[11] ^= R(x[7] + x[3], 13); x[15] ^= R(x[11] + x[7], 18);
    x[1] ^= R(x[0] + x[3], 7); x[2] ^= R(x[1] + x[0], 9); x[3] ^= R(x[2] + x[1], 13); x[0] ^= R(x[3] + x[2], 18);
    x[6] ^= R(x[5] + x[4], 7); x[7] ^= R(x[6] + x[5], 9); x[4] ^= R(x[7] + x[6], 13); x[5] ^= R(x[4] + x[7], 18);
    x[11] ^= R(x[10] + x[9], 7); x[8] ^= R(x[11] + x[10], 9); x[9] ^= R(x[8] + x[11], 13); x[10] ^= R(x[9] + x[8], 18);
    x[12] ^= R(x[15] + x[14], 7); x[13] ^= R(x[12] + x[15], 9); x[14] ^= R(x[13] + x[12], 13); x[15] ^= R(x[14] + x[13], 18);
  }
  for (let i = 0; i < 16; i++) B[i] = (B[i] + x[i]) >>> 0;
}
function blockMix(B, Y, r) {
  const X = B.slice((2 * r - 1) * 16, 2 * r * 16);
  for (let i = 0; i < 2 * r; i++) { for (let j = 0; j < 16; j++) X[j] ^= B[i * 16 + j]; salsa(X); Y.set(X, i * 16); }
  for (let i = 0; i < r; i++) { B.set(Y.subarray(2 * i * 16, 2 * i * 16 + 16), i * 16); B.set(Y.subarray((2 * i + 1) * 16, (2 * i + 1) * 16 + 16), (r + i) * 16); }
}
function scryptJs(pw, salt, N, r, p, len) {
  const B = nodeCrypto.pbkdf2Sync(pw, salt, 1, p * 128 * r, 'sha256');
  const W = 32 * r, V = new Uint32Array(W * N), X = new Uint32Array(W), Y = new Uint32Array(W);
  for (let k = 0; k < p; k++) {
    for (let i = 0; i < W; i++) X[i] = B.readUInt32LE(k * 128 * r + i * 4);
    for (let i = 0; i < N; i++) { V.set(X, i * W); blockMix(X, Y, r); }
    for (let i = 0; i < N; i++) { const j = X[(2 * r - 1) * 16] & (N - 1); for (let q = 0; q < W; q++) X[q] ^= V[j * W + q]; blockMix(X, Y, r); }
    for (let i = 0; i < W; i++) B.writeUInt32LE(X[i], k * 128 * r + i * 4);
  }
  return nodeCrypto.pbkdf2Sync(pw, B, 1, len, 'sha256');
}
function scrypt64(pw, saltHex) {
  const salt = Buffer.from(saltHex, 'hex');
  try { if (typeof nodeCrypto.scryptSync === 'function') return nodeCrypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex'); } catch (e) { /* use the JS version */ }
  return scryptJs(Buffer.from(String(pw), 'utf8'), salt, 16384, 8, 1, 64).toString('hex');
}
export const _test = { scryptJs, scrypt64 };
const eqHex = (a, b) => { const x = Buffer.from(a, 'hex'), y = Buffer.from(b || '', 'hex'); return x.length === y.length && nodeCrypto.timingSafeEqual(x, y); };

/* ---------- two-step codes ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = buf => { let bits = 0, val = 0, out = ''; for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(val << (5 - bits)) & 31]; return out; };
const b32dec = str => { let bits = 0, val = 0; const out = []; for (const c of str.replace(/[^A-Z2-7]/gi, '').toUpperCase()) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
function totp(secret, step) {
  const key = b32dec(secret), msg = Buffer.alloc(8); msg.writeUInt32BE(Math.floor(step / 0x100000000), 0); msg.writeUInt32BE(step >>> 0, 4);
  const h = nodeCrypto.createHmac('sha1', key).update(msg).digest(), o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
const totpOk = (secret, code) => { const st = Math.floor(Date.now() / 30000); const c = String(code).padStart(6, '0').slice(0, 6); return [-1, 0, 1].some(d => totp(secret, st + d) === c); };
const maskEmail = e => String(e || '').replace(/^(.)(.*)(.@.*)$/, (m, a, b, c) => a + '•'.repeat(Math.min(6, b.length)) + c);

/* ---------- email (SMTP over Cloudflare's TCP sockets: Gmail with an app password, port 465) ---------- */
export async function sendMail(cfg, msg) {
  const host = cfg.host, port = Number(cfg.port) || 465;
  const sock = connect({ hostname: host, port }, { secureTransport: port === 465 ? 'on' : 'starttls', allowHalfOpen: false });
  let s = sock;
  let w = s.writable.getWriter(), rd = s.readable.getReader();
  const te = new TextEncoder(), td = new TextDecoder(); let buf = '';
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('The email server did not answer in time.')), 15000);
  });
  const read = async () => {
    for (;;) {
      const lines = buf.split('\r\n'); const last = lines[lines.length - 2] || '';
      if (lines[lines.length - 1] === '' && /^\d{3} /.test(last)) { const r = buf; buf = ''; return r; }
      const { value, done } = await Promise.race([rd.read(), deadline]);
      if (done) throw new Error('The email server closed the connection.');
      buf += td.decode(value);
    }
  };
  const cmd = async (line, ok, hide) => {
    await Promise.race([w.write(te.encode(line + '\r\n')), deadline]);
    const r = await read(), code = +r.slice(0, 3);
    if (!ok.includes(code)) throw new Error(code === 535 || code === 534 ? 'The email account or app password was not accepted. For Gmail, use an app password (myaccount.google.com/apppasswords), not your normal password.' : 'The email server refused ' + (hide ? '(login)' : line.split(' ')[0]) + ': ' + r.trim().split('\r\n').pop());
    return r;
  };
  const b64 = x => Buffer.from(x, 'utf8').toString('base64');
  const encWord = x => /^[\x20-\x7e]*$/.test(x) ? x : '=?UTF-8?B?' + b64(x) + '?=';
  const clean = x => String(x || '').replace(/[\r\n]+/g, ' ').trim();
  try {
    let r = await read(); if (!/^220/.test(r)) throw new Error('Unexpected greeting from the email server.');
    r = await cmd('EHLO trivedipos.com', [250]);
    if (port !== 465) {
      if (!/^250[ -]STARTTLS(?:\s|$)/im.test(r)) throw new Error('The email server did not offer a secure connection. Check the outgoing server and port.');
      await cmd('STARTTLS', [220]);
      w.releaseLock(); rd.releaseLock();
      s = sock.startTls();
      w = s.writable.getWriter(); rd = s.readable.getReader();
      r = await cmd('EHLO trivedipos.com', [250]);
    }
    if (cfg.user) {
      if (/AUTH[ =][^\r\n]*PLAIN/i.test(r)) await cmd('AUTH PLAIN ' + Buffer.from('\0' + cfg.user + '\0' + cfg.pass, 'utf8').toString('base64'), [235], true);
      else { await cmd('AUTH LOGIN', [334]); await cmd(b64(cfg.user), [334], true); await cmd(b64(cfg.pass), [235], true); }
    }
    const from = clean(cfg.from || cfg.user);
    await cmd('MAIL FROM:<' + from + '>', [250]);
    await cmd('RCPT TO:<' + clean(msg.to) + '>', [250, 251]);
    await cmd('DATA', [354]);
    const part = t => b64(String(t).replace(/\r?\n/g, '\r\n')).replace(/.{1,76}/g, '$&\r\n'), bnd = 'hd' + rnd(10).toString('hex');
    // With msg.html (Hotel Desk's night audit report) the mail carries a plain-text part and an HTML part; otherwise plain text as before.
    const body = msg.html ? '--' + bnd + '\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + part(msg.text || '') + '--' + bnd + '\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + part(msg.html) + '--' + bnd + '--\r\n' : part(msg.text);
    const head = ['From: ' + (msg.fromName ? encWord(clean(msg.fromName)) + ' ' : '') + '<' + from + '>', 'To: <' + clean(msg.to) + '>'].concat(msg.replyTo ? ['Reply-To: <' + clean(msg.replyTo) + '>'] : []).concat(['Subject: ' + encWord(clean(msg.subject)),
      'Date: ' + new Date().toUTCString().replace('GMT', '+0000'), 'Message-ID: <' + rnd(12).toString('hex') + '@trivedipos.com>', 'MIME-Version: 1.0']).concat(msg.html ? ['Content-Type: multipart/alternative; boundary="' + bnd + '"'] : ['Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64']).join('\r\n');
    await cmd(head + '\r\n\r\n' + body + '.', [250]);
    try { await Promise.race([w.write(te.encode('QUIT\r\n')), deadline]); } catch (e) { /* accepted already */ }
  } finally {
    clearTimeout(timer);
    w.releaseLock(); rd.releaseLock();
    try { await s.close(); } catch (e) { /* closed */ }
  }
  return true;
}

/* ---------- checks on what browsers send ---------- */
const pwProblem = a => (/^[A-Za-z0-9+/]{43}=$/.test(String(a || '')) ? '' : 'Bad sign-in data. Reload the page and try again.');
function validWrap(w) { return w && typeof w === 'object' && ['salt', 'iv', 'ct'].every(k => typeof w[k] === 'string' && /^[A-Za-z0-9+/=]{8,200}$/.test(w[k])) && Number.isInteger(w.iter) && w.iter >= 100000 && w.iter <= 5000000; }
const validVault = v => v && validWrap(v.pw) && validWrap(v.rec);
const cleanWrap = w => ({ salt: w.salt, iter: w.iter, iv: w.iv, ct: w.ct });
const validFile = f => typeof f === 'string' && /^c-[a-f0-9]{16}\.json$/.test(f);
function validEnvelope(text) {
  let e; try { e = JSON.parse(text); } catch (x) { return null; }
  const box = b => b && typeof b.iv === 'string' && typeof b.ct === 'string' && /^[A-Za-z0-9+/=]+$/.test(b.ct) && /^[A-Za-z0-9+/=]{16}$/.test(b.iv);
  return e && e.ld === 'enc1' && box(e.hdr) && box(e.body) ? e : null;
}
const validKey = k => typeof k === 'string' && /^[A-Za-z0-9+/=]{100,1200}$/.test(k);
const publicUser = u => ({ username: u.username, name: u.name || u.username, admin: !!u.admin, disabled: !!u.disabled, created: u.created || '', lastLogin: u.lastLogin || '', mustChange: !!u.mustChange });
const invStatus = i => i.usedBy ? 'used' : i.revoked ? 'cancelled' : i.expires < Date.now() ? 'expired' : 'waiting';

const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' };
function json(code, body, headers) {
  const h = new Headers({ ...SEC, 'Content-Type': 'application/json; charset=utf-8' });
  for (const [k, v] of Object.entries(headers || {})) { if (Array.isArray(v)) v.forEach(x => h.append(k, x)); else h.set(k, v); }
  return new Response(JSON.stringify(body), { status: code, headers: h });
}
const cookie = (token, maxAgeSec) => 'ld_s=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAgeSec;
const TRUST_MAX = 30;   // trusted devices kept per login (oldest dropped first)
const trustedCookie = (token, maxAgeSec) => 'ld_t=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAgeSec;

export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS cfg(k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS users(username TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(h TEXT PRIMARY KEY, user TEXT NOT NULL, exp INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, hash TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS companies(file TEXT PRIMARY KEY, owner TEXT NOT NULL, keys TEXT NOT NULL, version TEXT, hdr TEXT, size INTEGER);
      CREATE TABLE IF NOT EXISTS blobs(name TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(name, n));
      CREATE TABLE IF NOT EXISTS usettings(username TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS conflicts(id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, file TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, line TEXT);`);
    posInit(this.sql); taiInit(this.sql); mathInit(this.sql); boInit(this.sql); restInit(this.sql); acctInit(this.sql); poscodeInit(this.sql); delInit(this.sql);
    eraseRetired(this);
    migrateMedia(this);
    privacyInit(this.sql); aiConsentInit(this.sql); histInit(this.sql);
    this.onComputerPoll = (w, info) => { this.ctx.waitUntil(Promise.all([purgeComputer(this, w, info), runJobDeletes(this, info, w)]).catch(() => {})); };   // files of deleted accounts and of erased chats on the AI computers
    this.outCookies = new WeakMap(); this.tickets = {}; this.setup2fa = {}; this.fails = {}; this.globalFails = []; this.ipFails = {};
    this.ai = { pending: new Map() };
  }
  // TrivediAI scheduled tasks (ai-sched.js): this object wakes itself at the next due time; the Worker's 15-minute timer also calls schedTick() as a safety net.
  async alarm() { try { await this.schedTick(); } catch (e) { /* the next wake-up tries again */ } }
  async schedTick(now) { try { await runPurges(this); await runJobDeletes(this); } catch (e) { this.log('deletion queue:', e && e.message); } await schedTick(this, now || Date.now(), { sendMail, validEmail }); return true; }
  /* --- tiny storage helpers --- */
  rows(q, ...p) { return this.sql.exec(q, ...p).toArray(); }
  one(q, ...p) { const r = this.rows(q, ...p); return r.length ? r[0] : null; }
  cfg() { const r = this.one("SELECT v FROM cfg WHERE k='config'"); return r ? JSON.parse(r.v) : {}; }
  setCfg(c) { this.sql.exec("INSERT OR REPLACE INTO cfg(k,v) VALUES('config',?)", JSON.stringify(c)); }
  log(...a) { this.sql.exec('INSERT INTO log(at,line) VALUES(?,?)', now(), a.join(' ')); this.sql.exec('DELETE FROM log WHERE id < (SELECT MAX(id) - 5000 FROM log)'); }
  users() { return this.rows('SELECT data FROM users').map(r => JSON.parse(r.data)); }
  usersWithEmail(e) { const k = emailKey(e); return k ? this.users().filter(u => emailKey(u.email) === k) : []; }
  emailTaken(e, exceptUser) { return this.usersWithEmail(e).some(u => u.username !== exceptUser); }
  findUser(u) { const r = this.one('SELECT data FROM users WHERE username=?', normUser(u)); return r ? JSON.parse(r.data) : null; }
  saveUser(u) { this.sql.exec('INSERT OR REPLACE INTO users(username,data) VALUES(?,?)', u.username, JSON.stringify(u)); }
  usettings(u) { const r = this.one('SELECT data FROM usettings WHERE username=?', u.username || u); return r ? JSON.parse(r.data) : {}; }
  setUsettings(u, patch) { this.sql.exec('INSERT OR REPLACE INTO usettings(username,data) VALUES(?,?)', u.username, JSON.stringify({ ...this.usettings(u), ...patch })); }
  invites() { return this.rows('SELECT data FROM invites').map(r => JSON.parse(r.data)).sort((a, b) => String(a.created).localeCompare(String(b.created))); }
  saveInvite(i) { this.sql.exec('INSERT OR REPLACE INTO invites(id,hash,data) VALUES(?,?,?)', i.id, i.hash, JSON.stringify(i)); }
  findInvite(code) { if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(code)) return null; const r = this.one('SELECT data FROM invites WHERE hash=?', sha(code)); return r ? JSON.parse(r.data) : null; }
  putBlob(name, text) { this.sql.exec('DELETE FROM blobs WHERE name=?', name); for (let i = 0, n = 0; i < text.length || n === 0; i += CHUNK, n++) this.sql.exec('INSERT INTO blobs(name,n,data) VALUES(?,?,?)', name, n, text.slice(i, i + CHUNK)); }
  getBlob(name) { const r = this.rows('SELECT data FROM blobs WHERE name=? ORDER BY n', name); return r.length ? r.map(x => x.data).join('') : null; }
  /* --- passwords --- */
  setPw(u, pw) { u.salt = rnd(16).toString('hex'); u.hash = scrypt64(pw, u.salt); }
  setRec(u, rec) { u.recSalt = rnd(16).toString('hex'); u.recHash = scrypt64(rec, u.recSalt); }
  checkPw(u, pw) { if (!u || !u.hash) { scrypt64(pw, '00'.repeat(16)); return false; } return eqHex(scrypt64(pw, u.salt), u.hash); }
  checkRec(u, rec) { if (!u || !u.recHash) { scrypt64(rec, '00'.repeat(16)); return false; } return eqHex(scrypt64(rec, u.recSalt), u.recHash); }
  /* --- sessions --- */
  newSession(username, req) {
    const token = rnd(32).toString('hex'), ua = req ? String(req.headers.get('user-agent') || '') : '';
    const dev = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ua ? 'Other' : 'Store PC';
    const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
    this.sql.exec('INSERT INTO sessions(h,user,exp,created,ua,ip) VALUES(?,?,?,?,?,?)', sha(token), username, now() + SESSION_DAYS * 864e5, now(), (br ? br + ' on ' : '') + dev, req ? (req.headers.get('cf-connecting-ip') || '') : '');
    return token;
  }
  sessionUser(req) {
    const m = /(?:^|;\s*)ld_s=([a-f0-9]{64})/.exec(req.headers.get('cookie') || ''); if (!m) return null;
    const k = sha(m[1]), s = this.one('SELECT user, exp FROM sessions WHERE h=?', k);
    if (!s || s.exp < now()) { if (s) this.sql.exec('DELETE FROM sessions WHERE h=?', k); return null; }
    const u = this.findUser(s.user); if (!u || u.disabled || u.pending) return null;
    // Sliding session: people who keep using it stay signed in. Renewed to 400 days from now, written at most once a day,
    // and the browser's cookie is re-sent with a fresh Max-Age (fetch() below adds it to the answer), or the browser would drop it on its own.
    if (s.exp - now() < (SESSION_DAYS - 1) * 864e5) { this.sql.exec('UPDATE sessions SET exp=? WHERE h=?', now() + SESSION_DAYS * 864e5, k); this.addCookie(req, cookie(m[1], SESSION_DAYS * 86400)); }
    this.renewTrusted(req, u);
    return { user: u, key: k };
  }
  dropSessionsOf(username, exceptKey) { this.sql.exec('DELETE FROM sessions WHERE user=? AND h<>?', username, exceptKey || ''); this.ctx.waitUntil(posKick(this, username).catch(() => {})); }
  /* --- guessing limits --- */
  lockedFor(u) {
    const f = this.fails[u]; this.globalFails = this.globalFails.filter(t => t > now() - 15 * 60e3);
    if (this.globalFails.length >= 30) return 'Too many wrong passwords. Try again in a few minutes.';
    if (f && f.until > now()) return 'Too many wrong passwords for this name. Try again in ' + Math.ceil((f.until - now()) / 60e3) + ' minutes.';
    return '';
  }
  noteFail(u) { this.globalFails.push(now()); const f = this.fails[u] = this.fails[u] || { n: 0, until: 0 }; f.n++; if (f.n >= 5) { f.until = now() + 15 * 60e3; f.n = 0; } }
  ipLocked(ip) { const f = this.ipFails[ip]; if (!f) return ''; f.t = f.t.filter(t => t > now() - 15 * 60e3); return f.t.length >= 20 ? 'Too many wrong tries from this device. Try again in 15 minutes.' : ''; }
  noteIpFail(ip) { (this.ipFails[ip] = this.ipFails[ip] || { t: [] }).t.push(now()); }
  /* --- two-step --- */
  tfaRequired(u) { return !!(u.tfa && u.tfa.method) || !!this.cfg().require2fa; }
  isTrusted(req, u) {
    const m = /(?:^|;\s*)ld_t=([a-f0-9]{64})/.exec(req.headers.get('cookie') || ''); if (!m || !u.tfa || !u.tfa.trusted) return false;
    const h = sha(m[1]); u.tfa.trusted = u.tfa.trusted.filter(t => t.exp > now()); const t = u.tfa.trusted.find(x => x.h === h);
    if (!t) return false;
    this.slideTrust(req, u, t, m[1]); return true;   // a trusted device that is used stays trusted (the caller saves the user)
  }
  // Trusted device: pushed out to 400 days from now at most once a day; ld_t is re-sent with it.
  slideTrust(req, u, t, token) {
    if (t.exp - now() >= (TRUST_DAYS - 1) * 864e5) return false;
    t.exp = now() + TRUST_DAYS * 864e5; this.addCookie(req, trustedCookie(token, TRUST_DAYS * 86400)); return true;
  }
  // Every signed-in request keeps this browser's trusted-device entry fresh too, so the code is not asked for after a long quiet sign-in.
  renewTrusted(req, u) {
    const m = /(?:^|;\s*)ld_t=([a-f0-9]{64})/.exec(req.headers.get('cookie') || ''); if (!m || !u.tfa || !u.tfa.trusted) return;
    const h = sha(m[1]), t = u.tfa.trusted.find(x => x.h === h && x.exp > now());
    if (t && this.slideTrust(req, u, t, m[1])) this.saveUser(u);
  }
  addCookie(req, c) { let a = this.outCookies.get(req); if (!a) this.outCookies.set(req, a = []); a.push(c); }
  async sendCode(t, u, to) {
    const C = this.cfg();
    if (!C.mail || !C.mail.user) throw httpErr(400, 'Ledger Desk can\'t send email yet. Ask the owner to set up "Email for invites" on the Logins screen, or use an authenticator app.');
    if (t.sentAt && t.sentAt > now() - 30e3) throw httpErr(429, 'A code was just sent. Wait 30 seconds to ask for another.');
    const code = String(randInt(0, 1e6)).padStart(6, '0');
    t.code = sha(code + '|' + t.id); t.sentAt = now(); t.codeExp = now() + 10 * 60e3; t.to = to;
    await sendMail(C.mail, { to, fromName: 'Trivedi', subject: 'Your Trivedi sign-in code: ' + code, text: 'Your Trivedi sign-in code is ' + code + '\n\nIt works for 10 minutes. If you didn\'t just try to sign in as ' + u.username + ', someone may know your password: change it on trivedipos.com/account.\n' });
  }
  /* --- companies --- */
  // Does this login have any books its key opens (its own companies, set-aside ones, or companies shared with it)? A login with none
  // (hotel or store staff, PdfStudio only) has nothing the recovery code protects, so after an owner password reset it just picks a new password (Dec 15 2026).
  hasBooks(username) {
    for (const r of this.rows('SELECT owner, keys FROM companies')) {
      if (r.owner === username || r.owner.startsWith('#locked:' + username + ':')) return true;
      try { const k = JSON.parse(r.keys); if (k.members && k.members[username]) return true; } catch (e) { return true; }
    }
    return false;
  }
  company(f) { const r = this.one('SELECT * FROM companies WHERE file=?', f); return r ? { ...r, keys: JSON.parse(r.keys) } : null; }
  writeKeys(f, keys) { this.sql.exec('UPDATE companies SET keys=? WHERE file=?', JSON.stringify(keys), f); }
  saveBooks(f, text) {
    const e = JSON.parse(text); const v = now() + '-' + text.length;
    this.putBlob('books:' + f, text);
    this.sql.exec('UPDATE companies SET version=?, hdr=?, size=? WHERE file=?', v, JSON.stringify(e.hdr), text.length, f);
    return v;
  }
  access(me, f, opts) {
    if (!validFile(f)) throw httpErr(400, 'Bad company file name');
    const c = this.company(f);
    if (!c) { if (opts && opts.allowNew) return { file: f, owner: me.username, role: 'owner', keys: { owner: me.username, members: {} }, isNew: true }; throw httpErr(404, 'That company was not found.'); }
    const keys = { ...c.keys, owner: c.keys.owner || c.owner, members: c.keys.members || {} };
    if (c.owner === me.username) return { file: f, owner: c.owner, role: 'owner', keys, version: c.version };
    const m = keys.members[me.username];
    if (!m || m.role === 'owner') throw httpErr(403, 'You don\'t have access to this company (any more).');
    if (!m.key) { const ou = this.findUser(c.owner) || {}; throw httpErr(403, 'This company is still being shared with you. It opens after ' + (ou.name || c.owner) + (m.again ? ' gives you access again in Ledger Desk.' : ' next opens Ledger Desk.')); }
    return { file: f, owner: c.owner, role: m.role, keys, version: c.version };
  }
  entryFor(me, c) {
    const keys = c.keys, mine = (keys.members || {})[me.username], ou = this.findUser(c.owner) || { name: c.owner };
    return { file: c.file, saved: Number(String(c.version || '').split('-')[0]) || 0, hdr: c.hdr ? JSON.parse(c.hdr) : null, owner: c.owner, ownerName: ou.name || c.owner, role: c.owner === me.username ? 'owner' : mine.role, key: mine ? mine.key : null, shared: Object.keys(keys.members || {}).filter(n => n !== c.owner).length };
  }
  listCompanies(me) {
    const out = [];
    for (const r of this.rows('SELECT file, owner, keys, hdr, version FROM companies')) {
      const c = { ...r, keys: JSON.parse(r.keys) };
      if (!c.hdr) continue;
      if (c.owner === me.username) out.push(this.entryFor(me, c));
      else { const m = (c.keys.members || {})[me.username]; if (m && m.role !== 'owner') { const e = this.entryFor(me, c); if (!e.key) e.hdr = null; out.push(e); } }
    }
    return out;
  }
  currentFile(u, list) {
    list = list || this.listCompanies(u); const want = this.usettings(u).current;
    if (want && list.some(c => c.file === want)) return want;
    const mine = list.find(c => c.role === 'owner'); return mine ? mine.file : list.length ? list[0].file : null;
  }

  /* --- the AI PC (Ledger Desk AI connects here and answers AI requests) --- */
  aiSocket() { return this.ctx.getWebSockets('ai')[0] || null; }
  async aiCall(path, body, timeout = 300e3, from = {}) {   // from: { user, app } only for the busy gauge (ledger-load.js); memory only, never logged
    const ws = this.aiSocket(); if (!ws) throw httpErr(503, 'The AI PC is not connected right now. Try again later.');
    const id = rnd(8).toString('hex');
    return new Promise((resolve, reject) => {
      const to = setTimeout(() => { this.ai.pending.delete(id); reject(httpErr(504, 'The AI took too long to answer.')); }, timeout);
      this.ai.pending.set(id, { resolve, reject, to, path, user: from.user || '', app: from.app || '', at: now(), conn: this.ai.conn || 0 });
      const urgent = from.app === 'hotel';   // somebody is waiting at a front desk: the AI PC (version 4) takes it before other jobs that are still waiting
      try { ws.send(JSON.stringify({ t: 'job', id, path, body, ...(urgent ? { urgent: true } : {}) })); }
      catch { clearTimeout(to); this.ai.pending.delete(id); reject(httpErr(503, 'The AI PC disconnected. Try again.')); }
    });
  }
  // The AI PC asks for the list it may train on (see ai-train/README.md). Only the AI PC's own key gets a socket here, so only the owner's PC can ask.
  //   kind 'hotel'  -> the masked "what staff asked" lists of every active hotel, merged (hotel-train.js: no names, no numbers, no hotel names, no answers)
  //   kind 'ledger' -> never from here: the books are locked in the owner's browser and this server cannot read them. The owner sends them from the Ledger Desk AI screen instead (/api/ai/train-books).
  // At most once a minute and 12 times an hour; the answer is capped (6000 questions). Nothing is kept here and no content is logged.
  async trainExport(ws, m) {
    const reply = o => { try { ws.send(JSON.stringify({ t: 'train-data', id: String(m.id || '').slice(0, 40), kind: m.kind, ...o })); } catch (e) { /* gone */ } };
    if (m.kind === 'ledger') return reply({ ok: false, error: 'The books are locked on the website, so it cannot list them. In Ledger Desk open the AI screen and press "Teach my AI PC from these books".' });
    if (m.kind !== 'hotel' && m.kind !== 'replies') return reply({ ok: false, error: 'Unknown kind.' });
    const rk = m.kind === 'replies' ? 'train_rl_replies' : 'train_rl';   // each list has its own limit: "Train AI" fetches both one after the other
    const t = now(), st = (() => { try { return JSON.parse((this.one("SELECT v FROM cfg WHERE k=?", rk) || { v: '[]' }).v).filter(x => x > t - 36e5); } catch (e) { return []; } })();
    if (st.length && t - st[st.length - 1] < 60e3) return reply({ ok: false, error: 'Asked too often. Wait a minute.' });
    if (st.length >= 12) return reply({ ok: false, error: 'Asked too often. Try again in an hour.' });
    st.push(t); this.sql.exec("INSERT OR REPLACE INTO cfg(k,v) VALUES(?,?)", rk, JSON.stringify(st));
    const lists = [];
    try {
      const dr = await this.env.HOTEL.get(this.env.HOTEL.idFromName('directory')).fetch(new Request('https://trivedipos.com/hotel/api/internal/hotels', { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } }));
      for (const h of ((await dr.json()).hotels || []).filter(x => !x.private).slice(0, 500)) {   // a private hotel is never part of training, AI consent or not
        try { const r = await this.env.HOTEL.get(this.env.HOTEL.idFromName('h:' + h.id)).fetch(new Request('https://trivedipos.com/hotel/api/train' + (m.kind === 'replies' ? '?kind=replies' : ''), { headers: { 'x-hd-kind': 'train' } })); if (r.ok) lists.push((await r.json()).rows || []); } catch (e) { /* that hotel is skipped */ }
      }
    } catch (e) { return reply({ ok: false, error: 'Hotel Desk could not be reached.' }); }
    const out = m.kind === 'replies' ? mergeReplies(lists) : mergeAsks(lists);
    this.log('AI PC fetched the masked ' + (m.kind === 'replies' ? 'guest message replies' : 'question list') + ' for training:', out.rows.length, 'rows');
    reply({ ok: true, rows: out.rows, hotels: out.hotels });
  }
  async webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch (e) { return; }
    if (m.t === 'status') {
      this.ai.status = m.status || null;
      this.ai.statusAt = now();
      this.ctx.waitUntil(flushForget(this).catch(() => {}));   // "delete what was learned" asked while the AI PC was off
      ws.serializeAttachment({ pdfstudioScan: m.status?.pdfstudioScan === true, reply: m.status?.reply === true, transcribe: m.status?.transcribe === true, load: m.status?.load === true, copyList: m.status?.copyList === true });   // reply: the AI PC program has the Guest Messages "Suggest reply" job
      return;
    }
    if (m.t === 'ping') { ws.send('{"t":"pong"}'); return; }
    if (m.t === 'load') { loadAnswer(this, m); return; }
    if (m.t === 'train-export') { await this.trainExport(ws, m); return; }
    if (m.t === 'start') { const w = this.ai.pending.get(m.id); if (w) { for (const x of this.ai.pending.values()) x.started = false; w.started = true; } return; }   // version 4 says which job it took (the busy gauge)
    if (m.t === 'done') { const w = this.ai.pending.get(m.id); if (!w) return; this.ai.pending.delete(m.id); clearTimeout(w.to); if (m.error) w.reject(httpErr(502, m.error)); else w.resolve(m.result); }
  }
  async webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch (e) { /* closed */ } }

  async fetch(req) {
    let res;
    try { res = await this.handle(req); }
    catch (e) { if (typeof e.code !== 'number') this.log('error:', e.stack || e.message); res = json(typeof e.code === 'number' ? e.code : 500, { error: typeof e.code === 'number' ? e.message : 'Something went wrong on the server.' }); }
    // Stay signed in: re-send ld_s / ld_t with a fresh Max-Age when a session or trusted device was renewed. Never over a cookie this answer sets itself (sign-in, sign-out).
    const more = this.outCookies.get(req);
    if (more && more.length && res.status !== 101) {
      const own = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      const add = more.filter(c => !own.some(o => o.split('=')[0] === c.split('=')[0]));
      if (add.length) { res = new Response(res.body, res); for (const c of add) res.headers.append('Set-Cookie', c); }
    }
    return res;
  }
  async handle(req) {
    const url = new URL(req.url), p = url.pathname, q = k => url.searchParams.get(k);
    const ip = req.headers.get('cf-connecting-ip') || '?';
    const body = async (limit) => { const t = await req.text(); if (t.length > (limit || 2e6)) throw httpErr(413, 'Too big'); return t; };
    const jbody = async (limit) => { const t = await body(limit); try { return JSON.parse(t || '{}'); } catch (e) { throw httpErr(400, 'Bad request'); } };

    // The AI PC connects here (owner makes its key on the Logins screen)
    if (p === '/api/ai-pc') {
      if (req.headers.get('Upgrade') !== 'websocket') return json(426, { error: 'WebSocket expected' });
      const C = this.cfg(), k = url.searchParams.get('key') || '';
      if (!C.aiKeyHash || !/^[a-f0-9]{64}$/.test(k) || sha(k) !== C.aiKeyHash) return json(403, { error: 'Wrong AI PC key' });
      for (const w of this.ctx.getWebSockets('ai')) { try { w.close(4000, 'Another AI PC connected'); } catch (e) { /* gone */ } }
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server, ['ai']); this.log('AI PC connected'); this.ai.conn = (this.ai.conn || 0) + 1;
      return new Response(null, { status: 101, webSocket: client });
    }
    // TrivediAI for Restaurant Desk: a PC program with a "Restaurant Desk AI key" (ai-openai.js). Everything under /api/tai/v1/ is answered there and goes no further,
    // so a key can never reach another route. It stands before the x-ld check because that program is not a browser page (no cookie is read, so no forged page can use it).
    if (p.startsWith('/api/tai/v1/')) return aiOpenAI(this, req, url, { json, now }, ip);
    // The restaurant PC (rest.js /api/rest/device/*): a program with its own device token, no cookie is read there either.
    { const r = await restDevice(this, req, url, { json, jbody, now, sha, rnd }, ip); if (r) return r; }
    if (req.method === 'POST' && req.headers.get('x-ld') !== '1') return json(403, { error: 'Blocked' });

    // Trivedi accounts for Store POS: the relay's own check and the store PC's device token (see pos.js)
    const H = { json, jbody, now, sha, rnd, clip, normUser, validEmail, sendMail, pwProblem, validVault, validWrap, cleanWrap, crypto: nodeCrypto, appOn, totpOk, goneBefore: e => goneBefore(this, H, e) };
    { const r = await delPublic(this, req, p, H); if (r) return r; }   // PdfStudio checks that a deletion request is real
    // A user name whose old files are still being removed from PdfStudio cannot be taken again yet
    const stillGoing = async name => { if (!pendingFor(this, name, 'pdf')) return false; await purgePdf(this); return pendingFor(this, name, 'pdf'); };
    H.stillGoing = stillGoing;
    { const r = await studioAgent(this, req, url, H); if (r) return r; }   // the owner's Mac asks for Studio work here (its own key, studio.js)
    { const r = await posPublic(this, req, url, H); if (r) return r; }
    { const r = await acctPublic(this, req, p, H, ip); if (r) return r; }
    { const r = await poscodePublic(this, req, p, H, ip); if (r) return r; }   // Store POS short code -> license key (poscode.js)
    { const r = await mathPublic(this, req, p, H, ip); if (r) return r; }   // Kids Math: kid code sign-in and kid-only sessions (math.js)   // sign up, confirm email, forgot / reset password (accounts.js)

    // ----- sign-in (no session needed) -----
    if (p === '/api/login/resolve' && req.method === 'POST') {   // "Email or user name": turns an email into the user name the sign-in value is made with (needs no session)
      const b = await jbody(); const id = String(b.id || '').trim(); this.resolves = this.resolves || {};
      const t0 = now(), hits = this.resolves[ip] = (this.resolves[ip] || []).filter(t => t > t0 - 15 * 60e3);
      if (hits.length >= 60) return json(429, { error: 'Too many tries. Wait a few minutes.' }); hits.push(t0);
      let username = normUser(id);
      if (id.includes('@')) { const m = this.usersWithEmail(id); if (m.length === 1) username = m[0].username; }
      else if (!this.findUser(username)) { const m = this.users().filter(u => (u.formerUsernames || []).includes(username)); if (m.length === 1) username = m[0].username; }   // moved to an email sign-in name
      const found = this.findUser(username);
      return json(200, { username, recName: (found && found.recName) || undefined });   // recName: after a sign-in name change, the name the recovery code's check was made with
    }
    if (p === '/api/setup-needed') return json(200, { needed: !this.one('SELECT 1 x FROM users LIMIT 1'), keyCopy: true });   // keyCopy: this is the website (the recovery code is asked for when books are opened, keys.js; the Windows Ledger Desk Server shows it at sign-up)
    if (p === '/api/invite/check' && req.method === 'POST') {
      const b = await jbody(); const locked = this.lockedFor('#invite'); if (locked) return json(429, { error: locked });
      const inv0 = this.findInvite(b.code), inv = inv0 && !inv0.friend ? inv0 : null;   // a friend's PdfStudio invite opens the sign-up page, not this one
      if (!inv) { this.noteFail('#invite'); return json(404, { error: 'This invite link is not valid. Ask the owner for a new one.' }); }
      const st = invStatus(inv);
      if (st !== 'waiting') return json(410, { error: st === 'used' ? 'This invite was already used. Sign in instead, or ask the owner for a new invite.' : st === 'expired' ? 'This invite has expired. Ask the owner for a new one.' : 'This invite was cancelled.' });
      return json(200, { ok: true, name: inv.name || '', expires: inv.expires });
    }
    if (p === '/api/invite/accept' && req.method === 'POST') {
      const b = await jbody(); const locked = this.lockedFor('#invite'); if (locked) return json(429, { error: locked });
      const inv0 = this.findInvite(b.code), inv = inv0 && !inv0.friend ? inv0 : null;
      if (!inv || invStatus(inv) !== 'waiting') { this.noteFail('#invite'); return json(410, { error: 'This invite link can\'t be used. Ask the owner for a new one.' }); }
      const username = normUser(b.username);
      if (!validUser(username)) return json(400, { error: 'Use 2–32 letters or numbers for the user name (dots, dashes and underscores are OK).' });
      if (this.findUser(username) || oldNameOfSomeone(this, username) || await stillGoing(username)) return json(400, { error: 'That user name is taken. Pick another one.' });
      const bad = pwProblem(b.auth); if (bad) return json(400, { error: bad });
      if (!validVault(b.vault) || pwProblem(b.recAuth)) return json(400, { error: 'Bad key data. Reload the page and try again.' });
      const u = { username, name: clip(b.name, 80) || inv.name || username, admin: false, created: new Date().toISOString(), lastLogin: new Date().toISOString(), invitedBy: inv.by, vault: { pw: cleanWrap(b.vault.pw), rec: cleanWrap(b.vault.rec) } };
      if (inv.pos) { u.posOnly = true; if (validEmail(inv.sentTo) && !this.emailTaken(inv.sentTo, username)) u.email = inv.sentTo.trim(); }   // made by a store owner for the Store POS back office: no Ledger Desk companies unless the site owner allows it
      this.setPw(u, b.auth); this.setRec(u, b.recAuth); this.saveUser(u);
      posAcceptInvite(this, inv, username, now());
      inv.usedBy = username; inv.usedAt = new Date().toISOString(); this.saveInvite(inv);
      if (inv.share && Array.isArray(inv.share.files)) for (const f of inv.share.files) {
        const c = validFile(f) && this.company(f); if (!c || c.owner !== inv.by) continue;
        if (!c.keys.members[username]) { c.keys.members[username] = { key: null, role: inv.share.role === 'view' ? 'view' : 'edit', pending: true, added: new Date().toISOString(), by: inv.by }; this.writeKeys(f, c.keys); }
      }
      this.log('account created from invite:', username);
      return json(200, { ok: true }, { 'Set-Cookie': cookie(this.newSession(username, req), SESSION_DAYS * 86400) });
    }
    if (p === '/api/setup' && req.method === 'POST') {
      if (this.one('SELECT 1 x FROM users LIMIT 1')) return json(403, { error: 'Already set up' });
      const b = await jbody(); const username = normUser(b.username);
      const locked = this.lockedFor('#setup'); if (locked) return json(429, { error: locked });
      if (sha('ledgerdesk-owner|' + String(b.setupCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '')) !== OWNER_SETUP_HASH) { this.noteFail('#setup'); return json(403, { error: 'That owner setup code is not right.' }); }
      if (!validUser(username)) return json(400, { error: 'Use 2–32 letters or numbers for the user name (dots, dashes and underscores are OK).' });
      const bad = pwProblem(b.auth); if (bad) return json(400, { error: bad });
      if (!validVault(b.vault) || pwProblem(b.recAuth)) return json(400, { error: 'Bad key data. Reload the page and try again.' });
      const u = { username, name: clip(b.name, 80) || username, admin: true, created: new Date().toISOString(), lastLogin: new Date().toISOString(), vault: { pw: cleanWrap(b.vault.pw), rec: cleanWrap(b.vault.rec) } };
      this.setPw(u, b.auth); this.setRec(u, b.recAuth); this.saveUser(u); this.log('first admin created:', username);
      return json(200, { ok: true }, { 'Set-Cookie': cookie(this.newSession(username, req), SESSION_DAYS * 86400) });
    }
    if ((p === '/api/recover/check' || p === '/api/recover') && req.method === 'POST') {
      const b = await jbody(); const username = normUser(b.username);
      const locked = this.lockedFor(username); if (locked) return json(429, { error: locked });
      const u = this.findUser(username);
      if (!u || u.disabled || pwProblem(b.recAuth) || !this.checkRec(u, b.recAuth)) { this.noteFail(username); this.log('recovery failed:', username); return json(401, { error: u && u.disabled ? 'This login is turned off. Ask the owner.' : 'That user name and recovery code don\'t match.' }); }
      if (p === '/api/recover/check') return json(200, { rec: u.vault.rec });
      const bad = pwProblem(b.auth); if (bad) return json(400, { error: bad });
      if (!validWrap(b.vaultPw)) return json(400, { error: 'Bad key data.' });
      delete this.fails[username];
      this.setPw(u, b.auth); u.vault = { pw: cleanWrap(b.vaultPw), rec: u.vault.rec };
      delete u.mustChange; delete u.needRecovery; delete u.booksHold; u.lastLogin = new Date().toISOString(); this.saveUser(u); this.dropSessionsOf(u.username);
      dropResetLinks(this, username); note(this, username, 'Your password was reset with your recovery code.');
      this.log(username, 'reset their password with the recovery code');
      return json(200, { ok: true }, { 'Set-Cookie': cookie(this.newSession(username, req), SESSION_DAYS * 86400) });
    }
    if (p === '/api/login' && req.method === 'POST') {
      const b = await jbody(); const username = normUser(b.username);
      const locked = this.lockedFor(username); if (locked) return json(429, { error: locked });
      const ipl = this.ipLocked(ip); if (ipl) return json(429, { error: ipl });
      const u = this.findUser(username);
      if (!this.checkPw(u, b.auth) || u.disabled) { this.noteFail(username); this.noteIpFail(ip); this.log('sign-in failed:', username, 'from', ip); return json(401, { error: u && u.disabled ? 'This login is turned off. Ask the owner.' : 'Wrong user name or password.' }); }
      delete this.fails[username];
      if (u.pending) return json(403, { error: u.emailVerified ? 'Your account is waiting for the owner\'s approval. You\'ll get an email when it\'s ready.' : 'First confirm your email: open the link we emailed you when you signed up.' });
      if (this.tfaRequired(u) && !this.isTrusted(req, u)) {
        const id = rnd(24).toString('hex'), t = this.tickets[id] = { id, user: u.username, exp: now() + 15 * 60e3, tries: 0 };
        const method = u.tfa && u.tfa.method === 'app' ? 'app' : u.email ? 'email' : 'setup';
        t.method = method;
        if (method === 'email') { try { await this.sendCode(t, u, u.email); } catch (e) { return json(e.code || 502, { error: e.message }); } }
        return json(200, { need2fa: method, ticket: id, to: method === 'email' ? maskEmail(u.email) : '', canEmail: !!u.email });
      }
      u.lastLogin = new Date().toISOString(); this.saveUser(u); this.log('signed in:', username);
      return json(200, { ok: true, vault: u.vault, needRecovery: !!u.needRecovery, noBooks: !!u.needRecovery && !this.hasBooks(u.username), escrow: !!u.escrow, needsCode: askForCode(this, u) && this.hasBooks(u.username) }, { 'Set-Cookie': cookie(this.newSession(username, req), SESSION_DAYS * 86400) });
    }
    if (p.startsWith('/api/login/2fa') && req.method === 'POST') {
      const b = await jbody(); const ipl = this.ipLocked(ip); if (ipl) return json(429, { error: ipl });
      for (const k of Object.keys(this.tickets)) if (this.tickets[k].exp < now()) delete this.tickets[k];
      const t = this.tickets[String(b.ticket || '')], u = t && this.findUser(t.user);
      if (!t || t.exp < now() || !u || u.disabled) return json(401, { error: 'That took too long. Sign in again.' });
      if (p === '/api/login/2fa/email') {
        const to = t.method === 'setup' ? String(b.email || '').trim() : u.email;
        if (!validEmail(to)) return json(400, { error: 'Type your full email address.' });
        try { await this.sendCode(t, u, to); } catch (e) { return json(e.code || 502, { error: e.message }); }
        if (t.method !== 'setup') t.method = 'email';
        return json(200, { ok: true, to: maskEmail(to) });
      }
      if (p === '/api/login/2fa') {
        const code = String(b.code || '').replace(/\D/g, '');
        let ok = false;
        if (t.method === 'app' && u.tfa && u.tfa.secret) ok = code.length === 6 && totpOk(u.tfa.secret, code);
        if (!ok && t.code && t.codeExp > now()) ok = code.length === 6 && sha(code + '|' + t.id) === t.code;
        if (!ok) { t.tries++; this.noteIpFail(ip); if (t.tries >= 5) delete this.tickets[t.id]; return json(401, { error: t.tries >= 5 ? 'Too many wrong codes. Sign in again.' : 'That code isn\'t right.' }); }
        delete this.tickets[t.id];
        if (t.method === 'setup' && this.emailTaken(t.to, u.username)) return json(400, { error: 'That email address belongs to another account. Use a different one.' });
        if (t.method !== 'app' && t.code && sha(code + '|' + t.id) === t.code) u.emailProof = t.method === 'setup' ? t.to : u.email;   // the code came back from that address
        if (t.method === 'setup') { u.email = t.to; u.tfa = { method: 'email', trusted: [] }; }
        u.tfa = u.tfa || { method: 'email', trusted: [] }; u.tfa.trusted = (u.tfa.trusted || []).filter(x => x.exp > now());
        const heads = [cookie(this.newSession(u.username, req), SESSION_DAYS * 86400)];
        if (b.trust) {   // up to 30 trusted devices (owner, Dec 21 2026: 10 filled up and pushed his own devices out); this browser's old entry is replaced, not repeated
          const old = /(?:^|;\s*)ld_t=([a-f0-9]{64})/.exec(req.headers.get('cookie') || ''); if (old) { const oh = sha(old[1]); u.tfa.trusted = u.tfa.trusted.filter(x => x.h !== oh); }
          const tok = rnd(32).toString('hex'); u.tfa.trusted.push({ h: sha(tok), exp: now() + TRUST_DAYS * 864e5, at: new Date().toISOString() }); u.tfa.trusted = u.tfa.trusted.slice(-TRUST_MAX); heads.push(trustedCookie(tok, TRUST_DAYS * 86400)); }
        u.lastLogin = new Date().toISOString(); this.saveUser(u); this.log('signed in (two-step):', u.username);
        return json(200, { ok: true, vault: u.vault, needRecovery: !!u.needRecovery, noBooks: !!u.needRecovery && !this.hasBooks(u.username), escrow: !!u.escrow, needsCode: askForCode(this, u) && this.hasBooks(u.username) }, { 'Set-Cookie': heads });
      }
      return json(404, { error: 'Not found' });
    }

    const s = this.sessionUser(req);
    if (!s) return json(401, { error: 'Please sign in again.' });
    const me = s.user;

    if (p === '/api/logout' && req.method === 'POST') { this.sql.exec('DELETE FROM sessions WHERE h=?', s.key); this.ctx.waitUntil(posKick(this, me.username).catch(() => {})); return json(200, { ok: true }, { 'Set-Cookie': cookie('', 0) }); }
    { const r = await privacyUser(this, req, p, me, H); if (r) return r; }   // activity list, and books locked until a password confirm (privacy.js)
    if (p === '/api/me') return json(200, { booksHold: !!me.booksHold, ...publicUser(me), version: VERSION, vault: me.vault, needRecovery: !!me.needRecovery, pub: me.pub || null, priv: me.priv || null, web: true, email: me.email || '', emailProved: emailProved(me), canAddHotel: canAddHotel(me), posOnly: !!me.posOnly, apps: appsOf(me), escrow: !!me.escrow, needsCode: askForCode(this, me), ownKey: saved(me), codeId: codeId(me), renewCode: !!me.renewCode, setAside: me.setAside ? setAsideCount(this, me) : 0, booksPrivacy: booksPrivacyOf(this, me).state, booksPrivacyUntil: booksPrivacyOf(this, me).until, formerUsernames: me.formerUsernames || [] });
    if (p === '/api/password' && req.method === 'POST') {
      const b = await jbody();
      if (!this.checkPw(me, b.old)) return json(400, { error: 'Your current password is not right.' });
      const bad = pwProblem(b.auth); if (bad) return json(400, { error: bad });
      if (!validWrap(b.vaultPw)) return json(400, { error: 'Bad key data. Reload the page and try again.' });
      if (b.vaultRec && !validWrap(b.vaultRec)) return json(400, { error: 'Bad key data.' });
      if (b.vaultRec && me.needRecovery) return json(403, { error: 'Unlock your books with your recovery code first.' });   // a reset link alone must not replace the code
      if (b.vaultRec) return json(410, { error: 'Reload this page, then try again.' });   // a recovery code is only replaced after it is typed back (own-key.js)
      this.setPw(me, b.auth); me.vault = { pw: cleanWrap(b.vaultPw), rec: me.vault.rec };
      delete me.mustChange; delete me.needRecovery; this.saveUser(me); this.dropSessionsOf(me.username, s.key); this.log(me.username, 'changed password');
      dropResetLinks(this, me.username); note(this, me.username, 'You changed your password.');
      return json(200, { ok: true });
    }
    if (p === '/api/recovery/new' && req.method === 'POST') {   // old pages only: this replaced the code before the new one was saved
      if (me.needRecovery) return json(403, { error: 'Unlock your books with your recovery code first.' });
      return json(410, { error: 'Reload this page, then make the new code again.' });
    }
    if (p === '/api/vault/reopen' && req.method === 'POST') {   // after a reset: hand this signed-in person their own books key back, so the new password opens the books (no recovery code)
      if (!me.needRecovery) return json(400, { error: 'Not needed' });
      let dek = null; try { dek = await escrowDekOf(this, H, me); } catch (e) { dek = null; }
      return json(200, { dek, noBooks: !this.hasBooks(me.username) });
    }
    if (p === '/api/vault/restart' && req.method === 'POST') {
      const b = await jbody();
      if (!me.needRecovery) return json(400, { error: 'Not needed' });
      if (!this.checkPw(me, b.old)) return json(400, { error: 'Your current password is not right.' });
      const bad = pwProblem(b.auth); if (bad) return json(400, { error: bad });
      if (!validVault(b.vault) || pwProblem(b.recAuth)) return json(400, { error: 'Bad key data.' });
      // old books can't be opened any more: set them aside (renamed owner), not deleted
      const aside = stamp();
      this.sql.exec("UPDATE companies SET owner = '#locked:' || owner || ':' || ? WHERE owner=?", aside, me.username);
      startOver(this, me, aside);
      this.setPw(me, b.auth); this.setRec(me, b.recAuth); me.vault = { pw: cleanWrap(b.vault.pw), rec: cleanWrap(b.vault.rec) };
      delete me.mustChange; delete me.needRecovery; dropResetLinks(this, me.username); dropSnapsOfUser(this, me.username); note(this, me.username, 'You started over with a new password and a new key.'); this.saveUser(me); this.dropSessionsOf(me.username, s.key); this.log(me.username, 'started over with a new key (lost recovery code)');
      return json(200, { ok: true });
    }
    { const r = await delUser(this, req, p, me, H); if (r) return r; }   // "Delete my account" (account-delete.js)
    if (me.needRecovery && p !== '/api/ai/status') return json(403, { error: 'Unlock your books with your recovery code first.' });
    { const r = await poscodeAdmin(this, req, p, me, H); if (r) return r; }   // the site owner makes Store POS short codes (poscode.js)
    { const r = await ownKeyUser(this, req, p, me, H); if (r) return r; }   // recovery code saved -> the website's copy of the key is erased (own-key.js)
    { const r = await acctUser(this, req, p, me, H); if (r) return r; }   // app switches, sign-in name (accounts.js)
    { const r = await posUser(this, req, url, me, s, H); if (r) return r; }
    { const r = await mathUser(this, req, p, me, H); if (r) return r; }   // Number Hop Math (trivedipos.com/math)
    { const r = await restUser(this, req, url, me, H, ip); if (r) return r; }   // Restaurant Desk: places, people, daily totals, connecting a PC (rest.js)
    { const r = await boUser(this, req, p, me, H); if (r) return r; }   // Back Office: the owner's cash accounting per hotel (trivedipos.com/office)
    { const r = await aiUser(this, req, p, me, H); if (r) return r; }   // TrivediAI: chat answered on the owner's Mac (trivedipos.com/ai)
    { const r = await studioUser(this, req, p, me, H); if (r) return r; }   // Studio: the site owner's jobs on his own Mac (trivedipos.com/studio)

    // ----- books (only locked files go in or out) -----
    if (p === '/api/companies') { const list = this.listCompanies(me); return json(200, { list, current: this.currentFile(me, list), hist: 1 }); }   // hist: this server keeps the change history
    { const r = await histUser(this, req, url, me, H); if (r) return r; }
    if (p === '/api/companies/current' && req.method === 'POST') { const b = await jbody(); this.access(me, b.file); this.setUsettings(me, { current: b.file }); return json(200, { ok: true }); }
    if (p === '/api/companies/create' && req.method === 'POST') {
      if (me.posOnly) return json(403, { error: 'This login was made for the Store POS back office. Ask the owner to turn on Ledger Desk for you.' });
      const text = await body(80e6), file = q('file'), key = req.headers.get('x-ld-key');
      if (!validFile(file)) throw httpErr(400, 'Bad company file name');
      if (!validEnvelope(text)) throw httpErr(400, 'Only locked company files can be stored.');
      if (!validKey(key)) throw httpErr(400, 'Missing the company key. Reload the page and try again.');
      if (this.company(file)) throw httpErr(409, 'That company already exists');
      this.sql.exec('INSERT INTO companies(file, owner, keys) VALUES(?,?,?)', file, me.username, JSON.stringify({ owner: me.username, members: { [me.username]: { key, role: 'owner', added: new Date().toISOString() } } }));
      const version = this.saveBooks(file, text); this.log(me.username, 'created company', file);
      return json(200, { file, version });
    }
    { const r = await snapUser(this, req, url, me, H); if (r) return r; }   // "Snap receipt": locked photos waiting for the books to be opened (ledger-snap.js)
    // Photos kept with a company's entries (scanned bills and receipts). Each one is locked in the browser with its own key,
    // and that key is inside the locked books: this server stores the locked bytes only and can't look at them.
    if (p === '/api/attach') {
      const file = q('file');
      if (req.method === 'GET') {
        this.access(me, file);
        const id = q('id') || '', text = /^[a-f0-9]{24}$/.test(id) ? this.getBlob('att:' + file + ':' + id) : null;
        return text ? json(200, JSON.parse(text)) : json(404, { error: 'That photo was not found.' });
      }
      if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });
      const editAccess = () => { if (this.access(me, file).role === 'view') throw httpErr(403, 'You can only view this company. The photo was not saved.'); };
      editAccess();
      const b = await jbody(2e6);
      editAccess();
      if (!b || typeof b.iv !== 'string' || !/^[A-Za-z0-9+/=]{16}$/.test(b.iv) || typeof b.ct !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.ct)) return json(400, { error: 'Only locked photos can be saved.' });
      const prefix = 'att:' + file + ':';
      // Restoring a backup sends each photo with the id the books already know it by. One that is still here is left as it is.
      if (b.id !== undefined && !/^[a-f0-9]{24}$/.test(String(b.id))) return json(400, { error: 'Bad photo id.' });
      if (b.id && this.one('SELECT 1 x FROM blobs WHERE name=? LIMIT 1', prefix + b.id)) return json(200, { id: b.id, had: true });
      if (this.one('SELECT COUNT(DISTINCT name) n FROM blobs WHERE substr(name,1,?)=?', prefix.length, prefix).n >= ATTACH_MAX) return json(409, { error: 'This company has the most photos it can keep.' });
      const id = b.id || rnd(12).toString('hex');
      this.putBlob(prefix + id, JSON.stringify({ iv: b.iv, ct: b.ct }));
      return json(200, { id });
    }
    // Remove photos whose entry was deleted. The browser asks only after the books without them are saved (ledger/app/photos.js).
    if (p === '/api/attach/delete' && req.method === 'POST') {
      const b = await jbody();
      if (this.access(me, b?.file).role === 'view') return json(403, { error: 'You can only view this company.' });
      const ids = Array.isArray(b.ids) ? b.ids.slice(0, 500).filter(id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id)) : [];
      for (const id of ids) this.sql.exec('DELETE FROM blobs WHERE name=?', 'att:' + b.file + ':' + id);
      return json(200, { ok: true, removed: ids.length });
    }
    if (p === '/api/companies/delete' && req.method === 'POST') {
      const b = await jbody();
      const a = this.access(me, b?.file);
      if (a.role !== 'owner') return json(403, { error: 'Only the company owner can delete it.' });
      if (typeof b.version !== 'string' || a.version !== b.version) {
        return json(409, { error: 'The books changed. Reload Ledger Desk and review the company before deleting it.' });
      }
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM blobs WHERE name=? OR name IN (SELECT 'conflict:' || id FROM conflicts WHERE file=?)", 'books:' + a.file, a.file);
        this.sql.exec('DELETE FROM conflicts WHERE file=?', a.file);
        this.sql.exec('DELETE FROM blobs WHERE substr(name,1,?)=?', ('att:' + a.file + ':').length, 'att:' + a.file + ':');
        this.sql.exec('DELETE FROM companies WHERE file=?', a.file);
        dropHistory(this, a.file); dropSnapsOfCompany(this, a.file);
        forgetCompany(this, a.file);
        this.sql.exec("UPDATE usettings SET data=json_remove(data,'$.current') WHERE json_extract(data,'$.current')=?", a.file);
        this.log(me.username, 'deleted company', a.file);
      });
      return json(200, { ok: true });
    }
    if (p === '/api/books') { const a = this.access(me, q('file')); return json(200, { text: this.getBlob('books:' + a.file), version: a.version || null, role: a.role }); }
    if (p === '/api/books/version') return json(200, { version: this.access(me, q('file')).version || null });
    if (p === '/api/books/save' && req.method === 'POST') {
      const editAccess = () => {
        const a = this.access(me, q('file'));
        if (a.role === 'view') throw httpErr(403, 'You can only view this company. Your change was not saved.');
        return a;
      };
      editAccess();
      const { env: text, hist } = unpackSave(await body(80e6));
      const a = editAccess();
      if (!validEnvelope(text)) return json(400, { error: 'Only locked books can be saved.' });
      const have = a.version || null, want = q('if') || null;
      if (have !== want) {
        const cid = this.sql.exec('INSERT INTO conflicts(username,file,at) VALUES(?,?,?) RETURNING id', me.username, a.file, now()).one().id;
        this.putBlob('conflict:' + cid, text); this.log(me.username, 'save conflict on', a.file);
        return json(200, { conflict: true, text: this.getBlob('books:' + a.file), version: have });
      }
      return this.ctx.storage.transactionSync(() => {
        keepCopy(this, a); if (hist) addHist(this, a.file, a.keys, me.username, hist);
        return json(200, { ok: true, version: this.saveBooks(a.file, text) });
      });
    }
    // ----- sharing -----
    if (p === '/api/me/keys' && req.method === 'POST') {
      const b = await jbody(20000);
      if (!/^[A-Za-z0-9+/=]{300,1200}$/.test(b.pub || '') || !b.priv || !/^[A-Za-z0-9+/=]{16}$/.test(b.priv.iv || '') || !/^[A-Za-z0-9+/=]{500,6000}$/.test(b.priv.ct || '')) return json(400, { error: 'Bad key data' });
      if (me.pub && !b.replace) return json(409, { error: 'Keys already set' });
      me.pub = b.pub; me.priv = { iv: b.priv.iv, ct: b.priv.ct }; this.saveUser(me);
      return json(200, { ok: true });
    }
    if (p === '/api/share/pending') {
      const out = [], approvals = [];
      for (const r of this.rows('SELECT file, keys FROM companies WHERE owner=?', me.username)) {
        const k = JSON.parse(r.keys);
        Object.entries(k.members || {}).forEach(([n, m]) => { const u = this.findUser(n); if (!m.key && n !== me.username && u && u.pub && !u.disabled) (m.again ? approvals : out).push({ file: r.file, username: n, name: u.name || n, role: m.role, at: m.again || '' }); });
      }
      return json(200, { pending: out, approvals });   // approvals: they started over, so the owner is asked first
    }
    if (p === '/api/users/lookup') {
      const u = this.findUser(q('username'));
      if (!u || u.disabled || u.username === me.username) return json(404, { error: 'There is no other login with that user name.' });
      if (!u.pub) return json(409, { error: u.username + ' needs to sign in to Ledger Desk once before you can share with them.' });
      return json(200, { username: u.username, name: u.name || u.username, pub: u.pub });
    }
    if (p === '/api/share/list') {
      const a = this.access(me, q('file'));
      if (a.role !== 'owner') return json(403, { error: 'Only the owner can see who has access.' });
      const members = Object.entries(a.keys.members).filter(([n, m]) => n !== a.owner && m.role !== 'owner').map(([n, m]) => { const u = this.findUser(n) || {}; return { username: n, name: u.name || n, role: m.role, added: m.added || '', disabled: !!u.disabled, pending: !m.key, again: !!m.again }; });
      return json(200, { members });
    }
    if (p.startsWith('/api/share/') && req.method === 'POST') {
      const b = await jbody(90e6); const a = this.access(me, b.file);
      if (p === '/api/share/leave') {
        if (a.role === 'owner') return json(400, { error: 'You own this company.' });
        delete a.keys.members[me.username]; this.writeKeys(a.file, a.keys); return json(200, { ok: true });
      }
      if (a.role !== 'owner') return json(403, { error: 'Only the owner can change who has access.' });
      if (p === '/api/share/add') {
        const u = this.findUser(b.username);
        if (!u || u.username === me.username || u.disabled) return json(404, { error: 'There is no other login with that user name.' });
        if (!ROLES.includes(b.role) || !validKey(b.key)) return json(400, { error: 'Bad sharing data' });
        if ((a.keys.members[u.username] || {}).again && b.approve !== true) return json(409, { error: (u.name || u.username) + ' reset their password and started over. Use “Give access again” after you have checked it was really them.' });
        a.keys.members[u.username] = { key: b.key, role: b.role, added: new Date().toISOString(), by: me.username };
        this.writeKeys(a.file, a.keys); this.log(me.username, 'shared a company with', u.username, '(' + b.role + ')');
        return json(200, { ok: true });
      }
      if (p === '/api/share/role') {
        const m = a.keys.members[normUser(b.username)];
        if (!m || m.role === 'owner' || !ROLES.includes(b.role)) return json(400, { error: 'Bad sharing data' });
        m.role = b.role; this.writeKeys(a.file, a.keys); return json(200, { ok: true });
      }
      if (p === '/api/share/remove') {
        const n = normUser(b.username);
        if (!a.keys.members[n] || n === a.owner) return json(400, { error: 'That person doesn\'t have access.' });
        delete a.keys.members[n]; this.writeKeys(a.file, a.keys); return json(200, { ok: true });
      }
      if (p === '/api/share/rekey') {
        if (!validEnvelope(b.env)) return json(400, { error: 'Only locked books can be saved.' });
        if ((a.version || null) !== (b.if || null)) return json(409, { error: 'The books changed while re-locking. Try again.' });
        const keys = b.keys || {}, allowed = new Set([a.owner].concat(Object.keys(a.keys.members)));
        if (!validKey(keys[a.owner]) || Object.keys(keys).some(n => !allowed.has(n) || !validKey(keys[n]))) return json(400, { error: 'Bad key data' });
        const members = {};
        // someone waiting for the owner's OK (they started over) never gets the key by way of a re-key, and stays on the list
        Object.keys(keys).forEach(n => { const old = a.keys.members[n] || {}; members[n] = old.again ? { ...old, key: null } : { key: keys[n], role: n === a.owner ? 'owner' : (old.role || 'view'), added: old.added || new Date().toISOString(), by: old.by }; });
        for (const [n, m] of Object.entries(a.keys.members)) if (m.again && !members[n]) members[n] = m;
        keepCopy(this, a, 'rekey');   // locked with the old key, which the new record still holds
        this.writeKeys(a.file, { owner: a.owner, members, ...nextKeys(a.keys, b.old) }); const version = this.saveBooks(a.file, b.env);
        this.log(me.username, 'gave a company a new key');
        return json(200, { ok: true, version });
      }
    }
    // ----- company files waiting to come in: not used on the website -----
    if (p === '/api/import/list') return json(200, { files: [] });
    if (p.startsWith('/api/import/')) return json(404, { error: 'Not available on the website' });

    // ----- AI (answered by the owner's AI PC) -----
    { const r = await myMenu(this, req, p, me, H); if (r) return r; }   // each person's own order of the left-hand menu (my-menu.js)
    { const r = await aiConsentUser(this, req, url, me, H); if (r) return r; }   // "Use the AI computer for my documents", per person per company (ai-consent.js)
    { const r = aiGate(this, req, p, me, H); if (r) return r; }
    { const r = await aiLoadUser(this, req, url, me, H); if (r) return r; }   // the busy gauge: not AI use, sends nothing from the books
    { const r = await payeeLookupUser(this, req, url, me, H); if (r) return r; }   // "Look up payees": internet look-up on the owner's Mac (payee-lookup.js)
    if (p === '/api/ai/status') {
      if (!this.aiSocket()) return json(200, { ok: false, reason: 'The AI PC is not connected.', gemini: { available: false, on: false }, payeeLookup: payeeReady(this).ok });
      const st = this.ai.status || { ok: true, hasText: true, hasVision: true };
      return json(200, { ...st, busy: this.ai.pending.size, gemini: { available: false, on: false }, payeeLookup: payeeReady(this).ok });
    }
    if (p === '/api/me/2fa') {
      const C = this.cfg();
      if (req.method !== 'POST') return json(200, { method: me.tfa && me.tfa.method || '', email: me.email || '', required: !!C.require2fa, trusted: ((me.tfa && me.tfa.trusted) || []).filter(t => t.exp > now()).length, canEmail: !!(C.mail && C.mail.user) });
      const b = await jbody();
      if (b.action === 'off') { if (C.require2fa) return json(400, { error: 'The owner requires two-step sign-in for everyone.' }); delete me.tfa; this.saveUser(me); return json(200, { ok: true }); }
      if (b.action === 'forget') { if (me.tfa) me.tfa.trusted = []; this.saveUser(me); return json(200, { ok: true }); }
      if (b.action === 'email-send') {
        const to = String(b.email || '').trim(); if (!validEmail(to)) return json(400, { error: 'Type your full email address.' });
        if (this.emailTaken(to, me.username)) return json(400, { error: 'That email address belongs to another account. Use a different one.' });
        const t = this.setup2fa[me.username + ':email'] = { id: rnd(8).toString('hex') };
        try { await this.sendCode(t, me, to); } catch (e) { return json(e.code || 502, { error: e.message }); }
        return json(200, { ok: true });
      }
      if (b.action === 'email-confirm') {
        const was = String(me.email || '').toLowerCase();
        const t = this.setup2fa[me.username + ':email']; if (t && this.emailTaken(t.to, me.username)) return json(400, { error: 'That email address belongs to another account. Use a different one.' });
        if (!t || !t.code || t.codeExp < now() || sha(String(b.code || '').replace(/\D/g, '') + '|' + t.id) !== t.code) return json(400, { error: 'That code isn\'t right.' });
        me.email = t.to; me.emailProof = t.to; me.tfa = { method: 'email', trusted: (me.tfa && me.tfa.trusted) || [] }; delete this.setup2fa[me.username + ':email']; this.saveUser(me);
        if (was !== t.to.toLowerCase()) { dropResetLinks(this, me.username); note(this, me.username, 'Your e-mail address was set to ' + t.to + '.'); }
        return json(200, { ok: true });
      }
      if (b.action === 'app-start') { const secret = b32enc(rnd(20)); this.setup2fa[me.username + ':app'] = secret; return json(200, { secret, uri: 'otpauth://totp/' + encodeURIComponent('Trivedi:' + (me.email || me.username)) + '?secret=' + secret + '&issuer=Trivedi' }); }
      if (b.action === 'app-confirm') {
        const secret = this.setup2fa[me.username + ':app']; if (!secret || !totpOk(secret, String(b.code || '').replace(/\D/g, ''))) return json(400, { error: 'That code isn\'t right. Check the time on your phone is set automatically.' });
        me.tfa = { method: 'app', secret, trusted: (me.tfa && me.tfa.trusted) || [] }; delete this.setup2fa[me.username + ':app']; this.saveUser(me);
        return json(200, { ok: true });
      }
      return json(400, { error: 'Bad request' });
    }
    if (p === '/api/ai/pdfstudio/ask') return pdfAsk(this, req, me, { json, jbody, now });   // "Ask AI" in PdfStudio (pdf-intent.js)
    if (p === '/api/ai/pdfstudio/status' || p === '/api/ai/pdfstudio/scan') {
      if (!me.admin) return json(403, { error: 'Only the owner can use the AI PC in PdfStudio.' });
      const scan = p.endsWith('/scan');
      if (req.method !== (scan ? 'POST' : 'GET')) return json(405, { error: 'Method not allowed.' });
      const ai = this.aiSocket();
      if (!ai) return json(503, { error: 'The AI PC is offline. Start Ledger Desk AI on the PC and try again.' });
      if (ai.deserializeAttachment()?.pdfstudioScan !== true) return json(503, { error: 'Update Ledger Desk AI on the AI PC and make sure its local vision model is ready.' });
      if (!scan) return json(200, { ok: true });
      if (this.ai.pending.size) return json(409, { error: 'The AI PC is busy. Try again when its current job finishes.' });
      const b = await jbody(1_600_000);
      if (!b || !['cleanup', 'extract'].includes(b.task) || typeof b.image !== 'string' || b.image.length > 1_500_000
          || !b.image.startsWith('/9j/') || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.image) || b.image.length % 4) {
        return json(400, { error: 'Send one JPEG page and choose cleanup or extraction.' });
      }
      if (this.ai.pending.size) return json(409, { error: 'The AI PC is busy. Try again when its current job finishes.' });
      return json(200, await this.aiCall(p, { task: b.task, image: b.image }, 100e3, { user: me.username, app: 'pdf' }));
    }
    if (p === '/api/me/ai' && req.method === 'POST') return json(200, { ok: true, provider: 'local' });
    // The owner (in the browser, with the books unlocked) sends his own categorized transactions to HIS AI PC so it can learn his bookkeeping.
    // This server only passes them along (like /api/ai/categorize): nothing is stored here, only the count is logged. The AI PC keeps them in a local folder.
    if (p === '/api/ai/train-books' && req.method === 'POST') {
      if (!me.admin) return json(403, { error: 'Only the owner can teach the AI PC from the books.' });
      const b = await jbody(3e6), t = now(); this.trainHits = (this.trainHits || []).filter(x => x > t - 36e5);
      if (this.trainHits.length >= 40) return json(429, { error: 'Too many sends this hour. Try again later.' });
      const company = clip(b.company, 80), cats = (Array.isArray(b.categories) ? b.categories : []).slice(0, 400).map(c => ({ name: clip(c && c.name, 80), type: clip(c && c.type, 12) })).filter(c => c.name);
      const pairs = (Array.isArray(b.pairs) ? b.pairs : []).slice(0, 3000).map(x => ({ date: /^\d{4}-\d{2}-\d{2}$/.test(String(x && x.date)) ? x.date : '', payee: clip(x && x.payee, 120), memo: clip(x && x.memo, 160), amount: Math.round((Number(x && x.amount) || 0) * 100) / 100, account: clip(x && x.account, 80), accountKind: clip(x && x.accountKind, 20), bankDeposit: !!(x && x.bankDeposit), category: clip(x && x.category, 80) })).filter(x => x.payee && x.category);
      if (!pairs.length || !cats.length) return json(400, { error: 'There are no categorized transactions to send.' });
      this.trainHits.push(t);
      const file = String(b.file || ''), no = trainAllowed(this, me, file);
      if (no) return json(403, { error: no });
      trained(this, file);
      const out = await this.aiCall('/api/ai/train-collect', { company, file, categories: cats, pairs, reset: !!b.reset }, 90e3, { user: me.username });
      this.log(me.username, 'sent', pairs.length, 'categorized transactions to the AI PC for training (not kept on the website)');
      return json(200, { ok: true, saved: Number(out && out.saved) || 0, total: Number(out && out.total) || 0 });
    }
    // Voice to text on the AI PC (speech.js): any signed-in Ledger Desk login. GET .../status says if the microphone button may be shown.
    if (p === '/api/ai/transcribe/status' && req.method === 'GET') return json(200, { can: SPEECH.speechReady(this) });
    if (p === '/api/ai/transcribe' && req.method === 'POST') {
      const b = await jbody(SPEECH.BODY_LIMIT);
      try { return json(200, { ...(await SPEECH.transcribe(this, me.username, b)), by: 'local' }); }
      catch (e) { return json(typeof e.code === 'number' ? e.code : 502, { error: e.message, ...(e.off ? { off: true } : {}), ...(e.update ? { update: true } : {}) }); }
    }
    if (p.startsWith('/api/ai/') && req.method === 'POST') {
      const b = await jbody(p === '/api/ai/check' || p === '/api/ai/document' || p === '/api/ai/statement-page' ? 15e6 : 3e6);
      if (!['/api/ai/categorize', '/api/ai/ask', '/api/ai/check', '/api/ai/explain', '/api/ai/review', '/api/ai/document', '/api/ai/statement-page'].includes(p)) return json(404, { error: 'Not found' });
      const out = await this.aiCall(p, b, undefined, { user: me.username }); out.by = 'local';
      return json(200, out);
    }

    // ----- owner only: manage logins -----
    if (p.startsWith('/api/admin/')) {
      if (!me.admin) return json(403, { error: 'Only the owner can do this.' });
      { const r = await acctAdmin(this, req, p, me, { ...H, json, jbody }); if (r) return r; }   // approve / deny sign-ups, app switches
      const C = this.cfg();
      if (p === '/api/admin/users') return json(200, { waitingForCode: waitingCount(this), otherCopies: otherCopiesCount(this), users: this.users().map(u => ({ ...publicUser(u), companies: this.one('SELECT COUNT(*) n FROM companies WHERE owner=?', u.username).n, posOnly: !!u.posOnly, email: u.email || '', tfa: u.tfa && u.tfa.method || '', pending: !!u.pending, emailVerified: !!u.emailVerified, wants: u.wants || '', apps: appsOf(u) })) });
      if (p === '/api/admin/invites') return json(200, { require2fa: !!C.require2fa, mailFrom: C.mail && C.mail.user ? C.mail.user : '', publicUrl: '', tailscaleInvite: '', aiPc: { connected: !!this.aiSocket(), hasKey: !!C.aiKeyHash, status: this.ai.status || null }, invites: this.invites().reverse().map(i => ({ id: i.id, name: i.name, note: i.note, sentTo: i.sentTo || '', shares: i.share ? i.share.files.length : 0, shareRole: i.share ? i.share.role : '', created: i.created, expires: i.expires, status: invStatus(i), usedBy: i.usedBy || '', usedAt: i.usedAt || '' })) });
      if (p === '/api/admin/invite' && req.method === 'POST') {
        const b = await jbody();
        const days = Math.min(30, Math.max(1, Math.round(Number(b.days) || 7)));
        const code = rnd(24).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        const inv = { id: rnd(6).toString('hex'), hash: sha(code), name: clip(b.name, 80), note: clip(b.note, 120), by: me.username, created: new Date().toISOString(), expires: now() + days * 864e5 };
        if (b.share && Array.isArray(b.share.files) && b.share.files.length) {
          const files = b.share.files.filter(f => { const c = validFile(f) && this.company(f); return c && c.owner === me.username; }).slice(0, 200);
          if (files.length) inv.share = { files, role: b.share.role === 'view' ? 'view' : 'edit' };
        }
        this.saveInvite(inv); this.log(me.username, 'created an invite for', inv.name || '(no name)');
        return json(200, { id: inv.id, code, expires: inv.expires, publicUrl: '', tailscaleInvite: '', mailFrom: C.mail && C.mail.user ? C.mail.user : '' });
      }
      if (p === '/api/admin/mail' && req.method === 'POST') {
        const b = await jbody();
        if (b.off) { delete C.mail; this.setCfg(C); return json(200, { ok: true }); }
        const user = String(b.email || '').trim(), pass = String(b.password || '').replace(/\s+/g, '');
        if (!validEmail(user)) return json(400, { error: 'Type the full email address, like you@gmail.com.' });
        const gmail = /@(gmail|googlemail)\.com$/i.test(user);
        const host = String(b.host || (gmail ? 'smtp.gmail.com' : '')).trim(), port = Number(b.port || 465);
        if (!host || !/^[A-Za-z0-9.-]+$/.test(host)) return json(400, { error: 'For an email address that isn\'t Gmail, also type its outgoing (SMTP) server, for example smtp.office365.com.' });
        const mail = { user, from: user, host, port, pass: pass || (C.mail && C.mail.user === user ? C.mail.pass : '') };
        if (!mail.pass) return json(400, { error: 'Type the app password.' });
        try { await sendMail(mail, { to: user, fromName: 'Ledger Desk', subject: 'Ledger Desk can send email now', text: 'This is a test from Ledger Desk on trivedipos.com. Invites you send from the Logins screen will come from this address.\n' }); }
        catch (e) { return json(400, { error: e.message }); }
        C.mail = mail; this.setCfg(C); this.log(me.username, 'set up invite email from', user);
        return json(200, { ok: true });
      }
      if (p === '/api/admin/invite/email' && req.method === 'POST') {
        const b = await jbody();
        if (!C.mail || !C.mail.user) return json(400, { error: 'Set up email sending first (Logins › Email for invites).' });
        const to = String(b.to || '').trim(); if (!validEmail(to)) return json(400, { error: 'That email address doesn\'t look right.' });
        const r = this.one('SELECT data FROM invites WHERE id=?', String(b.id || '')); const inv = r && JSON.parse(r.data);
        if (!inv || invStatus(inv) !== 'waiting') return json(400, { error: 'That invite can\'t be used any more.' });
        const text = String(b.text || '').slice(0, 5000); if (text.indexOf('/invite?code=') < 0) return json(400, { error: 'Bad invite message' });
        try { await sendMail(C.mail, { to, fromName: (me.name || me.username) + ' (Ledger Desk)', subject: clip(b.subject, 150) || 'Your Ledger Desk invite', text }); }
        catch (e) { return json(502, { error: 'The email was not sent: ' + e.message }); }
        inv.sentTo = to; inv.sentAt = new Date().toISOString(); this.saveInvite(inv);
        return json(200, { ok: true });
      }
      if (p === '/api/admin/invite/cancel' && req.method === 'POST') {
        const b = await jbody(); const r = this.one('SELECT data FROM invites WHERE id=?', String(b.id || '')); if (!r) return json(404, { error: 'No such invite' });
        const inv = JSON.parse(r.data); inv.revoked = true; this.saveInvite(inv); return json(200, { ok: true });
      }
      if (p === '/api/admin/settings' && req.method === 'POST') { const b = await jbody(); if (typeof b.require2fa === 'boolean') C.require2fa = b.require2fa; this.setCfg(C); return json(200, { ok: true }); }
      if (p === '/api/admin/ai-key' && req.method === 'POST') {   // a new key for the AI PC (shown once)
        const key = rnd(32).toString('hex'); C.aiKeyHash = sha(key); this.setCfg(C);
        for (const w of this.ctx.getWebSockets('ai')) { try { w.close(4001, 'New AI PC key made'); } catch (e) { /* gone */ } }
        this.log(me.username, 'made a new AI PC key'); return json(200, { key });
      }
      if (p === '/api/admin/pos-only' && req.method === 'POST') { const b = await jbody(); const u = this.findUser(b.username); if (!u) return json(404, { error: 'No such login' }); if (b.value) u.posOnly = true; else delete u.posOnly; u.apps = { ...(u.apps || {}), books: !b.value }; this.saveUser(u); return json(200, { ok: true }); }
      if (p === '/api/admin/log') return json(200, { lines: this.rows('SELECT at, line FROM log ORDER BY id DESC LIMIT 300') });
      if (p === '/api/admin/deletions') return json(200, { audit: this.rows('SELECT at, by, user, what FROM del_audit ORDER BY id DESC LIMIT 200'), waiting: this.rows('SELECT user, target, before, tries, last, err FROM del_purge ORDER BY id') });
      const b = req.method === 'POST' ? await jbody() : {};
      const u = this.findUser(b.username); if (!u) return json(404, { error: 'No such login' });
      if (p === '/api/admin/2fa-reset' && req.method === 'POST') ownerReset2fa(this, u, me, H);   // e-mails them, lists it, and locks their books until they confirm
      if (p === '/api/admin/2fa-reset' && req.method === 'POST') { delete u.tfa; this.saveUser(u); connForget(this, u.username, 'the owner reset two-step sign-in'); return json(200, { ok: true }); }
      // The owner can't choose or learn anyone's password any more (Dec 21 2026): only "Send a reset link" (/api/admin/reset-link, accounts.js).
      if (p === '/api/admin/reset') return json(410, { error: 'Passwords can no longer be set for someone else. Use "Send a reset link": it goes to their own e-mail.' });
      if (p === '/api/admin/delete' && req.method === 'POST') {   // delete a login for good (only one that owns no books; what is theirs alone goes with them)
        if (u.username === me.username) return json(400, { error: 'You can\'t delete your own login.' });
        if (u.admin) return json(400, { error: 'An owner login can\'t be deleted.' });
        const owned = this.one('SELECT COUNT(*) n FROM companies WHERE owner=?', u.username).n;
        if (owned) return json(409, { error: (u.name || u.username) + ' still owns ' + owned + ' compan' + (owned === 1 ? 'y' : 'ies') + ' of books. Those books would be lost, so the login can\'t be deleted. Turn the login off instead.' });
        const blocked = await blockersFor(this, u, false);
        if (blocked.length) return json(409, { error: blocked[0] });
        const what = eraseUser(this, u, me.username, H);   // everything of theirs: see account-delete.js
        await purgePdf(this);
        this.ctx.waitUntil(Promise.all([purgeComputer(this, 'mac'), purgeComputer(this, 'pc')]).catch(() => {}));
        return json(200, { ok: true, shared: what.sharedBooksLeft || 0, stores: what.stores || 0, pending: this.rows('SELECT target FROM del_purge WHERE user=?', u.username).map(r => r.target) });
      }
      if (p === '/api/admin/disable' && req.method === 'POST') {
        if (u.username === me.username) return json(400, { error: 'You can\'t turn off your own login.' });
        u.disabled = !!b.disabled; this.saveUser(u); if (u.disabled) this.dropSessionsOf(u.username);
        return json(200, { ok: true });
      }
    }
    return json(404, { error: 'Not found' });
  }
}
