// Privacy rules for Trivedi logins (Dec 21 2026). The owner's rule: nobody's bookkeeping is opened to him or anyone else.
// - "Sign-in activity": the list each person sees in My account of what happened to their sign-in (resets, password changes).
// - The owner can no longer choose a password for someone. He can only send a reset link to the person's own e-mail (accounts.js).
// - After the owner resets someone's two-step sign-in, their books stay locked until they sign in and confirm with their password.
const KEEP = 100;   // entries kept per person
const SITE = 'https://trivedipos.com';

export function privacyInit(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS acct_activity(id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, at INTEGER NOT NULL, what TEXT NOT NULL)');
}
export function note(L, user, what) {
  L.sql.exec('INSERT INTO acct_activity(user, at, what) VALUES(?,?,?)', user, Date.now(), String(what).slice(0, 300));
  L.sql.exec('DELETE FROM acct_activity WHERE user=? AND id NOT IN (SELECT id FROM acct_activity WHERE user=? ORDER BY id DESC LIMIT ' + KEEP + ')', user, user);
}
export const activityOf = (L, user) => L.rows('SELECT at, what FROM acct_activity WHERE user=? ORDER BY id DESC LIMIT ' + KEEP, user);
// Reset links that have not been used stop working (the password was changed some other way, or the e-mail address changed).
export const dropResetLinks = (L, user) => L.sql.exec("DELETE FROM acct_tokens WHERE user=? AND kind='reset'", user);

export const siteDate = (t = Date.now()) => new Date(t).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' Central time';
export const emailFor = u => String(u.email || (String(u.username).includes('@') ? u.username : '')).trim();

// The e-mail address this account PROVED is its own (a code or link sent to it came back), '' when it never did. Used for private
// hotels (hotel-dir.js /auth/sso): an address the site admin typed, or one copied from another sign-in, is not proof.
export function emailProved(u) {
  const e = emailFor(u).toLowerCase(); if (!e) return '';
  if (String(u.emailProof || '').toLowerCase() === e) return e;
  if (u.signup && u.emailVerified) return e;   // signed up and opened the link sent there (an address only changes later with a code, which sets emailProof)
  if (u.tfa && u.tfa.method === 'email' && String(u.email || '').toLowerCase() === e && !u.posOnly && !u.fromHotel) return e;   // signs in with codes sent there
  return '';
}

// E-mails the person about their own sign-in. Returns false when it could not be sent.
export async function tell(L, H, u, subject, text) {
  const C = L.cfg(), to = emailFor(u);
  if (!C.mail || !C.mail.user || !H.validEmail(to)) return false;
  try { await H.sendMail(C.mail, { to, fromName: 'Trivedi POS', subject, text: 'Hello ' + (u.name || u.username) + ',\n\n' + text }); return true; }
  catch (e) { L.log('email to', to, 'failed:', e && e.message); return false; }
}
export const IF_NOT_YOU = 'If you did not ask for this, tell the site owner, then change your password at ' + SITE + '/account. You can see what happened under "Sign-in activity" there.\n';

// The owner is about to turn off someone's two-step sign-in (people lose phones). The caller saves the user.
export function ownerReset2fa(L, u, me, H) {
  if (u.username === me.username) return false;
  u.booksHold = true;
  note(L, u.username, 'The site owner reset your two-step sign-in. Your books stay locked until you confirm with your password.');
  L.log(me.username, 'reset two-step sign-in of', u.username);
  const C = L.cfg(), can = !!(C.mail && C.mail.user) && H.validEmail(emailFor(u));
  L.ctx.waitUntil(tell(L, H, u, 'Your sign-in was reset by the site owner',
    'Your sign-in was reset by the site owner on ' + siteDate() + '.\n\nTwo-step sign-in (the extra code) was turned off. Your password was not changed. Your books stay locked until you sign in and confirm with your password.\n\n' + IF_NOT_YOU));
  return can;
}

const BOOKS = /^\/api\/(companies|books|share|attach)(\/|$)/;   // every route that reads or changes company books
// Signed-in routes: the activity list, the "confirm it's you" step, and the lock that step opens.
export async function privacyUser(L, req, p, me, H) {
  if (p === '/api/me/activity' && req.method === 'GET') return H.json(200, { activity: activityOf(L, me.username) });
  if (p === '/api/me/confirm' && req.method === 'POST') {
    const b = await H.jbody(2000), locked = L.lockedFor(me.username);
    if (locked) return H.json(429, { error: locked });
    if (!L.checkPw(me, b.auth)) { L.noteFail(me.username); return H.json(400, { error: 'Your password is not right.' }); }
    const u = L.findUser(me.username);
    if (u.booksHold) { delete u.booksHold; L.saveUser(u); note(L, u.username, 'You confirmed your password. Your books were unlocked again.'); }
    return H.json(200, { ok: true });
  }
  if (me.booksHold && BOOKS.test(p)) return H.json(403, { error: 'Your two-step sign-in was reset by the site owner. Confirm your password in Ledger Desk to open your books.', confirmNeeded: true });
  return null;
}
