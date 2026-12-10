// Store POS short codes ("TRV-7K4M-92QX"). A Store POS license key is long because it carries its own signature (so a register can check it
// with no internet). The site owner registers a long key here and gets a short code; the download page and Store POS swap the short code for
// the long key (POST /api/poscode/redeem). The long key still works everywhere, and the private key that signs keys is never on this server.
let LIC_PUB_DER = 'MCowBQYDK2VwAyEAChLk2xj5iczD4MkE2RBkAppOTPz5qaThemEoawP+iro=';
export function _testPub(der) { LIC_PUB_DER = der; }   // tests only (cloud/test/poscode.test.mjs): the real private key is never available to a test
const LB32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function licBytes(str) {
  const clean = String(str || '').toUpperCase().replace(/^\s*SPOS/, '').replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  let bits = 0, val = 0; const out = [];
  for (const ch of clean) { const i = LB32.indexOf(ch); if (i < 0) throw new Error('bad'); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
export async function checkLicense(key) {
  try {
    const raw = licBytes(key); if (raw.length < 70) return { ok: false, error: 'That code is too short. Check it was copied completely.' };
    const n = (raw[0] << 8) | raw[1], payload = raw.slice(2, 2 + n), sig = raw.slice(2 + n, 2 + n + 64);
    if (sig.length !== 64) return { ok: false, error: 'That code is not valid.' };
    const der = Uint8Array.from(atob(LIC_PUB_DER), c => c.charCodeAt(0));
    const pk = await crypto.subtle.importKey('spki', der, { name: 'Ed25519' }, false, ['verify']);
    if (!(await crypto.subtle.verify({ name: 'Ed25519' }, pk, sig, payload))) return { ok: false, error: 'That code is not valid.' };
    const data = JSON.parse(new TextDecoder().decode(payload));
    if (data.e && String(data.e) < new Date().toISOString().slice(0, 10)) return { ok: false, error: 'That code has expired. Ask for a new one.' };
    return { ok: true, data };
  } catch (e) { return { ok: false, error: 'That code is not valid.' }; }
}

// 8 characters from letters and digits that cannot be mixed up (no 0 O 1 I L U); the first is never T, so a typed "TRV" in front can always be dropped.
const ALPHA = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const shortClean = s => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^TRV/, '');
export const looksShort = s => { const t = String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); return t.length > 0 && t.length <= 16 && !t.startsWith('SPOS'); };
export const shortShow = c => 'TRV-' + c.slice(0, 4) + '-' + c.slice(4);
function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(16)); let c = '';
  for (let i = 0; c.length < 8 && i < 16; i++) { if (b[i] >= 240) continue; const ch = ALPHA[b[i] % 30]; if (!c && ch === 'T') continue; c += ch; }
  return c.length === 8 ? c : newCode();
}
const NOT_FOUND = 'That code is not right. Check it and try again.';

export function poscodeInit(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS pos_codes(code TEXT PRIMARY KEY, key TEXT NOT NULL, store TEXT, exp TEXT, made INTEGER, by TEXT, uses INTEGER NOT NULL DEFAULT 0, last INTEGER)');
}
// Anyone may swap a short code for its key (that is the point), but wrong guesses count against the device like wrong passwords do.
export async function poscodePublic(L, req, p, H, ip) {
  if (p !== '/api/poscode/redeem' || req.method !== 'POST') return null;
  const lock = L.ipLocked(ip); if (lock) return H.json(429, { error: lock });
  const b = await H.jbody(), c = shortClean(b && b.code);
  const row = c.length === 8 ? L.sql.exec('SELECT key FROM pos_codes WHERE code=?', c).toArray()[0] : null;
  if (!row) { L.noteIpFail(ip); return H.json(404, { error: NOT_FOUND }); }
  L.sql.exec('UPDATE pos_codes SET uses=uses+1, last=? WHERE code=?', Date.now(), c);
  return H.json(200, { key: row.key });
}
// The site owner (admin) makes, lists and removes short codes on trivedipos.com/account.
export async function poscodeAdmin(L, req, p, me, H) {
  if (!p.startsWith('/api/poscode/')) return null;
  if (!me.admin) return H.json(403, { error: 'Only the site owner can make Store POS codes.' });
  const list = () => L.sql.exec('SELECT code, store, exp, made, uses, last FROM pos_codes ORDER BY made DESC').toArray().map(r => ({ code: shortShow(r.code), store: r.store || '', exp: r.exp || '', made: r.made, uses: r.uses, last: r.last || 0 }));
  if (p === '/api/poscode/list' && req.method === 'GET') return H.json(200, { codes: list() });
  if (p === '/api/poscode/make' && req.method === 'POST') {
    const b = await H.jbody(), key = String(b && b.key || '').replace(/\s+/g, '');
    const lic = await checkLicense(key); if (!lic.ok) return H.json(400, { error: lic.error.replace('code', 'key') });
    const had = L.sql.exec('SELECT code FROM pos_codes WHERE key=?', key).toArray()[0];
    let c = had && had.code;
    if (!c) { do { c = newCode(); } while (L.sql.exec('SELECT 1 AS x FROM pos_codes WHERE code=?', c).toArray().length); L.sql.exec('INSERT INTO pos_codes(code, key, store, exp, made, by) VALUES(?,?,?,?,?,?)', c, key, H.clip(lic.data.c, 120) || '', H.clip(lic.data.e, 20) || '', Date.now(), me.username); L.log('Store POS short code made for', lic.data.c || '?', 'by', me.username); }
    return H.json(200, { code: shortShow(c), store: lic.data.c || '', exp: lic.data.e || '', locked: !!lic.data.m, existed: !!had, codes: list() });
  }
  if (p === '/api/poscode/delete' && req.method === 'POST') { const b = await H.jbody(); L.sql.exec('DELETE FROM pos_codes WHERE code=?', shortClean(b && b.code)); return H.json(200, { codes: list() }); }
  return H.json(404, { error: 'Not found' });
}
