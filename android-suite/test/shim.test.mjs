// Tests of assets/shim.js (the helper put into the website's pages) with a pretend page: node android-suite/test/shim.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const code = readFileSync(new URL('../app/src/main/assets/shim.js', import.meta.url), 'utf8');
let passed = 0;
const ok = (v, what) => { assert.ok(v, what); passed++; };

function page(tool, extra = {}) {
  const sent = [];
  const reply = body => ({ ok: true, clone: () => ({ json: async () => body }) });
  const w = {
    __trivediTool: tool, TrivediNative: { postMessage: s => sent.push(JSON.parse(s)) },
    HTMLAnchorElement: function () { }, Blob, FileReader: function () { }, navigator: {},
    URL: { createObjectURL: () => 'blob:x' },
    document: { head: { appendChild() { } }, createElement: () => ({}), addEventListener() { }, body: null },
    fetch: async url => reply(w.answers[url]), answers: {}, setTimeout, ...extra,
  };
  w.HTMLAnchorElement.prototype.click = function () { };
  w.window = w; w.top = w;
  vm.createContext(w);
  vm.runInContext(code, w);
  return { w, sent };
}
const tick = () => new Promise(r => setTimeout(r, 5));

{ // unfinished jobs are reported to the app
  const { w, sent } = page('ai');
  w.answers = { '/api/tai/media': { job: { id: 'j1', state: 'waiting' } }, '/api/tai/media/job?job=j1': { job: { id: 'j1', state: 'done' } },
    '/api/tai/ad': { job: { id: 'a1', state: 'planning' } }, '/api/tai/chats': { chats: [] } };
  await w.fetch('/api/tai/media', { method: 'POST', body: JSON.stringify({ mode: 'video' }) });
  await w.fetch('/api/tai/media/job?job=j1');
  await w.fetch('/api/tai/ad', { method: 'POST', body: '{}' });
  await w.fetch('/api/tai/chats');
  await tick();
  assert.deepEqual(sent.filter(m => m.t !== 'layout'), [{ t: 'job', job: 'j1', mode: 'video', state: 'waiting' }, { t: 'job', job: 'j1', mode: '', state: 'done' }, { t: 'job', job: 'a1', mode: 'ad', state: 'planning' }]); passed++;
}
{ // the mic: the page's own speech code gets the phone's words
  const { w, sent } = page('ai', { __trivediSpeech: true });
  const got = [];
  const r = new w.webkitSpeechRecognition();
  r.lang = 'gu-IN';
  r.onresult = e => got.push([e.results[e.resultIndex][0].transcript, e.results[e.resultIndex].isFinal]);
  r.onend = () => got.push('end');
  r.start();
  assert.deepEqual(sent.at(-1), { t: 'mic', lang: 'gu-IN' }); passed++;
  w.__trivediSR.words('hel', false); w.__trivediSR.words('hello', true); w.__trivediSR.end();
  assert.deepEqual(got, [['hel', false], ['hello', true], 'end']); passed++;
  ok(!page('ai', { __trivediSpeech: false }).w.webkitSpeechRecognition, 'no phone recognizer: the page keeps its own way');
}
{ // turning the phone: the box being typed in is brought back above the keyboard
  let resize, scrolled = 0, rect = { top: 200, bottom: 250 };
  const { w } = page('page', { innerHeight: 100, addEventListener: (type, fn) => { if (type === 'resize') resize = fn; }, setTimeout: fn => fn() });
  w.document.activeElement = { tagName: 'INPUT', getBoundingClientRect: () => rect, scrollIntoView: () => { scrolled++; } };
  resize();
  ok(scrolled === 1, 'a hidden box is scrolled to');
  rect = { top: 20, bottom: 70 }; resize();
  ok(scrolled === 1, 'a box in sight is left alone');
  w.document.activeElement = { tagName: 'BODY' }; resize();
  ok(scrolled === 1, 'nothing being typed in');
}
{ // copying, PdfStudio's calls and the app lock switch
  const { w, sent } = page('pdf', { __trivediLock: { status: 'ok', on: false } });
  await w.navigator.clipboard.writeText('abc');
  assert.deepEqual(sent.at(-1), { t: 'copy', text: 'abc' }); passed++;
  ok(w.PdfAndroid.biometricStatus() === 'ok' && !w.PdfAndroid.getAppLock(), 'lock off');
  w.PdfAndroid.setAppLock(true);
  ok(w.PdfAndroid.getAppLock() && sent.at(-1).t === 'lock' && sent.at(-1).on === true, 'lock on');
  ok(!page('ledger').w.PdfAndroid, 'only PdfStudio gets its calls');
}
{ // the pages inside the app: the one list of what is hidden or moved
  const at = (tool, path) => page(tool).w.__trivediSkin.cssFor(tool, path);
  const { w } = page('ledger');
  const S = w.__trivediSkin.list;
  ok(Object.keys(S).sort().join() === 'ai,always,ledger,pdf,signin,signinPaths,site,sitePaths,top', 'every selector is in one list');
  for (const t of ['ledger', 'ai', 'pdf', 'page']) ok(at(t, '/books/').includes('[data-account-bar]{display:none'), 'website account button hidden: ' + t);
  ok(at('ledger', '/books/').includes('.workspace-top{display:none') && at('ledger', '/books/').includes('.mobile-nav{grid-row:1'), 'Ledger: sections on top, no second bottom bar');
  ok(at('pdf', '/pdfstudio/app/').includes('.mh-nav{top:0'), 'PdfStudio: tabs on top');
  ok(!at('ai', '/ai/').includes('.mobile-nav') && !at('ai', '/ai/').includes('display:none!important}header'), 'TrivediAI keeps its header (it holds the chats button)');
  for (const t of ['ledger', 'ai', 'pdf', 'page']) ok(['#lockTrial', '.mh-trial', 'href="/ai/android"', 'href="/download"', 'storepos-updates/releases/'].every(x => at(t, '/books/').includes(x)), 'no free-trial offer and no app downloads: ' + t);
  for (const p of ['/account', '/delete-account', '/trivedi-privacy', '/pdfstudio-privacy', '/ai/privacy']) ok(at('page', p).includes('header.top{display:none'), 'website header hidden on ' + p);
  ok(!at('ledger', '/books/').includes('header.top'), 'not on the apps');
  for (const p of ['/signin', '/signup', '/books/login']) ok(at('ledger', p).includes('form.card') && !at('ledger', p).includes('.mobile-nav'), 'sign-in look on ' + p);
  ok(!at('ledger', '/books/').includes('form.card'), 'sign-in look only on sign-in');
  ok(!/https?:\/\//.test(S.signin.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), 'the sign-in look loads nothing from outside');
}
{ // a redesigned page says it knows the app: the layout changes are not applied to it
  const run = (tool, { path = '/', cls = [], data = {}, ai, sel = {} } = {}) => {
    const sheets = [], listeners = {};
    const extra = {
      location: { pathname: path }, addEventListener: (t, f) => { listeners[t] = f; }, trivediAI: ai,
      document: {
        head: { appendChild: s => sheets.push(s) }, createElement: () => ({}), addEventListener() { }, body: null, readyState: 'complete',
        documentElement: { classList: { contains: c => cls.includes(c) }, dataset: data },
        querySelector: q => sel[q] || null, getElementById: () => null,
      },
    };
    const p = page(tool, extra);
    return { ...p, listeners, cls, css: () => sheets[0].textContent };
  };
  const old = run('ledger', { path: '/books/' });
  ok(old.css().includes('.mobile-nav{grid-row:1'), "today's Ledger Desk still gets the skin");
  ok(old.sent.filter(m => m.t === 'layout').map(m => m.own).join() === 'false', 'and it says once that it has no layout of its own');
  for (const [tool, path, how] of [['ledger', '/books/', { cls: ['inapp'] }], ['pdf', '/pdfstudio/app/', { cls: ['mob', 'inapp'] }], ['ai', '/ai/', { ai: { inApp: true } }], ['ai', '/ai/', { data: { inapp: '1' } }]]) {
    const n = run(tool, { path, ...how });
    ok(n.css() === n.w.__trivediSkin.list.always && !/mobile-nav|mh-nav|\.dk|#topbar/.test(n.css()), 'redesigned page is left alone: ' + tool);
    ok(n.sent.some(m => m.t === 'layout' && m.own === true), 'and the app is told it has its own layout: ' + tool);
  }
  const late = run('ai', { path: '/ai/' });
  ok(late.css().includes('.dk .top'), 'before the page says anything');
  late.cls.push('inapp'); late.listeners['trivediai-ready']();
  ok(late.css() === late.w.__trivediSkin.list.always && late.sent.at(-1).own === true, 'the skin is taken back once the page says it, even late');
  ok(run('page', { path: '/signin', sel: { '.card .tv-mark': {} } }).css().includes('form.card') === false, 'the sign-in card with its own T mark is not restyled');
  ok(run('page', { path: '/books/login' }).css().includes('form.card'), 'an older sign-in page still is');
  ok(run('page', { path: '/account', sel: { '.card .tv-mark': {} } }).css().includes('header.top'), 'the mark only counts on sign-in pages');
}
{ // TrivediAI's own tabs: the page gets two calls, showApps() and pageTabs(on); the other apps get neither
  const { w, sent } = page('ai', { trivediApp: { platform: 'android', version: '1.0.1' } });
  ok(typeof w.trivediApp.showApps === 'function' && typeof w.trivediApp.pageTabs === 'function' && w.trivediApp.version === '1.0.1', 'TrivediAI is given the two calls');
  ok(!sent.some(m => m.t === 'tabs' || m.t === 'apps') && w.__trivediTabs() === false, 'a new page starts as "not showing" and says nothing by itself');
  w.trivediApp.showApps('ignored', { x: 1 }); w.trivediApp.pageTabs(true); w.trivediApp.pageTabs(false); w.trivediApp.pageTabs('yes'); w.trivediApp.pageTabs();
  assert.deepEqual(sent.filter(m => m.t === 'tabs' || m.t === 'apps'), [{ t: 'apps' }, { t: 'tabs', on: true }, { t: 'tabs', on: false }, { t: 'tabs', on: false }, { t: 'tabs', on: false }]); passed++;   // nothing from the page is passed on but true / false
  w.trivediApp.pageTabs(true); ok(w.__trivediTabs() === true, 'the app can ask the page');
  ok(typeof page('ai').w.trivediApp.showApps === 'function', 'also when the app flag was not set first');
  for (const tool of ['ledger', 'pdf', 'page']) {
    const o = page(tool, { trivediApp: { platform: 'android', version: '1.0.1' } });
    ok(o.w.trivediApp.showApps === undefined && o.w.trivediApp.pageTabs === undefined && o.w.__trivediTabs === undefined && !o.sent.some(m => m.t === 'tabs' || m.t === 'apps'), 'not for ' + tool);
  }
}
{ // Back asks the page first
  ok(page('ai', { trivediAI: { back: () => true } }).w.__trivediBack() === true, 'TrivediAI closed something');
  ok(page('ai', { trivediAI: { back: () => false } }).w.__trivediBack() === false, 'TrivediAI had nothing to close');
  ok(page('pdf', { pdfAndroidBack: () => true }).w.__trivediBack() === true, "PdfStudio's hook");
  ok(page('ai').w.__trivediBack() === false, 'a page without a hook');
  ok(page('ledger', { ledgerDesk: { ready: true, back: () => true } }).w.__trivediBack() === true, "Ledger Desk's own hook closed something");
  ok(page('ledger', { ledgerDesk: { ready: true, back: () => false } }).w.__trivediBack() === false, "Ledger Desk's own hook had nothing to close");
  const done = [];
  const books = found => page('ledger', { ledgerDeskApp: { closeModal: () => done.push('modal') }, document: { head: { appendChild() { } }, createElement: () => ({}), addEventListener() { }, body: null, querySelector: q => found[q] || null } }).w.__trivediBack();
  ok(books({ 'dialog[open]': { close: () => done.push('sheet') } }), 'Ledger: a sheet');
  ok(books({ '#modal:not([hidden])': { querySelector: () => ({ click: () => done.push('cancel') }) } }), 'Ledger: a box with Cancel');
  ok(books({ '#modal:not([hidden])': { querySelector: () => null } }), 'Ledger: a box without one');
  ok(books({ '.shell.nav-open #navBackdrop': { click: () => done.push('more') } }), 'Ledger: the More screen');
  ok(!books({}), 'Ledger: nothing open');
  assert.deepEqual(done, ['sheet', 'cancel', 'modal', 'more']); passed++;
}
{ // shared files: the page's own hook when it has one, else the old way
  const got = [];
  const files = [{ name: 'a.csv', mime: 'text/csv', b64: 'YQ==' }];
  const bare = { head: { appendChild() { } }, createElement: () => ({}), addEventListener() { }, body: null };
  page('ai', { trivediAI: { shareIn: (t, f) => { got.push([t, f.length]); return true; } }, document: { ...bare, getElementById: () => { got.push('old way'); return null; } } }).w.__trivediShare('hi', files);
  assert.deepEqual(got, [['hi', 1]]); passed++;
  got.length = 0;
  page('ai', { document: { ...bare, getElementById: id => { got.push(id); return null; } } }).w.__trivediShare('hi', []);
  ok(got.includes('new') && got.includes('q'), 'no hook: the old way');
}
console.log(passed + ' passed, 0 failed');
