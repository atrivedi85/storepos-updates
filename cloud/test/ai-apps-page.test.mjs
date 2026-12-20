// Smoke test for the TrivediAI "Your apps" panel and source chip (Dec 20 2026): runs the REAL cloud/site/ai page in jsdom with a pretend server.
// Run:  NODE_PATH=... node --import ./cloud/test/hooks.mjs --test cloud/test/ai-apps-page.test.mjs      (needs jsdom: npm install --prefix /opt/npm-tools jsdom@24)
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
const APPS = [{ id: 'hotel', name: 'Hotel Desk', places: ['Sample Inn North', 'Sample Inn South'] }, { id: 'office', name: 'Back Office', places: ['Sample Inn North'] }];

async function openPage(apps, answer) {
  const errors = [], calls = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const dom = new JSDOM(html.replace(/<script src="[^"]*"><\/script>/g, ''), { url: 'https://trivedipos.com/ai/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, reply = (obj, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  w.fetch = (url, o = {}) => {
    const u = String(url), method = o.method || 'GET', body = o.body ? JSON.parse(o.body) : null; calls.push({ method, url: u, body });
    if (u.startsWith('/api/tai/status')) return reply({ can: true, name: 'tester', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: false, ad: false, doc: false });
    if (u === '/api/tai/apps') return reply({ apps });
    if (u === '/api/tai/memory') return reply({ on: true, max: 100, facts: [] });
    if (u.startsWith('/api/tai/chats/save')) return reply({ ok: true });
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

test('Your apps: the button shows the apps this login has, each with its own switch (default on), kept in the browser', async () => {
  const p = await openPage(APPS, { text: 'It sold 40 rooms.', next: 17, done: true, src: { app: 'hotel', name: 'Hotel Desk', place: 'Sample Inn North', what: 'hotel numbers' }, stats: {} });
  assert.ok(await until(() => !p.doc.querySelector('#appsBtn').hidden), 'the Your apps button should appear');
  p.doc.querySelector('#appsBtn').click();
  const sw = [...p.doc.querySelectorAll('#appsdlg input[data-app]')]; assert.deepEqual(sw.map(x => x.dataset.app), ['hotel', 'office']); assert.ok(sw.every(x => x.checked));
  assert.match(p.doc.querySelector('#appsdlg').textContent, /Sample Inn North · Sample Inn South/); assert.match(p.doc.querySelector('#appsdlg').textContent, /never changes anything/);
  // the answer that used an app shows where it came from; the question carried both apps
  p.ask('how many rooms did we sell?'); assert.ok(await until(() => /sold 40 rooms/.test(p.doc.querySelector('#thread').textContent)));
  assert.deepEqual(p.calls.find(c => c.url.startsWith('/api/tai/ask')).body.apps, ['hotel', 'office']);
  assert.equal(p.doc.querySelector('.srcchip').textContent, 'From Hotel Desk · Sample Inn North');
  // switch Hotel Desk off: it stays off in this browser and the next question does not carry it
  const hotel = p.doc.querySelector('#appsdlg input[data-app="hotel"]'); hotel.checked = false; hotel.dispatchEvent(new p.w.Event('change', { bubbles: true }));
  assert.deepEqual(JSON.parse(p.w.localStorage.getItem('tai.apps.off')), ['hotel']); assert.deepEqual(p.w.TaiApps.wanted(), ['office']);
  p.doc.querySelector('#appsClose').click(); assert.ok(!p.doc.querySelector('#appsdlg').hasAttribute('open'));
  assert.deepEqual(p.errors, []); p.close();
});

test('Your apps: a login with no connected apps has no button and sends an empty list', async () => {
  const p = await openPage([], { text: 'Hello.', next: 6, done: true, stats: {} });
  await sleep(200); assert.ok(p.doc.querySelector('#appsBtn').hidden); assert.deepEqual(p.w.TaiApps.wanted(), []);
  p.ask('hi'); assert.ok(await until(() => /Hello\./.test(p.doc.querySelector('#thread').textContent))); assert.equal(p.doc.querySelector('.srcchip'), null);
  assert.deepEqual(p.errors, []); p.close();
});
