// Store POS short codes ("TRV-7K4M-92QX"). A Store POS license key is long because it carries its own signature (so a register can check it
// with no internet). The site owner registers a long key here and gets a short code; the download page and Store POS swap the short code for
// the long key (POST /api/poscode/redeem). The long key still works everywhere, and the private key that signs keys is never on this server.
let LIC_PUB_DER = 'MCowBQYDK2VwAyEAChLk2xj5iczD4MkE2RBkAppOTPz5qaThemEoawP+iro=';
// The website's own signing key (made on the server on first use, private half never leaves the Ledger object; see signer() below). Keys made on trivedipos.com/account are signed with it.
let LIC_PUB2_DER = 'MCowBQYDK2VwAyEA5rwcwgAItrMJB/YrXiJ28i0HPJ5qV/NUPQVirlMBI/s=';   // from GET /api/poscode/pub on Dec 10 2026
export function _testPub(der, der2) { if (der) LIC_PUB_DER = der; if (der2 !== undefined) LIC_PUB2_DER = der2; }   // tests only (cloud/test/poscode.test.mjs): the real private key is never available to a test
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
    let good = false;
    for (const b64 of [LIC_PUB_DER, LIC_PUB2_DER]) { if (!b64 || good) continue; const pk = await crypto.subtle.importKey('spki', Uint8Array.from(atob(b64), c => c.charCodeAt(0)), { name: 'Ed25519' }, false, ['verify']); good = await crypto.subtle.verify({ name: 'Ed25519' }, pk, sig, payload); }
    if (!good) return { ok: false, error: 'That code is not valid.' };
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

/* ---------- making license keys on the website (site owner, from anywhere) ----------
   The server has its OWN signing key: made here on first use and kept in table pos_lic. The private half is never sent anywhere, never logged, never in GitHub.
   Store POS 1.24+ trusts its public half as a second key next to the License Maker's key (which stays on the NAS and keeps working). */
const b64 = buf => { let t = ''; for (const x of new Uint8Array(buf)) t += String.fromCharCode(x); return btoa(t); };
const unb64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
async function signer(L) {
  let row = L.sql.exec("SELECT v FROM pos_lic WHERE k='key'").toArray()[0];
  if (!row) {
    const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const v = JSON.stringify({ pk8: b64(await crypto.subtle.exportKey('pkcs8', kp.privateKey)), spki: b64(await crypto.subtle.exportKey('spki', kp.publicKey)), made: Date.now() });
    L.sql.exec("INSERT OR IGNORE INTO pos_lic(k, v) VALUES('key', ?)", v); L.log('Store POS license signing key made on the server');
    row = L.sql.exec("SELECT v FROM pos_lic WHERE k='key'").toArray()[0];
  }
  const j = JSON.parse(row.v);
  return { spki: j.spki, sign: async bytes => new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, await crypto.subtle.importKey('pkcs8', unb64(j.pk8), { name: 'Ed25519' }, false, ['sign']), bytes)) };
}
function keyText(raw) {   // same layout as the License Maker: SPOS- + base32 in groups of five
  let bits = 0, val = 0, out = '';
  for (const b of raw) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += LB32[(val >>> (bits - 5)) & 31]; bits -= 5; } val &= (1 << bits) - 1; }
  if (bits) out += LB32[(val << (5 - bits)) & 31];
  return 'SPOS-' + out.match(/.{1,5}/g).join('-');
}
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');

export function poscodeInit(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS pos_lic(k TEXT PRIMARY KEY, v TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS pos_codes(code TEXT PRIMARY KEY, key TEXT NOT NULL, store TEXT, exp TEXT, made INTEGER, by TEXT, uses INTEGER NOT NULL DEFAULT 0, last INTEGER)');
}
// Anyone may swap a short code for its key (that is the point), but wrong guesses count against the device like wrong passwords do.
export async function poscodePublic(L, req, p, H, ip) {
  if (p === '/api/poscode/pub' && req.method === 'GET') { const k = await signer(L); return H.json(200, { pub: k.spki, check: hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k.spki))).slice(0, 16) }); }   // the PUBLIC half only (it is built into Store POS)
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
  if (p === '/api/poscode/new' && req.method === 'POST') {   // make a brand-new license here (no License Maker needed)
    if (!(me.tfa && me.tfa.method)) return H.json(403, { error: 'Turn on two-step sign-in for your account first (the box above). Making license keys from the web needs it.' });
    const b = await H.jbody() || {}, store = String(b.store || '').replace(/\s+/g, ' ').trim(), exp = String(b.exp || '').trim(), m = String(b.machine || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (store.length < 2 || store.length > 80) return H.json(400, { error: 'Type the store name (2 to 80 characters).' });
    if (exp && (!/^\d{4}-\d{2}-\d{2}$/.test(exp) || isNaN(Date.parse(exp + 'T00:00:00Z')) || exp < new Date().toISOString().slice(0, 10))) return H.json(400, { error: 'The end date must be today or later (or leave it empty for no end date).' });
    if (m && m.length !== 10) return H.json(400, { error: 'A Computer ID has 10 letters and digits (Store POS shows it in Settings, License). Leave it empty for any computer.' });
    const k = await signer(L), n = (L.sql.exec("SELECT v FROM pos_lic WHERE k='n'").toArray()[0] || { v: '0' }).v * 1 + 1;
    L.sql.exec("INSERT INTO pos_lic(k, v) VALUES('n', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", String(n));
    const data = { v: 1, id: 'W-' + String(n).padStart(4, '0'), c: store, e: exp, m: m ? m.slice(0, 5) + '-' + m.slice(5) : '', i: new Date().toISOString().slice(0, 10) };
    const payload = new TextEncoder().encode(JSON.stringify(data)), sig = await k.sign(payload), raw = new Uint8Array(2 + payload.length + 64);
    raw[0] = payload.length >> 8; raw[1] = payload.length & 255; raw.set(payload, 2); raw.set(sig, 2 + payload.length);
    const key = keyText(raw).replace(/\s+/g, ''); let c;
    do { c = newCode(); } while (L.sql.exec('SELECT 1 AS x FROM pos_codes WHERE code=?', c).toArray().length);
    L.sql.exec('INSERT INTO pos_codes(code, key, store, exp, made, by) VALUES(?,?,?,?,?,?)', c, key, store, exp, Date.now(), me.username); L.log('Store POS license', data.id, 'made on the web for', store, 'by', me.username);
    return H.json(200, { code: shortShow(c), key, id: data.id, store, exp, locked: !!m, codes: list() });
  }
  if (p === '/api/poscode/key' && req.method === 'POST') { const b = await H.jbody(); const r = L.sql.exec('SELECT key FROM pos_codes WHERE code=?', shortClean(b && b.code)).toArray()[0]; return r ? H.json(200, { key: r.key }) : H.json(404, { error: NOT_FOUND }); }   // the long key, for a store with no internet
  if (p === '/api/poscode/delete' && req.method === 'POST') { const b = await H.jbody(); L.sql.exec('DELETE FROM pos_codes WHERE code=?', shortClean(b && b.code)); return H.json(200, { codes: list() }); }
  return H.json(404, { error: 'Not found' });
}
