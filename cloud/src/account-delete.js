// Deleting a Trivedi account and EVERYTHING that belongs to that person (owner's decision, Dec 21 2026). Runs inside the Ledger object.
//
// Used by two doors: the owner's "Delete" on the logins screen (/api/admin/delete) and the person's own "Delete my account"
// (/api/me/delete, trivedipos.com/delete-account). Things other people use (shared books, a store, a hotel, a FlyFast company)
// are never taken away from them: the deletion is refused until they are handed over.
//
// Data kept elsewhere is removed by a queue (table del_purge) that is tried again until that place confirms:
//   pdf  = the PdfStudio Worker (its own database and file store), asked right away, then every 15 minutes
//   mac / pc = the owner's AI computers (pictures, videos, documents, brand kit, uploads): asked when the computer connects
// del_audit keeps one line per deletion: who, when, what KINDS of data (counts only, never content). del_gone remembers a
// fingerprint of the e-mail so signing in to Hotel Desk does not quietly make the Trivedi account again.
import { forgetCompany } from './ai-consent.js';   // what the AI computer learned from deleted books is removed too
import { posDeleteBlockers, posDeleteUser } from './pos.js';
import { restDeleteBlockers, restDeleteUser, restOwned } from './rest.js';
import { studioRpc, studioOnline } from './studio.js';

const RETRY_AFTER = 10 * 60e3, CONFIRM = 'DELETE';
const TFA_TRIES = 5, WINDOW = 15 * 60e3;

export function delInit(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS del_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, by TEXT NOT NULL, user TEXT NOT NULL, what TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS del_purge(id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, names TEXT NOT NULL, target TEXT NOT NULL, before INTEGER NOT NULL, ticket TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, ver TEXT NOT NULL DEFAULT '', err TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS del_gone(h TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
}

const emailOf = u => String(u.email || (String(u.username).includes('@') ? u.username : '')).trim().toLowerCase();
const marks = a => a.map(() => '?').join(',');
const count = (L, q, ...p) => L.one('SELECT COUNT(*) n FROM ' + q, ...p).n;
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');

/** The person's sign-in name plus earlier ones ("raj" before it became an e-mail), except any that somebody else uses now. */
export function namesOf(L, u) {
  return [...new Set([u.username, ...(u.formerUsernames || []).map(x => String(x).toLowerCase()).filter(x => !L.findUser(x))])];
}

/* ---------- what stands in the way ---------- */
function companiesOf(L, names) {   // books this person owns (also ones set aside after a lost recovery code), split into shared / only theirs
  const mine = [], shared = [];
  for (const r of L.rows('SELECT file, owner, keys FROM companies')) {
    const own = names.includes(r.owner), locked = names.some(n => r.owner.startsWith('#locked:' + n + ':'));
    if (!own && !locked) continue;
    const k = JSON.parse(r.keys), others = Object.keys(k.members || {}).filter(n => !names.includes(n));
    (others.length ? shared : mine).push({ file: r.file, others, locked });
  }
  return { mine, shared };
}
// The removed transport booking program's tables: only databases made while it existed have them.
const hasFf = L => !!L.one("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='ff_co'");
function flyfastOf(L, names) {
  const mine = [], shared = [];
  if (!hasFf(L)) return { mine, shared };
  for (const c of L.rows('SELECT id, name FROM ff_co WHERE owner IN (' + marks(names) + ')', ...names)) {
    (count(L, 'ff_member WHERE co=? AND user NOT IN (' + marks(names) + ')', c.id, ...names) ? shared : mine).push(c);
  }
  return { mine, shared };
}
async function hotelsOf(L, u) {   // { owned: [hotel names other people use], master, linked }  (null = Hotel Desk did not answer)
  const email = emailOf(u); if (!email || !L.env.HOTEL) return { owned: [], master: false, linked: [] };
  try {
    const r = await L.env.HOTEL.get(L.env.HOTEL.idFromName('directory')).fetch(new Request('https://trivedipos.com/hotel/api/internal/owned?email=' + encodeURIComponent(email), { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } }));
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}
/** Plain-words reasons the account cannot be deleted yet (empty = it can). `self` = the person is deleting their own login. */
export async function blockersFor(L, u, self) {
  const names = namesOf(L, u), out = [];
  if (self) {
    const sh = companiesOf(L, names).shared.filter(c => !c.locked);
    if (sh.length) out.push('You own ' + plural(sh.length, 'company of books', 'companies of books') + ' that other people use (' + [...new Set(sh.flatMap(c => c.others))].join(', ') + '). In Ledger Desk, give them a backup file to open as their own company (Company & Backup), then delete yours.');
    const h = await hotelsOf(L, u);
    if (!h) out.push('Hotel Desk could not be checked just now. Try again in a minute.');
    else {
      if (h.master) out.push('This e-mail is the Hotel Desk master login. It has to be moved to another person first.');
      if (h.owned.length) out.push('You are the owner in Hotel Desk of ' + h.owned.join(', ') + ', and other people sign in there. Ask Hotel Desk support to make someone else the owner first.');
    }
  }
  const stores = posDeleteBlockers(L, u.username);
  if (stores.length) out.push((self ? 'You are' : (u.name || u.username) + ' is') + ' the only owner of ' + stores.join(', ') + ', and other people use it. Make someone else an owner first (or unlink the store on the store PC), then delete the ' + (self ? 'account.' : 'login.'));
  const rest = restDeleteBlockers(L, names);
  if (rest.length) out.push((self ? 'You own' : (u.name || u.username) + ' owns') + ' the restaurant ' + rest.join(', ') + ' in Restaurant Desk, and other people can see its numbers. Remove those people first (My restaurants > People).');
  const ff = flyfastOf(L, names).shared;
  if (ff.length) out.push((self ? 'You own' : (u.name || u.username) + ' owns') + ' the FlyFast company ' + ff.map(c => c.name).join(', ') + ', and other people work in it. Remove them or hand the company over first.');
  return out;
}

/* ---------- the delete itself ---------- */
/** Removes everything of this person. Check blockersFor() first. `by` = who asked. */
export function eraseUser(L, u, by, H) {
  const names = namesOf(L, u), name = u.username, email = emailOf(u), IN = '(' + marks(names) + ')', what = {};
  const x = (q, ...p) => L.sql.exec(q, ...p);
  const drop = (kind, from, ...p) => { const n = count(L, from, ...p); if (n) { what[kind] = (what[kind] || 0) + n; x('DELETE FROM ' + from, ...p); } };
  L.dropSessionsOf(name);   // signs them out everywhere, including store PCs (reads their stores before they are removed)
  L.ctx.storage.transactionSync(() => {
    // Ledger Desk: books only they can open go; access to other people's books is removed
    for (const c of companiesOf(L, names).mine) {
      x("DELETE FROM blobs WHERE name=? OR name IN (SELECT 'conflict:' || id FROM conflicts WHERE file=?)", 'books:' + c.file, c.file);
      x('DELETE FROM blobs WHERE substr(name,1,?)=?', ('att:' + c.file + ':').length, 'att:' + c.file + ':');   // receipt and bill photos
      x('DELETE FROM conflicts WHERE file=?', c.file); x('DELETE FROM companies WHERE file=?', c.file); forgetCompany(L, c.file); what.books = (what.books || 0) + 1;
    }
    for (const r of L.rows('SELECT file, keys FROM companies')) {
      const k = JSON.parse(r.keys); let hit = false;
      for (const n of names) if (k.members && k.members[n]) { delete k.members[n]; hit = true; }
      if (hit) { L.writeKeys(r.file, k); what.sharedBooksLeft = (what.sharedBooksLeft || 0) + 1; }
    }
    // unsaved "conflict" copies they made: the content is removed
    x("DELETE FROM blobs WHERE name IN (SELECT 'conflict:' || id FROM conflicts WHERE username IN " + IN + ')', ...names);
    drop('conflictCopies', 'conflicts WHERE username IN ' + IN, ...names);
    const stores = posDeleteUser(L, name); if (stores) what.stores = stores;
    drop('activity', 'acct_activity WHERE user IN ' + IN, ...names);   // Sign-in activity (privacy.js)
    // TrivediAI
    drop('chats', 'tai_chat WHERE user IN ' + IN, ...names); drop('projects', 'tai_proj WHERE user IN ' + IN, ...names);
    drop('memory', 'tai_mem WHERE user IN ' + IN, ...names); x('DELETE FROM tai_memset WHERE user IN ' + IN, ...names);
    drop('tasks', 'tai_sched WHERE user IN ' + IN, ...names);
    drop('restaurantKeys', 'tai_rdkey WHERE user IN ' + IN, ...names);   // Restaurant Desk AI keys (ai-keys.js): they stop working at once
    drop('reports', 'tai_report WHERE user IN ' + IN, ...names);   // "Report this answer"
    for (const t of ['tai_priv', 'tai_gone', 'tai_jobdel']) x('DELETE FROM ' + t + ' WHERE user IN ' + IN, ...names);   // marks of chats that used mail / calendar
    drop('connections', 'tai_conn WHERE user IN ' + IN, ...names);   // connected Gmail / calendar: the sealed app password and address
    // Kids Math
    for (const k of L.rows('SELECT id FROM math_kids WHERE user IN ' + IN, ...names)) for (const t of ['math_skill', 'math_days', 'math_ksess']) x('DELETE FROM ' + t + ' WHERE kid=?', k.id);
    drop('children', 'math_kids WHERE user IN ' + IN, ...names); drop('scores', 'math_scores WHERE user IN ' + IN, ...names);
    // FlyFast: a company nobody else works in goes; otherwise only their membership
    for (const c of flyfastOf(L, names).mine) {
      for (const t of ['ff_member', 'ff_branch', 'ff_party', 'ff_lr', 'ff_ls', 'ff_inv', 'ff_cash', 'ff_seq', 'ff_log']) x('DELETE FROM ' + t + ' WHERE co=?', c.id);
      x('DELETE FROM ff_co WHERE id=?', c.id); what.flyfastCompanies = (what.flyfastCompanies || 0) + 1;
    }
    if (hasFf(L)) x('DELETE FROM ff_member WHERE user IN ' + IN, ...names);
    x('DELETE FROM bo_member WHERE user IN ' + IN, ...names);
    const rests = restDeleteUser(L, names); if (rests) what.restaurants = rests;   // Restaurant Desk: their places with the daily totals, and their access to other places
    // invitations they sent or used, or that were sent to their address
    for (const r of L.rows('SELECT id, data FROM invites')) {
      const i = JSON.parse(r.data);
      if (names.includes(i.by) || names.includes(i.usedBy) || (email && String(i.sentTo || '').toLowerCase() === email)) { x('DELETE FROM invites WHERE id=?', r.id); what.invites = (what.invites || 0) + 1; }
    }
    // the login itself
    x('DELETE FROM acct_tokens WHERE user IN ' + IN, ...names); x('DELETE FROM sessions WHERE user IN ' + IN, ...names);
    x('DELETE FROM usettings WHERE username IN ' + IN, ...names); x('DELETE FROM users WHERE username=?', name); what.login = 1;
    if (email) x('INSERT OR REPLACE INTO del_gone(h,at) VALUES(?,?)', H.sha('gone|' + email), Date.now());
    // what lives elsewhere
    const C = L.cfg(), before = Date.now(), targets = ['pdf', ...(C.studioKeyHash ? ['mac'] : []), ...(C.pcKeyHash ? ['pc'] : [])];
    for (const t of targets) x('INSERT INTO del_purge(user,names,target,before,ticket) VALUES(?,?,?,?,?)', name, JSON.stringify(names), t, before, H.rnd(32).toString('hex'));
    x('INSERT INTO del_audit(at,by,user,what) VALUES(?,?,?,?)', before, by, name, JSON.stringify({ how: by === name ? 'self' : 'owner', removed: what, queued: targets }));
  });
  // short-lived things in memory
  delete L.fails[name]; if (L.renameCodes) delete L.renameCodes[name];
  if (L.aiAppsCache) L.aiAppsCache.delete(name); if (L.aiAppHits) L.aiAppHits.delete(name);
  if (L.tai) { L.tai.run.delete(name); for (const [k, v] of L.tai.ans) if (v === name) L.tai.ans.delete(k); }
  L.log(by, 'deleted the login', name, what.sharedBooksLeft ? '(removed from ' + plural(what.sharedBooksLeft, 'shared company', 'shared companies') + ')' : '');
  return what;
}

/* ---------- the queue for what is kept elsewhere ---------- */
function done(L, r) {
  L.sql.exec('DELETE FROM del_purge WHERE id=?', r.id);
  L.sql.exec('INSERT INTO del_audit(at,by,user,what) VALUES(?,?,?,?)', Date.now(), 'server', r.user, JSON.stringify({ confirmed: r.target }));
  L.log('deletion of', r.user, 'confirmed by', r.target);
}
const failed = (L, r, err, ver = '') => L.sql.exec('UPDATE del_purge SET tries=tries+1, last=?, err=?, ver=? WHERE id=?', Date.now(), String(err).slice(0, 200), ver, r.id);
const busy = L => (L.delBusy = L.delBusy || new Set());
export const pendingFor = (L, name, target) => L.rows('SELECT names FROM del_purge WHERE target=?', target).some(r => JSON.parse(r.names).includes(name));

export async function purgePdf(L) {
  for (const r of L.rows("SELECT * FROM del_purge WHERE target='pdf'")) {
    if (busy(L).has(r.id)) continue; busy(L).add(r.id);
    try {
      if (!L.env.PDFSTUDIO) throw new Error('PdfStudio is not reachable');
      const res = await L.env.PDFSTUDIO.fetch(new Request('https://trivedipos.com/pdfstudio/api/internal/purge-user', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticket: r.ticket }), signal: AbortSignal.timeout(20000) }));
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.purged !== true) throw new Error(d.error || 'PdfStudio said ' + res.status);
      done(L, r);
    } catch (e) { failed(L, r, e && e.message || e); }
    finally { busy(L).delete(r.id); }
  }
}
/** Ask a connected computer to remove its files. No await before the request is handed over, so a waiting "anything for me?" call gets it. */
export function purgeComputer(L, w, info) {
  if (!studioOnline(L, w)) return Promise.resolve();
  const ver = String((info && info.version) || '');
  return Promise.all(L.rows('SELECT * FROM del_purge WHERE target=?', w).map(async r => {
    if (busy(L).has(r.id)) return;
    if (r.tries && Date.now() - r.last < RETRY_AFTER && (!ver || ver === r.ver)) return;   // it failed a moment ago and the program is the same
    busy(L).add(r.id);
    try {
      const d = (await studioRpc(L, 'delete_user', { who: JSON.parse(r.names), before: r.before }, null, w)).data;
      if (!d || d.done !== true) throw new Error((d && d.why) || 'not finished yet');
      done(L, r);
    } catch (e) { failed(L, r, e && e.message || e, ver); }
    finally { busy(L).delete(r.id); }
  }));
}
export async function runPurges(L) {
  await Promise.all([purgePdf(L), purgeComputer(L, 'mac'), purgeComputer(L, 'pc')]);
}

/* ---------- PdfStudio asks: is this ticket a real deletion? (public route: the ticket is the secret) ---------- */
export async function delPublic(L, req, p, H) {
  if (p !== '/api/internal/purge-check' || req.method !== 'POST') return null;
  const b = await H.jbody(2000), t = String(b.ticket || '');
  const r = /^[a-f0-9]{64}$/.test(t) && L.one("SELECT names, before FROM del_purge WHERE target='pdf' AND ticket=?", t);
  return r ? H.json(200, { ok: true, usernames: JSON.parse(r.names), before: r.before }) : H.json(403, { error: 'Not a deletion request' });
}
export const goneBefore = (L, H, email) => !!L.one('SELECT 1 x FROM del_gone WHERE h=?', H.sha('gone|' + String(email).toLowerCase()));

/* ---------- self-service: GET /api/me/delete (what will happen), POST /api/me/delete/code, POST /api/me/delete ---------- */
const tfaKind = (L, u) => !L.tfaRequired(u) ? '' : u.tfa && u.tfa.method === 'app' ? 'app' : u.email ? 'email' : '';
async function preview(L, me) {
  const names = namesOf(L, me), IN = '(' + marks(names) + ')', books = companiesOf(L, names), ff = flyfastOf(L, names), h = await hotelsOf(L, me);
  const n = q => count(L, q + IN, ...names), del = ['Your sign-in: user name, name, e-mail, password, two-step sign-in and every signed-in device.'];
  const own = books.mine.length;
  if (own) del.push(plural(own, 'company of books', 'companies of books') + ' in Ledger Desk that only you use, with their receipt photos. They are erased for good: save a backup first if you may ever need them.');
  del.push('Your access to books and stores that other people shared with you.');
  del.push('Store POS: your notifications, and any store only you use with its daily sales summaries.');
  del.push('PdfStudio: your cloud files, saved signatures and contacts, and the documents you sent for signature (their signing links stop working).');
  const chats = n('tai_chat WHERE user IN ');
  del.push('TrivediAI: your saved chats' + (chats ? ' (' + chats + ')' : '') + ', projects, memory, scheduled tasks and reports.');
  if (n('tai_conn WHERE user IN ')) del.push('TrivediAI: your connected e-mail and calendar, with the saved app password and calendar address.');
  if (n('tai_rdkey WHERE user IN ')) del.push('TrivediAI: your Restaurant Desk AI keys. Any restaurant PC that uses one stops getting answers at once.');
  del.push('TrivediAI pictures, videos, documents, brand kit and uploaded files on our AI computers. They are removed when that computer is next online.');
  const kids = n('math_kids WHERE user IN ');
  del.push('Kids Math: ' + (kids ? plural(kids, 'child profile') + ' and their scores.' : 'your children\'s profiles and scores, if any.'));
  if (ff.mine.length) del.push('FlyFast: ' + ff.mine.map(c => c.name).join(', ') + ' with all its bookings.');
  const rests = restOwned(L, names); if (rests.length) del.push('Restaurant Desk: ' + rests.join(', ') + ' with the daily totals on the website. The restaurant PC is disconnected; the menu and orders on that PC stay there.');
  const kept = ['Signed documents that other people already received by e-mail or downloaded.', 'Books, stores and companies that belong to other people, and records a business keeps (for example hotel guest and booking records).'];
  if (h && (h.linked || []).length) kept.push('Your separate Hotel Desk sign-in (' + h.linked.join(', ') + '). Ask that hotel\'s owner to remove it.');
  kept.push('A short note that this account was deleted (name, date, kinds of data) and our security log.');
  return { willDelete: del, kept };
}
export async function delUser(L, req, p, me, H) {
  if (p !== '/api/me/delete' && p !== '/api/me/delete/code') return null;
  const admin = 'This is the owner login of the website. It cannot be deleted here.';
  if (p === '/api/me/delete' && req.method === 'GET') {
    if (me.admin) return H.json(200, { allowed: false, blockers: [admin], willDelete: [], kept: [], tfa: '', username: me.username, confirm: CONFIRM });
    const blockers = await blockersFor(L, me, true);
    return H.json(200, { allowed: !blockers.length, blockers, ...(await preview(L, me)), tfa: tfaKind(L, me), username: me.username, confirm: CONFIRM });
  }
  if (req.method !== 'POST') return H.json(404, { error: 'Not found' });
  if (me.admin) return H.json(403, { error: admin });
  const now = Date.now(), tries = (L.delTries = L.delTries || {}), mine = tries[me.username] = (tries[me.username] || []).filter(t => t > now - WINDOW);
  if (mine.length >= TFA_TRIES) return H.json(429, { error: 'Too many tries. Wait 15 minutes and try again.' });

  if (p === '/api/me/delete/code') {   // e-mail a code (only for logins with two-step by e-mail)
    if (tfaKind(L, me) !== 'email') return H.json(400, { error: 'This login does not use e-mailed codes.' });
    L.delCodes = L.delCodes || {};
    const t = L.delCodes[me.username] = L.delCodes[me.username] || { id: H.rnd(24).toString('hex') };
    try { await L.sendCode(t, me, me.email); } catch (e) { return H.json(e.code || 502, { error: e.message }); }
    return H.json(200, { ok: true });
  }

  const b = await H.jbody(4000), wrong = msg => { mine.push(now); return H.json(400, { error: msg }); };
  if (String(b.confirm || '').trim() !== CONFIRM) return H.json(400, { error: 'Type ' + CONFIRM + ' in capital letters to confirm.' });
  if (!L.checkPw(me, b.auth)) return wrong('Your password is not right.');
  const kind = tfaKind(L, me);
  if (kind) {
    const code = String(b.code || '').replace(/\D/g, ''), t = L.delCodes && L.delCodes[me.username];
    const ok = code.length === 6 && (kind === 'app' ? H.totpOk(me.tfa.secret, code) : !!(t && t.code && t.codeExp > now && H.sha(code + '|' + t.id) === t.code));
    if (!ok) return wrong(code ? 'That code isn\'t right.' : 'Type the 6-digit code ' + (kind === 'app' ? 'from your authenticator app.' : 'we e-mailed you.'));
  }
  const blockers = await blockersFor(L, me, true);
  if (blockers.length) return H.json(409, { error: blockers[0], blockers });
  const u = L.findUser(me.username); if (!u) return H.json(404, { error: 'That account is already gone.' });
  eraseUser(L, u, u.username, H);
  if (L.delCodes) delete L.delCodes[u.username];
  await purgePdf(L);   // PdfStudio answers at once when it is up; otherwise the queue tries again
  L.ctx.waitUntil(Promise.all([purgeComputer(L, 'mac'), purgeComputer(L, 'pc')]).catch(() => {}));
  const left = L.rows('SELECT target FROM del_purge WHERE user=?', u.username).map(r => r.target);
  const gone = c => c + '=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
  return H.json(200, { ok: true, pending: { pdf: left.includes('pdf'), computers: left.some(t => t === 'mac' || t === 'pc') } }, { 'Set-Cookie': [gone('ld_s'), gone('ld_t')] });
}
