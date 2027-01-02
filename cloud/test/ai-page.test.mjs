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
  const onRej = e => errors.push('unhandledRejection: ' + (e && e.stack || e)), onExc = e => errors.push('uncaughtException: ' + (e && e.message || e));
  process.on('unhandledRejection', onRej); process.on('uncaughtException', onExc);
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const dom = new JSDOM(html.replace(/<script src="app.js[^"]*"><\/script>/, ''), { url: opts.url || 'https://trivedipos.com/ai/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window; let n = 0;
  const reply = (obj, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  w.fetch = (url, o = {}) => {
    const u = String(url), method = o.method || 'GET', body = o.body ? JSON.parse(o.body) : null; calls.push({ method, url: u, body });
    if (u.startsWith('/api/tai/status')) return reply({ can: true, ...(opts.admin ? { admin: true } : {}), name: 'tester', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: opts.noMedia ? null : true, mediaAllowed: !opts.noMedia, ad: false, doc: false, ...(opts.helpers ? { desk: { allowed: opts.helpers.allowed !== false } } : {}), ...opts.status });
    if (u.startsWith('/api/tai/chats/save')) return reply({ ok: true });
    if (u.startsWith('/api/tai/chats')) return reply({ chats: [], projects: [] });
    if (u.startsWith('/api/tai/report')) return reply(...(opts.report ? opts.report(u, method, body) : [{ ok: true }]));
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
  if (opts.phone) w.matchMedia = q => ({ matches: /max-width:\s*(600|860)px/.test(q), addEventListener() {}, removeEventListener() {} });
  if (opts.before) opts.before(w);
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

/* ----- Dec 21 2026 (owner: "no need to see all this coding"): every long code block is folded; "Show code in answers" un-folds ----- */
const LONG_PY = Array.from({ length: 12 }, (_, i) => 'total_' + i + ' = ' + i).join('\n');
const BAKERY = '<div>\n<body class="bakery">\n' + '<p>Fresh bread</p>\n'.repeat(20) + '</body>\n</div>';   // not a whole page, but has <body
const oneAnswer = text => [{ text, next: text.length, done: true }];
const $$ = (p, s) => [...p.w.document.querySelectorAll(s)];

test('folded code: a long block is one card with its language and line count; Show code opens it; Copy and Download work; short snippets stay', async () => {
  const p = await openPage(oneAnswer('Here it is.\n```python\n' + LONG_PY + '\n```\nRun it with:\n```\npython3 main.py\n```\nThat is all.'));
  try {
    const copied = [], saved = [];
    Object.defineProperty(p.w.navigator, 'clipboard', { value: { writeText: t => { copied.push(t); return Promise.resolve(); } }, configurable: true });
    p.w.URL.createObjectURL = b => { saved.push({ blob: b }); return 'blob:x'; }; p.w.URL.revokeObjectURL = () => {};
    p.w.HTMLAnchorElement.prototype.click = function () { if (this.download) saved[saved.length - 1].name = this.download; };
    await p.ask('add some numbers');
    assert.ok(await until(() => p.w.document.querySelector('.ccard') && p.thread().includes('That is all.')), 'no folded card');
    assert.equal($$(p, '.ccard').length, 1);
    assert.match(p.w.document.querySelector('.chead').textContent, /Python code · 12 lines/);
    const d = p.w.document.querySelector('.ccard details'); assert.ok(!d.open, 'must be folded'); assert.match(d.querySelector('summary').textContent, /Show code/);
    assert.ok(p.thread().includes('Here it is.'));
    assert.equal(p.w.document.querySelector('.code code').textContent, 'python3 main.py', 'a short snippet is shown as before');
    d.querySelector('summary').click(); assert.ok(await until(() => d.open), 'Show code did not open it'); assert.equal(d.querySelector('pre code').textContent, LONG_PY);
    assert.ok(!p.w.document.querySelector('[data-fact="open"]'), 'Open website is only for web pages');
    p.w.document.querySelector('[data-fact="copy"]').click(); assert.ok(await until(() => copied.length === 1)); assert.equal(copied[0], LONG_PY);
    const dl = p.w.document.querySelector('[data-fact="dl"]'); assert.equal(dl.textContent, 'Download'); dl.click();
    assert.equal(saved[0].name, 'code.py');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});

test('folded code: an HTML block gets Open website (the app shows it in its own tab; a browser gets a sandboxed new tab)', async () => {
  const app = await openPage(oneAnswer('Your bakery:\n```html\n' + BAKERY + '\n```'), { desktop: true });
  try {
    await app.ask('build me a bakery website'); assert.ok(await until(() => app.w.document.querySelector('[data-fact="open"]')));
    assert.match(app.w.document.querySelector('.chead').textContent, /Website code · HTML · 24 lines/);
    app.w.document.querySelector('[data-fact="open"]').click(); assert.ok(await until(() => app.w.opened.length === 1)); assert.equal(app.w.opened[0].html, BAKERY);
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
  const web = await openPage(oneAnswer('```html\n' + BAKERY + '\n```'));
  try {
    const tabs = [], blobs = []; web.w.URL.createObjectURL = b => { blobs.push(b); return 'blob:page'; }; web.w.URL.revokeObjectURL = () => {}; web.w.open = (u, t) => { tabs.push([u, t]); return {}; };
    await web.ask('build me a bakery website'); assert.ok(await until(() => web.w.document.querySelector('[data-fact="open"]')));
    web.w.document.querySelector('[data-fact="open"]').click();
    assert.deepEqual(tabs, [['blob:page', '_blank']]);
    const shell = await new Promise(res => { const r = new web.w.FileReader(); r.onload = () => res(r.result); r.readAsText(blobs[0]); });
    assert.match(shell, /<iframe sandbox="allow-scripts allow-forms allow-popups allow-modals" srcdoc=/);
    assert.deepEqual(web.errors, []);
  } finally { web.close(); }
});

test('folded code: while it streams only "Writing code… N lines" shows', async () => {
  const p = await openPage([{ text: 'Sure.\n```python\n' + LONG_PY, next: 1, done: false }, ...Array(5).fill({ text: '', next: 1, done: false }), { text: '\n```', next: 2, done: true }]);
  try {
    await p.ask('write the script');
    assert.ok(await until(() => p.thread().includes('Writing code… 12 lines')), 'no writing card: ' + p.thread().slice(-200));
    assert.ok(!p.thread().includes('total_3'), 'code scrolls by while it is written');
    assert.ok(await until(() => p.w.document.querySelector('[data-fact="copy"]')), 'the finished card never appeared');
    assert.ok(!p.thread().includes('Writing code')); assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('folded code: "Show code in answers" is off at first, un-folds everything, and is remembered', async () => {
  const p = await openPage(oneAnswer('```python\n' + LONG_PY + '\n```\n```webpage Bakery.html\n<!doctype html><html><body>\n' + '<p>x</p>\n'.repeat(10) + '</body></html>\n```'));
  try {
    await p.ask('build it'); assert.ok(await until(() => $$(p, '.ccard details').length === 2));
    const sw = p.w.document.querySelector('#showCode'); assert.ok(sw && !sw.checked, 'the switch is off at first'); assert.match(sw.closest('label').textContent, /Show code in answers/);
    assert.ok($$(p, '.ccard details').every(d => !d.open));
    sw.click(); assert.ok(await until(() => $$(p, '.ccard details').every(d => d.open)), 'still folded with the switch on');
    assert.equal(p.w.localStorage.getItem('tai.showCode'), '1');
    sw.click(); assert.ok(await until(() => $$(p, '.ccard details').every(d => !d.open))); assert.equal(p.w.localStorage.getItem('tai.showCode'), '0');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('folded code: Listen does not read code aloud (also an unfinished block)', async () => {
  for (const tail of ['\n```\nEnjoy.', '']) {
    const p = await openPage(oneAnswer('Here is your script.\n```python\n' + LONG_PY + tail));
    try {
      const said = [];
      p.w.speechSynthesis = { speak: u => said.push(u.text), cancel() {}, getVoices: () => [] }; p.w.SpeechSynthesisUtterance = function (t) { this.text = t; };
      await p.ask('write it'); assert.ok(await until(() => p.w.document.querySelector('[data-speak]')));
      p.w.document.querySelector('[data-speak]').click();
      assert.equal(said.length, 1); assert.ok(said[0].includes('Here is your script.')); assert.ok(!/total_/.test(said[0]), 'code was read aloud: ' + said[0]);
      assert.deepEqual(p.errors, []);
    } finally { p.close(); }
  }
});

/* ----- the phone screen and the owner's apps (Dec 21 2026) ----- */
const css = fs.readFileSync(path.join(root, 'cloud/site/ai/phone.css'), 'utf8');
const q1 = (p, s) => p.w.document.querySelector(s);
const OK = [{ text: 'ok', next: 2, done: true }];

test('phone: the two switches are in the Settings sheet, not under the message box, and are still remembered', async () => {
  const p = await openPage(OK, { phone: true });
  try {
    assert.ok(p.w.document.documentElement.classList.contains('ph'));
    const sws = q1(p, '#sws'); assert.ok(sws.closest('#setdlg'), 'the switches are not in the settings sheet');
    assert.ok(sws.querySelector('#showCode'));
    q1(p, '#setBtn').click(); assert.ok(q1(p, '#setdlg').hasAttribute('open'), 'Settings did not open from the menu');
    q1(p, '#showCode').click(); assert.equal(p.w.localStorage.getItem('tai.showCode'), '1');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
  const d = await openPage(OK);   // on a computer they stay under the box
  try { assert.ok(!q1(d, '#sws').closest('#setdlg'), 'the switches moved on a computer'); assert.ok(!d.w.document.documentElement.classList.contains('ph')); }
  finally { d.close(); }
});

test('phone: modes are behind the + button, the picked one is a chip with a way back, and the mode row never wraps', async () => {
  const p = await openPage(OK, { phone: true, status: { ad: true, doc: true } });
  try {
    assert.match(css, /html\.ph \.dk \.modes\{[^}]*flex-wrap:nowrap[^}]*overflow-x:auto/);
    assert.match(css, /html\.ph \.dk \.modes\.idle[^{]*\{display:none\}/);
    assert.ok(q1(p, '#modes').classList.contains('idle'), 'the mode row shows in plain chat');
    assert.ok(q1(p, '#mchip').hidden);
    q1(p, '#clip').click(); assert.ok(q1(p, '#tools').hasAttribute('open'), '+ did not open the tools sheet');
    const rows = q1(p, '#tlist').textContent; for (const n of ['Photos and files', 'Camera', 'Ad', 'Document']) assert.ok(rows.includes(n), n + ' is missing: ' + rows);
    q1(p, '#tlist [data-tmode="doc"]').click(); assert.ok(!q1(p, '#tools').hasAttribute('open'));
    assert.ok(!q1(p, '#mchip').hidden && q1(p, '#mchip').textContent.includes('Document'), 'no chip for the picked mode');
    assert.ok(!q1(p, '#modes').classList.contains('idle'));
    q1(p, '#mchip').click(); assert.ok(q1(p, '#mchip').hidden, 'the chip did not go back to chat');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('phone: the empty chat greets the person by first name', async () => {
  const p = await openPage(OK, { phone: true });
  try { assert.equal(q1(p, '.empty h2.greet').textContent, 'Hi Tester'); }
  finally { p.close(); }
});

test('owner\'s apps: ?inapp=1, the TrivediApp browser name and window.trivediApp each switch on in-app mode, which hides the repeated header parts and the app download links', async () => {
  const ways = [{ url: 'https://trivedipos.com/ai/?inapp=1' }, { before: w => Object.defineProperty(w.navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android) Mobile TrivediApp/1.0' }) }, { before: w => { w.trivediApp = true; } }];
  for (const w of ways) {
    const p = await openPage(OK, { phone: true, ...w });
    try {
      assert.ok(p.w.document.documentElement.classList.contains('inapp'), 'not in-app: ' + Object.keys(w));
      const links = [...p.w.document.querySelectorAll('a')].filter(a => /Android app|Desktop app/.test(a.textContent));
      assert.equal(links.length, 2); assert.ok(links.every(a => a.closest('.webonly')), 'a download link would show inside the app');
      assert.equal(p.w.trivediAI.inApp, true); assert.deepEqual(p.errors, []);
    } finally { p.close(); }
  }
  assert.match(css, /html\.inapp \[data-account-bar\][^{]*html\.inapp \.webonly[^{]*\{display:none!important\}/);
  const p = await openPage(OK, { phone: true });
  try { assert.ok(!p.w.document.documentElement.classList.contains('inapp'), 'a plain browser looks like the app'); }
  finally { p.close(); }
});

test('owner\'s apps: window.trivediAI opens history, goes back, focuses the box and takes shared words and files', async () => {
  const p = await openPage(OK, { phone: true, url: 'https://trivedipos.com/ai/?inapp=1', status: { doc: true } });
  try {
    const h = p.w.trivediAI;
    const said = []; p.w.alert = m => said.push(m); p.w.Blob.prototype.text = async () => 'abc';   // jsdom's File cannot be read; a real browser can
    assert.equal(h.back(), false, 'nothing to close yet');
    h.openHistory(); assert.ok(q1(p, '#sh').classList.contains('open')); assert.equal(h.back(), true); assert.ok(!q1(p, '#sh').classList.contains('open'));
    h.openSettings(); assert.equal(h.back(), true);
    h.focusComposer(); assert.equal(p.w.document.activeElement.id, 'q');
    assert.equal(h.shareIn('from another app', [{ name: 'note.txt', mime: 'text/plain', b64: Buffer.from('abc').toString('base64') }]), true);
    assert.equal(q1(p, '#q').value, 'from another app');
    assert.ok(await until(() => /note\.txt.*letters/.test(q1(p, '#att').textContent)), 'the shared file is not attached');   // wait until it is read, so nothing is still running when the page closes
    assert.equal(h.newChat(), true);
    assert.deepEqual(said, []);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('answers: a row of icon buttons; More > Report sends the reason and note and says thanks', async () => {
  const p = await openPage([{ text: 'Cash is $5.', next: 11, done: true }], { phone: true });
  try {
    await p.ask('how much cash'); assert.ok(await until(() => q1(p, '[data-more]')), 'no More button under the answer');
    assert.ok(q1(p, '.msg.ai .meta .tvact[data-acopy]') && q1(p, '.msg.ai .meta .tvagain[data-reask]'), 'the apps would add their own Copy / Ask again twice');
    q1(p, '[data-more]').click(); assert.ok(!q1(p, '.amenu').hidden); q1(p, '[data-report]').click();
    assert.ok(q1(p, '#rdlg').hasAttribute('open'));
    q1(p, '#rbody input[value="offensive"]').checked = true; q1(p, '#rNote').value = 'not nice'; q1(p, '#rSend').click();
    assert.ok(await until(() => q1(p, '#rbody').textContent.includes('Thanks, this was sent to the owner of this TrivediAI.')));
    const c = p.calls.find(c => c.url === '/api/tai/report' && c.method === 'POST');
    assert.equal(c.body.reason, 'offensive'); assert.equal(c.body.note, 'not nice'); assert.equal(c.body.answer, 'Cash is $5.'); assert.ok(c.body.chat && c.body.msg);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('answers: when a report cannot be sent the reason is shown and the button works again', async () => {
  const p = await openPage(OK, { report: () => [{ error: 'That is a lot of reports in one hour. Try again later.' }, 429] });
  try {
    await p.ask('hi'); assert.ok(await until(() => q1(p, '[data-report]')));
    q1(p, '[data-more]').click(); q1(p, '[data-report]').click(); q1(p, '#rSend').click();
    assert.ok(await until(() => q1(p, '#rErr').textContent.includes('a lot of reports'))); assert.equal(q1(p, '#rSend').disabled, false);
  } finally { p.close(); }
});

test('answers: a table is drawn as a table in its own sideways-scrolling box', async () => {
  const p = await openPage([{ text: '| Payment | Total |\n|---|---|\n| Cash | $412 |\n', next: 40, done: true }]);
  try {
    await p.ask('totals'); assert.ok(await until(() => q1(p, '.msg.ai .tbl table td')), 'no table: ' + p.thread());
    assert.ok(!p.thread().includes('|---'));
    assert.match(css, /\.tbl\{[^}]*overflow-x:auto/);
  } finally { p.close(); }
});

test('phone: the ad options are one button and a sheet with every choice; the lists keep the values', async () => {
  const p = await openPage(OK, { phone: true, status: { ad: { ready: true, voice: true } } });
  try {
    q1(p, '#clip').click(); q1(p, '#tlist [data-tmode="ad"]').click();
    assert.equal(q1(p, '#adSumT').textContent, 'Tall (phone) · About 15 s · AI voice, woman');
    q1(p, '#adSum').click(); assert.ok(q1(p, '#adsheet').hasAttribute('open'), 'the sheet did not open');
    assert.deepEqual([...p.w.document.querySelectorAll('#adbody legend')].map(x => x.textContent), ['Shape', 'Length', 'Voice', 'Your photos']);
    q1(p, '[data-adv="adShape"][data-v="wide"]').click(); q1(p, '[data-adv="adLen"][data-v="60"]').click(); q1(p, '[data-adv="adVoice"][data-v="man"]').click();
    assert.equal(q1(p, '#adShape').value, 'wide'); assert.equal(q1(p, '#adLen').value, '60');
    assert.equal(q1(p, '[data-adv="adShape"][data-v="wide"]').getAttribute('aria-checked'), 'true');
    assert.equal(q1(p, '#adSumT').textContent, 'Wide · About 1 min · AI voice, man');
    assert.equal(p.w.trivediAI.back(), true, 'Back closes the sheet'); assert.ok(!q1(p, '#adsheet').hasAttribute('open'));
    assert.match(css, /html\.ph \.dk #adOpts>\.opt,html\.ph \.dk #adOpts>\.btn\{display:none\}/);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('Cinematic: the choice shows only when the Mac has it; it is sent, and the plan names the shots', async () => {
  const old = await openPage(OK, { phone: true, status: { ad: { ready: true, voice: true } } });
  try { q1(old, '#clip').click(); q1(old, '#tlist [data-tmode="ad"]').click(); assert.equal(q1(old, '#adStyleL').hidden, true); } finally { old.close(); }
  const p = await openPage(OK, { phone: true, status: { ad: { ready: true, voice: true, cinema: true } } });
  try {
    q1(p, '#clip').click(); q1(p, '#tlist [data-tmode="ad"]').click(); assert.equal(q1(p, '#adStyleL').hidden, false); q1(p, '#adSum').click();
    assert.deepEqual([...p.w.document.querySelectorAll('#adbody legend')].map(x => x.textContent), ['Style', 'Shape', 'Length', 'Voice', 'Your photos']);
    q1(p, '[data-adv="adStyle"][data-v="cinema"]').click(); assert.equal(q1(p, '#adStyle').value, 'cinema'); assert.match(q1(p, '#adSumT').textContent, /^Cinematic · Tall/);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('uncensored models switch: only the owner with such a model sees it, off at first, and it asks the server', async () => {
  const none = await openPage(OK, { status: { admin: true, uncensored: { on: false, count: 0 } } });
  try { assert.ok(!q1(none, '#uncSw')); } finally { none.close(); }
  const other = await openPage(OK, {});
  try { assert.ok(!q1(other, '#uncSw')); } finally { other.close(); }
  const p = await openPage(OK, { status: { admin: true, uncensored: { on: false, count: 2 } } });
  try {
    const sw = q1(p, '#uncSw'); assert.ok(sw && !sw.checked);
    sw.click();
    assert.ok(await until(() => p.calls.some(c => c.url === '/api/tai/safety' && c.method === 'POST')));
    assert.deepEqual(p.calls.find(c => c.url === '/api/tai/safety').body, { uncensored: true });
  } finally { p.close(); }
});

test('a refused picture shows the plain message in the chat', async () => {
  const p = await openPage([{ text: '', next: 0, done: true, make: { mode: 'image', prompt: 'x', shape: 'auto' } }], { before: w => { const f = w.fetch; w.fetch = (u, o) => (String(u) === '/api/tai/media' ? Promise.resolve({ ok: false, status: 400, json: async () => ({ error: 'I can\'t make that. TrivediAI is for ages 13 and up.', refused: true }) }) : f(u, o)); } });
  try { await p.ask('draw it'); assert.ok(await until(() => p.thread().includes('for ages 13 and up')), p.thread()); }
  finally { p.close(); }
});

test('large text: iPhone\'s text size sets the root size, within limits, and the phone screens are written in rem', () => {
  const src = fs.readFileSync(path.join(root, 'cloud/site/ai/textsize.js'), 'utf8');
  for (const page of ['cloud/site/ai/index.html', 'cloud/site/ai/code/index.html']) assert.match(fs.readFileSync(path.join(root, page), 'utf8'), /textsize\.js\?v=/);
  const run = (ua, apple) => {
    const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' }), w = dom.window;
    Object.defineProperty(w.navigator, 'userAgent', { value: ua });
    w.getComputedStyle = () => ({ fontSize: apple + 'px' });
    w.eval(src); const out = w.document.documentElement.style.fontSize; w.close(); return out;
  };
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  assert.equal(run(iphone, 17), '16px');     // iPhone's normal size = no change
  assert.ok(Math.abs(parseFloat(run(iphone, 23)) - 23 * 16 / 17) < 0.001);
  assert.equal(run(iphone, 53), '28px'); assert.equal(run(iphone, 10), '14px');
  assert.equal(run('Mozilla/5.0 (Windows NT 10.0)', 23), '');   // computers and Android are left alone
  for (const f of ['style.css', 'phone.css', 'code/code.css', 'memchart.css', 'gauge.css']) assert.ok(!/font-size:\s*\d[\d.]*px|font:[^;}]*?[ :]\d[\d.]*px[ /]/.test(fs.readFileSync(path.join(root, 'cloud/site/ai', f), 'utf8').replace(/clamp\([^)]*\)/g, '')), 'a px text size is left in ' + f);
});

test('code page on a phone: the chat page\'s look, big buttons, and in the app no website links', async () => {
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'cloud/site/ai/code/index.html'), 'utf8').replace(/<script[^>]*><\/script>/g, ''), { url: 'https://trivedipos.com/ai/code/?inapp=1', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.matchMedia = q => ({ matches: /max-width/.test(q), addEventListener() {} });
  w.fetch = url => Promise.resolve({ ok: true, status: 200, json: async () => (String(url).includes('status') ? { can: true, admin: true, name: 'tester', code: { ready: true, model: 'sample', projects: [{ id: 'web', name: 'Website' }] } } : { changes: [] }) });
  w.eval(fs.readFileSync(path.join(root, 'cloud/site/ai/code/code.js'), 'utf8'));
  try {
    assert.ok(await until(() => w.document.querySelector('.hello')), 'the code page did not appear');
    const root_ = w.document.documentElement; assert.ok(root_.classList.contains('ph') && root_.classList.contains('inapp'));
    assert.notEqual(w.document.activeElement.id, 'q', 'the keyboard must not jump up on a phone');
    w.document.querySelector('#menu').click(); assert.ok(w.document.querySelector('#sh').classList.contains('open'));
    assert.equal(w.document.querySelector('#menu').getAttribute('aria-expanded'), 'true');
    assert.ok([...w.document.querySelectorAll('.sfoot a')].filter(a => /My account|Home/.test(a.textContent)).every(a => a.closest('.webonly')));
    const code = fs.readFileSync(path.join(root, 'cloud/site/ai/code/code.css'), 'utf8');
    assert.match(code, /html\.inapp [^{]*\.webonly\{display:none!important\}/);
    assert.match(code, /html\.ph \.ib\{width:44px;height:44px/);
  } finally { w.close(); }
});

test('pictures switched off for this login: no picture or video ideas or buttons, and no picture job is asked for', async () => {
  const p = await openPage([{ text: 'Pictures and video are not turned on for your login. Ask the account owner.', next: 1, done: true }], { noMedia: true, phone: true });
  try {
    const d = p.w.document;
    assert.ok(!/Make a picture|Make a video/.test(d.querySelector('#app').textContent), 'no picture or video ideas');
    d.querySelector('#clip').click();
    assert.ok(!/Make a (picture|video)/.test([...d.querySelectorAll('[data-tsay]')].map(x => x.getAttribute('data-tsay')).join(' ')), 'no picture rows behind +');
    assert.equal(d.querySelector('#modes [data-mode="image"], #modes [data-mode="video"], #modes [data-mode="ad"]'), null);
    await p.ask('make a picture of a dog');
    assert.ok(await until(() => p.thread().includes('Ask the account owner.')));
    assert.ok(!p.calls.some(c => c.url.startsWith('/api/tai/media')), 'no picture job asked for');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});

// Dec 22 2026 (owner: "videos cannot be read in Chat ... I want to be able to upload my video and make edit on that")
const vidFile = (w, name = 'VID-20261212-WA0019.mp4') => new w.File([new Uint8Array(2048)], name, { type: 'video/mp4' });
const addVideo = async (p, name) => { const w = p.w; w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {}; const alerts = []; w.alert = m => alerts.push(m); const inp = w.document.querySelector('#file'); Object.defineProperty(inp, 'files', { configurable: true, value: [vidFile(w, name)] }); inp.dispatchEvent(new w.Event('change')); await sleep(60); return alerts; };
test('his own video in Chat: it is attached (no "cannot be read" message), and the next message changes that video on the Mac', async () => {
  const p = await openPage([{ text: '', next: 0, done: true }], { status: { videoEdit: true } });
  try {
    const alerts = await addVideo(p); assert.deepEqual(alerts, []); const d = p.w.document;
    assert.match(d.querySelector('#att').textContent, /VID-20261212-WA0019\.mp4/); assert.equal(d.querySelector('#q').placeholder, 'Say what to change in your video'); assert.match(d.querySelector('#fine').textContent, /cut the first 5 seconds/);
    p.w.fetch = (orig => (url, o = {}) => { if (String(url).startsWith('/api/tai/media/upload')) { p.calls.push({ method: 'POST', url: String(url), body: null }); return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) }); } return orig(url, o); })(p.w.fetch);
    await p.ask('cut the first 5 seconds and add the words Grand Opening');
    assert.ok(await until(() => p.calls.some(c => c.url.startsWith('/api/tai/media/start'))), 'the video is sent and started');
    const m = p.calls.find(c => c.url === '/api/tai/media' && c.method === 'POST').body;
    assert.equal(m.mode, 'video'); assert.equal(m.editUp, true); assert.equal(m.source, true); assert.equal(m.change, 'cut the first 5 seconds and add the words Grand Opening'); assert.equal(m.from, '');
    assert.ok(p.calls.some(c => /media\/upload\?job=j1&offset=0&total=2048&name=VID-20261212-WA0019\.mp4/.test(c.url)));
    assert.ok(!p.calls.some(c => c.url.startsWith('/api/tai/ask')), 'no chat answer is asked for'); assert.equal(d.querySelector('#att').hidden, true);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});
test('his own video: a Mac program that cannot change videos yet, or a login without pictures, gets a plain reason and nothing is sent', async () => {
  let p = await openPage([{ text: '', next: 0, done: true }], {});
  try { const a = await addVideo(p); assert.equal(a.length, 1); assert.match(a[0], /cannot open videos right now/); assert.equal(p.w.document.querySelector('#att').hidden, true); } finally { p.close(); }
  p = await openPage([{ text: '', next: 0, done: true }], { noMedia: true });
  try { const a = await addVideo(p); assert.match(a[0], /not turned on for your login/); assert.ok(!p.calls.some(c => c.url.startsWith('/api/tai/media'))); assert.deepEqual(p.errors, []); } finally { p.close(); }
});
test('his own video: a question is told apart from a change', () => {
  const src = /const VCHANGE = [\s\S]*?\nconst vidQuestion = [^\n]*\n/.exec(appJs); assert.ok(src, 'the rule is in app.js');
  const q = new Function(src[0] + 'return vidQuestion;')();
  for (const t of ['', 'What is in this video?', 'who is that', 'How long is it?', 'describe it', 'is there a dog in it?']) assert.equal(q(t), true, t);
  for (const t of ['cut the first 5 seconds', 'make it shorter', 'add music', 'can you make it faster?', 'put the words Sale at the top', 'How about you add music?', 'remove the sound', 'I want it tall for Instagram']) assert.equal(q(t), false, t);
});

test('AI page: Settings has Code mode for the site owner only, and it opens the separate Code page (owner, Dec 25 2026)', async () => {
  for (const admin of [true, false]) {
    const p = await openPage([{ text: 'x', next: 1, done: true }], { admin });
    try {
      p.w.document.querySelector('#setBtn').click();
      const d = p.w.document.querySelector('#setdlg'), a = d.querySelector('#codeGo'); assert.ok(d.hasAttribute('open'), 'Settings opens');
      if (!admin) { assert.equal(a, null, 'nobody else sees it'); assert.ok(!/Code mode/.test(d.textContent)); }
      else { assert.equal(a.getAttribute('href'), '/ai/code/'); assert.match(a.textContent, /Code mode/); assert.ok(!p.w.document.querySelector('#modes [data-mode="code"]'), 'still not mixed into the chats'); }
      assert.deepEqual(p.errors, []);
    } finally { p.close(); }
  }
});

test('AI page: the speed the Mac counted shows under the answer, and nothing shows when it did not count (owner, Dec 25 2026)', async () => {
  for (const [stats, want] of [[{ words: 1312, perSec: 77.6 }, '78 tokens a second · 1,312 tokens'], [{ words: 1, perSec: 7.25 }, '7.3 tokens a second · 1 token'], [{}, null], [undefined, null], [{ words: 5, perSec: 0 }, null]]) {
    const p = await openPage([{ text: 'Hello.', next: 6, done: true, stats }]);
    try {
      await p.ask('hi'); assert.ok(await until(() => p.w.document.querySelector('.ansacts')), 'the answer row'); const s = p.w.document.querySelector('.aspd');
      if (want) assert.equal(s && s.textContent, want); else assert.equal(s, null); assert.deepEqual(p.errors, []);
    } finally { p.close(); }
  }
});
