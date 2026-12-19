// Smoke test for the TrivediAI chat page (trivedipos.com/ai): runs the REAL cloud/site/ai/index.html + app.js in jsdom,
// with a pretend server, and uses it like a person (type a question, press Send).
// Why: on Dec 19 2026 `make` was declared inside a try {} but used after it, so after EVERY answer the page threw
// "ReferenceError: make is not defined" and the chat stayed on "Thinking". The other tests only read app.js as text.
// Needs jsdom in /opt/npm-tools (CI installs it next to ws; locally: npm install --prefix /opt/npm-tools jsdom@24).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { JSDOM, VirtualConsole } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const html = fs.readFileSync(path.join(root, 'cloud/site/ai/index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'cloud/site/ai/app.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(25); } return false; };

// Opens the page as a signed-in owner whose Mac can make pictures. `parts` are the answers /api/tai/part gives, in order.
async function openPage(parts) {
  const errors = [], calls = [];
  const onRej = e => errors.push('unhandledRejection: ' + (e && e.message || e)), onExc = e => errors.push('uncaughtException: ' + (e && e.message || e));
  process.on('unhandledRejection', onRej); process.on('uncaughtException', onExc);
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const dom = new JSDOM(html.replace(/<script src="app.js[^"]*"><\/script>/, ''), { url: 'https://trivedipos.com/ai/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window; let n = 0;
  const reply = (obj, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  w.fetch = (url, o = {}) => {
    const u = String(url), method = o.method || 'GET', body = o.body ? JSON.parse(o.body) : null; calls.push({ method, url: u, body });
    if (u.startsWith('/api/tai/status')) return reply({ can: true, name: 'tester', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: true, ad: false, doc: false });
    if (u.startsWith('/api/tai/chats/save')) return reply({ ok: true });
    if (u.startsWith('/api/tai/chats')) return reply({ chats: [], projects: [] });
    if (u.startsWith('/api/tai/ask')) return reply({ id: 'a1', model: 'qwen:latest' });
    if (u.startsWith('/api/tai/part')) return reply(parts[Math.min(n++, parts.length - 1)]);
    if (u.startsWith('/api/tai/media/job')) return reply({ job: { id: 'j1', state: 'waiting' }, now: Date.now() });
    if (u.startsWith('/api/tai/media')) return reply({ job: { id: 'j1', state: 'waiting' } });
    return reply({ error: 'not pretended: ' + u }, 404);
  };
  w.addEventListener('error', e => errors.push('window error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('window unhandledrejection: ' + (e.reason && e.reason.message || e.reason)));
  w.eval(appJs);   // the real page script
  assert.ok(await until(() => w.document.querySelector('#q') && w.document.querySelector('#send')), 'the chat page did not appear');
  const ask = async text => { w.document.querySelector('#q').value = text; w.document.querySelector('#send').click(); };
  const close = () => { process.off('unhandledRejection', onRej); process.off('uncaughtException', onExc); w.close(); };
  return { w, errors, calls, ask, close, thread: () => w.document.querySelector('#thread').textContent };
}

test('AI page: a plain answer shows up, no "Thinking" left, no errors', async () => {
  const p = await openPage([{ text: 'Hello from the pretend AI.', next: 26, done: true }]);
  try {
    await p.ask('say hello');
    assert.ok(await until(() => p.thread().includes('Hello from the pretend AI.')), 'the answer never appeared in the chat (stuck?) — thread: ' + p.thread().slice(0, 200));
    await sleep(100);
    assert.ok(!/Thinking/i.test(p.thread()), 'still shows "Thinking" after the answer');
    assert.ok(!p.w.document.querySelector('#send').classList.contains('stop'), 'Send button is still the Stop button');
    assert.deepEqual(p.errors, [], 'the page threw errors: ' + p.errors.join(' | '));
  } finally { p.close(); }
});

test('AI page: when the AI chooses to make a picture, the page asks for it', async () => {
  const p = await openPage([{ text: '', next: 0, done: true, make: { mode: 'image', prompt: 'x', shape: 'auto' } }]);
  try {
    await p.ask('draw me a red barn');
    assert.ok(await until(() => p.calls.some(c => c.method === 'POST' && c.url === '/api/tai/media')), 'the page never asked /api/tai/media for the picture');
    const c = p.calls.find(c => c.method === 'POST' && c.url === '/api/tai/media');
    assert.equal(c.body.mode, 'image'); assert.equal(c.body.prompt, 'x');
    await sleep(100);
    assert.deepEqual(p.errors, [], 'the page threw errors: ' + p.errors.join(' | '));
  } finally { p.close(); }
});

test('AI page: the mode bar has Chat but no Picture / Video buttons', async () => {
  const p = await openPage([{ text: 'ok', next: 2, done: true }]);
  try {
    const names = [...p.w.document.querySelectorAll('#modes [data-mode]')].map(b => b.textContent.trim());
    assert.ok(names.includes('Chat'), 'no Chat button: ' + names);
    assert.ok(!names.some(x => /picture|video|image/i.test(x)), 'Picture/Video buttons are back: ' + names);
    assert.ok(!p.w.document.querySelector('[data-mode="image"],[data-mode="video"]'));
  } finally { p.close(); }
});
