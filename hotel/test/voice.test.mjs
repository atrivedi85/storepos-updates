// Hotel Desk: voice to text (Dec 20 2026): the microphone button and the reservation Voice note. cloud/src/hotel-voice.js.
//   The AI PC is a STAND-IN (site.ai): it "hears" a fixed sentence. No real audio, guest or staff data.
// Runs by itself:  node --no-warnings hotel/test/voice.test.mjs "$PWD"      and also at the end of api.test.mjs.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const get = async (p, opt) => { const r = await call('GET', p, null, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const IN = ['buffer', 'signed', 'inspect'];

let master, owner, gm, desk, night, hk, hks, hotelA, hotelB, D; const core = () => site.coreOf(hotelA), coreB = () => site.coreOf(hotelB); const st = async c => (await call('GET', '/state', null, c ? { cookie: c } : {})).json;

await t('setup: a hotel with the 55-room starter, a weekly price on King (80.00 normal, 50.00 weekly from 7 nights), owner, manager, desk, night, housekeeping', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  let r = await ok('/master/hotelSave', { name: 'Birch Inn', ownerName: 'Bea Owner', ownerEmail: 'bea@birch.example', template: 'ky55' }, { cookie: master }); hotelA = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'beaowner12345' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@birch.example', 'Gus GM', 'manager'); desk = await mk('desk@birch.example', 'Dot Desk', 'desk'); night = await mk('night@birch.example', 'Nan Night', 'night'); hk = await mk('maid@birch.example', 'Mo Maid', 'hk'); hks = await mk('sup@birch.example', 'Sue Supervisor', 'hks');
  r = await ok('/master/hotelSave', { name: 'Cedar Lodge', ownerName: 'Cy Owner', ownerEmail: 'cy@cedar.example' }, { cookie: master }); hotelB = r.json.id;
  D = (await st()).config.bdate; const c0 = (await st()).config; await okOp('configSave', { config: { weeklyNights: 7, types: c0.types.map(x => ({ ...x, weekly: x.code === 'NK' ? 5000 : 0 })) } });
  assert.equal(c0.types.find(x => x.code === 'NK').rate, 8000);
});


// a made-up recording: 1 s of silence as a 16 kHz mono 16-bit WAV (base64)
const wavB64 = (sec = 1) => { const n = 16000 * sec, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b.toString('base64'); };
const asked = []; let can = true, fail = null;
site.ai = async (kind, body) => { asked.push({ kind, body }); if (fail) throw fail; if (kind === 'transcribeStatus') return { can }; if (kind === 'transcribe') return { text: ' Room 214 needs two extra towels. ' }; throw new Error('unexpected ' + kind); };

await t('status: the microphone button learns whether the AI PC can transcribe (any login, housekeeping too)', async () => {
  for (const c of [owner, gm, desk, night, hk, hks]) { const r = await get('/voice/status', { cookie: c }); assert.equal(r.can, true); }
  can = false; assert.equal((await get('/voice/status', { cookie: hk })).can, false); can = true;
  const e = new Error('off'); e.off = true; fail = e; assert.equal((await get('/voice/status')).can, false); fail = null;   // AI PC off: no button, no error
  assert.equal((await call('GET', '/voice/status', null, { cookie: '' })).status, 401);   // not signed in
});

await t('a recording comes back as words; the hint has room numbers, room type names and staff first names; the audio and words are not logged', async () => {
  asked.length = 0; const audio = wavB64(2);
  const r = await ok('/voice/transcribe', { audio }, { cookie: desk });
  assert.equal(r.json.ok, true); assert.equal(r.json.text, 'Room 214 needs two extra towels.');
  const a = asked.find(x => x.kind === 'transcribe'); assert.equal(a.body.audio, audio); assert.equal(a.body.lang, 'en');
  assert.match(a.body.hint, /^Front desk: /); assert.match(a.body.hint, /\b214\b/); assert.match(a.body.hint, /King/); assert.match(a.body.hint, /Dot/); assert.ok(a.body.hint.length <= 400);
  const log = core().rows('SELECT * FROM log').map(x => JSON.stringify(x)).join('\n'); assert.ok(!log.includes(audio.slice(40, 120))); assert.ok(!/towels/.test(log)); assert.match(log, /voice to text/);
  assert.ok((await ok('/voice/transcribe', { audio }, { cookie: hk })).json.ok);   // housekeeping may use it too
});

await t('refused: not signed in, no recording, not a WAV, too long (3 minutes), too many', async () => {
  assert.equal((await call('POST', '/voice/transcribe', { audio: wavB64() }, { cookie: '' })).status, 401);
  assert.equal((await call('POST', '/voice/transcribe', {}, { cookie: gm })).status, 400);
  assert.equal((await call('POST', '/voice/transcribe', { audio: Buffer.from('this is not a wav file at all, really not').toString('base64') }, { cookie: gm })).status, 400);
  assert.equal((await call('POST', '/voice/transcribe', { audio: wavB64(181) }, { cookie: gm })).status, 413);
  assert.equal((await call('POST', '/voice/transcribe', { audio: wavB64(180) }, { cookie: gm })).status, 200);   // exactly 3 minutes is fine
  let last = 200; for (let i = 0; i < 25 && last === 200; i++) last = (await call('POST', '/voice/transcribe', { audio: wavB64() }, { cookie: night })).status; assert.equal(last, 429);
});

await t('AI PC off or too old: plain sentences, nothing breaks', async () => {
  let e = new Error('The AI PC is off.'); e.off = true; e.code = 503; fail = e;
  let r = (await call('POST', '/voice/transcribe', { audio: wavB64() }, { cookie: owner })).json; assert.equal(r.ok, false); assert.equal(r.offline, true); assert.match(r.error, /AI PC is off/);
  e = new Error('old'); e.update = true; e.code = 503; fail = e;
  r = (await call('POST', '/voice/transcribe', { audio: wavB64() }, { cookie: owner })).json; assert.equal(r.ok, false); assert.match(r.error, /needs its program updated/);
  fail = null;
});

export const count = n; console.log('\nvoice: ' + n + ' passed');
