import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { Tabs, cleanSaved, restore, codeKey, MAX_TABS } = require('../lib/tabs.js');
const P = require('../lib/preview.js');
const { Pane } = require('../lib/pane.js');
const here = path.dirname(fileURLToPath(import.meta.url));
const read = f => fs.readFileSync(path.join(here, '..', f), 'utf8');

test('opening tabs: the new one is shown; it goes next to the one that opened it', () => {
  const t = new Tabs();
  const a = t.open({ url: 'https://a.com/' }), b = t.open({ url: 'https://b.com/' });
  assert.equal(t.activeId, b.id); assert.deepEqual(t.list.map(x => x.url), ['https://a.com/', 'https://b.com/']);
  const c = t.open({ url: 'https://c.com/', after: a.id });
  assert.deepEqual(t.list.map(x => x.url), ['https://a.com/', 'https://c.com/', 'https://b.com/']); assert.equal(t.activeId, c.id);
  const d = t.open({ url: 'https://d.com/', activate: false });   // background tab (Ctrl+click)
  assert.equal(t.activeId, c.id); assert.ok(t.get(d.id));
});
test('closing: the tab on the right is shown, else the left; the last close leaves none', () => {
  const t = new Tabs(), a = t.open({ url: 'a' }), b = t.open({ url: 'b' }), c = t.open({ url: 'c' });
  t.activate(b.id); assert.equal(t.close(b.id).active.id, c.id);
  assert.equal(t.close(c.id).active.id, a.id);   // c was last: go left
  t.activate(a.id); assert.equal(t.close('nope'), null);
  const r = t.close(a.id); assert.equal(r.active, null); assert.equal(t.list.length, 0); assert.equal(t.active(), null);
});
test('closing a tab that is not shown keeps the shown one', () => {
  const t = new Tabs(), a = t.open({ url: 'a' }), b = t.open({ url: 'b' }); t.activate(a.id);
  t.close(b.id); assert.equal(t.activeId, a.id);
});
test('switching: next and previous go round the ends', () => {
  const t = new Tabs(), a = t.open({ url: 'a' }), b = t.open({ url: 'b' }), c = t.open({ url: 'c' });
  assert.equal(t.next().id, a.id); assert.equal(t.next().id, b.id); assert.equal(t.prev().id, a.id); assert.equal(t.prev().id, c.id);
  assert.equal(t.activate('missing'), null); assert.equal(t.activeId, c.id);
  assert.equal(new Tabs().next(), null);
});
test('a page the chat wrote re-uses its tab by name; another page gets a new tab', () => {
  const t = new Tabs();
  const one = t.open({ kind: 'preview', key: P.slugFor('Game'), title: 'Game', url: P.pageUrl('Game') });
  t.open({ url: 'https://x.com/' });
  assert.equal(t.findPreview(P.slugFor('game.html')).id, one.id);   // same page, written a different way
  assert.equal(t.findPreview(P.slugFor('Calculator')), null);
  assert.equal(t.findPreview('x'), null);
  const two = t.open({ kind: 'preview', key: P.slugFor('Calculator'), title: 'Calculator', url: P.pageUrl('Calculator') });
  assert.equal(t.findPreview(P.slugFor('Calculator')).id, two.id); assert.equal(t.list.length, 3);
});
test('at most 12 tabs; a page preview may replace the oldest preview tab, never an ordinary tab', () => {
  assert.equal(MAX_TABS, 12);
  const t = new Tabs({ max: 3 }), a = t.open({ url: 'a' }); t.open({ url: 'b' }); const c = t.open({ url: 'c' });
  assert.ok(t.full); assert.equal(t.open({ url: 'd' }), null); assert.equal(t.list.length, 3);
  assert.equal(t.open({ url: 'e', evict: true }), null);   // three ordinary tabs: nothing may be closed silently
  assert.equal(t.list.length, 3); assert.ok(t.get(a.id) && t.get(c.id));
  const one = new Tabs({ max: 1 }); one.open({ url: 'a' }); assert.equal(one.open({ url: 'b', evict: true }), null);   // never closes the shown tab
});
test('full tab strip: the oldest preview tab not shown goes first, then the shown preview tab; ordinary tabs stay', () => {
  const t = new Tabs({ max: 4 }), w = t.open({ url: 'https://w.com/' });
  const p1 = t.open({ kind: 'preview', key: 'one', title: 'One', url: 'x1' }), p2 = t.open({ kind: 'preview', key: 'two', title: 'Two', url: 'x2' }), w2 = t.open({ url: 'https://w2.com/' });
  assert.ok(t.full);
  const n = t.open({ kind: 'preview', key: 'three', title: 'Three', url: 'x3', evict: true });
  assert.ok(n); assert.equal(t.evicted.id, p1.id); assert.ok(t.get(p2.id) && t.get(w.id) && t.get(w2.id)); assert.equal(t.list.length, 4);
  t.activate(n.id); t.close(p2.id); t.open({ url: 'https://w3.com/' });   // now: w, w2, three(shown), w3
  assert.ok(t.full);
  const m = t.open({ kind: 'preview', key: 'four', title: 'Four', url: 'x4', evict: true });
  assert.ok(m); assert.equal(t.evicted.id, n.id); assert.ok(t.get(w.id) && t.get(w2.id)); assert.equal(t.activeId, m.id);
});
test('Code-mode previews: codeKey() names a project file or a localhost server, nothing else', () => {
  assert.equal(codeKey('file:///C:/Users/me/Documents/TrivediAI%20Projects/shop/index.html'), codeKey('file:///c:/users/me/documents/TrivediAI%20Projects/shop/index.html#top'));
  assert.notEqual(codeKey('file:///C:/a/index.html'), codeKey('file:///C:/b/index.html'));
  assert.equal(codeKey('http://localhost:3000/'), codeKey('http://localhost:3000/about')); assert.notEqual(codeKey('http://localhost:3000/'), codeKey('http://localhost:5173/'));
  assert.ok(codeKey('http://127.0.0.1:8080/'));
  for (const bad of ['https://localhost:3000/', 'https://example.com/', 'http://evil.com/', 'taipage://game-123/', 'javascript:alert(1)', '', null, 'nonsense']) assert.equal(codeKey(bad), '');
  assert.ok(!codeKey('file:///C:/a/index.html').startsWith(P.slugFor('x')));
});
test('Code-mode preview opens its own tab next to the shown one and the same page re-uses it; other tabs are untouched', () => {
  const t = new Tabs(), a = t.open({ url: 'https://a.com/' });
  const key = codeKey('file:///C:/p/index.html');
  assert.equal(t.findPreview(key), null);
  const pv = t.open({ kind: 'preview', src: 'code', key, title: 'Preview: p', url: 'file:///C:/p/index.html', after: t.activeId, evict: true });
  assert.equal(t.activeId, pv.id); assert.equal(t.list.length, 2); assert.equal(pv.src, 'code'); assert.equal(t.get(a.id).url, 'https://a.com/');
  t.activate(a.id);
  assert.equal(t.findPreview(key).id, pv.id);   // the second preview of the same page finds the tab: it is reloaded, no third tab
  assert.equal(t.list.length, 2);
  assert.equal(t.open({ url: 'z' }).src, '');
  const s = t.serialize(); assert.ok(!JSON.stringify(s).includes('file:'));   // not remembered between runs
});
test('main.js opens Code previews through showCodePreview (own tab), never into the shown tab', () => {
  const main = read('main.js');
  assert.match(main, /function showCodePreview\(url, name\)/);
  assert.match(main, /function showFile\(file\) \{[^\n]*showCodePreview\(/);
  assert.match(main, /else if \(p\.url\) return showCodePreview\(p\.url/);
  assert.ok(!/preview: p => \{[^\n]*activeTab\(\)\.webContents\.loadURL/.test(main), 'the Code preview still loads into the shown tab');
  assert.ok(!/function showFile\(file\)[^\n]*activeTab\(\)\.webContents\.loadURL/.test(main));
});
test('main.js: no tab view is made before the window frame exists (the test hook can ask early)', () => {
  const main = read('main.js');
  assert.match(main, /function makeTabView\(tab\) \{\s*if \(!frame\) return null;/);
  assert.match(main, /function openTab\(o\) \{\s*if \(!win \|\| win\.isDestroyed\(\) \|\| !frame\) return null;/);
  assert.match(main, /function activeTab\(\) \{[^\n]*\n\s*if \(!win \|\| win\.isDestroyed\(\) \|\| !frame\) return null;/);
});
test('remembering tabs: addresses only, never the pages the chat wrote, and the shown one', () => {
  const t = new Tabs(); t.open({ url: 'https://a.com/', title: 'A' });
  const pv = t.open({ kind: 'preview', key: 'k', title: 'Game', url: 'taipage://game-123456/' });
  const b = t.open({ url: 'https://b.com/', title: 'B' }); t.open({ url: 'file:///C:/secret.html' });
  t.activate(b.id);
  const s = t.serialize();
  assert.deepEqual(s.tabs.map(x => x.url), ['https://a.com/', 'https://b.com/']); assert.equal(s.active, 1);
  assert.ok(!JSON.stringify(s).includes('taipage') && !JSON.stringify(s).includes('file:'));
  const back = restore(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back.list.map(x => x.url), ['https://a.com/', 'https://b.com/']); assert.equal(back.active().url, 'https://b.com/'); assert.equal(back.active().title, 'B');
  t.activate(pv.id); assert.equal(t.serialize().active, 0);   // a page the chat wrote was shown: fall back to the first
});
test('restoring from odd or damaged data is safe and capped', () => {
  for (const bad of [null, undefined, 5, 'x', {}, { tabs: 'x' }, { tabs: [null, 3, {}, { url: 5 }, { url: 'javascript:alert(1)' }, { url: 'file:///c:/x' }, { url: 'taipage://a-1/' }] }]) {
    const r = restore(bad); assert.equal(r.list.length, 0); assert.equal(r.active(), null);
  }
  const many = { tabs: Array.from({ length: 30 }, (_, i) => ({ url: 'https://s' + i + '.com/' })), active: 25 };
  const r = restore(many, 12); assert.equal(r.list.length, 12); assert.equal(r.active().url, 'https://s0.com/');   // the saved "shown" number was past the cap
  assert.equal(cleanSaved({ tabs: [{ url: 'https://a.com/' }], active: -3 }).active, 0);
  assert.equal(cleanSaved({ tabs: [{ url: 'https://a.com/' }, { url: 'https://b.com/' }], active: 1 }).active, 1);
  assert.equal(cleanSaved({ tabs: [{ url: 'https://' + 'a'.repeat(3000) }] }).tabs.length, 0);
});
test('ids are never re-used, even after closing', () => {
  const t = new Tabs(), a = t.open({ url: 'a' }); t.close(a.id); const b = t.open({ url: 'b' }); assert.notEqual(a.id, b.id);
});
test('the AI pane can follow the shown tab (gets the page from a function)', () => {
  let wc = { n: 1 }; const p = new Pane(() => wc); assert.equal(p.wc.n, 1); wc = { n: 2 }; assert.equal(p.wc.n, 2);
  assert.equal(new Pane({ n: 3 }).wc.n, 3);
});
test('main.js sends every pane feature through activeTab(), not a single fixed pane', () => {
  const main = read('main.js');
  assert.ok(!/\bpane\.(webContents|getBounds|setBounds)/.test(main), 'a leftover use of the single pane');
  assert.match(main, /new Pane\(\(\) => activeTab\(\)\.webContents\)/);   // Browser mode
  assert.match(main, /captureSite\(at\.webContents/);   // page check
  assert.match(main, /const wc = activeTab\(\)\.webContents;\s*if \(name === 'back'\)/);   // back / forward / reload / address
  assert.match(main, /pane: activeTab\(\)/);
  assert.match(main, /session: paneSes/);   // every tab: the browser session, never the sign-in
  assert.match(main, /setWindowOpenHandler\(\(\{ url, disposition \}\)/);
  for (const k of ["'t'", "'w'", "'tab'"]) assert.ok(main.includes('k === ' + k));
  assert.match(main, /tab-new/); assert.match(main, /tab-close/); assert.match(main, /tab-switch/);
});
test('the toolbar has the tab strip: + button, x on every tab, middle-click closes', () => {
  const tb = read('ui/toolbar.html');
  assert.match(tb, /id="nt"/); assert.match(tb, /className='x'/); assert.match(tb, /e\.button===1/); assert.match(tb, /tab-switch/);
});
