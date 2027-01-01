// Hotel Desk directory: every hotel we sell to, every login, and the master account (the seller).
// One of these runs for the whole website. Each hotel's own data lives in its own Hotel object (hotel-core.js).
//   master  = the seller: adds hotels, turns a hotel off (kill switch) and on again, can open any hotel
//   owner   = the hotel's owner: everything in the hotel, makes manager / front desk / housekeeping logins
//   manager = general manager: everything in the hotel, makes front desk / housekeeping logins
//   desk, hk = front desk, housekeeping only
//   night   = night auditor: the front desk's rights plus the night audit and the reports
//   hks     = housekeeping supervisor: the housekeeping screen (mark rooms Clean or Dirty)
// A login may also be allowed to open other hotels (u.access): it works there with the same role. The owner of several hotels
// (hotels whose ownerEmail is that owner's e-mail, plus the owner's home hotel) decides which of THEIR hotels each person can open.
// The master may also set it. Nobody can give access to a hotel they do not own.
// People sign in with their e-mail address and can reset a forgotten password by e-mail.
// Free trial (Dec 2026): anyone can start their own hotel from the sign-in screen (/auth/trial). It works fully for TRIAL_DAYS days, then
// read-only (hotel.js refuses every change) until the master turns it on for good (/master/trialEnd) or gives more days. The master gets an e-mail per trial.
import * as nc from 'node:crypto';
import { Buffer } from 'node:buffer';
import { dnrClean, dnrCanRemove } from './hotel-dnr.js';
import * as SA from './hotel-supportalert.js';   // tells the master when a private hotel lets support in

// Setup help until the hotel goes live (private hotels): while a hotel is being set up, its owner may let support (the master) set up
// rooms, room types, prices, taxes, address and phone, and nothing else (hotel-setupvisit.js). "Live" closes it.
const SETUP_DAYS = 60, AGAIN_DAYS = 30;   // live by itself 60 days after it was made; after that the owner can switch help on for 30 days
const NO_HELP = { live: 'This hotel is live: setup help is closed.', off: 'Its owner has not turned on setup help.', wait: 'Its owner has not turned on setup help.' };
const BIN_DAYS = 180;   // Deleted hotels bin (Dec 2026): a deleted hotel is kept this many days before it is erased for good
const SESSION_DAYS = 400, RESET_MIN = 60, INVITE_DAYS = 7, TRIAL_DAYS = 7, TRIALS_PER_IP_DAY = 3, TRIALS_PER_DAY = 40;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0 O 1 I L: nothing that looks like something else
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40);   // typed with or without dashes / spaces, any case
const now = () => Date.now();
const sha = s => nc.createHash('sha256').update(s).digest('hex');
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const normEmail = e => String(e || '').trim().toLowerCase();
const validEmail = s => s.length <= 120 && /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/.test(s);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const HOTEL_ROLES = ['owner', 'manager', 'desk', 'night', 'hks', 'hk'];
const ROLE_GIVE = ['manager', 'desk', 'night', 'hks', 'hk'];   // roles an owner may give a person in a hotel that is not their home
const PRIVATE_MSG = 'This hotel is private. Only its owner can let you in (Setup > Who can see my hotel).';
const VISIT_MSG = 'This hotel is private. Support cannot change logins or privacy here. Only the hotel\'s own people can.';
const LOGIN_MSG = 'That login belongs to a private hotel. Only that hotel can change it.';
const BIN_MSG = 'That hotel is in Deleted hotels. Restore it first.';
const ROLE_NAME = { master: 'Master', owner: 'Owner', manager: 'Manager', desk: 'Front desk', night: 'Night auditor', hks: 'Housekeeping supervisor', hk: 'Housekeeping' };

export class DirectoryCore {
  // opts.scrypt(password, saltHex) → hex ; opts.sendMail(cfg, {to, subject, text, fromName}) → Promise
  constructor(sql, opts) {
    this.sql = sql; this.opts = opts || {}; this.fails = {}; this.forgot = {}; this.rfails = {};
    for (const q of ['CREATE TABLE IF NOT EXISTS d_kv(k TEXT PRIMARY KEY, v TEXT)',
      'CREATE TABLE IF NOT EXISTS d_hotels(id TEXT PRIMARY KEY, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS d_users(email TEXT PRIMARY KEY, hotel TEXT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS d_sessions(h TEXT PRIMARY KEY, email TEXT NOT NULL, exp INTEGER NOT NULL, as_hotel TEXT)',
      'CREATE TABLE IF NOT EXISTS d_tokens(h TEXT PRIMARY KEY, email TEXT NOT NULL, kind TEXT, exp INTEGER NOT NULL)',
      'CREATE TABLE IF NOT EXISTS d_dnr(id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, src TEXT, gone INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL)',
      'CREATE INDEX IF NOT EXISTS d_dnr_owner ON d_dnr(owner)', 'CREATE UNIQUE INDEX IF NOT EXISTS d_dnr_src ON d_dnr(src)',
      'CREATE TABLE IF NOT EXISTS d_visits(id INTEGER PRIMARY KEY AUTOINCREMENT, hotel TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS d_log(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, who TEXT, line TEXT)']) this.sql.exec(q);
  }
  rows(q, ...p) { return this.sql.exec(q, ...p).toArray(); }
  one(q, ...p) { const r = this.rows(q, ...p); return r.length ? r[0] : null; }
  kv(k, d) { const r = this.one('SELECT v FROM d_kv WHERE k=?', k); return r ? JSON.parse(r.v) : d; }
  setKv(k, v) { this.sql.exec('INSERT OR REPLACE INTO d_kv(k,v) VALUES(?,?)', k, JSON.stringify(v)); }
  log(who, line) { this.sql.exec('INSERT INTO d_log(at,who,line) VALUES(?,?,?)', now(), who || '', String(line).slice(0, 300)); this.sql.exec('DELETE FROM d_log WHERE id < (SELECT MAX(id) - 20000 FROM d_log)'); }

  hashPw(pw, salt) { if (this.opts.scrypt) return this.opts.scrypt(String(pw), salt); return nc.scryptSync(String(pw), Buffer.from(salt, 'hex'), 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex'); }
  setPw(u, pw) { if (String(pw || '').length < 8) throw err(400, 'The password needs at least 8 characters.'); if (String(pw).length > 200) throw err(400, 'That password is too long.'); u.salt = nc.randomBytes(16).toString('hex'); u.hash = this.hashPw(pw, u.salt); }
  pwOk(u, pw) { if (!u || !u.hash) { this.hashPw(pw || '', '00'.repeat(16)); return false; } return nc.timingSafeEqual(Buffer.from(this.hashPw(pw || '', u.salt), 'hex'), Buffer.from(u.hash, 'hex')); }
  // Master key (owner's rule, Dec 20 2026): a second secret that only the master knows, typed before a per-hotel master switch
  // (today: the Delete button on Payments by Type) is changed. Stored hashed on the master's login (mkSalt/mkHash), never readable.
  // PROTECTED CODE: do not change or remove without the owner's OK in so many words — see HANDOFF.md "Protected code".
  mkSet(u) { return !!(u && u.mkSalt && u.mkHash); }
  mkOk(u, key) {
    if (!this.mkSet(u)) return false;
    const f = this.kv('mkfail', {}), k = u.email, c = f[k] || { n: 0, until: 0 };
    if (c.until > now()) throw err(429, 'Too many wrong Master keys. Wait 10 minutes and try again.');
    if (this.pwOk({ hash: u.mkHash, salt: u.mkSalt }, String(key || ''))) { if (c.n || c.until) { delete f[k]; this.setKv('mkfail', f); } return true; }
    c.n++; if (c.n >= 8) { c.n = 0; c.until = now() + 6e5; } f[k] = c; this.setKv('mkfail', f); return false;
  }
  // Recovery code: ONE per login, 12 characters like K7Q2-M9XD-4TPA. Only a salted slow hash is kept (u.rc), never the code. A new code replaces the old one.
  makeCode(u) {
    let c = ''; while (c.length < 12) { const b = nc.randomBytes(1)[0]; if (b < 248) c += CODE_CHARS[b % 31]; }   // 248 = 31 * 8, so every character is equally likely
    const salt = nc.randomBytes(16).toString('hex'); u.rc = { salt, hash: this.hashPw(c, salt), made: now() };
    return c.slice(0, 4) + '-' + c.slice(4, 8) + '-' + c.slice(8);
  }
  codeOk(u, code) {
    const c = normCode(code), ok = !!(u && u.rc && u.rc.hash), salt = ok ? u.rc.salt : '00'.repeat(16), h = this.hashPw(c, salt);
    return ok && c.length === 12 && nc.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(u.rc.hash, 'hex'));
  }
  // wrong recovery tries: at most 5 an hour for one e-mail address, and 5 an hour from one IP address when the server tells us the IP
  recoverBlocked(keys) { const hour = now() - 36e5; return keys.some(k => { const a = this.rfails[k]; if (!a) return false; while (a.length && a[0] < hour) a.shift(); return a.length >= 5; }); }
  recoverFail(keys) { if (Object.keys(this.rfails).length > 5000) this.rfails = {}; for (const k of keys) (this.rfails[k] = this.rfails[k] || []).push(now()); }
  user(email) { const r = this.one('SELECT data FROM d_users WHERE email=?', normEmail(email)); return r ? JSON.parse(r.data) : null; }
  saveUser(u) { this.sql.exec('INSERT OR REPLACE INTO d_users(email,hotel,data) VALUES(?,?,?)', u.email, u.hotel || '', JSON.stringify(u)); }
  hotel(id) { const r = this.one('SELECT data FROM d_hotels WHERE id=?', String(id || '')); return r ? JSON.parse(r.data) : null; }
  // The short name in the hotel's public booking address (trivedipos.com/hotel/book/<slug>). Made from the hotel's name; the master may change it.
  allHotels() { return this.rows('SELECT data FROM d_hotels').map(x => JSON.parse(x.data)); }
  // Deleted hotels bin (Dec 2026): "Delete this hotel" only moves it here (status 'deleted', h.deleted = { at, by, prev }). Every check that says
  // status === 'active' therefore skips it by itself; liveHotels() is for the lists that do not check the status.
  liveHotels() { return this.allHotels().filter(h => h.status !== 'deleted'); }
  ensureSlug(h) {
    if (h.slug) return h; let base = String(h.name || 'hotel').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '') || 'hotel'; if (base.length < 3) base += '-hotel';
    const taken = new Set(this.allHotels().filter(x => x.id !== h.id).map(x => x.slug)); let s = base; while (taken.has(s)) s = base + '-' + nc.randomBytes(2).toString('hex');
    h.slug = s; this.saveHotel(h); return h;
  }
  hotelBySlug(slug) { const l = this.allHotels().find(x => x.slug === slug); return l || null; }
  saveHotel(h) { this.sql.exec('INSERT OR REPLACE INTO d_hotels(id,data) VALUES(?,?)', h.id, JSON.stringify(h)); }
  // "An owner's hotels": every hotel whose ownerEmail is this e-mail, plus the owner's home hotel. Used for who may be given access to what.
  ownerHotelIds(email) {
    email = normEmail(email); if (!email) return [];
    const ids = this.liveHotels().filter(h => h.ownerEmail === email).map(h => h.id), u = this.user(email);
    if (u && u.hotel && this.hotel(u.hotel) && !ids.includes(u.hotel)) ids.push(u.hotel);
    return ids;
  }

  // ---- private hotels (owner approved Dec 22 2026): see hotel-private.js and docs/hotel-private-locks.md ----
  isPrivate(h) { return !!(h && h.private === true); }   // missing = not private (every hotel made before this)
  // The support visit the owner allowed, or null. An over-time one is written down as ended and removed.
  grantOf(h) {
    const g = h && h.support; if (!g) return null;
    if (g.until > now()) return g;
    this.visit(h.id, 'expired', 'The support time ran out. The provider can no longer open the hotel.', g.until); delete h.support; this.saveHotel(h); return null;
  }
  // Where setup help stands for a private hotel (null for a hotel that is not private). Stored on the hotel's master record:
  //   h.live      = { at, why: 'owner' | 'reservation' | 'days' }  once, never removed
  //   h.setupHelp = { on, isNew (made after this change: on until he says no), asked (he answered the question), until (only after live) }
  // Only the hotel's own owner changes `on` (/account/setupHelp, /account/privacyAck of a new hotel). Never the master, a script or a migration.
  helpOf(h) {
    if (!this.isPrivate(h)) return null;
    if (!h.live && h.created && now() >= h.created + SETUP_DAYS * 864e5) this.goLive(h, 'days');
    const s = h.setupHelp || {}, live = !!h.live;
    if (live && s.on && s.until && s.until <= now()) { s.on = false; delete s.until; this.saveHotel(h); this.visit(h.id, 'setup', 'Setup help turned off by itself. Support cannot set up the hotel now.'); }
    const on = !!s.on && (!live || s.until > now()), told = !s.isNew || !!h.privacyAck || !!s.asked;   // a new hotel: only after its owner has seen the words
    return { open: on && told, on, live, liveAt: live ? h.live.at : 0, until: !on ? 0 : live ? s.until : (h.created || now()) + SETUP_DAYS * 864e5, isNew: !!s.isNew, ask: !s.isNew && !s.asked };
  }
  // The hotel goes live: the master's way in closes. A switch that was on "until live" goes off; only the owner can turn it on again.
  goLive(h, why) {
    if (!this.isPrivate(h) || h.live) return false;
    const s = h.setupHelp, was = !!(s && s.on && !s.until); h.live = { at: now(), why }; if (was) s.on = false; this.saveHotel(h);
    if (was || why === 'owner') this.visit(h.id, 'setup', (why === 'owner' ? 'The owner pressed "go live".' : why === 'reservation' ? 'The first reservation was saved, so the hotel is live.' : SETUP_DAYS + ' days after it was made, the hotel is live.') + ' Setup help is closed.');
    return true;
  }
  setupHelpSet(h, on, by) {
    this.helpOf(h); const s = h.setupHelp || (h.setupHelp = {}); s.asked = true; s.on = !!on; delete s.until;
    if (on && h.live) s.until = now() + AGAIN_DAYS * 864e5;
    this.saveHotel(h);
    this.visit(h.id, 'setup', by + (on ? ' let support help set up the hotel' + (h.live ? ' for ' + AGAIN_DAYS + ' days' : ' until it goes live') : ' turned setup help off') + '.');
  }

  // The list the owner sees in Setup > Who can see my hotel. The same line twice within 10 minutes is kept once, so it cannot be flooded.
  visit(hotelId, kind, text, at) {
    const data = JSON.stringify({ text: clip(text, 300) }), last = this.one('SELECT at, kind, data FROM d_visits WHERE hotel=? ORDER BY id DESC LIMIT 1', hotelId);
    if (kind !== 'setup' && last && last.kind === kind && last.data === data && now() - last.at < 6e5) return;
    this.sql.exec('INSERT INTO d_visits(hotel,at,kind,data) VALUES(?,?,?,?)', hotelId, at || now(), kind, data);
    this.sql.exec('DELETE FROM d_visits WHERE hotel=? AND id NOT IN (SELECT id FROM d_visits WHERE hotel=? ORDER BY id DESC LIMIT 1000)', hotelId, hotelId);
  }
  visits(hotelId) { return this.rows('SELECT at, kind, data FROM d_visits WHERE hotel=? ORDER BY at DESC, id DESC LIMIT 50', hotelId).map(r => ({ at: r.at, kind: r.kind, text: JSON.parse(r.data).text })); }
  // The private hotels this login belongs to: its home, the ones it was given, the ones its e-mail owns, and a deleted one it was moved out of.
  privateOf(u) {
    if (!u) return []; const ids = new Set([u.hotel].concat(u.access || []));
    return this.allHotels().filter(h => this.isPrivate(h) && (ids.has(h.id) || normEmail(h.ownerEmail) === u.email || ((this.kv('bin:' + h.id, null) || {}).users || []).some(o => o.email === u.email)));
  }
  ownsPrivate(email) { email = normEmail(email); if (!email) return false; const u = this.user(email), home = u && this.hotel(u.hotel); return this.isPrivate(home) || this.allHotels().some(h => this.isPrivate(h) && normEmail(h.ownerEmail) === email); }
  // May `actor` change the password, e-mail address or sign-in link of login u (while working in hotel `cur`)?
  // Never the master for a login of a private hotel; otherwise the owner of all of them, or the staff of that one private hotel.
  guardLogin(actor, u, cur) {
    const P = this.privateOf(u); if (!P.length) return;
    if (actor.role !== 'master') {
      if (P.every(h => normEmail(h.ownerEmail) === actor.email)) return;
      if (P.every(h => h.id === cur) && !P.some(h => normEmail(h.ownerEmail) === u.email)) return;
    }
    throw err(403, LOGIN_MSG);
  }
  noteLogin(u, kind, text) { for (const h of this.privateOf(u)) this.visit(h.id, kind, text); }
  // What the screens and the hotel object are told about privacy (beside hotelPub).
  privPub(h, u) {
    const p = this.isPrivate(h), g = p ? this.grantOf(h) : null;
    return { private: p, ...(p ? { setup: this.helpOf(h) } : {}), support: g ? { until: g.until } : null, privacyAck: !!h.privacyAck, aiOk: !p || !!h.aiOk, chxOk: !p || !!h.chxOk, mine: !!u && u.role !== 'master' && normEmail(h.ownerEmail) === u.email, ...(h.selfMade && !h.setupHidden && !!u && normEmail(h.ownerEmail) === u.email ? { setupCard: true } : {}) , made: h.created || 0, staff: this.one('SELECT COUNT(*) AS n FROM d_users WHERE hotel=?', h.id).n, ...(h.setupHidden ? { oldHide: true } : {}) };   // made / staff / oldHide: for the set-up guide (hotel-setupguide.js)
  }
  // Sends a sign-in e-mail (invite, reset). A private hotel's own e-mail account is used when it has one.
  async loginMail(u, subject, text) {
    const P = this.privateOf(u), h = P.find(x => x.id === u.hotel) || P[0];
    if (h && this.opts.ownMail) {
      let r = null; try { r = await this.opts.ownMail(h.id, { to: u.email, subject, text, fromName: 'Hotel Desk' }); } catch (e) { r = { set: true, sent: false }; }
      if (r && r.set && r.sent) return true;
      if (r && r.set) this.visit(h.id, 'mail', 'The hotel\'s own e-mail account did not work, so a sign-in e-mail for ' + u.email + ' went through the provider\'s account.');
    }
    return this.mail(u.email, subject, text);
  }

  // ---- the shared Do Not Rent list (hotel-dnr.js): one list per owner, shared by all hotels with that ownerEmail ----
  // Private hotels of an owner share their own list, apart from the owner's other hotels (a support visit there must not see it).
  dnrKey(h) { const e = h ? normEmail(h.ownerEmail) : ''; return e && this.isPrivate(h) ? 'p:' + e : e; }
  dnrGroupOf(hotelId) {
    const h = this.hotel(hotelId), key = this.dnrKey(h); if (!key) return { key: '', hotels: [] };
    return { key, hotels: this.liveHotels().filter(x => this.dnrKey(x) === key).map(x => ({ id: x.id, name: x.name })) };
  }
  dnrView(hotelId) {
    const g = this.dnrGroupOf(hotelId); if (!g.key) return { group: false };
    const names = Object.fromEntries(g.hotels.map(x => [x.id, x.name]));
    const list = this.rows('SELECT id, data FROM d_dnr WHERE owner=? AND gone=0 ORDER BY id', g.key).map(r => { const e = JSON.parse(r.data); return { ...e, id: r.id, hotelName: names[e.hotelId] || e.hotelName }; });
    return { group: true, hotelId, hotelName: names[hotelId] || '', hotels: g.hotels, list };
  }
  dnrImport(hotelId, entries) {
    const g = this.dnrGroupOf(hotelId); if (!g.key) return { group: false };
    let n = 0; const hn = (this.hotel(hotelId) || {}).name || '';
    for (const o of (entries || []).slice(0, 5000)) {
      const src = hotelId + ':' + Number(o.oldId); if (!Number.isFinite(Number(o.oldId)) || this.one('SELECT 1 x FROM d_dnr WHERE src=?', src)) continue;
      const e = { last: clip(o.last, 60), first: clip(o.first, 60), guestId: clip(o.guestId, 40), dob: '', phone: clip(o.phone, 30), reason: clip(o.reason, 300), category: 'Other', note: '', hotelId, hotelName: hn, by: clip(o.by, 60), byEmail: '', at: Number(o.at) || now(), bdate: clip(o.bdate, 10) };
      e.history = [{ at: e.at, by: e.by, hotelId, hotelName: hn, what: 'Added (moved here from the hotel\'s own list)' }];
      this.sql.exec('INSERT INTO d_dnr(owner, src, data) VALUES(?,?,?)', g.key, src, JSON.stringify(e)); n++;
    }
    if (n) this.log('dnr', 'moved ' + n + ' Do Not Rent entries of ' + hn + ' into the shared list');
    return { ...this.dnrView(hotelId), imported: n };
  }
  dnrAdd(hotelId, e0, actor) {
    const g = this.dnrGroupOf(hotelId); if (!g.key) throw err(409, 'This hotel has no owner group.');
    const h = this.hotel(hotelId), e = dnrClean(e0 || {}, { name: clip(actor.name, 60), email: clip(actor.email, 120), hotelId, hotelName: h.name }, clip(e0.bdate, 10), now());
    this.sql.exec('INSERT INTO d_dnr(owner, data) VALUES(?,?)', g.key, JSON.stringify(e)); const id = this.one('SELECT MAX(id) n FROM d_dnr').n;
    return { ...this.dnrView(hotelId), id };
  }
  dnrRemove(hotelId, id, actor) {
    const g = this.dnrGroupOf(hotelId), row = g.key && this.one('SELECT data FROM d_dnr WHERE id=? AND owner=? AND gone=0', Number(id) || 0, g.key); if (!row) throw err(404, 'That entry was not found. It may have been removed already.');
    const e = JSON.parse(row.data), why = dnrCanRemove(e, { role: actor.role, master: !!actor.master, hotelId }); if (why) throw err(403, why);
    const hn = (this.hotel(hotelId) || {}).name || ''; e.history = (e.history || []).concat({ at: now(), by: clip(actor.name, 60), hotelId, hotelName: hn, what: 'Removed' }); e.removed = { at: now(), by: clip(actor.name, 60), hotelId, hotelName: hn };
    this.sql.exec('UPDATE d_dnr SET gone=1, data=? WHERE id=?', JSON.stringify(e), Number(id));   // kept (not erased) so the history can still be looked up
    return this.dnrView(hotelId);
  }
  // The old full delete: the hotel's record, its bin copy and its logins go; other logins lose access to it. hotel.js then wipes the hotel's own stored data.
  eraseHotel(h) {
    for (const u of this.rows('SELECT data FROM d_users').map(x => JSON.parse(x.data))) {
      const acc = (u.access || []).filter(x => x !== h.id);
      if (u.hotel === h.id) { if (acc.length) { u.hotel = acc[0]; u.access = acc.filter(x => x !== acc[0]); this.saveUser(u); } else { this.sql.exec('DELETE FROM d_sessions WHERE email=?', u.email); this.sql.exec('DELETE FROM d_tokens WHERE email=?', u.email); this.sql.exec('DELETE FROM d_users WHERE email=?', u.email); } }
      else if ((u.access || []).includes(h.id)) { u.access = acc; this.saveUser(u); }
    }
    this.sql.exec("UPDATE d_sessions SET as_hotel='' WHERE as_hotel=?", h.id); this.sql.exec('DELETE FROM d_hotels WHERE id=?', h.id); this.sql.exec('DELETE FROM d_kv WHERE k=?', 'bin:' + h.id); this.sql.exec('DELETE FROM d_visits WHERE hotel=?', h.id);
    { const m = this.kv('chxmap', {}); for (const k of Object.keys(m)) if (m[k].hotel === h.id) delete m[k]; this.setKv('chxmap', m); }
  }
  // Every timer run: hotels that have been in Deleted hotels for BIN_DAYS days (180) or more are erased for good. Never earlier. -> the ids to wipe.
  binSweep() {
    const gone = []; for (const h of this.allHotels()) if (h.status === 'deleted' && h.deleted && h.deleted.at && now() - h.deleted.at >= BIN_DAYS * 864e5) { this.eraseHotel(h); gone.push(h.id); this.log('timer', 'erased hotel ' + h.name + ' (' + h.id + ') for good: 180 days in Deleted hotels'); }
    return gone;
  }
  // Takes the hotels in `gone` away from login u at once: any session of theirs that is inside one of them goes back to their home hotel.
  dropSessions(email, gone) { if (!gone.length) return; this.sql.exec("UPDATE d_sessions SET as_hotel='' WHERE email=? AND as_hotel IN (" + gone.map(() => '?').join(',') + ')', email, ...gone); }
  pubUser(u) { return { email: u.email, name: u.name || u.email, title: u.title || '', access: u.access || [], roles: u.roles || {}, role: u.role, disabled: !!u.disabled, hasPassword: !!u.hash || !!u.trivedi, hasRecovery: !!u.rc, trivedi: !!u.trivedi, lastLogin: u.lastLogin || 0 }; }
  cookie(token, age) { return 'hd_s=' + token + '; Path=/hotel; HttpOnly; Secure; SameSite=Strict; Max-Age=' + age; }
  session(cookie) {
    const m = /(?:^|;\s*)hd_s=([a-f0-9]{64})/.exec(cookie || ''); if (!m) return null;
    const k = sha(m[1]), s = this.one('SELECT email, exp, as_hotel FROM d_sessions WHERE h=?', k);
    if (!s || s.exp < now()) { if (s) this.sql.exec('DELETE FROM d_sessions WHERE h=?', k); return null; }
    const u = this.user(s.email); if (!u || u.disabled) return null;
    // Stay signed in (Dec 19 2026): about 400 days, renewed at most once a day; `renew` is the fresh cookie the answer must carry.
    let renew = '';
    if (s.exp - now() < (SESSION_DAYS - 1) * 864e5) { this.sql.exec('UPDATE d_sessions SET exp=? WHERE h=?', now() + SESSION_DAYS * 864e5, k); renew = this.cookie(m[1], SESSION_DAYS * 86400); }
    return { user: u, key: k, as: s.as_hotel || '', renew };
  }
  leaveVisit(s, next) { const h = s.as && s.as !== next ? this.hotel(s.as) : null; if (this.isPrivate(h) && this.grantOf(h)) this.visit(h.id, 'leave', 'Support left the hotel.'); }
  startSession(u) {
    const token = nc.randomBytes(32).toString('hex');
    this.sql.exec('INSERT INTO d_sessions(h,email,exp,as_hotel) VALUES(?,?,?,?)', sha(token), u.email, now() + SESSION_DAYS * 864e5, '');
    this.sql.exec('DELETE FROM d_sessions WHERE exp<?', now()); this.sql.exec('DELETE FROM d_tokens WHERE exp<?', now());
    if (this.privateOf(u).length) this.sql.exec('DELETE FROM d_tokens WHERE email=?', u.email);   // a private hotel: an unused sign-in link stops working at the first sign-in
    u.priorFails = u.fails || 0; u.priorFailAt = u.lastFail || 0; u.fails = 0; u.lastLogin = now(); this.saveUser(u);
    return this.cookie(token, SESSION_DAYS * 86400);
  }
  // Free trial: { until, ended, daysLeft } for a trial hotel, null for a normal (paid) one.
  trialOf(h) { if (!h || !h.trial || !h.trial.until) return null; const left = h.trial.until - now(); return { until: h.trial.until, ended: left <= 0, daysLeft: Math.max(0, Math.ceil(left / 864e5)) }; }
  // payDelete: the DELETE button on Payments by Type (owner's master switch, Dec 20 2026). Stored here so only the master can change it;
  // hotels made before the switch existed have no value and keep it ON.
  // PROTECTED CODE (owner's rule, Dec 20 2026): do not change this switch without the owner's OK in so many words — see HANDOFF.md "Protected code".
  hotelPub(h) { return { id: h.id, name: h.name, status: h.status, template: h.template, tz: h.tz, slug: this.ensureSlug(h).slug, trial: this.trialOf(h), rooms0: h.rooms0 || 0, payDelete: h.payDelete !== false }; }
  masterEmail() { const r = this.one("SELECT email FROM d_users WHERE hotel='' LIMIT 1"); return r ? r.email : ''; }
  // "Add your own hotel": has this e-mail, or this Trivedi account under another address, a Hotel Desk login or a hotel made already?
  // The account is told apart by the time it was made (the second half of ssoId), which a change of e-mail or user name keeps.
  acctKey(ssoId) { const t = String(ssoId || '').split(/\||%7C/i)[1]; return t ? 'acct:' + t : ''; }
  madeOwn(email, ssoId) { const m = this.kv('ownmade', {}), k = this.acctKey(ssoId); return !!(m[normEmail(email)] || (k && m[k])); }
  hasLogin(email, ssoId) { const k = this.acctKey(ssoId); return !!this.user(email) || (!!k && this.rows('SELECT data FROM d_users').some(x => this.acctKey(JSON.parse(x.data).ssoId) === k)); }
  offMessage(h) { if (h && h.status === 'deleted') return 'This hotel is turned off. Please contact your Hotel Desk provider.'; return 'The Hotel Desk account for ' + (h ? h.name : 'this hotel') + ' is turned off. Please contact your Hotel Desk provider.'; }
  // Who is this browser, and which hotel are they working in?
  whoami(s) {
    const u = s.user;
    if (u.role === 'master') {
      if (!s.as) return { user: { email: u.email, name: u.name, role: 'master', master: true, recovery: !!u.rc, trivedi: !!u.trivedi }, hotel: null };
      const h = this.hotel(s.as); if (!h || h.status === 'deleted') { this.sql.exec("UPDATE d_sessions SET as_hotel='' WHERE h=?", s.key); return { user: { email: u.email, name: u.name, role: 'master', master: true, recovery: !!u.rc, trivedi: !!u.trivedi }, hotel: null }; }
      if (this.isPrivate(h) && !this.grantOf(h)) { this.sql.exec("UPDATE d_sessions SET as_hotel='' WHERE h=?", s.key); return { user: { email: u.email, name: u.name, role: 'master', master: true, recovery: !!u.rc, trivedi: !!u.trivedi }, hotel: null }; }
      return { user: { email: u.email, name: u.name, role: 'owner', master: true, recovery: !!u.rc, trivedi: !!u.trivedi }, hotel: { ...this.hotelPub(h), ...this.privPub(h, u) } };
    }
    const home = this.hotel(u.hotel); if (!home) throw err(403, 'This login is not attached to a hotel any more.');
    if (home.status !== 'active') throw err(403, this.offMessage(home));
    // a login that may open other hotels (u.access) can switch; the session remembers which one it is in
    let h = home; if (s.as && (u.access || []).includes(s.as)) { const o = this.hotel(s.as); if (o && o.status === 'active') h = o; }
    // the role is per hotel: at home it is the login's own role; in a hotel it was shared into, it is what that hotel's owner gave (roles[hotel]), else the home role.
    // This `role` is what the Hotel object (hotel.js > hotel-core.js) receives as me.role, so every permission check follows it.
    const role = this.roleAt(u, h);
    const list = (u.access || []).length ? [home].concat((u.access || []).map(i => this.hotel(i)).filter(x => x && x.status === 'active')).map(x => ({ id: x.id, name: x.name, current: x.id === h.id })) : [];
    return { user: { email: u.email, name: u.name, role, title: u.title || '', master: false, recovery: !!u.rc, trivedi: !!u.trivedi, hotels: list, lastLogin: u.lastLogin || 0, priorFails: u.priorFails || 0, priorFailAt: u.priorFailAt || 0 }, hotel: { ...this.hotelPub(h), ...this.privPub(h, u), contact: h.trial ? this.masterEmail() : undefined } };
  }
  roleAt(u, h) { const r = h && h.id !== u.hotel && u.roles ? u.roles[h.id] : ''; return HOTEL_ROLES.includes(r) && r !== 'owner' ? r : u.role; }
  newToken(email, kind) {
    const token = nc.randomBytes(32).toString('hex');
    this.sql.exec('DELETE FROM d_tokens WHERE email=? AND kind=?', email, kind);
    this.sql.exec('INSERT INTO d_tokens(h,email,kind,exp) VALUES(?,?,?,?)', sha(token), email, kind, now() + (kind === 'invite' ? INVITE_DAYS * 864e5 : RESET_MIN * 6e4));
    return token;
  }
  async mail(to, subject, text, fromName, html) {
    const cfg = this.kv('mail', null); if (!cfg || !cfg.user || !cfg.pass || !this.opts.sendMail) return false;
    try { await this.opts.sendMail(cfg, { to, subject, text, html: html || undefined, fromName: fromName || cfg.fromName || 'Hotel Desk' }); return true; }
    catch (e) { this.log('mail', 'could not send to ' + to + ': ' + String(e && e.message || e)); this.lastMailError = String(e && e.message || e); return false; }
  }
  // Makes the "set your password" link for a new login and e-mails it. The link is also handed back so it can be copied.
  async invite(u, origin, by) {
    const link = origin + '/hotel/?t=' + this.newToken(u.email, 'invite'), h = this.hotel(u.hotel);
    const sent = await this.loginMail(u, 'Your Hotel Desk login' + (h ? ' for ' + h.name : ''), 'Hello ' + (u.name || '') + ',\n\n' + (by || 'Your manager') + ' made you a Hotel Desk login' + (h ? ' for ' + h.name : '') + '.\n\nYour user name is this e-mail address: ' + u.email + '\nOpen this link to choose your password (it works for ' + INVITE_DAYS + ' days):\n\n' + link + '\n\nAfter that, sign in any time at ' + origin + '/hotel\n');
    return { link, sent };
  }

  // The provider asks for the owner's sign-in link of a private hotel: it is only e-mailed. When it cannot be sent and the
  // owner has never signed in, it is shown once, because somebody has to be able to start. After that never.
  async privateInvite(u, origin, by) {
    const first = !u.lastLogin && !u.linkShown, r = await this.invite(u, origin, by);
    if (r.sent) { this.noteLogin(u, 'link', 'The provider had a new sign-in link e-mailed to ' + u.email + '.'); return { sent: true }; }
    if (!first) { this.sql.exec("DELETE FROM d_tokens WHERE email=? AND kind='invite'", u.email); return { sent: false, message: 'The e-mail could not be sent. This hotel is private, so the link is not shown.' }; }
    const cur = this.user(u.email); cur.linkShown = now(); this.saveUser(cur);
    this.noteLogin(cur, 'link', 'The first sign-in link for ' + u.email + ' was shown to the provider, because it could not be e-mailed.');
    return r;
  }

  async handle(req) {
    try { const r = await this.route(req); if (r && !r.cookie && req.renewCookie) r.cookie = req.renewCookie; return r; }
    catch (e) { if (e.code) return { status: e.code, json: { error: e.message } }; return { status: 500, json: { error: 'Something went wrong on the server. ' + String(e && e.message || e).slice(0, 200) } }; }
  }
  async route(req) {
    const p = req.path, b = req.body || {}, POST = req.method === 'POST', ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });
    if (p === '/internal/mail') {   // only our own hotel objects can reach this (see hotel.js); at most 300 guest e-mails a day per hotel
      if (!req.internal || !POST) throw err(404, 'Not found.');
      if (this.isPrivate(this.hotel(b.hotel))) throw err(403, 'This hotel is private: its e-mails are not sent through the provider\'s account.');
      const day = new Date().toISOString().slice(0, 10), k = b.hotel + ':' + day; this.sent = this.sent || {}; if ((this.sent[k] || 0) >= 300) throw err(429, 'This hotel has sent too many e-mails today. Try again tomorrow.');
      const cfg = this.kv('mail', null); if (!cfg || !cfg.user || !cfg.pass) throw err(400, 'E-mail sending is not set up yet. Ask your Hotel Desk provider to turn it on.');
      this.lastMailError = ''; const sent = await this.mail(clip(b.to, 120), clip(b.subject, 200), String(b.text || '').slice(0, 20000), clip(b.fromName, 60), b.html ? String(b.html).slice(0, 400000) : ''); if (!sent) throw err(502, 'The e-mail could not be sent: ' + (this.lastMailError || 'unknown reason'));
      this.sent[k] = (this.sent[k] || 0) + 1; return ok();
    }
    if (p === '/internal/lookup') {   // the public booking page and calendar links: which hotel is this, and is it switched on? (only our own Worker can ask)
      if (!req.internal) throw err(404, 'Not found.'); const q = req.query || {}; let h = q.slug ? this.hotelBySlug(String(q.slug)) : this.hotel(q.id); if (!h) throw err(404, 'Not found.'); this.ensureSlug(h);
      return { status: 200, json: { hotel: { id: h.id, name: h.name, slug: h.slug, tz: h.tz, status: h.status, trialEnded: !!(this.trialOf(h) || {}).ended, ...(this.isPrivate(h) ? { private: true } : {}) } } };
    }
    if (p === '/internal/pushkey') {   // Staff Chat notifications (hotel-push.js): one sending key for all hotels; the first one offered is kept (only our own hotel objects can ask)
      if (!req.internal || !POST) throw err(404, 'Not found.'); let k = this.kv('pushkey', null); const cnd = b.candidate || {};
      if (!k && typeof cnd.pub === 'string' && cnd.pub.length < 200 && cnd.jwk && cnd.jwk.kty === 'EC' && cnd.jwk.crv === 'P-256' && cnd.jwk.d) { k = { pub: cnd.pub, jwk: cnd.jwk }; this.setKv('pushkey', k); }
      return { status: 200, json: { key: k } };
    }
    if (p === '/internal/hotels') { if (!req.internal) throw err(404, 'Not found.'); return { status: 200, json: { hotels: this.allHotels().filter(h => h.status === 'active').map(h => ({ id: h.id, name: h.name, tz: h.tz, slug: this.ensureSlug(h).slug, ...(this.isPrivate(h) ? { private: true } : {}) })) } }; }   // the timer needs private hotels too: whoever SHOWS this list leaves them out
    if (p === '/internal/binSweep') { if (!req.internal || !POST) throw err(404, 'Not found.'); return ok({ wipes: this.binSweep() }); }
    if (p === '/internal/access') {   // My account page: which hotels may this e-mail open, and as what? Names, ids and roles only (only our own Worker can ask, after Ledger Desk vouched for the e-mail)
      if (!req.internal) throw err(404, 'Not found.'); const email = normEmail((req.query || {}).email), u = validEmail(email) ? this.user(email) : null;
      if (!u || u.disabled) return { status: 200, json: { linked: false, master: false, hotels: [], ...(!u && this.madeOwn(email) ? { made: true } : {}) } };
      const one = (h, role) => ({ id: h.id, name: h.name, role, roleName: ROLE_NAME[role] || role, status: h.status, ...(this.isPrivate(h) ? { private: true, aiOk: !!h.aiOk } : {}) });
      let list;
      if (u.role === 'master') list = this.liveHotels().filter(h => !this.isPrivate(h)).map(h => one(h, 'master'));   // the master can open every hotel, turned off or not
      else { const home = this.hotel(u.hotel); list = [home].concat((u.access || []).map(i => this.hotel(i))).filter(h => h && h.status === 'active').map(h => one(h, this.roleAt(u, h))); }
      list = [...new Map(list.map(h => [h.id, h])).values()].sort((a, b) => a.name.localeCompare(b.name));
      return { status: 200, json: { linked: true, master: u.role === 'master', hotels: list } };
    }
    if (p === '/internal/owned') {   // account deletion (account-delete.js): hotels this e-mail owns that other people sign in to, and where it has a login
      if (!req.internal) throw err(404, 'Not found.'); const email = normEmail((req.query || {}).email), u = validEmail(email) ? this.user(email) : null;
      const others = h => this.rows("SELECT data FROM d_users WHERE hotel<>''").map(x => JSON.parse(x.data)).some(o => o.email !== email && (o.hotel === h.id || (o.access || []).includes(h.id)));
      const owned = validEmail(email) ? this.liveHotels().filter(h => normEmail(h.ownerEmail) === email && others(h)).map(h => h.name) : [];
      const linked = u && u.role !== 'master' ? [u.hotel].concat(u.access || []).map(i => this.hotel(i)).filter(Boolean).map(h => h.name) : [];
      return { status: 200, json: { owned, master: !!u && u.role === 'master', linked } };
    }
    // Channex (hotel-channex.js): which hotel owns which Channex property, so the account-wide booking feed and the webhook can be sent to the right hotel. Only our own hotel objects and the Worker can ask.
    if (p === '/internal/channex/set') {
      if (!req.internal || !POST) throw err(404, 'Not found.'); const hid = String(b.hotel || ''), pid = clip(b.propertyId, 60); if (!this.hotel(hid) || !pid) throw err(404, 'Not found.');
      const m = this.kv('chxmap', {}); if (m[pid] && m[pid].hotel !== hid) throw err(409, 'That Channex property belongs to another hotel.');
      for (const k of Object.keys(m)) if (m[k].hotel === hid && k !== pid) delete m[k];
      m[pid] = { hotel: hid, on: !!b.on }; this.setKv('chxmap', m); this.log('channex', (b.on ? 'on ' : 'off ') + hid); return ok();
    }
    if (p === '/internal/channex/route') { if (!req.internal) throw err(404, 'Not found.'); const e = this.kv('chxmap', {})[String((req.query || {}).property || '')]; const h = e && this.hotel(e.hotel); return { status: 200, json: { hotel: e && h && h.status === 'active' ? e.hotel : '', on: !!(e && h && h.status === 'active' && e.on) } }; }
    if (p === '/internal/channex/hook') { if (!req.internal) throw err(404, 'Not found.'); if (POST) { this.setKv('chxhook', { id: clip(b.id, 60), url: clip(b.url, 300), base: clip(b.base, 100) }); return ok(); } return { status: 200, json: { hook: this.kv('chxhook', null) } }; }
    if (p === '/internal/dnr/list' || p === '/internal/dnr/import' || p === '/internal/dnr/add' || p === '/internal/dnr/remove') {   // the shared Do Not Rent list (only our own hotel objects can ask)
      if (!req.internal) throw err(404, 'Not found.'); const hid = String((p === '/internal/dnr/list' ? (req.query || {}).hotel : b.hotel) || ''); if (!this.hotel(hid)) throw err(404, 'Not found.');
      if (p === '/internal/dnr/list') return ok(this.dnrView(hid)); if (!POST) throw err(404, 'Not found.');
      if (p === '/internal/dnr/import') return ok(this.dnrImport(hid, b.entries));
      if (p === '/internal/dnr/add') return ok(this.dnrAdd(hid, b.entry, b.actor || {}));
      return ok(this.dnrRemove(hid, b.id, b.actor || {}));
    }
    if (p === '/internal/private/consent') {   // the hotel object passes on what its owner allowed (hotel-private.js)
      if (!req.internal || !POST) throw err(404, 'Not found.'); const h = this.hotel(b.hotel); if (!this.isPrivate(h) || !['ai', 'channex'].includes(b.key)) throw err(404, 'Not found.');
      const f = b.key === 'ai' ? 'aiOk' : 'chxOk'; h[f] = !!b.on; this.saveHotel(h);
      this.visit(h.id, b.key, (b.key === 'ai' ? 'The AI was turned ' + (h[f] ? 'on' : 'off') : 'Booking.com / Expedia through the provider was ' + (h[f] ? 'allowed' : 'stopped')) + ' by ' + clip(b.by, 80) + '.'); return ok();
    }
    if (p === '/internal/hotelTz') {   // the hotel's own object checked that a new time zone is safe (hotel-setupguide.js act 'tz'); only it can ask
      if (!req.internal || !POST) throw err(404, 'Not found.'); const h = this.hotel(b.hotel); if (!h || h.status === 'deleted') throw err(404, 'Not found.');
      const tz = clip(b.tz, 40); try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch (e) { throw err(400, 'Pick a time zone from the list.'); }
      if (!tz) throw err(400, 'Pick a time zone from the list.');
      const was = h.tz || ''; h.tz = tz; this.saveHotel(h); this.log(clip(b.by, 80) || 'hotel', 'time zone of ' + h.id + ': ' + was + ' -> ' + tz);
      if (this.isPrivate(h)) this.visit(h.id, 'setup', 'The time zone was changed to ' + tz + ' by ' + (clip(b.by, 80) || 'the hotel') + '.');
      return ok();
    }
    if (p === '/internal/private/live' || p === '/internal/private/setupchange') {   // from the hotel's own object (hotel-setupvisit.js)
      if (!req.internal || !POST) throw err(404, 'Not found.'); const h = this.hotel(b.hotel); if (!this.isPrivate(h)) return ok();
      if (p === '/internal/private/live') this.goLive(h, 'reservation');
      else this.visit(h.id, 'setup', 'Support (setup help) ' + clip(b.text, 200) + '.');
      return ok();
    }
    const hasMaster = !!this.one("SELECT 1 x FROM d_users WHERE hotel=''");
    if (p === '/auth/setup-needed') return { status: 200, json: { needed: !hasMaster, owner: !!req.ledgerAdmin } };
    if (p === '/master/setup' && POST) {
      if (hasMaster) throw err(400, 'The master account already exists. Sign in instead.');
      if (!req.ledgerAdmin) throw err(403, 'Only the website owner can make the master account. Sign in to Ledger Desk (trivedipos.com/books) as the owner first, then come back to this page.');
      const email = normEmail(b.email); if (!validEmail(email)) throw err(400, 'Type your e-mail address.');
      const u = { email, name: clip(b.name, 80) || email, role: 'master', hotel: '', created: now() }; this.setPw(u, b.password); this.saveUser(u); this.log(email, 'master account made');
      return { status: 200, json: { ok: true }, cookie: this.startSession(u) };
    }
    if (p === '/auth/login' && POST) {
      const email = normEmail(b.email), f = this.fails[email] || (this.fails[email] = { n: 0, until: 0 });
      if (f.until > now()) throw err(429, 'Too many wrong tries. Wait 10 minutes, or use "Forgot password".');
      const u = this.user(email);
      if (u && u.trivedi && !u.disabled) throw err(401, 'Use your Trivedi account password.');   // no Hotel Desk password any more: the screen signs in with the Trivedi account (not counted as a wrong try)
      if (!this.pwOk(u, b.password) || u.disabled) { if (u && !u.disabled) { u.fails = (u.fails || 0) + 1; u.lastFail = now(); try { this.saveUser(u); } catch (e) { /* keep going */ } } f.n++; if (f.n >= 8) { f.n = 0; f.until = now() + 6e5; } throw err(401, 'The e-mail address or password is wrong.'); }
      delete this.fails[email];
      if (u.role !== 'master') { const h = this.hotel(u.hotel); if (!h || h.status !== 'active') throw err(403, this.offMessage(h)); }
      this.log(email, 'signed in'); return { status: 200, json: { ok: true }, cookie: this.startSession(u) };
    }
    if (p === '/auth/sso' && POST) {   // signed in with a Trivedi account (index.js asked Ledger Desk and vouches for the e-mail in x-hd-sso)
      const email = normEmail(req.ssoEmail); if (!email) throw err(401, 'Sign in first.');
      const u = this.user(email);
      // may set up a hotel and has no login at all: the screen shows "Set up your hotel" (no session yet)
      if (!u && req.canAddHotel && req.ssoProved && !this.hasLogin(email, req.ssoId) && !this.madeOwn(email, req.ssoId)) { let name = ''; try { name = decodeURIComponent(req.ssoName || ''); } catch (e) { /* none */ } return { status: 200, json: { ok: true, setup: true, name: clip(name, 80), email } }; }
      if (!u || u.disabled) throw err(403, 'Your Trivedi account (' + email + ') has no Hotel Desk login. Ask your manager to add this e-mail in Setup › Logins.');
      if (u.role !== 'master') { const h = this.hotel(u.hotel); if (!h || h.status !== 'active') throw err(403, this.offMessage(h)); }
      // A private hotel: the Trivedi account must have proved the e-mail address itself (a link or code sent to it), or be the same
      // account that was linked here before. The site admin can make an account with any address; that is not enough.
      if (this.privateOf(u).length && !req.ssoProved && !(u.ssoId && u.ssoId === req.ssoId)) throw err(403, 'This hotel is private, so your Trivedi account has to prove that ' + email + ' is yours first. At trivedipos.com/signin use "Forgot your password?" and open the link we e-mail you, then try again.');
      if (req.ssoId) { u.ssoId = req.ssoId; this.saveUser(u); }
      if (!u.pwSetBy && (!u.trivedi || u.hash || u.rc)) { u.trivedi = true; delete u.hash; delete u.salt; delete u.rc; this.log(email, 'now uses only the Trivedi account password (Hotel Desk password removed)'); }   // one account, one password
      this.log(email, 'signed in with the Trivedi account'); return { status: 200, json: { ok: true }, cookie: this.startSession(u) };
    }
    if (p === '/auth/own' && POST) {   // "Set up your hotel": one hotel of one's own, after the site admin switched Hotel Desk on (index.js asked Ledger Desk)
      const email = normEmail(req.ssoEmail); if (!email) throw err(401, 'Sign in first.');
      if (!req.canAddHotel || !req.ssoProved) throw err(403, 'This account cannot add a hotel. Ask the person who gave you Hotel Desk to switch it on for you, and make sure your e-mail address is confirmed.');
      if (this.hasLogin(email, req.ssoId)) throw err(409, 'You already have a Hotel Desk login. Sign in to use it.');
      if (this.madeOwn(email, req.ssoId)) throw err(409, 'You already set up your hotel once. Ask Hotel Desk support to add another one.');
      const hotelName = clip(b.hotelName, 80); if (!hotelName) throw err(400, 'Type the name of your hotel.');
      let name = ''; try { name = clip(decodeURIComponent(req.ssoName || ''), 80); } catch (e) { /* none */ } name = name || email;
      let tz = clip(b.tz, 40) || 'America/New_York'; try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch (e) { tz = 'America/New_York'; }
      // everything below up to the e-mail runs without waiting, so two quick presses make one hotel
      const h = { id: nc.randomBytes(9).toString('hex'), name: hotelName, status: 'active', created: now(), template: 'blank', tz, ownerEmail: email, paidThrough: '', note: 'Set up by the owner', payDelete: false, private: true, selfMade: true, rooms0: Math.max(0, Math.min(300, parseInt(b.rooms, 10) || 0)) };
      h.setupHelp = { on: b.setupHelp !== false, isNew: true };
      const u = { email, name, role: 'owner', hotel: h.id, trivedi: true, ssoId: req.ssoId || '', created: now(), createdBy: 'own setup' };
      this.saveHotel(h); this.ensureSlug(h); this.saveUser(u);
      const made = this.kv('ownmade', {}), k = this.acctKey(req.ssoId); made[email] = now(); if (k) made[k] = now(); this.setKv('ownmade', made);
      this.log(email, 'set up their own hotel: ' + hotelName); const cookie = this.startSession(u);
      const m = this.masterEmail(); if (m) await this.mail(m, 'New Hotel Desk hotel: ' + hotelName, 'Someone set up their own hotel in Hotel Desk.\n\nHotel: ' + hotelName + '\nName: ' + name + '\nE-mail: ' + email + '\n');
      return { status: 200, json: { ok: true, hotel: h.id }, cookie };
    }
    if (p === '/auth/trial' && POST) {   // free trial: a new hotel and its owner login, signed in at once (anyone, from the sign-in screen or the app)
      const hotelName = clip(b.hotelName, 80), name = clip(b.name, 80), email = normEmail(b.email), tz = clip(b.tz, 40) || 'America/New_York';
      if (!hotelName) throw err(400, 'Type the name of your hotel.');
      if (!name) throw err(400, 'Type your name.');
      if (!validEmail(email)) throw err(400, 'Type your e-mail address.');
      if (b.password !== b.password2 && b.password2 !== undefined) throw err(400, 'The two passwords are not the same.');
      if (this.user(email)) throw err(409, 'That e-mail address already has a Hotel Desk login. Sign in instead, or use "Forgot your password?".');
      const day = new Date().toISOString().slice(0, 10), tc = this.kv('trialcount', {}); if (tc.day !== day) { tc.day = day; tc.n = 0; tc.ip = {}; }
      const ipKey = req.ip ? sha(req.ip).slice(0, 16) : '';
      if (tc.n >= TRIALS_PER_DAY || (ipKey && (tc.ip[ipKey] || 0) >= TRIALS_PER_IP_DAY)) throw err(429, 'Too many free trials were started today. Please try again tomorrow, or contact us.');
      const u = { email, name, role: 'owner', created: now(), createdBy: 'free trial' }; this.setPw(u, b.password);
      const h = { id: nc.randomBytes(9).toString('hex'), name: hotelName, status: 'active', created: now(), template: 'blank', tz, ownerEmail: email, paidThrough: '', note: 'Free trial', payDelete: false, trial: { started: now(), until: now() + TRIAL_DAYS * 864e5 }, rooms0: Math.max(0, Math.min(300, parseInt(b.rooms, 10) || 0)) };
      h.private = true; h.setupHelp = { on: b.setupHelp !== false, isNew: true }; u.hotel = h.id; this.saveHotel(h); this.ensureSlug(h); this.saveUser(u);
      tc.n++; if (ipKey) tc.ip[ipKey] = (tc.ip[ipKey] || 0) + 1; this.setKv('trialcount', tc);
      this.log(email, 'started a free trial: ' + hotelName);
      const m = this.masterEmail(); if (m) await this.mail(m, 'New Hotel Desk free trial: ' + hotelName, 'Someone started a ' + TRIAL_DAYS + '-day free trial of Hotel Desk.\n\nHotel: ' + hotelName + '\nName: ' + name + '\nE-mail: ' + email + '\nRooms (as typed): ' + clip(b.rooms, 10) + '\nPhone (as typed): ' + clip(b.phone, 30) + '\nTrial ends: ' + new Date(h.trial.until).toUTCString() + '\n\nAfter that the hotel is read-only until you turn it on in the master account (Hotels › Make paid).\n');
      return { status: 200, json: { ok: true, hotel: h.id, until: h.trial.until }, cookie: this.startSession(u) };
    }
    if (p === '/auth/forgot' && POST) {   // always the same answer, so nobody can test which e-mail addresses have a login
      const email = normEmail(b.email), f = this.forgot[email] || (this.forgot[email] = []); const hour = now() - 36e5;
      while (f.length && f[0] < hour) f.shift();
      const u = validEmail(email) ? this.user(email) : null;
      if (u && !u.disabled) this.noteLogin(u, 'reset', 'Somebody asked for a password reset for ' + email + '.');
      if (u && !u.disabled && !u.trivedi && f.length < 3) {   // a login that uses the Trivedi account gets the Trivedi reset e-mail instead (the screen asks for both)
        f.push(now()); const link = req.origin + '/hotel/?t=' + this.newToken(email, 'reset');
        await this.loginMail(u, 'Reset your Hotel Desk password', 'Hello ' + (u.name || '') + ',\n\nSomeone asked to reset the Hotel Desk password for ' + email + '.\nOpen this link to choose a new password (it works for ' + RESET_MIN + ' minutes, one time):\n\n' + link + '\n\nIf you did not ask for this, ignore this e-mail. Your password stays the same.\n');
        this.log(email, 'asked for a password reset');
      }
      return ok({ mailOn: !!(this.kv('mail', null) || {}).user });
    }
    if ((p === '/auth/token-check' || p === '/auth/reset') && POST) {
      const t = typeof b.token === 'string' && /^[a-f0-9]{64}$/.test(b.token) ? this.one('SELECT email, kind, exp FROM d_tokens WHERE h=?', sha(b.token)) : null;
      const u = t && t.exp > now() ? this.user(t.email) : null;
      if (!u || u.disabled) throw err(410, 'This link has expired or was already used. Ask for a new one with "Forgot password".');
      if (p === '/auth/token-check') return ok({ email: u.email, name: u.name, kind: t.kind });
      if (u.role !== 'master') { const h = this.hotel(u.hotel); if (!h || h.status !== 'active') throw err(403, this.offMessage(h)); }
      this.setPw(u, b.password); delete u.pwSetBy; const recoveryCode = this.makeCode(u); this.saveUser(u);
      this.sql.exec('DELETE FROM d_tokens WHERE email=?', u.email); this.sql.exec('DELETE FROM d_sessions WHERE email=?', u.email); delete this.fails[u.email];
      this.log(u.email, 'set a new password by link'); this.noteLogin(u, 'password', 'A new password was set for ' + u.email + ' with a link.'); return { status: 200, json: { ok: true, recoveryCode }, cookie: this.startSession(u) };
    }
    if (p === '/auth/recover' && POST) {   // forgot the password AND cannot get e-mail: e-mail address + recovery code + a new password
      const email = normEmail(b.email), keys = ['e:' + email].concat(req.ip ? ['i:' + req.ip] : []);
      if (this.recoverBlocked(keys)) throw err(429, 'Too many wrong tries. Wait an hour, or ask your manager for a new password link.');
      const u = validEmail(email) ? this.user(email) : null, good = this.codeOk(u, b.code);
      if (!good || u.disabled) { this.recoverFail(keys); throw err(401, 'That e-mail and recovery code don\'t match.'); }
      if (u.role !== 'master') { const h = this.hotel(u.hotel); if (!h || h.status !== 'active') throw err(403, this.offMessage(h)); }
      if (b.password !== b.password2 && b.password2 !== undefined) throw err(400, 'The two passwords are not the same.');
      this.setPw(u, b.password); delete u.pwSetBy; const recoveryCode = this.makeCode(u); this.saveUser(u);   // the used code is gone: makeCode replaced it
      this.sql.exec('DELETE FROM d_tokens WHERE email=?', u.email); this.sql.exec('DELETE FROM d_sessions WHERE email=?', u.email); delete this.fails[u.email]; for (const k of keys) delete this.rfails[k];
      this.log(u.email, 'chose a new password with a recovery code'); this.noteLogin(u, 'password', 'A new password was set for ' + u.email + ' with a recovery code.'); return { status: 200, json: { ok: true, recoveryCode }, cookie: this.startSession(u) };
    }
    const s = this.session(req.cookie); if (!s) throw err(401, 'Please sign in.');
    if (s.renew) req.renewCookie = s.renew;
    const me = s.user;
    if (p === '/auth/switch' && POST) {   // a login with access to more than one hotel moves to another one
      const u = s.user; if (u.role === 'master') throw err(400, 'The master account uses Open.'); const id = String(b.hotel || '');
      if (id !== u.hotel && !(u.access || []).includes(id)) throw err(403, 'This login cannot open that hotel.'); const h = this.hotel(id); if (!h || h.status !== 'active') throw err(403, this.offMessage(h));
      this.sql.exec('UPDATE d_sessions SET as_hotel=? WHERE h=?', id === u.hotel ? '' : id, s.key); return { status: 200, json: { ok: true } };
    }
    if (p === '/auth/logout' && POST) { if (me.role === 'master') this.leaveVisit(s); this.sql.exec('DELETE FROM d_sessions WHERE h=?', s.key); return { status: 200, json: { ok: true }, cookie: this.cookie('', 0) }; }
    if (p === '/auth/overview') {   // Owner view / widget (hotel-overview.js): every hotel this login may open, each with the login's role there. Only our own Worker asks (index.js).
      if (!req.internal) throw err(404, 'Not found.'); const u = s.user, mk = (h, role, master) => ({ user: { email: u.email, name: u.name, role, title: u.title || '', master }, hotel: { ...this.hotelPub(h), ...this.privPub(h, u), contact: h.trial ? this.masterEmail() : undefined } });
      if (u.role === 'master') return { status: 200, json: { list: this.liveHotels().filter(h => h.status === 'active' && !this.isPrivate(h)).map(h => mk(h, 'owner', true)) } };
      const home = this.hotel(u.hotel); if (!home || home.status !== 'active') throw err(403, this.offMessage(home));
      const hs = [home].concat((u.access || []).map(i => this.hotel(i)).filter(x => x && x.status === 'active' && x.id !== home.id));
      return { status: 200, json: { list: hs.map(h => mk(h, this.roleAt(u, h), false)) } };
    }
    if (p === '/auth/whoami') return { status: 200, json: this.whoami(s) };
    /* ----- private hotel: Setup > Who can see my hotel (the hotel's own owner) ----- */
    if (p === '/account/privacy' || p === '/account/privacyAck' || p === '/account/supportOpen' || p === '/account/supportClose' || p === '/account/setupHelp' || p === '/account/goLive') {
      const w = this.whoami(s), h = w.hotel && this.hotel(w.hotel.id); if (!h) throw err(400, 'Open a hotel first.');
      if (me.role === 'master' || w.user.role !== 'owner' || normEmail(h.ownerEmail) !== me.email) throw err(403, 'Only the owner of this hotel can do that.');
      if (p === '/account/privacy') { const g = this.isPrivate(h) ? this.grantOf(h) : null; return { status: 200, json: { private: this.isPrivate(h), ack: !!h.privacyAck, support: g ? { until: g.until, hours: g.hours, by: g.by } : null, setup: this.helpOf(h), visits: this.visits(h.id) } }; }
      if (!POST) throw err(404, 'Not found.');
      if (!this.isPrivate(h)) throw err(400, 'This hotel is not a private hotel.');
      if (p === '/account/privacyAck') {   // a NEW hotel's window has the setup help switch on it; an older hotel's window has not, and nothing is turned on by it
        const first = !h.privacyAck, s = h.setupHelp; h.privacyAck = h.privacyAck || { email: me.email, at: now() };
        if (first && s && s.isNew && !s.asked && typeof b.setupHelp === 'boolean' && !h.live) { s.on = b.setupHelp; if (!b.setupHelp) s.asked = true; }
        this.saveHotel(h); return ok({ setup: this.helpOf(h) });
      }
      if (p === '/account/setupHelp') { if (typeof b.on !== 'boolean') throw err(400, 'Pick yes or no.'); this.setupHelpSet(h, b.on, clip(me.name || me.email, 80)); this.log(me.email, 'setup help ' + (b.on ? 'on' : 'off') + ' for ' + h.id); return ok({ setup: this.helpOf(h) }); }
      if (p === '/account/goLive') { this.helpOf(h); if (this.goLive(h, 'owner')) this.log(me.email, 'went live: ' + h.id); else if (h.setupHelp && h.setupHelp.on) this.setupHelpSet(h, false, clip(me.name || me.email, 80)); return ok({ setup: this.helpOf(h) }); }
      if (p === '/account/supportOpen') {
        const hours = Number(b.hours); if (hours !== 1 && hours !== 24) throw err(400, 'Pick 1 hour or 24 hours.');
        h.support = { until: now() + hours * 36e5, at: now(), by: clip(me.name || me.email, 80), hours }; this.saveHotel(h);
        this.visit(h.id, 'grant', h.support.by + ' let support in for ' + (hours === 1 ? '1 hour' : '24 hours') + '.'); this.log(me.email, 'let support into ' + h.id + ' for ' + hours + ' h');
        return { ...ok({ support: { until: h.support.until, hours, by: h.support.by } }), alert: SA.letIn(h, h.support.by) };   // hotel.js sends it; the owner does not wait for it
      }
      if (h.support) { delete h.support; this.saveHotel(h); this.visit(h.id, 'revoke', clip(me.name || me.email, 80) + ' stopped the support access.'); this.log(me.email, 'stopped support access to ' + h.id); }
      this.sql.exec("UPDATE d_sessions SET as_hotel='' WHERE as_hotel=? AND email IN (SELECT email FROM d_users WHERE hotel='')", h.id);
      return ok();
    }
    if (p === '/account/setupHide' && POST) {   // "Hide this" on the "Finish setting up your hotel" card (a hotel its owner set up)
      const w = this.whoami(s), h = w.hotel && this.hotel(w.hotel.id); if (!h) throw err(400, 'Open a hotel first.');
      if (me.role === 'master' || normEmail(h.ownerEmail) !== me.email) throw err(403, 'Only the owner of this hotel can do that.');
      h.setupHidden = true; this.saveHotel(h); return ok();
    }
    if (me.role === 'master' && POST && p.startsWith('/account/') && s.as && this.isPrivate(this.hotel(s.as))) throw err(403, VISIT_MSG);
    if ((p === '/account/password' || p === '/account/recovery') && POST && me.trivedi) throw err(400, 'Your password is your Trivedi account password. Change it at trivedipos.com/account.');
    if (p === '/account/password' && POST) { if (!this.pwOk(me, b.old)) throw err(400, 'The current password is wrong.'); this.setPw(me, b.new); this.saveUser(me); this.sql.exec('DELETE FROM d_sessions WHERE email=? AND h<>?', me.email, s.key); this.noteLogin(me, 'password', me.email + ' changed their password.'); return ok(); }

    if (p === '/account/recovery' && POST) { if (!this.pwOk(me, b.password)) throw err(400, 'The current password is wrong.'); const recoveryCode = this.makeCode(me); this.saveUser(me); this.log(me.email, 'made a new recovery code'); return ok({ recoveryCode }); }

    /* ----- the hotel's own logins (owner and managers) ----- */
    if (p.startsWith('/account/')) {
      const w = this.whoami(s); if (!w.hotel) throw err(400, 'Open a hotel first.');
      const role = w.user.role; if (!['owner', 'manager'].includes(role)) throw err(403, 'Only the owner or a manager can change logins.');
      const may = role === 'owner' ? (me.role === 'master' ? HOTEL_ROLES : ['manager', 'desk', 'night', 'hks', 'hk']) : ['desk', 'night', 'hks', 'hk'];
      const cur = w.hotel.id, curHotel = this.hotel(cur), ownerEmail = curHotel ? curHotel.ownerEmail || '' : '';
      // who may decide which hotels a person can open: the master, or the owner of THIS hotel (not an owner who was only let in by the master)
      const canAccess = role === 'owner' && (me.role === 'master' || (!!ownerEmail && me.email === ownerEmail));
      const hidden = id => me.role === 'master' && id !== cur && this.isPrivate(this.hotel(id));   // the master never sees or gives access to a private hotel
      const owned = canAccess ? [...new Set([cur, ...this.ownerHotelIds(ownerEmail)])].filter(i => !hidden(i)) : [cur];
      const hname = id => { const x = this.hotel(id); return x ? x.name : 'another hotel'; };
            const shown = u => { const x = this.pubUser(u); if (me.role !== 'master') x.access = x.access.filter(i => owned.includes(i)); return x; };
      // a person whose home is another hotel: show only what this hotel needs (name, e-mail, their role HERE, the name of their home hotel); nothing else about their login
      const sharedView = u => ({ email: u.email, name: u.name || u.email, role: this.roleAt(u, curHotel), access: [], homeHotel: { name: hname(u.hotel) }, shared: true, disabled: !!u.disabled });
      const list = () => {
        const mine = this.rows('SELECT data FROM d_users WHERE hotel=?', cur).map(x => shown(JSON.parse(x.data)));
        // everybody whose home is another hotel but who can open this one
        const others = this.rows("SELECT data FROM d_users WHERE hotel<>'' AND hotel<>? AND data LIKE ?", cur, '%"' + cur + '"%').map(x => JSON.parse(x.data))
          .filter(u => u.email !== me.email && u.email !== ownerEmail && (u.access || []).includes(cur)).map(sharedView);
        return mine.concat(others).sort((a, b) => (a.homeHotel ? 1 : 0) - (b.homeHotel ? 1 : 0) || HOTEL_ROLES.indexOf(a.role) - HOTEL_ROLES.indexOf(b.role) || a.name.localeCompare(b.name));
      };
      if (p === '/account/users') return { status: 200, json: { users: list(), may, canAccess, hotels: canAccess ? (me.role === 'master' ? [...new Set([cur, ...this.liveHotels().map(x => x.id)])].filter(i => !hidden(i)) : owned).map(i => this.hotel(i)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)).map(x => ({ id: x.id, name: x.name, active: x.status === 'active', current: x.id === cur })) : [], mailOn: !!(this.kv('mail', null) || {}).user } };
      // Sets u.access to exactly `chosen` for the hotels the editor owns; entries the editor may not touch stay as they were.
      // The master may also give a hotel of another owner (the old behaviour); such entries are only removed when the master sends accessAll: true.
      const setAccess = (u, chosen, all) => {
        const grantable = me.role === 'master' ? this.liveHotels().map(x => x.id).filter(i => !hidden(i)) : owned, touch = me.role === 'master' && all ? grantable : owned;
        const want = [...new Set((Array.isArray(chosen) ? chosen : []).map(String))].filter(i => i !== cur && i !== u.hotel), old = u.access || [];
        for (const i of want) {
          const x = this.hotel(i); if (!x) throw err(404, 'One of those hotels was not found.');
          if (!grantable.includes(i)) throw err(403, 'You can only give access to hotels you own.');
          if (!old.includes(i) && x.status !== 'active') throw err(400, x.name + ' is turned off, so nobody can be given access to it.');
        }
        const next = [...new Set(old.filter(i => !touch.includes(i)).concat(want))], gone = old.filter(i => !next.includes(i));
        u.access = next; if (u.roles) for (const i of gone) delete u.roles[i]; return gone;
      };
      // Share this hotel with a person who already has a login elsewhere: they get this hotel in their list, with the role the owner picks for HERE.
      const shareWith = (u, role) => {
        if (!canAccess) throw err(403, 'Only the owner can share this hotel.');
        if (!ROLE_GIVE.includes(role)) throw err(403, 'Pick what they may do here: manager, front desk, night auditor, housekeeping supervisor or housekeeping.');
        if (u.role === 'master') throw err(403, 'That e-mail address cannot be shared.');
        if (u.email === me.email) throw err(400, 'You cannot share a hotel with yourself.');
        if (u.hotel === cur) throw err(400, (u.name || u.email) + ' already works at this hotel. Change their role in the list.');
        if (u.email === ownerEmail) throw err(400, 'That is the owner of this hotel.');
        if (!curHotel || curHotel.status !== 'active') throw err(400, 'This hotel is turned off, so nobody can be given access to it.');
        if (u.disabled) throw err(400, (u.name || u.email) + '\'s login is turned off.');
        if (me.role === 'master' && this.privateOf(u).length) throw err(403, LOGIN_MSG);
        u.access = [...new Set([...(u.access || []), cur])]; u.roles = { ...(u.roles || {}), [cur]: role };
        this.saveUser(u); this.dropSessions(u.email, [cur]); if (this.isPrivate(curHotel)) this.visit(cur, 'login', (me.name || me.email) + ' let ' + u.email + ' open this hotel as ' + ROLE_NAME[role] + '.'); this.log(me.email, 'shared ' + cur + ' with ' + u.email + ' as ' + role);
        return { shared: true, message: (u.name || u.email) + ' can now open this hotel as ' + ROLE_NAME[role] + '.' };
      };
      if (p === '/account/accessRole' && POST) {   // change what a shared person may do in THIS hotel only
        if (!canAccess) throw err(403, 'Only the owner can do that.');
        const u = this.user(b.email); if (!u || u.hotel === cur || !(u.access || []).includes(cur)) throw err(404, 'That login was not found.');
        if (!ROLE_GIVE.includes(b.role)) throw err(403, 'You cannot give that role.');
        if (me.role === 'master' && this.privateOf(u).length) throw err(403, LOGIN_MSG);
        u.roles = { ...(u.roles || {}), [cur]: b.role }; this.saveUser(u); this.dropSessions(u.email, [cur]); this.log(me.email, 'set ' + u.email + ' to ' + b.role + ' at ' + cur);
        return ok();
      }
      if (p === '/account/userSave' && POST) {
        const email = normEmail(b.email); if (!validEmail(email)) throw err(400, 'Type the person\'s e-mail address.');
        let u = this.user(email), isNew = !u;
        if (b.share === true) {   // the "Share this hotel" form: never edits a login, only shares or makes a new one
          if (!canAccess) throw err(403, 'Only the owner can share this hotel.');
          if (email === me.email) throw err(400, 'You cannot share a hotel with yourself.');
          if (u && u.hotel === cur) throw err(400, (u.name || email) + ' already works at this hotel. Change their role in the list.');
        }
        if (u && u.hotel !== cur) {   // already has a login somewhere: only the owner can share this hotel with them (below); a manager cannot
          if (!canAccess) throw err(409, 'That e-mail address already has a Hotel Desk login somewhere else. Use a different e-mail address.');
          return ok(shareWith(u, b.role));
        }
        if (!may.includes(b.role)) throw err(403, 'You cannot make a ' + (ROLE_NAME[b.role] || 'login of that kind') + ' login.');
        if (u && !may.includes(u.role)) throw err(403, 'You cannot change the ' + ROLE_NAME[u.role] + ' login.');
        if (u) this.guardLogin(me, u, cur);
        if (u && u.email === me.email) throw err(400, 'You cannot change your own role or turn yourself off.');
        if ('access' in b && !canAccess) throw err(403, 'Only the owner can let a person open other hotels.');
        if (isNew) { if (this.one('SELECT COUNT(*) n FROM d_users WHERE hotel=?', cur).n >= 200) throw err(400, 'This hotel has too many logins.'); u = { email, hotel: cur, created: now(), createdBy: me.email }; }
        u.name = clip(b.name, 80) || email; u.role = b.role; u.disabled = !!b.disabled; if ('title' in b) u.title = clip(b.title, 60);
        const gone = 'access' in b ? setAccess(u, b.access, b.accessAll === true) : [];
        this.saveUser(u); this.dropSessions(email, gone); if (isNew && this.isPrivate(curHotel)) this.visit(cur, 'login', (me.name || me.email) + ' added the login ' + email + ' (' + ROLE_NAME[u.role] + ').');
        if (u.disabled) this.sql.exec('DELETE FROM d_sessions WHERE email=?', email);
        this.log(me.email, 'saved login ' + email + ' (' + u.role + ') at ' + cur);
        return ok(isNew ? await this.invite(u, req.origin, me.name) : {});
      }
      if (p === '/account/accessRemove' && POST) {   // take this hotel away from a person whose login lives at another hotel
        if (!canAccess) throw err(403, 'Only the owner can do that.');
        const u = this.user(b.email); if (!u || u.hotel === cur || !(u.access || []).includes(cur)) throw err(404, 'That login was not found.');
        if (me.role === 'master' && this.privateOf(u).length) throw err(403, LOGIN_MSG);
        u.access = u.access.filter(i => i !== cur); if (u.roles) delete u.roles[cur]; this.saveUser(u); this.dropSessions(u.email, [cur]); this.log(me.email, 'took ' + u.email + ' out of ' + cur);
        return ok();
      }
      // the owner or a manager sets a new password for one of this hotel's people (for someone who can't get e-mail); they are signed out everywhere
      if (p === '/account/userPassword' && POST) {
        const u = this.user(b.email); if (!u || u.hotel !== cur) throw err(404, 'That login was not found.');
        if (u.email === me.email) throw err(400, 'Change your own password with "My password".');
        if (!may.includes(u.role)) throw err(403, 'You cannot change the ' + ROLE_NAME[u.role] + ' login.');
        this.guardLogin(me, u, cur); this.setPw(u, b.password); u.pwSetBy = me.email; u.pwSetAt = now(); delete u.trivedi; this.saveUser(u);   // delete u.trivedi: the password the manager sets works at once, also for someone who used to sign in with a Trivedi account (bug fixed Dec 10)
        this.sql.exec('DELETE FROM d_sessions WHERE email=?', u.email); this.sql.exec('DELETE FROM d_tokens WHERE email=?', u.email);
        this.log(me.email, 'set a new password for ' + u.email); this.noteLogin(u, 'password', (me.name || me.email) + ' set a new password for ' + u.email + '.'); return ok();
      }
      // the owner or a manager changes the e-mail address (what the person signs in with) of one of this hotel's people
      if (p === '/account/userEmail' && POST) {
        const u = this.user(b.email); if (!u || u.hotel !== cur) throw err(404, 'That login was not found.');
        if (u.email === me.email) throw err(400, 'You cannot change your own e-mail address here.');
        if (!may.includes(u.role) || this.allHotels().some(h => h.ownerEmail === u.email)) throw err(403, 'You cannot change the ' + ROLE_NAME[u.role] + ' login.');
        this.guardLogin(me, u, cur);
        const to = normEmail(b.newEmail); if (!validEmail(to)) throw err(400, 'Type the new e-mail address.');
        if (to === u.email) return ok();
        if (this.user(to)) throw err(409, 'That e-mail address already has a Hotel Desk login.');
        const old = u.email; u.email = to; this.sql.exec('DELETE FROM d_users WHERE email=?', old); this.saveUser(u);
        this.sql.exec('DELETE FROM d_sessions WHERE email=?', old); this.sql.exec('DELETE FROM d_tokens WHERE email=?', old);
        this.log(me.email, 'changed the login ' + old + ' to ' + to); this.noteLogin(u, 'login', (me.name || me.email) + ' changed the login ' + old + ' to ' + to + '.'); return ok({ email: to });
      }
      if (p === '/account/userInvite' && POST) {   // send the "choose your password" link again (also resets a forgotten password)
        const u = this.user(b.email); if (!u || u.hotel !== w.hotel.id) throw err(404, 'That login was not found.');
        if (!may.includes(u.role)) throw err(403, 'You cannot change the ' + ROLE_NAME[u.role] + ' login.');
        this.guardLogin(me, u, cur); this.noteLogin(u, 'link', (me.name || me.email) + ' sent a new sign-in link for ' + u.email + '.');
        return ok(await this.invite(u, req.origin, me.name));
      }
      throw err(404, 'Not found.');
    }

    /* ----- master account: the hotels we sell to ----- */
    if (!p.startsWith('/master/')) throw err(404, 'Not found.');
    if (me.role !== 'master') throw err(403, 'Only the master account can do that.');
    if (p === '/master/hotels') {
      const cnt = {}; for (const r of this.rows("SELECT hotel, COUNT(*) n FROM d_users WHERE hotel<>'' GROUP BY hotel")) cnt[r.hotel] = r.n;
      const all = this.liveHotels(), per = {}; for (const h of all) if (h.ownerEmail) per[h.ownerEmail] = (per[h.ownerEmail] || 0) + 1;
      const hotels = all.map(h => this.ensureSlug(h)).sort((a, b) => a.name.localeCompare(b.name)).map(h => { const o = h.ownerEmail ? this.user(h.ownerEmail) : null; const s = this.helpOf(h), { support, privacyAck, aiOk, chxOk, setupHelp, live, ...shown } = h, g = this.grantOf(h); return { ...shown, ...(s ? { setup: s.open ? (s.live ? 'again' : 'open') : s.live ? 'live' : 'off', setupUntil: s.open ? s.until : 0, ...(s.on && !s.open ? { setupWait: true } : {}) } : {}), private: this.isPrivate(h), supportUntil: g ? g.until : 0, trial: this.trialOf(h), users: cnt[h.id] || 0, ownerName: o ? o.name : '', ownerSignedIn: !!(o && o.lastLogin), ownerHotels: h.ownerEmail ? per[h.ownerEmail] || 1 : 0 }; });
      const owners = this.rows("SELECT data FROM d_users WHERE hotel<>''").map(x => JSON.parse(x.data)).filter(u => u.role === 'owner' && !u.disabled).map(u => ({ email: u.email, name: u.name || u.email, hotels: per[u.email] || 0 })).sort((a, b) => a.name.localeCompare(b.name));
      const m = this.kv('mail', null) || {};
      return { status: 200, json: { hotels, owners, mkSet: this.mkSet(this.user(me.email)), mail: { host: m.host || 'smtp.gmail.com', port: m.port || 465, user: m.user || '', fromName: m.fromName || 'Hotel Desk', hasPass: !!m.pass } } };
    }
    if (p === '/master/key' && POST) {   // the Master key: a second secret typed before a per-hotel switch changes (owner's rule, Dec 20 2026). PROTECTED CODE — see HANDOFF.md.
      const u = this.user(me.email), nk = String(b.new || ''), had = this.mkSet(u);
      if (nk.length < 8) throw err(400, 'Choose a Master key with at least 8 characters.');
      if (nk.length > 200) throw err(400, 'That Master key is too long.');
      if (had) { if (!b.old) throw err(403, 'Type your current Master key.'); if (!this.mkOk(u, b.old)) throw err(403, 'That Master key is not right.'); }
      u.mkSalt = nc.randomBytes(16).toString('hex'); u.mkHash = this.hashPw(nk, u.mkSalt); this.saveUser(u);
      this.log(me.email, had ? 'changed the Master key' : 'made a Master key'); return ok({ set: true });
    }
    if (p === '/master/hotelSave' && POST) {
      let h = b.id ? this.hotel(b.id) : null; const isNew = !h; if (b.id && !h) throw err(404, 'That hotel was not found.');
      if (h && h.status === 'deleted') throw err(409, BIN_MSG);
      const name = clip(b.name, 80); if (!name) throw err(400, 'Type the hotel\'s name.');
      if (b.paidThrough && !/^\d{4}-\d{2}-\d{2}$/.test(b.paidThrough)) throw err(400, 'Check the paid-through date.');
      let owner = null, existing = null, out = {};
      if (isNew && b.test) {   // a practice hotel with no owner login: the master uses it through "Open"
        h = { id: nc.randomBytes(9).toString('hex'), status: 'active', created: now(), template: 'ky55', tz: clip(b.tz, 40) || 'America/New_York', ownerEmail: '', test: true, payDelete: false };
      } else if (isNew) {
        const email = normEmail(b.ownerEmail); if (!validEmail(email)) throw err(400, 'Type the owner\'s e-mail address.');
        const ex = this.user(email);
        if (b.existingOwner) {   // one owner, several hotels: no new login and no invite, the hotel is added to what that owner can open
          if (!ex || ex.role !== 'owner' || !ex.hotel) throw err(400, 'There is no owner login with that e-mail address.');
          if (ex.disabled) throw err(400, 'That owner login is turned off.');
        } else if (ex) throw err(409, 'That e-mail address already has a Hotel Desk login. Use a different e-mail address for this owner.');
        h = { id: nc.randomBytes(9).toString('hex'), status: 'active', created: now(), template: b.template === 'ky55' ? 'ky55' : 'blank', tz: clip(b.tz, 40) || 'America/New_York', ownerEmail: email, payDelete: false };
        if (ex) { ex.access = [...new Set([...(ex.access || []), h.id])]; existing = ex; }
        else owner = { email, hotel: h.id, name: clip(b.ownerName, 80) || email, role: 'owner', created: now(), createdBy: me.email };
      }
      // New hotels are private unless the master ticks "This is my own hotel". An owner who has a private hotel only gets private ones
      // (they share a Do Not Rent list). Nothing here ever changes a hotel that already exists.
      if (isNew && !h.test) h.private = b.own !== true || this.ownsPrivate(h.ownerEmail);
      if (isNew && h.private) h.setupHelp = { on: true, isNew: true };   // the owner is told in "Your hotel is private" before it counts, and can switch it off there
      h.name = name; h.paidThrough = b.paidThrough || ''; h.note = clip(b.note, 500);
      if (!isNew && 'payDelete' in b) {   // the master's switch for this hotel (new hotels always start OFF). PROTECTED (owner's rule, Dec 20 2026): only the master may change it, and only with the Master key — see HANDOFF.md "Protected code".
        const was = h.payDelete !== false, want = !!b.payDelete;
        if (was !== want) {
          const mu = this.user(me.email);
          if (!this.mkSet(mu)) throw err(400, 'Make your Master key first (top of the Hotels page, Master key > Make a Master key), then change this switch. Nothing was changed.');
          if (!b.mkey) throw err(403, 'Type your Master key to change this switch.');
          if (!this.mkOk(mu, b.mkey)) throw err(403, 'That Master key is not right. Nothing was changed.');
          h.payDelete = want;
        }
      }
      if (b.slug !== undefined && b.slug !== '' && b.slug !== h.slug) { const sl = String(b.slug).toLowerCase(); if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(sl) || /--/.test(sl)) throw err(400, 'The booking address can use letters, numbers and single dashes (3 to 40 characters).'); if (this.allHotels().some(x => x.slug === sl && x.id !== h.id)) throw err(409, 'Another hotel already uses that booking address.'); h.slug = sl; }
      this.saveHotel(h); this.ensureSlug(h);
      if (owner) { this.saveUser(owner); out = this.isPrivate(h) ? await this.privateInvite(owner, req.origin, me.name) : await this.invite(owner, req.origin, me.name); }
      if (existing) { this.saveUser(existing); out = { existingOwner: existing.name || existing.email }; }
      this.log(me.email, (isNew ? 'added hotel ' : 'changed hotel ') + h.name); return ok({ id: h.id, ...out });
    }
    // Delete a hotel (owner, Dec 4: the old test hotels; Dec 20: it now goes to the Deleted hotels bin and stays 180 days, so a mistake can be undone).
    // The master must type the hotel's name exactly. Nothing is erased: the hotel is only marked deleted (status 'deleted'), everybody at it is signed out and
    // its logins cannot sign in ("This hotel is turned off"); Channex is disconnected; its own stored data stays untouched. Restore puts it all back.
    // Erase now (/master/binErase, Master key + name) and the automatic erase after BIN_DAYS days (/internal/binSweep) do the old full wipe (eraseHotel).
    if (p === '/master/hotelDelete' && POST) {
      const h = this.hotel(b.id); if (!h || h.status === 'deleted') throw err(404, 'That hotel was not found.');
      if (String(b.confirm || '').trim() !== h.name) throw err(400, 'Type the hotel\'s name exactly (' + h.name + ') to delete it.');
      const snap = { users: [], chx: {} };
      this.sql.exec('DELETE FROM d_sessions WHERE email IN (SELECT email FROM d_users WHERE hotel=?)', h.id);   // everyone whose home is this hotel is signed out at once
      for (const u of this.rows('SELECT data FROM d_users').map(x => JSON.parse(x.data))) {
        if (u.hotel === h.id) {
          snap.users.push(JSON.parse(JSON.stringify(u)));   // the login exactly as stored (kept only in the bin record, never shown)
          const acc = (u.access || []).filter(x => x !== h.id && ((this.hotel(x) || {}).status !== 'deleted'));
          if (acc.length) { u.hotel = acc[0]; u.access = acc.filter(x => x !== acc[0]); this.saveUser(u); }   // a login that can open another hotel goes there; the others stay as they are and are blocked because their hotel is turned off
        }
      }
      this.sql.exec("UPDATE d_sessions SET as_hotel='' WHERE as_hotel=?", h.id);
      { const m = this.kv('chxmap', {}); for (const k of Object.keys(m)) if (m[k].hotel === h.id) { snap.chx[k] = m[k]; delete m[k]; } this.setKv('chxmap', m); }
      this.setKv('bin:' + h.id, snap);
      h.deleted = { at: now(), by: clip(me.name || me.email, 80), byEmail: me.email, prev: h.status === 'off' ? 'off' : 'active' }; h.status = 'deleted'; this.saveHotel(h);
      this.log(me.email, 'moved hotel ' + h.name + ' (' + h.id + ') to Deleted hotels'); return ok({ binned: h.id, name: h.name, eraseOn: h.deleted.at + BIN_DAYS * 864e5 });
    }
    if (p === '/master/bin') {   // the Deleted hotels list: name, who and when, and the day it is erased for good (never anything from the hotel's data or logins)
      const list = this.allHotels().filter(h => h.status === 'deleted').sort((a, b) => ((b.deleted || {}).at || 0) - ((a.deleted || {}).at || 0)).map(h => ({ id: h.id, name: h.name, deletedAt: (h.deleted || {}).at || 0, deletedBy: (h.deleted || {}).by || '', eraseOn: ((h.deleted || {}).at || 0) + BIN_DAYS * 864e5, users: ((this.kv('bin:' + h.id, null) || {}).users || []).length }));
      return { status: 200, json: { list, days: BIN_DAYS, mkSet: this.mkSet(this.user(me.email)) } };
    }
    if (p === '/master/binRestore' && POST) {
      const h = this.hotel(b.id); if (!h || h.status !== 'deleted') throw err(404, 'That hotel is not in Deleted hotels.');
      const snap = this.kv('bin:' + h.id, { users: [], chx: {} });
      for (const old of snap.users || []) {   // put each login back; a password changed meanwhile is kept
        const cur = this.user(old.email);
        if (!cur) this.saveUser(old); else if (cur.hotel !== h.id) { cur.hotel = old.hotel; cur.access = old.access || []; this.saveUser(cur); }
      }
      { const m = this.kv('chxmap', {}); for (const k of Object.keys(snap.chx || {})) if (!m[k] || m[k].hotel === h.id) m[k] = snap.chx[k]; this.setKv('chxmap', m); }
      h.status = (h.deleted || {}).prev === 'off' ? 'off' : 'active'; delete h.deleted; this.saveHotel(h); this.sql.exec('DELETE FROM d_kv WHERE k=?', 'bin:' + h.id);
      this.log(me.email, 'restored hotel ' + h.name + ' (' + h.id + ') from Deleted hotels'); return ok({ restored: h.id, name: h.name });
    }
    if (p === '/master/binErase' && POST) {   // Erase now: needs the Master key and the hotel's name, then the full wipe
      const h = this.hotel(b.id); if (!h || h.status !== 'deleted') throw err(404, 'That hotel is not in Deleted hotels.');
      const mu = this.user(me.email);
      if (!this.mkSet(mu)) throw err(400, 'Make your Master key first (top of the Hotels page, Master key > Make a Master key), then erase. Nothing was erased.');
      if (!this.mkOk(mu, b.mkey)) throw err(403, 'That Master key is not right. Nothing was erased.');
      if (String(b.confirm || '').trim() !== h.name) throw err(400, 'Type the hotel\'s name exactly (' + h.name + ') to erase it for good. Nothing was erased.');
      this.eraseHotel(h); this.log(me.email, 'erased hotel ' + h.name + ' (' + h.id + ') for good (Erase now)'); return ok({ wipe: h.id, name: h.name });
    }
    if (p === '/master/trialEnd' && POST) {   // a free-trial hotel: make it a normal (paid) hotel, or give it more days
      const h = this.hotel(b.id); if (!h) throw err(404, 'That hotel was not found.'); if (h.status === 'deleted') throw err(409, BIN_MSG); if (!h.trial) throw err(400, 'This hotel is not on a free trial.');
      const days = Number(b.days) || 0;
      if (days > 0) { h.trial.until = Math.max(h.trial.until, now()) + Math.min(days, 90) * 864e5; this.log(me.email, 'gave ' + h.name + ' ' + days + ' more trial days'); }
      else { h.trialWas = h.trial; delete h.trial; if (h.note === 'Free trial') h.note = 'Was a free trial'; this.log(me.email, 'made ' + h.name + ' a paid hotel (trial ended)'); }
      this.saveHotel(h); return ok({ trial: this.trialOf(h) });
    }
    if (p === '/master/status' && POST) {   // the kill switch
      const h = this.hotel(b.id); if (!h) throw err(404, 'That hotel was not found.'); if (h.status === 'deleted') throw err(409, BIN_MSG); if (!['active', 'off'].includes(b.status)) throw err(400, 'Pick on or off.');
      h.status = b.status; h.statusAt = now(); this.saveHotel(h);
      if (b.status === 'off') this.sql.exec('DELETE FROM d_sessions WHERE email IN (SELECT email FROM d_users WHERE hotel=?)', h.id);   // everyone at that hotel is signed out at once
      this.log(me.email, 'turned ' + h.name + ' ' + b.status); return ok();
    }
    if (p === '/master/ownerInvite' && POST) { const h = this.hotel(b.id), u = h && h.status !== 'deleted' && h.ownerEmail && this.user(h.ownerEmail); if (!u) throw err(404, 'This hotel has no owner login.'); return ok(this.privateOf(u).length ? await this.privateInvite(u, req.origin, me.name) : await this.invite(u, req.origin, me.name)); }
    // "Set up rooms": who the hotel object is told is visiting. Asked again for EVERY request (index.js), so off / live / expired count at once.
    // It does not open the hotel: the session stays on the Hotels page, and hotel-setupvisit.js allows the set-up chat and nothing else.
    if (p === '/master/setupVisit') {
      const h = this.hotel((req.query || {}).hotel); if (!h || h.status !== 'active' || !this.isPrivate(h)) throw err(404, 'That hotel was not found.');
      const s = this.helpOf(h); if (!s.open) throw err(403, NO_HELP[s.live ? 'live' : 'off']);
      return { status: 200, json: { user: { email: me.email, name: 'Support (setup help)', role: 'owner', master: true }, hotel: { ...this.hotelPub(h), ...this.privPub(h, me) } } };
    }
    if (p === '/master/open' && POST) { const oh = this.hotel(b.id); if (!oh) throw err(404, 'That hotel was not found.'); if (oh.status === 'deleted') throw err(409, BIN_MSG);
      if (this.isPrivate(oh) && !this.grantOf(oh)) throw err(403, PRIVATE_MSG);
      this.leaveVisit(s, oh.id); if (this.isPrivate(oh)) this.visit(oh.id, 'open', 'Support opened the hotel (' + clip(me.name || me.email, 80) + ').');
      this.sql.exec('UPDATE d_sessions SET as_hotel=? WHERE h=?', b.id, s.key); return ok(); }
    if (p === '/master/close' && POST) { this.leaveVisit(s); this.sql.exec("UPDATE d_sessions SET as_hotel='' WHERE h=?", s.key); return ok(); }
    if (p === '/master/phone' && POST) { const { alert, code, error, ...x } = await SA.phone(this, me, b); if (error) throw err(code, error); return { status: 200, json: x, ...(alert ? { alert } : {}) }; }   // "Alert my phone" on the Hotels page
    if (p === '/master/mail' && POST) {
      const m = this.kv('mail', null) || {}; const user = clip(b.user, 120);
      if (user && !validEmail(user.toLowerCase())) throw err(400, 'Type the e-mail address that sends the messages.');
      const n = { host: clip(b.host, 100) || 'smtp.gmail.com', port: Number(b.port) || 465, user, from: user, fromName: clip(b.fromName, 60) || 'Hotel Desk', pass: b.pass ? String(b.pass).replace(/\s+/g, '').slice(0, 200) : (user === m.user ? m.pass : '') };
      this.setKv('mail', n); this.log(me.email, 'changed e-mail settings'); return ok();
    }
    if (p === '/master/mailTest' && POST) { this.lastMailError = ''; const sent = await this.mail(me.email, 'Hotel Desk test e-mail', 'This is a test from Hotel Desk. E-mail is working.\n'); if (!sent) throw err(400, this.lastMailError || 'Fill in the e-mail settings first.'); return ok({ to: me.email }); }
    throw err(404, 'Not found.');
  }
}
