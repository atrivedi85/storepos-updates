// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-mycode-page.test.mjs      (MYCODE_SHOTS=<folder> also saves phone-size pictures)
// My code (cloud/site/ai/mycode) in a REAL browser at phone size with a pretend server (no AI, no Mac, made-up apps):
// the Mac builds by itself, the page is CLOSED, and the app is there when the page is opened again; Stop; a Mac that restarted;
// and a Mac program older than this, where the page still builds the old way, step by step.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
// GitHub's safety check has no browser: these are then skipped (as other browser checks are), never failed, so publishing is not blocked.
let chromium = null;
try { chromium = createRequire('/opt/npm-tools/node_modules/')('playwright').chromium; if (!fs.existsSync(chromium.executablePath())) chromium = null; } catch (e) { chromium = null; }
const skip = chromium ? false : 'no browser here';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), site = path.join(root, 'cloud/site'), SHOTS = process.env.MYCODE_SHOTS || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const PAGE = '<!DOCTYPE html><html><head><title>Tip helper</title><link rel="stylesheet" href="style.css"></head><body><h1 id="t">Tip helper</h1><script src="app.js" defer></script></body></html>';
const PLAN = [{ do: 'write', path: 'index.html', content: PAGE, say: 'Making the page.' }, { do: 'write', path: 'style.css', content: 'h1{color:teal}', say: 'Making it look nice.' },
  { do: 'write', path: 'app.js', content: 'document.getElementById("t").textContent = "Tip helper works";', say: 'Making it work.' }, { do: 'preview', path: 'index.html', say: 'Showing it.' }, { do: 'done', say: 'Finished', answer: 'Your tip helper is ready. Press Open the app.' }];
const TEXT = { write: a => 'Wrote ' + a.path, preview: a => 'Showing ' + a.path, done: a => a.answer };

// The pretend server. mode: 'mac' (the Mac builds by itself, a step every STEP_MS whether anybody asks or not), 'restart' (the Mac program restarts after two steps),
// 'slow' (a step never ends, for Stop), 'old' (a Mac program that does not know jobs: "not available").
let srv, url, mode = 'mac', calls = [], jobs = new Map(), STEP_MS = 500;
function runJob(j) {
  const tick = () => {
    if (j.state !== 'working') return;
    if (mode === 'slow') return void (j.timer = setTimeout(tick, 200));
    if (mode === 'restart' && j.step >= 2) { j.state = 'failed'; j.status = ''; j.steps.push({ kind: 'error', text: 'The AI computer restarted. Ask again and it carries on with what was already written.' }); return; }
    const a = PLAN[j.step]; j.step++;
    if (a.do === 'write') { j.files[a.path] = a.content; j.ver[a.path] = ++j.seq; }
    if (a.do === 'preview') j.st.preview = a.path;
    j.steps.push({ kind: a.do === 'done' ? 'ai' : 'did', text: TEXT[a.do](a) }); j.history.push({ do: a.do, say: a.say, result: 'ok', ...(a.path ? { path: a.path } : {}) });
    if (a.do === 'done') { j.state = 'done'; j.status = ''; return; }
    j.status = 'Step ' + (j.step + 1) + ': thinking'; j.timer = setTimeout(tick, STEP_MS);
  };
  j.timer = setTimeout(tick, STEP_MS);
}
function api(req, res, u, b) {
  const send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); }, p = u.pathname.replace('/api/tai/', '');
  calls.push(req.method + ' ' + p);
  if (p === 'status') return send(200, { can: true, name: 'sample person', online: true, ready: true, models: [], build: { allowed: true } });
  if (p === 'load') { const busy = [...jobs.values()].some(j => j.state === 'working'); return send(200, { can: true, online: true, state: busy ? 'busy' : 'free', busy: busy ? 1 : 0, max: 3, waiting: 0, place: null, cpu: 20, gpu: busy ? 90 : 5, memUsedGB: 40, memTotalGB: 96, model: 'sample-coder', jobs: busy ? [{ kind: 'build', mine: true, state: 'running', left: null }] : [] }); }
  if (p === 'transcribe') return send(200, { can: false });
  if (p === 'build/job' && req.method === 'POST') {
    if (mode === 'old') return send(200, { available: false });
    if (!jobs.has(b.id)) { const j = { state: 'working', status: 'Step 1: thinking', step: 0, steps: [], files: {}, ver: {}, seq: 0, history: b.history.slice(), st: { reads: [], preview: null }, t0: Date.now(), task: b.task, sent: Object.keys(b.project.files) }; jobs.set(b.id, j); runJob(j); }
    return send(200, { id: b.id });
  }
  if (p === 'build/job' && req.method === 'GET') {
    const j = jobs.get(u.searchParams.get('id')), m = /^(\d+)\.(\d+)$/.exec(u.searchParams.get('from') || '');
    if (!j || !m) return send(404, { error: 'This build is no longer on the AI computer.' });
    const n = +m[1], f = +m[2], files = Object.fromEntries(Object.keys(j.ver).filter(k => j.ver[k] > f).map(k => [k, j.files[k]]));
    return send(200, { state: j.state, step: j.step + (j.state === 'working' ? 1 : 0), status: j.status, secs: Math.round((Date.now() - j.t0) / 1000), steps: j.steps.slice(n), n: j.steps.length, files, gone: [], f: j.seq, more: false, history: j.history, st: j.st });
  }
  if (p === 'build/job/stop') { const j = jobs.get(b.id); if (!j) return send(404, { error: 'gone' }); if (j.state === 'working') { j.state = 'stopped'; j.status = ''; j.steps.push({ kind: 'ai', text: 'Stopped, as you asked.' }); } return send(200, { state: j.state }); }
  if (p === 'build/job/have') { jobs.delete(b.id); return send(200, { ok: true }); }
  // the old way: one step at a time, asked by the page
  if (p === 'build/step') return send(200, { id: 's' + b.history.length });
  if (p === 'build/read') return send(200, { done: true, action: PLAN[+u.searchParams.get('id').slice(1)] });
  return send(404, { error: 'Not found' });
}
let browser;
before(async () => {
  if (skip) return;
  srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/api/')) { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => api(req, res, u, b ? JSON.parse(b) : {})); return; }
    let f = path.join(site, decodeURIComponent(u.pathname)); if (f.endsWith(path.sep) || (fs.existsSync(f) && fs.statSync(f).isDirectory())) f = path.join(f, 'index.html');
    if (!f.startsWith(site) || !fs.existsSync(f)) { res.writeHead(404); return res.end('no'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(fs.readFileSync(f));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); url = 'http://127.0.0.1:' + srv.address().port;
  browser = await chromium.launch();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
});
after(async () => { if (skip) return; for (const j of jobs.values()) clearTimeout(j.timer); await browser.close(); srv.closeAllConnections(); srv.close(); });
async function phone() {   // one phone: its pages share what the browser keeps (the apps and the note of the running build)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), errors = [];
  const open = async () => { const pg = await ctx.newPage(); pg.on('pageerror', e => errors.push(String(e))); await pg.goto(url + '/ai/mycode/'); await pg.waitForSelector('#in'); return pg; };
  return { ctx, open, errors };
}
const shot = async (pg, name) => { if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, name) }); };
const ask = async (pg, words) => { await pg.fill('#in', words); await pg.click('#send'); };
const saved = pg => pg.evaluate(() => { const i = JSON.parse(localStorage.getItem('tai.mycode.index'))[0]; return { run: JSON.parse(localStorage.getItem('tai.mycode.run')), d: JSON.parse(localStorage.getItem('tai.mycode.p.' + i.id)) }; });

test('the Mac builds by itself: start, CLOSE the page, come back later, and the app is there and opens', { skip, timeout: 90000 }, async () => {
  mode = 'mac'; calls = []; jobs.clear(); STEP_MS = 900;
  const ph = await phone(); let pg = await ph.open();
  await ask(pg, 'A tip helper for two people');
  await pg.waitForSelector('#macNote');
  assert.equal(await pg.textContent('#macNote'), 'You can close this page. Your AI computer keeps building, and the app will be here when you come back.');
  await pg.waitForFunction(() => /^Step \d+: thinking · \d+ s$/.test(document.querySelector('#work span').textContent));
  await pg.waitForFunction(() => document.querySelectorAll('.did').length >= 1);
  assert.equal(await pg.getAttribute('#send', 'aria-label'), 'Stop');
  await shot(pg, '1-working-you-can-close.png');
  const mid = await saved(pg); assert.ok(mid.run && mid.d.job && mid.d.job.on, 'the build is written down in this browser');
  assert.ok(!calls.some(c => /build\/(step|read)/.test(c)), 'the page did not drive any step');
  await pg.close();                                   // the phone leaves the browser
  const [id, job] = [...jobs.entries()][0]; assert.equal(id, mid.d.job.id);
  const t0 = Date.now(); while (job.state !== 'done' && Date.now() - t0 < 15000) await sleep(100);
  assert.equal(job.state, 'done', 'the Mac finished with nobody asking'); await sleep(500);
  const before = (await (async () => { const x = await ph.ctx.newPage(); await x.goto(url + '/ai/textsize.js'); const v = await x.evaluate(() => JSON.parse(localStorage.getItem('tai.mycode.p.' + JSON.parse(localStorage.getItem('tai.mycode.index'))[0].id))); await x.close(); return v; })());
  assert.ok(Object.keys(before.files).length < 3, 'while the page was closed this browser did not have the whole app yet');
  pg = await ph.open();                               // ... and comes back
  await pg.click('[data-open="0"]').catch(() => {});  // (the page opens the app by itself when it carries on; the click is for a slow start)
  await pg.waitForSelector('#openApp', { timeout: 30000 });
  const text = await pg.textContent('#body');
  assert.match(text, /Your AI computer kept building while this page was closed\. Here is what it did\./); assert.match(text, /Wrote app\.js/); assert.match(text, /Your tip helper is ready\. Press Open the app\./);
  assert.match(await pg.textContent('.hint'), /^3 files/);
  await shot(pg, '2-came-back-app-is-here.png');
  const end = await saved(pg); assert.equal(end.run, null, 'nothing left to carry on'); assert.ok(!end.d.job); assert.deepEqual(Object.keys(end.d.files).sort(), ['app.js', 'index.html', 'style.css']); assert.equal(end.d.state.preview, 'index.html');
  assert.equal(end.d.steps.filter(s => s.text === 'Wrote index.html').length, 1, 'nothing is shown twice');
  assert.ok(calls.includes('POST build/job/have'), 'the page told the Mac it has the app'); assert.equal(jobs.size, 0);
  await pg.click('#openApp');
  const frame = pg.frameLocator('#view iframe'); await frame.locator('#t').waitFor();
  await pg.waitForFunction(() => true); assert.equal(await frame.locator('#t').textContent(), 'Tip helper works', 'the app opens and its script runs');
  await shot(pg, '3-the-app-opened.png');
  // the next message starts a new build with what is there
  await pg.click('#vclose'); await ask(pg, 'Make the title bigger');
  await pg.waitForSelector('#macNote'); const j2 = [...jobs.values()][0]; assert.deepEqual(j2.sent.sort(), ['app.js', 'index.html', 'style.css']); assert.equal(j2.task, 'Make the title bigger'); assert.ok(j2.history.length >= 5);
  assert.deepEqual(ph.errors, []); await ph.ctx.close();
});

test('Stop stops the build on the Mac', { skip, timeout: 60000 }, async () => {
  mode = 'slow'; calls = []; jobs.clear();
  const ph = await phone(), pg = await ph.open();
  await ask(pg, 'A slow app'); await pg.waitForSelector('#macNote');
  await pg.click('#send');
  await pg.waitForFunction(() => /Stopped, as you asked\./.test(document.querySelector('#body').textContent));
  assert.ok(calls.includes('POST build/job/stop')); assert.equal(await pg.getAttribute('#send', 'aria-label'), 'Send'); assert.equal(await pg.$('#macNote'), null);
  assert.equal((await pg.textContent('#body')).match(/Stopped, as you asked\./g).length, 1);
  assert.equal((await saved(pg)).run, null); assert.deepEqual(ph.errors, []); await ph.ctx.close();
});

test('the Mac program restarted in the middle: said in plain words, and what was written is kept', { skip, timeout: 60000 }, async () => {
  mode = 'restart'; calls = []; jobs.clear(); STEP_MS = 300;
  const ph = await phone(), pg = await ph.open();
  await ask(pg, 'A tip helper');
  await pg.waitForSelector('.err');
  assert.equal(await pg.textContent('.err'), 'The AI computer restarted. Ask again and it carries on with what was already written.');
  await pg.waitForSelector('#openApp'); assert.match(await pg.textContent('.hint'), /^2 files/);
  await shot(pg, '4-the-ai-computer-restarted.png');
  mode = 'mac'; await ask(pg, 'Carry on'); await pg.waitForFunction(() => /Your tip helper is ready/.test(document.querySelector('#body').textContent), null, { timeout: 20000 });
  assert.deepEqual(ph.errors, []); await ph.ctx.close();
});

test('a Mac program older than this: the page builds the old way, step by step, and the app opens', { skip, timeout: 60000 }, async () => {
  mode = 'old'; calls = []; jobs.clear();
  const ph = await phone(), pg = await ph.open();
  await ask(pg, 'A tip helper');
  await pg.waitForSelector('#openApp', { timeout: 30000 });
  assert.equal(calls.filter(c => c === 'POST build/job').length, 1, 'asked once, was told "not available"');
  assert.equal(calls.filter(c => c === 'POST build/step').length, 5); assert.ok(!calls.some(c => c === 'GET build/job'));
  assert.match(await pg.textContent('#body'), /Wrote app\.js/); assert.doesNotMatch(await pg.textContent('#body'), /You can close this page/);
  const end = await saved(pg); assert.equal(end.run, null); assert.ok(!end.d.job);
  await pg.click('#openApp'); const frame = pg.frameLocator('#view iframe'); await frame.locator('#t').waitFor(); assert.equal(await frame.locator('#t').textContent(), 'Tip helper works');
  await pg.click('#vclose'); await ask(pg, 'Once more'); await pg.waitForFunction(() => document.querySelectorAll('.you').length === 2 && document.querySelector('#openApp'));
  assert.equal(calls.filter(c => c === 'POST build/job').length, 1, 'an older Mac program is not asked again right away');
  assert.deepEqual(ph.errors, []); await ph.ctx.close();
});
