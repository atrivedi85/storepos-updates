// My code on the website (trivedipos.com/ai/mycode, Dec 30 2026): the rules in cloud/site/ai/mycode/logic.js. Every name is made up.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = { exports: {} }; new Function('module', fs.readFileSync(path.join(root, 'cloud/site/ai/mycode/logic.js'), 'utf8'))(mod); const L = mod.exports;

test('file names: only simple web page files inside the project', () => {
  for (const p of ['index.html', 'css/style.css', 'js/app.js', 'data/list.json', 'a\\b.js']) assert.ok(L.safeRel(p), p);
  assert.equal(L.safeRel('a\\b.js'), 'a/b.js');
  for (const p of ['', '/etc/passwd', '../x.html', 'a/../b.html', './a.html', '.env', 'a/.hidden.js', 'C:/x.html', 'run.sh', 'app.exe', 'photo.png', 'noending', 'a//b.html', 'x'.repeat(201) + '.js', '1/2/3/4/5/6/7/8/9/a.js', 'a\u0000.js']) assert.equal(L.safeRel(p), null, p);
});
test('write, edit, read, delete, preview', () => {
  const f = {}, s = {};
  let r = L.apply(f, s, { do: 'write', path: 'index.html', content: '<html><body>Hello</body></html>' }); assert.equal(r.text, 'Wrote index.html'); assert.equal(r.failed, false);
  assert.equal(L.apply(f, s, { do: 'write', path: '../x.html', content: 'x' }).failed, true); assert.equal(L.apply(f, s, { do: 'write', path: 'a.html' }).failed, true);
  assert.equal(L.apply(f, s, { do: 'write', path: 'big.js', content: 'x'.repeat(L.MAX_FILE + 1) }).failed, true);
  r = L.apply(f, s, { do: 'edit', path: 'index.html', find: 'Hello', replace: 'Hi there' }); assert.equal(r.text, 'Changed index.html'); assert.match(f['index.html'], /Hi there/);
  assert.match(L.apply(f, s, { do: 'edit', path: 'index.html', find: 'nope', replace: 'x' }).text, /not found/);
  f['two.txt'] = 'a a'; assert.match(L.apply(f, s, { do: 'edit', path: 'two.txt', find: 'a', replace: 'b' }).text, /more than once/); assert.equal(f['two.txt'], 'a a');
  assert.match(L.apply(f, s, { do: 'edit', path: 'none.js', find: 'a', replace: 'b' }).text, /no file/);
  assert.equal(L.apply(f, s, { do: 'read', path: 'two.txt' }).failed, false); assert.deepEqual(s.reads, ['two.txt']);
  assert.equal(L.apply(f, s, { do: 'preview', path: 'index.html' }).failed, false); assert.equal(s.preview, 'index.html');
  assert.equal(L.apply(f, s, { do: 'preview', path: 'two.txt' }).failed, true); assert.equal(L.apply(f, s, { do: 'preview', url: 'http://localhost:3000' }).failed, true);
  assert.equal(L.apply(f, s, { do: 'delete', path: 'index.html' }).failed, false); assert.ok(!('index.html' in f)); assert.equal(s.preview, null);
  assert.equal(L.apply(f, s, { do: 'format_disk', path: 'a.js' }).failed, true);
});
test('caps: number of files and size of the project', () => {
  const f = {}; for (let i = 0; i < L.MAX_FILES; i++) f['f' + i + '.txt'] = 'x';
  assert.match(L.apply(f, {}, { do: 'write', path: 'one-more.txt', content: 'x' }).text, /already has/);
  assert.equal(L.apply(f, {}, { do: 'write', path: 'f0.txt', content: 'changed' }).failed, false);
  const g = { 'a.js': 'x'.repeat(L.MAX_FILE), 'b.js': 'x'.repeat(L.MAX_FILE), 'c.js': 'x'.repeat(L.MAX_FILE) };
  assert.match(L.apply(g, {}, { do: 'write', path: 'd.js', content: 'x'.repeat(L.MAX_FILE) }).text, /too big/);
});
test('run is never run; ask and done end the work', () => {
  const r = L.apply({}, {}, { do: 'run', cmd: 'npm install' }); assert.equal(r.failed, true); assert.equal(r.reply, L.NO_RUN); assert.match(r.reply, /Nothing can be run/);
  let a = L.apply({}, {}, { do: 'ask_user', say: 'x', answer: 'Which colors do you want?' }); assert.equal(a.kind, 'ask'); assert.equal(a.end, true); assert.equal(a.text, 'Which colors do you want?');
  a = L.apply({}, {}, { do: 'done', answer: 'Your game is ready.' }); assert.equal(a.kind, 'ai'); assert.equal(a.end, true);
});
test('the page to open, and one self-contained page', () => {
  const f = { 'index.html': '<html><head><link rel="stylesheet" href="css/style.css"><link rel="icon" href="x.svg"><link rel="stylesheet" href="https://example.com/a.css"></head><body><script src="./js/app.js"></script><script src="https://example.com/lib.js"></script><script src="../outside.js"></script></body></html>',
    'css/style.css': 'body{color:red}', 'js/app.js': 'document.title = "</script>ok";', 'other.html': '<html></html>' };
  assert.equal(L.entry(f, null), 'index.html'); assert.equal(L.entry(f, 'other.html'), 'other.html'); assert.equal(L.entry(f, 'gone.html'), 'index.html'); assert.equal(L.entry({ 'b.html': 'x', 'a.txt': 'y' }, null), 'b.html'); assert.equal(L.entry({ 'a.txt': 'y' }, null), null);
  const h = L.inline(f, 'index.html');
  assert.match(h, /<style>\nbody\{color:red\}\n<\/style>/); assert.match(h, /<script>\ndocument\.title = "<\\\/script>ok";\n<\/script>/);
  assert.match(h, /href="https:\/\/example\.com\/a\.css"/); assert.match(h, /src="https:\/\/example\.com\/lib\.js"/); assert.match(h, /src="\.\.\/outside\.js"/); assert.match(h, /rel="icon"/);
  assert.equal(L.inline(f, 'none.html'), null);
});
test('what is sent for a step: nothing installed, caps on the open files', () => {
  const f = { 'index.html': '<html></html>', 'style.css': 'a{}', 'notes.txt': 'n', 'big.js': 'x'.repeat(300000) }, s = { reads: ['notes.txt', 'big.js'] };
  const b = L.stepBody('Make a game', [{ do: 'write' }], 'Sample game', f, s, null);
  assert.deepEqual(b.tools, { node: false, npm: false, python: false, git: false }); assert.equal(b.lastRun, null); assert.equal(b.project.files.length, 4);
  assert.deepEqual(Object.keys(b.project.open), ['notes.txt', 'index.html', 'style.css']); assert.deepEqual(s.reads, []);
  assert.deepEqual(L.note({ do: 'write', say: 'hi', path: 'a.js' }, 'Wrote a.js'), { do: 'write', say: 'hi', result: 'Wrote a.js', path: 'a.js' });
});
test('two helpers: only for two or more linked files that are not written yet, and only when nobody else uses the Mac', () => {
  const page = '<link rel="stylesheet" href="style.css"><link rel=stylesheet href="https://fonts.example/x.css"><script src="js/app.js" defer></script><script src="../outside.js"></script><img src="logo.png">';
  assert.deepEqual(L.missing({ 'index.html': page }, {}), ['style.css', 'js/app.js']);
  assert.deepEqual(L.missing({ 'index.html': page, 'style.css': 'a{}' }, {}), ['js/app.js']);
  assert.deepEqual(L.missing({ 'index.html': '<p>no links</p>' }, {}), []); assert.deepEqual(L.missing({}, {}), []);
  const t = L.helperTask('A tip calculator', 'style.css', 'js/app.js');
  assert.ok(t.startsWith('A tip calculator')); assert.match(t, /write ONLY the file style\.css/); assert.match(t, /do NOT write js\/app\.js/); assert.ok(L.helperTask('x'.repeat(5000), 'a.css', 'b.js').length <= 4000);
  assert.equal(L.roomForHelpers({ online: true, max: 3, waiting: 0, jobs: [] }), true);
  assert.equal(L.roomForHelpers({ online: true, max: 3, waiting: 0, jobs: [{ kind: 'image', mine: true }] }), true, 'the person\'s own work does not block their helpers');
  for (const busy of [{ online: true, max: 3, waiting: 0, jobs: [{ kind: 'build', mine: false }] }, { online: true, max: 3, waiting: 1, jobs: [] }, { online: false, max: 3, jobs: [] }, { online: true, max: 1, jobs: [] }, null]) assert.equal(L.roomForHelpers(busy), false);
});
test('one page: a deferred script goes to the end of the body, so it runs after the page is there', () => {
  const f = { 'index.html': '<html><head><script src="a.js" defer></script><script src="now.js"></script><script src="b.js" defer="defer"></script></head><body><h1 id="t">x</h1></body></html>', 'a.js': 'A()', 'now.js': 'NOW()', 'b.js': 'B()' };
  const h = L.inline(f, 'index.html'), body = h.indexOf('<h1'), end = h.indexOf('</body>');
  assert.ok(h.indexOf('NOW()') < body, 'a plain script stays where it was');
  assert.ok(h.indexOf('A()') > body && h.indexOf('B()') > h.indexOf('A()') && h.indexOf('B()') < end, 'deferred scripts: after the page, in order, inside the body');
  assert.match(L.inline({ 'index.html': '<script src="a.js" defer></script><p id="t"></p>', 'a.js': 'A()' }, 'index.html'), /<p id="t"><\/p>\n<script>\nA\(\)/, 'no body tag: at the very end');
});

// ----- the My code page inside the all-in-one "Trivedi" app: its own copy of the tabs gets the same "Apps" button (Dec 30 2026) -----
// The real index.html + logic.js + mycode.js in jsdom with a pretend server (jsdom is in /opt/npm-tools, the same as ai-look.test.mjs).
import { createRequire } from 'node:module';
const { JSDOM, VirtualConsole } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
const mcDir = path.join(root, 'cloud/site/ai/mycode');
async function openMyCode(opts = {}) {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const html = fs.readFileSync(path.join(mcDir, 'index.html'), 'utf8').replace(/<script[^>]*><\/script>/g, '').replace(/<link[^>]*stylesheet[^>]*>/g, '');
  const dom = new JSDOM(html, { url: 'https://trivedipos.com/ai/mycode/' + (opts.search || ''), runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window, mq = { matches: opts.phone !== false, listeners: [], addEventListener(t, f) { this.listeners.push(f); }, removeEventListener() {} };
  w.fetch = () => Promise.resolve({ ok: true, status: 200, json: async () => ({ can: true, name: 'sample person', build: { allowed: true } }) });
  w.addEventListener('error', e => errors.push('window error: ' + e.message));
  w.matchMedia = () => mq;
  if (opts.app) w.trivediApp = opts.app(w);
  for (const f of ['logic.js', 'mycode.js']) w.eval(fs.readFileSync(path.join(mcDir, f), 'utf8'));
  const t0 = Date.now(); while (!w.document.querySelector('.lktabs') && Date.now() - t0 < 4000) await new Promise(r => setTimeout(r, 25));
  assert.ok(w.document.querySelector('.lktabs'), 'the My code page with its tabs did not appear');
  return { w, d: w.document, mq, errors, close: () => w.close() };
}
test('My code page inside the app with the bridge -> Apps button at the end of its tabs calls the app; the app is told when the tabs show', async () => {
  const calls = [], p = await openMyCode({ search: '?inapp=1', app: () => ({ platform: 'android', version: '1.0.1', showApps: (...a) => calls.push(['apps', a.length]), pageTabs: on => calls.push(['tabs', on]) }) }); const { d, mq } = p;
  try {
    const kids = [...d.querySelector('.lktabs').children];
    assert.deepEqual(kids.map(k => k.tagName + ':' + (k.getAttribute('aria-label') || '').split(':')[0]), ['A:Chat', 'A:Projects', 'A:Code', 'A:Settings', 'BUTTON:Apps']);
    assert.ok(d.querySelector('.lktabs').classList.contains('hasapps')); assert.equal(kids[4].textContent, 'Apps'); assert.equal(kids[4].querySelectorAll('svg circle').length, 9);
    assert.deepEqual(calls, [['tabs', true]]);
    kids[4].click(); assert.deepEqual(calls.at(-1), ['apps', 0]);
    mq.matches = false; mq.listeners.forEach(f => f()); assert.deepEqual(calls.at(-1), ['tabs', false], 'a wider window hides the tabs: the app is told');
    assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});
test('My code page in an older app or in a browser -> no Apps button and nothing is told', async () => {
  for (const o of [{ search: '?inapp=1', app: () => ({ platform: 'android', version: '1.0.0' }) }, { search: '?inapp=1', app: () => ({ platform: 'ios', pageTabs() { throw new Error('half a bridge must not be used'); } }) }, {}]) {
    const p = await openMyCode(o); const { d } = p;
    try {
      assert.equal(d.querySelector('[data-lkapps]'), null); assert.equal(d.querySelector('.lktabs').classList.contains('hasapps'), false);
      assert.deepEqual([...d.querySelector('.lktabs').children].map(k => k.tagName), ['A', 'A', 'A', 'A']);
      assert.deepEqual(p.errors, []);
    } finally { p.close(); }
  }
});
