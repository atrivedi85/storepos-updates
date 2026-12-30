// Restaurant Desk AI keys (Dec 22 2026): the keys a Restaurant Desk PC uses to ask TrivediAI (cloud/src/ai-openai.js, docs/trivediai-for-restaurant-desk.md).
//
// A key looks like  rdk_<43 letters, digits, - or _>  (32 random bytes). It is shown ONCE, when it is made on trivedipos.com/account
// (box "Restaurant Desk AI keys", site/rdkeys.js); the server keeps only its SHA-256 (table tai_rdkey), so nobody can read a key back,
// not even the site owner. A key has a name ("Main Street Grill"), can be switched off and on, and can be deleted.
// Who can make one: a login with TrivediAI switched on, or the site owner. Each person sees and manages their own keys; the site
// owner also sees everybody's and can switch off or delete any of them.
// A key only ever opens the two addresses in ai-openai.js. Nothing here reads a key from a cookie route and no other route reads keys.
//
// What is kept per key (and nothing else about its use): when it was last used, how many questions, how many of them failed, and how
// many tokens. Never a word of a conversation.
import { appOn } from './accounts.js';

export const KEY_RE = /^rdk_[A-Za-z0-9_-]{43}$/;
export const MAX_KEYS = 20;   // per login
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
export const keyHash = async key => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(key))));
const b64url = bytes => { let t = ''; for (const x of bytes) t += String.fromCharCode(x); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const newKey = () => 'rdk_' + b64url(crypto.getRandomValues(new Uint8Array(32)));
const cleanName = s => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
const cleanId = s => (/^k[a-z0-9]{8,24}$/.test(String(s || '')) ? String(s) : '');

export function keysInit(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS tai_rdkey(id TEXT PRIMARY KEY, user TEXT NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, made INTEGER NOT NULL, last INTEGER NOT NULL DEFAULT 0, off INTEGER NOT NULL DEFAULT 0, uses INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0, tokens INTEGER NOT NULL DEFAULT 0)');
  sql.exec('CREATE INDEX IF NOT EXISTS tai_rdkey_u ON tai_rdkey(user)');
}
export const canUseKeys = u => !!u && !u.disabled && !u.pending && (!!u.admin || appOn(u, 'ai'));

// The key a request came with -> { row, user } or { status, why } (401 = no such key; 403 = switched off, or the login may no longer use TrivediAI).
export async function keyFor(L, key) {
  if (!KEY_RE.test(String(key || ''))) return { status: 401 };
  const row = L.sql.exec('SELECT id, user, name, off FROM tai_rdkey WHERE hash=?', await keyHash(key)).toArray()[0];
  if (!row) return { status: 401 };
  if (row.off) return { status: 403, why: 'off', row };
  const user = L.findUser(row.user);
  if (!canUseKeys(user)) return { status: 403, why: 'login', row };
  return { row, user };
}
// One question was answered (or not): the only trace it leaves.
export function keyUsed(L, id, ok, tokens, now) {
  L.sql.exec('UPDATE tai_rdkey SET last=?, uses=uses+1, fails=fails+?, tokens=tokens+? WHERE id=?', now, ok ? 0 : 1, Math.max(0, Math.floor(Number(tokens) || 0)), id);
}

const show = (r, withUser) => ({ id: r.id, name: r.name, made: r.made, last: r.last || 0, on: !r.off, uses: r.uses, fails: r.fails, tokens: r.tokens, ...(withUser ? { user: r.user } : {}) });
function listFor(L, me) {
  const mine = L.sql.exec('SELECT * FROM tai_rdkey WHERE user=? ORDER BY made DESC', me.username).toArray().map(r => show(r));
  const out = { can: canUseKeys(me), max: MAX_KEYS, keys: mine };
  if (me.admin) out.others = L.sql.exec('SELECT * FROM tai_rdkey WHERE user<>? ORDER BY user, made DESC', me.username).toArray().map(r => show(r, true));   // the site owner: everybody else's keys too
  return out;
}

// Signed-in routes (the website cookie), hooked in from ai.js: /api/tai/keys, /new, /switch, /delete.
export async function keyRoutes(L, req, p, me, H) {
  if (p === '/api/tai/keys' && req.method === 'GET') return H.json(200, listFor(L, me));
  if (req.method !== 'POST') return H.json(404, { error: 'Not found' });
  const b = await H.jbody(4000);
  if (p === '/api/tai/keys/new') {
    if (!canUseKeys(me)) return H.json(403, { error: 'TrivediAI is not turned on for your login. Ask the account owner.' });
    const name = cleanName(b.name);
    if (name.length < 2) return H.json(400, { error: 'Type a name for the key first, for example the restaurant\'s name.' });
    if (L.sql.exec('SELECT COUNT(*) n FROM tai_rdkey WHERE user=?', me.username).one().n >= MAX_KEYS) return H.json(400, { error: 'You already have ' + MAX_KEYS + ' keys. Delete one you no longer use first.' });
    const key = newKey(), id = 'k' + hex(crypto.getRandomValues(new Uint8Array(8)));
    L.sql.exec('INSERT INTO tai_rdkey(id, user, name, hash, made) VALUES(?,?,?,?,?)', id, me.username, name, await keyHash(key), H.now());
    L.log(me.username, 'made a Restaurant Desk AI key:', name);   // the key itself is never logged
    return H.json(200, { key, id, name, ...listFor(L, me) });   // the only time the key is ever sent
  }
  if (p === '/api/tai/keys/switch' || p === '/api/tai/keys/delete') {
    const id = cleanId(b.id), row = id && L.sql.exec('SELECT id, user, name FROM tai_rdkey WHERE id=?', id).toArray()[0];
    if (!row || (row.user !== me.username && !me.admin)) return H.json(404, { error: 'That key is not there any more.' });   // somebody else's key looks the same as no key
    const whose = row.user === me.username ? '' : ' of ' + row.user;
    if (p === '/api/tai/keys/delete') { L.sql.exec('DELETE FROM tai_rdkey WHERE id=?', id); L.log(me.username, 'deleted the Restaurant Desk AI key' + whose + ':', row.name); }
    else {
      const on = b.on === true;
      if (on && !canUseKeys(L.findUser(row.user))) return H.json(403, { error: 'TrivediAI is not turned on for that login, so the key cannot be switched on.' });
      L.sql.exec('UPDATE tai_rdkey SET off=? WHERE id=?', on ? 0 : 1, id); L.log(me.username, 'switched the Restaurant Desk AI key' + whose + (on ? ' on:' : ' off:'), row.name);
    }
    return H.json(200, { ok: true, ...listFor(L, me) });
  }
  return H.json(404, { error: 'Not found' });
}
