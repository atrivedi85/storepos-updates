// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/friends.test.mjs
// PdfStudio "Invite a friend" (Dec 8, asked for by Milan): a signed-in person emails a friend a sign-up + download link
// "from" them (their name, Reply-To their email). Signing up with that link is ready right away with PdfStudio only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { start } from './harness.mjs';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L; const sent = [];
// a tiny fake Gmail: answers every SMTP step and keeps the message
globalThis.testSmtpConnect = () => {
  let ctl, inData = false, data = '';
  const readable = new ReadableStream({ start(c) { ctl = c; c.enqueue(new TextEncoder().encode('220 fake\r\n')); } });
  const say = s => ctl.enqueue(new TextEncoder().encode(s + '\r\n'));
  const writable = new WritableStream({ write(chunk) {
    const t = new TextDecoder().decode(chunk);
    if (inData) { data += t; if (/\r\n\.\r\n$|^\.\r\n$|\.$/.test(data.replace(/\r\n$/, ''))) { inData = false; sent.push(data); say('250 ok'); } return; }
    if (/^EHLO/.test(t)) say('250-fake\r\n250 AUTH PLAIN LOGIN'); else if (/^AUTH/.test(t)) say('235 ok'); else if (/^DATA/.test(t)) { inData = true; data = ''; say('354 go'); } else if (/^QUIT/.test(t)) say('221 bye'); else say('250 ok');
  } });
  return { readable, writable, close: async () => {}, startTls() { return this; } };
};
class B {
  constructor(base) { this.base = base; this.jar = {}; }
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(this.base + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  login(u) { return V.authFor(u, PW).then(auth => this.call('POST', '/api/login', { username: u, auth })); }
}
const raw = async k => Buffer.from(await crypto.subtle.exportKey('raw', k)).toString('base64');
async function mk(username, extra) { const nv = await V.newVault(PW), u = { username, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); }
async function signup(b, email, name, friend) {
  const nv = await V.newVault(PW);
  return b.call('POST', '/api/signup', { name, email, friend, auth: await V.authFor(email, PW), recAuth: await V.recAuthFor(email, nv.recovery), vault: nv.vault, dek: await raw(nv.dek) });
}
const body = m => { const b64 = m.split('\r\n\r\n').slice(1).join('').replace(/[\r\n.]/g, ''); return Buffer.from(b64, 'base64').toString('utf8'); };
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await mk('atrivedi85', { name: 'Owner', admin: true, email: 'owner@example.com' });
  await mk('dalsania.milan@gmail.com', { name: 'Milan Dalsania', email: 'dalsania.milan@gmail.com', apps: { books: false, pos: false, pdf: true, draft: true, math: false, hotel: false } });
  await mk('nopdf@example.com', { name: 'No Pdf', email: 'nopdf@example.com', apps: { books: true, pos: false, pdf: false, draft: false, math: false, hotel: false } });
  const c = L.cfg(); c.mail = { host: 'smtp.gmail.com', port: 465, user: 'site@example.com', pass: 'x', from: 'site@example.com' }; L.setCfg(c);
});
after(() => h.close());

test('Milan invites a friend; the email comes from him; the friend signs up and can use PdfStudio right away', async () => {
  const milan = new B(h.url); assert.equal((await milan.login('dalsania.milan@gmail.com')).status, 200);
  assert.equal((await new B(h.url).call('POST', '/api/friends/invite', { email: 'pal@example.com' })).status, 401, 'must be signed in');
  assert.equal((await milan.call('POST', '/api/friends/invite', { email: 'not-an-email' })).status, 400);
  assert.equal((await milan.call('POST', '/api/friends/invite', { email: 'owner@example.com' })).status, 409, 'already has an account');
  const r = await milan.call('POST', '/api/friends/invite', { email: 'Pal@Example.com', note: 'Try this, it is great' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const m = sent.pop(); assert.ok(m, 'an email was sent');
  assert.match(m, /^From: Milan Dalsania via PdfStudio <site@example\.com>/m);
  assert.match(m, /^Reply-To: <dalsania\.milan@gmail\.com>/m);
  assert.match(m, /^To: <pal@example\.com>/m);
  const text = body(m); assert.match(text, /Milan Dalsania \(dalsania\.milan@gmail\.com\) invited you/); assert.match(text, /Try this, it is great/);
  assert.match(text, /trivedipos\.com\/pdfstudio\//);
  const code = /friend=([A-Za-z0-9_-]+)/.exec(text)[1];
  const list = await milan.call('GET', '/api/friends'); assert.equal(list.data.invites[0].email, 'pal@example.com'); assert.equal(list.data.invites[0].status, 'waiting');

  const pal = new B(h.url);
  const ck = await pal.call('POST', '/api/friend/check', { code }); assert.equal(ck.status, 200); assert.equal(ck.data.from, 'Milan Dalsania'); assert.equal(ck.data.email, 'pal@example.com');
  assert.equal((await pal.call('POST', '/api/invite/check', { code })).status, 404, 'not usable on the old Ledger Desk invite page');
  const s = await signup(pal, 'pal@example.com', 'Pal Friend', code); assert.equal(s.status, 200); assert.equal(s.data.ready, true);
  const ownerNote = sent.pop(); assert.match(ownerNote, /^To: <owner@example\.com>/m);
  assert.equal((await pal.login('pal@example.com')).status, 200, 'ready right away');
  const me = await pal.call('GET', '/api/my-access'); assert.deepEqual(me.data.apps, { books: false, pos: false, pdf: true, draft: true, math: false, hotel: false, fly: false, ai: false, aimedia: false, aicode: false, aidesk: false, rest: false });
  assert.equal(L.findUser('pal@example.com').invitedBy, 'dalsania.milan@gmail.com');
  assert.equal((await milan.call('GET', '/api/friends')).data.invites[0].status, 'joined');
  assert.equal((await pal.call('POST', '/api/friend/check', { code })).status, 410, 'works once');
});

test('a friend link used with a different email is a normal sign-up (owner approves); no PdfStudio = no invites', async () => {
  const milan = new B(h.url); await milan.login('dalsania.milan@gmail.com');
  assert.equal((await milan.call('POST', '/api/friends/invite', { email: 'two@example.com' })).status, 200);
  const code = /friend=([A-Za-z0-9_-]+)/.exec(body(sent.pop()))[1];
  const s = await signup(new B(h.url), 'other@example.com', 'Other Person', code); assert.equal(s.status, 200); assert.notEqual(s.data.ready, true);
  assert.equal(L.findUser('other@example.com').pending, true);
  const np = new B(h.url); await np.login('nopdf@example.com');
  assert.equal((await np.call('POST', '/api/friends/invite', { email: 'x@example.com' })).status, 403);
});
