// The "how busy is the AI computer" gauge on the real TrivediAI page (cloud/site/ai: index.html + gauge.js + app.js) in jsdom, with a pretend server.
// Chip states, the panel opening / closing (mouse, keyboard, Esc), nothing breaks when numbers are missing. Needs jsdom in /opt/npm-tools.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { JSDOM, VirtualConsole } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const site = f => fs.readFileSync(path.join(root, 'cloud/site/ai', f), 'utf8');
const html = site('index.html'), SCRIPTS = ['gauge.js', 'app.js'].map(site);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(25); } return false; };
const BUSY = { can: true, online: true, state: 'busy', busy: 2, max: 3, waiting: 0, place: null, cpu: 48, gpu: 91, memUsedGB: 69, memTotalGB: 96, model: 'qwen3.6:27b',
  jobs: [{ kind: 'video', mine: true, state: 'running', left: 190 }, { kind: 'chat', mine: false, state: 'running', left: null }] };

async function openPage(load) {
  const errors = [], calls = [], cur = { v: load };
  const onRej = e => errors.push('unhandledRejection: ' + (e && e.message || e)), onExc = e => errors.push('uncaughtException: ' + (e && e.message || e));
  process.on('unhandledRejection', onRej); process.on('uncaughtException', onExc);
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const dom = new JSDOM(html.replace(/<script src="[^"]*"><\/script>/g, ''), { url: 'https://trivedipos.com/ai/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  const reply = (obj, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  w.fetch = (url) => {
    const u = String(url); calls.push(u);
    if (u.startsWith('/api/tai/status')) return reply({ can: true, name: 'tester', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: false, ad: false, doc: false });
    if (u.startsWith('/api/tai/load')) return cur.v === 403 ? reply({ error: 'no' }, 403) : reply(cur.v);
    if (u.startsWith('/api/tai/chats')) return reply({ chats: [], projects: [] });
    return reply({ error: 'not pretended: ' + u }, 404);
  };
  w.addEventListener('error', e => errors.push('window error: ' + e.message));
  if (w.HTMLDialogElement && !w.HTMLDialogElement.prototype.showModal) { w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; }
  for (const s of SCRIPTS) w.eval(s);
  assert.ok(await until(() => w.document.querySelector('#gchip') && !w.document.querySelector('#gchip').hidden && w.document.querySelector('#gchip').textContent.trim()), 'the gauge chip did not appear');
  return { w, errors, calls, cur, chip: () => w.document.querySelector('#gchip'), panel: () => w.document.querySelector('#gpanel'), close: () => { process.off('unhandledRejection', onRej); process.off('uncaughtException', onExc); w.close(); } };
}
const redraw = async p => { await p.w.TaiGauge.refresh(); await sleep(30); };

test('gauge: the chip sits in the top bar after the model picker and says "Mac: Busy · 2 of 3"', async () => {
  const p = await openPage(BUSY);
  try {
    const top = p.w.document.querySelector('.top'), kids = [...top.children];
    assert.equal(kids.indexOf(p.chip().parentElement), kids.indexOf(p.w.document.querySelector('#model')) + 1);
    assert.match(p.chip().querySelector('.gfull').textContent, /^Mac: Busy · 2 of 3$/); assert.equal(p.chip().querySelector('.gword').textContent, 'Busy');
    assert.ok(p.chip().classList.contains('g-busy')); assert.equal(p.chip().style.getPropertyValue('--p'), '67%');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('gauge: Free is green, Full says you wait in line, Off is grey', async () => {
  const p = await openPage({ can: true, online: true, state: 'free', busy: 0, max: 3, waiting: 0, cpu: 12, gpu: null, jobs: [] });
  try {
    assert.ok(p.chip().classList.contains('g-free')); assert.match(p.chip().textContent, /Mac: Free/);
    p.cur.v = { ...BUSY, state: 'full', busy: 3, waiting: 2, place: 1 }; await redraw(p);
    assert.ok(p.chip().classList.contains('g-full')); assert.match(p.chip().querySelector('.gfull').textContent, /Full · you wait in line/);
    p.cur.v = { can: true, online: false }; await redraw(p);
    assert.ok(p.chip().classList.contains('g-off')); assert.match(p.chip().querySelector('.gfull').textContent, /Mac: Off/);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('gauge: the panel opens with a click, shows the dial, bars, jobs and model, and closes with Esc (focus returns to the chip)', async () => {
  const p = await openPage(BUSY);
  try {
    assert.equal(p.panel().hidden, true); assert.equal(p.chip().getAttribute('aria-expanded'), 'false');
    p.chip().click(); await sleep(30);
    assert.equal(p.panel().hidden, false); assert.equal(p.chip().getAttribute('aria-expanded'), 'true'); assert.equal(p.panel().getAttribute('role'), 'dialog');
    const t = p.panel().textContent;
    assert.match(t, /How busy is the AI computer\?/); assert.match(t, /67%/); assert.match(t, /2 of 3 jobs running/);
    assert.match(t, /Processor48%/); assert.match(t, /Graphics \(AI\)91%/); assert.match(t, /Memory69 of 96 GB/);
    assert.match(t, /Video being made \(yours\)about 3 min left/); assert.match(t, /Chat answer \(another person\)writing now/); assert.match(t, /Waiting in lineno?body/);
    assert.match(t, /Model loaded now: qwen3\.6:27b/);
    p.panel().dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(20);
    assert.equal(p.panel().hidden, true); assert.equal(p.w.document.activeElement, p.chip());
    p.chip().click(); await sleep(20); assert.equal(p.panel().hidden, false);
    p.w.document.body.click(); await sleep(20); assert.equal(p.panel().hidden, true);   // a click outside closes it too
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('gauge: the panel asks again while open (the chip does not need to), and shows the line with your place', async () => {
  const p = await openPage(BUSY);
  try {
    p.chip().click(); await sleep(30); const n0 = p.calls.filter(u => u.startsWith('/api/tai/load')).length; assert.ok(n0 >= 2, 'opening the panel should refresh at once');
    p.cur.v = { ...BUSY, state: 'full', busy: 3, waiting: 2, place: 2, jobs: BUSY.jobs.concat([{ kind: 'image', mine: false, state: 'waiting' }, { kind: 'ad', mine: true, state: 'waiting' }]) }; await redraw(p);
    assert.match(p.panel().textContent, /2 waiting · you are number 2/); assert.match(p.panel().textContent, /You are number 2 in line/);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('gauge: missing numbers are left out, nothing throws; the Mac off shows a grey dial and a plain sentence', async () => {
  const p = await openPage({ can: true, online: true, state: 'busy', busy: 1, max: 3, cpu: null, gpu: null, memUsedGB: null, memTotalGB: null, model: null, jobs: [{ kind: 'doc', mine: true, state: 'running', left: null }, { kind: 'bogus', state: 'running' }] });
  try {
    p.chip().click(); await sleep(30); const t = p.panel().textContent;
    assert.ok(!/Processor|Graphics|Memory/.test(t)); assert.match(t, /Document being made \(yours\)working now/); assert.ok(!/bogus/.test(t)); assert.match(t, /No chat model is loaded/);
    p.cur.v = { can: true, online: false }; await redraw(p);
    assert.match(p.panel().textContent, /off or cannot be reached/); assert.ok(!/Processor/.test(p.panel().textContent));
    p.cur.v = {}; await redraw(p); p.cur.v = { online: true, jobs: 'x', cpu: 'x' }; await redraw(p);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('gauge: a login without TrivediAI (403) gets no chip and no errors', async () => {
  const errors = []; const dom = new JSDOM(html.replace(/<script src="[^"]*"><\/script>/g, ''), { url: 'https://trivedipos.com/ai/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window; w.fetch = () => Promise.resolve({ ok: false, status: 403, json: async () => ({ error: 'no' }) });
  w.eval(SCRIPTS[0]); const top = w.document.createElement('div'); top.className = 'top'; w.document.body.appendChild(top);
  w.TaiGauge.mount({ api: async () => { throw Object.assign(new Error('no'), { status: 403 }); }, top }); await sleep(60);
  assert.equal(w.document.querySelector('#gchip').hidden, true); assert.deepEqual(errors, []); w.close();
});
