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
async function openPage(parts, opts = {}) {
  const errors = [], calls = [];
  const onRej = e => errors.push('unhandledRejection: ' + (e && e.message || e)), onExc = e => errors.push('uncaughtException: ' + (e && e.message || e));
  process.on('unhandledRejection', onRej); process.on('uncaughtException', onExc);
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const dom = new JSDOM(html.replace(/<script src="app.js[^"]*"><\/script>/, ''), { url: 'https://trivedipos.com/ai/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window; let n = 0;
  const reply = (obj, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  w.fetch = (url, o = {}) => {
    const u = String(url), method = o.method || 'GET', body = o.body ? JSON.parse(o.body) : null; calls.push({ method, url: u, body });
    if (u.startsWith('/api/tai/status')) return reply({ can: true, name: 'tester', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: true, ad: false, doc: false, ...(opts.helpers ? { desk: { allowed: opts.helpers.allowed !== false } } : {}) });
    if (u.startsWith('/api/tai/chats/save')) return reply({ ok: true });
    if (u.startsWith('/api/tai/chats')) return reply({ chats: [], projects: [] });
    if (u.startsWith('/api/tai/ask')) return reply({ id: 'a1', model: 'qwen:latest' });
    if (u.startsWith('/api/tai/part')) return reply(parts[Math.min(n++, parts.length - 1)]);
    if (u.startsWith('/api/tai/media/job')) return reply({ job: { id: 'j1', state: 'waiting' }, now: Date.now() });
    if (u.startsWith('/api/tai/media')) return reply({ job: { id: 'j1', state: 'waiting' } });
    if (u.startsWith('/api/tai/sched') && opts.sched) return reply(opts.sched(u, method, body));   // scheduled tasks (Dec 19 2026)
    return reply({ error: 'not pretended: ' + u }, 404);
  };
  w.addEventListener('error', e => errors.push('window error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('window unhandledrejection: ' + (e.reason && e.reason.message || e.reason)));
  if (opts.desktop) { w.opened = []; w.trivediDesktop = { previewHtml: (html, name) => { w.opened.push({ html, name }); return Promise.resolve(true); } }; }
  if (opts.helpers) {   // Dec 19 2026: the desktop app with its Browser and Computer helpers (a fake window.trivediDesktop that records what is started)
    w.started = []; let seq = 0;
    w.trivediDesktop = { version: '0.6.1', previewHtml: () => Promise.resolve(true), onEvent: cb => { w.pushEvent = cb; return () => {}; }, showBrowser: () => { w.started.push({ shown: true }); return Promise.resolve(); }, stop: () => Promise.resolve(),
      start: task => { w.started.push({ kind: 'browser', task }); return Promise.resolve('b' + (++seq)); },
      ...(opts.helpers.computer === false ? {} : { computer: { start: (task, chat) => { w.started.push({ kind: 'computer', task, chat }); return Promise.resolve('c' + (++seq)); } } }) };
  }
  if (w.HTMLDialogElement && !w.HTMLDialogElement.prototype.showModal) { w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; }   // jsdom has no dialog yet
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

const PAGE1 = '<!doctype html><html><head><meta charset="utf-8"><title>Calc</title><style>h1{color:red}</style></head><body><h1>Subway calculator</h1><input id="a"><script>localStorage.setItem("x","1")</script><p>' + 'x'.repeat(300) + '</p></body></html>';
const PAGE2 = PAGE1.replace('color:red', 'color:blue');
const answer = (name, html) => ({ text: 'Here you go.\n```webpage ' + name + '\n' + html + '\n```\nIt is open in the browser on the right.', next: 9999, done: true });
const askBodies = p => p.calls.filter(c => c.method === 'POST' && c.url === '/api/tai/ask').map(c => c.body);

test('live page (desktop app): a page in the answer opens in the browser by itself, then a follow-up carries it and the new page replaces it', async () => {
  const p = await openPage([answer('Subway calculator.html', PAGE1), answer('Subway calculator.html', PAGE2)], { desktop: true });
  try {
    await p.ask('build a subway food cost calculator');
    assert.ok(await until(() => p.w.opened.length === 1), 'the page did not open by itself in the browser');
    assert.equal(p.w.opened[0].html, PAGE1); assert.equal(p.w.opened[0].name, 'Subway calculator.html');
    assert.ok(p.w.document.querySelector('[data-fact="open"]'), 'the card buttons are gone');
    assert.ok(p.w.document.querySelector('[data-fact="html"]'));
    const first = askBodies(p)[0]; assert.ok(!first.page, 'no page yet on the first question'); assert.equal(first.desktop, true);
    assert.ok(await until(() => !p.w.document.querySelector('#send').classList.contains('stop')));
    await p.ask('make the header blue');
    assert.ok(await until(() => p.w.opened.length === 2), 'the changed page did not reach the browser');
    assert.equal(p.w.opened[1].html, PAGE2);
    const second = askBodies(p)[1];
    assert.deepEqual(second.page, { name: 'Subway calculator.html', html: PAGE1 }, 'the follow-up must carry the current page');
    assert.ok(!second.messages.some(m => m.content.includes('<!doctype html>')), 'the old page must not be sent twice in the history');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('live page: "open it in the browser" with a page already made re-opens it with no AI call', async () => {
  const p = await openPage([answer('Calc.html', PAGE1)], { desktop: true });
  try {
    await p.ask('make a calculator'); assert.ok(await until(() => p.w.opened.length === 1));
    assert.ok(await until(() => !p.w.document.querySelector('#send').classList.contains('stop')));
    for (const t of ['open it in the browser', 'Please open that page onto the browser', 'go ahead and open it in the browser now']) {
      const n = p.w.opened.length; await p.ask(t);
      assert.ok(await until(() => p.w.opened.length === n + 1), 'did not re-open for: ' + t);
    }
    assert.equal(askBodies(p).length, 1, 'the AI should not be asked just to re-open');
    assert.ok(await until(() => p.thread().includes('open in the browser on the right')));
    // a real change request is NOT mistaken for "open it"
    const n = askBodies(p).length; await p.ask('open it and add a tax column');
    assert.ok(await until(() => askBodies(p).length === n + 1), 'a change request must go to the AI');
  } finally { p.close(); }
});

test('live page: a page over 60 KB is not sent, the AI is told it is too big; the plain website never auto-opens', async () => {
  const big = PAGE1.replace('</body>', '<!--' + 'y'.repeat(61000) + '--></body>');
  const p = await openPage([answer('Big.html', big), { text: 'ok', next: 2, done: true }], { desktop: true });
  try {
    await p.ask('make a page'); assert.ok(await until(() => p.w.opened.length === 1));
    assert.ok(await until(() => !p.w.document.querySelector('#send').classList.contains('stop')));
    await p.ask('add a column'); assert.ok(await until(() => askBodies(p).length === 2));
    assert.deepEqual(askBodies(p)[1].page, { name: 'Big.html', tooBig: true });
  } finally { p.close(); }
  const q = await openPage([answer('Calc.html', PAGE1)]);   // no desktop app
  try {
    await q.ask('make a calculator'); assert.ok(await until(() => q.w.document.querySelector('[data-fact="open"]')));
    await sleep(100); assert.equal(askBodies(q)[0].desktop, false); assert.deepEqual(q.errors, []);
  } finally { q.close(); }
});

// Scheduled tasks (Dec 19 2026)
const TASK = { id: 's1', title: 'weather', prompt: 'Give me the weather for Evansville and today\'s news headlines.', repeat: 'weekdays', time: '07:00', day: '', date: '', tz: 'America/Chicago', when: 'every weekday at 7:00 AM', chat: '', proj: '', paused: false, next: Date.UTC(2026, 11, 21, 13), last: 0, note: '', running: false, finished: false, email: false };
test('AI page: the AI schedules a task from chat, the page keeps it and shows a card with Edit / Pause / Delete', async () => {
  const made = [];
  const p = await openPage([{ text: 'Sure, I will do that.', next: 21, done: true, schedule: { prompt: TASK.prompt, repeat: 'weekdays', time: '07:00' } }], { sched: (u, m, b) => { if (m === 'POST' && u === '/api/tai/sched') { made.push(b); return { task: { ...TASK } }; } if (m === 'POST' && u === '/api/tai/sched/pause') return { task: { ...TASK, paused: true } }; return { tasks: [], unread: [], max: 10 }; } });
  try {
    await p.ask('every weekday at 7am give me the weather for Evansville and the news headlines');
    assert.ok(await until(() => p.thread().includes('Scheduled: every weekday at 7:00 AM')), 'no schedule card: ' + p.thread().slice(0, 300));
    assert.equal(made.length, 1); assert.equal(made[0].repeat, 'weekdays'); assert.equal(made[0].time, '07:00'); assert.ok(made[0].tz); assert.ok(made[0].chat);
    const acts = [...p.w.document.querySelectorAll('[data-sact]')].map(b => b.dataset.sact); assert.deepEqual(acts, ['edit', 'pause', 'delete']);
    p.w.document.querySelector('[data-sact=pause]').click();
    assert.ok(await until(() => p.thread().includes('Resume')), 'Pause did not turn into Resume');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});
test('AI page: a schedule call with NO words still shows the card (no "No answer came back"), and the ask carries the time zone', async () => {
  const p = await openPage([{ text: '', next: 0, done: true, schedule: { prompt: 'Remind me to call the plumber.', repeat: 'once', date: '2026-12-20', time: '09:00' } }], { sched: (u, m, b) => (m === 'POST' && u === '/api/tai/sched' ? { task: { ...TASK, repeat: 'once', when: 'Sun, Dec 20 at 9:00 AM' } } : { tasks: [], unread: [], max: 10 }) });
  try {
    await p.ask('Remind me tomorrow at 9am to call the plumber');
    assert.ok(await until(() => p.thread().includes('Scheduled:')), 'no schedule card: ' + p.thread().slice(0, 300));
    assert.ok(!p.thread().includes('No answer came back'), p.thread().slice(0, 300));
    const askCall = p.calls.find(c => c.url.startsWith('/api/tai/ask')); assert.ok(askCall.body.tz && askCall.body.tz.length > 2, 'the ask has no tz');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});
test('AI page: the Scheduled panel lists tasks, makes a new one, and a chat with a new answer has an unread dot', async () => {
  const made = [];
  const p = await openPage([{ text: 'x', next: 1, done: true }], { sched: (u, m, b) => { if (m === 'POST' && u === '/api/tai/sched') { made.push(b); return { task: { ...TASK, id: 's2' } }; } return { tasks: [{ ...TASK }], unread: [], max: 10 }; } });
  try {
    const d = p.w.document; d.querySelector('#schBtn').click();
    assert.ok(await until(() => d.querySelector('#sbody').textContent.includes('every weekday at 7:00 AM')), 'the panel did not list the task');
    assert.equal(d.querySelector('#schCnt').textContent, '1');
    d.querySelector('[data-snew]').click();
    d.querySelector('#sPrompt').value = 'Make a picture for our Instagram post about the weekly special.'; d.querySelector('#sRep').value = 'weekly'; d.querySelector('#sRep').dispatchEvent(new p.w.Event('change', { bubbles: true }));
    assert.equal(d.querySelector('#sDayL').hidden, false); d.querySelector('#sDay').value = '1'; d.querySelector('#sTime').value = '09:00';
    d.querySelector('#sform').requestSubmit();
    assert.ok(await until(() => made.length === 1), 'nothing was sent'); assert.equal(made[0].repeat, 'weekly'); assert.equal(made[0].day, '1'); assert.equal(made[0].time, '09:00');
    assert.ok(await until(() => !d.querySelector('#sform')), 'the panel did not go back to the list');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});

test('hide code: while a page is being written the chat shows a working card, not the code; the finished card folds the code', async () => {
  const partial = 'Sure.\n```webpage Game.html\n<!doctype html><html><body>SECRETCODE_LINE\n' + 'var a = 1;\n'.repeat(50);
  const rest = '</body></html>\n```\nIt is open in the browser on the right.';
  const p = await openPage([{ text: partial, next: 1, done: false }, { text: '', next: 1, done: false }, { text: '', next: 1, done: false }, { text: '', next: 1, done: false }, { text: rest, next: 2, done: true }]);
  try {
    await p.ask('make a game');
    assert.ok(await until(() => p.thread().includes('Building your page')), 'no working card while streaming');
    assert.ok(!p.thread().includes('SECRETCODE_LINE') && !p.thread().includes('var a = 1'), 'code is showing while the page is written');
    assert.ok(/about \d+ lines so far/.test(p.thread()) && p.thread().includes('Game.html'));
    assert.ok(p.thread().includes('Sure.'), 'text before the code must still show');
    assert.ok(await until(() => p.w.document.querySelector('[data-fact="open"]')), 'the finished card never appeared');
    assert.ok(!p.thread().includes('Building your page'));
    const d = p.w.document.querySelector('.fcard details.fcode'); assert.ok(d && !d.open, 'Show code must be folded');
    assert.ok(d.querySelector('summary').textContent.includes('Show code'));
    assert.ok(p.thread().includes('It is open in the browser on the right'), 'text after the code must show');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('hide code: a short js answer still shows its code', async () => {
  const p = await openPage([{ text: 'Here:\n```js\nfunction add(a, b) {\n  return a + b;\n}\n```\nDone.', next: 5, done: true }]);
  try {
    await p.ask('write an add function');
    assert.ok(await until(() => p.w.document.querySelector('.code pre code')), 'short code is hidden');
    assert.ok(p.w.document.querySelector('.code code').textContent.includes('return a + b'));
    assert.ok(!p.w.document.querySelector('.fcode, .working'));
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('chat takes over the browser and the PC (Dec 19 2026): the flags go with the question; p.use starts Browser / Computer mode in the same chat with no second message of his', async () => {
  const p = await openPage([{ text: 'On it.', next: 6, done: true, use: { kind: 'browser', task: 'Turn on the lamp in Home Assistant' } },
    { text: '', next: 0, done: true, use: { kind: 'computer', task: 'Open Notepad and type hello' } }], { helpers: {} });
  try {
    await p.ask('go to my Home Assistant and turn on the lamp');
    assert.ok(await until(() => p.w.started.some(x => x.kind === 'browser')), 'the Browser task did not start');
    const b = askBodies(p)[0]; assert.equal(b.desk, true); assert.equal(b.comp, true); assert.equal(b.desktop, true);
    assert.deepEqual(p.w.started.filter(x => x.kind), [{ kind: 'browser', task: 'Turn on the lamp in Home Assistant' }]);
    await sleep(100);
    const th = p.thread(); assert.ok(th.includes('go to my Home Assistant and turn on the lamp'), 'his message is shown'); assert.ok(th.includes('On it.'), 'the AI\'s short line is kept');
    assert.ok(p.w.document.querySelector('[data-agstop]'), 'the running card has a Stop button');
    assert.equal(p.w.document.querySelectorAll('.msg.user').length, 1, 'only his own message, no copy of it');
    // the helper reports back through the same events the Browser button uses
    const id = 'b1'; p.w.pushEvent({ taskId: id, type: 'step', say: 'Open the lamp page' }); p.w.pushEvent({ taskId: id, type: 'done', answer: 'The lamp is on.' });
    assert.ok(await until(() => p.thread().includes('The lamp is on.')), 'events did not reach the chat');
    assert.ok(await until(() => !p.w.document.querySelector('#send').classList.contains('stop')));
    // a second answer: the Computer helper (no words from the AI)
    await p.ask('open Notepad and type hello');
    assert.ok(await until(() => p.w.started.some(x => x.kind === 'computer')), 'the Computer task did not start');
    assert.equal(p.w.started.find(x => x.kind === 'computer').task, 'Open Notepad and type hello'); assert.ok(p.w.started.find(x => x.kind === 'computer').chat, 'it is started inside the chat');
    await sleep(100);
    assert.ok(p.w.document.querySelector('.meta') && /Computer task/.test(p.thread()), 'a Computer task card is shown: ' + p.thread().slice(-300));
    assert.equal(p.w.document.querySelectorAll('.msg.user').length, 2);
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});

test('chat takes over the browser: no flags without the helpers, and a use the page may not start is ignored', async () => {
  const off = await openPage([{ text: 'Sorry.', next: 6, done: true, use: { kind: 'browser', task: 'x' } }], { helpers: { allowed: false } });
  try {
    await off.ask('go to my Home Assistant'); assert.ok(await until(() => off.thread().includes('Sorry.')));
    const b = askBodies(off)[0]; assert.equal(b.desk, false); assert.equal(b.comp, false);
    assert.equal(off.w.started.filter(x => x.kind).length, 0, 'a login without the helpers must not start a task'); assert.deepEqual(off.errors, []);
  } finally { off.close(); }
  const nocomp = await openPage([{ text: 'No.', next: 3, done: true, use: { kind: 'computer', task: 'Open Notepad' } }], { helpers: { computer: false } });
  try {
    await nocomp.ask('open Notepad'); assert.ok(await until(() => nocomp.thread().includes('No.')));
    assert.equal(askBodies(nocomp)[0].desk, true); assert.equal(askBodies(nocomp)[0].comp, false);
    assert.equal(nocomp.w.started.filter(x => x.kind).length, 0, 'no Computer helper in this app: nothing starts');
  } finally { nocomp.close(); }
  const web = await openPage([{ text: 'Hi.', next: 3, done: true }]);
  try { await web.ask('hello'); assert.ok(await until(() => web.thread().includes('Hi.'))); assert.equal(askBodies(web)[0].desk, false); assert.equal(askBodies(web)[0].comp, false); } finally { web.close(); }
});

test('chat takes over the browser: while a task is running a new one is not started; the person is told to stop it first', async () => {
  const p = await openPage([{ text: 'On it.', next: 6, done: true, use: { kind: 'browser', task: 'First job' } }, { text: 'Sure.', next: 5, done: true, use: { kind: 'browser', task: 'Second job' } }], { helpers: {} });
  try {
    await p.ask('go to site one.com'); assert.ok(await until(() => p.w.started.some(x => x.task === 'First job')));
    assert.ok(await until(() => !p.w.document.querySelector('#send').classList.contains('stop')));
    await p.ask('now go to site two.com'); assert.ok(await until(() => /still running/.test(p.thread())), 'no plain warning: ' + p.thread().slice(-300));
    assert.ok(!p.w.started.some(x => x.task === 'Second job')); assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});
