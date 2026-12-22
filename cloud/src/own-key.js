// "Only you can open your books" (Dec 22 2026, owner's rule: nobody's bookkeeping is opened to him or anyone else).
// The website no longer receives or keeps a copy of anybody's books key. Logins made before this still have the old copy (u.escrow)
// until that person saves a recovery code; in the same step the copy is erased and u.noCopy records it. It is never accepted again.
// The browser side of the step is ledger/app/keys.js.

import { note } from './privacy.js';

export const saved = u => !!(u && u.noCopy && !u.escrow);

// Which sentence is true for this person. 'only-you' | 'shared' (only you and the people you share with) |
// 'shared-copy' (someone you share with has not saved a code, so the website can still open what you share) |
// 'copy' (the website still holds a copy of your key) | 'no-code' (no copy, but no saved recovery code either).
export function booksPrivacy(L, u) {
  if (u.escrow) return 'copy';
  if (!u.noCopy) return 'no-code';
  let shared = false;
  for (const r of L.rows('SELECT owner, keys FROM companies')) {
    if (r.owner.startsWith('#locked:')) continue;
    const m = JSON.parse(r.keys).members || {};
    if (r.owner !== u.username && !(m[u.username] && m[u.username].key)) continue;
    for (const [name, x] of Object.entries(m)) {
      if (name === u.username || !x.key) continue;
      const o = L.findUser(name); if (!o) continue;
      if (o.escrow) return 'shared-copy';
      shared = true;
    }
  }
  return shared ? 'shared' : 'only-you';
}

// The owner sees only a number: how many people who have books have not saved a recovery code yet.
export const waitingCount = L => L.users().filter(u => u.vault && !u.pending && !saved(u) && L.hasBooks(u.username)).length;

// The person typed part of the new code back in their browser. Only now is the website's copy of their key erased.
export async function ownKeyUser(L, req, p, me, H) {
  if (p !== '/api/me/own-key' || req.method !== 'POST') return null;
  const b = await H.jbody(4000), locked = L.lockedFor(me.username);
  if (locked) return H.json(429, { error: locked });
  if (!L.checkPw(me, b.auth)) { L.noteFail(me.username); return H.json(400, { error: 'Your password is not right.' }); }
  if (H.pwProblem(b.recAuth) || !H.validWrap(b.vaultRec)) return H.json(400, { error: 'Bad key data. Reload the page and try again.' });
  const u = L.findUser(me.username);
  L.setRec(u, b.recAuth); u.vault = { pw: u.vault.pw, rec: H.cleanWrap(b.vaultRec) };
  delete u.escrow; u.noCopy = { at: new Date().toISOString() };
  L.saveUser(u);
  const stored = L.findUser(me.username);   // read it back: say "erased" only when it is
  if (!saved(stored)) return H.json(500, { error: 'The copy could not be erased. Try again.' });
  note(L, me.username, 'You saved a recovery code. The website erased its copy of your books key.');
  L.log(me.username, 'saved a recovery code; the website copy of their books key is erased');
  return H.json(200, { ok: true, erased: true, privacy: booksPrivacy(L, stored) });
}

// "I lost my recovery code": a new key. The old books are set aside, never deleted: the old key pair and the old recovery-code
// lock are kept with the login, so nothing that could still open them is thrown away. Companies and stores that other people share
// with this person wait for those people's browsers to hand over the key again.
export function startOver(L, me, stamp) {
  if (me.vault) (me.setAside = me.setAside || []).push({ stamp, rec: me.vault.rec, pub: me.pub || null, priv: me.priv || null });
  delete me.pub; delete me.priv; delete me.escrow; delete me.noCopy;
  for (const r of L.rows('SELECT file, owner, keys FROM companies')) {
    if (r.owner === me.username || r.owner.startsWith('#locked:')) continue;
    const k = JSON.parse(r.keys), m = k.members && k.members[me.username];
    if (m && m.key) { m.key = null; L.writeKeys(r.file, k); }
  }
  L.sql.exec("UPDATE store_members SET wrapped=NULL WHERE user=? AND EXISTS(SELECT 1 FROM store_members o WHERE o.store_id=store_members.store_id AND o.user<>store_members.user AND o.wrapped IS NOT NULL)", me.username);
}
