// Shared helpers for the review scripts (made-up people only). ROOT picks which checkout's website code runs.
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
export const ROOT = process.env.ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { start } = await import(ROOT + '/cloud/test/harness.mjs');
export const fake = await import(ROOT + '/cloud/test/fake-smtp.mjs');
globalThis.window = globalThis;
await import(ROOT + '/ledger/app/vault.js'); export const V = globalThis.LDVault;
export const PW = 'correct horse battery', NEW = 'a brand new password';
export const say = (tag, m) => console.log(tag.padEnd(5) + m);
export const h = await start(); await fetch(h.url + '/api/setup-needed');
export const L = h.inst('ledger|main');
const J = { 'x-ld': '1', 'content-type': 'application/json' };
export async function post(p, body, cookie, more) { const r = await fetch(h.url + p, { method: 'POST', headers: { ...J, ...(cookie ? { cookie } : {}), ...more }, body: typeof body === 'string' ? body : JSON.stringify(body || {}) }); const sc = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; '); let data = {}; try { data = await r.json(); } catch (e) {} return { status: r.status, data, cookie: sc }; }
export const get = async (p, cookie) => { const r = await fetch(h.url + p, { headers: { 'x-ld': '1', cookie } }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
export const raw = async k => Buffer.from(await crypto.webcrypto.subtle.exportKey('raw', k)).toString('base64');
export const login = async (u, pw = PW) => post('/api/login', { username: u, auth: await V.authFor(u, pw) });
export async function oldCopy(username, dek) {
  const c = L.cfg(); c.escrowKey = c.escrowKey || crypto.randomBytes(32).toString('hex'); L.setCfg(c);
  const iv = crypto.randomBytes(12), k = await crypto.webcrypto.subtle.importKey('raw', Buffer.from(c.escrowKey, 'hex'), 'AES-GCM', false, ['encrypt']);
  const u = L.findUser(username); delete u.noCopy; u.escrow = { iv: iv.toString('base64'), ct: Buffer.from(await crypto.webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, Buffer.from(await raw(dek), 'base64'))).toString('base64') }; L.saveUser(u);
}
export async function person(username, extra = {}) {
  const nv = await V.newVault(PW), u = { username, name: username.split('@')[0], email: username.includes('@') ? username : '', apps: { books: true }, created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
  nv.username = username; return nv;
}
export async function company(nv, name, cookie) {   // key pair + one company, as the browser makes them
  cookie = cookie || (await login(nv.username)).cookie;
  let me = (await get('/api/me', cookie)).data;
  if (!me.pub) { const pk = await V.newPersonKeys(nv.dek); await post('/api/me/keys', pk, cookie); me = (await get('/api/me', cookie)).data; }
  const ck = await V.newCompanyKey(), file = V.newCompanyFile();
  const r = await post('/api/companies/create?file=' + file, await V.sealBooks(ck, JSON.stringify({ company: name, payee: 'MADE UP PAYEE ' + name, accounts: [], txns: [] })), cookie, { 'X-LD-Key': await V.lockCompanyKeyFor(me.pub, ck) });
  if (r.status !== 200) throw new Error('create ' + r.data.error);
  return { ck, file };
}
export async function saveCode(nv, cookie, pw = PW) {   // what keys.js sends after the code was typed back
  const nr = await V.newRecovery(nv.dek);
  const r = await post('/api/me/own-key', { auth: await V.authFor(nv.username, pw), recAuth: await V.recAuthFor(nv.username, nr.recovery), vaultRec: nr.rec }, cookie);
  return { ...r, code: nr.recovery };
}
export const codeWorks = async (u, code) => (await post('/api/recover/check', { username: u, recAuth: await V.recAuthFor(u, code) })).status === 200;
export const resetToken = () => /reset=([a-f0-9]{64})/.exec(fake.body(fake.sent.at(-1)))[1];
