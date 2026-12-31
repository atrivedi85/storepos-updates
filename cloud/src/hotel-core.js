// Hotel Desk (trivedipos.com/hotel): the hotel front-desk system's rules and storage.
// This file has no Cloudflare-specific code, so it can be tested on a plain computer (see hotel/README.md).
// `sql` is the Durable Object's SQLite: sql.exec(query, ...params).toArray().
// Card numbers are never stored: only the card type and the last 4 digits.
// One of these runs per hotel. Logins live in hotel-dir.js (the directory); every request arrives with `me` already checked.
import * as SEEN from './hotel-actseen.js';
import * as nc from 'node:crypto';
import * as SELL from './hotel-sell.js';
import { touchAri, queueWanted } from './hotel-channels.js';
import * as CX from './hotel-channex.js';
import * as GM from './hotel-guestmsg.js';
import * as RU from './hotel-rules.js';
import { offer as ariOffer, ctxFor as ariCtx, PLACES, placesOf, sellKey, sellWords, placeOf, sellRank, mixedType, placeAvail } from './hotel-ari.js';
import * as RW from './hotel-rulesrun.js';
import * as RP from './hotel-reports.js';
import { noteSignin } from './hotel-reports2.js';
import * as SG from './hotel-setupguide.js';   // the set-up guide from 0 to 100 percent (Dec 30 2026)
import * as PC from './hotel-precheck.js';
import { recheck as recheckIn } from './hotel-recheck.js';
import * as BK from './hotel-backup.js';
import * as IM from './hotel-import.js';
import * as AI from './hotel-ai.js';
import * as HP from './hotel-private.js';   // private hotels: what a support visit may not do
import * as SC from './hotel-setupchat.js';
import * as OC from './hotel-otachat.js';
import * as VOICE from './hotel-voice.js';
import * as GD from './hotel-guide.js';
import * as AS from './hotel-assist.js';
import * as LR from './hotel-learn.js';
import * as RPLY from './hotel-reply.js';
import * as AC from './hotel-auditcheck.js';
import * as CU from './hotel-catchup.js';
import * as UF from './hotel-unifi.js';
import * as DNR from './hotel-dnr.js';
import * as CARD from './hotel-card.js';
import * as KI from './hotel-kiosk.js';
import * as NF from './hotel-notify.js';
import * as CH from './hotel-chat.js';
import * as GP from './hotel-gphoto.js';
import * as HKS from './hotel-hk.js';
import * as AH from './hotel-audithist.js';
import * as GR from './hotel-grocery.js';
import * as NM from './hotel-nightmail.js';
import * as AL from './hotel-alerts.js';
import * as OV from './hotel-overview.js';
// The folio a guest gets by e-mail shows how it should look: an edited line and its reversal (with their taxes) are left out and the
// "[edited by ...]" notes taken off (same rule as cleanFolioLines in hotel/app/app.js). The balance does not change.
function cleanFolioLines(lines) {
  const isEd = l => /^EDIT #\d+:/.test(l.comment || ''), byId = new Map(lines.map(l => [l.id, l])), rev = new Map(), hide = new Set(), taxOf = new Map();
  for (const l of lines) { const m = String(l.comment || '').match(/^EDIT #(\d+):/); if (m && byId.has(+m[1])) rev.set(+m[1], l); }
  const taxesAfter = i => { const out = [], l = lines[i]; for (let j = i + 1; j < lines.length && lines[j].par === l.code && !isEd(lines[j]) && !/^Corrected/.test(lines[j].comment || ''); j++) out.push(lines[j]); return out; };
  lines.forEach((l, i) => { if (!(rev.has(l.id) || isEd(l))) return; hide.add(l.id); if (l.par) return; const t = taxesAfter(i); t.forEach(x => hide.add(x.id)); if (rev.has(l.id)) taxOf.set(l.id, t); });
  // the corrected line takes the old line's place (owner, Dec 4: "keep it at the same one"): same item number, same spot, same date unless it was moved to another day
  const repl = new Map(), used = new Set();
  for (const [id, R] of rev) { const o = byId.get(id); let n = lines.find(l => l.repl === id); if (!n) n = lines.find(l => l.id > R.id && !isEd(l) && !used.has(l.id) && !hide.has(l.id) && (l.rsn || '') === (R.rsn || '') && (o.par ? l.code === o.code && l.par === o.par : !l.par)); if (n) { repl.set(n.id, id); used.add(n.id); } }
  const ov = new Map(), key = new Map(), sub = new Map(), shown = new Map(), info = new Map(), money = v => (Math.abs(v) / 100).toFixed(2);
  const rootOf = id => { let k = id, seen = 0; while (repl.has(k) && seen++ < 50) k = repl.get(k); return k; };
  lines.forEach((l, i) => { if (hide.has(l.id) || key.has(l.id)) return; const k = rootOf(l.id); if (k === l.id) { key.set(l.id, l.id); sub.set(l.id, 0); return; }
    const o = byId.get(repl.get(l.id)), R = rev.get(o.id), root = byId.get(k); key.set(l.id, k); sub.set(l.id, l.id); shown.set(l.id, k);
    const d = root && R && l.bdate === R.bdate ? { bdate: root.bdate, at: root.at } : { bdate: l.bdate, at: l.at }; ov.set(l.id, d);
    info.set(l.id, 'Changed from ' + (o.descr || o.code) + ' ' + money(o.amount) + ' by ' + (R.appr || R.user || '') + ': ' + (R.rsn || String(R.comment || '').replace(/^EDIT #\d+:\s*/, '')));
    if (!l.par) { const ot = taxOf.get(o.id) || []; taxesAfter(i).forEach((t, j) => { if (hide.has(t.id)) return; key.set(t.id, k); sub.set(t.id, t.id); if (ot[j]) shown.set(t.id, rootOf(ot[j].id) === ot[j].id ? ot[j].id : shown.get(ot[j].id) || ot[j].id); ov.set(t.id, d); }); } });
  return lines.filter(l => !hide.has(l.id)).sort((a, b) => key.get(a.id) - key.get(b.id) || sub.get(a.id) - sub.get(b.id))
    .map(l => ({ ...l, ...(ov.get(l.id) || {}), shown: shown.get(l.id) || l.id, edInfo: info.get(l.id) || '', comment: String(l.comment || '').replace(/\s*\[(edited|entered) by [^\]]*\]/g, '').replace(/^Corrected \(was line \d+\)$/, '').trim() }));
}

const now = () => Date.now();
const sha = s => nc.createHash('sha256').update(s).digest('hex');
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z'));
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const nightsBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const cents = v => { const n = Math.round(Number(v)); if (!Number.isFinite(n)) throw err(400, 'That amount is not a number.'); return n; };
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const PAY_TYPES = ['CASH', 'CRED', 'AREC', 'GFTCRD'];
const ACTIVE = ['reserved', 'inhouse'];
const CODE_TYPES = ['ROOM', 'MISC', 'CASH', 'CRED', 'AREC', 'GFTCRD', 'ADMIN'];
const t12 = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); if (!m) return String(t || ''); const h = +m[1]; return ((h % 12) || 12) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM'); };
const usd = v => '$' + (v / 100).toFixed(2);
const cityLine = c => [c.city, [c.state, c.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const tierText = c => {   // the sliding cancellation fee (Setup > Cancellation Tiers) as sentences
  const T = ((c.rules || {}).cancel || {}).tiers || []; if (!T.length) return ''; const w = x => x.kind === 'night' ? 'one night is charged' : x.kind === 'pct' ? x.value + '% of the stay is charged' : x.kind === 'stay' ? 'the whole stay is charged' : 'there is no charge';
  return 'Cancel more than ' + Math.max(...T.map(x => x.hours)) + ' hours before arrival and there is no charge. ' + T.map(x => 'Within ' + x.hours + ' hours of arrival, ' + w(x) + '.').join(' ');
};
export const defaultCancelText = h => 'Please cancel at least ' + h + ' hours before your arrival to avoid a charge for the first night.';
/* The hotel's policies as plain sentences (only the ones that are filled in). */
export function policyLines(c) {
  const p = c.policies; if (!p) return [];
  const L = [(p.cancelText || tierText(c) || defaultCancelText(p.cancelHours))]; const dl = RW.depositLine(c); if (dl) L.push(dl); if (p.deposit > 0) L.push('A deposit of ' + usd(p.deposit) + ' is taken when you book.'); if (p.hold > 0) L.push('A card hold of ' + usd(p.hold) + ' per stay is placed for incidentals.');
  L.push(p.pets === 'yes' ? 'Pets are allowed' + (p.petFee > 0 ? ' for a fee of ' + usd(p.petFee) + ' per night.' : '.') : 'Pets are not allowed.'); if (p.smokingFee > 0) L.push('A smoking fee of ' + usd(p.smokingFee) + ' applies to a room that was smoked in.'); if (p.other) L.push(p.other); return L;
}

/* The starter setup: rooms, room types, taxes and posting codes. Everything can be changed in Setup. */
function starterConfig(template) {
  const blank = template !== 'ky55';
  let types = [['NK', 'King', 8000], ['NK1', 'King (1st floor)', 8000], ['NQ', 'Queen', 8000], ['NQQ', 'Two Queens', 8500], ['HNK', 'Accessible King', 8000], ['HNQ', 'Accessible Queen', 8000],
    ['SNK', 'King Suite', 10500], ['SNK1', 'King Suite (1st floor)', 10500], ['SNQQ', 'Two Queens Suite', 10500]].map(([code, name, rate]) => ({ code, name, rate }));
  const R = 'SNK1 101,NK 102,NQQ 103,SNQQ 104,NQQ 105,SNQQ 106,NK 107,HNK 109,NQQ 111,NK 128,NK1 129,HNK 130,NK 131,NQQ 132,NQQ 133,NK 134,HNQ 135,SNK 136,NQQ 137,SNK 138,SNK1 139,NK 140,' +
    'SNK1 201,NK 202,NK 203,SNK 204,NK 205,SNQQ 206,NQQ 207,NQQ 208,NQQ 209,NQ 210,NK 211,NQQ 212,NK 213,NK 214,NK 218,NQQ 219,NQQ 220,NQQ 221,NQQ 222,NK 223,NQQ 224,NK1 225,NQQ 226,NQQ 227,NK 228,NQQ 229,NK 230,NK 231,SNK 232,NK 233,SNK 234,SNK1 235,NK 236';
  let rooms = R.split(',').map(x => { const [type, no] = x.split(' '); return { no, type, floor: no[0], nosmoke: false, accessible: /^H/.test(type), rentLast: false }; });
  let taxes = [{ code: 'T1', name: 'State Tax', pct: 6.24 }, { code: 'T2', name: 'City / County Tax', pct: 3 }, { code: 'T3', name: 'Occupancy Tax', pct: 1 }];
  // A new hotel starts blank: three sample room types, no rooms, and taxes at 0% for the owner to fill in.
  if (blank) { types = [['K', 'King', 9000], ['QQ', 'Two Queens', 9500], ['STE', 'Suite', 12000]].map(([code, name, rate]) => ({ code, name, rate })); rooms = []; taxes = taxes.map(t => ({ ...t, pct: 0 })); }
  const all = ['T1', 'T2', 'T3'];
  const C = (code, name, type, tax) => ({ code, name, type, tax: tax || [] });
  const codes = [C('RM', 'Room Charge', 'ROOM', all), C('NS', 'No Show Charge', 'ROOM', all), C('CXL', 'Cancellation / Early Check-out', 'ROOM', all), C('RL', 'Rollaway Charge', 'ROOM', all),
    C('PET', 'Pet Charge', 'MISC', all), C('DAMG', 'Damages / Missing items', 'MISC'), C('DEPK', 'Deposit Kept (no tax)', 'MISC'), C('ECI', 'Early Check-in Fee (no tax)', 'MISC'), C('MS', 'Miscellaneous', 'MISC'), C('MR', 'Meeting Room', 'MISC', ['T1']), C('LV', 'Valet / Laundry', 'MISC', ['T1']),
    C('LD', 'Phone Charge', 'MISC', ['T1']), C('FX', 'Fax Charge', 'MISC', ['T1']),
    C('CA', 'Cash', 'CASH'), C('CK', 'Check', 'CASH'), C('VI', 'Visa', 'CRED'), C('MC', 'Master Card', 'CRED'), C('AX', 'American Express', 'CRED'), C('DS', 'Discover', 'CRED'),
    C('DB', 'Direct Bill', 'AREC'), C('GC', 'Gift Card', 'GFTCRD'), C('GR', 'Guest Refund', 'CASH'), C('PO', 'Cash Paid Out', 'CASH'), C('WO', 'Write-off', 'ADMIN'), C('ADM', 'Admin.', 'ADMIN')];
  return { name: 'My Hotel', address: '', phone: '', bdate: '', types, rooms, taxes, codes, housekeepers: [], nextConf: 10001, checkoutTime: '11:00', checkinTime: '15:00', regText: 'I agree to pay all charges for this stay. The hotel is not responsible for valuables left in the room.' };
}

/* The guest rewards program each hotel runs for its own guests (config key `rewards`). Off until the owner turns it on in Setup. */
function defaultRewards() {
  return { enabled: false, name: 'Guest Rewards', earn: 'nights', perNight: 100, perDollar: 10, pointValue: 1, minRedeem: 1000, tiers: [
    { name: 'Member', min: 0, message: 'Welcome back. Thank you for being a member.', amenity: '' },
    { name: 'Silver', min: 2000, message: 'Silver member. Thank the guest for staying with us again.', amenity: 'Bottled water' },
    { name: 'Gold', min: 6000, message: 'Gold member. Greet the guest by name and offer a late check-out if we can.', amenity: 'Snack basket' },
    { name: 'Platinum', min: 15000, message: 'Platinum member. Our most loyal guest: offer a room upgrade if one is free.', amenity: 'Fruit and a handwritten note' }] };
}
// What each login may do (owner, Dec 20 2026): Setup > Logins has switches per person. A role starts as it always was (manager: all on;
// night auditor: night audit on; front desk / housekeeping: off); the owner turns single things on or off. Stored by e-mail in kv 'perms'.
// Owner-only things (Payments by Type, deleting a stay, Logins) are NOT switches and stay owner-only.
export const PERM_KEYS = ['rate', 'edit', 'money', 'audit', 'reports', 'setup'];
const PERM_DEF = { manager: { rate: 1, edit: 1, money: 1, audit: 1, reports: 1, setup: 1 }, night: { audit: 1 } };
export const permDefaults = role => Object.fromEntries(PERM_KEYS.map(k => [k, !!(PERM_DEF[role] || {})[k]]));
const HK_ROLES = ['hk', 'hks'];   // housekeeping and housekeeping supervisor: the housekeeping screen only (the supervisor may also mark rooms Ready)
const NUMKEYS = [['perNight', 'Points per night'], ['perDollar', 'Points per dollar'], ['pointValue', 'Point value (cents)'], ['minRedeem', 'Minimum points to redeem']];
/* Housekeeping defaults: cleaning schedules (F = full, L = light, N = none, one letter per day) and work order reasons. */
const defaultSchedules = () => [{ id: 'trad', name: 'Traditional', days: ['F', 'F', 'F', 'F', 'F', 'F', 'F'] }];
const DEFAULT_REASONS = ['Deep Cleaning', 'Drapes', 'Glass', 'Heat/Air Conditioning', 'Door Lock', 'Maintenance', 'Painting', 'Telephone', 'Plumbing', 'Renovations', 'Television'];
const defaultReasons = () => DEFAULT_REASONS.map(name => ({ name, active: true }));
const digitsOnly = x => String(x || '').replace(/\D/g, '');
const idNorm = x => String(x || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
const nameNorm = x => String(x || '').trim().toLowerCase();

// The taxes of a charge plus the taxes of the room charge (owner, Dec 7 2026: recurring charges and pet fees get sales tax AND innkeeper's tax).
// Owner (Dec 20 2026): "make sure it does not charge tax on the early check-in fee". A charge named early check-in (or code ECI) never gets tax,
// whatever boxes are ticked in Setup > Posting Codes.
export const noTaxCharge = k => !!k && (String(k.code || '').toUpperCase() === 'ECI' || /\bearly[\s-]*check[\s-]*in\b/i.test(String(k.name || '')));
export function taxWithRoom(c, k) { const rm = (c.codes || []).find(x => x.code === 'RM') || (c.codes || []).find(x => x.type === 'ROOM') || {}; return [...new Set([...(k.tax || []), ...(rm.tax || [])])].filter(tc => (c.taxes || []).some(t => t.code === tc)); }

export class HotelCore {
  constructor(sql) {
    this.sql = sql;
    for (const q of ['CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)', CARD.TABLE, KI.TABLE, 'CREATE INDEX IF NOT EXISTS cardtx_res ON cardtx(res)', 'CREATE INDEX IF NOT EXISTS cardtx_idem ON cardtx(idem)',
      'CREATE TABLE IF NOT EXISTS res(id INTEGER PRIMARY KEY, status TEXT, arrive TEXT, depart TEXT, room TEXT, name TEXT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS lines(id INTEGER PRIMARY KEY AUTOINCREMENT, res INTEGER NOT NULL, bdate TEXT, at INTEGER, code TEXT, descr TEXT, comment TEXT, amount INTEGER NOT NULL, user TEXT)',
      'CREATE INDEX IF NOT EXISTS lines_res ON lines(res)', 'CREATE INDEX IF NOT EXISTS lines_bdate ON lines(bdate)',
      'CREATE TABLE IF NOT EXISTS blocks(id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT, start TEXT, end TEXT, reason TEXT)',
      'CREATE TABLE IF NOT EXISTS audits(bdate TEXT PRIMARY KEY, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS companies(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS ar(id INTEGER PRIMARY KEY AUTOINCREMENT, company INTEGER NOT NULL, res INTEGER, bdate TEXT, at INTEGER, kind TEXT, descr TEXT, amount INTEGER NOT NULL, user TEXT)',
      'CREATE TABLE IF NOT EXISTS grps(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS shifts(id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT, open_at INTEGER, close_at INTEGER, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS dnr(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS members(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS work_orders(id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT, reason TEXT, notes TEXT, status TEXT, created_at INTEGER, created_by TEXT, created_bdate TEXT, done_at INTEGER, done_by TEXT, ooo_block_id INTEGER)',
      'CREATE TABLE IF NOT EXISTS grocery(id INTEGER PRIMARY KEY AUTOINCREMENT, bdate TEXT, cents INTEGER NOT NULL, who TEXT, note TEXT, by TEXT, at INTEGER, void INTEGER NOT NULL DEFAULT 0, void_by TEXT)',
      'CREATE INDEX IF NOT EXISTS grocery_day ON grocery(bdate)',
      'CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, user TEXT, line TEXT)',
      // selling online and channels (Nov 2026): rates/restrictions by date, manual caps per channel, calendar holds, change queue, sync log, photos, booking requests
      'CREATE TABLE IF NOT EXISTS ari(type TEXT, date TEXT, plan TEXT, rate INTEGER, minstay INTEGER, maxstay INTEGER, cta INTEGER, ctd INTEGER, stop INTEGER, PRIMARY KEY(type,date,plan))',
      'CREATE TABLE IF NOT EXISTS allot(type TEXT, date TEXT, channel TEXT, cap INTEGER, PRIMARY KEY(type,date,channel))',
      'CREATE TABLE IF NOT EXISTS holds(id INTEGER PRIMARY KEY AUTOINCREMENT, feed INTEGER, uid TEXT, type TEXT, room TEXT, start TEXT, end TEXT, summary TEXT, seen INTEGER)',
      'CREATE UNIQUE INDEX IF NOT EXISTS holds_uid ON holds(feed, uid)',
      'CREATE TABLE IF NOT EXISTS feeds(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS chq(id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT, type TEXT, start TEXT, end TEXT, at INTEGER)',
      'CREATE TABLE IF NOT EXISTS chlog(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, channel TEXT, kind TEXT, ok INTEGER, msg TEXT)',
      'CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, mime TEXT, data TEXT, at INTEGER)',
      'CREATE TABLE IF NOT EXISTS breq(id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT, created INTEGER, data TEXT NOT NULL)',
      // rules and settings (Nov 2026): who changed which setting, and a log of room status changes (for the housekeeping reports)
      'CREATE TABLE IF NOT EXISTS setlog(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, user TEXT, role TEXT, area TEXT, key TEXT, old TEXT, new TEXT, bdate TEXT)',
      'CREATE TABLE IF NOT EXISTS hklog(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, bdate TEXT, room TEXT, from_c TEXT, to_c TEXT, user TEXT, kind TEXT)',
      // reports (Nov 2026): the saved night audit pack, staff sign-ins, and the lost and found log
      'CREATE TABLE IF NOT EXISTS auditpack(bdate TEXT PRIMARY KEY, at INTEGER, by TEXT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS signins(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, user TEXT, kind TEXT, n INTEGER)', 'CREATE UNIQUE INDEX IF NOT EXISTS signins_u ON signins(user, at, kind)',
      'CREATE TABLE IF NOT EXISTS lostfound(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)',
      // pre-check-in pictures (ID photo, signature), imported guest profiles and the list of imports (for Undo), nightly copies of the hotel (14 days)
      'CREATE TABLE IF NOT EXISTS pcfiles(res INTEGER NOT NULL, kind TEXT NOT NULL, mime TEXT, data TEXT, at INTEGER, PRIMARY KEY(res, kind))',
      'CREATE TABLE IF NOT EXISTS profiles(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS imports(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS asklog(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, bdate TEXT, role TEXT, q TEXT, norm TEXT, tool TEXT, params TEXT, outcome TEXT, total INTEGER, vote INTEGER DEFAULT 0, want TEXT)',   // Ask Hotel Desk questions (masked text, never the answer): hotel-learn.js
      ...HKS.TABLES,   // housekeeping damage photos (hotel-hk.js)
      'CREATE TABLE IF NOT EXISTS repuse(day TEXT NOT NULL, id TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day, id))',   // how often each report is opened (only the report id): fills the TOP 10 LIST on Reports
      'CREATE TABLE IF NOT EXISTS uxlog(day TEXT NOT NULL, kind TEXT NOT NULL, place TEXT NOT NULL, msg TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day, kind, place, msg))',   // where people get stuck (hotel-learn.js): counts per day, masked messages, never who
      'CREATE TABLE IF NOT EXISTS aireads(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, bdate TEXT, state TEXT, idtype TEXT, filled TEXT, wrong TEXT)',   // AI Check-in: which boxes staff changed, per issuing state (names only): hotel-learn.js
      'CREATE TABLE IF NOT EXISTS backups(day TEXT NOT NULL, part INTEGER NOT NULL, data TEXT, PRIMARY KEY(day, part))', NF.TABLE, ...NF.INDEXES, ...CH.TABLES, ...AL.TABLES, ...GP.TABLES, ...GM.TABLES, ...CX.TABLES]) this.sql.exec(q);
    // columns added later (a hotel that already exists keeps its data; the new columns start empty)
    const addCol = (t, d) => { try { if (!this.rows('PRAGMA table_info(' + t + ')').some(x => x.name === d.split(' ')[0])) this.sql.exec('ALTER TABLE ' + t + ' ADD COLUMN ' + d); } catch (e) { /* already there */ } };
    for (const d of ['par TEXT', 'rsn TEXT', 'appr TEXT', 'voided INTEGER', 'own INTEGER', 'repl INTEGER']) addCol('lines', d);
    for (const d of ['prio TEXT', 'due_at INTEGER', 'kind TEXT']) addCol('work_orders', d);
    addCol('grocery', 'typed INTEGER');   // when a back-dated grocery entry was really typed in (owner, Dec 17)
    this.clock = () => Date.now();   // tests may replace this to pretend it is another time
  }
  // The 15-minute timer's work for this hotel (see hotel-rulesrun.js). `ms` is a pretend time for tests.
  cronTick(hotel, ms) { this.curOwner = false; this.visitor = false; CH.purge(this, ms); const r = RW.cronTick(this, hotel, ms); AL.tick(this, hotel, ms || this.clock(), r.mails); return r; }   // Staff Chat: everything older than 60 days is deleted
  rows(q, ...p) { return this.sql.exec(q, ...p).toArray(); }
  one(q, ...p) { const r = this.rows(q, ...p); return r.length ? r[0] : null; }
  kv(k, d) { const r = this.one('SELECT v FROM kv WHERE k=?', k); return r ? JSON.parse(r.v) : d; }
  setKv(k, v) { this.sql.exec('INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)', k, JSON.stringify(v)); }
  cfg() { const c = this.kv('config', null) || starterConfig(); c.packages = c.packages || []; c.rateRules = c.rateRules || []; c.weeklyNights = c.weeklyNights >= 2 ? c.weeklyNights : 7; c.weeklyAutoOn = c.weeklyAutoOn === true; delete c.weeklyAuto; c.midNights = c.midNights >= 2 ? c.midNights : 0; c.cardPct = c.cardPct > 0 ? c.cardPct : 0; c.payFeePct = c.payFeePct > 0 ? c.payFeePct : 0; c.rewards ={ ...defaultRewards(), ...(c.rewards || {}) };
    if (!Array.isArray(c.cleanSchedules) || !c.cleanSchedules.length) c.cleanSchedules = defaultSchedules();
    if (!Array.isArray(c.woReasons)) c.woReasons = defaultReasons();
    SELL.fillConfig(c); RU.fillRules(c);
    for (const r of c.rooms || []) if (!c.cleanSchedules.some(x => x.id === r.sched)) r.sched = c.cleanSchedules[0].id;   // a room with no schedule uses the first one
    return c; }
  // A line for the notification bell (hotel-notify.js): tab = 'bookings' | 'changes' | 'alerts'; kind = the bold source word; ref = 'res:<id>' or a screen name
  note(tab, kind, ref, text) { NF.note(this, tab, kind, ref, text); }
  log(user, line) { this.sql.exec('INSERT INTO log(at,user,line) VALUES(?,?,?)', now(), user || '', String(line).slice(0, 300)); this.sql.exec('DELETE FROM log WHERE id < (SELECT MAX(id) - 20000 FROM log)'); }

  /* ---------- companies, groups, rates ---------- */
  company(id) { const r = this.one('SELECT id, data FROM companies WHERE id=?', Number(id) || 0); return r ? { ...JSON.parse(r.data), id: r.id } : null; }
  companies() { return this.rows('SELECT id, data FROM companies').map(r => ({ ...JSON.parse(r.data), id: r.id })); }
  group(id) { const r = this.one('SELECT id, data FROM grps WHERE id=?', Number(id) || 0); return r ? { ...JSON.parse(r.data), id: r.id } : null; }
  groups() { return this.rows('SELECT id, data FROM grps').map(r => ({ ...JSON.parse(r.data), id: r.id })); }
  arBalance(id) { return this.one('SELECT COALESCE(SUM(amount),0) n FROM ar WHERE company=?', id).n; }
  // The standard rate for a room type on a date: the type's rate, unless a "rates by date" line covers that day (the last matching line wins).
  // `nights` = how long the whole stay is. When it reaches the hotel's weekly-stay length (Setup > Room Types and Rates) and the type has a weekly price, that price replaces the normal one.
  weeklyApplies(c, type, nights) { const t = c.types.find(x => x.code === type); return !!(t && t.weekly > 0 && nights >= (c.weeklyNights || 7)); }
  // Weekly billing is in complete blocks of N nights: only the first floor(nights / N) x N nights of a stay get the weekly price (`idx` = which night of the stay this is, 0 = the first).
  weeklyNight(c, type, nights, idx) { return nights != null && this.weeklyApplies(c, type, nights) && (idx || 0) < Math.floor(nights / (c.weeklyNights || 7)) * (c.weeklyNights || 7); }
  // Short-stay price (Setup > Room Types and Rates, "4-night price"): the nights that are left after the full weekly blocks (all nights when the type has no weekly price)
  // get the type's short-stay price when there are at least `midNights` of them. Off (midNights 0, or the type has no short-stay price) = nothing changes.
  shortNight(c, type, nights, idx) {
    const t = c.types.find(x => x.code === type), M = c.midNights || 0; if (nights == null || !(t && t.mid > 0 && M >= 2)) return false;
    const W = c.weeklyNights || 7, full = this.weeklyApplies(c, type, nights) ? Math.floor(nights / W) * W : 0, i = idx || 0; return nights - full >= M && i >= full && i < nights;
  }
  // The card price: the cash price plus cardPct percent (two decimals), rounded to the cent. Only for a stay with "Pays with" = Card and a worked-out (not typed, group, company or day-use) price.
  cardUp(c, v) { const p = Math.round((c.cardPct || 0) * 100); return p > 0 ? Math.round(v * (10000 + p) / 10000) : v; }
  rateFor(c, type, d, nights, idx) {
    if (this.weeklyNight(c, type, nights, idx)) return c.types.find(x => x.code === type).weekly;
    if (this.shortNight(c, type, nights, idx)) return c.types.find(x => x.code === type).mid;
    const t = c.types.find(x => x.code === type); let v = t ? t.rate : 0; const dow = new Date(d + 'T00:00:00Z').getUTCDay();
    for (const r of c.rateRules) if (r.from <= d && d <= r.to && (r.type === '*' || r.type === type) && (!r.days || !r.days.length || r.days.includes(dow))) v = r.rate;
    return v;
  }
  // Has this group let go of its unsold rooms for the night `d`? Rolling (cutoffDays): each night goes back on sale cutoffDays before it
  // (business date > night - cutoffDays). Otherwise the fixed cut-off date: released once the business date is past it.
  groupReleased(c, g, d) { if (g.cutoffDays != null) return c.bdate > addDays(d, -g.cutoffDays); return !!g.cutoff && g.cutoff < c.bdate; }
  // Rooms of a type that groups are still holding on a night (blocks not picked up yet, until the cut-off date passes).
  groupHold(c, type, d, exceptGroup, act, grps) {
    let n = 0;
    for (const g of grps) { if (g.id === exceptGroup || g.status === 'cancelled' || !(g.arrive <= d && d < g.depart) || this.groupReleased(c, g, d)) continue; const blk = (g.blocks || {})[type] || 0; if (!blk) continue; n += Math.max(0, blk - act.filter(r => r.groupId === g.id && r.type === type && r.arrive <= d && d < r.depart).length); }
    return n;
  }

  /* ---------- guest rewards program ---------- */
  member(id) { const r = this.one('SELECT id, data FROM members WHERE id=?', Number(id) || 0); return r ? { ...JSON.parse(r.data), id: r.id } : null; }
  members() { return this.rows('SELECT id, data FROM members ORDER BY id').map(r => ({ ...JSON.parse(r.data), id: r.id })); }
  putMember(m) { const { id, ...d } = m; this.sql.exec('UPDATE members SET data=? WHERE id=?', JSON.stringify(d), id); }
  tierOf(rw, earned) { let t = rw.tiers[0]; for (const x of rw.tiers) if (x.min <= earned && x.min >= t.min) t = x; return t; }
  rwOn(c) { return !!(c.rewards && c.rewards.enabled); }
  rwNeedOn(c) { if (!this.rwOn(c)) throw err(400, 'The rewards program is not turned on. Turn it on in Setup > Rewards.'); }
  slimMember(m, rw) { return { id: m.id, number: m.number, last: m.last, first: m.first, phone: m.phone, guestId: m.guestId, points: m.points, earned: m.earned, tier: this.tierOf(rw, m.earned).name, nights: m.nights, stays: m.stays, revenue: m.revenue, joined: m.joined }; }
  memberLog(m, me, c, what, points, res) { m.log.push({ at: now(), bdate: c.bdate, by: me.username, what: clip(what, 200), points, ...(res ? { res } : {}) }); m.log = m.log.slice(-100); }
  // A member found by the same guest ID, the same last + first name, or the same phone (7 or more digits).
  memberFind(g, exceptId) {
    const id = idNorm(g.guestId), last = nameNorm(g.last), first = nameNorm(g.first), ph = digitsOnly(g.phone);
    return this.members().find(m => m.id !== exceptId && ((id && idNorm(m.guestId) === id) || (last && first && nameNorm(m.last) === last && nameNorm(m.first) === first) || (ph.length >= 7 && digitsOnly(m.phone).slice(-10) === ph.slice(-10)))) || null;
  }
  memberSave(a, me, c) {
    this.rwNeedOn(c); const m = a.id ? this.member(a.id) : { number: '', joined: c.bdate, points: 0, earned: 0, nights: 0, revenue: 0, stays: 0, log: [] };
    if (a.id && !m) throw err(404, 'That member was not found.');
    for (const [k, n] of [['last', 60], ['first', 60], ['phone', 30], ['email', 100], ['guestId', 40]]) if (k in a || !a.id) m[k] = clip(a[k], n);
    if (!m.last) throw err(400, 'Type the member\'s last name.');
    const gid = idNorm(m.guestId), ph = digitsOnly(m.phone);
    const dup = this.members().find(x => x.id !== m.id && ((gid && idNorm(x.guestId) === gid) || (nameNorm(x.last) === nameNorm(m.last) && nameNorm(x.first) === nameNorm(m.first) && digitsOnly(x.phone) === ph)));
    if (dup) throw err(409, 'That guest is already a member: ' + dup.number + ' ' + dup.last + (dup.first ? ', ' + dup.first : '') + '. Search for them instead (a different person with the same name needs a phone number or guest ID).');
    if (!a.id) { const n = this.kv('memberNext', 100001); m.number = 'R' + n; this.setKv('memberNext', n + 1); this.memberLog(m, me, c, 'Enrolled', 0); this.sql.exec('INSERT INTO members(data) VALUES(?)', JSON.stringify(m)); m.id = this.one('SELECT MAX(id) n FROM members').n; this.log(me.username, 'rewards enroll ' + m.number); }
    else { this.putMember(m); this.log(me.username, 'rewards member changed ' + m.number); }
    return m;
  }
  memberAdjust(a, me, c) {
    this.rwNeedOn(c); const m = this.member(a.id); if (!m) throw err(404, 'That member was not found.');
    const pts = Number(a.points), why = clip(a.reason, 200); if (!Number.isInteger(pts) || pts === 0 || Math.abs(pts) > 1e7) throw err(400, 'Type the points to add or take off, a whole number (for example 500 or -200).');
    if (!why) throw err(400, 'Type the reason for the adjustment.'); if (m.points + pts < 0) throw err(400, 'The balance cannot go below 0. ' + m.number + ' has ' + m.points + ' points.');
    m.points += pts; this.memberLog(m, me, c, 'Adjustment: ' + why, pts); this.putMember(m); this.log(me.username, 'rewards adjust ' + m.number + ' ' + pts); return m;
  }
  linkMember(r, mid, me, c) {   // sets or clears the member on a reservation (the caller saves it)
    if (!mid) { if (r.memberId) r.history.push({ at: now(), by: me.username, what: 'Removed from rewards (' + r.memberNo + ')' }); delete r.memberId; delete r.memberNo; return; }
    if (Number(mid) === r.memberId) return; this.rwNeedOn(c); const m = this.member(mid); if (!m) throw err(404, 'That rewards member was not found.');
    r.memberId = m.id; r.memberNo = m.number; r.history.push({ at: now(), by: me.username, what: 'Rewards member ' + m.number + ' linked' });
  }
  // Check-out: points for the nights (or the room revenue) on the folio. A night counts when its room charges net above zero.
  rwEarn(r, me, c) {
    const rw = c.rewards; if (!rw.enabled || !r.memberId || r.rwEarned) return; const m = this.member(r.memberId); if (!m) return;
    const byDay = {}; for (const l of this.rows("SELECT bdate, SUM(amount) n FROM lines WHERE res=? AND code='RM' GROUP BY bdate", r.id)) byDay[l.bdate] = l.n;
    const nights = Object.values(byDay).filter(n => n > 0).length, revenue = Math.max(0, Object.values(byDay).reduce((a, b) => a + b, 0));
    const points = rw.earn === 'revenue' ? Math.floor(revenue / 100) * rw.perDollar : nights * rw.perNight;
    m.points += points; m.earned += points; m.nights += nights; m.revenue += revenue; m.stays += 1; r.rwEarned = { points, nights, revenue };
    this.memberLog(m, me, c, 'Stay ' + r.conf + ': +' + points + ' points', points, r.id); this.putMember(m);
    r.history.push({ at: now(), by: me.username, what: 'Rewards: +' + points + ' points to ' + m.number });
  }
  rwUndo(r, me, c) {
    const e = r.rwEarned; if (!e) return; const m = this.member(r.memberId); delete r.rwEarned; if (!m) return;
    const take = Math.min(m.points, e.points); m.points -= take; m.earned = Math.max(0, m.earned - e.points); m.nights = Math.max(0, m.nights - e.nights); m.revenue = Math.max(0, m.revenue - e.revenue); m.stays = Math.max(0, m.stays - 1);
    this.memberLog(m, me, c, 'Check-out undone: −' + take + ' points', -take, r.id); this.putMember(m);
  }
  redeem(a, me, c, r, k) {
    this.rwNeedOn(c); const rw = c.rewards; if (a.kind !== 'payment') throw err(400, 'Rewards Redemption is a payment. Use Post Payment.');
    if (!r.memberId) throw err(400, 'This reservation has no rewards member. Add the guest to the program first.'); const m = this.member(r.memberId); if (!m) throw err(404, 'That rewards member was not found.');
    const pts = Number(a.points); if (!Number.isInteger(pts) || pts <= 0) throw err(400, 'Type the points to redeem, a whole number.');
    if (rw.pointValue < 1) throw err(400, 'Points are not worth anything yet. Set the point value in Setup > Rewards.');
    if (pts < rw.minRedeem) throw err(400, 'The least that can be redeemed is ' + rw.minRedeem + ' points.'); if (pts > m.points) throw err(400, m.number + ' has only ' + m.points + ' points.');
    const value = pts * rw.pointValue, bal = this.balance(r.id); if (value > bal) throw err(400, 'That is worth ' + (value / 100).toFixed(2) + ', more than the folio balance of ' + (bal / 100).toFixed(2) + '.');
    this.addLine(r.id, c, k.code, -value, pts + ' points, member ' + m.number, me.username); m.points -= pts; this.memberLog(m, me, c, 'Redeemed ' + pts + ' points on ' + r.conf, -pts, r.id); this.putMember(m);
    this.log(me.username, 'rewards redeem ' + m.number + ' ' + pts); return { balance: this.balance(r.id), points: m.points, value };
  }
  // Setup > Rewards: checks the typed settings and returns the clean object.
  cleanRewards(n, old) {
    const o = { ...old }; if (!n || typeof n !== 'object') throw err(400, 'The rewards settings must be an object.');
    if ('enabled' in n) o.enabled = !!n.enabled; if ('name' in n) o.name = clip(n.name, 40) || 'Guest Rewards';
    if ('earn' in n) { if (!['nights', 'revenue'].includes(n.earn)) throw err(400, 'Earn points by nights or by revenue.'); o.earn = n.earn; }
    for (const [k, label] of NUMKEYS) if (k in n) { const v = typeof n[k] === 'string' && n[k].trim() === '' ? NaN : Number(n[k]); if (!Number.isInteger(v) || v < 0 || v > 1e7) throw err(400, label + ' must be a whole number, 0 or more.'); o[k] = v; }
    if ('tiers' in n) {
      if (!Array.isArray(n.tiers) || !n.tiers.length) throw err(400, 'Keep at least one tier.'); if (n.tiers.length > 6) throw err(400, 'At most 6 tiers.');
      const tiers = n.tiers.map(t => { const min = typeof t.min === 'string' && t.min.trim() === '' ? NaN : Number(t.min); if (!Number.isInteger(min) || min < 0 || min > 1e8) throw err(400, 'Each tier\'s minimum points must be a whole number, 0 or more.'); return { name: clip(t && t.name, 30), min, message: clip(t.message, 200), amenity: clip(t.amenity, 80) }; }).sort((a, b) => a.min - b.min);
      if (tiers.some(t => !t.name)) throw err(400, 'Every tier needs a name.'); if (new Set(tiers.map(t => t.name.toLowerCase())).size !== tiers.length) throw err(400, 'Tier names must be different.');
      if (new Set(tiers.map(t => t.min)).size !== tiers.length) throw err(400, 'Tier minimums must be different.'); if (tiers[0].min !== 0) throw err(400, 'The first tier must start at 0 points.'); o.tiers = tiers;
    }
    return o;
  }
  rewardsReport(c) {
    const rw = c.rewards, ms = this.members().sort((a, b) => b.earned - a.earned || a.number.localeCompare(b.number)), tiers = rw.tiers.map(t => ({ name: t.name, min: t.min, members: 0, points: 0, earned: 0, nights: 0, revenue: 0 }));
    const rows = ms.map(m => { const tn = this.tierOf(rw, m.earned).name, t = tiers.find(x => x.name === tn); t.members++; t.points += m.points; t.earned += m.earned; t.nights += m.nights; t.revenue += m.revenue; return { number: m.number, name: m.last + (m.first ? ', ' + m.first : ''), tier: tn, points: m.points, earned: m.earned, nights: m.nights, stays: m.stays, revenue: m.revenue, joined: m.joined }; });
    const sum = k => rows.reduce((s, x) => s + x[k], 0);
    return { rows, tiers, totals: { members: rows.length, points: sum('points'), earned: sum('earned'), nights: sum('nights'), stays: sum('stays'), revenue: sum('revenue') }, pointValue: rw.pointValue, outstandingValue: sum('points') * rw.pointValue };
  }

  /* ---------- Do Not Rent list ---------- */
  // The list this hotel warns from: the owner group's shared list (a copy from the directory, see hotel-dnr.js) or, for a hotel with no owner group, its own `dnr` table.
  dnrLegacy() { return this.rows('SELECT id, data FROM dnr ORDER BY id').map(r => ({ ...JSON.parse(r.data), oldId: r.id })); }
  dnrSet(v) { if (v && v.group) { this.dnrGroup = { hotelId: v.hotelId, hotelName: v.hotelName, hotels: v.hotels, list: v.list, at: Date.now() }; this.dnrNoGroup = 0; } else { this.dnrGroup = null; this.dnrNoGroup = Date.now(); } }
  dnrList() {
    if (this.dnrGroup) return this.visitor ? this.dnrGroup.list.filter(e => e.hotelId === this.hotelId) : this.dnrGroup.list;   // a support visit to a private hotel sees this hotel's entries only
    return this.dnrLegacy().map(({ oldId, ...e }) => ({ category: 'Other', dob: '', note: '', ...e, id: oldId }));
  }
  // Is the shared list the one in use? (When the directory could not be asked yet and the hotel may have a group, nothing is added to the old list: that would be lost.)
  dnrShared() { return !!this.dnrGroup; }
  dnrMatch(r) { return DNR.dnrMatchIn(this.dnrList(), r); }
  // Throws 428 when the guest is listed and the desk has not said "continue anyway" (dnrOk). Returns true when the warning was accepted.
  dnrCheck(r, a) {
    if (this.cfg().rules.modules.dnr === false) return false;
    const e = this.dnrMatch(r); if (!e) return false; if (a && a.dnrOk) { this.note('alerts', 'Do Not Rent', '', 'Do Not Rent guest ' + clip(r.last, 40) + (r.first ? ', ' + clip(r.first, 30) : '') + ' was rented anyway.'); return true; }
    this.note('alerts', 'Do Not Rent', '', 'Do Not Rent match: ' + clip(r.last, 40) + (r.first ? ', ' + clip(r.first, 30) : '') + '. The desk was warned.');
    const who = e.last ? (e.last + (e.first ? ', ' + e.first : '')).toUpperCase() : 'GUEST ID ' + e.guestId;
    throw err(428, 'DO NOT RENT: ' + who + '. Reason: ' + e.reason + (e.category && e.category !== 'Other' ? ' (' + e.category + ')' : '') + '. Added by ' + e.by + (e.hotelName ? ' at ' + e.hotelName : '') + ' on ' + DNR.dnrDay(e) + '. Continue anyway?');
  }

  /* ---------- reservations ---------- */
  getRes(id) { const r = this.one('SELECT data FROM res WHERE id=?', Number(id) || 0); if (!r) throw err(404, 'That reservation was not found.'); return JSON.parse(r.data); }
  putRes(r) {
    const old = this.one('SELECT status, arrive, depart, data FROM res WHERE id=?', r.id);
    this.sql.exec('INSERT OR REPLACE INTO res(id,status,arrive,depart,room,name,data) VALUES(?,?,?,?,?,?,?)', r.id, r.status, r.arrive, r.depart, r.room || '', (r.last + ', ' + r.first).toUpperCase(), JSON.stringify(r));
    const was = old ? JSON.parse(old.data) : null; if (was) this.slideBlocks(was, r);
    AL.onRes(this, old, r);   // phone notifications: a new booking, a cancellation (hotel-alerts.js)
    const c = this.kv('config', null); if (!c || !queueWanted(this, c)) return;   // channels that are on get the changed nights queued
    const act = x => x && ['reserved', 'inhouse'].includes(x.status) && !x.dayUse;
    if (was && act(was) && (was.status !== r.status || was.arrive !== r.arrive || was.depart !== r.depart || was.type !== r.type)) touchAri(this, c, was.type, was.arrive, was.depart);
    if (act(r) && (!was || !act(was) || was.arrive !== r.arrive || was.depart !== r.depart || was.type !== r.type)) touchAri(this, c, r.type, r.arrive, r.depart);
    // OTA rooms: moving a guest to another room (or a booking turning into an online one) changes what the OTAs may sell, even with the same dates.
    else if (act(r) && mixedType(c, r.type) && ((was.room || '') !== (r.room || '') || placeOf(was) !== placeOf(r))) touchAri(this, c, r.type, r.arrive, r.depart);
  }
  // A front desk guest going into a room that is not for walk-ins: the question the desk is asked first (null = nothing to ask). `other` = an empty room of the same type that walk-ins may have.
  otaAsk(c, r, from, to) {
    const rm = r.room && c.rooms.find(x => x.no === r.room); if (!rm || placesOf(rm).includes('walkin') || r.dayUse || placeOf(r) !== 'walkin' || !(from < to)) return null;
    const tname = (c.types.find(t => t.code === rm.type) || {}).name || rm.type, inh = new Set(this.activeRes().filter(x => x.status === 'inhouse' && x.id !== r.id).map(x => x.room)), state = this.roomState(), dirty = no => ((state[no] || {}).cond === 'D' ? 1 : 0);
    const other = c.rooms.filter(x => x.type === rm.type && placesOf(x).includes('walkin') && !(from <= c.bdate && inh.has(x.no)) && !this.roomProblem(c, x.no, from, to, r.id))
      .sort((a, b) => (a.rentLast ? 1 : 0) - (b.rentLast ? 1 : 0) || dirty(a.no) - dirty(b.no) || sellRank(a, 'walkin') - sellRank(b, 'walkin') || String(a.no).localeCompare(String(b.no), 'en', { numeric: true }))[0];
    const cx = ariCtx(this, c, from, to); const who = placesOf(rm).filter(p => { for (let d = from; d < to; d = addDays(d, 1)) if (placeAvail(this, c, cx, rm.type, d, p, r.id) > 0) return true; return false; });
    const side = l => l.map(p => (p === 'ota' ? 'the OTAs' : 'your website')).join(' and ');
    const when = from === c.bdate && to === addDays(c.bdate, 1) ? 'tonight' : 'for those nights';
    const why = who.length ? 'It is for ' + side(placesOf(rm)) + '. If you rent it to a walk-in, ' + side(who) + ' will show one less ' + tname + ' ' + when + '.' : 'It is kept for ' + side(placesOf(rm)) + ', where ' + tname + ' is sold out ' + when + '.';
    const offer = other ? 'Room ' + other.no + ' is empty and open to walk-ins.' : 'No other ' + tname + ' room is empty and open to walk-ins.';
    return { room: rm.no, type: rm.type, other: other ? other.no : '', title: 'Room ' + rm.no + ' is not for walk-ins', why, offer, text: 'Room ' + rm.no + ' is not for walk-ins. ' + why + ' ' + offer };
  }
  // Out-of-order blocks follow the guest (owner, Dec 11 2026). When a guest's stay in the SAME room gets longer, an out-of-order block after
  // the stay moves back to start on the new check-out date (it is never removed: if the stay passes the block's end, the block becomes that one
  // day). When the stay gets shorter (changed, or an early check-out), a block that started right at the old check-out date moves up to the new
  // one, so the room is never open for sale in between. Only this guest's own change moves a block; removing a block is always done by hand.
  slideBlocks(was, r) {
    if (!was.room || was.room !== r.room || was.depart === r.depart || was.dayUse || r.dayUse || r.arrive > was.depart) return;
    if (!['reserved', 'inhouse', 'out'].includes(was.status) || !['reserved', 'inhouse', 'out'].includes(r.status) || (was.status === 'out' && r.status === 'out')) return;
    const c = this.kv('config', null), moved = [];
    for (const b of this.blocks().filter(b => b.room === r.room)) {
      let st = b.start, en = b.end;
      if (r.depart > was.depart && r.status !== 'out') { if (b.start >= was.depart && b.start < r.depart) { st = r.depart; if (en < st) en = st; } }
      else if (r.depart < was.depart && b.start === was.depart) st = r.depart;
      if (st === b.start && en === b.end) continue;
      this.sql.exec('UPDATE blocks SET start=?, end=? WHERE id=?', st, en, b.id); moved.push(st);
      if (c) this.touchRoom(c, b.room, st < b.start ? st : b.start, en > b.end ? en : b.end);
    }
    if (!moved.length) return;
    const what = 'Out of order on room ' + r.room + ' moved to start ' + moved[0] + ' (' + (r.depart > was.depart ? 'stay extended' : r.status === 'out' ? 'checked out early' : 'stay shortened') + ')';
    r.history = r.history || []; r.history.push({ at: now(), by: 'system', what }); this.sql.exec('UPDATE res SET data=? WHERE id=?', JSON.stringify(r), r.id);
    this.log('system', what + ', ' + r.last); this.note('changes', 'Room ' + r.room, 'res:' + r.id, what);
  }
  // Removes a reservation completely (used by Undo import only). Channels that are on get the nights queued again.
  dropRes(r) { this.sql.exec('DELETE FROM res WHERE id=?', r.id); this.sql.exec('DELETE FROM pcfiles WHERE res=?', r.id); this.sql.exec('DELETE FROM kioskci WHERE res=?', r.id); GP.erase(this, r.id); const c = this.kv('config', null); if (c && queueWanted(this, c) && ['reserved', 'inhouse'].includes(r.status) && !r.dayUse) touchAri(this, c, r.type, r.arrive, r.depart); }
  touchRoom(c, room, start, endInclusive) { const rm = (c.rooms || []).find(x => x.no === room); if (rm) touchAri(this, c, rm.type, start, addDays(endInclusive, 1)); }
  activeRes() { return this.rows("SELECT data FROM res WHERE status IN ('reserved','inhouse')").map(x => JSON.parse(x.data)); }
  blocks() { return this.rows('SELECT * FROM blocks'); }
  // The policy sentences guests are shown (cancellation, deposit, pets...) plus the fees that will be charged.
  policyText(c) { return (c.policies ? policyLines(c) : [defaultCancelText(24)]).concat(SELL.feeLine(c.policies || {})); }
  holds() { return this.rows('SELECT * FROM holds'); }
  // Rooms of a type left to sell on ONE night: rooms (+ the overbooking allowance) minus bookings, out-of-order rooms, rooms held by a calendar link, and group blocks.
  nightAvail(c, type, d, act, blks, grps, holds, exceptId, forGroup) {
    const rooms = c.rooms.filter(r => r.type === type).map(r => r.no), allow = RW.overAllow(c, type, rooms.length);
    const sold = act.filter(r => r.id !== exceptId && r.type === type && !r.dayUse && r.arrive <= d && d < r.depart).length;
    const own = exceptId ? act.find(r => r.id === exceptId && r.room && !r.dayUse) : null;   // the guest's own room: a block after their stay moves when they extend, so it does not use up a room
    const ooo = rooms.filter(no => blks.some(b => b.room === no && b.start <= d && d <= b.end && !(own && own.room === no && b.start >= own.depart)) || (holds.some(h => h.room === no && h.start <= d && d < h.end) && !act.some(r => r.id !== exceptId && r.room === no && !r.dayUse && r.arrive <= d && d < r.depart))).length;
    const held = holds.filter(h => !h.room && h.type === type && h.start <= d && d < h.end).length;
    return rooms.length + allow - sold - ooo - held - this.groupHold(c, type, d, forGroup || 0, act, grps);
  }
  // Rooms of a type left to sell for every night of a stay (the lowest night counts).
  availOfType(c, type, from, to, exceptId, act, blks, forGroup) {
    act = act || this.activeRes(); blks = blks || this.blocks(); const grps = this.groups(), holds = this.holds();
    let min = c.rooms.filter(r => r.type === type).length + RW.overAllow(c, type, c.rooms.filter(r => r.type === type).length);
    for (let d = from; d < to; d = addDays(d, 1)) min = Math.min(min, this.nightAvail(c, type, d, act, blks, grps, holds, exceptId, forGroup));
    return min;
  }
  roomProblem(c, room, from, to, exceptId) {
    if (!c.rooms.some(r => r.no === room)) return 'Room ' + room + ' does not exist.';
    const clash = this.activeRes().find(r => r.id !== exceptId && r.room === room && r.arrive < to && from < r.depart);
    if (clash) return 'Room ' + room + ' is taken by ' + clash.last + ', ' + clash.first + ' (' + clash.arrive + ' to ' + clash.depart + ').';
    // this guest's own longer stay in the same room pushes the out-of-order block back (slideBlocks), so that block is not a problem
    const ownRow = exceptId ? this.one('SELECT data FROM res WHERE id=?', exceptId) : null, ownRes = ownRow ? JSON.parse(ownRow.data) : null;
    const own = ownRes && ownRes.room === room && !ownRes.dayUse && ['reserved', 'inhouse', 'out'].includes(ownRes.status) ? ownRes : null;
    const b = this.blocks().find(b => b.room === room && b.start < to && from <= b.end && !(own && b.start >= own.depart && from <= own.depart));
    if (b) return 'Room ' + room + ' is out of order ' + b.start + ' to ' + b.end + (b.reason ? ' (' + b.reason + ')' : '') + '.';
    const h = this.holds().find(h => h.room === room && h.start < to && from < h.end);
    if (h) return 'Room ' + room + ' is held by a booking site calendar ' + h.start + ' to ' + h.end + (h.summary ? ' (' + h.summary + ')' : '') + '.';
    return '';
  }
  nightRate(r, d) { return r.rates && r.rates[d] != null ? r.rates[d] : (r.rate || 0); }
  balance(id) { return this.one('SELECT COALESCE(SUM(amount),0) n FROM lines WHERE res=?', id).n; }
  resSave(a, me, c) {
    const isNew = !a.id, boss = this.permsOf(me).rate; /* boss here = may change the rate (Setup > Logins switch "Change room rates") */ const r = isNew ? { id: 0, status: 'reserved', created: now(), createdBy: me.username, madeOn: c.bdate, history: [] } : this.getRes(a.id);   // madeOn: the business date it was made (keep-the-rate rule below)
    if (!isNew && !ACTIVE.includes(r.status)) throw err(400, 'This reservation is ' + r.status + ' and cannot be changed. Reinstate it first.');
    const before = JSON.stringify([r.arrive, r.depart, r.type, r.room, r.rate]), was = { arrive: r.arrive, depart: r.depart, type: r.type, groupId: r.groupId || 0, companyId: r.companyId || 0, card: r.payType === 'Card' };
    for (const [k, n] of [['first', 60], ['last', 60], ['addr1', 100], ['addr2', 100], ['city', 60], ['state', 30], ['zip', 15], ['country', 40], ['phone', 30], ['email', 100], ['guestId', 40], ['vehicle', 40],
      ['company', 80], ['bookedBy', 60], ['notes', 1000], ['requests', 300], ['market', 30], ['source', 30], ['guarantee', 40], ['payType', 10], ['cardType', 10]]) if (k in a) r[k] = clip(a[k], n);
    if ('dob' in a) { const d = String(a.dob || '').trim(); if (d && !RU.dobOk(d, c.bdate)) throw err(400, 'Check the date of birth. It must be a real date in the past, not before 1900.'); r.dob = d; }
    if ('cardLast4' in a) r.cardLast4 = String(a.cardLast4 || '').replace(/\D/g, '').slice(-4);
    for (const k of ['vip', 'taxExempt', 'noPost', 'crib', 'rollaway', 'suppressRate', 'late']) if (k in a) r[k] = !!a[k];
    if ('connect' in a) r.connect = !!a.connect;
    const oldPets = r.pets || 0; if ('pets' in a) r.pets = Math.max(0, Math.min(5, Math.round(Number(a.pets)) || 0));
    if ('childAges' in a) r.childAges = (Array.isArray(a.childAges) ? a.childAges : String(a.childAges || '').split(/[\s,;]+/)).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 17).slice(0, 10);
    if ('guestType' in a) { r.guestType = RU.GUEST_TYPES.some(g => g[0] === a.guestType) ? a.guestType : ''; } if ('exemptCert' in a) r.exemptCert = clip(a.exemptCert, 30);
    const oldRates = !isNew && r.status === 'inhouse' ? RW.rateSnapshot(this, r) : null;
    if (!r.last) throw err(400, 'Type the guest\'s last name.');
    if ('arrive' in a) r.arrive = a.arrive; if ('depart' in a) r.depart = a.depart;
    if ('dayUse' in a && isNew) r.dayUse = !!a.dayUse; if (r.dayUse) { r.depart = r.arrive; if ('dayFrom' in a) r.dayFrom = clip(a.dayFrom, 5); if ('dayTo' in a) r.dayTo = clip(a.dayTo, 5); }
    if (!isDate(r.arrive) || !isDate(r.depart) || (r.dayUse ? r.depart !== r.arrive : r.depart <= r.arrive)) throw err(400, 'Check the arrival and departure dates.');
    if (nightsBetween(r.arrive, r.depart) > 365) throw err(400, 'A stay can be at most 365 nights.');
    if (isNew && r.arrive < c.bdate) throw err(400, 'The arrival date is before today\'s business date (' + c.bdate + ').');
    if (r.status === 'inhouse' && 'arrive' in a && JSON.parse(before)[0] !== r.arrive) throw err(400, 'The guest is already checked in, so the arrival date cannot change.');
    if ('type' in a) r.type = a.type; const t = c.types.find(t => t.code === r.type); if (!t) throw err(400, 'Pick a room type.');
    if ('adults' in a) r.adults = Math.max(1, Math.min(20, Number(a.adults) || 1)); if ('children' in a) r.children = Math.max(0, Math.min(20, Number(a.children) || 0));
    r.adults = r.adults || 1; r.children = r.children || 0;
    RW.checkStay(this, c, me, a, r, isNew, { dates: !isNew && (was.arrive !== r.arrive || was.depart !== r.depart), pets: (r.pets || 0) > oldPets });
    if ('groupId' in a) { r.groupId = Number(a.groupId) || 0; if (r.groupId) { const g = this.group(r.groupId); if (!g || g.status === 'cancelled') throw err(400, 'That group was not found.'); if (r.arrive < g.arrive || r.depart > g.depart) throw err(400, 'The stay must be inside the group\'s dates (' + g.arrive + ' to ' + g.depart + ').'); r.groupName = g.name; if (g.companyId && !('companyId' in a)) a.companyId = g.companyId; } else r.groupName = ''; }
    if ('companyId' in a) { r.companyId = Number(a.companyId) || 0; if (r.companyId) { const co = this.company(r.companyId); if (!co) throw err(400, 'That company was not found.'); r.company = co.name; } else if (was.companyId) r.company = ''; }
    if ('pkg' in a) { r.pkg = clip(a.pkg, 8).toUpperCase(); if (r.pkg && !c.packages.some(x => x.code === r.pkg)) throw err(400, 'That package was not found.'); }
    if ('room' in a) r.room = clip(a.room, 10);
    if (r.room) {
      const rm = c.rooms.find(x => x.no === r.room); if (!rm) throw err(400, 'Room ' + r.room + ' does not exist.');
      const from = r.status === 'inhouse' ? (c.bdate > r.arrive ? c.bdate : r.arrive) : r.arrive;
      const p = from < r.depart || r.dayUse ? this.roomProblem(c, r.room, from, r.dayUse ? addDays(r.arrive, 1) : r.depart, r.id) : ''; if (p) throw err(409, p);
      if (rm.type !== r.type) r.type = rm.type;   // the room decides the type
    } else if (!a.oversell && this.availOfType(c, r.type, r.arrive > c.bdate ? r.arrive : c.bdate, r.dayUse ? addDays(r.arrive, 1) : r.depart, r.id, null, null, r.groupId) < 1) throw err(409, 'No ' + r.type + ' rooms are left for those dates. Pick another room type or dates.');
    if (r.status === 'inhouse' && !r.room) throw err(400, 'A checked-in guest needs a room.');
    // OTA only room: ask when a front desk guest is newly put in it, or their stay in it gets more nights. `otaOk` = "Use it anyway".
    if (r.room && !me.internal) {
      const fresh = isNew || JSON.parse(before)[3] !== r.room || r.arrive < was.arrive || r.depart > was.depart;
      if (a.otaOk) r.otaOkRoom = r.room; else if (fresh) { const w = this.otaAsk(c, r, r.status === 'inhouse' && c.bdate > r.arrive ? c.bdate : r.arrive, r.depart); if (w) throw RU.err(422, w.text, { otaRoom: w }); if (r.otaOkRoom !== r.room) delete r.otaOkRoom; }
    }
    const wasWk = { wk: !!r.wk, sp: !!r.sp };   // was this stay priced with the weekly price / the short-stay price? (see RW.weeklyFix)
    // The rate: typed by hand (one rate for every night), or worked out night by night from the group, the company or the rates by date.
    if (r.dayUse) { r.wk = false; delete r.sp; delete r.cardNights; r.rateManual = true; r.rates = {}; r.rate = a.rate !== '' && a.rate != null ? cents(a.rate) : Math.round(this.rateFor(c, r.type, r.arrive) * (((c.selling || {}).dayUse || {}).pct || 50) / 100); }
    else if (a.rateManual !== false && a.rate !== '' && a.rate != null) {
      // Owner, Dec 8 2026 (One life): on a reservation that already exists, only the owner or a manager changes the rate.
      if (!isNew && !boss && !(r.rateManual && r.rate === cents(a.rate))) throw err(403, 'Only a manager can change the rate on a reservation. Save without changing the rate, and a manager can change it later.');
      r.rate = cents(a.rate); r.rateManual = true; r.rates = null; r.wk = false; delete r.sp; delete r.cardNights; }
    // Owner, Dec 8 2026 (One life): a stay made longer (or shorter) KEEPS the rate the guest already has. The weekly or another standard price is used only when
    // the owner or a manager asks for it (reprice, "Use the standard rate"). New nights get the rate of the stay's last night; nights already priced keep theirs.
    // Owner, Dec 20 2026: NOT when the stay is made longer on the same business day it was made (no night charged yet): then it is priced for its new length,
    // as if booked that way (a 1-night walk-in changed to 7 nights gets the weekly price).
    else if (!isNew && !a.reprice && !r.rateManual && !r.dayUse && r.madeOn !== c.bdate && r.rates && Object.keys(r.rates).length && was.type === r.type && was.groupId === (r.groupId || 0) && was.companyId === (r.companyId || 0) && (was.arrive !== r.arrive || was.depart !== r.depart) && r.arrive <= was.arrive && r.depart >= was.depart) {   // made longer only: a shorter stay follows the weekly-not-reached rules below
      const old = r.rates, keys = Object.keys(old).sort(), rates = {};
      for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) rates[d] = old[d] != null ? old[d] : old[d < keys[0] ? keys[0] : keys.filter(k => k < d).pop() || keys[keys.length - 1]];
      if (r.cardNights) { const cn = r.cardNights.filter(d => rates[d] != null), add = Object.keys(rates).filter(d => old[d] == null && r.cardNights.includes(keys[keys.length - 1])); r.cardNights = [...new Set(cn.concat(add))]; if (!r.cardNights.length) delete r.cardNights; }
      r.rates = rates; r.wk = false; delete r.sp; r.rate = r.rates[r.arrive > c.bdate || r.rates[c.bdate] == null ? r.arrive : c.bdate];
    }
    else if (isNew || (a.reprice && boss) || (a.rateManual === false && r.rateManual && (boss || (() => { throw err(403, 'Only a manager can change the rate on a reservation.'); })())) || !r.rateManual && (r.rate == null || (was.arrive !== r.arrive || was.depart !== r.depart) || was.type !== r.type || was.groupId !== (r.groupId || 0) || was.companyId !== (r.companyId || 0) || (c.cardPct > 0 && !r.channel && was.card !== (r.payType === 'Card')))) {
      const g = r.groupId ? this.group(r.groupId) : null, co = r.companyId ? this.company(r.companyId) : null, old = r.rates || {}, rates = {}, nn = nightsBetween(r.arrive, r.depart);
      for (let d = r.arrive, i = 0; d < r.depart; d = addDays(d, 1), i++) rates[d] = r.status === 'inhouse' && d < c.bdate && old[d] != null ? old[d] : g && g.rates && g.rates[r.type] > 0 ? g.rates[r.type] : co && co.rate > 0 ? co.rate : this.rateFor(c, r.type, d, nn, i);
      const negotiated = !!(g && g.rates && g.rates[r.type] > 0) || !!(co && co.rate > 0);
      r.wk = !(g && g.rates && g.rates[r.type] > 0) && !(co && co.rate > 0) && this.weeklyApplies(c, r.type, nn);
      if (!negotiated && this.shortNight(c, r.type, nn, nn - 1)) r.sp = true; else delete r.sp;   // some night of this stay is at the short-stay price (a weekly stay is r.wk, not r.sp)
      r.rates = rates; r.rateManual = false; RW.priceNights(this, c, r, negotiated);
      { const wasCard = new Set(r.cardNights || []), card = !negotiated && c.cardPct > 0 && r.payType === 'Card', list = [];   // the card price is the LAST step; nights already behind the business date of an in-house stay keep what they were
        for (const d of Object.keys(rates)) { if (r.status === 'inhouse' && d < c.bdate && old[d] != null) { if (wasCard.has(d)) list.push(d); } else if (card) { rates[d] = this.cardUp(c, rates[d]); list.push(d); } }
        if (list.length) r.cardNights = list; else delete r.cardNights;
        if (r.bookRates && c.cardPct > 0 && was.arrive === r.arrive && was.depart === r.depart && was.type === r.type && was.groupId === (r.groupId || 0) && was.companyId === (r.companyId || 0) && was.card !== (r.payType === 'Card'))   // only "Pays with" changed: the booked price follows it, so the rate report does not show the card price as a difference
          for (const d of Object.keys(rates)) if (d >= c.bdate && old[d] != null && r.bookRates[d] === old[d] && rates[d] !== old[d]) r.bookRates[d] = rates[d]; }
      r.rate = r.rates[r.arrive > c.bdate || r.rates[c.bdate] == null ? r.arrive : c.bdate];
    }
    if (r.rate == null) r.rate = t.rate; if (r.rate < 0) throw err(400, 'The rate cannot be negative.');
    if ('memberId' in a) this.linkMember(r, Number(a.memberId) || 0, me, c);
    RW.rateGuard(this, c, me, a, r, isNew);
    if (!isNew && r.status === 'inhouse') RW.weeklyFix(this, c, me, a, r, r.depart, wasWk);   // leaving before the weekly stay length: the nights already charged go to the normal price
    const dnrSeen = isNew && this.dnrCheck(r, a);
    if (isNew) { r.id = (this.one('SELECT COALESCE(MAX(id),0) n FROM res').n) + 1; r.conf = String(c.nextConf++); this.setKv('config', c); }
    const after = JSON.stringify([r.arrive, r.depart, r.type, r.room, r.rate]);
    if (isNew) { r.history.push({ at: now(), by: me.username, what: 'Created' }); if (dnrSeen) r.history.push({ at: now(), by: me.username, what: 'Do Not Rent warning accepted' }); } else if (before !== after) r.history.push({ at: now(), by: me.username, what: 'Changed stay: ' + before + ' → ' + after });
    r.history = r.history.slice(-60);
    if (isNew) RW.captureBooked(this, r);
    { const dd = RW.depositDue(this, c, r); if (dd > 0) r.depositDue = dd; else delete r.depositDue; }
    if (oldRates) RW.rateChangeFix(this, c, me, a, r, oldRates);
    this.putRes(r); this.log(me.username, (isNew ? 'new reservation ' : 'changed reservation ') + r.conf);
    if (!isNew && before !== after) { const [, , , oroom, orate] = JSON.parse(before); if (orate !== r.rate) this.log(me.username, 'rate changed ' + r.conf + ' ' + usd(orate || 0) + ' to ' + usd(r.rate || 0)); if ((oroom || '') !== (r.room || '') && oroom) this.log(me.username, 'room moved ' + r.conf + ' from ' + oroom + ' to ' + (r.room || 'no room')); }
    return r;
  }
  // Cancels a reservation that is not checked in. A cancellation inside the policy's free-cancel window posts the fee (Setup > Policies); `noFee` skips it.
  doCancel(r, me, reason, o, c) {
    c = c || this.cfg(); const fee = o && o.noFee ? 0 : SELL.chargeFee(this, c, r, 'cancel', me.username);   // worked out while it is still a live booking
    r.status = 'cancelled'; delete r.aiReady; if (r.aiId) { this.sql.exec("DELETE FROM pcfiles WHERE res=? AND kind='aiid'", r.id); r.aiId = false; r.history.push({ at: now(), by: me.username, what: 'ID photo removed (the stay was cancelled)' }); }   // an ID photo from AI Check-in goes with a cancelled stay
    r.cxlAt = now(); r.cxlNo = 'X' + r.conf; r.cxlReason = clip(reason, 200); r.history.push({ at: now(), by: me.username, what: 'Cancelled' + (r.cxlReason ? ': ' + r.cxlReason : '') });
    this.putRes(r); this.log(me.username, 'cancel ' + r.conf); return fee;
  }
  roomState() { return this.kv('roomstate', {}); }
  /* Setup > Rooms: a room number typed over (Dec 24 2026). `was` = the number the line had. Never for a room with a guest or a reservation:
     their folio, key and housekeeping lines carry the number. Its condition, out of order dates and open work orders go along. */
  renumberRooms(c, rows) {
    const m = new Map(); for (const r of rows) { const no = clip(r.no, 8), was = clip(r.was, 8); if (was && no && was !== no && c.rooms.some(x => x.no === was)) m.set(was, no); }
    if (m.size) for (const r of this.activeRes()) if (r.room && m.has(r.room)) throw err(409, 'Room ' + r.room + ' has a guest or reservation, so its number cannot be changed now.');
    return m;
  }
  moveRoomNotes(m) {
    const s = this.roomState(), out = {}, taken = new Set(m.values()); for (const [no, v] of Object.entries(s)) if (m.has(no) || !taken.has(no)) out[m.get(no) || no] = v; this.setKv('roomstate', out);   // a leftover of a room removed long ago never lands on the new number
    for (const t of ['blocks', 'holds', 'hkdamage']) for (const x of this.rows('SELECT id, room FROM ' + t)) if (m.has(x.room)) this.sql.exec('UPDATE ' + t + ' SET room=? WHERE id=?', m.get(x.room), x.id);
    for (const x of this.rows("SELECT id, room FROM work_orders WHERE done_at IS NULL")) if (m.has(x.room)) this.sql.exec('UPDATE work_orders SET room=? WHERE id=?', m.get(x.room), x.id);
  }
  /* Setup > Room Types: a type's code changed. Its rooms and special rates follow. Refused while anything else is written under the old code. */
  renameTypes(c, before, codes) {
    for (const [a, b] of Object.entries(codes).slice(0, 60)) {
      const from = clip(a, 8).toUpperCase(), to = clip(b, 8).toUpperCase(); if (!from || !to || from === to || !before.types.some(t => t.code === from) || !c.types.some(t => t.code === to)) continue;
      if (c.types.some(t => t.code === from) || before.types.some(t => t.code === to)) throw err(400, 'Two room types cannot swap codes in one go. Change one code to something new, click Save, then change the other.');
      const used = this.activeRes().some(r => r.type === from) || ['ari', 'allot', 'holds'].some(t => this.one('SELECT 1 AS x FROM ' + t + ' WHERE type=? LIMIT 1', from)) || ['grps', 'feeds'].some(t => this.rows('SELECT data FROM ' + t).some(x => String(x.data).includes('"' + from + '"'))) || JSON.stringify(this.kv('channex', null) || '').includes('"' + from + '"');
      if (used) throw err(409, 'The code ' + from + ' is already used by reservations, groups or online rates, so it cannot be changed. You can change the name of this room type instead.');
      const o = before.types.find(t => t.code === from), t = c.types.find(x => x.code === to); if (o.mid && t.mid === undefined) t.mid = o.mid;
      for (const r of c.rooms) if (r.type === from) r.type = to; for (const r of c.rateRules || []) if (r.type === from) r.type = to;
      for (const p of Object.values(c.rules || {})) if (p && typeof p === 'object') for (const v of Object.values(p)) if (Array.isArray(v)) for (const x of v) if (x && x.type === from) x.type = to;
      const X = (c.rules || {}).roomx; if (X && X[from]) { X[to] = X[from]; delete X[from]; }
    }
  }
  setCond(rooms, patch, noLog) { const s = this.roomState(), t = this.clock(), before = {}; for (const no of rooms) before[no] = (s[no] || {}).cond || 'C'; if (patch.cond === 'R') patch = { ...patch, cond: 'C' };   // 'Ready' retired: it is just Clean now
    if (patch.cond === 'D' && !noLog) { const bd = (this.kv('config', null) || {}).bdate || ''; for (const no of rooms) if (((s[no] || {}).cond || 'C') !== 'D') this.sql.exec("INSERT INTO hklog(at,bdate,room,from_c,to_c,user,kind) VALUES(?,?,?,?,?,?,'sys')", t, bd, no, (s[no] || {}).cond || 'C', 'D', 'system'); } if (patch.cond && !patch.stamp) patch = { ...patch, [{ C: 'cleanAt', D: 'dirtyAt' }[patch.cond]]: t, ...('stage' in patch ? {} : { stage: '', markAt: t }) }; for (const no of rooms) s[no] = { cond: 'C', ...(s[no] || {}), ...patch }; this.setKv('roomstate', s); AL.onCond(this, before, rooms, patch); }
  checkIn(r, me, c, a) {
    if (r.status !== 'reserved') throw err(400, 'This reservation is ' + r.status + '.');
    const dnrSeen = !a.dnrDone && this.dnrCheck(r, a);
    if (r.arrive > c.bdate) throw err(400, 'This guest arrives ' + r.arrive + '. Today\'s business date is ' + c.bdate + '. Change the arrival date first.');
    if (r.depart <= c.bdate && !r.dayUse) throw err(400, 'The departure date has passed. Change the stay first.');
    if (!r.room) throw err(400, 'Pick a room first.');
    const other = this.activeRes().find(x => x.status === 'inhouse' && x.room === r.room && x.id !== r.id);
    if (other) throw err(409, 'Room ' + r.room + ' still has ' + other.last + ', ' + other.first + ' checked in.');
    const p = this.roomProblem(c, r.room, c.bdate, r.dayUse ? addDays(c.bdate, 1) : r.depart, r.id); if (p) throw err(409, p);
    const cond0 = (this.roomState()[r.room] || {}).cond || 'C'; const cond = cond0 === 'R' ? 'C' : cond0;
    if (cond === 'D' && !a.dirtyOk) throw err(412, 'Room ' + r.room + ' is dirty. Check in anyway?'); 
    if (a.otaOk) r.otaOkRoom = r.room; else if (!me.internal && r.otaOkRoom !== r.room) { const w = this.otaAsk(c, r, c.bdate, r.depart); if (w) throw RU.err(422, w.text, { otaRoom: w }); }
    RW.checkInRules(this, c, me, a, r); if (cond === 'D') RW.caseNote(this, c, me, r.room);
    if (dnrSeen) r.history.push({ at: now(), by: me.username, what: 'Do Not Rent warning accepted' });
    r.status = 'inhouse'; delete r.aiReady; r.ciAt = now(); r.ciBy = me.username; r.history.push({ at: now(), by: me.username, what: 'Checked in to ' + r.room });
    if (r.dayUse) this.postCharge(r, c, 'RM', r.rate, 'Day use ' + (r.dayFrom || '') + (r.dayTo ? ' to ' + r.dayTo : ''), me.username);   // a day-use stay is one charge, posted at check-in
    RW.afterCheckIn(this, c, me, a, r);
    if (a.amenityGiven) { const m = r.memberId && this.member(r.memberId), am = m ? this.tierOf(c.rewards, m.earned).amenity : ''; r.amenityGiven = true; r.history.push({ at: now(), by: me.username, what: 'Welcome amenity given' + (am ? ': ' + am : '') }); }
    this.putRes(r); this.log(me.username, 'check in ' + r.conf + ' room ' + r.room); return r;
  }

  /* ---------- cashier shifts ---------- */
  // Once, owner's OK (Dec 10 2026): One life, room 220, account 10019. Erin's correction of Shay's Dec 3 payment (Cash -> Visa) was booked on
  // Dec 10 under Shay before the fix that books corrections on the payment's own day. Moves exactly these two lines (1196, 1197) to 2026-12-03.
  // Every detail must match, so no other line and no other hotel is touched.
  fixRoom220() {
    if (this.kv('fixRoom220', null)) return;
    const o = this.one("SELECT res FROM lines WHERE id=38 AND bdate='2026-12-03' AND code='CA' AND amount=-33201 AND user='Cheyenne Elmore-Sitz'");
    const a = o && this.one("SELECT id FROM lines WHERE id=1196 AND res=? AND bdate='2026-12-10' AND code='CA' AND amount=33201 AND user='Cheyenne Elmore-Sitz' AND appr='Erin Walker' AND comment='EDIT #38: put in wrong by mistake'", o.res);
    const b = o && this.one("SELECT id FROM lines WHERE id=1197 AND res=? AND bdate='2026-12-10' AND code='VI' AND amount=-33201 AND user='Cheyenne Elmore-Sitz' AND repl=38", o.res);
    if (!a || !b) { this.setKv('fixRoom220', { at: now(), moved: 0 }); return; }   // not this hotel, or already different: do nothing
    let conf = ''; try { const r = this.getRes(o.res); conf = String(r.conf); if (conf !== '10019' || r.room !== '220') { this.setKv('fixRoom220', { at: now(), moved: 0 }); return; } r.history = r.history || []; r.history.push({ at: now(), by: 'system', what: 'Lines 1196 and 1197 (Erin\'s Dec 10 correction of payment line 38, Cash to Visa $332.01) moved to 2026-12-03, the day the payment was posted (owner\'s OK)' }); this.putRes(r); } catch (e) { return; }
    this.sql.exec("UPDATE lines SET bdate='2026-12-03' WHERE id IN (1196, 1197)");
    this.setKv('fixRoom220', { at: now(), moved: 2 });
  }
  openShift(me) { const r = this.one('SELECT * FROM shifts WHERE user=? AND close_at IS NULL ORDER BY id DESC LIMIT 1', me.username); return r ? { id: r.id, user: r.user, openAt: r.open_at, ...JSON.parse(r.data) } : null; }
  shiftTotals(c, sh, until) {   // what this person took in since the shift opened, by payment type
    const pay = c.codes.filter(k => PAY_TYPES.includes(k.type)), rows = this.rows('SELECT code, COUNT(*) cnt, SUM(amount) total FROM lines WHERE user=? AND at>=? AND at<=? AND bdate>=? GROUP BY code', sh.user, sh.openAt, until || now(), sh.bdate || '0000')   // bdate>=: a correction booked on an earlier day is not in this drawer
      .concat(this.rows("SELECT descr code, COUNT(*) cnt, SUM(amount) total FROM ar WHERE user=? AND at>=? AND at<=? AND kind='payment' GROUP BY descr", sh.user, sh.openAt, until || now()).map(x => ({ ...x, ar: true })));
    const by = []; let cash = 0;
    for (const x of rows) { const code = x.ar ? String(x.code).split(' ')[0] : x.code, k = pay.find(p => p.code === code); if (!k) continue; by.push({ code, name: k.name + (x.ar ? ' (company payment)' : ''), cnt: x.cnt, total: -x.total }); if (k.type === 'CASH') cash += -x.total; }
    return { by, cashIn: cash, expected: (sh.openCash || 0) + cash };
  }

  /* ---------- folio ---------- */
  // The confirmation letter's words (the desk prints the same text from hotel/app/print.js).
  confLetter(c, r, tname) {
    const ld = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), md = d => d.slice(5, 7) + '/' + d.slice(8, 10) + '/' + d.slice(0, 4), m = v => (v / 100).toFixed(2);
    const desc = ((c.typeInfo || {})[r.type] || {}).desc || tname, rel = t12((((c.rules || {}).arrive) || {}).releaseTime || '18:00'), g = String(r.guarantee || 'Credit card').replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase(), rows = [];
    for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) { const v = this.nightRate(r, d), L = rows[rows.length - 1]; if (L && L.v === v) L.to = d; else rows.push({ from: d, to: d, v }); }
    return 'Dear ' + (r.first ? r.first + ' ' : '') + r.last + ':\n\nAccount Number: ' + r.conf + (r.channel && r.otaRes ? '\nBooking Site Number: ' + r.otaRes : '') + '\n\nWe are delighted that you will be staying with us. We have reserved a room with ' + desc + ' for you.\n\nArrive: ' + ld(r.arrive) + '\nDepart: ' + ld(r.depart) + '\n\nCheck in begins at ' + t12(c.checkinTime) + ' and check out is by ' + t12(c.checkoutTime) + ' on ' + ld(r.depart) + '.\n\n'
      + (r.suppressRate ? 'Rate: on file\n\n' : 'Your rate(s) are as follows based on the night(s) of your stay:\n' + rows.map(x => '  From ' + md(x.from) + ' through ' + md(x.to) + ': ' + m(x.v) + ' plus tax per night').join('\n') + '\n\n')
      + 'Rates quoted are per day and exclude applicable taxes.\n\nIf you are exempt from any of these taxes, please contact the hotel directly and present all required documentation at time of check in.\n\nYour reservation has been placed on a ' + g + ' hold. If you will be arriving later than ' + rel + ' local hotel time on the day of arrival please call the hotel to guarantee your reservation.\n\nIf you have any questions, please do not hesitate to call our hotel staff at ' + (c.phone || c.resPhone || '') + '.\n\nSincerely,\n' + (c.gm ? c.gm + '\n' : '') + 'General Manager';
  }
  // What the printed folio needs about the hotel that the desk's own settings do not already carry: the logo picture (the same one the booking page uses) and the public e-mail.
  folioBrand(c) { const b = ((c.selling || {}).brand) || {}; return { logo: /^[a-f0-9]{12}$/.test(String(b.logoId || '')) && this.hotelSlug ? '/hotel/book/' + this.hotelSlug + '/img/' + b.logoId : '', email: b.email || '' }; }
  // meta (optional): { par: the code a tax line belongs to, rsn: the reason picked, appr: who approved it }
  addLine(resId, c, code, amount, comment, user, descr, meta) {
    const k = c.codes.find(x => x.code === code) || c.taxes.find(x => x.code === code), m = meta || {};
    // own = 1: posted or changed by the owner. The folio's "By" column stays blank for these (owner, Dec 4).
    this.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user,par,rsn,appr,own,repl) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', resId, c.bdate, now(), code, descr || (k ? k.name : code), clip(comment, 200), amount, user, m.par || '', clip(m.rsn, 60), clip(m.appr, 60), this.curOwner ? 1 : 0, m.repl || null);
  }
  // The pre-tax amount whose taxes (worked out the same way postCharge does, exemptions included) add up to `total`. When no amount lands
  // exactly on the cent (rare, with several taxes), the closest one that does not go over.
  preTax(r, c, k, total) {
    const pcts = (noTaxCharge(k) ? [] : k.tax || []).map(tc => c.taxes.find(x => x.code === tc)).filter(t => t && !RW.taxExempt(this, c, r, t)).map(t => t.pct); if (!pcts.length) return total;
    const withTax = b => b + pcts.reduce((s, p) => s + Math.round(b * p / 100), 0), guess = Math.round(total / (1 + pcts.reduce((s, p) => s + p, 0) / 100)); let best = 0;
    for (let b = guess + 3; b >= Math.max(1, guess - 3); b--) { const w = withTax(b); if (w === total) return b; if (w < total && !best) best = b; }
    return best || Math.max(1, guess);
  }
  // Once per hotel (owner, Dec 7 2026): a charge "Deposit Kept (no tax)" for a deposit the guest never collected, so the desk does not have to
  // work out a pre-tax amount. Not added when the hotel already has a charge with "deposit" in its name.
  addDepositCode() {
    if (this.kv('depCode', null)) return; const c = this.kv('config', null); if (!c || !Array.isArray(c.codes)) return;
    if (!c.codes.some(k => k.code === 'DEPK' || (['ROOM', 'MISC'].includes(k.type) && /deposit/i.test(k.name)))) { c.codes.push({ code: 'DEPK', name: 'Deposit Kept (no tax)', type: 'MISC', tax: [] }); this.setKv('config', c); this.log('system', 'added the charge "Deposit Kept (no tax)"'); }
    this.setKv('depCode', { at: now() });
  }
  // Once per hotel (owner, Dec 7 2026): "charge sales tax and innkeeper's tax on all the pet fees". Every pet charge gets the same taxes as the room charge.
  petRoomTax() {
    if (this.kv('petTax', null)) return; const c = this.kv('config', null); if (!c || !Array.isArray(c.codes)) return; let ch = 0;
    for (const k of c.codes) if (['ROOM', 'MISC'].includes(k.type) && (k.code === 'PET' || /\bpets?\b/i.test(k.name))) { const t = taxWithRoom(c, k); if (t.length > (k.tax || []).length) { k.tax = t; ch++; } }
    if (ch) { this.setKv('config', c); this.log('system', 'pet charges now get the same taxes as the room charge'); } this.setKv('petTax', { at: now() });
  }
  // Once per hotel (owner, Dec 20 2026): no tax on the early check-in fee. An early check-in charge loses its taxes; a hotel with none gets
  // "Early Check-in Fee (no tax)" (code ECI) so the desk has one to post.
  earlyCheckinNoTax() {
    if (this.kv('eciNoTax', null)) return; const c = this.kv('config', null); if (!c || !Array.isArray(c.codes)) return; let ch = 0;
    for (const k of c.codes) if (['ROOM', 'MISC'].includes(k.type) && noTaxCharge(k) && (k.tax || []).length) { k.tax = []; ch++; this.log('system', 'the charge "' + k.name + '" no longer gets tax (early check-in fee)'); }
    if (!c.codes.some(k => ['ROOM', 'MISC'].includes(k.type) && noTaxCharge(k)) && !c.codes.some(k => k.code === 'ECI')) { c.codes.push({ code: 'ECI', name: 'Early Check-in Fee (no tax)', type: 'MISC', tax: [] }); ch++; this.log('system', 'added the charge "Early Check-in Fee (no tax)"'); }
    if (ch) this.setKv('config', c); this.setKv('eciNoTax', { at: now() });
  }
  postCharge(r, c, code, amount, comment, user, meta) {   // a charge (or a negative adjustment) plus its taxes
    const k = c.codes.find(x => x.code === code); if (!k) throw err(400, 'Pick what to post.');
    this.addLine(r.id, c, code, amount, comment, user, '', meta);
    const tl = []; for (const tc of (noTaxCharge(k) ? [] : meta && meta.roomTax ? taxWithRoom(c, k) : k.tax || [])) { const t = c.taxes.find(x => x.code === tc); if (!t || RW.taxExempt(this, c, r, t)) continue; const amt = Math.round(amount * t.pct / 100); if (amt) tl.push([t.code, amt]); }
    // meta.total ("the amount already includes tax"): when no pre-tax amount lands on the typed total to the cent, the last cent or two go on the first tax line
    if (meta && meta.total > 0 && tl.length) { const d = meta.total - amount - tl.reduce((s2, x) => s2 + x[1], 0); if (d > 0 && d <= 3) tl[0][1] += d; }
    for (const [tcode, amt] of tl) this.addLine(r.id, c, tcode, amt, '', user, '', { par: code });
  }
  // Line edit (owner or manager): correct one posted charge. The old line and its taxes are reversed with lines that say why, then the
  // charge is posted again at the new amount, with or without its taxes. Nothing is deleted, so the folio and the reports keep the trail.
  lineEdit(a, me, c) {
    if (!this.permsOf(me).edit) throw err(403, 'Only an owner, a manager, or a login allowed to edit folio lines, can edit a line.');
    const r = this.getRes(a.res), why = clip(String(a.reason || '').trim(), 120); if (!why) throw err(400, 'Type why the line is changed.');
    const lines = this.rows('SELECT * FROM lines WHERE res=? ORDER BY id', r.id), i = lines.findIndex(l => l.id === Number(a.id)), L = lines[i];
    if (L && L.par && c.taxes.some(t => t.code === L.code)) {   // a tax line (Erin, Dec 4): change it or type 0 to take it off; only that tax changes
      if (lines.some(l => String(l.comment || '').startsWith('EDIT #' + L.id + ':'))) throw err(400, 'This tax line was already edited. Edit the newer line instead.');
      const v = a.amount === '' || a.amount == null ? 0 : cents(a.amount); if (!(v >= 0) || v === L.amount) throw err(400, 'Type the new tax amount (0 takes the tax off).');
      this.addLine(r.id, c, L.code, -L.amount, 'EDIT #' + L.id + ': ' + why, me.username, L.descr, { par: L.par, rsn: why });
      if (v > 0) this.addLine(r.id, c, L.code, v, 'Corrected (was line ' + L.id + ')', me.username, L.descr, { par: L.par, rsn: why, repl: L.id });
      r.history = r.history || []; r.history.push({ at: now(), by: me.username, what: 'Tax line ' + L.id + ' (' + (L.descr || L.code) + ' ' + (L.amount / 100).toFixed(2) + ') ' + (v ? 'changed to ' + (v / 100).toFixed(2) : 'taken off') + ' · ' + why }); this.putRes(r); return;
    }
    const pk = L && !L.par && c.codes.find(x => x.code === L.code && PAY_TYPES.includes(x.type));
    if (pk) {   // a payment line (owner, Dec 4): new amount (0 = take it off), and for the owner also the business date and the clerk it belongs to
      if (lines.some(l => String(l.comment || '').startsWith('EDIT #' + L.id + ':'))) throw err(400, 'This payment was already edited. Edit the newer line instead.');
      const v = a.amount === '' || a.amount == null ? Math.abs(L.amount) : cents(a.amount); if (!(v >= 0) || v > 5000000) throw err(400, 'Type the amount (0 takes the payment off).');
      // Dec 10 (Erin/Shay): a correction is booked on the day the payment was first posted (both lines), so it never changes today's drawer or
      // shows on another day's clerk report. Before, both lines went on today: Shay's report showed $332.01 she never touched.
      const od = L.bdate && L.bdate <= c.bdate ? L.bdate : c.bdate, oc = od === c.bdate ? c : { ...c, bdate: od };
      let pc = oc, who = L.user; const owner = me.role === 'owner';
      if (a.bdate && a.bdate !== od) { if (!owner) throw err(403, 'Only the owner can move a payment to another day.'); if (!/^\d{4}-\d{2}-\d{2}$/.test(a.bdate) || a.bdate > c.bdate || a.bdate < addDays(c.bdate, -14)) throw err(400, 'The posting date can be today\'s business date or up to 14 days back.'); pc = { ...c, bdate: a.bdate }; }
      if (a.asUser) { if (!owner) throw err(403, 'Only the owner can post a payment for someone else.'); who = clip(String(a.asUser).trim(), 60) || who; }
      // paid by (owner, Dec 4): a payment posted as the wrong type (Cash for a card) can be moved to another payment type. Direct bill is not offered: it also moves money to a company account.
      let nk = pk, cm = String(L.comment || '').replace(/^EDIT #\d+: .*$/, '');
      if (a.code && a.code !== L.code) { if (pk.type === 'AREC') throw err(400, 'A direct-bill payment cannot be changed to another type here.'); nk = c.codes.find(x => x.code === a.code && PAY_TYPES.includes(x.type) && x.type !== 'AREC'); if (!nk) throw err(400, 'Pick how the guest paid.'); }
      if (a.last4 != null && String(a.last4).trim() !== '') { const d4 = String(a.last4).replace(/\D/g, ''); if (d4.length !== 4) throw err(400, 'Type the last 4 digits of the card.'); cm = '…' + d4 + ' ' + cm.replace(/^(\.\.\.|…)\d{4}\s*/, ''); }
      const sign = L.amount < 0 ? -1 : 1, same = v === Math.abs(L.amount) && pc.bdate === od && who === L.user && nk === pk && cm === String(L.comment || ''); if (same) throw err(400, 'Nothing to change: type a new amount, or pick another payment type, day or clerk.');
      const ndescr = nk === pk ? L.descr : L.amount > 0 && !['GR', 'PO'].includes(nk.code) ? nk.name + ' refund' : '';
      this.addLine(r.id, oc, L.code, -L.amount, 'EDIT #' + L.id + ': ' + why, L.user, L.descr, { rsn: why, appr: me.username });   // taken off on the day it was posted, on the clerk who posted it
      if (v > 0) this.addLine(r.id, pc, nk.code, sign * v, clip((cm || 'Corrected (was line ' + L.id + ')') + ' [edited by ' + me.username + ']', 200), who, ndescr, { rsn: why, repl: L.id });
      r.history = r.history || []; r.history.push({ at: now(), by: me.username, what: 'Payment line ' + L.id + ' (' + (L.descr || pk.name || L.code) + ' ' + (Math.abs(L.amount) / 100).toFixed(2) + ') ' + (v ? 'now ' + (nk !== pk ? nk.name + ' ' : '') + (v / 100).toFixed(2) + (pc.bdate !== od ? ' on ' + pc.bdate : '') + (od !== c.bdate ? ' (booked on ' + od + ', the day it was posted)' : '') + (who !== L.user ? ' for ' + who : '') : 'taken off') + ' · ' + why }); this.putRes(r); return;
    }
    const k = L && c.codes.find(x => x.code === L.code); if (!L || !k || PAY_TYPES.includes(k.type) || k.type === 'ADMIN' || L.par) throw err(400, 'Only a charge, adjustment, tax or payment line can be edited.');
    // an adjustment (a credit taken off a charge, "ADJ: ...") can be edited the same way (Erin, Dec 4): the amount typed is the size of the credit
    const adj = L.amount < 0 && /^ADJ:/.test(String(L.comment || '')); if (L.amount < 0 && !adj) throw err(400, 'Only a charge, adjustment, tax or payment line can be edited.');
    const sg = adj ? -1 : 1, mag = Math.abs(L.amount);
    const taxes = []; for (let j = i + 1; j < lines.length && lines[j].par === L.code; j++) taxes.push(lines[j]);
    const amt = a.amount === '' || a.amount == null ? mag : Math.abs(cents(a.amount)); if (!(amt >= 0) || amt > 5000000) throw err(400, 'Type the new amount (0 or more).');
    const keepTax = !a.noTax && (!adj || taxes.length > 0), tag = 'EDIT #' + L.id + ': ' + why;
    if (amt === mag && (keepTax || (adj && !taxes.length))) throw err(400, 'Nothing to change: type a new amount' + (adj && !taxes.length ? '.' : ' or tick "No tax".'));
    if (lines.some(l => String(l.comment || '').startsWith('EDIT #' + L.id + ':'))) throw err(400, 'This line was already edited. Edit the newer line instead.');
    if (taxes.some(t => lines.some(l => String(l.comment || '').startsWith('EDIT #' + t.id + ':')))) throw err(400, 'A tax of this charge was already edited on its own. Edit the tax lines instead.');
    // reverse the line and its taxes, then post it again (new amount, with or without taxes): the newest line is the one to edit next time
    this.addLine(r.id, c, L.code, -L.amount, tag, me.username, L.descr, { rsn: why });
    for (const t of taxes) this.addLine(r.id, c, t.code, -t.amount, '', me.username, t.descr, { par: L.code });
    if (amt > 0) { this.addLine(r.id, c, L.code, sg * amt, (L.comment ? L.comment.replace(/^EDIT #\d+: .*$/, '') : '') || 'Corrected (was line ' + L.id + ')', me.username, L.descr, { rsn: why, repl: L.id });
      if (keepTax) for (const tc of (noTaxCharge(k) ? [] : k.tax || [])) { const t = c.taxes.find(x => x.code === tc); if (!t || RW.taxExempt(this, c, r, t)) continue; const v = Math.round(amt * t.pct / 100); if (v) this.addLine(r.id, c, t.code, sg * v, '', me.username, '', { par: L.code }); } }
    r.history = r.history || []; r.history.push({ at: now(), by: me.username, what: (adj ? 'Adjustment line ' : 'Line ') + L.id + ' (' + (L.descr || L.code) + ' ' + (L.amount / 100).toFixed(2) + ') edited: ' + (amt !== mag ? 'now ' + (sg * amt / 100).toFixed(2) : 'same amount') + (keepTax ? '' : ', no tax') + ' · ' + why });
    this.putRes(r);
  }
  post(a, me, c) {
    const r = this.getRes(a.res); const k = c.codes.find(x => x.code === a.code); if (!k) throw err(400, 'Pick what to post.');
    if (k.code === 'RW') return this.redeem(a, me, c, r, k);
    let amt = a.currency && a.amount == null ? 1 : cents(a.amount); if (!(amt > 0)) throw err(400, 'Type an amount above zero.'); if (amt > 5000000) throw err(400, 'That amount is too large.');
    let inclTotal = 0; if (a.inclTax && a.kind === 'charge' && ['ROOM', 'MISC'].includes(k.type)) { inclTotal = amt; amt = this.preTax(r, c, k, amt); }   // the desk typed the amount WITH tax: post the pre-tax amount, the taxes bring it back to what was typed
    const pay = PAY_TYPES.includes(k.type) || k.type === 'ADMIN', boss = ['owner', 'manager'].includes(me.role);
    if (r.status === 'cancelled' || r.status === 'noshow') { if (!pay && !['NS', 'CXL'].includes(k.code)) throw err(400, 'Only a no-show or cancellation charge, or a payment, can be posted here.'); }
    if (a.kind === 'payment' && c.requireShift && !boss && !this.openShift(me)) throw err(400, 'Open your cashier shift first (the Shift button at the top).');
    if (a.kind === 'payment' && k.type === 'AREC') {   // direct bill: the amount moves from the guest's folio to the company's account
      const co = r.companyId ? this.company(r.companyId) : null; if (!co || !co.directBill || co.inactive) throw err(400, 'Direct bill needs a company with a direct-bill account on this reservation. Pick the company in the reservation first.');
      RW.creditCheck(this, c, me, a, co, amt); { const cap = RW.corpLimit(this, c, r, co); if (amt > cap) throw err(400, co.name + ' pays ' + ((co.pays || c.rules.billing.corpBilling) === 'room' ? 'room and tax only' : 'room, other charges and tax (no cash advances)') + '. At most ' + usd(cap) + ' can be billed to it.'); }
      this.sql.exec('INSERT INTO ar(company,res,bdate,at,kind,descr,amount,user) VALUES(?,?,?,?,?,?,?,?)', co.id, r.id, c.bdate, now(), 'invoice', (r.last + ', ' + r.first).toUpperCase() + ' · conf ' + r.conf + ' · ' + r.arrive + ' to ' + r.depart, amt, me.username);
    }
    const mrule = (kind, refund) => RW.moneyRules(this, c, me, a, k, amt, kind, pay, refund);
    // Owner only (Dec 4): a payment that was taken but not entered can be posted to an earlier business date (up to 14 days back)
    // and for the clerk who took it, so it shows on that day's and that clerk's shift report. The line says the owner entered it.
    let pc = c, who = me.username, late = '';
    if (a.kind === 'payment' && (a.bdate || a.asUser)) {
      if (me.role !== 'owner') throw err(403, 'Only the owner can post a payment to an earlier date or for someone else.');
      if (a.bdate && a.bdate !== c.bdate) { if (!/^\d{4}-\d{2}-\d{2}$/.test(a.bdate) || a.bdate > c.bdate || a.bdate < addDays(c.bdate, -14)) throw err(400, 'The posting date can be today\'s business date or up to 14 days back.'); pc = { ...c, bdate: a.bdate }; }
      if (a.asUser) who = clip(String(a.asUser).trim(), 60) || me.username;
      late = ' [entered by ' + me.username + ' on ' + c.bdate + (pc !== c ? ' for ' + pc.bdate : '') + ']';
    }
    // Card fee (owner, Dec 9 2026): a card payment on Post Payment adds the hotel's card fee (Setup: "Card fee on payments", for example 3%) as a
    // "Credit Card Fee" charge (no tax), and the payment is the amount plus the fee, so the desk does not post the fee by hand. a.cardFee = the box was ticked.
    let feeAmt = 0; if (a.kind === 'payment' && a.cardFee && k.type === 'CRED' && !a.refund && c.payFeePct > 0) {
      feeAmt = Math.round(amt * Math.round(c.payFeePct * 100) / 10000);
      if (feeAmt > 0) { if (!c.codes.some(x => x.code === 'CCF')) { c.codes.push({ code: 'CCF', name: 'Credit Card Fee', type: 'MISC', tax: [] }); this.setKv('config', c); this.log('system', 'added the charge "Credit Card Fee"'); }
        amt += feeAmt; }
    }
    if (feeAmt) this.postCharge(r, pc, 'CCF', feeAmt, 'Card fee ' + c.payFeePct + '% on ' + usd(amt - feeAmt) + ' paid by ' + k.name + (a.last4 ? ' …' + String(a.last4).replace(/\D/g, '').slice(-4) : '') + late, who);
    if (a.kind === 'payment') { if (!pay) throw err(400, 'That is not a payment type.'); const refund = !!a.refund || k.code === 'GR' || k.code === 'PO', m = mrule('payment', refund); this.addLine(r.id, pc, k.code, refund ? m.amt : -m.amt, (a.last4 ? '…' + String(a.last4).replace(/\D/g, '').slice(-4) + ' ' : '') + m.comment + late, who, refund && k.code !== 'GR' && k.code !== 'PO' ? k.name + ' refund' : '', m.meta); if (m.fxMargin) { if (RW.ensureCodes(c)) this.setKv('config', c); this.postCharge(r, c, 'FXA', m.fxMargin, 'Currency margin on ' + m.comment, me.username); } }
    else if (a.kind === 'adjust') { if (pay) throw err(400, 'Pick the charge to adjust.'); const m = mrule('adjust'); this.postCharge(r, c, k.code, -m.amt, 'ADJ: ' + m.comment, me.username, m.meta); }
    else { if (pay) throw err(400, 'Use Post Payment for payments.'); const m = mrule('charge'); this.postCharge(r, c, k.code, m.amt, m.comment, me.username, inclTotal && m.amt === amt ? { ...(m.meta || {}), total: inclTotal } : m.meta); }
    this.log(me.username, 'post ' + a.kind + ' ' + k.code + ' ' + amt + ' on ' + r.conf);
    return { balance: this.balance(r.id), ...(feeAmt ? { fee: feeAmt } : {}) };
  }

  /* ---------- numbers for the home screen and reports ---------- */
  stats(c, act, blks) {
    act = act || this.activeRes(); blks = blks || this.blocks(); const d = c.bdate;
    const inh = act.filter(r => r.status === 'inhouse'), ooo = c.rooms.filter(rm => blks.some(b => b.room === rm.no && b.start <= d && d <= b.end)).length;
    const arrivals = act.filter(r => r.status === 'reserved' && r.arrive <= d), total = c.rooms.length;
    const rev = inh.reduce((s, r) => s + this.nightRate(r, d), 0), sold = inh.length, sellable = total - ooo;
    return { total, ooo, sold, vacant: total - sold - ooo, arrivalsLeft: arrivals.length, checkedIn: inh.filter(r => r.arrive === d).length, dueOut: inh.filter(r => r.depart <= d).length,
      stayovers: inh.filter(r => r.depart > d).length, dayUse: inh.filter(r => r.dayUse).length, comp: inh.filter(r => !r.dayUse && !r.noPost && r.depart > d && this.nightRate(r, d) === 0).length, adults: inh.reduce((s, r) => s + (r.adults || 0), 0), children: inh.reduce((s, r) => s + (r.children || 0), 0),
      occ: sellable ? Math.round(sold / sellable * 10000) / 100 : 0, occAll: total ? Math.round(sold / total * 10000) / 100 : 0, roomRev: rev, adr: sold ? Math.round(rev / sold) : 0, revpar: total ? Math.round(rev / total) : 0 };
  }
  state(me) {   // housekeeping logins get the same as before (owner's choice, Dec 20: "housekeepers need to know that"); the screen's own device copy is trimmed in offcore.js
    return this.state0(me);
  }
  state0(me) {
    const c = this.cfg(), act = this.activeRes(), blks = this.blocks();
    const recent = this.rows("SELECT data FROM res WHERE status NOT IN ('reserved','inhouse') AND depart>=? ORDER BY id DESC LIMIT 400", addDays(c.bdate || '2000-01-01', -3)).map(x => JSON.parse(x.data));
    const bal = {}; for (const x of this.rows("SELECT res, SUM(amount) n FROM lines WHERE res IN (SELECT id FROM res WHERE status IN ('reserved','inhouse') OR depart>=?) GROUP BY res", addDays(c.bdate || '2000-01-01', -3))) bal[x.res] = x.n;
    const slim = r => { const { history, ...x } = r; return x; };
    const arBal = {}; for (const x of this.rows('SELECT company, SUM(amount) n FROM ar GROUP BY company')) arBal[x.company] = x.n;
    const hk = HK_ROLES.includes(me.role), rwShow = !hk && c.rewards.enabled;
    return { rewards: c.rewards, ...(rwShow ? { members: this.members().slice(-2000).map(m => this.slimMember(m, c.rewards)) } : { members: [] }), me: { email: me.email, name: me.name, role: me.role, master: !!me.master, title: me.title || '', hotels: me.hotels || [], trivedi: !!me.trivedi, can: this.permsOf(me) }, ...(me.role === 'owner' || me.master ? { perms: this.kv('perms', {}) } : {}), masterFlags: this.masterFlags || { payDelete: true }, auditHeld: this.kv("auditHeld", null), rulesMeta: RU.META(), companies: hk ? [] : this.companies(), arBal: hk ? {} : arBal, groups: hk ? [] : this.groups().filter(g => g.depart >= addDays(c.bdate || '2000-01-01', -3)), shift: hk ? null : this.openShift({ username: clip(me.name || me.email, 60) }), config: c, brand: this.folioBrand(c), roomstate: this.roomState(), res: act.concat(recent).map(slim), blocks: blks, bal, workorders: this.woList(), lostfound: hk ? [] : this.lfList(), ...(hk ? {} : { dnr: this.dnrList(), dnrGroup: this.dnrGroup ? { shared: true, hotelId: this.dnrGroup.hotelId, hotelName: this.dnrGroup.hotelName, hotels: this.dnrGroup.hotels } : { shared: false, hotelId: this.hotelId || '', hotelName: this.hotelName || '' }, dnrCategories: DNR.DNR_CATEGORIES }), stats: c.bdate ? this.stats(c, act, blks) : null, at: now(), ...(hk ? {} : { hkDmg: this.one('SELECT COUNT(*) n FROM hkdamage').n }) };
  }
  /* ---------- work orders ---------- */
  woRow(x) { return { id: x.id, room: x.room, reason: x.reason, notes: x.notes, status: x.status, createdAt: x.created_at, createdBy: x.created_by, bdate: x.created_bdate, doneAt: x.done_at, doneBy: x.done_by, blockId: x.ooo_block_id, prio: x.prio || 'medium', kind: x.kind || 'task', dueAt: x.due_at || 0, late: x.status === 'open' ? !!x.due_at && x.due_at < this.clock() : !!x.due_at && !!x.done_at && x.done_at > x.due_at }; }
  // every open work order, and the 300 most recently closed
  lfList() { return this.rows('SELECT id, data FROM lostfound ORDER BY id DESC LIMIT 1500').map(x => ({ id: x.id, ...JSON.parse(x.data) })); }
  woList() { return this.rows("SELECT * FROM work_orders WHERE status='open' ORDER BY id DESC").concat(this.rows("SELECT * FROM work_orders WHERE status='done' ORDER BY done_at DESC, id DESC LIMIT 300")).map(x => this.woRow(x)); }
  // Takes a room out of order for the dates; refused when a guest or reservation is in it. Returns the new block's id.
  addBlock(c, room, start, end, reason, me) {
    if (!c.rooms.some(r => r.no === room)) throw err(400, 'Room not found.'); if (!isDate(start) || !isDate(end) || end < start) throw err(400, 'Check the dates.');
    const clash = this.activeRes().find(r => r.room === room && r.arrive <= end && start < r.depart); if (clash) throw err(409, 'Room ' + room + ' has ' + clash.last + ', ' + clash.first + ' in it for those dates. Move the guest first.');
    this.sql.exec('INSERT INTO blocks(room,start,end,reason) VALUES(?,?,?,?)', room, start, end, clip(reason, 120)); this.touchRoom(c, room, start, end); this.log(me.username, 'out of order ' + room); this.note('changes', 'Room block', 'blocks', 'Room ' + room + ' blocked ' + start + ' to ' + end + (reason ? ' (' + clip(reason, 40) + ')' : '') + ' by ' + clip(me.username, 30)); return this.one('SELECT MAX(id) n FROM blocks').n;
  }
  /* ---------- recurring charges (a reservation's own list and its group's list) ---------- */
  // Checks a list of {code, amount, comment, from, to}. A charge code is a posting code of type ROOM or MISC. Dates are optional; `def` supplies the defaults.
  cleanRecur(list, c, def) {
    if (!Array.isArray(list)) throw err(400, 'The recurring charges must be a list.'); if (list.length > 10) throw err(400, 'At most 10 recurring charges.');
    return list.map(x => {
      const k = c.codes.find(z => z.code === String(x && x.code || '').toUpperCase()); if (!k || !['ROOM', 'MISC'].includes(k.type)) throw err(400, 'Pick a charge code for the recurring charge (payments cannot repeat).');
      const amount = cents(x.amount); if (!(amount > 0)) throw err(400, 'Type an amount above zero for the recurring charge.'); if (amount > 5000000) throw err(400, 'That amount is too large.');
      const from = x.from ? x.from : def.from, to = x.to ? x.to : def.to; if (!isDate(from) || !isDate(to)) throw err(400, 'Check the dates of the recurring charge.'); if (to < from) throw err(400, 'The recurring charge ends before it starts.');
      return { code: k.code, amount, comment: clip(x.comment, 100), from, to };
    });
  }
  /* ---------- guests who stayed before ---------- */
  // Past reservations of the same guest: same guest ID, or same last and first name, or the same phone (7 or more digits). Newest first.
  guestHistory(q) {
    const idn = x => String(x || '').replace(/[^a-z0-9]/gi, '').toLowerCase(), nm = x => String(x || '').trim().toLowerCase(), dg = x => String(x || '').replace(/\D/g, '');
    const id = idn(q.guestId), last = nm(q.last), first = nm(q.first), ph = dg(q.phone), except = Number(q.except) || 0;
    const same = (a, b) => a === b || (a.length >= 10 && b.length >= 10 && a.slice(-10) === b.slice(-10));
    if (!id && !(last && first) && ph.length < 7) return { stays: [], count: 0, nights: 0, total: 0, lastNote: '', last: null };
    const all = this.rows('SELECT data FROM res').map(x => JSON.parse(x.data)).filter(r => r.id !== except && ((id && idn(r.guestId) === id) || (last && first && nm(r.last) === last && nm(r.first) === first) || (ph.length >= 7 && dg(r.phone).length >= 7 && same(dg(r.phone), ph))))
      .sort((a, b) => b.arrive.localeCompare(a.arrive) || b.id - a.id);
    const real = all.filter(r => r.status === 'out' || r.status === 'inhouse');   // stays that happened (or are happening); cancelled, no show and future bookings are listed but not counted
    const l = real[0] || null, note = r => [r.notes, r.requests].filter(Boolean).join(' / ');
    return { stays: all.slice(0, 20).map(r => ({ id: r.id, conf: r.conf, arrive: r.arrive, depart: r.depart, room: r.room || '', type: r.type, rate: r.rate, status: r.status, notes: r.notes || '', requests: r.requests || '', balance: this.balance(r.id) })),
      idRes: (all.find(r => r.aiId) || {}).id || 0, idOn: (all.find(r => r.aiId) || {}).arrive || '', count: real.length, nights: real.reduce((s, r) => s + nightsBetween(r.arrive, r.depart), 0), total: all.length, lastNote: l ? note(l) : '', last: l ? { arrive: l.arrive, depart: l.depart, room: l.room || '', conf: l.conf } : null };
  }
  /* ---------- room assignment optimizer ---------- */
  // Proposes a room for every reserved, unassigned arrival on `date`: Clean before Dirty, then the room used least (fewest past stays), then the one empty longest. Nothing out of order, nothing overlapping.
  cleanPolicies(x) {
    x = x && typeof x === 'object' ? x : {}; const money = (v, what) => { if (v == null || v === '') return 0; const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < 0) throw err(400, 'Check the ' + what + '. It must be an amount of zero or more.'); return n; };
    const h = x.cancelHours == null || x.cancelHours === '' ? 24 : Math.round(Number(x.cancelHours)); if (!Number.isFinite(h) || h < 0 || h > 720) throw err(400, 'Guests can cancel free up to a number of hours from 0 to 720.');
    return { cancelHours: h, cancelText: clip(x.cancelText, 1500), deposit: money(x.deposit, 'deposit'), hold: money(x.hold, 'card hold'), pets: x.pets === 'yes' ? 'yes' : 'no', petFee: money(x.petFee, 'pet fee'), smokingFee: money(x.smokingFee, 'smoking fee'), other: clip(x.other, 1500), ...SELL.cleanFees(x) };
  }
  optimizePlan(c, date) {
    const act = this.activeRes(), blks = this.blocks(), all = this.rows('SELECT data FROM res').map(x => JSON.parse(x.data)), rs = this.roomState();
    const used = {}, lastOut = {}; for (const r of all) if (r.room && (r.status === 'out' || r.status === 'inhouse')) { used[r.room] = (used[r.room] || 0) + 1; if (r.depart > (lastOut[r.room] || '')) lastOut[r.room] = r.depart; }
    const taken = act.filter(r => r.room).map(r => ({ room: r.room, arrive: r.arrive, depart: r.depart })), RANK = { R: 0, C: 0, D: 1 }, plan = [];
    const todo = act.filter(r => r.status === 'reserved' && !r.room && r.arrive === date).sort((a, b) => a.id - b.id), prefer = {};
    for (const r of todo) {
      const free = rm => !taken.some(t => t.room === rm.no && t.arrive < r.depart && r.arrive < t.depart) && !blks.some(b => b.room === rm.no && b.start < r.depart && r.arrive <= b.end);
      const at = placeOf(r), no2 = rm => (sellRank(rm, at) === 2 ? 1 : 0);   // a room not meant for this guest's place only when nothing else is free
      const want = r.connect && prefer[r.id] ? c.rooms.find(rm => rm.no === prefer[r.id] && free(rm) && !no2(rm)) : null;   // the partner of a connecting pair already placed
      const cands = (want ? [want] : c.rooms.filter(rm => rm.type === r.type && free(rm)))
          .sort((a, b) => no2(a) - no2(b) || ((r.connect && !want ? (b.connects ? 1 : 0) - (a.connects ? 1 : 0) : 0)) || ((a.rentLast ? 1 : 0) - (b.rentLast ? 1 : 0)) || sellRank(a, at) - sellRank(b, at) || (RANK[(rs[a.no] || {}).cond || 'C'] - RANK[(rs[b.no] || {}).cond || 'R']) || ((used[a.no] || 0) - (used[b.no] || 0)) || (lastOut[a.no] || '').localeCompare(lastOut[b.no] || '') || (a.no < b.no ? -1 : a.no > b.no ? 1 : 0));
      const name = (r.last + (r.first ? ', ' + r.first : '')), pick = cands[0];
      if (!pick) { plan.push({ id: r.id, name, type: r.type, room: null, reason: 'No ' + r.type + ' room is free for ' + r.arrive + ' to ' + r.depart + '.' }); continue; }
      const cd = ({ R: 'Clean', C: 'Clean', D: 'Dirty' })[(rs[pick.no] || {}).cond || 'C'], n = used[pick.no] || 0;
      taken.push({ room: pick.no, arrive: r.arrive, depart: r.depart }); used[pick.no] = n + 1;
      if (r.connect && pick.connects) { const mate = todo.find(x => x.id !== r.id && x.connect && !prefer[x.id] && x.last === r.last && x.arrive === r.arrive && !plan.some(y => y.id === x.id)); if (mate) prefer[mate.id] = pick.connects; }
      plan.push({ id: r.id, name, type: r.type, room: pick.no, reason: cd + ', ' + (n ? 'used ' + n + (n === 1 ? ' time' : ' times') : 'not used yet') + (no2(pick) ? ', ' + sellWords(pick) + ' room' : '') });
    }
    return plan;
  }
  // What the night audit posts for ONE in-house guest for the night c.bdate: room charge (with its taxes), package, recurring charges, extras.
  // Shared by the night audit and by postMissedNights (which passes a copy of c whose bdate is the missed night), so the two always post the same things.
  // `tag` is added to the comments (empty for the night audit itself).
  // Future folio (owner, Dec 8 2026): what the night audit will post on this stay, night by night, from the business date to check-out, without posting
  // anything. Runs the audit's own postNight with addLine catching the lines instead of saving them, so rates, packages, recurring charges, extras and
  // taxes come out exactly as the audit will post them. Nights already posted are left out.
  futureFolio(r, c) {
    const out = [], save = this.addLine, grps = {}; for (const g of this.groups()) grps[g.id] = g;
    if (!['reserved', 'inhouse'].includes(r.status) || r.dayUse) return out;
    this.addLine = (res, cc, code, amount, comment, user, descr, meta) => { out.push({ bdate: cc.bdate, code, amount, comment: comment || '', par: (meta && meta.par) || '' }); };
    try { for (let d = r.arrive > c.bdate ? r.arrive : c.bdate; d < r.depart; d = addDays(d, 1)) { if (this.hasRoomNight(r.id, d)) continue; this.postNight(r, { ...c, bdate: d }, grps, ''); } }
    finally { this.addLine = save; }
    return out;
  }
  postNight(r, c, grps, tag) {
    const d = c.bdate, out = { room: null, pkg: 0, recurring: 0, extras: 0 };
    if (!r.noPost) { const amt = this.nightRate(r, d); this.postCharge(r, c, 'RM', amt, '#' + r.room + ' ' + (r.last + ', ' + r.first).toUpperCase() + tag, 'night audit'); out.room = amt; }
    const pk = r.pkg && c.packages.find(x => x.code === r.pkg); if (pk && pk.price > 0) { this.postCharge(r, c, c.codes.some(k => k.code === pk.charge) ? pk.charge : 'MS', pk.price, 'Package: ' + pk.name + tag, 'night audit'); out.pkg = 1; }
    const g = r.groupId && grps[r.groupId] && grps[r.groupId].status !== 'cancelled' ? grps[r.groupId] : null;   // the guest's own recurring charges, then the group's
    for (const x of (r.recur || []).concat(g ? g.recur || [] : [])) if ((!x.from || x.from <= d) && (!x.to || d <= x.to) && c.codes.some(k => k.code === x.code)) { const nm = (c.codes.find(k => k.code === x.code) || {}).name || x.code; this.postCharge(r, c, x.code, x.amount, 'Recurring: ' + (x.comment || nm) + tag, 'night audit', { roomTax: 1 }); out.recurring++; }
    if (!r.noPost) out.extras = RW.nightExtras(this, c, r, d, 'night audit');   // extra guests, rollaway, crib, pets
    return out;
  }
  /* ---------- a hotel whose night audit was never run (Dec 2026) ---------- */
  localDay(ms) { try { return new Intl.DateTimeFormat('en-CA', { timeZone: this.hotelTz || 'America/New_York' }).format(new Date(ms)); } catch (e) { return new Date(ms).toISOString().slice(0, 10); } }
  // A night counts as charged by its own room line. A corrected line (Edit on the folio: repl = the line it replaces) is posted on the day of the edit but belongs
  // to the earlier night, so it does not count for today (owner, Dec 16: after an edit, tonight vanished from the Future Folio).
  // What the whole stay still costs (owner, Dec 17): the nights the night audit has yet to post, to check-out. The folio balance alone looked "paid up"
  // when a two-week guest had paid only a night or two ahead. null for stays that are over or day-use.
  stayOwed(r, c) {
    if (!r || !['reserved', 'inhouse'].includes(r.status) || r.dayUse) return null;
    const L = this.futureFolio(r, c), toPost = L.reduce((t, x) => t + x.amount, 0), nights = new Set(L.filter(x => x.code === 'RM' && !x.par).map(x => x.bdate)).size;
    return { toPost, nights, depart: r.depart, owed: this.balance(r.id) + toPost };
  }
  hasRoomNight(id, d) { return !!this.one("SELECT 1 x FROM lines WHERE res=? AND code='RM' AND bdate=? AND IFNULL(par,'')='' AND voided IS NOT 1 AND amount>0 AND IFNULL(repl,0)=0", id, d); }
  // Moves the business date forward to `to` (not after today) WITHOUT posting the skipped nights. shiftStays: an in-house guest who really checked in
  // later than the stay's arrival date (walk-ins entered against the stuck date) gets the stay moved to the real check-in date, same number of nights,
  // with every date on the stay moved the same way. dry: changes nothing and says what would happen.
  bdateCatchUp(me, c, a) {
    const today = this.localDay(this.clock()), to = String(a.to || ''), from = c.bdate, dry = !!a.dry;
    if (!isDate(to)) throw err(400, 'Pick a date.'); if (to <= from) throw err(400, 'The business date is already ' + from + '. Pick a later date.'); if (to > today) throw err(400, 'The business date cannot be after today (' + today + ').');
    const moved = [], skipped = [], unposted = [], act = this.activeRes(), inh = act.filter(r => r.status === 'inhouse' && !r.dayUse), ciDay = r => r.ciAt ? (x => x > to ? to : x)(this.localDay(r.ciAt)) : '';
    const sh = (d, n) => d ? addDays(d, n) : d, shKeys = (o, n) => { const x = {}; for (const [k, v] of Object.entries(o)) x[isDate(k) ? addDays(k, n) : k] = v; return x; };
    for (const r0 of inh) {
      const ci = ciDay(r0); if (!a.shiftStays || !ci || ci <= r0.arrive) continue;
      const n = nightsBetween(r0.arrive, ci), na = ci, nd = addDays(r0.depart, n), base = { id: r0.id, conf: r0.conf, room: r0.room };
      if (this.one("SELECT 1 x FROM lines WHERE res=? AND code='RM' AND IFNULL(par,'')='' AND voided IS NOT 1", r0.id)) { skipped.push({ ...base, why: 'A room charge is already posted on this stay, so its dates were not moved.' }); continue; }
      const p = this.roomProblem(c, r0.room, na, nd, r0.id); if (p) { skipped.push({ ...base, why: 'Not moved: ' + p }); continue; }
      const r = JSON.parse(JSON.stringify(r0));
      r.arrive = na; r.depart = nd;
      if (r.bookRates && typeof r.bookRates === 'object') r.bookRates = shKeys(r.bookRates, n);
      if (r.rates && typeof r.rates === 'object') r.rates = shKeys(r.rates, n);
      if (Array.isArray(r.recur)) r.recur = r.recur.map(x => ({ ...x, from: sh(x.from, n), to: sh(x.to, n) }));
      if (Array.isArray(r.wkAdj)) r.wkAdj = r.wkAdj.map(d => sh(d, n));
      if (Array.isArray(r.cardNights)) r.cardNights = r.cardNights.map(d => sh(d, n));
      r.history = (r.history || []).concat({ at: now(), by: me.username, what: 'Stay dates corrected: was ' + r0.arrive + ' to ' + r0.depart + ', now ' + na + ' to ' + nd + ' (business date fixed)' }).slice(-60);
      moved.push({ ...base, was: [r0.arrive, r0.depart], now: [na, nd] }); Object.assign(r0, r);   // r0 now holds the stay as it will be (for the unposted list)
      if (!dry) this.putRes(r);
    }
    for (const r of act.filter(r => r.status === 'reserved' && r.arrive < to)) skipped.push({ id: r.id, conf: r.conf, room: r.room || '', why: 'Not checked in yet and the arrival date (' + r.arrive + ') is before ' + to + '. Check the guest in, change the dates or cancel it.' });
    for (const r of inh) {   // the real nights before `to` with no room charge
      const ci = ciDay(r), start = ci && ci > r.arrive ? ci : r.arrive, end = r.depart < to ? r.depart : to, nights = [];
      if (r.noPost) continue; for (let d = start; d < end; d = addDays(d, 1)) if (!this.hasRoomNight(r.id, d)) nights.push(d);
      if (nights.length) unposted.push({ id: r.id, conf: r.conf, room: r.room, nights });
    }
    if (!dry) {
      c.bdate = to; this.setKv('config', c); this.setKv('auditHeld', null);
      const what = 'moved the business date from ' + from + ' to ' + to + ' without a night audit (no charges posted for the skipped nights); ' + moved.length + ' stay' + (moved.length === 1 ? '' : 's') + ' moved to the real check-in date, ' + skipped.length + ' not moved, ' + unposted.length + ' with nights not charged';
      this.log(me.username, what); this.note('changes', 'Business date', 'audit', 'Business date moved from ' + from + ' to ' + to + ' by ' + clip(me.username, 30) + ' (no night audit, no charges posted for the skipped nights). Stays moved to the real check-in date: ' + moved.length + '. Not moved: ' + skipped.length + '. Guests with nights not charged: ' + unposted.length + '.');
    }
    return { bdate: dry ? from : to, from, dry, moved, skipped, unposted };
  }
  // Posts what the night audit would have posted for past nights of an in-house stay that were never charged (after bdateCatchUp). Never twice for a night.
  postMissedNights(me, c, a) {
    const r = this.getRes(a.id); if (r.status !== 'inhouse') throw err(400, 'This guest is not checked in.'); if (r.dayUse) throw err(400, 'A day-use stay has no nights to post.'); if (r.noPost) throw err(400, 'This stay is set to post no room charges.');
    const dates = [...new Set(Array.isArray(a.dates) ? a.dates.map(String) : [])].sort(); if (!dates.length) throw err(400, 'Pick the nights to post.'); if (dates.length > 60) throw err(400, 'At most 60 nights at a time.');
    for (const d of dates) {
      if (!isDate(d)) throw err(400, 'Check the dates.');
      if (d < r.arrive || d >= r.depart) throw err(400, 'The night of ' + d + ' is not part of this stay (' + r.arrive + ' to ' + r.depart + ').');
      if (d >= c.bdate) throw err(400, 'The night of ' + d + ' is not in the past. The night audit posts it.');
      if (this.hasRoomNight(r.id, d)) throw err(409, 'The night of ' + d + ' already has a room charge. Nothing was posted.');
    }
    if (RW.ensureCodes(c)) this.setKv('config', c);   // so posting below never saves a copy of the setup with the old date
    const grps = {}; for (const g of this.groups()) grps[g.id] = g; let total = 0;
    for (const d of dates) { const p = this.postNight(r, { ...c, bdate: d }, grps, ' (night of ' + d + ')'); total += p.room || 0; }
    r.history.push({ at: now(), by: me.username, what: 'Missed nights posted: ' + dates.join(', ') }); r.history = r.history.slice(-60); this.putRes(r);
    this.log(me.username, 'posted missed nights for ' + r.conf + ' room ' + r.room + ': ' + dates.join(', ') + ' (room ' + usd(total) + ' plus tax)');
    return { id: r.id, conf: r.conf, posted: dates, room: total, balance: this.balance(r.id) };
  }
  // o.override = { by, why } when the audit's checks (Setup > Night Audit Rules) found problems and a manager said to go ahead.
  nightAudit(me, c, o) {
    o = o || {}; const d = c.bdate, act = this.activeRes(), out = { date: d, posted: 0, noShows: [], extended: [], revenue: 0, held: [], notCheckedOut: [], extras: 0, recurring: 0 };
    const A = c.rules.audit, AR = c.rules.arrive, snap = this.stats(c, act), grps = {}; for (const g of this.groups()) grps[g.id] = g;
    out.variances = RW.rateVariances(this, c, act); out.zeroRate = A.variance > 0 ? act.filter(r => r.status === 'inhouse' && !r.dayUse && !r.noPost && r.depart > d && this.nightRate(r, d) === 0).map(r => r.room + ' ' + r.last) : [];
    if (o.override) out.override = o.override;
    for (const r of act.filter(r => r.status === 'inhouse')) {
      if (r.dayUse) { r.status = 'out'; r.coAt = now(); r.coBy = 'night audit'; r.history.push({ at: now(), by: 'night audit', what: 'Day use ended' }); this.putRes(r); continue; }
      if (r.depart <= d) {
        if (!A.extendDueOut) { out.notCheckedOut.push(r.room + ' ' + r.last); r.history.push({ at: now(), by: 'night audit', what: 'Not checked out: no night added' }); this.putRes(r); continue; }
        r.depart = addDays(d, 1); r.history.push({ at: now(), by: 'night audit', what: 'Not checked out: stay extended to ' + r.depart }); out.extended.push(r.room + ' ' + r.last); this.putRes(r);
      }
      { const p = this.postNight(r, c, grps, ''); if (p.room != null) { out.posted++; out.revenue += p.room; } if (p.pkg) out.packages = (out.packages || 0) + 1; out.recurring += p.recurring; if (!r.noPost) out.extras += p.extras; }
      { const wx = RW.weeklyExtend(this, c, r, d); if (wx) { this.putRes(r); (out[wx === 'extended' ? 'weeklyExtended' : 'weeklyBlocked'] = out[wx === 'extended' ? 'weeklyExtended' : 'weeklyBlocked'] || []).push(r.room + ' ' + r.last); } }   // weekly guests: another block, or flag
    }
    for (const r of act.filter(r => r.status === 'reserved' && r.arrive <= d)) {
      if (AR.noShowTiming === 'nextDay' && r.arrive >= d) continue;   // one more day for a late guest
      if (AR.holdLate && r.late && r.arrive === d) { r.history.push({ at: now(), by: 'night audit', what: 'Arriving late: kept until the next audit' }); this.putRes(r); out.held.push(r.last + ', ' + r.first + ' (' + r.conf + ')'); continue; }
      r.status = 'noshow'; r.history.push({ at: now(), by: 'night audit', what: 'No show' }); RW.noShowFee(this, c, r, 'night audit'); this.putRes(r); out.noShows.push(r.last + ', ' + r.first + ' (' + r.conf + ')');
    }
    Object.assign(out, RW.auditFlags(this, c, out));
    this.setCond(this.activeRes().filter(r => r.status === 'inhouse').map(r => r.room), { cond: 'D' });
    const tot = this.rows('SELECT code, SUM(amount) n FROM lines WHERE bdate=? GROUP BY code', d);
    this.sql.exec('INSERT OR REPLACE INTO audits(bdate,data) VALUES(?,?)', d, JSON.stringify({ ...snap, oooRooms: c.rooms.filter(rm => this.blocks().some(b => b.room === rm.no && b.start <= d && d <= b.end)).map(rm => rm.no), roomRev: out.revenue, adr: out.posted ? Math.round(out.revenue / out.posted) : 0, revpar: snap.total ? Math.round(out.revenue / snap.total) : 0, noShows: out.noShows.length, totals: tot, by: me.username, at: now(), flags: { highBalances: out.highBalances || [], variances: out.variances, zeroRate: out.zeroRate, unusual: out.unusual || [], notCheckedOut: out.notCheckedOut, weeklyExtended: out.weeklyExtended || [], weeklyBlocked: out.weeklyBlocked || [], held: out.held, override: o.override || null, auto: !!o.auto } }));
    try { RP.savePack(this, c, me, d, out); } catch (e) { this.log('system', 'could not save the night audit pack: ' + String(e && e.message || e).slice(0, 120)); }
    this.sql.exec('DELETE FROM blocks WHERE end<?', d);
    c.bdate = addDays(d, 1); this.setKv('config', c); AL.onAudit(this, c, d, out, me.username); this.log(me.username, 'night audit for ' + d + (o.override ? ' (went ahead with problems: ' + o.override.why + ')' : '')); if (o.override) this.note('alerts', 'Night audit', '', 'Night audit for ' + d + ' was run with problems (' + clip(o.override.by || me.username, 30) + ').'); try { PC.pcCleanup(this, c); } catch (e) { /* the daily timer tries again */ } out.newDate = c.bdate; return out;
  }
  // The report ids this hotel opened most in the last 90 days, most used first (the screen shows the first 10 it knows).
  repTop(c) { try { return this.rows('SELECT id, SUM(n) n FROM repuse WHERE day>=? GROUP BY id ORDER BY n DESC, id LIMIT 20', RU.addDays(c.bdate, -90)).map(x => x.id); } catch (e) { return []; } }
  report(q, c) {
    const from = isDate(q.from) ? q.from : c.bdate, to = isDate(q.to) && q.to >= from ? q.to : from;
    if (q.name === 'closeout') return { from, to, rows: this.rows('SELECT code, MAX(descr) descr, COUNT(*) cnt, SUM(amount) total FROM lines WHERE bdate>=? AND bdate<=? GROUP BY code ORDER BY code', from, to) };
    if (q.name === 'shift') return { from, to, rows: this.rows('SELECT user, code, MAX(descr) descr, COUNT(*) cnt, SUM(amount) total FROM lines WHERE bdate>=? AND bdate<=? AND user<>? GROUP BY user, code ORDER BY user, code', from, to, 'night audit') };
    if (q.name === 'stats') { const rows = this.rows('SELECT bdate, data FROM audits WHERE bdate>=? AND bdate<=? ORDER BY bdate', from, to).map(x => ({ date: x.bdate, ...JSON.parse(x.data), totals: undefined })); if (to >= c.bdate && from <= c.bdate) rows.push({ date: c.bdate, live: true, ...this.stats(c) }); return { from, to, rows }; }
    if (q.name === 'journal') {   // q.code (owner, Dec 11): '' = everything, else a comma list of picks: 'kind:charge', 'kind:pay', 'type:CASH' (a payment type), or a code (RM, CA, VI…); lines matching ANY pick
      const pick = String(q.code || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 60), codes = (this.kv('config', {}).codes || []), payC = codes.filter(k => PAY_TYPES.includes(k.type)).map(k => k.code);
      const conds = [], args = [], inList = l => { if (!l.length) return '0'; args.push(...l); return 'l.code IN (' + l.map(() => '?').join(',') + ')'; };
      for (const x of pick) conds.push(x === 'kind:charge' ? (payC.length ? 'NOT ' + inList(payC) : '1') : x === 'kind:pay' ? inList(payC) : x.startsWith('type:') ? inList(codes.filter(k => k.type === x.slice(5)).map(k => k.code)) : inList([x]));   // charges = every line that is not a payment (taxes included)
      const rows = this.rows('SELECT l.id, l.bdate, l.at, l.code, l.descr, l.comment, l.amount, l.user, r.name, r.room FROM lines l LEFT JOIN res r ON r.id=l.res WHERE l.bdate>=? AND l.bdate<=?' + (conds.length ? ' AND (' + conds.join(' OR ') + ')' : '') + ' ORDER BY l.id LIMIT 5000', from, to, ...args);
      return { from, to, code: pick.join(','), rows, total: rows.reduce((t, l) => t + l.amount, 0) };
    }
    if (q.name === 'history') { const list = st => this.rows('SELECT data FROM res WHERE status=? AND arrive>=? AND arrive<=? ORDER BY arrive LIMIT 2000', st, from, to).map(x => { const r = JSON.parse(x.data); return { conf: r.conf, name: r.last + ', ' + r.first, arrive: r.arrive, depart: r.depart, type: r.type, room: r.room, rate: r.rate, bal: this.balance(r.id) }; }); return { from, to, noshow: list('noshow'), cancelled: list('cancelled'), out: list('out') }; }
    if (q.name === 'araging') {   // payments pay off the oldest invoices first; what is left is aged from the invoice's date
      const out = [];
      for (const co of this.companies()) { const rows = this.rows('SELECT bdate, amount FROM ar WHERE company=? ORDER BY id', co.id); let credit = -rows.filter(x => x.amount < 0).reduce((s, x) => s + x.amount, 0); const b = [0, 0, 0, 0];
        for (const x of rows.filter(x => x.amount > 0)) { const pay = Math.min(credit, x.amount); credit -= pay; const open = x.amount - pay; if (!open) continue; const age = nightsBetween(x.bdate, c.bdate); b[age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3] += open; }
        const bal = b[0] + b[1] + b[2] + b[3] - credit; if (bal || rows.length) out.push({ id: co.id, name: co.name, cur: b[0], d30: b[1], d60: b[2], d90: b[3], credit, balance: bal }); }
      return { rows: out };
    }
    if (q.name === 'shifts') return { from, to, rows: this.rows('SELECT * FROM shifts WHERE open_at>=? AND open_at<? ORDER BY id DESC LIMIT 500', Date.parse(from + 'T00:00:00Z') - 864e5, Date.parse(to + 'T00:00:00Z') + 2 * 864e5).map(x => ({ id: x.id, user: x.user, openAt: x.open_at, closeAt: x.close_at, ...JSON.parse(x.data) })) };
    if (q.name === 'grouppickup') { const act = this.rows("SELECT data FROM res WHERE status IN ('reserved','inhouse','out')").map(x => JSON.parse(x.data)); return { rows: this.groups().filter(g => g.depart >= from).map(g => { const blk = Object.values(g.blocks || {}).reduce((s, n) => s + (n || 0), 0), mem = act.filter(r => r.groupId === g.id); return { id: g.id, name: g.name, arrive: g.arrive, depart: g.depart, cutoff: g.cutoff || '', cutoffDays: g.cutoffDays == null ? null : g.cutoffDays, blocked: blk, picked: mem.length, left: Math.max(0, blk - mem.length), revenue: mem.reduce((s, r) => { let t = 0; for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) t += this.nightRate(r, d); return s + t; }, 0), status: g.status || 'active' }; }) }; }
    if (q.name === 'rewards') return this.rewardsReport(c);
    if (q.name === 'maintenance') {   // open work orders; with all=1, every work order opened in the dates (any status)
      const all = String(q.all) === '1', rows = all ? this.rows('SELECT * FROM work_orders WHERE created_bdate>=? AND created_bdate<=? ORDER BY id LIMIT 3000', from, to) : this.rows("SELECT * FROM work_orders WHERE status='open' ORDER BY id LIMIT 3000");
      return { from, to, all, rows: rows.map(x => this.woRow(x)) };
    }
    if (q.name === 'closeout2') return this.closeout2(q, c);
    if (q.name === 'shift2') return this.shift2(q, c);
    if (q.name === 'stats2') return this.stats2(q, c);
    if (q.name === 'activity') return this.activity(q, c);
    throw err(404, 'That report was not found.');
  }
  /* ---- helpers for the document-style reports (closeout2, shift2, stats2, activity) ---- */
  kindOf(c) { const m = {}; for (const k of c.codes) m[k.code] = k.type; for (const t of c.taxes || []) m[t.code] = 'TAX'; return m; }
  yearAgo(d) { const y = +d.slice(0, 4) - 1, md = d.slice(5); return (md === '02-29' ? y + '-02-28' : y + '-' + md); }
  // Final Transaction Closeout: per posting code: opening balance (this year, before the date), the day, its adjustments, month to date, year to date.
  closeout2(q, c) {
    const date = isDate(q.date) ? q.date : isDate(q.from) ? q.from : c.bdate, y0 = RW.fyStartOf(c, date), m0 = date.slice(0, 7) + '-01';
    const by = {}; for (const x of this.rows("SELECT code, COUNT(*) cnt, SUM(CASE WHEN bdate<? THEN amount ELSE 0 END) opening, SUM(CASE WHEN bdate=? AND substr(COALESCE(comment,''),1,4)<>'ADJ:' THEN amount ELSE 0 END) today, SUM(CASE WHEN bdate=? AND substr(comment,1,4)='ADJ:' THEN amount ELSE 0 END) adj, SUM(CASE WHEN bdate>=? THEN amount ELSE 0 END) ptd, SUM(amount) ytd FROM lines WHERE bdate>=? AND bdate<=? GROUP BY code", date, date, date, m0, y0, date)) by[x.code] = x;
    const ORDER = [['AREC', 'ACCOUNTS RECEIVABLE'], ['ADMIN', 'ADMINISTRATION'], ['CASH', 'CASH'], ['CRED', 'CREDIT CARDS'], ['GFTCRD', 'GIFT CARD'], ['MISC', 'MISCELLANEOUS'], ['ROOM', 'ROOM REVENUE'], ['TAX', 'TAX']];   // labels and order as on the Choice Advantage closeout
    const known = this.kindOf(c), names = {}; for (const k of c.codes) names[k.code] = k.name; for (const t of c.taxes || []) names[t.code] = t.name;
    const zero = () => ({ opening: 0, today: 0, adj: 0, net: 0, ptd: 0, ytd: 0 }), add = (a, x) => { for (const k of Object.keys(a)) a[k] += x[k] || 0; };
    const grand = zero(), groups = [];
    for (const [type, label] of ORDER) {
      const codes = Object.keys(by).filter(code => (known[code] || 'ADMIN') === type); if (!codes.length) continue;   // a code that was removed from setup is shown under ADMINISTRATION
      codes.sort((a, b) => String(names[a] || a).localeCompare(String(names[b] || b)) || (a < b ? -1 : 1));   // A to Z by description, like Choice
      const total = zero(), rows = codes.map(code => { const x = by[code], r = { code, name: names[code] || code, opening: x.opening, today: x.today, adj: x.adj, net: x.today + x.adj, ptd: x.ptd, ytd: x.ytd }; add(total, r); return r; });
      add(grand, total); groups.push({ type, label, rows, total });
    }
    return { date, groups, grand };
  }
  // Shift Reconciliation: payments taken on a business date, by posting code, with the lines behind each total.
  shift2(q, c) {
    const date = isDate(q.date) ? q.date : isDate(q.from) ? q.from : c.bdate, user = q.user && q.user !== 'All' ? clip(q.user, 60) : '', kinds = this.kindOf(c);
    const pay = c.codes.filter(k => PAY_TYPES.includes(k.type)), isPay = code => pay.some(k => k.code === code);
    const shifts = this.rows('SELECT id, user, open_at, close_at, data FROM shifts ORDER BY id DESC LIMIT 3000').map(x => ({ id: x.id, user: x.user, openAt: x.open_at, closeAt: x.close_at, ...JSON.parse(x.data) }));
    const shiftOf = (u, at) => { const s = shifts.find(x => x.user === u && x.openAt <= at && (x.closeAt == null || at <= x.closeAt)); return s ? s.id : ''; };
    const all = [];
    for (const l of this.rows("SELECT l.id, l.at, l.code, l.comment, l.amount, l.user, r.room, r.name, json_extract(r.data,'$.conf') conf FROM lines l LEFT JOIN res r ON r.id=l.res WHERE l.bdate=? ORDER BY l.id", date)) if (isPay(l.code)) all.push({ bdate: date, at: l.at, code: l.code, user: l.user, shift: shiftOf(l.user, l.at), room: l.room || '', accType: 'Guest', account: l.conf || '', name: String(l.name || '').replace(/,\s*$/, ''), comment: l.comment || '', amount: l.amount, adj: 0 });
    for (const a of this.rows("SELECT a.at, a.descr, a.amount, a.user, co.data FROM ar a LEFT JOIN companies co ON co.id=a.company WHERE a.kind='payment' AND a.bdate=? ORDER BY a.id", date)) {
      const code = String(a.descr).split(' ')[0]; if (!isPay(code)) continue; const co = a.data ? JSON.parse(a.data) : {};
      all.push({ bdate: date, at: a.at, code, user: a.user, shift: shiftOf(a.user, a.at), room: '', accType: 'Company', account: co.corpId || co.name || '', name: String(co.name || '').toUpperCase(), comment: String(a.descr).split(' ').slice(2).join(' ').replace(/^· /, ''), amount: a.amount, adj: 0 });
    }
    const users = [...new Set(all.map(x => x.user))].sort(), lines = user ? all.filter(x => x.user === user) : all;
    const codes = pay.map(k => ({ code: k.code, name: k.name, rows: lines.filter(x => x.code === k.code) })).filter(g => g.rows.length || g.code === 'CA').map(g => ({ ...g, total: g.rows.reduce((s, x) => s + x.amount, 0) }));   // Cash is always listed (0.00 when none), so a missing cash payment is easy to spot
    const grand = codes.reduce((s, g) => s + g.total, 0), cashIn = -codes.filter(g => kinds[g.code] === 'CASH').reduce((s, g) => s + g.total, 0);
    const beginBank = shifts.filter(x => x.bdate === date && (!user || x.user === user)).reduce((s, x) => s + (x.openCash || 0), 0);
    const drawer = q.drawer === undefined || q.drawer === '' ? 0 : Math.round(Number(q.drawer)) || 0;
    return { date, user, users, codes, grand, beginBank, drawer, cashIn, overShort: drawer - beginBank - cashIn };
  }
  // Hotel Statistics: the day (or range), month to date, year to date, and the same periods last year.
  stats2(q, c) {
    const from = isDate(q.from) ? q.from : c.bdate, to = isDate(q.to) && q.to >= from ? q.to : from, kinds = this.kindOf(c);
    const period = (f, t) => {
      let total = 0, ooo = 0, sold = 0, dayUse = 0, comp = 0, adults = 0, children = 0;
      const add = a => { total += a.total || 0; ooo += a.ooo || 0; sold += a.sold || 0; dayUse += a.dayUse || 0; comp += a.comp != null ? a.comp : ((a.flags || {}).zeroRate || []).length; adults += a.adults || 0; children += a.children || 0; };
      for (const x of this.rows('SELECT data FROM audits WHERE bdate>=? AND bdate<=?', f, t)) add(JSON.parse(x.data));
      if (c.bdate && f <= c.bdate && c.bdate <= t) add(this.stats(c));
      let roomRev = 0, roomExempt = 0, otherRev = 0, tax = 0, payments = 0;
      const st = {};   // per stay and day: room revenue, and whether any tax was charged on it (a tax line's par is the code it belongs to)
      for (const x of this.rows("SELECT res, bdate, code, COALESCE(par,'') par, SUM(amount) n FROM lines WHERE bdate>=? AND bdate<=? GROUP BY res, bdate, code, par", f, t)) {
        const k = kinds[x.code];
        if (x.par) { tax += x.n; if (kinds[x.par] === 'ROOM' && x.n) (st[x.res + '|' + x.bdate] = st[x.res + '|' + x.bdate] || { room: 0, taxed: false }).taxed = true; continue; }
        if (k === 'ROOM') { roomRev += x.n; (st[x.res + '|' + x.bdate] = st[x.res + '|' + x.bdate] || { room: 0, taxed: false }).room += x.n; } else if (k === 'MISC') otherRev += x.n; else if (k === 'TAX') tax += x.n; else if (PAY_TYPES.includes(k)) payments += x.n;
      }
      for (const v of Object.values(st)) if (!v.taxed) roomExempt += v.room;
      // today's activity, from the stays themselves
      const R = this.rows("SELECT status, arrive, depart, json_extract(data,'$.source') src FROM res WHERE (arrive>=? AND arrive<=?) OR (status='out' AND depart>=? AND depart<=?)", f, t, f, t), inR = d => d >= f && d <= t;
      const came = R.filter(r => inR(r.arrive) && (r.status === 'inhouse' || r.status === 'out')), walk = came.filter(r => /^walk/i.test(String(r.src || ''))).length;
      const act = { arrived: came.length - walk, walkIns: walk, noShows: R.filter(r => inR(r.arrive) && r.status === 'noshow').length, cancels: R.filter(r => inR(r.arrive) && r.status === 'cancelled').length, checkedOut: R.filter(r => r.status === 'out' && inR(r.depart)).length };
      const avail = total - ooo, occupied = sold, nonRev = Math.min(comp, sold), revRooms = sold - nonRev, stay = sold - dayUse, guests = adults + children;
      const pct = (a, b) => b > 0 ? Math.round(a / b * 10000) / 100 : 0, per = (a, b) => b > 0 ? Math.round(a / b) : 0;
      return { total, ooo, avail, dayUse, stay, revRooms, comp: nonRev, nonRev, occupied, sold, occAvail: pct(occupied, avail), occTotal: pct(occupied, total), strOcc: pct(revRooms, total),
        adrStay: per(roomRev, stay), adr: per(roomRev, revRooms), strAdr: per(roomRev, revRooms), adrOcc: per(roomRev, occupied), revpar: per(roomRev, avail), strRevpar: per(roomRev, total),
        roomTaxed: roomRev - roomExempt, roomExempt, roomRev, otherRev, totalRev: roomRev + otherRev, tax, payments,
        adults, children, guests, adultsPerRoom: occupied ? Math.round(adults / occupied * 100) / 100 : 0, ratePerAdult: per(roomRev, adults), revPerAdult: per(roomRev + otherRev, adults), ...act };
    };
    const m0 = to.slice(0, 7) + '-01', y0 = RW.fyStartOf(c, to), ly = d => this.yearAgo(d);
    const last = this.one('SELECT bdate, data FROM audits ORDER BY bdate DESC LIMIT 1'), lastAt = last ? (JSON.parse(last.data).at || 0) : 0;
    return { from, to, includesToday: !!c.bdate && from <= c.bdate && c.bdate <= to, dataAsOf: lastAt, cols: { day: period(from, to), ptd: period(m0, to), lyPtd: period(ly(m0), ly(to)), ytd: period(y0, to), lyYtd: period(ly(y0), ly(to)) } };
  }
  // Reservation Activity: reservations made (created) in the dates, any status. `tz` (optional) is the time zone the dates are read in.
  activity(q, c) {
    const from = isDate(q.from) ? q.from : c.bdate, to = isDate(q.to) && q.to >= from ? q.to : from;
    let fmt = null; try { fmt = new Intl.DateTimeFormat('en-CA', { timeZone: q.tz || 'UTC' }); } catch (e) { fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }); }
    const ST = { reserved: 'R', inhouse: 'I', out: 'O', cancelled: 'C', noshow: 'N' }, PAY = { Card: 'CC', Cash: 'CA', Check: 'CK', 'Direct bill': 'DB' };
    let rows = this.rows('SELECT data FROM res').map(x => JSON.parse(x.data)).filter(r => r.created && (d => d >= from && d <= to)(fmt.format(new Date(r.created))) && (!q.type || r.type === q.type));
    const key = { name: (a, b) => (a.last + a.first).localeCompare(b.last + b.first), created: (a, b) => a.created - b.created, arrive: (a, b) => a.arrive.localeCompare(b.arrive) || a.created - b.created }[q.sort] || ((a, b) => a.arrive.localeCompare(b.arrive) || a.created - b.created);
    rows = rows.sort(key).map(r => ({ id: r.id, conf: r.conf, name: r.last + (r.first ? ', ' + r.first : ''), arrive: r.arrive, depart: r.depart, nights: nightsBetween(r.arrive, r.depart), status: ST[r.status] || '', rate: r.rate != null ? r.rate : (Object.values(r.rates || {})[0] || 0), pkg: r.pkg || '', type: r.type, room: r.room || '', source: r.source || '', pay: PAY[r.payType] || '', created: r.created, user: r.createdBy || '' }));
    return { from, to, rows, count: rows.length, roomNights: rows.filter(r => r.status !== 'C' && r.status !== 'N').reduce((s, r) => s + r.nights, 0) };
  }

  /* ---------- every request comes through here ---------- */
  // req: { method, path, query, body, cookie, ledgerAdmin }  →  { status, json, cookie? }
  // Backup screens (owner or master). Download = the whole hotel as a .zip; restore is master only and only into an empty hotel.
  backupGet(p, req, me, c) {
    if (!(me.role === 'owner' || me.master)) throw err(403, 'Only the owner can download the hotel data.');
    if (p === '/backup/info') return { status: 200, json: { nightly: BK.nightlyList(this), keepDays: 14, nightlyOn: c.rules.privacy.nightlyBackup !== false, master: !!me.master, empty: BK.isEmpty(this), counts: BK.summary(BK.readAll(this, { media: false })) } };
    if (p === '/backup/nightly') return { status: 200, json: BK.nightlyZip(this, clip(req.query.day, 10)) };
    this.log(me.username, 'downloaded all hotel data'); return { status: 200, json: BK.buildBackup(this) };
  }
  extraOp(name, a, me, c, P) {
    const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });
    if (name === 'restorePreview' || name === 'restoreRun') {
      if (!me.master) throw err(403, 'Only the website seller (master account) can restore a backup.');
      if (!BK.isEmpty(this)) throw err(409, 'This hotel already has reservations, companies or other records. A backup can only be restored into an empty hotel, so nothing was changed.');
      if (name === 'restorePreview') { const r = BK.restoreCheck(this, a.json); return ok({ summary: r.summary, warnings: r.warnings, name: r.name, created: r.created }); }
      const r = BK.restoreRun(this, a.json, me); return ok({ summary: r.summary });
    }
    P.mgr(); const who = { username: me.username, name: me.name, role: me.role };
    if (name === 'importHeaders') return ok(IM.headers(this, c, a));
    if (name === 'importPreview') return ok(IM.preview(this, c, a));
    if (name === 'importRun') return ok(IM.run(this, c, a, who));
    if (name === 'importUndo') return ok(IM.undo(this, c, a, who));
    throw err(400, 'Unknown action.');
  }
  handle(req) { this.curOwner = false; this.visitor = false;
    try { const res = this.route(req); if (this.visitor && res.json) res.json = HP.scrub(res.json); try { const t = UF.afterReq(this, req, res); if (t) res.task = t; } catch (e) { /* Wi-Fi never stops a check-in */ } return res; }
    catch (e) { if (e.code) return { status: e.code, json: { error: e.message, ...(e.extra || {}) } }; return { status: 500, json: { error: 'Something went wrong on the server. ' + String(e && e.message || e).slice(0, 200) } }; }
  }
  permsOf(me) {
    if (!me || me.master || me.internal || !me.role || me.role === 'owner') return Object.fromEntries(PERM_KEYS.map(k => [k, true]));
    const d = permDefaults(me.role), o = this.kv('perms', {})[String(me.email || '').toLowerCase()] || {};
    return Object.fromEntries(PERM_KEYS.map(k => [k, k in o ? !!o[k] : d[k]]));
  }
  firstConfig(req) {
    if (!this.kv('config', null)) {   // first visit: make the hotel from its starter setup
      const h = req.hotel || {}, c0 = starterConfig(h.template); c0.name = clip(h.name, 80) || 'My Hotel';
      const n0 = Math.min(300, Number(h.rooms0) || 0);   // a free trial says how many rooms it has: start with that many King rooms (101, 102 ... 30 to a floor) that the owner renames in Setup
      if (n0 > 0 && !c0.rooms.length) for (let i = 0; i < n0; i++) { const fl = 1 + Math.floor(i / 30), no = String(fl * 100 + (i % 30) + 1); c0.rooms.push({ no, type: (c0.types[0] || {}).code || 'K', floor: String(fl), nosmoke: false, accessible: false, rentLast: false }); }
      try { c0.bdate = new Intl.DateTimeFormat('en-CA', { timeZone: h.tz || 'America/New_York' }).format(new Date()); } catch (e) { c0.bdate = new Date().toISOString().slice(0, 10); }
      this.setKv('config', c0);
      SG.born(this, h.template);   // set-up guide: a hotel made from now on gets its guide from the first minute; one made from the ready-made template is marked (hotel-setupguide.js)
    }
  }
  route(req) {
    const p = req.path, b = req.body || {}, POST = req.method === 'POST';
    const me = req.me; if (!me || !me.role) throw err(401, 'Please sign in.');
    me.username = clip(me.name || me.email, 60); me.can = this.permsOf(me);
    this.firstConfig(req);
    if (req.hotel && req.hotel.id) { this.hotelId = req.hotel.id; this.hotelName = clip(req.hotel.name, 80) || this.hotelName || ''; }
    this.hotelTz = (req.hotel && req.hotel.tz) || this.hotelTz || 'America/New_York'; this.hotelSlug = (req.hotel && req.hotel.slug) || this.hotelSlug || ''; if (req.origin) this.origin = req.origin;
    // Features the master can switch per hotel (stored with the hotel in the directory, hotel-dir.js hotelSave): OFF only when set to false.
    // PROTECTED CODE (owner's rule, Dec 20 2026): the master's switches, today payDelete (DELETE button on Payments by Type). Do not change,
    // move or bypass without the owner's OK in so many words — see HANDOFF.md "Protected code".
    this.masterFlags = { payDelete: !(req.hotel && req.hotel.payDelete === false) };
    try { this.addDepositCode(); } catch (e) { /* next time */ } try { this.petRoomTax(); } catch (e) { /* next time */ } try { this.earlyCheckinNoTax(); } catch (e) { /* next time */ }
    try { this.fixRoom220(); } catch (e) { /* tries again next time */ }
    try { RW.migrateAutoAudit(this); } catch (e) { /* the timer tries again */ } try { RW.migrateAuditTime6(this); } catch (e) { /* the timer tries again */ }   // once: the automatic night audit is ON for hotels that never chose
    const c = this.cfg(), boss = ['owner', 'manager'].includes(me.role), mgr = () => { if (!boss) throw err(403, 'Only the owner or a manager can do that.'); };
    const isHk = HK_ROLES.includes(me.role), desk = () => { if (isHk) throw err(403, 'Housekeeping logins can only use the housekeeping screen.'); };
    const aud = () => { if (!me.can.audit) throw err(403, 'Only the owner, a manager or the night auditor can do that.'); };
    const stp = () => { if (!me.can.setup) throw err(403, 'Only the owner, a manager, or a login the owner allowed to change Setup, can do that.'); };
    this.visitor = HP.visiting(req); HP.gate(this, req);   // private hotel (hotel-private.js): refuses what a support visit, or the AI without the owner's OK, may not do
    if (p === '/privacy/info') return HP.info(this, req);
    if (p === '/voice/status' && HP.isPrivate(req) && !(req.hotel.aiOk && !me.master)) return { status: 200, json: { ok: true, can: false } };
    if (p === '/state') { noteSignin(this, me); if (!this.visitor) AL.touch(this, me); const st0 = this.state(me); st0.tz = this.hotelTz || ''; try { const u = UF.cfgOf(this); if (st0.config) st0.config = { ...st0.config, wifiOn: !!(u.on && u.key) }; } catch (e) { /* no Wi-Fi */ } return { status: 200, json: { ...st0, notify: NF.counts(this, me), chat: CH.counts(this, me), gm: GM.counts(this, me), lastAudit: RP.lastAudited(this), repTop: this.repTop(c), reportCat: HK_ROLES.includes(me.role) ? [] : RP.metaFor(me) } }; }
    // Tape Chart history (Dec 4): past stays for the weeks the desk scrolls back to. Stays are never deleted after check-out; /state only
    // carries the last 3 days, so older ones come from here, slimmed to what a bar shows. At most 62 days at a time, up to 400 days back.
    if (p === '/tapehist') { desk(); const c = this.cfg(), isD = d => /^\d{4}-\d{2}-\d{2}$/.test(d || ''); let from = isD(req.query.from) ? req.query.from : addDays(c.bdate, -14), to = isD(req.query.to) ? req.query.to : c.bdate;
      if (from < addDays(c.bdate, -400)) from = addDays(c.bdate, -400); if (to > addDays(from, 62)) to = addDays(from, 62);
      const res = this.rows("SELECT data FROM res WHERE status='out' AND arrive<? AND depart>? ORDER BY id LIMIT 3000", to, from).map(x => JSON.parse(x.data)).filter(r => r.room)
        .map(r => ({ id: r.id, room: r.room, arrive: r.arrive, depart: r.depart, status: r.status, last: r.last, first: r.first, type: r.type, conf: r.conf, adults: r.adults, children: r.children, channel: r.channel || '', otaName: r.otaName || '', market: r.market || '', source: r.source || '', hist: true }));
      return { status: 200, json: { from, to, res } }; }
    if (p === '/folio') { desk(); const r = this.getRes(req.query.id), on = this.kv('ownerNames', []); return { status: 200, json: { res: r, lines: this.rows('SELECT * FROM lines WHERE res=? ORDER BY id', r.id).map(l => l.own || !on.includes(l.user) ? l : { ...l, own: 1 }), balance: this.balance(r.id), stay: this.stayOwed(r, c), footer: RW.billFooter(c), info: RW.cardInfo(c), brand: this.folioBrand(c) } }; }
    if (p === '/find' && ['first', 'last', 'phone', 'email'].some(k => String(req.query[k] || '').trim())) {   // Guest Search panel: several boxes, all must match
      desk(); const Q = req.query, lo = k => clip(Q[k], 60).trim().toLowerCase(), first = lo('first'), last = lo('last'), email = lo('email'), dg = s => { let d = String(s || '').replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; }, ph = dg(clip(Q.phone, 40));
      const ok = g => (!first || String(g.first || '').toLowerCase().startsWith(first)) && (!last || String(g.last || '').toLowerCase().startsWith(last)) && (!email || String(g.email || '').toLowerCase().includes(email)) && (!ph || dg(g.phone).endsWith(ph));
      if (Q.phone && String(Q.phone).trim() && !ph) return { status: 200, json: { list: [], profiles: [] } };
      const list = this.rows('SELECT data FROM res ORDER BY id DESC LIMIT 4000').map(x => { const { history, ...r } = JSON.parse(x.data); return r; }).filter(ok).slice(0, 60);
      const profiles = this.rows('SELECT id, data FROM profiles ORDER BY id DESC LIMIT 5000').map(x => ({ id: x.id, ...JSON.parse(x.data) })).filter(ok).slice(0, 30);
      return { status: 200, json: { list, profiles } };
    }
    if (p === '/find') {
      desk(); const q = clip(req.query.q, 60).toUpperCase(); if (q.length < 2) return { status: 200, json: { list: [] } };
      const digits = q.replace(/\D/g, ''), words = '%' + q.replace(/[%_]/g, '') + '%';
      if (/[A-Z]/.test(q) && /\d/.test(q)) { const oc = this.rows('SELECT data FROM res WHERE data LIKE ? ORDER BY id DESC LIMIT 60', '%"oldConf":"' + q.replace(/[%_"\\]/g, '') + '%').map(x => { const { history, ...r } = JSON.parse(x.data); return r; }).filter(r => String(r.oldConf || '').toUpperCase().startsWith(q)); if (oc.length) return { status: 200, json: { list: oc, profiles: IM.findProfiles(this, q) } }; }   // an old confirmation number from another system, like CB-1001
      const rows = digits.length >= 3 ? this.rows('SELECT data FROM res WHERE name LIKE ? OR data LIKE ? OR data LIKE ? OR data LIKE ? ORDER BY id DESC LIMIT 60', words, '%"conf":"' + digits + '%', '%' + digits + '%', '%"oldConf":"' + q.toLowerCase().replace(/[%_"]/g, '') + '%') : this.rows('SELECT data FROM res WHERE name LIKE ? ORDER BY id DESC LIMIT 60', words);
      const list = rows.map(x => { const { history, ...r } = JSON.parse(x.data); return r; }).filter(r => digits.length >= 3 && !/[A-Z]/.test(q) ? r.conf.startsWith(digits) || (r.phone || '').replace(/\D/g, '').includes(digits) || String(r.oldConf || '').toLowerCase().startsWith(q.toLowerCase()) : true);
      return { status: 200, json: { list, profiles: IM.findProfiles(this, q) } };
    }
    if (p === '/guest') { desk(); return { status: 200, json: this.guestHistory(req.query) }; }
    if (p === '/member') { desk(); const m = this.member(req.query.id); if (!m) throw err(404, 'That member was not found.'); const rw = c.rewards, t = this.tierOf(rw, m.earned), nx = rw.tiers.find(x => x.min > m.earned) || null;
      return { status: 200, json: { member: { ...m, tier: t.name }, tier: t.name, tierInfo: t, next: nx ? { name: nx.name, min: nx.min, need: nx.min - m.earned } : null, log: m.log } }; }
    if (p === '/members') { desk(); const q = clip(req.query.q, 60).toLowerCase(), dg = digitsOnly(q), all = this.members();
      const hit = m => !q || m.number.toLowerCase().includes(q) || (m.last + ' ' + m.first).toLowerCase().includes(q) || (m.first + ' ' + m.last).toLowerCase().includes(q) || (m.last + ', ' + m.first).toLowerCase().includes(q) || (dg.length >= 3 && digitsOnly(m.phone).includes(dg));
      return { status: 200, json: { list: all.filter(hit).sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first)).slice(0, 100).map(m => this.slimMember(m, c.rewards)) } }; }
    if (p === '/company') { desk(); RW.moduleGate(c, 'companySave', {}); const co = this.company(req.query.id); if (!co) throw err(404, 'That company was not found.'); return { status: 200, json: { company: co, ledger: this.rows('SELECT * FROM ar WHERE company=? ORDER BY id DESC LIMIT 1000', co.id), balance: this.arBalance(co.id) } }; }
    if (p === '/group') { desk(); RW.moduleGate(c, 'groupSave', {}); const g = this.group(req.query.id); if (!g) throw err(404, 'That group was not found.'); return { status: 200, json: { group: g, members: this.rows('SELECT data FROM res').map(x => JSON.parse(x.data)).filter(r => r.groupId === g.id).map(({ history, ...r }) => ({ ...r, bal: this.balance(r.id) })) } }; }
    if (p === '/report') { desk(); const x = RP.run(this, c, req.query, me); return { status: 200, json: x || this.report(req.query, c) }; }
    if (p === '/overview/one') return OV.oneRoute(this, c, me, req.query);   // Owner view + Android widget: this hotel's numbers (hotel-overview.js); housekeeping is refused there
    if (p === '/rules') { stp(); return { status: 200, json: RW.rulesView(this, c) }; }
    if (p === '/setlog') { stp(); return { status: 200, json: { rows: RU.historyList(this, req.query) } }; }
    if (p === '/quote') { desk(); const q = req.query, ar = clip(q.arrive, 10), de = clip(q.depart, 10); if (!isDate(ar) || !isDate(de) || de <= ar) throw err(400, 'Check the dates.');
      if (!c.types.some(t => t.code === q.type)) throw err(400, 'Pick a room type.'); const ages = String(q.ages || '').split(',').filter(Boolean).map(Number).filter(n => n >= 0 && n < 18);
      const o = ariOffer(this, c, ariCtx(this, c, ar, de), { type: q.type, plan: clip(q.plan, 12) || 'BAR', arrive: ar, depart: de, adults: Math.max(1, +q.adults || 1), children: Math.max(0, +q.children || 0), childAges: ages.length ? ages : undefined, rooms: 1, channel: 'desk', desk: true });
      return { status: 200, json: { quote: o } }; }
    if (p === '/hkstats') { desk(); return { status: 200, json: RW.hkStats(this, c, req.query) }; }
    if (p === '/weather') return { status: 200, json: { ok: false, why: 'down' }, task: { kind: 'weather' } };   // Home: today's weather by the hotel name; hotel.js runs the task (hotel-weather.js). Any signed-in employee.
    if (p === '/budget') { desk(); return { status: 200, json: RW.budgetVsActual(this, c, req.query.month) }; }
    if (p === '/pcfile') { if (isHk && req.query.kind !== 'aiid') desk(); return PC.pcFileGet(this, req.query, me, this.cfg()); }   // housekeeping may only ask for an ID photo, and pcFileGet checks the hotel's setting
    if (p === '/ai/plan') { desk(); return AI.planGet(this, c, me, req.query); }   // AI Check-in: free rooms, rate and total for what is on the card (the card asks again whenever the desk changes something)
    if (p === '/assist/ask' && POST) { desk(); return AS.prepare(this, c, me, b, AI.limited); }   // Ask Hotel Desk: the website then asks the owner's AI PC to pick a read-only lookup (see hotel.js)
    // Help (hotel-guide.js): the written guide for every login, private or not; a picture goes to the AI PC only with consent (and, in a private hotel, the AI allowed)
    if (p === '/help/topics') return GD.topics(req, me);
    if (p === '/help/ask' && POST) return GD.ask(this, c, me, b, req, AI.limited);
    if (p === '/help/act' && POST) return GD.act(this, c, me, b, req, AI.limited);
    if (p === '/help/photo' && POST) return GD.photoPrepare(this, me, b, req, PC.picture, AI.limited);
    if (p === '/repuse' && POST) { desk(); const id = String((b && b.id) || ''); if (/^[a-z0-9]{2,24}$/.test(id) && !AI.limited(this, 'repuse:' + me.username, 30, 60e3)) this.sql.exec('INSERT INTO repuse(day,id,n) VALUES(?,?,1) ON CONFLICT(day,id) DO UPDATE SET n=n+1', c.bdate, id); return { status: 200, json: { ok: true, repTop: this.repTop(c) } }; }   // a report was opened: count it (TOP 10 LIST)
    if (p === '/ux' && POST) return LR.recordUx(this, c, me, b, AI.limited);   // any login: counts of red messages, half-finished windows and screens opened (hotel-learn.js)
    if (p === '/voice/status') return VOICE.statusTask();   // any signed-in login: may the microphone button record for the AI PC? (hotel-voice.js; hotel.js asks the website)
    if (p === '/voice/transcribe' && POST) return VOICE.prepare(this, c, me, b, AI.limited);   // any signed-in login (housekeeping too): a recording becomes text on the AI PC; nothing is kept
    if (p === '/gm/suggest' && POST) { desk(); return RPLY.prepare(this, c, me, b, AI.limited); }   // Guest Messages: a draft reply from the owner's AI PC (hotel-reply.js); nothing is sent or kept
    if (p === '/assist/vote' && POST) { desk(); return LR.vote(this, c, me, b, AI.limited, AS.assistAllowed); }   // "Was this helpful?" thumbs (hotel-learn.js)
    if (p === '/ai/catchup' && POST) { mgr(); return CU.prepare(this, c, me, b, PC.picture, AI.limited); }   // Catch up from a photo or pasted report (hotel-catchup.js): read only, the screen adds the rows with the ordinary operations
    // Returning guest (owner, Dec 4): after an ID is scanned or read, the earlier stays of the same person (same ID number, or same last name and birth date)
    // so the desk does not type the phone and e-mail again. Only what the desk could already see by opening those reservations.
    if (p === '/guest/lookup') { desk(); const q = req.query || {}, gid = String(q.gid || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(), last = String(q.last || '').trim().toLowerCase(), dob = String(q.dob || '');
      if (gid.length < 4 && !(last && /^\d{4}-\d{2}-\d{2}$/.test(dob))) return { status: 200, json: { ok: true, found: 0 } };
      const L = this.rows("SELECT data FROM res WHERE status IN ('inhouse','out','reserved') ORDER BY arrive DESC LIMIT 6000").map(x => JSON.parse(x.data))
        .filter(r => (gid.length >= 4 && String(r.guestId || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase() === gid) || (last && dob && String(r.last || '').trim().toLowerCase() === last && r.dob === dob));
      if (!L.length) return { status: 200, json: { ok: true, found: 0 } };
      const pick = k => (L.find(r => String(r[k] || '').trim()) || {})[k] || '', z = L.find(r => r.status !== 'reserved') || L[0];
      return { status: 200, json: { ok: true, found: L.length, stays: L.filter(r => r.status !== 'reserved').length, last: { arrive: z.arrive, depart: z.depart, room: z.room || '', type: z.type || '', id: z.id }, phone: pick('phone'), email: pick('email'), vip: L.some(r => r.vip), types: [...new Set(L.map(r => r.type).filter(Boolean))].slice(0, 3) } }; }
    // UniFi guest Wi-Fi (hotel-unifi.js): settings for owner / manager; the desk can make a guest's Wi-Fi code. Calls to UniFi run as tasks (hotel.js).
    if (p === '/unifi') { stp(); return { status: 200, json: { ok: true, unifi: UF.screenCfg(UF.cfgOf(this)), slug: this.hotelSlug || '' } }; }
    if (p === '/unifi/save' && POST) { stp(); const u = UF.save(this, b); this.log(me.username, 'changed the UniFi Wi-Fi settings'); return { status: 200, json: { ok: true, unifi: u } }; }
    if (p === '/unifi/authlog') { stp(); return { status: 200, json: { ok: true, log: this.kv('wifiauthlog', []) } }; }   // what UniFi's External Authorization really sent (last 2 days)
    if (p === '/unifi/test' && POST) { stp(); return { status: 200, json: { ok: true }, task: { kind: 'unifi', act: 'test' } }; }
    if (p === '/unifi/code' && POST) { desk(); const r = this.getRes(b.res); return { status: 200, json: { ok: true }, task: { kind: 'unifi', act: 'code', res: r.id, again: !!b.again, who: me.username } }; }
    if (p === '/auditcheck') { desk(); return { status: 200, json: { ok: true, items: AC.checks(this, c), kinds: AC.KIND_NAMES } }; }   // Fix before the night audit (hotel-auditcheck.js): plain rules, read only
    if (p === '/ailearn') { mgr(); return { status: 200, json: LR.report(this, c), task: { kind: 'posTotals', email: String(me.email || '') } }; }   // + Store POS daily totals of the stores this login's e-mail owns or manages (hotel.js asks Ledger Desk)   // owner / manager: What staff asked + How well the AI reads IDs
    if (p === '/ai/read' && POST) { desk(); return AI.prepare(this, c, me, b); }   // AI Check-in: the website then asks the owner's AI PC (see hotel.js) and builds the card
    if (p === '/backup/info' || p === '/backup/download' || p === '/backup/nightly') { desk(); return this.backupGet(p, req, me, c); }
    if (p === '/import/info') { stp(); return { status: 200, json: IM.info(this, c) }; }
    if (KI.isGet(p)) return KI.get(this, p, req, me, c);   // tablet check-in kiosk, desk side (hotel-kiosk.js)
    if (CARD.isGet(p)) { desk(); return CARD.get(this, p, req, me, c, { boss }); }   // card terminal (hotel-card.js)
    if (SELL.isGet(p)) { desk(); return SELL.get(this, p, req, me, c, { boss, mgr }); }
    if (p !== '/op' || !POST) throw err(404, 'Not found.');
    const a = b.a || {}, ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });
    // a chat card (hotel-actmore.js) sends what it showed as "now": refuse when that is no longer true, so nobody's change is written over
    if (a.chatSeen) { if (!this.visitor && !['hk', 'hks'].includes(me.role)) SEEN.check(this, c, a.chatSeen); delete a.chatSeen; }
    RW.moduleGate(c, b.op, a);
    RW.masterGate(this, b.op);   // features turned on / off for this hotel by the master (hotel-rulesrun.js masterGate). PROTECTED CODE (owner's rule, Dec 20 2026): do not bypass — see HANDOFF.md "Protected code".
    switch (b.op) {
      case 'roomCond': { const rooms = (a.rooms || []).filter(no => c.rooms.some(r => r.no === no)); if (a.cond === 'R') a.cond = 'C'; if (!['C', 'D'].includes(a.cond)) throw err(400, 'Pick Clean or Dirty.'); RW.condChange(this, c, me, rooms, a.cond); this.setCond(rooms, { cond: a.cond }, true); this.log(me.username, 'rooms ' + rooms.join(',') + ' → ' + a.cond); return ok(); }
      case 'hkSet': { if (!c.rooms.some(r => r.no === a.room)) throw err(400, 'Room not found.'); const patch = {}; if ('dnd' in a) patch.dnd = !!a.dnd; if ('hk' in a) patch.hk = clip(a.hk, 40); if ('note' in a) patch.note = clip(a.note, 200); this.setCond([a.room], patch); return ok(); }
      case 'woAdd': {   // anyone signed in (housekeeping too) can open a work order; only the desk and managers may also take the room out of order
        if (!c.rooms.some(r => r.no === a.room)) throw err(400, 'Pick the room for the work order.');
        const reason = c.woReasons.find(x => x.active && x.name.toLowerCase() === clip(a.reason, 40).toLowerCase()); if (!reason) throw err(400, 'Pick a reason from the list. (Reasons are set up in Setup > Work Order Reasons.)');
        let blockId = null;
        if (a.ooo) { if (me.role === 'hk') throw err(403, 'Only the front desk or a manager can take a room out of order.'); blockId = this.addBlock(c, a.room, a.ooo.start, a.ooo.end, 'Work order: ' + reason.name, me); }
        const wm = RW.woMeta(c, a, this.clock()); this.sql.exec('INSERT INTO work_orders(room,reason,notes,status,created_at,created_by,created_bdate,ooo_block_id,prio,due_at,kind) VALUES(?,?,?,?,?,?,?,?,?,?,?)', a.room, reason.name, clip(a.notes, 300), 'open', this.clock(), clip(me.name || me.username, 60), c.bdate, blockId, wm.prio, wm.due, wm.kind);
        this.log(me.username, 'work order ' + a.room + ' ' + reason.name); this.note('alerts', 'Work order', 'wo', 'Work order opened for room ' + a.room + ': ' + clip(reason.name, 60) + ' (' + clip(me.username, 30) + ')'); return ok({ id: this.one('SELECT MAX(id) n FROM work_orders').n, blockId });
      }
      case 'woDone': {
        const w = this.one('SELECT * FROM work_orders WHERE id=?', Number(a.id) || 0); if (!w) throw err(404, 'That work order was not found.'); if (w.status === 'done') throw err(400, 'That work order is already done.');
        if (a.putBack && me.role === 'hk') throw err(403, 'Only the front desk or a manager can put a room back in order.');
        let back = false; if (a.putBack && w.ooo_block_id && this.one('SELECT 1 x FROM blocks WHERE id=?', w.ooo_block_id)) { const bk = this.one('SELECT * FROM blocks WHERE id=?', w.ooo_block_id); this.sql.exec('DELETE FROM blocks WHERE id=?', w.ooo_block_id); if (bk) this.touchRoom(c, bk.room, bk.start, bk.end); back = true; }
        this.sql.exec("UPDATE work_orders SET status='done', done_at=?, done_by=? WHERE id=?", this.clock(), clip(me.name || me.username, 60), w.id); this.log(me.username, 'work order done ' + w.room); return ok({ backInOrder: back });
      }
    }
    this.curOwner = !me.internal && (me.role === 'owner' || !!me.master);   // lines written by this action are the owner's (see addLine)
    if (this.curOwner && me.username) { const on = this.kv('ownerNames', []); if (!on.includes(me.username)) this.setKv('ownerNames', on.concat(me.username).slice(-10)); }   // lines from before the own column: the owner's name marks them
    if (AH.isOp(b.op)) return AH.op(this, b.op, a, me, c);   // Night Audit History and the folios of one night (hotel-audithist.js): the role is checked there
    if (CH.isOp(b.op)) return CH.op(this, b.op, a, me);   // Staff Chat (hotel-chat.js): everyone who can sign in to this hotel, housekeeping too
    if (HKS.isOp(b.op)) return HKS.op(this, b.op, a, me, c);   // housekeeping screen (hotel-hk.js): hkMark and hkDamageAdd for housekeeping too; the rest checks the role itself
    if (GP.isOp(b.op)) return GP.op(this, b.op, a, me, c);   // Guest photos (hotel-gphoto.js): housekeeping may attach a chat photo, the desk sees them, owner and manager delete
    if (CX.isOp(b.op)) return CX.op(this, b.op, a, me, c);   // Channex panel (hotel-channex.js): the master switches it, owners and managers look
    if (GM.isOp(b.op)) return GM.op(this, b.op, a, me);   // Guest Messages (hotel-guestmsg.js): everyone who can open reservations
    if (AL.isOp(b.op)) return AL.op(this, b.op, a, me);   // phone notifications settings (hotel-alerts.js): each person's own
    if (NF.isOp(b.op)) return NF.op(this, b.op, a, me);   // the bell and the activity log (hotel-notify.js): each action checks the role itself; housekeeping may only say it signed out
    desk();
    if (GR.isOp(b.op)) return GR.op(this, b.op, a, me, c);   // Grocery Cash Drawer (hotel-grocery.js): a separate little cash log the front desk keeps; never touches hotel money
    switch (b.op) {
      case 'lfSave': {   // the lost and found log
        const KIND = ['found', 'missing', 'damaged'], STAT = ['held', 'claimed', 'returned', 'shipped', 'discarded'], id = Number(a.id) || 0, old = id ? this.one('SELECT data FROM lostfound WHERE id=?', id) : null; if (id && !old) throw err(404, 'That item was not found.');
        const x = old ? JSON.parse(old.data) : { created: now(), by: me.username, history: [] }; const was = JSON.stringify([x.status, x.guest]);
        const item = clip(a.item, 100); if (!item) throw err(400, 'Type what the item is.'); const fo = isDate(a.foundOn) ? a.foundOn : (x.foundOn || c.bdate); if (a.returnedOn && !isDate(a.returnedOn)) throw err(400, 'Check the returned date.');
        Object.assign(x, { kind: KIND.includes(a.kind) ? a.kind : (x.kind || 'found'), item, foundOn: fo, room: clip(a.room, 12), foundBy: clip(a.foundBy, 60), cond: clip(a.cond, 60), status: STAT.includes(a.status) ? a.status : (x.status || 'held'), guest: clip(a.guest, 80), contact: clip(a.contact, 100), location: clip(a.location, 80), returnedOn: isDate(a.returnedOn) ? a.returnedOn : '', notes: clip(a.notes, 300) });
        if (['returned', 'shipped'].includes(x.status) && !x.returnedOn) x.returnedOn = c.bdate; if (JSON.stringify([x.status, x.guest]) !== was) x.history.push({ at: now(), by: me.username, what: 'Status ' + x.status + (x.guest ? ' (' + x.guest + ')' : '') });
        if (id) this.sql.exec('UPDATE lostfound SET data=? WHERE id=?', JSON.stringify(x), id); else this.sql.exec('INSERT INTO lostfound(data) VALUES(?)', JSON.stringify(x)); this.log(me.username, 'lost and found: ' + item); return ok({ list: this.lfList() }); }
      case 'lfDelete': { mgr(); this.sql.exec('DELETE FROM lostfound WHERE id=?', Number(a.id) || 0); return ok({ list: this.lfList() }); }
      case 'folioPrint': { const r = this.getRes(a.id); this.log(me.username, 'print folio ' + r.conf); return ok(); }
      // Reminders on a reservation (owner, Dec 8 2026): "on Dec 9, change the rate to weekly". Shown on the reservation, the folio and the home page from that
      // business date until someone marks it done. Anyone at the desk adds one or marks it done; the writer, the owner or a manager can delete it.
      case 'folioFuture': { const r = this.getRes(a.id), L = this.futureFolio(r, c), bal = this.balance(r.id);
        return ok({ lines: L, posted: bal, total: L.reduce((t, x) => t + x.amount, 0), stay: this.stayOwed(r, c) }); }
      // Future folio rate change (owner, Dec 9 2026): the owner or a manager types a new rate on a night that is not posted yet, and the night audit posts that
      // rate on that night. toEnd: the same rate for that night and every later night of the stay. Taxes follow the rate as usual.
      case 'nightRateSet': { if (!this.permsOf(me).rate) throw err(403, 'Only the owner, a manager, or a login allowed to change rates, can change the rate.');
        const r = this.getRes(a.id), on = String(a.on || ''), v = cents(a.rate);
        if (!['reserved', 'inhouse'].includes(r.status) || r.dayUse) throw err(400, 'The rate can be changed night by night only on a stay that is booked or checked in.');
        if (v < 0 || v > 10000000) throw err(400, 'Type a rate of 0 or more.'); if (!(on >= r.arrive && on < r.depart)) throw err(400, 'That night is not part of this stay.');
        if (on < c.bdate || this.hasRoomNight(r.id, on)) throw err(409, 'The night of ' + on + ' is already posted. Change it on the Posted tab (Edit on the line).');
        const rates = {}; for (let d = r.arrive; d < r.depart; d = addDays(d, 1)) rates[d] = this.nightRate(r, d);
        const days = Object.keys(rates).filter(d => d === on || (a.toEnd && d > on && !this.hasRoomNight(r.id, d))), was = days.map(d => rates[d]);
        for (const d of days) rates[d] = v;
        r.rates = rates; r.rateManual = false; r.wk = false; delete r.sp; if (r.cardNights) { r.cardNights = r.cardNights.filter(d => !days.includes(d)); if (!r.cardNights.length) delete r.cardNights; }
        r.rate = r.rates[r.arrive > c.bdate || r.rates[c.bdate] == null ? r.arrive : c.bdate];
        const what = 'Rate for ' + (days.length > 1 ? on + ' to ' + days[days.length - 1] : on) + ' changed to ' + (v / 100).toFixed(2) + (new Set(was).size === 1 ? ' (was ' + (was[0] / 100).toFixed(2) + ')' : '');
        r.history.push({ at: now(), by: me.username, what }); this.putRes(r); this.log(me.username, what + ' on ' + (r.room || r.conf) + ' ' + r.last);
        const L = this.futureFolio(r, c), bal = this.balance(r.id);
        return ok({ lines: L, posted: bal, total: L.reduce((t, x) => t + x.amount, 0), stay: this.stayOwed(r, c) }); }
      case 'remindAdd': { const r = this.getRes(a.id), on = String(a.on || ''), text = clip(a.text, 200).trim();
        if (!/^\d{4}-\d\d-\d\d$/.test(on) || isNaN(Date.parse(on + 'T00:00:00Z'))) throw err(400, 'Pick the day for the reminder.'); if (!text) throw err(400, 'Type what the reminder should say.');
        if (on < c.bdate) throw err(400, 'Pick today or a later day.'); r.reminders = (r.reminders || []).filter(x => !x.done || x.on >= addDays(c.bdate, -30)); if (r.reminders.length >= 20) throw err(400, 'This reservation has 20 reminders already.');
        const x = { id: Math.max(0, ...r.reminders.map(y => y.id || 0)) + 1, on, text, by: me.username, at: now() }; r.reminders.push(x);
        r.history.push({ at: now(), by: me.username, what: 'Reminder for ' + on + ': ' + text }); this.putRes(r); this.log(me.username, 'reminder added on ' + (r.room || r.conf) + ' ' + r.last + ' for ' + on + ': ' + text);
        return ok({ reminders: r.reminders }); }
      case 'remindDone': case 'remindDel': { const r = this.getRes(a.id), x = (r.reminders || []).find(y => y.id === Number(a.rid)); if (!x) throw err(404, 'That reminder is gone. Reload.');
        if (b.op === 'remindDel') { if (!boss && x.by !== me.username) throw err(403, 'Only the person who wrote it, the owner or a manager can delete a reminder.'); r.reminders = r.reminders.filter(y => y !== x); r.history.push({ at: now(), by: me.username, what: 'Reminder deleted: ' + x.text }); }
        else { x.done = { by: me.username, at: now() }; r.history.push({ at: now(), by: me.username, what: 'Reminder done: ' + x.text }); }
        this.putRes(r); return ok({ reminders: r.reminders }); }
      case 'resSave': { delete a._walk; const r = this.resSave(a, me, c); return ok({ id: r.id, conf: r.conf, room: r.room || '' }); }
      case 'walkIn': { a.id = 0; a.arrive = c.bdate; a.source = a.source || 'Walk-In'; if (!a.room) throw err(400, 'Pick a room for the walk-in.'); this.dnrCheck(a, a); const cond = (this.roomState()[a.room] || {}).cond || 'R'; if (cond === 'D' && !a.dirtyOk) throw err(412, 'Room ' + a.room + ' is dirty. Check in anyway?'); a._walk = true; const conf0 = c.nextConf, r = this.resSave(a, me, c);
        try { this.checkIn(r, me, c, { dirtyOk: true, dnrDone: true, otaOk: a.otaOk, ok: a.ok, pin: a.pin, mpin: a.mpin, why: a.why }); } catch (e) { this.sql.exec('DELETE FROM res WHERE id=?', r.id); c.nextConf = conf0; this.setKv('config', c); throw e; }   // a question at check-in: nothing is left half done
        return ok({ id: r.id, conf: r.conf, room: r.room }); }
      case 'aiCheckIn': return AI.commit(this, a, me, c);
      case 'checkIn': { const r = this.getRes(a.id); if (a.room && a.room !== r.room) { this.resSave({ id: r.id, room: a.room, otaOk: a.otaOk }, me, c); Object.assign(r, this.getRes(r.id)); } this.checkIn(r, me, c, a); return ok({ room: r.room }); }
      case 'dnrAdd': {
        if (!this.dnrShared() && this.dnrWrapped && this.dnrNoGroup == null) throw err(503, 'The shared Do Not Rent list could not be reached. Try again in a moment.');
        const e = DNR.dnrClean(a, { name: me.username, email: me.email, hotelId: this.hotelId, hotelName: this.hotelName }, c.bdate, now()), lg = 'do not rent add ' + (e.last || e.guestId) + ' (' + e.category + ')';
        if (this.dnrShared()) return { status: 200, json: { ok: true }, dnrWrite: { op: 'add', entry: e, log: lg } };
        const { history, ...e1 } = e; this.sql.exec('INSERT INTO dnr(data) VALUES(?)', JSON.stringify(e1)); const id = this.one('SELECT MAX(id) n FROM dnr').n; this.log(me.username, lg); return ok({ id }); }
      case 'dnrRemove': {
        mgr(); const id = Number(a.id) || 0, e = this.dnrList().find(x => x.id === id); if (!e) throw err(404, 'That entry was not found.');
        const why = DNR.dnrCanRemove(e, { role: me.role, master: !!me.master, hotelId: this.hotelId }); if (why) throw err(403, why);
        if (this.dnrShared()) return { status: 200, json: { ok: true }, dnrWrite: { op: 'remove', id, log: 'do not rent remove ' + (e.last || e.guestId) + (e.hotelName ? ' (added by ' + e.hotelName + ')' : '') } };
        this.sql.exec('DELETE FROM dnr WHERE id=?', id); this.log(me.username, 'do not rent remove ' + id); return ok(); }
      case 'undoCheckIn': { const r = this.getRes(a.id); if (r.status !== 'inhouse') throw err(400, 'This guest is not checked in.'); if (this.one('SELECT 1 x FROM lines WHERE res=? AND code=?', r.id, 'RM')) throw err(400, 'Room charges were already posted, so the check-in cannot be undone. Check the guest out instead.'); r.status = 'reserved'; r.history.push({ at: now(), by: me.username, what: 'Check-in undone' }); this.putRes(r); return ok(); }
      case 'checkOut': {
        const r = this.getRes(a.id); if (r.status !== 'inhouse') throw err(400, 'This guest is not checked in.');
        RW.dayUseOverstay(this, c, me, r); RW.earlyDeparture(this, c, me, a, r); const wkFix = RW.weeklyFix(this, c, me, a, r, r.depart > c.bdate ? (c.bdate > r.arrive ? c.bdate : addDays(r.arrive, 1)) : r.depart, { wk: !!r.wk, sp: !!r.sp }); if (r.earlyFee || r.overstayPosted || wkFix) this.putRes(r);   // fees first, so the balance below includes them
        const bal = this.balance(r.id);
        if (bal !== 0 && !(a.force && boss)) throw err(412, 'The folio balance is ' + (bal / 100).toFixed(2) + '. Post a payment (or a refund) to bring it to zero before checking out.' + (boss ? ' A manager can check out anyway.' : ''));
        r.status = 'out'; r.coAt = now(); r.coBy = me.username; if (r.depart > c.bdate) { r.origDepart = r.depart; r.depart = c.bdate > r.arrive ? c.bdate : addDays(r.arrive, 1); }
        r.history.push({ at: now(), by: me.username, what: 'Checked out, balance ' + (bal / 100).toFixed(2) }); this.rwEarn(r, me, c); RW.afterCheckOut(c, r, me); this.putRes(r); PC.pcCleanup(this, c); this.setCond([r.room], { cond: 'D', dnd: false, due: RW.readyDue(c, this.clock()) }); this.log(me.username, 'check out ' + r.conf); return ok();
      }
      case 'recheck': { const x = recheckIn(this, c, me, a); return { status: 200, json: x }; }   // Check Out & Re-Check In (hotel-recheck.js)
      case 'undoCheckOut': { const r = this.getRes(a.id); if (r.status !== 'out') throw err(400, 'This guest is not checked out.'); if (r.depart < c.bdate) throw err(400, 'This stay ended before today, so it cannot be reopened.'); if (r.depart <= c.bdate) r.depart = addDays(c.bdate, 1); const pr = this.roomProblem(c, r.room, c.bdate, r.depart, r.id); if (pr) throw err(409, pr); r.status = 'inhouse'; r.history.push({ at: now(), by: me.username, what: 'Check-out undone' }); this.rwUndo(r, me, c); this.putRes(r); this.log(me.username, 'undo check out ' + r.conf); return ok(); }
      case 'cancel': { const r = this.getRes(a.id); if (r.status !== 'reserved') throw err(400, 'Only a reservation that is not checked in can be cancelled.'); const fee = this.doCancel(r, me, a.reason, { noFee: !!a.waiveFee && boss }, c); return ok({ cxlNo: r.cxlNo, fee }); }
      case 'reinstate': { const r = this.getRes(a.id); if (!['cancelled', 'noshow'].includes(r.status)) throw err(400, 'This reservation is not cancelled.'); if (r.depart <= c.bdate) throw err(400, 'The stay dates have passed.'); if (r.arrive < c.bdate) r.arrive = c.bdate; r.status = 'reserved'; if (r.room && this.roomProblem(c, r.room, r.arrive, r.depart, r.id)) r.room = ''; if (!r.room && this.availOfType(c, r.type, r.arrive, r.depart, r.id) < 1) throw err(409, 'No ' + r.type + ' rooms are left for those dates.'); r.history.push({ at: now(), by: me.username, what: 'Reinstated' }); this.putRes(r); this.log(me.username, 'reinstated ' + r.conf); return ok(); }
      case 'noShow': { const r = this.getRes(a.id); if (r.status !== 'reserved' || r.arrive > c.bdate) throw err(400, 'Only today\'s arrivals can be marked as a no show.'); r.status = 'noshow'; r.history.push({ at: now(), by: me.username, what: 'No show' }); this.log(me.username, 'no show ' + r.conf); const fee = a.waiveFee && boss ? 0 : RW.noShowFee(this, c, r, me.username); this.putRes(r); return ok({ fee }); }
      case 'lineEdit': { this.lineEdit(a, me, c); return { status: 200, json: { ok: true } }; }
      case 'post': { const out = this.post(a, me, c), res = { status: 200, json: { ok: true, ...out } }, M = c.rules.messages; if (M.chargeMsg && a.kind === 'charge' && !me.internal) { const r = this.getRes(a.res), k = c.codes.find(x => x.code === a.code); if (r.email && k) { const ln = this.one('SELECT amount, descr FROM lines WHERE res=? AND code=? ORDER BY id DESC LIMIT 1', r.id, k.code); res.mails = [RW.guestMail(this, c, r, 'charge', { amount: ln ? ln.amount : 0, what: k.name })]; } } return res; }
      case 'emailPay': { const r = this.getRes(a.id), amt = cents(a.amount); if (!(amt > 0)) throw err(400, 'Type the amount to ask for.'); const to = clip(a.to || r.email, 100).toLowerCase(); if (!/^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/.test(to)) throw err(400, 'Type the guest\'s e-mail address in the reservation first.'); const m = RW.guestMail(this, c, { ...r, email: to }, 'pay', { amount: amt }); r.history.push({ at: now(), by: me.username, what: 'Asked for a payment of ' + usd(amt) + ' by e-mail' }); this.putRes(r); return { status: 200, json: { ok: true, to }, mail: m }; }
      case 'voidLine': { desk(); return ok(RW.voidLine(this, c, me, a)); }
      case 'voidFolio': { desk(); return ok(RW.voidFolio(this, c, me, a)); }
      case 'deleteStay': { desk(); return ok(RW.deleteStay(this, c, me, a)); }   // DELETE on the Payments screen: the stay and its money go for good (owner / manager)
      case 'memberSave': { const m = this.memberSave(a, me, c); return ok({ id: m.id, number: m.number }); }
      case 'memberAdjust': { mgr(); const m = this.memberAdjust(a, me, c); return ok({ points: m.points }); }
      case 'memberLink': { const r = this.getRes(a.res); if (!ACTIVE.includes(r.status)) throw err(400, 'This reservation is ' + r.status + '.'); if (!Number(a.member)) throw err(400, 'Pick a member.'); this.linkMember(r, Number(a.member), me, c); this.putRes(r); return ok({ memberId: r.memberId, memberNo: r.memberNo }); }
      case 'memberUnlink': { const r = this.getRes(a.res); if (!ACTIVE.includes(r.status)) throw err(400, 'This reservation is ' + r.status + '.'); this.linkMember(r, 0, me, c); this.putRes(r); return ok(); }
      case 'companySave': {
        const co = a.id ? this.company(a.id) : {}; if (a.id && !co) throw err(404, 'That company was not found.');
        for (const [k, n] of [['name', 80], ['contact', 80], ['phone', 30], ['email', 100], ['address', 200], ['corpId', 30], ['notes', 500]]) if (k in a) co[k] = clip(a[k], n);
        if ('type' in a) { if (!['company', 'agent'].includes(a.type)) throw err(400, 'Pick company or travel agent.'); co.type = a.type; }
        if (!co.name) throw err(400, 'Type the company\'s name.');
        if ('directBill' in a || 'limit' in a || 'rate' in a || 'inactive' in a) { if (('directBill' in a && !!a.directBill !== !!co.directBill || 'limit' in a && (Number(a.limit) || 0) !== (co.limit || 0)) && !boss) throw err(403, 'Only the owner or a manager can change a direct-bill account.'); co.directBill = !!a.directBill; co.limit = Math.max(0, cents(a.limit || 0)); co.rate = Math.max(0, cents(a.rate || 0)); co.inactive = !!a.inactive; }
        if (['terms', 'pays', 'taxExempt', 'exemptCert'].some(k => k in a)) { if (!boss) throw err(403, 'Only the owner or a manager can change a company\'s terms, billing rule or tax exemption.'); if ('terms' in a) co.terms = a.terms === '' || a.terms == null ? '' : Math.max(0, Math.min(365, Math.round(Number(a.terms)) || 0)); if ('pays' in a) { if (!['', 'all', 'room', 'roomMisc'].includes(a.pays)) throw err(400, 'Pick what the company pays.'); co.pays = a.pays; } if ('taxExempt' in a) co.taxExempt = !!a.taxExempt; if ('exemptCert' in a) co.exemptCert = clip(a.exemptCert, 40); if (co.taxExempt && !co.exemptCert) throw err(400, 'A tax-exempt company needs its certificate number.'); }
        const { id, ...data } = co; if (a.id) this.sql.exec('UPDATE companies SET data=? WHERE id=?', JSON.stringify(data), a.id); else this.sql.exec('INSERT INTO companies(data) VALUES(?)', JSON.stringify(data));
        return ok({ id: a.id || this.one('SELECT MAX(id) n FROM companies').n });
      }
      case 'arPay': {   // a company pays its account
        const co = this.company(a.company), k = c.codes.find(x => x.code === a.code); if (!co) throw err(404, 'That company was not found.'); if (!k || !['CASH', 'CRED'].includes(k.type) || ['GR', 'PO'].includes(k.code)) throw err(400, 'Pick how they paid.');
        const amt = cents(a.amount); if (!(amt > 0)) throw err(400, 'Type an amount above zero.'); if (c.requireShift && !boss && !this.openShift(me)) throw err(400, 'Open your cashier shift first (the Shift button at the top).'); const appr = RW.companyPayRule(this, c, me, a);
        this.sql.exec('INSERT INTO ar(company,res,bdate,at,kind,descr,amount,user) VALUES(?,?,?,?,?,?,?,?)', co.id, 0, c.bdate, now(), 'payment', k.code + ' ' + k.name + (a.comment ? ' · ' + clip(a.comment, 120) : '') + (appr ? ' · approved by ' + appr : ''), -amt, me.username); this.log(me.username, 'company payment ' + co.name + ' ' + amt); return ok({ balance: this.arBalance(co.id) });
      }
      case 'groupSave': {
        const g = a.id ? this.group(a.id) : { status: 'active', created: now() }; if (a.id && !g) throw err(404, 'That group was not found.');
        for (const [k, n] of [['name', 80], ['contact', 80], ['phone', 30], ['email', 100], ['notes', 500]]) if (k in a) g[k] = clip(a[k], n);
        if (!g.name) throw err(400, 'Type the group\'s name.'); if ('arrive' in a) g.arrive = a.arrive; if ('depart' in a) g.depart = a.depart; if (!isDate(g.arrive) || !isDate(g.depart) || g.depart <= g.arrive) throw err(400, 'Check the group\'s dates.');
        const days = a.cutoffDays === '' || a.cutoffDays == null ? null : Number(a.cutoffDays);
        if ('cutoff' in a) { if (a.cutoff && !isDate(a.cutoff)) throw err(400, 'Check the cut-off date.'); if (a.cutoff && days != null) throw err(400, 'Use a fixed cut-off date or a rolling number of days, not both.'); g.cutoff = a.cutoff || ''; if (a.cutoff && !('cutoffDays' in a)) delete g.cutoffDays; }
        if ('cutoffDays' in a) { if (days == null) delete g.cutoffDays; else { if (!Number.isInteger(days) || days < 0 || days > 365) throw err(400, 'The rolling cut-off must be a whole number of days from 0 to 365.'); g.cutoffDays = days; g.cutoff = ''; } }
        if ('recur' in a) g.recur = this.cleanRecur(a.recur || [], c, { from: g.arrive, to: g.depart });
        if ('companyId' in a) g.companyId = this.company(a.companyId) ? Number(a.companyId) : 0; if ('status' in a) g.status = a.status === 'cancelled' ? 'cancelled' : 'active';
        const num = (o, money) => { const out = {}; for (const t of c.types) { const v = o && o[t.code]; if (v !== '' && v != null && Number(v) > 0) out[t.code] = money ? cents(v) : Math.min(500, Math.round(Number(v))); } return out; };
        if ('blocks' in a) g.blocks = num(a.blocks, false); if ('rates' in a) g.rates = num(a.rates, true);
        if (g.status !== 'cancelled') { const act = this.activeRes(), blks = this.blocks(), others = this.groups().filter(x => x.id !== g.id);   // a block cannot hold more rooms than the hotel has free
          for (const [type, n] of Object.entries(g.blocks || {})) { const rooms = c.rooms.filter(r => r.type === type).map(r => r.no); for (let d = g.arrive > c.bdate ? g.arrive : c.bdate; d < g.depart; d = addDays(d, 1)) { const mine = act.filter(r => r.groupId === g.id && r.type === type && r.arrive <= d && d < r.depart).length, sold = act.filter(r => r.groupId !== g.id && r.type === type && r.arrive <= d && d < r.depart).length, ooo = rooms.filter(no => blks.some(b => b.room === no && b.start <= d && d <= b.end)).length; if (Math.max(n, mine) + sold + ooo + this.groupHold(c, type, d, g.id, act, others) > rooms.length && !a.oversell) throw err(409, 'There are not ' + n + ' ' + type + ' rooms free on ' + d + '. Lower the block.'); } } }
        if (queueWanted(this, c)) { const was = a.id ? this.group(a.id) : null; for (const x of [was, g]) if (x) for (const type of Object.keys(x.blocks || {})) if (mixedType(c, type) && x.depart > c.bdate) touchAri(this, c, type, x.arrive > c.bdate ? x.arrive : c.bdate, x.depart); }
        const { id, ...data } = g; if (a.id) this.sql.exec('UPDATE grps SET data=? WHERE id=?', JSON.stringify(data), a.id); else this.sql.exec('INSERT INTO grps(data) VALUES(?)', JSON.stringify(data));
        return ok({ id: a.id || this.one('SELECT MAX(id) n FROM grps').n });
      }
      case 'shiftOpen': { if (this.openShift(me)) throw err(400, 'Your shift is already open.'); const pc = RW.shiftOpenCash(c, a), cash = Math.max(0, pc != null ? pc : cents(a.cash || 0)); this.sql.exec('INSERT INTO shifts(user,open_at,close_at,data) VALUES(?,?,NULL,?)', me.username, now(), JSON.stringify({ openCash: cash, bdate: c.bdate })); this.log(me.username, 'opened shift'); return ok(); }
      case 'shiftPeek': { const sh = this.openShift(me); if (!sh) throw err(400, 'You have no open shift.'); return ok({ shift: sh, ...this.shiftTotals(c, sh) }); }
      case 'shiftClose': { const sh = this.openShift(me); if (!sh) throw err(400, 'You have no open shift.'); const counted = cents(a.counted || 0), t = this.shiftTotals(c, sh), data = { openCash: sh.openCash, bdate: sh.bdate, counted, ...t, overShort: counted - t.expected, note: clip(a.note, 300) }; const ap = RW.tillCheck(this, c, me, a, data.overShort); if (ap) { data.varianceBy = ap.by; data.varianceWhy = ap.why; } this.sql.exec('UPDATE shifts SET close_at=?, data=? WHERE id=?', now(), JSON.stringify(data), sh.id); this.log(me.username, 'closed shift, over/short ' + data.overShort); return ok({ summary: { user: sh.user, openAt: sh.openAt, closeAt: now(), ...data } }); }
      case 'emailConf': case 'emailFolio': {   // the website sends the e-mail (hotel.js); here we only write it
        const r = this.getRes(a.id); const to = clip(a.to || r.email, 100).toLowerCase(); if (!/^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/.test(to)) throw err(400, 'Type the guest\'s e-mail address in the reservation first.');
        const m = v => (v / 100).toFixed(2), tname = (c.types.find(t => t.code === r.type) || {}).name || r.type, foot = '\n' + c.name + (c.address ? '\n' + c.address : '') + (cityLine(c) ? '\n' + cityLine(c) : '') + (c.phone ? '\n' + c.phone : '') + '\n';
        let subject, text; const info = RW.mailInfo(c, r), priv = c.rules.messages.privacyContact ? 'Privacy questions: ' + c.rules.messages.privacyContact + '\n' : '';
        if (b.op === 'emailConf' && r.status !== 'cancelled' && c.rules.messages.tplConfirm) { const gm = RW.guestMail(this, c, { ...r, email: to }, 'confirm'); { const pl = PC.pcLine(this, c, r); if (gm && pl) gm.text += pl; } r.history.push({ at: now(), by: me.username, what: 'E-mailed confirmation to ' + to }); r.history = r.history.slice(-60); this.putRes(r); return { status: 200, json: { ok: true, to }, mail: gm }; }
        if (b.op === 'emailConf') { const cx = r.status === 'cancelled'; subject = (cx ? 'Cancellation' : 'Reservation confirmation') + ' ' + (cx ? r.cxlNo : r.conf) + ' · ' + c.name;
          text = 'Dear ' + (r.first ? r.first + ' ' : '') + r.last + ',\n\n' + (cx ? 'Your reservation at ' + c.name + ' has been cancelled.\n\nCancellation number: ' + r.cxlNo + '\nOriginal confirmation number: ' + r.conf + '\nDates: ' + r.arrive + ' to ' + r.depart + '\n'
            : this.confLetter(c, r, tname) + (policyLines(c).length ? '\n\nHotel Policies:\n' + policyLines(c).join('\n') : '') + (info ? '\n\n' + info : '') + '\n') + foot + priv; }
        else { const lines = cleanFolioLines(this.rows('SELECT * FROM lines WHERE res=? ORDER BY id', r.id)), pad = (x, n) => String(x).padEnd(n).slice(0, n); subject = 'Your folio · ' + c.name + ' · ' + r.conf;
          text = 'Dear ' + (r.first ? r.first + ' ' : '') + r.last + ',\n\nHere is your folio for room ' + (r.room || '') + ', ' + r.arrive + ' to ' + r.depart + ' (confirmation ' + r.conf + ').\n\n' + lines.map(l => pad(l.bdate, 12) + pad(l.descr, 28) + m(l.amount).padStart(10)).join('\n') + '\n' + pad('', 12) + pad('Balance', 28) + m(this.balance(r.id)).padStart(10) + '\n\n' + (RW.billFooter(c) ? RW.billFooter(c) + '\n\n' : '') + 'Thank you for staying with us.\n' + foot + priv; }
        if (b.op === 'emailConf') { const pl = PC.pcLine(this, c, r); if (pl) text += pl; }
        r.history.push({ at: now(), by: me.username, what: (b.op === 'emailConf' ? 'E-mailed confirmation to ' : 'E-mailed folio to ') + to }); r.history = r.history.slice(-60); this.putRes(r);
        return { status: 200, json: { ok: true, to }, mail: { to, subject, text, fromName: c.name } };
      }
      case 'history': return ok({ history: this.getRes(a.id).history || [] });
      case 'blockAdd': { this.addBlock(c, a.room, a.start, a.end, a.reason, me); return ok(); }
      case 'blockAddMany': {
        const rooms = [...new Set(Array.isArray(a.rooms) ? a.rooms.map(x => String(x)) : [])]; if (!rooms.length) throw err(400, 'Pick at least one room.'); if (rooms.length > 300) throw err(400, 'Too many rooms at once.');
        const bad = rooms.filter(no => !c.rooms.some(r => r.no === no)); if (bad.length) throw err(400, 'Room not found: ' + bad.join(', ') + '.'); if (!isDate(a.start) || !isDate(a.end) || a.end < a.start) throw err(400, 'Check the dates.');
        const act = this.activeRes(), busy = rooms.filter(no => act.some(r => r.room === no && r.arrive <= a.end && a.start < r.depart));
        if (busy.length) return { status: 409, json: { error: 'These rooms have a guest or reservation in those dates, so nothing was blocked: ' + busy.join(', ') + '. Move the guests first.', rooms: busy } };
        for (const no of rooms) { this.sql.exec('INSERT INTO blocks(room,start,end,reason) VALUES(?,?,?,?)', no, a.start, a.end, clip(a.reason, 120)); this.touchRoom(c, no, a.start, a.end); } this.log(me.username, 'out of order ' + rooms.length + ' rooms'); return ok({ added: rooms.length });
      }
      case 'recurAdd': {
        const r = this.getRes(a.id); if (!ACTIVE.includes(r.status)) throw err(400, 'This reservation is ' + r.status + '.'); if ((r.recur || []).length >= 10) throw err(400, 'At most 10 recurring charges.');
        r.recur = (r.recur || []).concat(this.cleanRecur([{ code: a.code, amount: a.amount, comment: a.comment, from: a.from, to: a.to }], c, { from: r.arrive, to: r.depart }));
        r.history.push({ at: now(), by: me.username, what: 'Recurring charge added: ' + r.recur.at(-1).code + ' ' + (r.recur.at(-1).amount / 100).toFixed(2) }); this.putRes(r); return ok({ recur: r.recur });
      }
      case 'recurRemove': {
        const r = this.getRes(a.id), i = Number(a.index); if (!Number.isInteger(i) || !(r.recur || [])[i]) throw err(404, 'That recurring charge was not found.'); const x = r.recur.splice(i, 1)[0];
        r.history.push({ at: now(), by: me.username, what: 'Recurring charge removed: ' + x.code + ' ' + (x.amount / 100).toFixed(2) }); this.putRes(r); return ok({ recur: r.recur });
      }
      case 'optimize': {
        const date = isDate(a.date) ? a.date : c.bdate, plan = this.optimizePlan(c, date); let assigned = 0;
        if (a.apply) for (const x of plan) if (x.room) { const r = this.getRes(x.id); if (r.status !== 'reserved' || r.room) continue; r.room = x.room; r.history.push({ at: now(), by: me.username, what: 'Room assigned by optimizer' }); r.history = r.history.slice(-60); this.putRes(r); assigned++; }
        if (a.apply) this.log(me.username, 'optimizer assigned ' + assigned + ' rooms for ' + date);
        return ok({ date, plan, assigned });
      }
      case 'groupImport': {
        const g = this.group(a.id); if (!g) throw err(404, 'That group was not found.'); if (g.status === 'cancelled') throw err(400, 'That group is cancelled.');
        const rows = Array.isArray(a.rows) ? a.rows : []; if (!rows.length) throw err(400, 'There are no lines to import.'); if (rows.length > 200) throw err(400, 'At most 200 lines at a time.');
        const fix = d => { const s = String(d || '').trim(), m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); return m ? m[3] + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0') : s; };
        const firstType = (c.types.find(t => (g.blocks || {})[t.code]) || c.types[0]).code, problems = []; let created = 0; const ids = [];
        rows.forEach((row, i) => {
          const line = Number(row && row.line) || i + 1, name = row ? (clip(row.last, 60) + (row.first ? ', ' + clip(row.first, 60) : '')) : '';
          try {
            if (!row || !clip(row.last, 60)) throw err(400, 'Type the guest\'s last name.');
            const type = clip(row.type, 8).toUpperCase() || firstType; if (!c.types.some(t => t.code === type)) throw err(400, 'Unknown room type ' + type + '.');
            const arrive = row.arrive ? fix(row.arrive) : (g.arrive > c.bdate ? g.arrive : c.bdate), depart = row.depart ? fix(row.depart) : g.depart; if (!isDate(arrive) || !isDate(depart)) throw err(400, 'Check the dates.');
            const r = this.resSave({ last: row.last, first: row.first || '', type, arrive, depart, adults: row.adults || 1, phone: row.phone || '', email: row.email || '', groupId: g.id, source: 'Phone', guarantee: 'Credit card' }, me, c);
            created++; ids.push(r.id);
          } catch (e) { if (!e.code) throw e; problems.push({ line, name, error: e.message }); }
        });
        this.log(me.username, 'group import ' + g.name + ': ' + created + ' created, ' + problems.length + ' problems'); return ok({ created, problems, ids });
      }
      case 'blockRemove': { const bk = this.one('SELECT * FROM blocks WHERE id=?', Number(a.id) || 0); if (bk) { this.log(me.username, 'out of order removed ' + bk.room + ' ' + bk.start + ' to ' + bk.end); this.note('changes', 'Room block', 'blocks', 'Room ' + bk.room + ' block removed (' + bk.start + ' to ' + bk.end + ') by ' + clip(me.username, 30)); } this.sql.exec('DELETE FROM blocks WHERE id=?', Number(a.id) || 0); if (bk) this.touchRoom(c, bk.room, bk.start, bk.end); return ok(); }
      case 'rulesSave': { stp(); const n = RU.savePage(this, c, me, clip(a.page, 20), a.values); RW.afterRules(this, c, clip(a.page, 20)); SELL.afterConfig(this, c); return ok({ changed: n, rules: this.cfg().rules }); }
      case 'pinSet': { RU.pinSet(this, me, a.pin); return ok(); }
      case 'permsSave': {   // Setup > Logins: what one login may do (owner / master only)
        if (!(me.role === 'owner' || me.master)) throw err(403, 'Only the owner can change what a login may do.');
        const em = String(a.email || '').trim().toLowerCase(); if (!em || em.length > 120) throw err(400, 'Pick the login first.');
        const role = String(a.role || ''); if (['owner', 'hk', 'hks'].includes(role)) throw err(400, 'This login cannot be given these switches.');
        const d = permDefaults(role), n = {}; for (const k of PERM_KEYS) if (a.can && k in a.can && !!a.can[k] !== d[k]) n[k] = !!a.can[k];
        const all = this.kv('perms', {}); if (Object.keys(n).length) all[em] = n; else delete all[em]; this.setKv('perms', all);
        this.log(me.username, 'changed what ' + em + ' may do: ' + (PERM_KEYS.map(k => k + ' ' + (k in n ? (n[k] ? 'on' : 'off') : 'as role')).join(', ')));
        return ok({ perms: all });
      }
      case 'pinReset': { stp(); RU.pinReset(this, me, a.email); return ok({ pins: RU.pinList(this) }); }
      // Owner only (Dec 8 2026, One life): undo a night audit that closed a day too early (the business date is ahead of the hotel's own date).
      // Takes back exactly what that audit did: its room/tax/extra/no-show charges, stays it extended, no-shows and day-use check-outs it made;
      // work done since then on the too-early date moves back to the reopened date. Tonight's audit then posts the night once, as normal.
      case 'auditUndo': {
        if (me.role !== 'owner') throw err(403, 'Only the owner can undo a night audit.'); if (a.date !== c.bdate) throw err(409, 'The business date changed. Reload and try again.');
        const today = this.localDay(this.clock()); if (c.bdate <= today) throw err(409, 'The business date (' + c.bdate + ') is not ahead of the hotel\'s date (' + today + '), so there is no early audit to undo.');
        const d = addDays(c.bdate, -1), row = this.one('SELECT data FROM audits WHERE bdate=?', d); if (!row) throw err(404, 'No night audit found for ' + d + '.');
        const at = JSON.parse(row.data).at || (this.one('SELECT at FROM auditpack WHERE bdate=?', d) || {}).at; if (!at) throw err(409, 'Cannot tell when the audit for ' + d + ' ran.');
        const mine = h => h && h.by === 'night audit' && h.at >= at - 120000 && h.at <= at + 5000, out = { date: d, lines: 0, amount: 0, extended: [], noShows: [], dayUse: [], weekly: [], moved: 0 };
        const del = this.one("SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM lines WHERE bdate=? AND user='night audit' AND at>=? AND at<=?", d, at - 120000, at + 5000); out.lines = del.n; out.amount = del.s;
        this.sql.exec("DELETE FROM lines WHERE bdate=? AND user='night audit' AND at>=? AND at<=?", d, at - 120000, at + 5000);
        for (const x of this.rows('SELECT data FROM res')) { const r = JSON.parse(x.data); const hs = (r.history || []).filter(mine); if (!hs.length) continue;
          for (const h of hs.slice().reverse()) { const w = String(h.what || '');
            if (/^Weekly stay extended to /.test(w)) { const old = addDays(d, 1); for (const k of Object.keys(r.rates || {})) if (k >= old) delete r.rates[k]; r.depart = old; out.weekly.push(r.room + ' ' + r.last); }
            else if (w === 'Not checked out: stay extended to ' + addDays(d, 1)) { r.depart = d; out.extended.push(r.room + ' ' + r.last); }
            else if (w === 'No show') { r.status = 'reserved'; out.noShows.push(r.last + ', ' + r.first); }
            else if (w === 'Day use ended') { r.status = 'inhouse'; delete r.coAt; delete r.coBy; out.dayUse.push(r.room + ' ' + r.last); }
            else if (/^Weekly guest due out/.test(w)) delete r.wkDue; }
          r.history = r.history.filter(h => !mine(h)); r.history.push({ at: now(), by: me.username, what: 'Night audit for ' + d + ' undone (it ran too early)' }); this.putRes(r); }
        out.moved = this.one('SELECT COUNT(*) n FROM lines WHERE bdate>?', d).n;
        for (const t of ['lines', 'ar', 'hklog', 'setlog']) this.sql.exec('UPDATE ' + t + ' SET bdate=? WHERE bdate>?', d, d);
        this.sql.exec('UPDATE work_orders SET created_bdate=? WHERE created_bdate>?', d, d);
        this.sql.exec('DELETE FROM audits WHERE bdate=?', d); this.sql.exec('DELETE FROM auditpack WHERE bdate=?', d);
        c.bdate = d; this.setKv('config', c);
        this.log(me.username, 'undid the night audit for ' + d + ': ' + out.lines + ' charges taken back (' + (out.amount / 100).toFixed(2) + '), ' + out.extended.length + ' stays shortened, ' + out.noShows.length + ' no-shows put back, ' + out.moved + ' later postings moved to ' + d);
        this.note('alerts', 'Night audit', '', 'The night audit for ' + d + ' was undone by ' + me.username + ' (it ran a day early). The business date is ' + d + ' again.');
        return { status: 200, json: { ok: true, undo: out } }; }
      case 'nightAudit': {
        aud(); if (a.date !== c.bdate) throw err(409, 'The business date changed. Reload and try again.');
        // Owner, Dec 8 2026 (One life): staff ran the audit by hand after the 6:00 automatic audit had already closed the night, so a day closed twice.
        // The day that has not happened yet cannot be closed: business date ahead of the hotel's own date, or equal to it before noon (that night is still to come).
        if (this.auditClockCheck !== false) { const t = RU.localParts(this.hotelTz, this.clock()); if (c.bdate > t.date || (c.bdate === t.date && t.time < '12:00')) {
          throw err(409, 'The night audit for ' + addDays(c.bdate, -1) + ' is already done (Reports \u2192 Night audit history shows when). The business date is now ' + c.bdate + (c.bdate === t.date ? ', today' : '') + '. Run the next audit tonight, after the day is over.'); } }
        const bl = RW.auditBlockers(this, c); let ov = null;
        if (bl.length) { const g = RW.guard(this, c, me, a, 'audit', 'The night audit found problems:\n' + bl.map(b => '- ' + b.label + ': ' + b.items.slice(0, 8).join(', ') + (b.items.length > 8 ? ' and ' + (b.items.length - 8) + ' more' : '')).join('\n') + '\n\nA manager can run it anyway.', { mgr: true, reason: true, extra: { blockers: bl } }); ov = { by: g.by, why: g.why }; }
        const au = this.nightAudit(me, c, { override: ov }); this.setKv('auditHeld', null);
        let mails = []; try { mails = NM.mails(this, this.cfg(), au.date); } catch (e) { /* the report e-mail must never stop the audit */ }
        return { status: 200, json: { ok: true, audit: au, reportMailed: mails.length }, mails }; }
      case 'auditMailSend': {   // Night Audit History: send the report of an audited date again (to the saved addresses or the one typed)
        if (!['owner', 'manager', 'night'].includes(me.role) && !me.master) throw err(403, 'Only the owner, a manager or the night auditor can send the night audit report.');
        const d = String(a.date || ''); if (!this.one('SELECT 1 x FROM audits WHERE bdate=?', d)) throw err(404, 'There is no night audit for that date.');
        const to = a.to ? NM.cleanList(a.to) : ''; const mails = NM.mails(this, c, d, to); if (!mails.length) throw err(400, 'Type an e-mail address (or save one for the nightly report).');
        return { status: 200, json: { ok: true, sent: mails.length }, mails }; }
      case 'auditMailPreview': { if (!['owner', 'manager', 'night'].includes(me.role) && !me.master) throw err(403, 'Not allowed.'); return ok({ html: NM.build(this, c, String(a.date || '')).html }); }
      case 'bdateCatchUp': { if (me.role !== 'owner' && !me.master) throw err(403, 'Only the owner can move the business date.'); return ok(this.bdateCatchUp(me, c, a)); }
      case 'postMissedNights': { if (me.role !== 'owner' && !me.master) throw err(403, 'Only the owner can post missed nights.'); return ok(this.postMissedNights(me, c, a)); }
      case 'roomSell': {   // where a room may be sold: { nos, places: ['ota','web','walkin'] } or one place with { nos, add } / { nos, remove }. `sell` = the older words.
        stp(); const nos = (Array.isArray(a.nos) ? a.nos : [a.nos]).map(x => clip(x, 8)).filter(Boolean);
        const OLD = { both: PLACES, ota: ['ota'], walkin: ['walkin'] }, one = a.add || a.remove, set = Array.isArray(a.places) ? a.places : OLD[a.sell];
        if (one ? !PLACES.includes(one) : !set || set.some(p => !PLACES.includes(p))) throw err(400, 'Pick OTA, Hotel website or Walk-in.');
        if (!nos.length) throw err(400, 'Pick at least one room.');
        const missing = nos.find(no => !c.rooms.some(r => r.no === no)); if (missing) throw err(404, 'Room ' + missing + ' is not in this hotel.');
        const next = new Map(c.rooms.filter(r => nos.includes(r.no)).map(r => [r.no, a.add ? [...placesOf(r), a.add] : a.remove ? placesOf(r).filter(p => p !== a.remove) : set]));
        const none = [...next].find(([, l]) => !l.length); if (none) throw err(400, 'Room ' + none[0] + ' must stay open to at least one of OTA, Hotel website or Walk-in.');
        const types = new Set(); let changed = 0;
        for (const r of c.rooms) { if (!next.has(r.no)) continue; const key = sellKey(next.get(r.no)); if (key === sellKey(placesOf(r))) continue; const old = sellWords(r); if (key) r.sell = key; else delete r.sell; RU.setLog(this, me, 'Online sales', 'Room ' + r.no + ': where it is sold', old, sellWords(r)); types.add(r.type); changed++; }
        if (changed) { this.setKv('config', c); this.log(me.username, 'where rooms are sold changed: ' + nos.join(', ')); if (queueWanted(this, c)) for (const t of types) touchAri(this, c, t, c.bdate, addDays(c.bdate, 541)); }
        return ok({ changed });
      }
      case 'configSave': {
        stp(); const n = a.config || {}, before = JSON.parse(JSON.stringify(c));
        for (const [k, len] of [['name', 80], ['address', 200], ['phone', 40], ['checkoutTime', 10], ['checkinTime', 10], ['regText', 4000], ['gm', 60], ['city', 60], ['state', 30], ['zip', 15], ['resPhone', 40], ['fax', 40], ['taxId', 30]]) if (k in n) c[k] = clip(n[k], len);
        if (Array.isArray(n.types)) { c.types = n.types.map(t => ({ code: clip(t.code, 8).toUpperCase(), name: clip(t.name, 60), rate: cents(t.rate), weekly: 'weekly' in t ? (t.weekly === '' || t.weekly == null ? 0 : Math.max(0, cents(t.weekly))) : ((c.types.find(x => x.code === clip(t.code, 8).toUpperCase()) || {}).weekly || 0), ...(((m) => m > 0 ? { mid: m } : {})('mid' in t ? (t.mid === '' || t.mid == null ? 0 : Math.max(0, cents(t.mid))) : ((c.types.find(x => x.code === clip(t.code, 8).toUpperCase()) || {}).mid || 0))) })).filter(t => t.code); if (!c.types.length) throw err(400, 'Keep at least one room type.'); }
        if ('weeklyAutoOn' in n) c.weeklyAutoOn = !!n.weeklyAutoOn;   // owner, Dec 16 2026: OFF unless ticked (the old 'weeklyAuto' key, on by default, is ignored)
        if ('weeklyNights' in n) { const w = Math.round(Number(n.weeklyNights)); if (!(w >= 2 && w <= 365)) throw err(400, 'The weekly price starts at a stay of 2 to 365 nights.'); c.weeklyNights = w; }
        if ('midNights' in n) { const m = n.midNights === '' || n.midNights == null ? 0 : Math.round(Number(n.midNights)); if (!(m === 0 || (m >= 2 && m <= 364))) throw err(400, 'The short-stay price starts at a stay of 2 to 364 nights (type 0 to not use it).'); c.midNights = m; }
        if ('auditMail' in n) c.auditMail = NM.cleanList(n.auditMail);   // who gets the night audit report e-mail (up to 5)
        if ('payFeePct' in n) { const p = n.payFeePct === '' || n.payFeePct == null ? 0 : Math.round(Number(n.payFeePct) * 100) / 100; if (!(p >= 0 && p <= 10)) throw err(400, 'The card fee on payments is 0 to 10 percent (for example 3). Type 0 to not use it.'); c.payFeePct = p; }
        if ('cardPct' in n) { const p = n.cardPct === '' || n.cardPct == null ? 0 : Math.round(Number(n.cardPct) * 100) / 100; if (!(p >= 0 && p <= 10)) throw err(400, 'The card price adds 0 to 10 percent (for example 4). Type 0 to not use it.'); c.cardPct = p; }
        if (c.midNights > 0 && c.types.some(t => t.weekly > 0) && c.midNights >= (c.weeklyNights || 7)) throw err(400, 'The short-stay price must start at fewer nights than the weekly price (' + (c.weeklyNights || 7) + ' nights). Change one of the two.');
        const oldSched = c.cleanSchedules.slice();
        if (Array.isArray(n.cleanSchedules)) {
          if (!n.cleanSchedules.length) throw err(400, 'Keep at least one cleaning schedule.'); if (n.cleanSchedules.length > 20) throw err(400, 'At most 20 cleaning schedules.');
          const ids = new Set(); const names = new Set(); let k = 1;
          c.cleanSchedules = n.cleanSchedules.map(x => {
            const name = clip(x.name, 40); if (!name) throw err(400, 'Give each cleaning schedule a name.'); if (names.has(name.toLowerCase())) throw err(400, 'Two cleaning schedules are called "' + name + '". Change one name.'); names.add(name.toLowerCase());
            const days = Array.isArray(x.days) ? x.days.map(d => String(d).toUpperCase()) : []; if (days.length < 1 || days.length > 14 || days.some(d => !['F', 'L', 'N'].includes(d))) throw err(400, 'Check the days of "' + name + '": each day is Full, Light or None, up to 14 days.');
            let id = /^[A-Za-z0-9_-]{1,20}$/.test(String(x.id || '')) ? String(x.id) : ''; if (!id || ids.has(id)) { do id = 'S' + k++; while (ids.has(id) || oldSched.some(o => o.id === id)); } ids.add(id); return { id, name, days };
          });
        }
        if (Array.isArray(n.woReasons)) { const seen = new Set(); c.woReasons = n.woReasons.map(x => ({ name: clip(x.name, 40), active: x.active !== false })).filter(x => x.name && !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase())).slice(0, 60); }
        if (n.typeCodes && Array.isArray(n.types)) this.renameTypes(c, before, n.typeCodes);
        const moved = Array.isArray(n.rooms) ? this.renumberRooms(c, n.rooms) : new Map();   // old number -> new number
        if (Array.isArray(n.rooms)) { const seen = new Set(); c.rooms = n.rooms.map(r => { const old = c.rooms.find(x => x.no === (moved.size && clip(r.was, 8)) || !(moved.size && r.was) && x.no === clip(r.no, 8)) || {}, fl = k => k in r ? !!r[k] : !!old[k]; return { no: clip(r.no, 8), type: clip(r.type, 8).toUpperCase(), floor: clip(r.floor, 4), nosmoke: fl('nosmoke'), accessible: fl('accessible'), rentLast: fl('rentLast'), sched: 'sched' in r ? clip(r.sched, 20) : (old.sched || ''), connects: 'connects' in r ? clip(r.connects, 8) : (moved.get(old.connects) || old.connects || ''), ...(sellKey(placesOf('sell' in r ? r : old)) ? { sell: sellKey(placesOf('sell' in r ? r : old)) } : {}) }; }).filter(r => r.no && !seen.has(r.no) && seen.add(r.no)); for (const r of c.rooms) if (!c.types.some(t => t.code === r.type)) throw err(400, 'Room ' + r.no + ' has an unknown room type (' + r.type + ').'); for (const r of this.activeRes()) if (r.room && !seen.has(r.room)) throw err(409, 'Room ' + r.room + ' has a guest or reservation, so it cannot be removed.');
          for (const r of c.rooms) if (r.connects) { const o = c.rooms.find(x => x.no === r.connects); if (!o || o.no === r.no) throw err(400, 'Room ' + r.no + ' connects to room ' + r.connects + ', which is not a different room in this hotel.'); if (!o.connects) o.connects = r.no; else if (o.connects !== r.no) throw err(400, 'Room ' + o.no + ' already connects to room ' + o.connects + ', so it cannot connect to room ' + r.no + ' too.'); } }
        for (const r of c.rooms) { if (!r.sched) r.sched = c.cleanSchedules[0].id; if (!c.cleanSchedules.some(x => x.id === r.sched)) { const o = oldSched.find(x => x.id === r.sched); const used = c.rooms.filter(x => x.sched === r.sched).map(x => x.no); throw err(400, o ? 'The cleaning schedule "' + o.name + '" is still used by room' + (used.length === 1 ? ' ' : 's ') + used.join(', ') + '. Change those rooms to another schedule first.' : 'Room ' + r.no + ' has an unknown cleaning schedule.'); } }
        if (Array.isArray(n.taxes)) { const js = c.rules.taxrules.jurisdictions.map(j => j.name), oldT = c.taxes || [];
          c.taxes = n.taxes.map(t => { const code = clip(t.code, 6).toUpperCase(), jur = 'jur' in t ? clip(t.jur, 40) : ((oldT.find(x => x.code === code) || {}).jur || ''); if (jur && !js.includes(jur)) throw err(400, 'The tax authority "' + jur + '" is not in the list (Setup > Tax Exemptions).'); return { code, name: clip(t.name, 60), pct: Math.max(0, Math.min(50, Number(t.pct) || 0)), ...(jur ? { jur } : {}) }; }).filter(t => t.code); }
        if (Array.isArray(n.codes)) { c.codes = n.codes.map(k => ({ code: clip(k.code, 8).toUpperCase(), name: clip(k.name, 60), type: clip(k.type, 8).toUpperCase(), tax: noTaxCharge(k) ? [] : (k.tax || []).filter(x => c.taxes.some(t => t.code === x)), ...(('gl' in k ? clip(k.gl, 20) : ((c.codes.find(x => x.code === clip(k.code, 8).toUpperCase()) || {}).gl || '')) ? { gl: 'gl' in k ? clip(k.gl, 20) : (c.codes.find(x => x.code === clip(k.code, 8).toUpperCase()) || {}).gl } : {}) })).filter(k => k.code); for (const k of c.codes) if (!CODE_TYPES.includes(k.type)) throw err(400, 'The posting code ' + k.code + ' has an unknown type (' + k.type + ').'); if (!c.codes.some(k => k.code === 'RM')) throw err(400, 'Keep the RM (Room Charge) code. The night audit needs it.'); }
        if (Array.isArray(n.packages)) c.packages = n.packages.map(k => ({ code: clip(k.code, 8).toUpperCase(), name: clip(k.name, 60), price: Math.max(0, cents(k.price || 0)), charge: clip(k.charge, 8).toUpperCase() || 'MS' })).filter(k => k.code).slice(0, 50);
        if (Array.isArray(n.rateRules)) { c.rateRules = n.rateRules.map(k => ({ name: clip(k.name, 40), from: k.from, to: k.to, days: (k.days || []).map(Number).filter(x => x >= 0 && x <= 6), type: clip(k.type, 8).toUpperCase() || '*', rate: cents(k.rate) })).slice(0, 300); for (const k of c.rateRules) { if (!isDate(k.from) || !isDate(k.to) || k.to < k.from) throw err(400, 'Check the dates on the rate line "' + k.name + '".'); if (k.type !== '*' && !c.types.some(t => t.code === k.type)) throw err(400, 'The rate line "' + k.name + '" has an unknown room type (' + k.type + ').'); if (!(k.rate >= 0)) throw err(400, 'Check the rate on the line "' + k.name + '".'); } }
        if ('policies' in n) c.policies = this.cleanPolicies(n.policies);
        for (const r of c.rooms) if (!c.types.some(t => t.code === r.type)) throw err(400, 'Room type ' + r.type + ' is still used by room ' + r.no + '. Move or remove those rooms first.');
        if ('requireShift' in n) c.requireShift = !!n.requireShift;
        if ('quickLinks' in n) { if (n.quickLinks == null || (Array.isArray(n.quickLinks) && !n.quickLinks.length)) delete c.quickLinks; else { if (!Array.isArray(n.quickLinks)) throw err(400, 'The quick links must be a list.'); const keys = [...new Set(n.quickLinks.map(x => clip(x, 30)).filter(x => /^[a-z0-9_]+$/i.test(x)))]; if (keys.length > 14) throw err(400, 'At most 14 quick links.'); c.quickLinks = keys; } }
        if (Array.isArray(n.housekeepers)) c.housekeepers = n.housekeepers.map(x => clip(x, 40)).filter(Boolean).slice(0, 40);
        if ('rewards' in n) c.rewards = this.cleanRewards(n.rewards, c.rewards);
        if (c.rewards.enabled && !c.codes.some(k => k.code === 'RW')) c.codes.push({ code: 'RW', name: 'Rewards Redemption', type: 'GFTCRD', tax: [] });
        // Dec 8 2026 (Channex certification): rooms added to or taken from a room type change what can be sold on every date, so the booking sites must hear it
        { const cnt = cc => { const m = {}; for (const r of cc.rooms || []) m[r.type] = (m[r.type] || 0) + 1; return m; }, b0 = cnt(before), b1 = cnt(c); for (const t of new Set([...Object.keys(b0), ...Object.keys(b1)])) if (b0[t] !== b1[t] && c.types.some(x => x.code === t)) touchAri(this, c, t, c.bdate, addDays(c.bdate, 541)); }
        { const who = cc => c.types.map(t => (cc.rooms || []).filter(r => r.type === t.code).map(r => r.no + (r.sell || '')).sort().join()), a0 = who(before), a1 = who(c); c.types.forEach((t, i) => { if (a0[i] !== a1[i] && (mixedType(c, t.code) || mixedType(before, t.code))) touchAri(this, c, t.code, c.bdate, addDays(c.bdate, 541)); }); }
        if (moved.size) this.moveRoomNotes(moved);
        this.setKv('config', c); this.log(me.username, 'changed setup'); RU.logConfigDiff(this, me, before, c); SELL.afterConfig(this, c); return ok();
      }
    }
    const po = PC.pcOp(this, b.op, a, me, c); if (po) return po;
    if (KI.isOp(b.op)) return KI.op(this, b.op, a, me, c);
    if (b.op === 'otaChat') return OC.op(this, a, req, c);   // "sell 105 online only" said in Ask Hotel Desk: the card's Yes, and Undo (hotel-otachat.js)
    if (b.op === 'setupChat') return SC.op(this, a, req, c, { stp });   // "Set up my hotel by chat" (hotel-setupchat.js)
    if (b.op === 'setupGuide') return SG.op(this, a, req, c, { stp });   // the set-up guide: steps, percent, "looks right" marks, time zone (hotel-setupguide.js)
    if (HP.isOp(b.op)) return HP.op(this, b.op, a, req);
    if (/^(restore|import)/.test(b.op)) return this.extraOp(b.op, a, me, c, { boss, mgr });
    if (CARD.isOp(b.op)) { desk(); return CARD.op(this, b.op, a, me, c, { boss }); }
    const so = SELL.op(this, b.op, a, me, c, { boss, mgr }); if (so) return so;
    throw err(400, 'Unknown action.');
  }
}
