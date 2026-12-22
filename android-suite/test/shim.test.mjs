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
  assert.deepEqual(sent, [{ t: 'job', job: 'j1', mode: 'video', state: 'waiting' }, { t: 'job', job: 'j1', mode: '', state: 'done' }, { t: 'job', job: 'a1', mode: 'ad', state: 'planning' }]); passed++;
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
console.log(passed + ' passed, 0 failed');
