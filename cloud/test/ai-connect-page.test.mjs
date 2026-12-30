// Smoke test for the TrivediAI "Gmail" / "Calendar" cards and the e-mail draft card: the REAL cloud/site/ai page in jsdom with a pretend server.
// Run:  NODE_PATH=... node --import ./cloud/test/hooks.mjs --test cloud/test/ai-connect-page.test.mjs      (needs jsdom, like ai-apps-page.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { JSDOM, VirtualConsole } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const site = f => fs.readFileSync(path.join(root, 'cloud/site/ai', f), 'utf8');
const html = site('index.html'), SCRIPTS = ['charts.js', 'memory.js', 'apps.js', 'app.js'].map(site);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(25); } return false; };

async function openPage(answer, saved = { ok: true }) {
  const errors = [], calls = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const dom = new JSDOM(html.replace(/<script src="[^"]*"><\/script>/g, ''), { url: 'https://trivedipos.com/ai/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, reply = (obj, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  const conn = { can: true, gmail: null, imap: null, cal: null };
  w.fetch = (url, o = {}) => {
    const u = String(url), method = o.method || 'GET', body = o.body ? JSON.parse(o.body) : null; calls.push({ method, url: u, body });
    if (u.startsWith('/api/tai/status')) return reply({ can: true, name: 'tester', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: false, ad: false, doc: false });
    if (u === '/api/tai/apps') return reply({ apps: [] });
    if (u === '/api/tai/connect' && method === 'GET') return reply(conn);
    if (u === '/api/tai/connect') { if (body.kind === 'gmail' && body.password !== 'abcd efgh ijkl mnop') return reply({ error: 'The e-mail address or password was not accepted.' }, 400); conn.gmail = { user: body.user }; return reply({ ok: true, ...conn }); }
    if (u === '/api/tai/connect/test') return reply({ ok: true, items: [{ title: '<b>Sample lease</b>', from: 'Lee', when: 'Mon 9:00 AM' }] });
    if (u === '/api/tai/connect/remove') { conn[body.kind] = null; return reply({ ok: true, ...conn }); }
    if (u === '/api/tai/memory') return reply({ on: true, max: 100, facts: [] });
    if (u.startsWith('/api/tai/chats/save')) return reply(saved);
    if (u.startsWith('/api/tai/chats')) return reply({ chats: [], projects: [] });
    if (u.startsWith('/api/tai/ask')) return reply({ id: 'a1', model: 'qwen:latest' });
    if (u.startsWith('/api/tai/part')) return reply(answer);
    return reply({ error: 'not pretended: ' + u }, 404);
  };
  w.addEventListener('error', e => errors.push('window error: ' + e.message));
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  w.confirm = () => true; w.alert = m => errors.push('alert: ' + m);
  for (const s of SCRIPTS) w.eval(s);
  assert.ok(await until(() => w.document.querySelector('#q') && w.document.querySelector('#send')), 'the chat page did not appear');
  const ask = text => { w.document.querySelector('#q').value = text; w.document.querySelector('#send').click(); };
  return { w, errors, calls, ask, doc: w.document, close: () => w.close() };
}

test('Gmail and Calendar cards: connect, a plain error, test, disconnect; the password does not stay on the page', async () => {
  const p = await openPage({ text: 'ok', next: 2, done: true, stats: {} }), d = p.doc;
  assert.ok(await until(() => !d.querySelector('#appsBtn').hidden), 'the button shows for someone who can connect, even with no other app');
  d.querySelector('#appsBtn').click();
  assert.ok(await until(() => d.querySelector('[data-card="gmail"]')));
  assert.match(d.querySelector('#appsdlg').textContent, /can read your e-mail and save drafts\. It cannot send or delete/);
  assert.match(d.querySelector('#appsdlg').textContent, /If your password or two-step sign-in is reset, your e-mail and calendar connections and the chats that used them are erased\./);
  d.querySelector('[data-cact="open"][data-kind="gmail"]').click();
  assert.match(d.querySelector('[data-card="gmail"]').textContent, /2-Step Verification/);
  const fill = (pw) => { d.querySelector('input[name="user"]').value = 'anna@example.com'; d.querySelector('input[name="password"]').value = pw; d.querySelector('form[data-form="gmail"] button[type="submit"]').click(); };
  fill('wrong'); assert.ok(await until(() => /was not accepted/.test(d.querySelector('[data-card="gmail"]').textContent)));
  fill('abcd efgh ijkl mnop'); assert.ok(await until(() => /Connected as anna@example\.com/.test(d.querySelector('[data-card="gmail"]').textContent)));
  assert.ok(!d.querySelector('#appsdlg').innerHTML.includes('abcd efgh'));
  assert.deepEqual(p.w.TaiApps.wanted(), ['mail']);
  d.querySelector('[data-cact="test"][data-kind="gmail"]').click(); assert.ok(await until(() => /Sample lease/.test(d.querySelector('.ctest') && d.querySelector('.ctest').textContent)));
  assert.ok(!d.querySelector('.ctest b b'), 'a subject is shown as text, never as page code');
  d.querySelector('[data-cact="remove"][data-kind="gmail"]').click(); assert.ok(await until(() => d.querySelector('[data-cact="open"][data-kind="gmail"]')));
  assert.deepEqual(p.w.TaiApps.wanted(), []);
  assert.deepEqual(p.errors, []); p.close();
});

test('a draft shows as a card: Open in Gmail, a compose link with only the draft in it, Copy', async () => {
  const draft = { id: 'd1', to: 'lee@example.com', cc: '', subject: 'Re: <img src=x onerror=1> lease', body: 'Hi Lee,\nFriday works.', saved: true, gmail: true };
  const p = await openPage({ text: 'It is in your Drafts.', next: 21, done: true, stats: {}, src: { app: 'mail', name: 'Gmail', what: 'draft', draft } }), d = p.doc;
  p.ask('draft a reply to Lee'); assert.ok(await until(() => d.querySelector('.draft')));
  const box = d.querySelector('.draft');
  assert.match(box.textContent, /Saved to your Drafts\. Nothing is sent until you press Send in Gmail\./);
  assert.ok(!box.querySelector('img'));
  const links = [...box.querySelectorAll('a')];
  assert.equal(links[0].getAttribute('href'), 'https://mail.google.com/mail/#drafts');
  const u = new URL(links[1].getAttribute('href'));
  assert.deepEqual([...u.searchParams.keys()].sort(), ['body', 'fs', 'su', 'to', 'view']); assert.equal(u.searchParams.get('body'), draft.body);
  const ta = box.querySelector('textarea'); ta.value = 'x'.repeat(3000); ta.dispatchEvent(new p.w.Event('input', { bubbles: true }));
  assert.ok(links[1].getAttribute('href').length < 1900, 'a long text is left out of the address');
  let copied = ''; Object.defineProperty(p.w.navigator, 'clipboard', { value: { writeText: t => { copied = t; return Promise.resolve(); } } });
  box.querySelector('[data-dact="copy"]').click(); assert.match(copied, /^To: lee@example\.com\nSubject: Re: /);
  assert.equal(d.querySelector('.srcchip').textContent, 'From Gmail');
  assert.ok(!p.calls.some(c => /send/i.test(c.url)));
  assert.deepEqual(p.errors, []); p.close();
});

test('the question says which chat it is; a chat the server erased (a reset) is taken off the open page', async () => {
  const p = await openPage({ text: 'ok', next: 2, done: true, stats: {} }, { ok: true, erased: true }), d = p.doc;
  p.ask('what is in my e-mail');
  assert.ok(await until(() => p.errors.some(e => /^alert: A chat that used your e-mail or calendar was erased/.test(e))), p.errors.join(' | '));
  const ask = p.calls.find(c => c.url === '/api/tai/ask'), save = p.calls.find(c => c.url === '/api/tai/chats/save');
  assert.ok(ask.body.chat && ask.body.chat === save.body.id);
  assert.ok(!d.querySelector('#col').textContent.includes('what is in my e-mail'));
  assert.equal(p.errors.length, 1, p.errors.join(' | ')); p.close();
});

test('the Plugins page: sections, tabs, search, "Needs attention", turn off, GitHub steps, and a skill from start to finish', async () => {
  const p = await openPage({ text: 'ok', next: 2, done: true, stats: {} }), d = p.doc, dlg = () => d.querySelector('#appsdlg').textContent;
  const f0 = p.w.fetch; let skills = [];
  const conn = { can: true, gmail: { user: 'anna@example.com' }, imap: null, cal: { name: 'Work', host: 'calendar.example.com', bad: 'The calendar address was not accepted.' }, github: { user: 'anna', expires: Date.now() + 90 * 864e5 } };
  const reply = o => Promise.resolve({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
  p.w.fetch = (url, o = {}) => { const u = String(url), b = o.body ? JSON.parse(o.body) : null;
    if (u === '/api/tai/connect') return reply(conn); if (u === '/api/tai/skills') return reply({ skills });
    if (u === '/api/tai/skills/save') { skills = [{ id: 'abc1234', name: b.name, say: b.say, body: b.body, on: true, slug: 'my-books' }]; return reply({ skills }); }
    if (u === '/api/tai/skills/switch') { skills[0].on = b.on; return reply({ skills }); } if (u === '/api/tai/skills/delete') { skills = []; return reply({ skills }); } return f0(url, o); };
  assert.ok(await until(() => !d.querySelector('#appsBtn').hidden)); assert.match(d.querySelector('#appsBtn').textContent, /Plugins/); d.querySelector('#appsBtn').click();
  assert.ok(await until(() => d.querySelector('[data-card="github"]') && /Needs attention/.test(dlg()))); assert.match(d.querySelector('[data-card="cal"]').textContent, /was not accepted/); assert.match(d.querySelector('[data-card="github"]').textContent, /Connected as anna, look only/);
  assert.deepEqual(p.w.TaiApps.wanted().sort(), ['calendar', 'github', 'mail']); d.querySelector('[data-cact="onoff"][data-kind="github"]').click(); assert.deepEqual(p.w.TaiApps.wanted().sort(), ['calendar', 'mail']); assert.match(d.querySelector('[data-card="github"]').textContent, /Off/); d.querySelector('[data-cact="onoff"][data-kind="github"]').click();
  const q = d.querySelector('#pfind'); q.value = 'git'; q.dispatchEvent(new p.w.Event('input', { bubbles: true })); assert.ok(d.querySelector('[data-card="github"]') && !d.querySelector('[data-card="gmail"]')); assert.equal(d.querySelector('#pfind'), q, 'typing keeps the cursor in the box'); q.value = ''; q.dispatchEvent(new p.w.Event('input', { bubbles: true }));
  d.querySelector('[data-ptab="skills"]').click(); assert.ok(!d.querySelector('[data-card]')); d.querySelector('[data-pview="add"]').click(); d.querySelector('[data-ready="0"] button').click();
  const F = d.querySelector('[data-skillform]'); F.querySelector('[name="name"]').value = '<b>My books</b>'; F.querySelector('button[type="submit"]').click();
  assert.ok(await until(() => d.querySelector('[data-skill="abc1234"]'))); assert.equal(d.querySelector('[data-skill="abc1234"] h4').textContent, '<b>My books</b>', 'a name is text, never page code');
  d.querySelector('[data-sact="switch"]').click(); assert.ok(await until(() => /Off/.test(d.querySelector('[data-skill="abc1234"]').textContent))); d.querySelector('[data-sact="delete"]').click(); assert.ok(await until(() => !d.querySelector('[data-skill="abc1234"]')));
  assert.deepEqual(p.errors, []); p.close();
});
