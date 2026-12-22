// One Trivedi account (Dec 2026): sign up with an email, the owner approves, per-app switches, password reset by email.
import { Buffer } from 'node:buffer';
import { connForget } from './ai-connect.js';
// Runs inside the Ledger Durable Object (ledger.js), next to the existing logins.
//
// - Sign-up: anyone can make an account with their email as the user name. They confirm the email (link), then the
//   owner approves or denies it in Ledger Desk > Logins. Until approved the login can't sign in.
// - Apps: each login has switches (u.apps) for Ledger Desk, Store POS back office, PdfStudio, Kids Math (and Hotel Desk later).
//   Logins made before the switches existed keep what they had (posOnly = no Ledger Desk / Kids Math).
// - Reset by email: a one-time link (30 minutes). Owner's choice (Dec 5): the website keeps a copy of each person's books key
//   (u.escrow, locked with a key only this server has), so after an email reset the books open with the new password.
//   People whose copy isn't stored yet (they haven't signed in since) are asked for their recovery code, as before.

export const APPS = ['books', 'pos', 'pdf', 'draft', 'math', 'hotel', 'fly', 'ai', 'aimedia', 'aicode', 'aidesk'];   // aidesk = TrivediAI desktop helpers: Browser and Computer mode in the Windows app (Dec 19 2026). aicode = TrivediAI coding, build websites and apps on their own PC (Dec 19 2026)
//    // aimedia = TrivediAI pictures, video and ads (Dec 16 2026; owner's family first)   // ai = TrivediAI (trivedipos.com/ai, Dec 15 2026)   // fly = FlyFast (trivedipos.com/flyfast, Dec 2026)
// draft = DraftStudio (trivedipos.com/draft, its own Worker asks /api/me)
const LEGACY = u => ({ books: !u.posOnly, pos: true, pdf: true, draft: true, math: !u.posOnly, hotel: true, fly: false, ai: false, aimedia: false, aicode: false, aidesk: false });   // hotel: Hotel Desk still needs a Hotel Desk login with the same e-mail
export function appsOf(u) { const d = LEGACY(u), a = u.apps || {}; const o = {}; for (const k of APPS) o[k] = u.admin ? true : (k in a ? !!a[k] : d[k]); return o; }
const AI_ALL = ['aicode', 'aidesk'];   // Dec 19 2026 (owner): the TrivediAI tick box gives chat, coding and desktop helpers. Dec 21 2026 (owner): pictures, video and ads ('aimedia') are their OWN switch, off for new people
export const appOn = (u, app) => { const a = appsOf(u); return !!a[app] || (AI_ALL.includes(app) && !!a.ai) || (app === 'ai' && !!a.aimedia); };   // old data: a login that only had the pictures box still counts as TrivediAI on, so nobody loses access (not transitive: it does not also get coding / helpers)
const cleanApps = (x, base) => { const o = { ...base }; for (const k of APPS) if (x && typeof x[k] === 'boolean') o[k] = x[k]; return o; };
export const DEFAULT_APPS = { books: false, pos: false, pdf: true, draft: true, math: false, hotel: false, fly: false, ai: false, aimedia: false, aicode: false, aidesk: false };   // owner's choice for approved sign-ups: PdfStudio only
import { note, tell, siteDate, emailFor, dropResetLinks, IF_NOT_YOU } from './privacy.js';
const SITE = 'https://trivedipos.com';
const TOKEN_MIN = { verify: 24 * 60, reset: 30 };

// Dec 21 2026 (owner): pictures, video and ads got their own switch. Run ONCE: every login that has TrivediAI on today keeps them.
// Logins made or switched on after this get them only when the owner ticks "Pictures, video and ads".
export function migrateMedia(L) {
  if (L.one("SELECT k FROM acct_done WHERE k='media-split'")) return 0;
  let n = 0;
  for (const u of L.users()) if (!u.admin && appsOf(u).ai) { u.apps = { ...u.apps, aimedia: true }; L.saveUser(u); n++; }
  L.sql.exec("INSERT INTO acct_done(k) VALUES('media-split')");
  return n;
}

export function acctInit(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS acct_done(k TEXT PRIMARY KEY)');
  sql.exec('CREATE TABLE IF NOT EXISTS acct_tokens(h TEXT PRIMARY KEY, user TEXT NOT NULL, kind TEXT NOT NULL, exp INTEGER NOT NULL)');
}

/* --- the books-key copy (escrow) --- */
function escrowKey(L, H) {
  const c = L.cfg(); if (c.escrowKey && /^[a-f0-9]{64}$/.test(c.escrowKey)) return Buffer.from(c.escrowKey, 'hex');
  c.escrowKey = H.rnd(32).toString('hex'); L.setCfg(c); return Buffer.from(c.escrowKey, 'hex');
}
// WebCrypto (crypto.subtle), not node:crypto ciphers: Cloudflare Workers don't have createCipheriv (found live Dec 5).
const subtle = globalThis.crypto.subtle;
const escrowAes = (L, H) => subtle.importKey('raw', escrowKey(L, H), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function escrowSeal(L, H, dekB64) {
  const raw = Buffer.from(String(dekB64 || ''), 'base64'); if (raw.length !== 32) return null;
  const iv = H.rnd(12), ct = Buffer.from(await subtle.encrypt({ name: 'AES-GCM', iv }, await escrowAes(L, H), raw));   // ciphertext with the 16-byte tag at the end
  return { iv: iv.toString('base64'), ct: ct.toString('base64') };
}
async function escrowOpen(L, H, box) {
  try { return Buffer.from(await subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(box.iv, 'base64') }, await escrowAes(L, H), Buffer.from(box.ct, 'base64'))).toString('base64'); }
  catch (e) { return null; }
}

/* --- one-time links --- */
function newToken(L, H, user, kind) {
  L.sql.exec('DELETE FROM acct_tokens WHERE exp < ? OR (user=? AND kind=?)', H.now(), user, kind);
  const t = H.rnd(32).toString('hex'); L.sql.exec('INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)', H.sha(t), user, kind, H.now() + TOKEN_MIN[kind] * 60e3); return t;
}
function readToken(L, H, t, kind) {
  if (typeof t !== 'string' || !/^[a-f0-9]{64}$/.test(t)) return null;
  const r = L.one('SELECT user, kind, exp FROM acct_tokens WHERE h=?', H.sha(t));
  return r && r.kind === kind && r.exp > H.now() ? r : null;
}
const useToken = (L, H, t) => L.sql.exec('DELETE FROM acct_tokens WHERE h=?', H.sha(t));

async function mail(L, H, to, subject, text) {
  const C = L.cfg(); if (!C.mail || !C.mail.user || !H.validEmail(to)) return false;
  try { await H.sendMail(C.mail, { to, fromName: 'Trivedi POS', subject, text }); return true; } catch (e) { L.log('email to', to, 'failed:', e && e.message); return false; }
}
// A friend's PdfStudio invite (invites table, friend: 'pdf') that can still be used.
function friendInvite(L, code) {
  const i = L.findInvite(code);
  return i && i.friend && !i.usedBy && !i.revoked && i.expires > Date.now() ? i : null;
}
function limit(L, key, max, ms, H) {
  L.acctHits = L.acctHits || {}; const t = H.now(), a = L.acctHits[key] = (L.acctHits[key] || []).filter(x => x > t - ms);
  if (a.length >= max) return true; a.push(t); return false;
}

/* --- no sign-in needed: sign up, confirm email, forgot / reset password --- */
export async function acctPublic(L, req, p, H, ip) {
  if (req.method !== 'POST' || !/^\/api\/(signup|signup\/verify|forgot|reset|reset\/check|hotel-join|hotel-allowed|friend\/check)$/.test(p)) return null;
  const j = H.json, b = await H.jbody(20000);

  if (p === '/api/hotel-allowed') {   // only index.js: is Hotel Desk switched off for the Trivedi account with this e-mail?
    const email = String(req.headers.get('x-tp-hotel-email') || '').trim().toLowerCase(); if (!H.validEmail(email)) return j(404, { error: 'Not found' });
    const u = L.findUser(email) || L.usersWithEmail(email)[0];
    return j(200, { allowed: !u || u.disabled ? true : appOn(u, 'hotel') });   // only the owner's "off" blocks; logins without a Trivedi account are not affected
  }
  if (p === '/api/hotel-join') {   // only index.js reaches this (it removes x-tp-hotel-* from browsers): a Hotel Desk login, already checked by Hotel Desk
    const email = String(req.headers.get('x-tp-hotel-email') || '').trim().toLowerCase();
    if (!H.validEmail(email)) return j(404, { error: 'Not found' });
    if (L.findUser(email) || L.emailTaken(email)) return j(200, { ok: true, existed: true });   // already has a Trivedi account: nothing to do
    if (H.goneBefore(email)) return j(200, { ok: true, existed: true });   // this person deleted their Trivedi account: do not make it again behind their back
    const bad = H.pwProblem(b.auth); if (bad || !H.validVault(b.vault) || H.pwProblem(b.recAuth)) return j(400, { error: 'Bad key data' });
    let name = ''; try { name = decodeURIComponent(req.headers.get('x-tp-hotel-name') || ''); } catch (e) { /* none */ }
    const u = { username: email, email, name: H.clip(name, 80) || email, admin: false, created: new Date().toISOString(), emailVerified: true, fromHotel: true, apps: { ...DEFAULT_APPS, pdf: false, draft: false, hotel: true }, vault: { pw: H.cleanWrap(b.vault.pw), rec: H.cleanWrap(b.vault.rec) } };
    const esc = await escrowSeal(L, H, b.dek); if (esc) u.escrow = esc;
    L.setPw(u, b.auth); L.setRec(u, b.recAuth); L.saveUser(u); L.log('Trivedi account made from a Hotel Desk login:', email);
    return j(200, { ok: true, made: true });
  }

  if (p === '/api/friend/check') {   // the sign-up page opened from a friend's PdfStudio invite: who invited them
    const inv = friendInvite(L, b.code);
    if (!inv) return j(410, { error: 'This invite link has expired or was already used. You can still create an account below.' });
    const by = L.findUser(inv.by);
    return j(200, { ok: true, from: by ? by.name || by.username : '', email: inv.sentTo });
  }

  if (p === '/api/signup') {
    const email = String(b.email || '').trim().toLowerCase(), username = email;
    if (!H.validEmail(email) || email.length > 100) return j(400, { error: 'Type your full email address.' });
    if (limit(L, 'su:' + ip, 5, 36e5, H) || limit(L, 'su:all', 60, 864e5, H)) return j(429, { error: 'Too many sign-ups right now. Try again later.' });
    const name = H.clip(b.name, 80).trim(); if (name.length < 2) return j(400, { error: 'Type your name.' });
    const old = L.findUser(username);
    if ((old && !(old.pending && !old.emailVerified)) || L.emailTaken(email, username)) return j(409, { error: 'There is already an account with this email. Sign in, or use "Forgot your password?".' });
    if (await H.stillGoing(username)) return j(409, { error: 'The old account with this email is still being removed. Try again in a few minutes.' });
    const bad = H.pwProblem(b.auth); if (bad) return j(400, { error: bad });
    if (!H.validVault(b.vault) || H.pwProblem(b.recAuth)) return j(400, { error: 'Bad key data. Reload the page and try again.' });
    const u = { username, email, name, admin: false, created: new Date().toISOString(), pending: true, emailVerified: false, signup: true, apps: { ...DEFAULT_APPS }, vault: { pw: H.cleanWrap(b.vault.pw), rec: H.cleanWrap(b.vault.rec) } };
    const esc = await escrowSeal(L, H, b.dek); if (esc) u.escrow = esc;
    const fr = b.friend ? friendInvite(L, b.friend) : null, inviter = fr && L.findUser(fr.by);
    if (fr && fr.sentTo === email && inviter && !inviter.disabled) {
      // Invited by a friend from PdfStudio (Dec 8, owner's request for Milan): the link came to this email, so the email is
      // confirmed, and the account is ready right away with PdfStudio (and DraftStudio) only. The owner gets a note and can
      // turn it off in Ledger Desk > Logins like any login.
      delete u.pending; u.emailVerified = true; u.invitedBy = inviter.username; u.approvedBy = inviter.username + ' (friend invite)'; u.approvedAt = u.created;
      L.setPw(u, b.auth); L.setRec(u, b.recAuth); L.saveUser(u);
      fr.usedBy = username; fr.usedAt = new Date().toISOString(); L.saveInvite(fr);
      L.log('sign-up from a friend invite:', username, 'invited by', inviter.username);
      for (const o of L.users().filter(x => x.admin && x.email && !x.disabled))
        await mail(L, H, o.email, 'New PdfStudio user: ' + name + ' (invited by ' + (inviter.name || inviter.username) + ')', name + ' (' + email + ') made an account from ' + (inviter.name || inviter.username) + '\'s PdfStudio invite. It is ready to use with PdfStudio only.\n\nTo turn it off or change the apps, open Ledger Desk > Logins:\n' + SITE + '/books/\n');
      return j(200, { ok: true, sent: false, ready: true });
    }
    L.setPw(u, b.auth); L.setRec(u, b.recAuth); L.saveUser(u);
    const t = newToken(L, H, username, 'verify');
    const sent = await mail(L, H, email, 'Confirm your email for Trivedi POS', 'Hello ' + name + ',\n\nThanks for signing up for a Trivedi POS account. Open this link to confirm your email address (it works for 24 hours):\n\n' + SITE + '/signin?verify=' + t + '\n\nAfter that, the owner will approve your account and you\'ll get another email.\n\nIf you didn\'t sign up, you can ignore this email.\n');
    L.log('sign-up:', username, sent ? '(confirm email sent)' : '(confirm email NOT sent)');
    return j(200, { ok: true, sent });
  }

  if (p === '/api/signup/verify') {
    const t = readToken(L, H, b.token, 'verify'), u = t && L.findUser(t.user);
    if (!u) return j(410, { error: 'This link has expired or was already used.' });
    useToken(L, H, b.token);
    if (!u.emailVerified) {
      u.emailVerified = true; L.saveUser(u); L.log('sign-up email confirmed:', u.username);
      for (const o of L.users().filter(x => x.admin && x.email && !x.disabled))
        await mail(L, H, o.email, 'New sign-up waiting: ' + u.name, u.name + ' (' + u.email + ') signed up for a Trivedi POS account and confirmed their email.\n\nApprove or deny it in Ledger Desk > Logins:\n' + SITE + '/books/\n');
    }
    return j(200, { ok: true, pending: !!u.pending, name: u.name });
  }

  if (p === '/api/forgot') {
    const id = String(b.email || '').trim().toLowerCase();
    if (!L.cfg().mail || !L.cfg().mail.user) return j(200, { ok: true, mailOff: true });
    if (limit(L, 'fg:' + ip, 10, 36e5, H)) return j(429, { error: 'Too many tries. Wait an hour and try again.' });
    let u = id.includes('@') ? (L.usersWithEmail(id)[0] || L.findUser(id)) : L.findUser(id);
    if (u && !u.disabled && !u.pending && u.email && !limit(L, 'fg:' + u.username, 3, 36e5, H)) {
      const t = newToken(L, H, u.username, 'reset');
      const want = String(b.next || ''), next = /^\/(hotel|books|math|pdfstudio|draft|pos|ai|flyfast|office|studio)\/[A-Za-z0-9_\-./]*$/.test(want) ? want : !appOn(u, 'books') && appOn(u, 'hotel') ? '/hotel/' : '';
      await mail(L, H, u.email, 'Reset your Trivedi POS password', 'Hello ' + (u.name || '') + ',\n\nSomeone asked to reset the password for your Trivedi POS account (' + u.email + ').\nOpen this link to choose a new password. It works for 30 minutes, one time:\n\n' + SITE + '/signin?reset=' + t + (next ? '&next=' + encodeURIComponent(next) : '') + '\n\nIf you didn\'t ask for this, ignore this email: your password stays the same.\n');
      L.log('password reset link sent:', u.username);
    }
    return j(200, { ok: true });   // the same answer either way, so nobody can test which emails have an account
  }

  if (p === '/api/reset/check' || p === '/api/reset') {
    if (limit(L, 'rs:' + ip, 30, 36e5, H)) return j(429, { error: 'Too many tries. Wait a while and try again.' });
    const t = readToken(L, H, b.token, 'reset'), u = t && L.findUser(t.user);
    if (!u || u.disabled || u.pending) return j(410, { error: 'This link has expired or was already used. Ask for a new one with "Forgot your password?".' });
    if (p === '/api/reset/check') return j(200, { username: u.username, name: u.name || u.username, dek: u.escrow ? await escrowOpen(L, H, u.escrow) : null });
    const bad = H.pwProblem(b.auth); if (bad) return j(400, { error: bad });
    if (b.vaultPw !== undefined && !H.validWrap(b.vaultPw)) return j(400, { error: 'Bad key data. Reload the page and try again.' });
    useToken(L, H, b.token);
    L.setPw(u, b.auth); delete u.mustChange;
    if (b.vaultPw) { u.vault = { pw: H.cleanWrap(b.vaultPw), rec: u.vault.rec }; delete u.needRecovery; }
    else u.needRecovery = true;   // no copy of the books key: the recovery code (or starting over) opens the books
    if (u.tfa && u.tfa.trusted) u.tfa.trusted = [];
    delete L.fails[u.username];   // a new password also lifts the "too many wrong passwords" wait for this login
    connForget(L, u.username, 'password reset by e-mail link');
    L.saveUser(u); L.dropSessionsOf(u.username); L.log(u.username, 'reset their password by email', b.vaultPw ? '(books reopened)' : '(books need the recovery code)');
    dropResetLinks(L, u.username); note(L, u.username, 'Your password was changed with a reset link sent to your e-mail.');
    await tell(L, H, u, 'Your Trivedi POS password was changed', 'Your password was changed on ' + siteDate() + ' with a reset link sent to this e-mail address.\n\n' + IF_NOT_YOU);
    return j(200, { ok: true, username: u.username });   // the page then signs in normally (two-step sign-in still applies)
  }
  return null;
}

/* --- move an old user name (e.g. "raj") to the person's email as the sign-in name --- */
// The password check and the recovery-code check are both made with the user name, so the browser sends new ones
// (made with the same password and a NEW recovery code). Everything owned under the old name moves to the new one.
function renameEverywhere(L, from, to) {
  const x = (q, ...a) => L.sql.exec(q, ...a);
  x('UPDATE sessions SET user=? WHERE user=?', to, from);
  x('UPDATE usettings SET username=? WHERE username=?', to, from);
  x('UPDATE tai_conn SET user=? WHERE user=?', to, from);   // connected Gmail / calendar follow too
  for (const t of ['tai_priv', 'tai_gone', 'tai_jobdel']) x('UPDATE ' + t + ' SET user=? WHERE user=?', to, from);
  x('UPDATE tai_chat SET user=? WHERE user=?', to, from); x('UPDATE tai_proj SET user=? WHERE user=?', to, from);   // TrivediAI saved chats follow the new sign-in name
  x('UPDATE companies SET owner=? WHERE owner=?', to, from);
  for (const r of L.rows('SELECT file, keys FROM companies')) {
    const k = JSON.parse(r.keys); let ch = false;
    if (k.owner === from) { k.owner = to; ch = true; }
    if (k.members && k.members[from]) { k.members[to] = k.members[from]; delete k.members[from]; ch = true; }
    if (k.members) for (const m of Object.values(k.members)) if (m && m.by === from) { m.by = to; ch = true; }
    if (ch) x('UPDATE companies SET keys=? WHERE file=?', JSON.stringify(k), r.file);
  }
  x('UPDATE store_members SET user=? WHERE user=?', to, from);
  x('UPDATE store_members SET added_by=? WHERE added_by=?', to, from);
  x('UPDATE stores SET owner=? WHERE owner=?', to, from);
  x('UPDATE pos_push_sub SET user=? WHERE user=?', to, from); x('UPDATE pos_push_pref SET user=? WHERE user=?', to, from);   // the phone app's notifications follow too
  x('UPDATE conflicts SET username=? WHERE username=?', to, from);
  try { x('UPDATE math_scores SET user=? WHERE user=?', to, from); x('UPDATE math_kids SET user=? WHERE user=?', to, from); } catch (e) { /* no math tables */ }
  x('DELETE FROM acct_tokens WHERE user=?', from);
  x('UPDATE acct_activity SET user=? WHERE user=?', to, from);
  for (const r of L.rows('SELECT id, hash, data FROM invites')) {
    const i = JSON.parse(r.data); let ch = false;
    if (i.by === from) { i.by = to; ch = true; } if (i.usedBy === from) { i.usedBy = to; ch = true; }
    if (ch) x('UPDATE invites SET data=? WHERE id=?', JSON.stringify(i), r.id);
  }
  for (const u of L.users()) if (u.invitedBy === from || u.approvedBy === from) { if (u.invitedBy === from) u.invitedBy = to; if (u.approvedBy === from) u.approvedBy = to; L.saveUser(u); }
}

/* --- signed in: keep the books-key copy; app switches --- */
// The saved copy of a login's books key, for the moment right after a password reset (the person is signed in with the temporary password and
// picks a new one; the books open again with it). Since Dec 15 2026 this replaces the recovery code (owner's decision). null = no copy was ever saved.
export async function escrowDekOf(L, H, u) { return u && u.escrow ? await escrowOpen(L, H, u.escrow) : null; }

export async function acctUser(L, req, p, me, H) {
  if (p === '/api/my-access' && req.method === 'GET') {   // My account page (index.js adds Hotel Desk): what this person can open here. Names, ids and roles only, no books or sales.
    const apps = appsOf(me), out = { user: { name: me.name || me.username, email: String(me.email || (String(me.username).includes('@') ? me.username : '')).trim().toLowerCase() }, apps, companies: [], stores: [] };
    if (apps.books) { try { out.companies = L.listCompanies(me).map(c => ({ file: c.file, role: c.role, ownerName: c.ownerName, own: c.owner === me.username, hdr: c.hdr || null, key: c.key || null })); } catch (e) { out.companiesError = true; } }
    if (apps.pos) { try { out.stores = L.rows('SELECT s.id, s.name, m.role, m.wrapped FROM store_members m JOIN stores s ON s.id=m.store_id WHERE m.user=? ORDER BY s.name', me.username).map(r => ({ storeId: r.id, name: r.name, role: r.role, pending: !r.wrapped })); } catch (e) { out.storesError = true; } }
    return H.json(200, out);
  }
  if (p === '/api/friends' && req.method === 'GET') {   // PdfStudio "Invite a friend": the invites this person sent
    const list = L.invites().filter(i => i.friend && i.by === me.username).reverse().slice(0, 30)
      .map(i => ({ email: i.sentTo, sent: i.created, status: i.usedBy ? 'joined' : i.revoked ? 'cancelled' : i.expires < H.now() ? 'expired' : 'waiting' }));
    return H.json(200, { invites: list, canEmail: !!(L.cfg().mail && L.cfg().mail.user) });
  }
  if (p === '/api/friends/invite' && req.method === 'POST') {   // PdfStudio "Invite a friend": email a friend a sign-up + download link from this person
    if (!appOn(me, 'pdf')) return H.json(403, { error: 'PdfStudio is not turned on for your account.' });
    const b = await H.jbody(4000), email = String(b.email || '').trim().toLowerCase(), note = H.clip(String(b.note || ''), 500).trim();
    if (!H.validEmail(email) || email.length > 100) return H.json(400, { error: 'Type your friend\'s full email address.' });
    const myEmail = String(me.email || (String(me.username).includes('@') ? me.username : '')).trim().toLowerCase();
    if (email === myEmail) return H.json(400, { error: 'That is your own email.' });
    if (L.findUser(email) || L.emailTaken(email)) return H.json(409, { error: 'This person already has an account. They can sign in to PdfStudio with it.' });
    const C = L.cfg(); if (!C.mail || !C.mail.user) return H.json(503, { error: 'Invites can\'t be emailed right now (the website\'s email is not set up). Ask the owner.' });
    if (limit(L, 'fi:' + me.username, 10, 864e5, H) || limit(L, 'fi:all', 200, 864e5, H)) return H.json(429, { error: 'You sent a lot of invites today. Try again tomorrow.' });
    if (limit(L, 'fi:' + me.username + ':' + email, 2, 864e5, H)) return H.json(429, { error: 'You already invited this person today.' });
    const old = L.invites().filter(i => i.friend && i.sentTo === email && !i.usedBy && !i.revoked);
    for (const i of old) { i.revoked = true; L.saveInvite(i); }   // a new invite replaces an older one to the same person
    const code = H.rnd(24).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const inv = { id: H.rnd(6).toString('hex'), hash: H.sha(code), name: '', note: 'PdfStudio: invite from a friend', by: me.username, created: new Date().toISOString(), expires: H.now() + 14 * 864e5, sentTo: email, friend: 'pdf' };
    L.saveInvite(inv);
    const who = me.name || me.username, link = SITE + '/signin?signup=1&friend=' + code + '&next=' + encodeURIComponent('/pdfstudio/app/');
    const text = 'Hi,\n\n' + who + (myEmail ? ' (' + myEmail + ')' : '') + ' invited you to try PdfStudio, a PDF editor: edit text, fill in and sign forms, combine and split files, scan with your phone, and send documents for signature.\n\n'
      + (note ? who + ' wrote: "' + note + '"\n\n' : '')
      + '1. Create your free account (this link works for 14 days):\n' + link + '\n\n'
      + '2. Use it in your web browser:\n' + SITE + '/pdfstudio/app/\n\n'
      + '   or download it for Windows (and see the phone app):\n' + SITE + '/pdfstudio/\n\n'
      + 'Sign in with the email and password you choose.\n\n' + (myEmail ? 'Questions? Just reply to this email to reach ' + who + '.\n' : '');
    try { await H.sendMail(C.mail, { to: email, fromName: who + ' via PdfStudio', replyTo: myEmail || undefined, subject: who + ' invited you to try PdfStudio', text }); }
    catch (e) { inv.revoked = true; L.saveInvite(inv); L.log('friend invite email to', email, 'failed:', e && e.message); return H.json(502, { error: 'The email could not be sent. Try again later.' }); }
    inv.sentAt = new Date().toISOString(); L.saveInvite(inv);
    L.log(me.username, 'invited a friend to PdfStudio:', email);
    return H.json(200, { ok: true, email });
  }
  if (p === '/api/me/rename/code' && req.method === 'POST') {   // a different email than the one on file: prove it with a code
    const b = await H.jbody(2000), email = String(b.email || '').trim().toLowerCase();
    if (!H.validEmail(email) || email.length > 100) return H.json(400, { error: 'Type your full email address.' });
    if (L.findUser(email) || L.emailTaken(email, me.username)) return H.json(409, { error: 'Another account already uses this email.' });
    if (limit(L, 'rn:' + me.username, 5, 36e5, H)) return H.json(429, { error: 'Too many codes. Wait an hour and try again.' });
    const code = String(100000 + (H.rnd(4).readUInt32BE(0) % 900000));
    L.renameCodes = L.renameCodes || {}; L.renameCodes[me.username] = { email, h: H.sha(code + '|' + me.username), exp: H.now() + 15 * 60e3, tries: 0 };
    if (!(await mail(L, H, email, 'Your Trivedi POS code: ' + code, 'Your code to make ' + email + ' your Trivedi POS sign-in name is ' + code + '\n\nIt works for 15 minutes. If you didn\'t ask for this, ignore this email.\n'))) return H.json(502, { error: 'The email could not be sent. Try again later.' });
    return H.json(200, { ok: true });
  }
  if (p === '/api/me/rename' && req.method === 'POST') {
    const b = await H.jbody(8000), from = me.username, email = String(b.email || '').trim().toLowerCase();
    if (from.includes('@')) return H.json(400, { error: 'You already sign in with your email.' });
    if (!H.validEmail(email) || email.length > 100) return H.json(400, { error: 'Type your full email address.' });
    if (!L.checkPw(me, b.auth)) return H.json(400, { error: 'Your password is not right.' });
    if (H.pwProblem(b.newAuth) || H.pwProblem(b.recAuth) || !H.validWrap(b.vaultRec)) return H.json(400, { error: 'Bad key data. Reload the page and try again.' });
    if (L.findUser(email) || L.emailTaken(email, from)) return H.json(409, { error: 'Another account already uses this email.' });
    if (email !== String(me.email || '').toLowerCase()) {   // not the email on file: needs the emailed code
      const c = (L.renameCodes || {})[from];
      if (!c || c.exp < H.now() || c.email !== email) return H.json(400, { error: 'Ask for a code first (it works for 15 minutes).' });
      if (H.sha(String(b.code || '').replace(/\D/g, '') + '|' + from) !== c.h) { if (++c.tries >= 5) delete L.renameCodes[from]; return H.json(400, { error: 'That code isn\'t right.' }); }
      delete L.renameCodes[from];
    }
    const u = { ...me, username: email, email, formerUsernames: [...(me.formerUsernames || []), from].slice(-5) };
    L.setPw(u, b.newAuth); L.setRec(u, b.recAuth); u.vault = { pw: u.vault.pw, rec: H.cleanWrap(b.vaultRec) };
    L.sql.exec('DELETE FROM users WHERE username=?', from); L.saveUser(u);
    renameEverywhere(L, from, email);
    L.log(from, 'now signs in as', email);
    return H.json(200, { ok: true, username: email });
  }
  if (p === '/api/me/escrow' && req.method === 'POST') {
    const b = await H.jbody(2000), box = await escrowSeal(L, H, b.dek);
    if (!box) return H.json(400, { error: 'Bad key data' });
    me.escrow = box; L.saveUser(me); return H.json(200, { ok: true });
  }
  if (/^\/api\/(companies|books|share)(\/|$)/.test(p) && !appOn(me, 'books')) return H.json(403, { error: 'Ledger Desk is turned off for this login. Ask the owner to turn it on.' });
  if (p.startsWith('/api/pos/') && !appOn(me, 'pos')) return H.json(403, { error: 'The Store POS back office is turned off for this login. Ask the owner to turn it on.' });
  return null;
}

/* --- owner: send someone a reset link --- */
// The only reset the owner has. The link goes to the e-mail address the person themselves put on their login; the owner is never
// shown it, and there is no way for the owner to change that address.
async function ownerResetLink(L, u, me, H) {
  const j = H.json, who = u.name || u.username, to = emailFor(u);
  if (u.username === me.username) return j(400, { error: 'For your own login, use "Change password" or "Forgot your password?".' });
  if (u.pending) return j(400, { error: 'This sign-up is still waiting. Approve it first.' });
  if (u.disabled) return j(400, { error: 'This login is turned off. Turn it on first.' });
  if (!H.validEmail(to)) return j(400, { error: who + ' has no e-mail address, so a link cannot be sent. They can add one in My account while signed in. A store staff login with no books can be deleted and invited again.' });
  if (!L.cfg().mail || !L.cfg().mail.user) return j(503, { error: 'The website\'s e-mail is not set up, so a link cannot be sent. Set it up in Ledger Desk > Logins > Email for invites.' });
  if (limit(L, 'ol:' + u.username, 3, 36e5, H)) return j(429, { error: 'Three links were already sent to this person in the last hour. Ask them to check their e-mail, also the spam folder.' });
  const t = newToken(L, H, u.username, 'reset');
  const sent = await tell(L, H, u, 'Reset your Trivedi POS password (sent by the site owner)',
    'The site owner sent you a password reset link on ' + siteDate() + '. Your password has not been changed.\n\nOpen this link to choose a new password. It works for 30 minutes, one time:\n\n' + SITE + '/signin?reset=' + t + '\n\nIf you did not ask for this, ignore this e-mail: your password stays the same. You can see it listed under "Sign-in activity" at ' + SITE + '/account.\n');
  if (!sent) { useToken(L, H, t); return j(502, { error: 'The e-mail could not be sent. Nothing was changed. Try again later.' }); }
  note(L, u.username, 'The site owner sent a password reset link to your e-mail.');
  L.log(me.username, 'sent a password reset link to', u.username);
  return j(200, { ok: true });
}

/* --- owner: approve / deny sign-ups, app switches --- */
export async function acctAdmin(L, req, p, me, H) {
  if (req.method !== 'POST' || !/^\/api\/admin\/(approve|deny|apps|reset-link)$/.test(p)) return null;
  const j = H.json, b = await H.jbody(4000), u = L.findUser(b.username);
  if (!u) return j(404, { error: 'No such login' });
  if (p === '/api/admin/reset-link') return ownerResetLink(L, u, me, H);
  if (u.admin) return j(400, { error: 'An owner login always has every app.' });
  if (p === '/api/admin/deny') {
    if (!u.pending) return j(400, { error: 'Only a sign-up that is waiting can be denied. Use "Turn off" or "Delete" instead.' });
    L.sql.exec('DELETE FROM users WHERE username=?', u.username); L.sql.exec('DELETE FROM acct_tokens WHERE user=?', u.username);
    L.log(me.username, 'denied sign-up', u.username); return j(200, { ok: true });
  }
  const apps = cleanApps(b.apps, appsOf(u));
  if (b.apps && b.apps.ai === false && b.apps.aimedia !== true) apps.aimedia = false;   // TrivediAI switched off: its pictures switch goes off with it
  u.apps = apps; if (apps.books) delete u.posOnly; else u.posOnly = true;
  if (p === '/api/admin/approve') {
    if (!u.pending) return j(400, { error: 'This login is already approved.' });
    delete u.pending; u.approvedBy = me.username; u.approvedAt = new Date().toISOString(); L.saveUser(u);
    const names = { books: 'Ledger Desk', pos: 'Store POS back office', pdf: 'PdfStudio', draft: 'DraftStudio', math: 'Kids Math', hotel: 'Hotel Desk', fly: 'FlyFast', ai: 'TrivediAI', aimedia: 'TrivediAI pictures, video and ads', aicode: 'TrivediAI coding (build websites and apps)', aidesk: 'TrivediAI desktop helpers (browser and computer control)' };
    const on = APPS.filter(k => apps[k]).map(k => names[k]);
    await mail(L, H, u.email, 'Your Trivedi POS account is ready', 'Hello ' + u.name + ',\n\nYour Trivedi POS account was approved' + (on.length ? '. You can use: ' + on.join(', ') : '') + '.\n\nSign in with your email and password here:\n' + SITE + '/signin?next=/account\n');
    L.log(me.username, 'approved sign-up', u.username, 'apps:', on.join(', ')); return j(200, { ok: true });
  }
  L.saveUser(u); L.log(me.username, 'changed apps for', u.username); return j(200, { ok: true, apps: appsOf(u) });
}
