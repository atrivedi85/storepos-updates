// Restaurant Desk accounts (trivedipos.com/restaurant): which restaurants a Trivedi account has, which counter PC belongs to which
// restaurant, and the daily totals that PC sends. Started Dec 23 2026. Runs inside the Ledger object, so it uses the same sign-in.
//
// Words: place = one restaurant (one counter PC). The app switch on a login is `rest` ("Restaurant POS"); only the site owner turns it on.
// - The first place of a person is active at once; every further one is 'pending' until the site owner approves it.
// - Roles in a place: owner (everything; the person who made it), manager (numbers and PC status), reports (numbers only).
// - A place is really on only when it is 'active' AND its owner's login is on AND that login has `rest` on (statusOf). Switching off never deletes.
// - The site owner sees the list of places, never the sales numbers of a place he is not a member of.
//
// Connecting a PC: the program shows a code (8 letters, 15 minutes) and holds a long secret of its own (`poll`). The person types nothing into
// the program: they approve the code on /restaurant/link while signed in. The device token is made at the moment the program picks it up, is sent
// that one time, and only its SHA-256 is kept. Neither the code, the secret nor the token is ever stored readable. Until the new PC picks its
// token up, the old PC of that place keeps working.
//
// Tables: rest_places, rest_members, rest_daily (400 days), rest_link, rest_ask.
import { appOn } from './accounts.js';
import { note as activity } from './privacy.js';

const SITE = 'https://trivedipos.com';
export const LIMITS = { places: 20, pending: 3, members: 20, keepDays: 400, daysPerCall: 14, linkMs: 15 * 60e3, bigAnswer: 12e6 };
const ROLES = ['manager', 'reports'];
const PLACE = /^[a-f0-9]{20}$/, HEX64 = /^[a-f0-9]{64}$/;
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0 O 1 I L: easy to read from a screen
const DAY = 864e5;

export function restInit(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS rest_places(id TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, decided INTEGER NOT NULL DEFAULT 0, tz TEXT NOT NULL DEFAULT '', dev_hash TEXT, dev_name TEXT NOT NULL DEFAULT '', ver TEXT NOT NULL DEFAULT '', seen INTEGER NOT NULL DEFAULT 0, linked INTEGER NOT NULL DEFAULT 0, day_start INTEGER NOT NULL DEFAULT 0, totals_at INTEGER);
    CREATE INDEX IF NOT EXISTS rest_places_o ON rest_places(owner);
    CREATE UNIQUE INDEX IF NOT EXISTS rest_places_d ON rest_places(dev_hash);
    CREATE TABLE IF NOT EXISTS rest_members(place TEXT NOT NULL, user TEXT NOT NULL, role TEXT NOT NULL, added_by TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, PRIMARY KEY(place, user));
    CREATE INDEX IF NOT EXISTS rest_members_u ON rest_members(user);
    CREATE TABLE IF NOT EXISTS rest_daily(place TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(place, day));
    CREATE TABLE IF NOT EXISTS rest_link(code_hash TEXT PRIMARY KEY, poll_hash TEXT NOT NULL UNIQUE, dev_name TEXT NOT NULL, ver TEXT NOT NULL DEFAULT '', exp INTEGER NOT NULL, user TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS rest_ask(user TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
}

/* ---------- cleaning ---------- */
const mask = s => s.replace(/\S+@\S+\.\S+/g, '#').replace(/\d(?:[ -]?\d){11,}/g, '#').replace(/\d{6,}/g, '#');   // no e-mail, card or phone number can hide in a name
const text = (v, n) => String(v == null || typeof v === 'object' ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n).trim();
const obj = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const num = v => { const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN; return Number.isFinite(n) ? Math.round(Math.max(-1e9, Math.min(1e9, n)) * 100) / 100 || 0 : 0; };
const cnt = v => Math.max(0, Math.round(num(v)));
const isDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(Date.parse(d)).toISOString().slice(0, 10) === d;
const dayOf = t => new Date(t).toISOString().slice(0, 10);
const cleanStart = v => { const n = Math.round(num(v)); return n >= 0 && n <= 720 ? n : 0; };   // minutes after midnight the business day starts
const cleanVer = v => (/^[0-9A-Za-z.+-]{1,20}$/.test(String(v || '')) ? String(v) : '');
const cleanTz = v => { const t = String(v || ''); if (!/^[A-Za-z0-9_+\-/]{1,40}$/.test(t)) return ''; try { new Intl.DateTimeFormat('en-US', { timeZone: t }); return t; } catch (e) { return ''; } };
function named(o, max, len, empty, add) {   // { name: value } with clean names; names that become the same are added up
  const m = new Map();
  for (const [k, v] of Object.entries(obj(o))) { const n = mask(text(k, len)); if (!n || (!m.has(n) && m.size >= max)) continue; m.set(n, add(m.has(n) ? m.get(n) : empty(), v)); }
  return Object.fromEntries(m);
}
/** One day as the PC sends it. `sales` = the program's own dashboard figure: tax and service charges included, refunds taken off, no tips.
 *  `types` and `pay` need not add up to it; `guests` = dine-in only; `top` = most sold by quantity. Every field is rebuilt here: anything unknown is dropped, text is cut and masked. null = not a day. */
export function cleanRestDay(d) {
  if (!d || typeof d !== 'object' || !isDay(d.day)) return null;
  const type = k => { const t = obj(obj(d.types)[k]); return { n: cnt(t.n), sales: num(t.sales) }; }, rf = obj(d.refunds), hours = Array.isArray(d.hours) ? d.hours : [];
  return {
    day: d.day, orders: cnt(d.orders), guests: cnt(d.guests), sales: num(d.sales), tax: num(d.tax), tips: num(d.tips), charges: num(d.charges), discounts: num(d.discounts),
    refunds: { n: cnt(rf.n), amount: num(rf.amount) }, voids: cnt(d.voids),
    pay: named(d.pay, 12, 40, () => 0, (a, v) => num(a + num(v))),
    types: { dineIn: type('dineIn'), takeaway: type('takeaway'), delivery: type('delivery') },
    hours: Array.from({ length: 24 }, (_, i) => num(hours[i])),
    cats: named(d.cats, 40, 40, () => ({ qty: 0, net: 0 }), (a, v) => ({ qty: num(a.qty + num(obj(v).qty)), net: num(a.net + num(obj(v).net)) })),
    top: (Array.isArray(d.top) ? d.top : []).slice(0, 20).map(x => ({ name: mask(text(obj(x).name, 60)), qty: num(obj(x).qty), net: num(obj(x).net) })).filter(x => x.name),
  };
}

/* ---------- limits (in memory, like the sign-in limits) ---------- */
function hits(L, key, ms) {
  const m = (L.restHits = L.restHits || new Map()), t = Date.now();
  if (m.size > 5000) for (const [k, a] of m) if (!a.length || a[a.length - 1] < t - DAY) m.delete(k);
  const a = (m.get(key) || []).filter(x => x > t - ms); m.set(key, a); return a;
}
const tooMany = (L, key, max, ms) => { const a = hits(L, key, ms); if (a.length >= max) return true; a.push(Date.now()); return false; };
const ipKey = ip => (String(ip).includes(':') ? String(ip).split(':').slice(0, 4).join(':') : String(ip));   // one home or shop has a whole /64 of IPv6 addresses

/* ---------- who may see what ---------- */
const placeRow = (L, id) => (PLACE.test(String(id || '')) ? L.one('SELECT * FROM rest_places WHERE id=?', String(id)) : null);
/** 'active' | 'pending' | 'denied' | 'off'. The owner's login or its `rest` switch being off makes the place 'off'. */
export function statusOf(L, pl) {
  const o = L.findUser(pl.owner);
  return !o || o.disabled || o.pending || !appOn(o, 'rest') ? 'off' : pl.status;
}
/** The places this login has: its own (any status) and the ones shared with it (only while they are really on). */
function placesOf(L, name) {
  return L.rows('SELECT p.*, m.role FROM rest_members m JOIN rest_places p ON p.id=m.place WHERE m.user=? ORDER BY p.name, p.created', name)
    .map(r => ({ ...r, real: statusOf(L, r) })).filter(r => r.role === 'owner' || r.real === 'active');
}
export const restPlaces = (L, me) => placesOf(L, me.username).map(r => ({ id: r.id, name: r.name, role: r.role, status: r.real }));
function showPlace(r) {   // an 'off' place shows its name and nothing else; 'reports' sees no PC status
  const pc = r.role !== 'reports' && r.real !== 'off';
  return { id: r.id, name: r.name, role: r.role, status: r.real, linked: r.role !== 'reports' && !!r.dev_hash, seen: pc ? r.seen : 0, ver: pc ? r.ver : '', devName: pc && r.dev_hash ? r.dev_name : '', tz: r.real === 'off' ? '' : r.tz,
    dayStart: r.day_start, totalsAt: r.real === 'off' ? null : r.totals_at, everLinked: !!r.linked };   // everLinked: a PC was connected once, so it can't be removed any more
}
function canAdd(L, me) {
  if (!appOn(me, 'rest')) return 'no';
  const mine = L.rows('SELECT status FROM rest_places WHERE owner=?', me.username);   // every status counts, so dropping the first never gives a second free one
  if (mine.length >= LIMITS.places || (!me.admin && mine.filter(p => p.status === 'pending').length >= LIMITS.pending)) return 'no';
  return !mine.length || me.admin ? 'yes' : 'ask';
}

/* ---------- e-mail ---------- */
const emailOf = u => String((u && (u.email || (String(u.username).includes('@') ? u.username : ''))) || '').trim().toLowerCase();
const label = u => (u && (u.name || u.username)) || '';
function mail(L, H, to, subject, body) {   // never holds up the answer
  const C = L.cfg(); if (!C.mail || !C.mail.user || !H.validEmail(to)) return;
  L.ctx.waitUntil(H.sendMail(C.mail, { to, fromName: 'Trivedi POS', subject, text: body }).catch(e => L.log('email to', to, 'failed:', e && e.message)));
}
const mailAdmins = (L, H, subject, body) => { for (const o of L.users().filter(u => u.admin && u.email && !u.disabled)) mail(L, H, o.email, subject, body); };

/** Called by accounts.js after the site owner saved someone's app switches: a waiting request is answered. */
export function restSwitched(L, u, H, tell) {
  if (!appOn(u, 'rest')) return;
  const asked = L.one('SELECT at FROM rest_ask WHERE user=?', u.username); if (!asked) return;
  L.sql.exec('DELETE FROM rest_ask WHERE user=?', u.username);
  if (tell) mail(L, H, emailOf(u), 'Restaurant Desk is ready for you', 'Hello ' + label(u) + ',\n\nRestaurant Desk is now turned on for your Trivedi account.\n\nGet the program for your restaurant PC here:\n' + SITE + '/restaurant/download\n\nSee your restaurants here:\n' + SITE + '/restaurant/office/\n');
}

/* ---------- the restaurant PC: no website sign-in (called before the x-ld check: this is a program, no cookie is read here) ---------- */
export async function restDevice(L, req, url, H, ip) {
  const p = url.pathname; if (!p.startsWith('/api/rest/device/')) return null;
  const j = H.json; if (req.method !== 'POST') return j(405, { error: 'Not allowed' });
  const now = H.now(), who = ipKey(ip);

  if (p === '/api/rest/device/start') {
    if (tooMany(L, 'start:' + who, 20, 36e5)) return j(429, { error: 'Too many tries from this place. Wait an hour and try again.' });
    const b = obj(await H.jbody(2000));
    L.sql.exec('DELETE FROM rest_link WHERE exp<?', now);
    if (L.one('SELECT COUNT(*) n FROM rest_link').n >= 5000) return j(503, { error: 'Too many PCs are being connected right now. Try again in a few minutes.' });
    const raw = [...H.rnd(64)].filter(x => x < 248).slice(0, 8).map(x => ABC[x % 31]).join(''), poll = H.rnd(32).toString('hex'), exp = now + LIMITS.linkMs;   // 248 = 8 x 31: every letter equally likely
    if (raw.length !== 8) return j(503, { error: 'Try again.' });
    L.sql.exec('INSERT INTO rest_link(code_hash,poll_hash,dev_name,ver,exp) VALUES(?,?,?,?,?)', H.sha(raw), H.sha(poll), text(b.name, 60) || 'Restaurant PC', cleanVer(b.ver), exp);
    const code = raw.slice(0, 4) + '-' + raw.slice(4), site = /^(localhost|127\.0\.0\.1)$/.test(url.hostname) ? url.origin : SITE;   // localhost only in tests
    return j(200, { code, poll, url: site + '/restaurant/link?c=' + code, exp });
  }
  if (p === '/api/rest/device/poll') {
    if (tooMany(L, 'poll:' + who, 2000, 15 * 60e3)) return j(429, { error: 'Too many tries. Wait a few minutes.' });
    const b = obj(await H.jbody(2000)), r = HEX64.test(String(b.poll || '')) ? L.one('SELECT * FROM rest_link WHERE poll_hash=?', H.sha(String(b.poll))) : null;
    if (!r || r.exp <= now) return j(200, { status: 'expired' });
    if (!r.place) return j(200, { status: 'waiting' });
    L.sql.exec('DELETE FROM rest_link WHERE poll_hash=?', r.poll_hash);   // used up: the token below is sent this one time
    const pl = placeRow(L, r.place), u = L.findUser(r.user);
    if (!pl || !u || pl.owner !== u.username || statusOf(L, pl) !== 'active') return j(200, { status: 'expired' });   // something changed since the Connect button
    const token = H.rnd(32).toString('hex');
    L.sql.exec("UPDATE rest_places SET dev_hash=?, dev_name=?, ver=?, seen=?, linked=? WHERE id=?", H.sha(token), r.dev_name, r.ver, now, now, pl.id);
    L.log(u.username, 'connected a restaurant PC to', pl.id); activity(L, u.username, 'The PC "' + r.dev_name + '" was connected to your restaurant ' + pl.name + '.');
    return j(200, { status: 'linked', token, place: { id: pl.id, name: pl.name }, account: { name: label(u), email: emailOf(u) } });
  }

  if (!/^\/api\/rest\/device\/(heartbeat|totals|unlink)$/.test(p)) return j(404, { error: 'Not found' });
  const token = req.headers.get('x-rest-device') || '';
  if (!HEX64.test(token)) return j(400, { error: 'This PC did not send its key.', code: 'bad_request' });   // a broken request is not "unlinked"
  const b = obj(await H.jbody(400000));
  const pl = L.one('SELECT * FROM rest_places WHERE dev_hash=?', H.sha(token));
  if (!pl) {
    if (tooMany(L, 'dev:' + who, 120, 15 * 60e3)) return j(429, { error: 'Too many tries. Wait a few minutes.' });
    return j(401, { error: 'This PC is not connected to a Trivedi account any more. Connect it again.', code: 'unlinked' });
  }
  if (tooMany(L, 'pl:' + pl.id, 300, 36e5)) return j(429, { error: 'Too many messages from this PC. It will try again later.' });
  const status = statusOf(L, pl) === 'active' ? 'active' : 'off', tz = cleanTz(b.tz) || pl.tz;

  if (p === '/api/rest/device/heartbeat') {
    L.sql.exec('UPDATE rest_places SET seen=?, ver=?, tz=? WHERE id=?', now, cleanVer(b.ver) || pl.ver, tz, pl.id);
    return j(200, { status, place: { id: pl.id, name: pl.name }, now });
  }
  if (p === '/api/rest/device/totals') {   // kept also while the place is off, so nothing is missing when it is turned on again
    if (!Array.isArray(b.days) || !b.days.length || b.days.length > LIMITS.daysPerCall) return j(400, { error: 'Send 1 to ' + LIMITS.daysPerCall + ' days.' });
    const first = dayOf(now - LIMITS.keepDays * DAY), last = dayOf(now + DAY);
    const days = b.days.map(cleanRestDay).filter(d => d && d.day >= first && d.day <= last);
    for (const d of days) L.sql.exec('INSERT OR REPLACE INTO rest_daily(place,day,data,at) VALUES(?,?,?,?)', pl.id, d.day, JSON.stringify(d), now);
    L.sql.exec('DELETE FROM rest_daily WHERE place=? AND day<?', pl.id, first);
    L.sql.exec('UPDATE rest_places SET seen=?, tz=?, day_start=? WHERE id=?', now, tz, cleanStart(b.dayStart), pl.id);
    if (days.length) L.sql.exec('UPDATE rest_places SET totals_at=? WHERE id=?', now, pl.id);
    return j(200, { ok: true, saved: days.length });
  }
  L.sql.exec('UPDATE rest_places SET dev_hash=NULL WHERE id=?', pl.id); L.log('the restaurant PC disconnected itself from', pl.id);
  return j(200, { ok: true });
}

/* ---------- signed in on the website ---------- */
export async function restUser(L, req, url, me, H, ip) {
  const p = url.pathname; if (!p.startsWith('/api/rest/')) return null;
  const j = H.json, q = k => url.searchParams.get(k) || '', get = req.method === 'GET', on = appOn(me, 'rest'), admin = !!me.admin, my = me.username;
  if (!get && req.method !== 'POST') return j(405, { error: 'Not allowed' });
  const b = get ? {} : obj(await H.jbody(8000)), now = H.now();
  const NOTON = { error: 'Restaurant Desk is not turned on for your account yet. Ask for it on trivedipos.com/restaurant.', code: 'not_on' };
  const GONE = { error: 'That restaurant was not found.' };   // the same words for somebody else's place and for none at all
  const mine = id => { const pl = placeRow(L, id), m = pl && L.one('SELECT role FROM rest_members WHERE place=? AND user=?', pl.id, my); return m ? { ...pl, role: m.role, real: statusOf(L, pl) } : null; };
  const owned = id => { const pl = mine(id); return pl && pl.role === 'owner' ? pl : null; };

  if (get && p === '/api/rest/me') return j(200, { on, asked: !on && !!L.one('SELECT 1 x FROM rest_ask WHERE user=?', my), admin, canAdd: canAdd(L, me), places: placesOf(L, my).map(showPlace) });
  if (get && p === '/api/rest/may-download') {   // asked by index.js for /restaurant/dl/windows
    if (!on && !placesOf(L, my).some(x => x.real === 'active')) return j(403, NOTON);
    return tooMany(L, 'dl:' + my, 30, 36e5) ? j(429, { error: 'You started this download many times. Wait an hour and try again.' }) : j(200, { ok: true });
  }

  if (!get && p === '/api/rest/ask') {
    if (on) return j(400, { error: 'Restaurant Desk is already turned on for your account.' });
    const old = L.one('SELECT at FROM rest_ask WHERE user=?', my); if (old && old.at > now - DAY) return j(200, { ok: true });
    L.sql.exec('INSERT OR REPLACE INTO rest_ask(user,at) VALUES(?,?)', my, now); L.log(my, 'asked for Restaurant Desk');
    mailAdmins(L, H, 'Restaurant Desk: ' + label(me) + ' is asking for it', label(me) + ' (' + (emailOf(me) || my) + ') asks for Restaurant Desk.\n\nTurn on "Restaurant POS" here:\n' + SITE + '/account?tab=restaurant\n');
    return j(200, { ok: true });
  }

  /* --- places --- */
  if (!get && p === '/api/rest/place') {
    if (!on) return j(403, NOTON);
    const name = mask(text(b.name, 60)), note = text(b.note, 300); if (name.length < 2) return j(400, { error: 'Type the name of the restaurant.' });
    const can = canAdd(L, me);
    if (can === 'no') return j(409, { error: L.one('SELECT COUNT(*) n FROM rest_places WHERE owner=?', my).n >= LIMITS.places ? 'That is the most restaurants one account can have (' + LIMITS.places + ').' : 'You already have ' + LIMITS.pending + ' restaurants waiting for approval. Wait for an answer first.' });
    if (L.one('SELECT 1 x FROM rest_places WHERE owner=? AND lower(name)=lower(?)', my, name)) return j(409, { error: 'You already have a restaurant with this name.' });
    if (tooMany(L, 'place:' + my, 20, DAY)) return j(429, { error: 'Too many new restaurants today. Try again tomorrow.' });
    const id = H.rnd(10).toString('hex'), status = can === 'yes' ? 'active' : 'pending';
    L.ctx.storage.transactionSync(() => {
      L.sql.exec('INSERT INTO rest_places(id,name,owner,status,note,created,decided) VALUES(?,?,?,?,?,?,?)', id, name, my, status, note, now, status === 'active' ? now : 0);
      L.sql.exec("INSERT INTO rest_members(place,user,role,added_by,created) VALUES(?,?,'owner',?,?)", id, my, my, now);
    });
    L.log(my, 'added restaurant', id, status);
    if (status === 'pending') mailAdmins(L, H, 'Another restaurant is waiting for your OK: ' + name, label(me) + ' (' + (emailOf(me) || my) + ') asks to add another restaurant:\n\n' + name + (note ? '\n' + note : '') + '\n\nApprove or deny it here:\n' + SITE + '/account?tab=restaurant\n');
    return j(200, { id, status });
  }
  if (!get && /^\/api\/rest\/place\/(rename|unlink|remove)$/.test(p)) {
    const pl = owned(b.id); if (!pl) return j(404, GONE);
    if (p.endsWith('/unlink')) {   // also possible while the place is off: it only takes a PC's access away
      L.sql.exec('UPDATE rest_places SET dev_hash=NULL WHERE id=?', pl.id); L.sql.exec('DELETE FROM rest_link WHERE place=?', pl.id);
      if (pl.dev_hash) { L.log(my, 'disconnected the restaurant PC of', pl.id); activity(L, my, 'You disconnected the PC of your restaurant ' + pl.name + '.'); }
      return j(200, { ok: true });
    }
    if (p.endsWith('/rename')) {
      const name = mask(text(b.name, 60)); if (name.length < 2) return j(400, { error: 'Type the name of the restaurant.' });
      if (pl.real === 'off') return j(403, { error: 'This restaurant is turned off.' });
      if (L.one('SELECT 1 x FROM rest_places WHERE owner=? AND lower(name)=lower(?) AND id<>?', my, name, pl.id)) return j(409, { error: 'You already have a restaurant with this name.' });
      L.sql.exec('UPDATE rest_places SET name=? WHERE id=?', name, pl.id); return j(200, { ok: true });
    }
    if (pl.linked) return j(409, { error: 'This restaurant was already used with a PC, so it stays on your list with its numbers. You can disconnect its PC instead.' });
    if (pl.status === 'off') return j(409, { error: 'This restaurant is turned off. Ask the site owner about it.' });
    dropPlace(L, pl.id); L.log(my, 'removed restaurant', pl.id); return j(200, { ok: true });
  }

  /* --- people --- */
  if (get && p === '/api/rest/members') {
    const pl = owned(q('place')); if (!pl) return j(404, GONE);
    if (pl.real === 'off') return j(403, { error: 'This restaurant is turned off.' });
    return j(200, { members: L.rows("SELECT user, role FROM rest_members WHERE place=? ORDER BY role<>'owner', created", pl.id).map(m => { const u = L.findUser(m.user); return { user: m.user, name: label(u) || m.user, email: emailOf(u), role: m.role }; }) });
  }
  if (!get && p === '/api/rest/member') {
    if (b.remove === true) {   // the owner removes someone, or a person leaves
      const pl = mine(b.place), user = H.normUser(b.user); if (!pl || (pl.role !== 'owner' && user !== my)) return j(404, GONE);
      if (user === pl.owner) return j(400, { error: 'The owner of the restaurant can\'t be removed.' });
      L.sql.exec('DELETE FROM rest_members WHERE place=? AND user=?', pl.id, user); return j(200, { ok: true });
    }
    const pl = owned(b.place); if (!pl) return j(404, GONE);
    if (pl.real !== 'active') return j(403, { error: 'This restaurant is not turned on, so people can\'t be added yet.' });
    const email = String(b.email || '').trim().toLowerCase();
    if (!ROLES.includes(b.role)) return j(400, { error: 'Pick Manager or Reports only.' });
    if (!H.validEmail(email)) return j(400, { error: 'Type the full email address.' });
    if (tooMany(L, 'who:' + my, 30, 36e5)) return j(429, { error: 'Too many tries. Wait an hour and try again.' });
    let u = L.findUser(email); if (!u) { const l = L.usersWithEmail(email); u = l.length === 1 ? l[0] : null; }
    if (!u || u.disabled || u.pending) return j(404, { error: 'This person can\'t be added yet. Ask them to create an account first at trivedipos.com/signup. When it is ready, add them here.' });   // the same words for: no account, waiting, turned off
    if (u.username === pl.owner) return j(400, { error: 'You are the owner of this restaurant already.' });
    if (!L.one('SELECT 1 x FROM rest_members WHERE place=? AND user=?', pl.id, u.username) && L.one('SELECT COUNT(*) n FROM rest_members WHERE place=?', pl.id).n >= LIMITS.members) return j(409, { error: 'That is the most people one restaurant can have.' });
    L.sql.exec('INSERT INTO rest_members(place,user,role,added_by,created) VALUES(?,?,?,?,?) ON CONFLICT(place,user) DO UPDATE SET role=excluded.role', pl.id, u.username, b.role, my, now);
    return j(200, { ok: true });
  }

  /* --- numbers: only the places I am a member of (being the site owner is not enough) --- */
  if (get && p === '/api/rest/totals') {
    const from = q('from'), to = q('to'); if (!isDay(from) || !isDay(to) || to < from) return j(400, { error: 'Check the dates.' });
    if (Date.parse(to) - Date.parse(from) >= LIMITS.keepDays * DAY) return j(400, { error: 'Pick at most ' + LIMITS.keepDays + ' days.' });
    const list = placesOf(L, my).filter(x => x.real === 'active');
    if (list.reduce((s, x) => s + (L.one('SELECT SUM(length(data)) n FROM rest_daily WHERE place=? AND day>=? AND day<=?', x.id, from, to).n || 0), 0) > LIMITS.bigAnswer) return j(400, { error: 'That is too much at once. Pick a shorter time.' });
    return j(200, { places: list.map(x => {
      const days = L.rows('SELECT data FROM rest_daily WHERE place=? AND day>=? AND day<=? ORDER BY day', x.id, from, to);
      return { id: x.id, name: x.name, tz: x.tz, dayStart: x.day_start, totalsAt: x.totals_at, seen: x.role === 'reports' ? x.totals_at || 0 : x.seen, days: days.map(d => JSON.parse(d.data)) };   // 'reports' sees when the numbers came, not the PC
    }) });
  }

  /* --- connect a PC --- */
  if (p === '/api/rest/link') {
    const BAD = { error: 'That code is wrong or has expired. Press Connect on the restaurant PC again to get a new one.' }, wrong = ['link:' + my, 'linkip:' + ipKey(ip)];
    if (hits(L, wrong[0], 15 * 60e3).length >= 10 || hits(L, wrong[1], 15 * 60e3).length >= 30) return j(429, { error: 'Too many wrong codes. Wait 15 minutes and try again.' });
    const c = String((get ? q('c') : b.c) || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const r = c.length === 8 ? L.one("SELECT * FROM rest_link WHERE code_hash=? AND exp>? AND place=''", H.sha(c), now) : null;
    if (!r) { for (const k of wrong) hits(L, k, 15 * 60e3).push(Date.now()); return j(404, BAD); }
    if (!on) return j(403, NOTON);
    if (get) return j(200, { devName: r.dev_name, exp: r.exp, places: placesOf(L, my).filter(x => x.role === 'owner').map(showPlace) });
    const pl = owned(b.place); if (!pl) return j(404, GONE);
    if (pl.real !== 'active') return j(403, { error: pl.real === 'pending' ? 'This restaurant is still waiting for approval. You can connect its PC after that.' : 'This restaurant is turned off.' });
    const waiting = L.one('SELECT dev_name FROM rest_link WHERE place=? AND exp>?', pl.id, now);
    if ((pl.dev_hash || waiting) && b.replace !== true) return j(409, { error: pl.name + ' already has a PC connected' + (pl.dev_name || waiting ? ' (' + (waiting ? waiting.dev_name : pl.dev_name) + ')' : '') + '. If you connect this one, the other PC is disconnected.', code: 'replace' });
    L.sql.exec('DELETE FROM rest_link WHERE place=?', pl.id);
    L.sql.exec('UPDATE rest_link SET user=?, place=?, exp=? WHERE code_hash=?', my, pl.id, Math.max(r.exp, now + 5 * 60e3), r.code_hash);   // the PC now has at least 5 minutes to pick it up
    return j(200, { ok: true, place: { id: pl.id, name: pl.name } });
  }

  /* --- the site owner --- */
  if (p.startsWith('/api/rest/admin')) {
    if (!admin) return j(403, { error: 'Only the owner can do this.' });
    const person = n => { const u = L.findUser(n); return label(u) || n; };
    if (get && p === '/api/rest/admin') {
      const all = L.rows('SELECT * FROM rest_places ORDER BY created DESC');
      return j(200, {
        asks: L.rows('SELECT user, at FROM rest_ask ORDER BY at').filter(a => { const u = L.findUser(a.user); return u && !u.disabled && !appOn(u, 'rest'); }).map(a => ({ user: a.user, name: person(a.user), email: emailOf(L.findUser(a.user)), at: a.at })),
        pending: all.filter(x => x.status === 'pending').reverse().map(x => ({ id: x.id, name: x.name, note: x.note, owner: x.owner, ownerName: person(x.owner), created: x.created })),
        places: all.map(x => ({ id: x.id, name: x.name, owner: x.owner, ownerName: person(x.owner), status: statusOf(L, x), linked: !!x.dev_hash, seen: x.seen, ver: x.ver })),
      });
    }
    const pl = !get && placeRow(L, b.id); if (!pl) return j(404, GONE);
    const o = L.findUser(pl.owner), hello = 'Hello ' + label(o) + ',\n\n', see = '\n\nYour restaurants:\n' + SITE + '/restaurant/office/\n';
    if (p === '/api/rest/admin/decide') {
      if (typeof b.ok !== 'boolean') return j(400, { error: 'Say yes or no.' });
      if (pl.status !== 'pending' && !(pl.status === 'denied' && b.ok)) return j(409, { error: 'This restaurant was already decided.' });
      L.sql.exec('UPDATE rest_places SET status=?, decided=? WHERE id=?', b.ok ? 'active' : 'denied', now, pl.id); L.log(my, b.ok ? 'approved' : 'denied', 'restaurant', pl.id);
      mail(L, H, emailOf(o), b.ok ? pl.name + ' is approved' : 'About your restaurant ' + pl.name, hello + (b.ok ? 'Your restaurant "' + pl.name + '" was approved. You can connect its PC now: open Restaurant Desk on that PC and press Connect.' : 'Your request to add the restaurant "' + pl.name + '" was not approved. Reply to this e-mail if you have a question.') + see);
      return j(200, { ok: true });
    }
    if (p === '/api/rest/admin/status') {
      if (!['active', 'off'].includes(b.status)) return j(400, { error: 'Pick on or off.' });
      if (!['active', 'off'].includes(pl.status)) return j(409, { error: 'Approve or deny this restaurant first.' });
      if (pl.status !== b.status) {
        L.sql.exec('UPDATE rest_places SET status=? WHERE id=?', b.status, pl.id); L.log(my, 'turned restaurant', pl.id, b.status);
        mail(L, H, emailOf(o), pl.name + ' was turned ' + (b.status === 'off' ? 'off' : 'on'), hello + 'Your restaurant "' + pl.name + '" was turned ' + (b.status === 'off' ? 'off in Restaurant Desk. Nothing was deleted: your menu, orders and reports are still on your PC. Reply to this e-mail if you have a question.' : 'on again in Restaurant Desk.') + see);
      }
      return j(200, { ok: true });
    }
  }
  return j(404, { error: 'Not found' });
}

/* ---------- deleting a login (account-delete.js) ---------- */
function dropPlace(L, id) {
  for (const t of ['rest_members', 'rest_daily', 'rest_link']) L.sql.exec('DELETE FROM ' + t + ' WHERE place=?', id);
  L.sql.exec('DELETE FROM rest_places WHERE id=?', id);
}
const IN = names => '(' + names.map(() => '?').join(',') + ')';
/** Restaurants of this person that other people still look at: they are asked to remove those people first, as with stores and companies. */
export const restDeleteBlockers = (L, names) => L.rows('SELECT name FROM rest_places p WHERE owner IN ' + IN(names) + ' AND EXISTS(SELECT 1 FROM rest_members m WHERE m.place=p.id AND m.user NOT IN ' + IN(names) + ')', ...names, ...names).map(r => r.name);
export const restOwned = (L, names) => L.rows('SELECT name FROM rest_places WHERE owner IN ' + IN(names) + ' ORDER BY name', ...names).map(r => r.name);
export function restDeleteUser(L, names) {
  const own = L.rows('SELECT id FROM rest_places WHERE owner IN ' + IN(names), ...names);
  for (const r of own) dropPlace(L, r.id);   // its PC gets "unlinked" the next time it asks; what is on that PC stays there
  L.sql.exec('DELETE FROM rest_members WHERE user IN ' + IN(names), ...names); L.sql.exec('DELETE FROM rest_ask WHERE user IN ' + IN(names), ...names);
  L.sql.exec('DELETE FROM rest_link WHERE user IN ' + IN(names), ...names);
  return own.length;
}
