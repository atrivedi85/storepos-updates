// TrivediAI "Pictures, video and ads" is its own switch per login (owner, Dec 21 2026): off for new people, on only when the owner
// ticks it, and logins that had it keep it. Refused by the SERVER, not only hidden. A stand-in for the Mac (no AI, no network). Made-up people.
// Run:  NODE_PATH=$(npm root -g):/opt/npm-tools/node_modules node --import ./cloud/test/hooks.mjs --test cloud/test/ai-media-switch.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
import { _studioTest } from '../src/studio.js';
import { appsOf, appOn, migrateMedia, DEFAULT_APPS } from '../src/accounts.js';
import { MEDIA_OFF } from '../src/ai.js';
import { schedTick } from '../src/ai-sched.js';
const { JSDOM } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L, owner, on, off, S, drain, started = [], sent = [], make = null, say = 'Fine.';
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  hdr(extra) { return { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...extra }; }
  async call(method, p, body) {
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers: this.hdr(body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async login(u) { const r = await this.call('POST', '/api/login', { username: u, auth: await V.authFor(u, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
}
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
const MAKE = { mode: 'image', prompt: 'a shop poster', shape: 'square' };
const ask = async (who, extra) => { const r = await who.call('POST', '/api/tai/ask', { messages: [{ role: 'user', content: 'make a picture of a poster' }], auto: true, ...extra }); assert.equal(r.status, 200, JSON.stringify(r.data)); return { q: started.at(-1), part: (await who.call('GET', '/api/tai/part?id=' + r.data.id + '&from=0')).data }; };

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true }); await makeUser('pictures1', { apps: { ai: true, aimedia: true } }); await makeUser('chatonly', { apps: { ai: true } });
  owner = new Br('10.0.0.1'); await owner.login('owner1'); on = new Br('10.0.0.2'); await on.login('pictures1'); off = new Br('10.0.0.3'); await off.login('chatonly');
  S = _studioTest.st(L); S.info = { version: '1.31.0', media: { ready: true, image: true, video: true }, ad: { ready: true, voice: true, captions: true } };
  drain = setInterval(() => {
    S.seen = Date.now();
    while (S.queue.length) {
      const it = S.queue.shift(), w = S.pending.get(it.id); if (!w) continue; S.pending.delete(it.id); clearTimeout(w.to);
      let data = {};
      if (it.op === 'ai_models') data = { ready: true, models: [{ name: 'gpt-oss:20b' }], busy: 0, max: 3 };
      else if (it.op === 'ai_start') { started.push(JSON.parse(new TextDecoder().decode(it.body))); data = { id: 'ans' + started.length + 'abcdef', model: 'gpt-oss:20b' }; }
      else if (it.op === 'ai_read') data = { text: it.args.from ? '' : say, next: say.length, done: true, make, model: 'gpt-oss:20b' };
      else { sent.push(it.op); data = it.op === 'media_new' ? { job: { id: 'job' + sent.length + 'abcdef', state: 'waiting' } } : it.op === 'doc_new' ? { job: { id: 'doc1abcdef', state: 'waiting' } } : { job: { id: 'ad1abcdef', state: 'waiting' } }; }
      w.resolve({ data, bytes: new Uint8Array(0) });
    }
  }, 2);
});
after(() => { clearInterval(drain); h.close(); });

test('a brand new sign-up, approved for TrivediAI, has no pictures or video until the owner ticks the box', async () => {
  assert.equal(DEFAULT_APPS.aimedia, false);
  const email = 'new.person@example.com', nv = await V.newVault(PW), kim = new Br('10.0.0.9');
  const r = await kim.call('POST', '/api/signup', { name: 'New Person', email, auth: await V.authFor(email, PW), recAuth: await V.recAuthFor(email, nv.recovery), vault: nv.vault, dek: Buffer.from(await crypto.subtle.exportKey('raw', nv.dek)).toString('base64') });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(appsOf(L.findUser(email)).aimedia, false, 'off at sign-up');
  const t = crypto.randomBytes(32).toString('hex'); L.sql.exec('INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)', crypto.createHash('sha256').update(t).digest('hex'), email, 'verify', Date.now() + 6e5);
  assert.equal((await kim.call('POST', '/api/signup/verify', { token: t })).status, 200);
  assert.equal((await owner.call('POST', '/api/admin/approve', { username: email, apps: { ai: true } })).status, 200);
  await kim.login(email);
  assert.equal((await kim.call('GET', '/api/me')).data.apps.aimedia, false);
  assert.equal((await kim.call('GET', '/api/my-access')).data.apps.aimedia, false);
  const st = (await kim.call('GET', '/api/tai/status')).data; assert.equal(st.can, true); assert.equal(st.mediaAllowed, false); assert.equal(st.media, null); assert.equal(st.ad, null);
  assert.equal((await kim.call('POST', '/api/tai/media', { mode: 'image', prompt: 'a cube' })).data.error, MEDIA_OFF);
});

test('every server path that makes a picture, video or ad refuses a login with the switch off, and nothing reaches the computer', async () => {
  sent = [];
  const paths = [['POST', '/api/tai/media', { mode: 'image', prompt: 'a cube' }], ['POST', '/api/tai/media', { mode: 'video', prompt: 'a cube' }],
    ['POST', '/api/tai/media/upload?job=abcdef123456&offset=0&total=1&name=a.png', { x: 1 }], ['POST', '/api/tai/media/start', { job: 'abcdef123456' }],
    ['POST', '/api/tai/ad', { script: 'Come to our shop for the best deals.' }], ['POST', '/api/tai/ad/upload?job=abcdef123456&offset=0&total=1', { x: 1 }], ['POST', '/api/tai/ad/start', { job: 'abcdef123456' }],
    ['GET', '/api/tai/ad/job?job=abcdef123456'], ['POST', '/api/tai/ad/go', { job: 'abcdef123456', scenes: [{ say: 'Hello' }] }], ['POST', '/api/tai/ad/cancel', { job: 'abcdef123456' }],
    ['GET', '/api/tai/brand'], ['POST', '/api/tai/brand/site', { url: 'example.com' }], ['POST', '/api/tai/brand/answer', { kind: 'website', use: true }], ['POST', '/api/tai/brand/upload?kind=logo&offset=0&total=1&name=a.png', { x: 1 }],
    ['GET', '/api/tai/brand/file?kind=logo'], ['POST', '/api/tai/brand/delete', { kind: 'logo' }]];
  for (const [m, p, b] of paths) { const r = await off.call(m, p, b); assert.equal(r.status, 403, m + ' ' + p); assert.equal(r.data.error, MEDIA_OFF, m + ' ' + p); }
  assert.deepEqual(sent, []);
  assert.equal((await off.call('POST', '/api/tai/doc', { prompt: 'a price list' })).status, 200, 'documents are not pictures: still allowed');
});

test('chat: the AI gets no picture tools and a plain note; if it tries anyway nothing is made and the person is told why', async () => {
  make = MAKE; say = '';
  for (const extra of [{}, { auto: false }]) {
    const { q, part } = await ask(off, extra);
    assert.deepEqual(q.media, { image: false, video: false }); assert.ok(q.messages[0].content.includes(MEDIA_OFF));
    assert.ok(!part.make); assert.equal(part.text, MEDIA_OFF);
  }
  const yes = await ask(on); assert.deepEqual(yes.q.media, { image: true, video: true }); assert.equal(yes.part.make.mode, 'image'); assert.ok(!yes.q.messages[0].content.includes(MEDIA_OFF));
  make = null; say = 'Fine.';
});

test('scheduled tasks never make pictures for a login with the switch off (also a task saved before it was turned off)', async () => {
  make = MAKE; say = ''; sent = [];
  const t = await off.call('POST', '/api/tai/sched', { prompt: 'make a poster every morning', repeat: 'daily', time: '07:00', tz: 'UTC' }); assert.equal(t.status, 200, JSON.stringify(t.data));
  assert.equal((await off.call('POST', '/api/tai/sched/run', { id: t.data.task.id })).status, 200);
  let now = Date.now(); for (let i = 0; i < 6; i++) { now += 60000; await schedTick(L, now, null); }
  assert.deepEqual(sent, [], 'nothing was sent to make a picture'); assert.deepEqual(started.at(-1).media, { image: false, video: false });
  assert.ok(L.rows('SELECT data FROM tai_chat WHERE user=?', 'chatonly').some(r => r.data.includes(MEDIA_OFF)));
  make = null; say = 'Fine.';
});

test('only the owner can switch it; he turns it on and off per person; TrivediAI off takes it off too', async () => {
  for (const who of [off, on]) assert.equal((await who.call('POST', '/api/admin/apps', { username: 'chatonly', apps: { aimedia: true } })).status, 403);
  assert.equal(appsOf(L.findUser('chatonly')).aimedia, false);
  assert.equal((await owner.call('POST', '/api/admin/apps', { username: 'chatonly', apps: { aimedia: true } })).status, 200);
  assert.equal((await off.call('GET', '/api/tai/status')).data.mediaAllowed, true);
  assert.equal((await off.call('POST', '/api/tai/media', { mode: 'image', prompt: 'a cube' })).status, 200);
  assert.equal((await owner.call('POST', '/api/admin/apps', { username: 'chatonly', apps: { ai: false } })).status, 200);
  assert.equal(appsOf(L.findUser('chatonly')).aimedia, false); assert.equal((await off.call('GET', '/api/tai/status')).data.can, false);
  assert.equal((await owner.call('POST', '/api/admin/apps', { username: 'chatonly', apps: { ai: true } })).status, 200);
  assert.equal((await off.call('GET', '/api/tai/status')).data.mediaAllowed, false, 'turning TrivediAI on again does not bring pictures back');
});

test('the one-time change: logins that have TrivediAI today keep pictures; others and later ones do not; it runs only once', async () => {
  await makeUser('old.ai', { apps: { ai: true, aimedia: false } }); await makeUser('old.hotel', { apps: { hotel: true } }); await makeUser('old.pics', { apps: { aimedia: true } });
  assert.equal(appOn(L.findUser('old.ai'), 'aimedia'), false, 'the TrivediAI box alone no longer gives pictures');
  assert.equal(appOn(L.findUser('old.ai'), 'aicode'), true, 'coding and the desktop helpers still come with the TrivediAI box');
  L.sql.exec('DELETE FROM acct_done');   // as the website is the first time this code runs
  assert.ok(migrateMedia(L) >= 2);
  assert.equal(appsOf(L.findUser('old.ai')).aimedia, true); assert.equal(appsOf(L.findUser('old.hotel')).aimedia, false); assert.equal(appOn(L.findUser('old.pics'), 'aimedia'), true);
  await makeUser('later', { apps: { ai: true } });
  assert.equal(migrateMedia(L), 0); assert.equal(appsOf(L.findUser('later')).aimedia, false);
});

test('the owner\'s People list has the box in plain words; ticking it also ticks TrivediAI, unticking TrivediAI unticks it', async () => {
  const dom = new JSDOM('<div id="people"></div>', { url: 'https://trivedipos.com/account', runScripts: 'outside-only' }), w = dom.window, posts = [];
  const users = [{ username: 'a', name: 'Ann', apps: { ai: false, aimedia: false } }, { username: 'p', name: 'Pat', pending: true, emailVerified: true, apps: { ai: false, aimedia: false } }];
  w.fetch = (u, o) => { if (o.method === 'POST') posts.push(JSON.parse(o.body)); return Promise.resolve({ ok: true, status: 200, json: async () => (u === '/api/me' ? { admin: true } : u === '/api/bo/me' ? { places: [] } : u === '/api/bo/members' ? { members: [] } : { users }) }); };
  w.eval(fs.readFileSync(new URL('../site/people.js', import.meta.url), 'utf8'));
  const box = (n, k) => w.document.querySelector('input[data-u="' + n + '"][data-app="' + k + '"]'), wait = () => new Promise(r => setTimeout(r, 50));
  await wait();
  assert.match(box('a', 'aimedia').parentNode.textContent, /Pictures, video and ads/); assert.equal(box('a', 'aimedia').checked, false);
  box('p', 'aimedia').click(); assert.equal(box('p', 'ai').checked, true); box('p', 'ai').click(); assert.equal(box('p', 'aimedia').checked, false);
  box('a', 'aimedia').click(); await wait(); assert.deepEqual(posts.at(-1), { username: 'a', apps: { aimedia: true, ai: true } });
});

test('his own video, added in Chat: asked for on the Mac as a change of THAT video, only when the Mac can, never for a login with the switch off', async () => {
  sent = []; const args = []; const real = S.queue.push.bind(S.queue); S.queue.push = it => { if (it.op === 'media_new') args.push(it.args); return real(it); };
  try {
    let r = await on.call('POST', '/api/tai/media', { mode: 'video', prompt: 'cut the first 5 seconds', change: 'cut the first 5 seconds', source: true, editUp: true });
    assert.equal(r.status, 503); assert.match(r.data.error, /cannot change your own videos right now/); assert.equal(args.length, 0, 'an older Mac program is never asked');
    S.info = { ...S.info, media: { ...S.info.media, videoEdit: true } };
    assert.equal((await on.call('GET', '/api/tai/status')).data.media.videoEdit, true);
    r = await on.call('POST', '/api/tai/media', { mode: 'video', prompt: 'cut the first 5 seconds', change: 'cut the first 5 seconds', source: true, editUp: true });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(args.length, 1); assert.equal(args[0].editUp, true); assert.equal(args[0].change, 'cut the first 5 seconds'); assert.equal(args[0].source, true); assert.equal(args[0].from, '');
    r = await on.call('POST', '/api/tai/media', { mode: 'video', prompt: 'a dog', source: true }); assert.equal(r.status, 200); assert.ok(!('editUp' in args[1]), 'a start photo is not a change'); assert.equal(args[1].change, '');
    r = await on.call('POST', '/api/tai/media', { mode: 'image', prompt: 'a dog', source: true, editUp: true }); assert.ok(!('editUp' in args[2]), 'pictures never');
    await makeUser('novideo', { apps: { ai: true, aimedia: false } }); const nv = new Br('10.0.0.44'); await nv.login('novideo');   // 'chatonly' got the switch from the one-time move above
    r = await nv.call('POST', '/api/tai/media', { mode: 'video', prompt: 'cut it', source: true, editUp: true }); assert.equal(r.status, 403); assert.equal(r.data.error, MEDIA_OFF); assert.equal(args.length, 3);
    r = await on.call('POST', '/api/tai/media', { mode: 'video', prompt: 'make it a sex scene', change: 'make it a sex scene', source: true, editUp: true }); assert.notEqual(r.status, 200); assert.equal(args.length, 3, 'the word check still applies');
  } finally { S.queue.push = real; }
});

test('the e-mail about a new sign-up opens People and logins, where it is approved', () => {
  const src = fs.readFileSync(new URL('../src/accounts.js', import.meta.url), 'utf8');
  assert.match(src, /New sign-up waiting[^\n]*SITE \+ '\/account#people\\n'/); assert.ok(!/Approve or deny it in Ledger Desk/.test(src));
});
