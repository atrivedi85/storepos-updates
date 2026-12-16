// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/studio.test.mjs
// Studio (cloud/src/studio.js + home/agent/trivedi_home.py): the site owner's page for jobs on his own Mac.
// This starts the REAL Mac program (Python) against the test server, with its "copy" test engine (no AI), and walks one job
// from upload to download. Names and files are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start } from './harness.mjs';
import { _studioTest } from '../src/studio.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let h, L, owner, staff, agent, tmp, key;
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
async function makeUser(name, extra) {
  const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra };
  L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 15000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail('timed out waiting for ' + what); await sleep(150); } }
function startAgent(k) {
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ server: h.url, key: k, dataDir: path.join(tmp, 'data'), copyTo: path.join(tmp, 'nas'), engine: { type: 'copy', delay: 0.05 } }));
  return spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, stdio: 'ignore' });
}
const FACE = crypto.randomBytes(50000), VIDEO = crypto.randomBytes(2 * 1024 * 1024 + 12345);   // stand-ins: the relay must hand over every byte unchanged
async function upload(job, kind, name, bytes, piece = 700000) {
  for (let off = 0; off < bytes.length; off += piece) {
    const part = bytes.subarray(off, off + piece);
    const r = await fetch(h.url + `/api/studio/upload?job=${job}&kind=${kind}&name=${encodeURIComponent(name)}&offset=${off}&total=${bytes.length}`, { method: 'POST', headers: owner.hdr({ 'content-type': 'application/octet-stream' }), body: part });
    assert.equal(r.status, 200, await r.text());
  }
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true }); await makeUser('staff1', {});
  owner = new Br('10.0.0.1'); await owner.login('owner1'); staff = new Br('10.0.0.2'); await staff.login('staff1');
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'));
});
after(async () => {
  if (agent) agent.kill('SIGKILL');
  const S = _studioTest.st(L); for (const w of S.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } for (const w of S.pending.values()) clearTimeout(w.to);
  await sleep(100); h.close(); fs.rmSync(tmp, { recursive: true, force: true });
});

test('only the site owner gets in; nobody without an account', async () => {
  assert.equal((await staff.call('GET', '/api/studio/status')).status, 403);
  assert.equal((await staff.call('POST', '/api/studio/key', {})).status, 403);
  assert.equal((await staff.call('GET', '/api/studio/jobs')).status, 403);
  assert.equal((await staff.call('GET', '/api/studio/file?job=abcdef123456&kind=result')).status, 403);
  const anon = await fetch(h.url + '/api/studio/status', { headers: { 'x-ld': '1' } }); assert.equal(anon.status, 401);
  const s = await owner.call('GET', '/api/studio/status'); assert.equal(s.status, 200); assert.equal(s.data.online, false); assert.equal(s.data.hasKey, false);
});

test('the Mac program needs the right key', async () => {
  const no = await fetch(h.url + '/api/studio-agent/poll', { method: 'POST', headers: { 'x-ld': '1', 'x-studio-key': 'a'.repeat(64) }, body: '{}' }); assert.equal(no.status, 403);
  const k = await owner.call('POST', '/api/studio/key', {}); assert.equal(k.status, 200); key = k.data.key; assert.match(key, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(L.cfg()).includes(key), 'the key itself is not kept on the server');
  const bad = await fetch(h.url + '/api/studio-agent/poll', { method: 'POST', headers: { 'x-ld': '1', 'x-studio-key': 'b'.repeat(64) }, body: '{}' }); assert.equal(bad.status, 403);
  const off = await owner.call('GET', '/api/studio/jobs'); assert.equal(off.status, 503); assert.match(off.data.error, /not connected/);
});

test('a whole job: upload, work, watch, download, delete', async () => {
  agent = startAgent(key);
  const s = await until(async () => { const r = await owner.call('GET', '/api/studio/status'); return r.data.online && r.data.info ? r.data : null; }, 'the Mac to connect');
  assert.equal(s.info.engineReady, true);
  const j = await owner.call('POST', '/api/studio/job', { name: 'Test: clip/one' }); assert.equal(j.status, 200, JSON.stringify(j.data)); const id = j.data.job.id;
  const early = await owner.call('POST', '/api/studio/start', { job: id }); assert.equal(early.status, 400); assert.match(early.data.error, /face photo/);
  const wrong = await fetch(h.url + `/api/studio/upload?job=${id}&kind=face&name=x.exe&offset=0&total=5`, { method: 'POST', headers: owner.hdr({}), body: Buffer.from('hello') }); assert.equal(wrong.status, 400);
  await upload(id, 'face', 'me.jpg', FACE); await upload(id, 'target', 'clip.mp4', VIDEO);
  const st = await owner.call('POST', '/api/studio/start', { job: id, quality: 'best' }); assert.equal(st.status, 200, JSON.stringify(st.data));
  const done = await until(async () => { const r = await owner.call('GET', '/api/studio/jobs'); const x = (r.data.jobs || []).find(x => x.id === id); return x && x.state === 'done' ? x : null; }, 'the job to finish');
  assert.equal(done.progress, 100); assert.equal(done.files.result.size, VIDEO.length);
  // download (whole file, streamed in pieces)
  const dl = await fetch(h.url + `/api/studio/file?job=${id}&kind=result&dl=1`, { headers: owner.hdr({}) }); assert.equal(dl.status, 200);
  assert.match(dl.headers.get('content-disposition'), /^attachment; filename="Test  clip one - result\.mp4"$/); assert.equal(dl.headers.get('content-type'), 'video/mp4');
  assert.ok(Buffer.from(await dl.arrayBuffer()).equals(VIDEO), 'every byte comes back unchanged');
  // a video player asks for parts
  const part = await fetch(h.url + `/api/studio/file?job=${id}&kind=result`, { headers: owner.hdr({ range: 'bytes=1000000-1500099' }) }); assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 1000000-1500099/${VIDEO.length}`); assert.ok(Buffer.from(await part.arrayBuffer()).equals(VIDEO.subarray(1000000, 1500100)));
  const tail = await fetch(h.url + `/api/studio/file?job=${id}&kind=result`, { headers: owner.hdr({ range: 'bytes=-100' }) }); assert.equal(tail.status, 206); assert.ok(Buffer.from(await tail.arrayBuffer()).equals(VIDEO.subarray(VIDEO.length - 100)));
  const past = await fetch(h.url + `/api/studio/file?job=${id}&kind=result`, { headers: owner.hdr({ range: 'bytes=99999999-' }) }); assert.equal(past.status, 416);
  const face = await fetch(h.url + `/api/studio/file?job=${id}&kind=face`, { headers: owner.hdr({}) }); assert.ok(Buffer.from(await face.arrayBuffer()).equals(FACE));
  // the copy for the NAS folder, and nothing kept on the server
  assert.equal(fs.readdirSync(path.join(tmp, 'nas')).length, 1);
  assert.equal((await staff.call('GET', `/api/studio/file?job=${id}&kind=result`)).status, 403);
  assert.equal((await owner.call('GET', '/api/studio/file?job=../../etc&kind=result')).status, 404);
  const del = await owner.call('POST', '/api/studio/delete', { job: id }); assert.equal(del.status, 200);
  assert.ok(!fs.existsSync(path.join(tmp, 'data', 'jobs', id)));
  assert.equal((await owner.call('GET', '/api/studio/jobs')).data.jobs.length, 0);
});

test('a new key shuts the old Mac program out', async () => {
  const k2 = await owner.call('POST', '/api/studio/key', {}); assert.equal(k2.status, 200); assert.notEqual(k2.data.key, key);
  const old = await fetch(h.url + '/api/studio-agent/poll', { method: 'POST', headers: { 'x-ld': '1', 'x-studio-key': key }, body: '{}' }); assert.equal(old.status, 403);
  assert.equal((await owner.call('GET', '/api/studio/status')).data.online, false);
});

test('pairing: the Mac makes its own key, the owner presses Connect, and only the fingerprint ever reaches the website', async () => {
  const mine = crypto.randomBytes(32).toString('hex'), print = crypto.createHash('sha256').update(mine).digest('hex');
  assert.equal((await staff.call('POST', '/api/studio/pair', { hash: print })).status, 403);
  assert.equal((await owner.call('POST', '/api/studio/pair', { hash: 'not-a-fingerprint' })).status, 400);
  assert.equal((await owner.call('POST', '/api/studio/pair', { hash: mine.slice(0, 60) })).status, 400);
  const r = await owner.call('POST', '/api/studio/pair', { hash: print.toUpperCase() }); assert.equal(r.status, 200); assert.deepEqual(r.data, { ok: true }, 'no key comes back');
  assert.equal(L.cfg().studioKeyHash, print); assert.ok(!JSON.stringify(L.cfg()).includes(mine));
  if (agent) agent.kill('SIGKILL'); agent = startAgent(mine);
  await until(async () => (await owner.call('GET', '/api/studio/status')).data.online, 'the paired Mac to connect');
  const wrong = await fetch(h.url + '/api/studio-agent/poll', { method: 'POST', headers: { 'x-ld': '1', 'x-studio-key': print }, body: '{}' }); assert.equal(wrong.status, 403, 'the fingerprint is not the key');
});
