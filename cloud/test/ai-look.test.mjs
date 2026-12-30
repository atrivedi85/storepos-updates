// TrivediAI's phone layout (cloud/site/ai/look.js, Dec 30 2026): the four tabs, the Projects page, the Settings page and the + sheet,
// on the REAL index.html + app.js in jsdom with a pretend server. Needs jsdom in /opt/npm-tools (the same as ai-page.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { JSDOM, VirtualConsole } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), dir = path.join(root, 'cloud/site/ai');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(25); } return false; };

async function openPage(opts = {}) {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const dom = new JSDOM(html.replace(/<script[^>]*><\/script>/g, ''), { url: 'https://trivedipos.com/ai/' + (opts.search || ''), runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, reply = obj => Promise.resolve({ ok: true, status: 200, json: async () => obj, text: async () => JSON.stringify(obj) });
  w.fetch = url => { const u = String(url);
    if (u.startsWith('/api/tai/status')) return reply({ can: true, name: 'sample person', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: null, mediaAllowed: false, ad: false, doc: false, build: { allowed: opts.build !== false }, ...(opts.admin ? { admin: true } : {}) });
    if (u.startsWith('/api/tai/chats/one')) return reply({ msgs: [{ role: 'user', content: 'How much is a tip?' }, { role: 'assistant', content: 'Nine dollars.' }] });
    if (u.startsWith('/api/tai/chats')) return reply({ chats: [{ id: 'c1', title: 'Tip question', upd: 5, proj: 'p1' }, { id: 'c2', title: 'Door sign', upd: 9 }], projects: [{ id: 'p1', name: 'Shop ideas', notes: '' }, { id: 'p2', name: 'Kids games', notes: '' }] });
    if (u.startsWith('/api/tai/sched')) return reply({ tasks: [{ id: 't1' }, { id: 't2', paused: true }] });
    return reply({ ok: true }); };
  w.addEventListener('error', e => errors.push('window error: ' + e.message));
  if (!w.HTMLDialogElement.prototype.showModal) { w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; }
  if (opts.phone !== false) w.matchMedia = q => ({ matches: /max-width:\s*(600|860)px/.test(q), addEventListener() {}, removeEventListener() {} });
  if (opts.app) w.trivediApp = opts.app(w);   // what the all-in-one app sets before the page's scripts run
  for (const f of ['look.js', 'app.js']) w.eval(read(f));
  assert.ok(await until(() => w.document.querySelector('#q') && w.document.querySelector('#lktabs')), 'the chat page with its tabs did not appear');
  return { w, d: w.document, errors, close: () => w.close() };
}

test('look: the greeting follows the clock, and the small helpers', () => {
  const w = new JSDOM('', { runScripts: 'outside-only' }).window; w.eval(read('look.js')); const L = w.TaiLook._;
  assert.equal(L.greeting('Sam', 8), 'Good morning, Sam'); assert.equal(L.greeting('Sam', 13), 'Good afternoon, Sam'); assert.equal(L.greeting('Sam', 21), 'Good evening, Sam'); assert.equal(L.greeting('Sam', 2), 'Good evening, Sam'); assert.equal(L.greeting('', 9), 'Good morning');
  assert.equal(L.running([{ id: 1 }, { paused: true }, { finished: true }]), 1);
  assert.equal(L.tabFromUrl('?inapp=1&tab=projects'), 'projects'); assert.equal(L.tabFromUrl('?tab=settings'), 'settings'); assert.equal(L.tabFromUrl('?tab=code'), 'chat'); assert.equal(L.tabFromUrl(''), 'chat');
  const cards = L.projectCards([{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }], [{ id: 'x', proj: 'p1', title: 'old', upd: 1 }, { id: 'y', proj: 'p1', title: 'new', upd: 2 }, { id: 'z', title: 'loose' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(cards)), [{ id: 'p1', name: 'A', count: 2, chats: [{ id: 'y', title: 'new' }, { id: 'x', title: 'old' }] }, { id: 'p2', name: 'B', count: 0, chats: [] }]);
});

test('look: on a phone there are four tabs; Projects lists each project with its chats and opens one', async () => {
  const p = await openPage(); const { d, w } = p;
  try {
    assert.deepEqual([...d.querySelectorAll('#lktabs [data-lktab]')].map(b => b.dataset.lktab), ['chat', 'projects', 'code', 'settings']);
    assert.equal(w.TaiLook.tab(), 'chat'); assert.match(d.querySelector('.greet').textContent, /^Good (morning|afternoon|evening), Sample$/);
    d.querySelector('[data-lktab=projects]').click();
    assert.equal(w.TaiLook.tab(), 'projects'); assert.equal(d.querySelector('#lkProj').hidden, false); assert.ok(d.querySelector('#sh').classList.contains('lk-projects'));
    assert.deepEqual([...d.querySelectorAll('#lkProj .lkhead b')].map(b => b.textContent), ['Shop ideas', 'Kids games']);
    assert.deepEqual([...d.querySelectorAll('#lkProj .lkhead small')].map(b => b.textContent), ['1 chat', '0 chats']);
    d.querySelector('[data-lkopen=c1]').click();
    assert.equal(w.TaiLook.tab(), 'chat'); assert.ok(await until(() => /Nine dollars/.test(d.querySelector('#thread').textContent)), 'the chat did not open');
    d.querySelector('[data-lktab=projects]').click(); d.querySelector('[data-lknew=p2]').click();
    assert.equal(w.TaiLook.tab(), 'chat'); assert.equal(d.querySelector('#proj').value, 'p2', 'the new chat is in the project');
    d.querySelector('[data-lktab=projects]').click(); d.querySelector('[data-lknewproj]').click(); assert.ok(d.querySelector('#pdlg').hasAttribute('open'), 'New project opens the project window');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('look: Settings is a page; its switches move the real ones; Back and New chat return to the chat', async () => {
  const p = await openPage({ admin: true }); const { d, w } = p;
  try {
    w.trivediAI.openSettings();
    assert.equal(w.TaiLook.tab(), 'settings'); assert.equal(d.querySelector('#setdlg').hasAttribute('open'), false, 'the old window stays shut');
    const text = d.querySelector('#lkSet').textContent; for (const s of ['Sample person', 'Mac connected', 'Scheduled', '1 running', 'My code', 'Show code in answers', 'More settings (only you)']) assert.ok(text.toLowerCase().includes(s.toLowerCase()), 'Settings shows: ' + s);
    const mine = d.querySelector('#lkSet [data-lksw=showCode]'), real = d.querySelector('#showCode'); assert.equal(real.checked, false);
    mine.checked = true; mine.dispatchEvent(new w.Event('change', { bubbles: true })); assert.equal(real.checked, true, 'the real switch followed');
    d.querySelector('[data-lkgo=more]').click(); assert.ok(d.querySelector('#setdlg').hasAttribute('open'), 'the owner still reaches the old window');
    assert.equal(w.trivediAI.back(), true); assert.equal(d.querySelector('#setdlg').hasAttribute('open'), false);
    assert.equal(w.trivediAI.back(), true); assert.equal(w.TaiLook.tab(), 'chat'); assert.equal(w.trivediAI.back(), false);
    d.querySelector('[data-lktab=settings]').click(); assert.equal(w.trivediAI.newChat(), true); assert.equal(w.TaiLook.tab(), 'chat');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('look: the + sheet has Camera, Photos and Files; Photos asks for pictures only, Files for anything', async () => {
  const p = await openPage(); const { d } = p;
  try {
    d.querySelector('#clip').click(); assert.ok(d.querySelector('#tools').hasAttribute('open'));
    assert.deepEqual([...d.querySelectorAll('#tlist [data-lkpick]')].map(b => b.dataset.lkpick), ['cam', 'photos', 'files', 'model']);
    assert.equal(d.querySelectorAll('#tlist [data-tl]').length, 0, 'the two old rows are replaced by the tiles');
    const f = d.querySelector('#file'); let clicks = 0; f.click = () => { clicks++; };
    d.querySelector('[data-lkpick=photos]').click(); assert.equal(f.getAttribute('accept'), 'image/*,video/*'); assert.equal(d.querySelector('#tools').hasAttribute('open'), false);
    d.querySelector('#clip').click(); d.querySelector('[data-lkpick=files]').click(); assert.equal(f.hasAttribute('accept'), false); assert.equal(clicks, 2);
    d.querySelector('#clip').click(); d.querySelector('[data-lkpick=model]').click(); assert.ok(d.querySelector('#msheet').hasAttribute('open'), 'Model opens the model list');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('look: a login without My code has no Code tab; on a computer the tabs never take over', async () => {
  const a = await openPage({ build: false });
  try { assert.deepEqual([...a.d.querySelectorAll('#lktabs [data-lktab]')].map(b => b.dataset.lktab), ['chat', 'projects', 'settings']); assert.equal(a.d.querySelector('#lkSideCode'), null); } finally { a.close(); }
  const b = await openPage({ phone: false });
  try { assert.equal(b.w.TaiLook.go('projects'), false); b.w.trivediAI.openSettings(); assert.ok(b.d.querySelector('#setdlg').hasAttribute('open'), 'a computer keeps the Settings window'); assert.equal(b.w.TaiLook.tab(), 'chat'); assert.deepEqual(b.errors, []); } finally { b.close(); }
});

test('look: /ai/?tab=projects (the tabs on the My code page) opens on that page', async () => {
  const p = await openPage({ search: '?tab=projects' });
  try { assert.equal(p.w.TaiLook.tab(), 'projects'); assert.equal(p.d.querySelector('#lkProj').hidden, false); } finally { p.close(); }
});

// ----- inside the all-in-one "Trivedi" app: "Apps" at the end of the tabs, only when the app has the two calls (Dec 30 2026) -----
const newApp = calls => () => ({ platform: 'android', version: '1.0.1', showApps: (...a) => calls.push(['apps', a.length]), pageTabs: on => calls.push(['tabs', on]) });

test('look: inside the app with the bridge -> Apps button shows and calls it, and the app is told the tabs are showing', async () => {
  const calls = [], p = await openPage({ search: '?inapp=1', app: newApp(calls) }); const { d, w } = p;
  try {
    assert.ok(d.documentElement.classList.contains('inapp') && d.documentElement.classList.contains('ph'));
    const kids = [...d.querySelector('#lktabs').children];
    assert.deepEqual(kids.map(b => b.dataset.lktab || 'APPS'), ['chat', 'projects', 'code', 'settings', 'APPS'], 'Apps is the fifth and last button');
    const b = kids[4]; assert.ok(b.matches('button.lkapps[data-lkapps]')); assert.equal(b.textContent, 'Apps'); assert.match(b.getAttribute('aria-label'), /^Apps/); assert.equal(b.querySelectorAll('svg circle').length, 9, 'nine dots');
    assert.ok(d.querySelector('#lktabs').classList.contains('hasapps'));
    assert.deepEqual(calls, [['tabs', true]], 'the app is told once that the tabs are showing');
    b.click(); assert.deepEqual(calls[1], ['apps', 0], 'pressing it asks the app for its list, with nothing passed along');
    b.querySelector('svg').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); assert.equal(calls.filter(c => c[0] === 'apps').length, 2, 'a press on the dots counts too');
    assert.equal(w.TaiLook.tab(), 'chat', 'Apps is not a tab: the page stays where it was');
    d.querySelector('[data-lktab=projects]').click(); assert.equal(w.TaiLook.tab(), 'projects'); assert.equal(b.classList.contains('on'), false);
    w.TaiLook.refresh(); assert.equal(calls.filter(c => c[0] === 'tabs').length, 1, 'not told again while nothing changed');
    d.documentElement.classList.remove('ph'); w.TaiLook.refresh(); assert.deepEqual(calls.at(-1), ['tabs', false], 'a wider window: the tabs are gone and the app is told, so it shows its own row again');
    d.documentElement.classList.add('ph'); w.TaiLook.refresh(); assert.deepEqual(calls.at(-1), ['tabs', true]);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('look: inside the app without the bridge (an older app) -> no button, nothing is told, the four tabs as before', async () => {
  for (const app of [() => ({ platform: 'android', version: '1.0.0' }), () => ({ platform: 'ios', version: '1.0.0', showApps() { throw new Error('half a bridge must not be used'); } }), null]) {
    const p = await openPage({ search: '?inapp=1', ...(app ? { app } : {}) }); const { d } = p;
    try {
      assert.ok(d.documentElement.classList.contains('inapp'));
      assert.equal(d.querySelector('[data-lkapps]'), null); assert.equal(d.querySelector('#lktabs').classList.contains('hasapps'), false);
      assert.deepEqual([...d.querySelector('#lktabs').children].map(b => b.dataset.lktab), ['chat', 'projects', 'code', 'settings']);
      assert.deepEqual(p.errors, []);
    } finally { p.close(); }
  }
});

test('look: in a browser -> no button', async () => {
  const p = await openPage(); const { d } = p;
  try {
    assert.equal(d.documentElement.classList.contains('inapp'), false);
    assert.equal(d.querySelector('[data-lkapps]'), null); assert.equal(d.querySelectorAll('#lktabs button').length, 4);
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('look: the Apps button has its own look in look.css and the tabs make room for it', () => {
  const css = read('look.css');
  assert.match(css, /html\.ph \.dk \.lktabs\.hasapps button\[data-lktab\]\{[^}]*flex:1 1 0[^}]*min-width:44px/);
  assert.match(css, /html\.ph \.dk \.lktabs button\.lkapps\{[^}]*width:56px/); assert.match(css, /button\.lkapps::before\{/);
  assert.match(css, /var\(--app-bottom-inset,0px\)/, 'the tabs still follow what the app says it covers (0 when it shows no row)');
});
