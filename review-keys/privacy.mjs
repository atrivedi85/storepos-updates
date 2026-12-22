// What the server holds for a person after the step, and what a password guess costs.  node --import ./cloud/test/hooks.mjs review-keys/privacy.mjs
import crypto from 'node:crypto';
import { h, L, V, PW, say, post, login, person, company, oldCopy, saveCode, raw } from './lib.mjs';
const boss = await person('boss@example.com', { admin: true });
const p = await person('p@example.com'); await company(p, 'P Co'); await oldCopy(p.username, p.dek);
const before = JSON.stringify(L.findUser(p.username)), cfgBefore = JSON.stringify(L.cfg());   // a database copy / point-in-time restore from before the step
const s = await saveCode(p, (await login(p.username)).cookie);
const dump = L.rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(t => JSON.stringify(L.rows('SELECT * FROM ' + t.name))).join('\n');
const dekB = Buffer.from(await raw(p.dek), 'base64'), auth = await V.authFor(p.username, PW), rec = await V.recAuthFor(p.username, s.code);
for (const [what, v] of Object.entries({ 'books key b64': dekB.toString('base64'), 'books key hex': dekB.toString('hex'), password: PW, 'sign-in value': auth, 'recovery code': s.code, 'code without dashes': s.code.replace(/-/g, ''), 'recovery check value': rec, 'company name': 'P Co', payee: 'MADE UP PAYEE' }))
  say('DB', what + ' found anywhere in any table: ' + dump.includes(v));
say('DB', 'escrow on the row: ' + !!L.findUser(p.username).escrow + '; server escrow key still in settings: ' + !!L.cfg().escrowKey);
const bc = (await login(boss.username)).cookie;
say('DB', 'owner sets a password: ' + (await post('/api/admin/reset', { username: p.username, auth }, bc)).status);
// can what arrives at sign-in open the stored wrap?
const w = L.findUser(p.username).vault.pw;
let opened = false; try { const k = await crypto.webcrypto.subtle.importKey('raw', Buffer.from(auth, 'base64'), 'AES-GCM', false, ['decrypt']); await crypto.webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(w.iv, 'base64') }, k, Buffer.from(w.ct, 'base64')); opened = true; } catch (e) {}
say('DB', 'the sign-in value used directly as the unlocking key: ' + opened + '; wrap: PBKDF2-SHA256 iter ' + w.iter + ', salt ' + Buffer.from(w.salt, 'base64').length + ' random bytes');
const t0 = process.hrtime.bigint(); for (let i = 0; i < 20; i++) crypto.pbkdf2Sync('guess' + i, Buffer.from(w.salt, 'base64'), w.iter, 32, 'sha256');
say('KDF', 'one password guess on one CPU core here: ' + (Number(process.hrtime.bigint() - t0) / 20e6).toFixed(0) + ' ms');
{ const u = JSON.parse(before), k = await crypto.webcrypto.subtle.importKey('raw', Buffer.from(JSON.parse(cfgBefore).escrowKey, 'hex'), 'AES-GCM', false, ['decrypt']);
  const dek = Buffer.from(await crypto.webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(u.escrow.iv, 'base64') }, k, Buffer.from(u.escrow.ct, 'base64')));
  say('OLD', 'key from a database copy made BEFORE the step is still the key AFTER it: ' + (dek.toString('base64') === await raw(await V.unlockWithPassword(L.findUser(p.username).vault, PW)))); }
h.close(); process.exit(0);
