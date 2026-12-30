// The website keeps no copy of anybody's books key (Dec 22 2026, owner's rule: nobody's bookkeeping is opened to him or anyone else).
// Logins made before this still have the old copy (u.escrow) until that person saves a recovery code; in the same step the copy is
// erased and u.noCopy records it. A copy is never accepted again (accounts.js answers 410).
// The browser side of the step is ledger/app/keys.js.
//
// What this adds to a login (all inside users.data, so it moves with the login on a sign-in name change):
//   noCopy {at,id}  a recovery code has been saved; id says which one (two screens can't both win)
//   hadCopy         the date a copy of this key stopped being kept on the website (never removed: old backups of the database may hold it)
//   recName         the sign-in name the current recovery code's check value was made with (only after a sign-in name change)
//   renewCode       save a new code (the sign-in name changed); the old one keeps working until the new one is typed back
//   setAside[]      books set aside by "I lost my recovery code": the old locks, so they can be opened again with the old code
// and inside companies.keys: members[name].again = this person started over; the company owner has to give access again.
//
// OFF SWITCH (cloud/README.md): the setting BOOKS_CODE_STEP = "off" stops the website asking anyone for the step. Nothing saved is
// lost and no copy is ever taken back.

import { note } from './privacy.js';

export const TAKEN = 'A recovery code was already saved on another device. Use that one.';
export const saved = u => !!(u && u.noCopy && !u.escrow);
export const codeId = u => (u && u.noCopy ? u.noCopy.id || u.noCopy.at : null);
export const stepOn = L => !/^(off|0|false|no)$/i.test(String((L.env && L.env.BOOKS_CODE_STEP) || 'on').trim());
// should this person be asked to save a code (whether they have books is the caller's question)
export const askForCode = (L, u) => stepOn(L) && (!saved(u) || !!u.renewCode);

// Which sentence is true for this person, and (when a copy ever existed) until when.
// 'only-you' | 'shared' (only you and the people you share with) | 'had-copy' (no copy now; one existed, for them or for someone
// they share with) | 'shared-copy' (someone you share with has not saved a code, so the website can still open what you share) |
// 'copy' (the website still holds a copy of your key) | 'no-code' (no copy, but no saved recovery code either).
export function booksPrivacyOf(L, u) {
  if (u.escrow) return { state: 'copy', until: '' };
  if (!u.noCopy) return { state: 'no-code', until: '' };
  let shared = false, open = false, until = u.hadCopy || '';
  for (const r of L.rows('SELECT owner, keys FROM companies')) {
    if (r.owner.startsWith('#locked:')) continue;
    const m = JSON.parse(r.keys).members || {};
    if (r.owner !== u.username && !(m[u.username] && m[u.username].key)) continue;
    for (const [name, x] of Object.entries(m)) {
      if (name === u.username || !x.key) continue;
      const o = L.findUser(name); if (!o) continue;
      shared = true;
      if (o.escrow) open = true;
      else if (o.hadCopy && o.hadCopy > until) until = o.hadCopy;
    }
  }
  return { state: open ? 'shared-copy' : until ? 'had-copy' : shared ? 'shared' : 'only-you', until };
}
export const booksPrivacy = (L, u) => booksPrivacyOf(L, u).state;

// The owner sees only a number: how many people who have books have not saved a recovery code yet.
export const waitingCount = L => L.users().filter(u => u.vault && !u.pending && !saved(u) && L.hasBooks(u.username)).length;
// And the old copies that will not go by themselves: people with no books are never asked for a code, and the copy still opens the
// keys of the stores they belong to. Counted (only a number) so the owner knows they are there; nothing is erased for them.
export const otherCopiesCount = L => L.users().filter(u => u.escrow && !L.hasBooks(u.username)).length;

/* ---------- books set aside after "I lost my recovery code" ---------- */
const namesOf = (L, me) => [me.username, ...(me.formerUsernames || []).filter(n => !L.findUser(n))];
function setAsideOf(L, me) {
  const out = [];
  for (const s of me.setAside || []) {
    if (!s.rec || !s.priv) continue;
    const companies = [];
    for (const n of namesOf(L, me)) {
      for (const r of L.rows('SELECT file, keys, hdr FROM companies WHERE owner=?', '#locked:' + n + ':' + s.stamp)) {
        const m = JSON.parse(r.keys).members || {}, mine = m[me.username] || m[n];
        companies.push({ file: r.file, key: mine ? mine.key : null, hdr: r.hdr ? JSON.parse(r.hdr) : null });
      }
    }
    if (companies.length) out.push({ stamp: s.stamp, rec: s.rec, pw: s.pw || null, priv: s.priv, companies });
  }
  return out;
}
export const setAsideCount = (L, me) => setAsideOf(L, me).reduce((n, s) => n + s.companies.length, 0);

/* ---------- "I lost my recovery code" ---------- */
// A new key. The old books are set aside, never deleted: the old key pair and the old locks (recovery code and password) are kept
// with the login, so nothing that could still open them is thrown away. Companies other people share with this person are not handed
// back by itself: the company's owner has to say yes again (somebody who only got into the e-mail must not get them).
export function startOver(L, me, stamp) {
  if (me.vault) (me.setAside = me.setAside || []).push({ stamp, rec: me.vault.rec, pw: me.vault.pw || null, pub: me.pub || null, priv: me.priv || null });
  if (me.escrow) me.hadCopy = new Date().toISOString();
  delete me.pub; delete me.priv; delete me.escrow; delete me.noCopy; delete me.recName; delete me.renewCode;
  for (const r of L.rows('SELECT file, owner, keys FROM companies')) {
    if (r.owner === me.username || r.owner.startsWith('#locked:')) continue;
    const k = JSON.parse(r.keys), m = k.members && k.members[me.username];
    if (m && m.role !== 'owner') { m.key = null; m.again = new Date().toISOString(); L.writeKeys(r.file, k); }
  }
  // Store keys: their locked copy is for the old key pair, so it is dropped. The store PC (or another owner's browser) makes a new one.
  L.sql.exec('UPDATE store_members SET wrapped=NULL WHERE user=?', me.username);
}

// A sign-in name change keeps the saved recovery code working: its check value was made with the old name (remembered), and the new
// code replaces it only when it has been saved and typed back.
export function keepCodeOnRename(u, from) {
  u.recName = u.recName || from;
  if (u.noCopy) u.renewCode = true;
}

export async function ownKeyUser(L, req, p, me, H) {
  if (p === '/api/setaside' && req.method === 'GET') return H.json(200, { sets: setAsideOf(L, me) });
  if (p === '/api/setaside/restore' && req.method === 'POST') return restoreSetAside(L, me, H);
  if (p === '/api/me/rewrap' && req.method === 'POST') return rewrap(L, me, H);
  if (p !== '/api/me/own-key' || req.method !== 'POST') return null;
  const b = await H.jbody(4000), locked = L.lockedFor(me.username);
  if (locked) return H.json(429, { error: locked });
  if (!L.checkPw(me, b.auth)) { L.noteFail(me.username); return H.json(400, { error: 'Your password is not right.' }); }
  if (H.pwProblem(b.recAuth) || !H.validWrap(b.vaultRec)) return H.json(400, { error: 'Bad key data. Reload the page and try again.' });
  const u = L.findUser(me.username);
  if (b.name !== u.username) return H.json(409, { error: 'Your sign-in name changed. Reload this page.' });
  // the very same code again (the answer to the first try got lost): nothing to change
  if (saved(u) && !u.renewCode && u.vault.rec.ct === b.vaultRec.ct && L.checkRec(u, b.recAuth)) return H.json(200, { ok: true, erased: true, ...privacyAnswer(L, u) });
  // A second code never silently replaces the first: only "New recovery code" (replace) or a name change (renewCode) may, and only
  // from a screen that saw the code that is saved right now.
  if ((saved(u) && !u.renewCode && b.replace !== true) || (b.seen || null) !== codeId(u)) return H.json(409, { error: TAKEN, taken: true });
  L.setRec(u, b.recAuth); u.vault = { pw: u.vault.pw, rec: H.cleanWrap(b.vaultRec) };
  const at = new Date().toISOString();
  if (u.escrow) u.hadCopy = at;
  delete u.escrow; delete u.recName; delete u.renewCode;
  u.noCopy = { at, id: H.rnd(8).toString('hex') };
  L.saveUser(u);
  const stored = L.findUser(me.username);   // read it back: say "erased" only when it is
  if (!saved(stored)) return H.json(500, { error: 'The copy could not be erased. Try again.' });
  note(L, me.username, 'You saved a recovery code. The website keeps no copy of your books key.');
  L.log(me.username, 'saved a recovery code; the website keeps no copy of their books key');
  return H.json(200, { ok: true, erased: true, ...privacyAnswer(L, stored) });
}
const privacyAnswer = (L, u) => { const x = booksPrivacyOf(L, u); return { privacy: x.state, until: x.until }; };

// The same books key, locked again with the same password using more rounds (vault.js), the next time the password is typed.
async function rewrap(L, me, H) {
  const b = await H.jbody(4000), locked = L.lockedFor(me.username);
  if (locked) return H.json(429, { error: locked });
  if (!L.checkPw(me, b.auth)) { L.noteFail(me.username); return H.json(400, { error: 'Your password is not right.' }); }
  if (!H.validWrap(b.vaultPw)) return H.json(400, { error: 'Bad key data. Reload the page and try again.' });
  const u = L.findUser(me.username);
  if (!u.vault || b.vaultPw.iter <= u.vault.pw.iter) return H.json(200, { ok: true, changed: false });
  u.vault = { pw: H.cleanWrap(b.vaultPw), rec: u.vault.rec }; L.saveUser(u);
  return H.json(200, { ok: true, changed: true });
}

// Set-aside books come back once the person's browser has opened them with the old code and locked each company's key for them again.
async function restoreSetAside(L, me, H) {
  const b = await H.jbody(200000), locked = L.lockedFor(me.username);
  if (locked) return H.json(429, { error: locked });
  if (!L.checkPw(me, b.auth)) { L.noteFail(me.username); return H.json(400, { error: 'Your password is not right.' }); }
  if (!me.pub) return H.json(400, { error: 'Open Ledger Desk once, then try again.' });
  const u = L.findUser(me.username), entry = (u.setAside || []).find(s => s.stamp === b.stamp), list = Array.isArray(b.files) ? b.files.slice(0, 200) : [];
  const set = setAsideOf(L, u).find(s => s.stamp === b.stamp);
  if (!entry || !set || !list.length) return H.json(404, { error: 'Those books were not found.' });
  if (list.some(f => !set.companies.some(c => c.file === f.file) || !/^[A-Za-z0-9+/=]{100,1200}$/.test(String(f.key || '')))) return H.json(400, { error: 'Bad key data. Reload the page and try again.' });
  L.ctx.storage.transactionSync(() => {
    for (const f of list) {
      const k = JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', f.file).keys);
      let old = null;
      for (const n of namesOf(L, u)) if (k.members[n]) { old = k.members[n]; delete k.members[n]; }
      (entry.restored = entry.restored || {})[f.file] = old && old.key;   // the old lock is kept, never thrown away
      k.owner = u.username; k.members[u.username] = { key: f.key, role: 'owner', added: (old && old.added) || new Date().toISOString() };
      L.sql.exec('UPDATE companies SET owner=?, keys=? WHERE file=?', u.username, JSON.stringify(k), f.file);
    }
    L.saveUser(u);
  });
  L.log(u.username, 'opened set-aside books again with the old recovery code:', list.length);
  return H.json(200, { ok: true, restored: list.length });
}
