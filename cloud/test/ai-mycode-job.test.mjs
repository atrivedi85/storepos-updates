// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-mycode-job.test.mjs
// "My code keeps building on the Mac" (Dec 30 2026): /api/tai/build/job (cloud/src/ai.js) + the "mybuild" block of home/agent/trivedi_home.py.
// 1. The rules: one made-up list of actions (mycode-parity.json) goes through the page's logic.js and the Mac's Python copy; both must answer the same.
// 2. The routes: who may use them, what is refused, nobody reads another person's build, and the answer for a Mac program that is older than this.
// The REAL Mac program runs against the test server with a stand-in for Ollama (no AI, no network). Every person and app is made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start } from './harness.mjs';
import { _studioTest } from '../src/studio.js';
import { jobPath } from '../src/ai.js';
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mod = { exports: {} }; new Function('module', fs.readFileSync(path.join(root, 'cloud/site/ai/mycode/logic.js'), 'utf8'))(mod); const LG = mod.exports;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 20000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail('timed out waiting for ' + what); await sleep(60); } }
const hex = n => n.toString(16).padStart(32, '0');

// ---------- 1. the rules ----------
const FX = JSON.parse(fs.readFileSync(path.join(root, 'cloud/test/mycode-parity.json'), 'utf8'));
const long = v => (v && typeof v === 'object' && !Array.isArray(v) && typeof v.repeat === 'string' ? v.repeat.repeat(v.times) + (v.then ? long(v.then) : '') : v);
const actions = FX.actions.flatMap(a => (a.many ? Array.from({ length: a.many }, (_, i) => ({ do: 'write', path: 'f' + i + '.txt', content: 'file ' + i })) : [Object.fromEntries(Object.entries(a).map(([k, v]) => [k, long(v)]))]));
const digest = (files, list) => { const h = crypto.createHash('sha256'); for (const f of list) h.update(f.path + '\n' + files[f.path] + '\n', 'utf8'); return h.digest('hex'); };
const PY = `
import json, sys, hashlib
sys.path.insert(0, sys.argv[1])
import trivedi_home as th
fx = json.load(open(sys.argv[2], encoding='utf-8'))
def long(v):
    return v['repeat'] * v['times'] + (long(v['then']) if v.get('then') else '') if isinstance(v, dict) and isinstance(v.get('repeat'), str) else v
acts = []
for a in fx['actions']:
    acts += [{'do': 'write', 'path': 'f%d.txt' % i, 'content': 'file %d' % i} for i in range(a['many'])] if a.get('many') else [{k: long(v) for k, v in a.items()}]
files, state, rows = {}, {}, []
for a in acts:
    out = th.mb_apply(files, state, a)
    lst = th.mb_list_files(files)
    h = hashlib.sha256()
    for f in lst:
        h.update((f['path'] + '\\n' + files[f['path']] + '\\n').encode('utf-8'))
    rows.append({'out': out, 'state': {'reads': state.get('reads'), 'preview': state.get('preview')}, 'note': th.mb_note(a, out['reply']), 'list': lst, 'files': h.hexdigest()})
st = {'reads': fx['reads']}
opened = th.mb_open_files(files, st)
print(json.dumps({'rows': rows, 'open': list(opened), 'openState': st, 'paths': [th.mb_safe_rel(p) for p in fx['paths']],
                  'caps': [th.MB_MAX_FILE, th.MB_MAX_PROJECT, th.MB_MAX_FILES, th.MB_MAX_STEPS], 'noRun': th.MB_NO_RUN, 'badPath': th.MB_BAD_PATH, 'endings': list(th.MB_ENDINGS)}))
`;

test('the rules: the page (logic.js) and the Mac (Python) give the same answer for every action in one shared made-up list', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbpar-'));
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, 'home/agent/config.example.json'), 'utf8')); cfg.dataDir = path.join(tmp, 'data');
    fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify(cfg));
    const r = spawnSync('python3', ['-c', PY, path.join(root, 'home/agent'), path.join(root, 'cloud/test/mycode-parity.json')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    assert.equal(r.status, 0, r.stderr);
    const py = JSON.parse(r.stdout);
    const files = {}, state = {}, seen = new Set();
    assert.ok(actions.length > 250);
    actions.forEach((a, i) => {
      const out = LG.apply(files, state, a), list = LG.listFiles(files);
      const js = { out, state: { reads: state.reads === undefined ? null : state.reads, preview: state.preview === undefined ? null : state.preview }, note: LG.note(a || {}, out.reply), list, files: digest(files, list) };
      assert.deepEqual(py.rows[i], JSON.parse(JSON.stringify(js)), 'action ' + i + ': ' + JSON.stringify(a).slice(0, 160));
      seen.add(out.text.replace(/[^A-Za-z ]+.*/, '').trim());
    });
    // the list really covers what it should (so a rule cannot go untested by accident)
    for (const want of ['Wrote', 'Changed', 'Looked at', 'Deleted', 'Showing', 'The text to replace was not found in', 'That text appears more than once in', 'That file name is not allowed here', 'That file is too big', 'The project would be too big',
      'That would make the project too big', 'This project already has', 'No file text was given', 'Only', 'The AI wanted to run a command', 'The AI asked for something this page cannot do', 'Which colours do you want', 'Your app is ready', 'There is no file'])
      assert.ok([...seen].some(t => t.startsWith(want)), 'the list has no action that ends in: ' + want + ' (' + [...seen].join(' | ') + ')');
    assert.equal(Object.keys(files).length, LG.MAX_FILES);
    const st = { reads: FX.reads.slice() }, opened = LG.openFiles(files, st);
    assert.deepEqual(py.open, Object.keys(opened)); assert.deepEqual(py.openState, st);
    // file names: the page, the Mac and the website's own check agree on every name
    FX.paths.forEach((p, i) => { assert.equal(py.paths[i], LG.safeRel(p), 'the Mac and the page disagree on ' + JSON.stringify(p)); assert.equal(jobPath(p), LG.safeRel(p), 'the website and the page disagree on ' + JSON.stringify(p)); });
    assert.ok(FX.paths.filter(p => LG.safeRel(p)).length >= 8 && FX.paths.filter(p => !LG.safeRel(p)).length >= 30);
    assert.deepEqual(py.caps, [LG.MAX_FILE, LG.MAX_PROJECT, LG.MAX_FILES, LG.MAX_STEPS]); assert.equal(py.noRun, LG.NO_RUN); assert.equal(py.badPath, LG.BAD_PATH); assert.deepEqual(py.endings, LG.ENDINGS);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// ---------- 2. the routes ----------
let h, L, owner, sam, alex, staff, agent = null, fake, tmp, key, seen = [], hold = null, holdFrom = 0;   // hold: the stand-in AI waits for this before answering (from answer number holdFrom on)
const plans = {};   // task -> the actions the stand-in AI answers with, one per step
class Br {
  constructor(ip) { this.jar = {}; this.ip = ip; }
  async call(method, p, body, raw) {
    const r = await fetch(h.url + p, { method, redirect: 'manual', headers: { 'x-ld': '1', 'cf-connecting-ip': this.ip, cookie: Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
}
async function person(name, ip, extra) {
  const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u);
  const b = new Br(ip), r = await b.call('POST', '/api/login', { username: name, auth: await V.authFor(name, PW) }); assert.equal(r.status, 200, JSON.stringify(r.data)); return b;
}
const PAGE = '<!DOCTYPE html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Tip helper</h1></body></html>';
const PLAN = () => [{ do: 'write', path: 'index.html', content: PAGE, say: 'Making the page.' }, { do: 'write', path: 'style.css', content: 'h1{color:teal}', say: 'Making it look nice.' }, { do: 'run', cmd: 'npm install', say: 'Getting ready.' },
  { do: 'preview', path: 'index.html', say: 'Showing it.' }, { do: 'done', say: 'Finished', answer: 'Your tip helper is ready.' }];
const body = (id, task, more) => ({ id, task, history: [], state: { reads: [], preview: null }, project: { name: 'Sample app', files: {} }, ...more });
const clearLine = () => { const S = _studioTest.st(L); for (const w of S.waiters.splice(0)) { clearTimeout(w.to); w.resolve(null); } };

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  owner = await person('owner1', '10.3.0.1', { admin: true }); sam = await person('sam1', '10.3.0.2', { apps: { ai: true } }); alex = await person('alex1', '10.3.0.3', { apps: { ai: true, aicode: true } }); staff = await person('staff1', '10.3.0.4', { apps: { hotel: true } });
  fake = http.createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'sample-coder:latest', size: 5 * 1024 ** 3 }] }));
    if (req.url === '/api/chat' && req.method === 'POST') {
      let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
        const q = JSON.parse(b); seen.push(q); if (hold && seen.length >= holdFrom) await hold;
        const task = Object.keys(plans).find(t => q.messages[1].content.includes('TASK: ' + t)), a = (plans[task] || []).shift() || { do: 'done', say: 'Finished', answer: 'All done.' };
        res.end(JSON.stringify({ model: q.model, message: { role: 'assistant', content: JSON.stringify(a) }, done: true }));
      }); return;
    }
    res.end('{}');
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbjob-'));
  key = (await owner.call('POST', '/api/studio/key', {})).data.key; assert.match(key, /^[a-f0-9]{64}$/);
});
after(async () => {
  if (agent) agent.kill('SIGKILL'); fake.closeAllConnections(); fake.close();
  const S = _studioTest.st(L); clearLine(); for (const w of S.pending.values()) clearTimeout(w.to);
  await sleep(100); h.close(); fs.rmSync(tmp, { recursive: true, force: true });
});

test('who may use it, and what is refused before anything reaches the Mac', async () => {
  assert.equal((await fetch(h.url + '/api/tai/build/job?id=' + hex(1), { headers: { 'x-ld': '1' } })).status, 401);
  for (const [m, p, b] of [['POST', '/api/tai/build/job', body(hex(1), 'x')], ['GET', '/api/tai/build/job?id=' + hex(1)], ['POST', '/api/tai/build/job/stop', { id: hex(1) }], ['POST', '/api/tai/build/job/have', { id: hex(1) }]]) {
    const r = await staff.call(m, p, b); assert.equal(r.status, 403, p); assert.equal(r.data.error, 'Building apps is not turned on for your login. Ask the owner to turn it on.');
  }
  const bad = async (b, words) => { const r = await sam.call('POST', '/api/tai/build/job', b); assert.equal(r.status, 400, JSON.stringify(r.data)); assert.match(r.data.error, words); };
  await bad(body('nope', 'A tip helper'), /has no id/); await bad(body(hex(1).toUpperCase().replace(/0/g, 'A'), 'A tip helper'), /has no id/);
  await bad(body(hex(1), '   '), /Say what you want built/); await bad(body(hex(1), 'x'.repeat(4001)), /under 4,000 letters/);
  await bad(body(hex(1), 'x', { history: 'no' }), /history must be a list/); await bad(body(hex(1), 'x', { project: null }), /project information is missing/);
  await bad(body(hex(1), 'x', { project: { name: 'n'.repeat(61), files: {} } }), /60 letters or less/); await bad(body(hex(1), 'x', { project: { name: 'n', files: [] } }), /project files are missing/);
  for (const p of ['../x.html', '/etc/passwd', 'C:/x.html', '.env', 'run.sh', 'a/../b.html', 'a//b.html', ' a.html', 'a\\b.js']) await bad(body(hex(1), 'x', { project: { name: 'n', files: { [p]: 'x' } } }), /file name is not allowed/);
  await bad(body(hex(1), 'x', { project: { name: 'n', files: { 'a.js': 'x'.repeat(400001) } } }), /too big \(over 400,000 letters\)/);
  await bad(body(hex(1), 'x', { project: { name: 'n', files: { 'a.js': 5 } } }), /too big/);
  await bad(body(hex(1), 'x', { project: { name: 'n', files: Object.fromEntries(Array.from({ length: 201 }, (_, i) => ['f' + i + '.txt', 'x'])) } }), /too many files \(the most is 200\)/);
  await bad(body(hex(1), 'x', { project: { name: 'n', files: Object.fromEntries(['a', 'b', 'c', 'd'].map(n => [n + '.js', 'x'.repeat(400000)])) } }), /too big \(over 1,500,000 letters\)/);
  // a good request with no Mac connected: said plainly, nothing kept
  const off = await sam.call('POST', '/api/tai/build/job', body(hex(1), 'A tip helper')); assert.equal(off.status, 503); assert.match(off.data.error, /not connected/);
  assert.equal((await sam.call('GET', '/api/tai/build/job?id=nope')).status, 404); assert.equal((await sam.call('GET', '/api/tai/build/job?id=' + hex(1) + '&from=x')).status, 404);
});

test('a Mac program that is older than this: start answers "not available" so the page builds the old way', async () => {
  // a stand-in for the Mac program of before today: it knows build_start / build_read but not the new requests
  const stop = new AbortController(), asked = []; let on = true;
  const b64u = { enc: s => Buffer.from(s, 'utf8').toString('base64url'), dec: s => Buffer.from(s, 'base64url').toString('utf8') };
  const hd = { 'x-studio-key': key, 'x-ld': '1', 'content-type': 'application/octet-stream' };
  const line = (async () => {
    while (on) {
      try {
        const r = await fetch(h.url + '/api/studio-agent/poll', { method: 'POST', headers: hd, body: JSON.stringify({ version: '1.38.0' }), signal: stop.signal });
        if (r.status !== 200) continue;
        const m = JSON.parse(b64u.dec(r.headers.get('x-studio-req'))); await r.arrayBuffer(); asked.push(m.op);
        const known = { ai_load: { jobs: [], max: 3 }, build_start: { id: 'step1' } }[m.op];
        const res = known ? { id: m.id, json: true } : { id: m.id, error: 'Unknown request' };
        await fetch(h.url + '/api/studio-agent/done', { method: 'POST', headers: { ...hd, 'x-studio-res': b64u.enc(JSON.stringify(res)) }, body: known ? JSON.stringify(known) : '' });
      } catch (e) { if (on) await sleep(50); }
    }
  })();
  try {
    await until(async () => (await sam.call('GET', '/api/tai/load')).data.online, 'the old Mac program to connect');
    const r = await sam.call('POST', '/api/tai/build/job', body(hex(2), 'A tip helper'));
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.deepEqual(r.data, { available: false });
    assert.equal((await sam.call('GET', '/api/tai/build/job?id=' + hex(2))).status, 404);
    assert.equal((await sam.call('POST', '/api/tai/build/job/stop', { id: hex(2) })).status, 404);
    assert.deepEqual((await sam.call('POST', '/api/tai/build/job/have', { id: hex(2) })).data, { ok: true });
    assert.deepEqual(asked.filter(o => o.startsWith('mybuild')), ['mybuild_start', 'mybuild_read', 'mybuild_stop', 'mybuild_done']);
    // ... and the old way still works with it
    const s = await sam.call('POST', '/api/tai/build/step', { task: 'A tip helper', history: [], project: { name: 'Sample app', files: [], open: {} }, lastRun: null, tools: {} });
    assert.equal(s.status, 200, JSON.stringify(s.data)); assert.equal(s.data.id, 'step1');
  } finally { on = false; stop.abort(); await line; clearLine(); }
});

test('the real Mac program: a build runs to the end with nobody asking; only its own person can read, stop or remove it', async () => {
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ server: h.url, key, dataDir: path.join(tmp, 'data'), engine: { type: 'copy' }, ollama: 'http://127.0.0.1:' + fake.address().port, aiMax: 3, web: { enabled: false } }));
  agent = spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, stdio: 'ignore' });
  await until(async () => { const r = (await sam.call('GET', '/api/tai/status')).data; return r.online && r.models && r.models.length; }, 'the Mac program to connect');
  plans['A tip helper'] = PLAN();
  const st = await sam.call('POST', '/api/tai/build/job', body(hex(3), 'A tip helper', { project: { name: 'Sample app', files: { 'notes.txt': 'kept' } } }));
  assert.equal(st.status, 200, JSON.stringify(st.data)); assert.deepEqual(st.data, { id: hex(3) });
  await until(() => seen.length >= 5, 'the Mac to do all five steps by itself');   // nobody asks how it is going
  await sleep(300);
  // the job is on the Mac as ONE data file in that person's own folder; no project file exists as a file
  const all = fs.readdirSync(path.join(tmp, 'data'), { recursive: true }).map(String);
  assert.deepEqual(all.filter(f => /\.(html|css|js|txt)$/.test(f)), []); assert.equal(all.filter(f => /^mybuild\/u-[a-f0-9]{32}\/[a-f0-9]{32}\.json$/.test(f.replace(/\\/g, '/'))).length, 1);
  assert.ok(!all.some(f => f.includes(hex(3))), 'the page\'s secret id is not the name on the Mac');
  const r = (await sam.call('GET', '/api/tai/build/job?id=' + hex(3) + '&from=0.0')).data;
  assert.equal(r.state, 'done'); assert.deepEqual(r.steps.map(s => s.text), ['Wrote index.html', 'Wrote style.css', 'Showing index.html', 'Your tip helper is ready.']);
  assert.deepEqual(Object.keys(r.files).sort(), ['index.html', 'style.css']); assert.equal(r.files['index.html'], PAGE); assert.deepEqual(r.st, { reads: [], preview: 'index.html' }); assert.equal(r.more, false);
  assert.deepEqual(r.history.map(x => x.do), ['write', 'write', 'run', 'preview', 'done']); assert.match(r.history[2].result, /^Nothing can be run or installed here/);
  assert.match(seen[3].messages[1].content, /command: npm install\nexit: 1\nNothing can be run or installed here/); assert.match(seen[0].messages[1].content, /notes\.txt/);
  // only what is new since the page's place
  const r2 = (await sam.call('GET', '/api/tai/build/job?id=' + hex(3) + '&from=' + r.n + '.' + r.f)).data; assert.deepEqual([r2.steps, r2.files, r2.gone], [[], {}, []]);
  // nobody else: another person, and the owner's own login, with the very same id
  for (const who of [alex, owner]) {
    assert.equal((await who.call('GET', '/api/tai/build/job?id=' + hex(3) + '&from=0.0')).status, 404);
    assert.equal((await who.call('POST', '/api/tai/build/job/stop', { id: hex(3) })).status, 404);
    assert.deepEqual((await who.call('POST', '/api/tai/build/job/have', { id: hex(3) })).data, { ok: true });
  }
  assert.equal((await sam.call('GET', '/api/tai/build/job?id=' + hex(3))).data.state, 'done', 'somebody else saying "I have it" removed nothing');
  // "I have it": the Mac's copy goes
  assert.deepEqual((await sam.call('POST', '/api/tai/build/job/have', { id: hex(3) })).data, { ok: true });
  assert.equal((await sam.call('GET', '/api/tai/build/job?id=' + hex(3))).status, 404);
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'data', 'mybuild'), { recursive: true }).map(String).filter(f => f.endsWith('.json')), []);
});

test('one build per person, the gauge, Stop, and a question for the person', async () => {
  let go; hold = new Promise(r => { go = r; }); seen = [];
  plans['App one'] = PLAN(); plans['App two'] = PLAN();
  const a = await sam.call('POST', '/api/tai/build/job', body(hex(4), 'App one')); assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.deepEqual((await sam.call('POST', '/api/tai/build/job', body(hex(4), 'App one'))).data, { id: hex(4) }, 'asking twice with the same id starts once');
  const two = await sam.call('POST', '/api/tai/build/job', body(hex(5), 'App two')); assert.equal(two.status, 400); assert.equal(two.data.error, 'You already have an app being built. Wait for it to finish, or open it and press Stop.');
  await until(() => seen.length >= 1, 'the first step to reach the AI');
  const live = (await sam.call('GET', '/api/tai/build/job?id=' + hex(4))).data; assert.equal(live.state, 'working'); assert.equal(live.status, 'Step 1: thinking'); assert.equal(live.step, 1);
  // the gauge is truthful: the person sees their own build, everybody else sees "another person" building
  await sleep(3100);   // the website keeps the Mac's answer for 3 seconds
  const mine = (await sam.call('GET', '/api/tai/load')).data, theirs = (await alex.call('GET', '/api/tai/load')).data;
  assert.deepEqual(mine.jobs, [{ kind: 'build', mine: true, state: 'running', left: null }]); assert.deepEqual(theirs.jobs, [{ kind: 'build', mine: false, state: 'running', left: null }]); assert.equal(mine.state, 'busy');
  // another person is not held back by it
  plans['Alex app'] = [{ do: 'ask_user', say: 'A question', answer: 'Which colours do you want?' }];
  assert.equal((await alex.call('POST', '/api/tai/build/job', body(hex(4), 'Alex app'))).status, 200, 'the same id from another person is another job');
  // Stop
  assert.deepEqual((await sam.call('POST', '/api/tai/build/job/stop', { id: hex(4) })).data, { state: 'stopped' });
  go(); hold = null;
  const s = (await sam.call('GET', '/api/tai/build/job?id=' + hex(4))).data; assert.equal(s.state, 'stopped'); assert.deepEqual(s.steps, [{ kind: 'ai', text: 'Stopped, as you asked.' }]);
  await sleep(400);
  assert.deepEqual((await sam.call('GET', '/api/tai/build/job?id=' + hex(4))).data.files, {}, 'the answer that came after Stop was dropped');
  // a question ends the job as "asking"; each person reads their own job under the same id
  const q = await until(async () => { const r = (await alex.call('GET', '/api/tai/build/job?id=' + hex(4))).data; return r.state === 'asking' ? r : null; }, 'the question');
  assert.deepEqual(q.steps, [{ kind: 'ask', text: 'Which colours do you want?' }]);
  // after Stop the person can build again
  const b = await sam.call('POST', '/api/tai/build/job', body(hex(5), 'App two')); assert.equal(b.status, 200, JSON.stringify(b.data));
  await until(async () => (await sam.call('GET', '/api/tai/build/job?id=' + hex(5))).data.state === 'done', 'the second app');
});

test('the Mac program restarts in the middle: the build is marked failed in plain words and keeps the files written so far', async () => {
  let go; seen = []; plans['Restart app'] = PLAN();
  hold = new Promise(r => { go = r; }); holdFrom = 3;   // two files get written, the third step stays with the AI
  const st = await sam.call('POST', '/api/tai/build/job', body(hex(6), 'Restart app')); assert.equal(st.status, 200, JSON.stringify(st.data));
  await until(() => seen.length >= 3, 'the third step to be with the AI'); await sleep(300);
  agent.kill('SIGKILL'); await sleep(200); clearLine(); go(); hold = null; holdFrom = 0;
  agent = spawn('python3', [path.join(root, 'home/agent/trivedi_home.py')], { env: { ...process.env, TRIVEDI_HOME_CONFIG: path.join(tmp, 'config.json') }, stdio: 'ignore' });
  const r = await until(async () => { const x = await sam.call('GET', '/api/tai/build/job?id=' + hex(6) + '&from=0.0'); return x.status === 200 ? x.data : null; }, 'the Mac program to be back', 40000);
  assert.equal(r.state, 'failed'); assert.deepEqual(r.steps.at(-1), { kind: 'error', text: 'The AI computer restarted. Ask again and it carries on with what was already written.' });
  assert.deepEqual(Object.keys(r.files).sort(), ['index.html', 'style.css']);
  assert.equal((await alex.call('GET', '/api/tai/build/job?id=' + hex(6))).status, 404, 'still nobody else');
});
