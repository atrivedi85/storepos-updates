// The one Trivedi account sign-in (Dec 21 2026): neutral card at /signin, the old Ledger Desk address still works, the return address only
// ever stays on this website, the default is My account, the two-step words, and the authenticator name for new set-ups.
import './hooks.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start } from './harness.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(repo, f), 'utf8');

/* Runs ledger/app/login.js with a pretend page, signs in with a password, and reports where it went. */
async function signIn(url, { reply = { ok: true, vault: {}, escrow: true } } = {}) {
  const at = new URL(url, 'https://trivedipos.com'), els = new Map();
  const el = () => { const e = { value: '', textContent: '', innerHTML: '', hidden: true, disabled: false, on: {}, addEventListener(k, f) { this.on[k] = f; }, focus() {}, querySelector: () => el(), parentElement: { firstChild: {} } }; return e; };
  const $ = id => els.get(id) || (els.set(id, el()), els.get(id));
  const location = { pathname: at.pathname, search: at.search, hash: at.hash, href: at.href, reload() {} };
  const history = { replaceState(a, b, to) { const u = new URL(to, at); Object.assign(location, { pathname: u.pathname, search: u.search, href: u.href }); } };
  const vault = { authFor: async () => 'auth', unlockWithPassword: async () => ({}), keepKey: async () => {} };
  const sent = [];
  const fetch = async (p, o) => {
    sent.push({ path: p, body: o && o.body ? JSON.parse(o.body) : null });
    const d = p === '/api/login' ? reply : p === '/api/setup-needed' ? { needed: false, keyCopy: true } : p === '/api/login/resolve' ? { username: 'kim@example.com' } : { ok: true };
    return { ok: true, json: async () => d };
  };
  const window = { LDVault: vault, crypto: globalThis.crypto, CompressionStream: class {} };
  vm.runInNewContext(read('ledger/app/login.js'), { window, document: { getElementById: $, querySelectorAll: () => [] }, location, history, fetch, URLSearchParams, crypto: globalThis.crypto, setTimeout });
  const start = location.href;
  $('user').value = 'kim@example.com'; $('pw').value = 'a long password'; $('go').textContent = 'Sign in';
  await new Promise(r => setImmediate(r));
  await $('f').on.submit({ preventDefault() {} });
  return { to: location.href === start ? null : location.href, address: new URL(start).pathname + new URL(start).search, toApp: $('toApp').textContent, card: $('f').innerHTML };
}

test('after sign-in: back to where the person came from, only on this website; with nowhere to go, My account (not Ledger Desk)', async () => {
  assert.equal((await signIn('/signin')).to, '/account');
  assert.equal((await signIn('/signin?next=%2Fpos%2F%3Fstore%3Dabc')).to, '/pos/?store=abc');
  assert.equal((await signIn('/signin?next=%2Fpdfstudio%2Fapp%2F')).to, '/pdfstudio/app/');
  for (const bad of ['https://evil.example/', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/signin', '/books/login'])
    assert.equal((await signIn('/signin?next=' + encodeURIComponent(bad))).to, '/account', bad + ' is not followed');
  const emailed = await signIn('/books/login?signup=0');
  assert.equal(emailed.to, '/account', 'an old link with other words and no return address goes to My account');
});

test('the old Ledger Desk address still works: same card, the address bar becomes /signin, and Ledger Desk bookmarks still reach Ledger Desk', async () => {
  const old = await signIn('/books/login');
  assert.equal(old.address, '/signin?next=%2Fbooks%2F'); assert.equal(old.to, '/books/'); assert.equal(old.toApp, 'to open Ledger Desk');
  const next = await signIn('/books/login?next=/account');
  assert.equal(next.address, '/signin?next=/account'); assert.equal(next.to, '/account'); assert.equal(next.toApp, '');
  assert.equal((await signIn('/signin?next=%2Fbooks%2F')).toApp, 'to open Ledger Desk');
  assert.equal((await signIn('/signin')).toApp, '');
});

test('two-step words work for new set-ups (Trivedi) and older ones (Ledger Desk)', async () => {
  const r = await signIn('/signin', { reply: { need2fa: 'app', ticket: 't' } });
  assert.match(r.card, /Open your authenticator app/);
  assert.match(r.card, /code for <b>Trivedi<\/b> \(older set-ups show it as Ledger Desk\)/);
  assert.match(r.card, /Trivedi account/); assert.match(r.card, /\/trivedi-icon\.png/); assert.doesNotMatch(r.card, /class="mark"/);
});

let h, L, V;
const PW = 'correct horse battery';
before(async () => {
  if (!fs.existsSync(path.join(repo, 'cloud/public/books/login.html'))) execSync('bash cloud/build-public.sh', { cwd: repo, stdio: 'ignore' });
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  const w = {}; vm.runInNewContext(read('ledger/app/vault.js'), { window: w, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob, sessionStorage: { getItem() {}, setItem() {} }, Response, CompressionStream, DecompressionStream, Blob }); V = w.LDVault;
  const nv = await V.newVault(PW), u = { username: 'kim@example.com', email: 'kim@example.com', name: 'Kim', created: new Date().toISOString(), vault: nv.vault };
  L.setPw(u, await V.authFor(u.username, PW)); L.setRec(u, await V.recAuthFor(u.username, nv.recovery)); L.saveUser(u);
});
after(() => h.close());

test('the card: neutral Trivedi account at /signin, /signup and the old address', async () => {
  for (const p of ['/signin', '/signup', '/books/login']) {
    const r = await fetch(h.url + p), body = await r.text();
    assert.equal(r.status, 200, p);
    assert.match(body, /Sign in to Trivedi<\/div>/, p);
    assert.match(body, /One account for all your apps/, p);
    assert.match(body, /src="\/trivedi-icon\.png"/, p);
    assert.doesNotMatch(body, /class="mark"|books\/icon\.png|>Ledger Desk</, p + ' has no Ledger Desk branding');
    assert.match(body, /\.card \.brand-co \{[^}]*white-space: normal/, 'the line under the title wraps');
  }
});

// a 6-digit authenticator code, as the phone app makes it
function totp(secret) {
  let bits = ''; for (const c of secret) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const m = crypto.createHmac('sha1', key).update(t).digest(), o = m[19] & 15;
  return String((m.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

test('authenticator: new set-ups are named Trivedi with the e-mail; a secret saved before still signs in', async () => {
  let cookie = '';
  const call = async (p, body) => { const r = await fetch(h.url + p, { method: body ? 'POST' : 'GET', headers: { 'x-ld': '1', 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined }); for (const c of r.headers.getSetCookie()) if (c.startsWith('ld_s=')) cookie = c.split(';')[0]; return { status: r.status, data: await r.json().catch(() => ({})) }; };
  const login = async () => call('/api/login', { username: 'kim@example.com', auth: await V.authFor('kim@example.com', PW) });
  assert.equal((await login()).status, 200);
  const s = (await call('/api/me/2fa', { action: 'app-start' })).data, uri = new URL(s.uri);
  assert.equal(decodeURIComponent(uri.pathname), '/Trivedi:kim@example.com');
  assert.equal(uri.searchParams.get('issuer'), 'Trivedi'); assert.equal(uri.searchParams.get('secret'), s.secret);
  // somebody who set two-step up before this change: only the secret is stored, so their old "Ledger Desk" entry keeps working
  const u = L.findUser('kim@example.com'); u.tfa = { method: 'app', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', trusted: [] }; L.saveUser(u);
  cookie = '';
  const l = await login(); assert.equal(l.data.need2fa, 'app');
  assert.equal((await call('/api/login/2fa', { ticket: l.data.ticket, code: totp(u.tfa.secret) })).status, 200);
});

test('nothing on the website or in its e-mails still sends people to the Ledger Desk sign-in address', () => {
  for (const f of ['cloud/src/accounts.js', 'cloud/site/index.html', 'cloud/site/account.js', 'cloud/site/math/index.html', 'cloud/site/office/app.js', 'cloud/site/flyfast/app.js', 'cloud/site/studio/studio.js',
    'ledger/app/bridge.js', 'ledger/app/server-ui.js', 'hotel/app/app.js', 'draftstudio/worker/index.js', 'pdfstudio/worker/app-login.html', 'pdfstudio/src/renderer/index.html', 'pdfstudio/src/renderer/app.ts'])
    assert.doesNotMatch(read(f), /books\/login/, f);
});
