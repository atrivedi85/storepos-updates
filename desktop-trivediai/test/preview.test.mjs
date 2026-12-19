import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const P = require('../lib/preview.js');
const here = path.dirname(fileURLToPath(import.meta.url));   // fileURLToPath: works on Windows too (D:\...)
const read = f => fs.readFileSync(path.join(here, '..', f), 'utf8');

test('the toolbar name drops .html and odd characters', () => {
  assert.equal(P.cleanName('Subway calculator.html'), 'Subway calculator');
  assert.equal(P.cleanName('a/b\\c:d?.HTM'), 'a b c d');
  assert.equal(P.cleanName(''), 'Web page');
  assert.equal(P.downloadName('Subway calculator.html'), 'Subway calculator.html');
});
test('a page is written whole (scripts and all) and found again by its address', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-pv-'));
  const html = '<!doctype html><title>x</title><script>localStorage.setItem("a","1")</script>';
  const w = P.writePreview(dir, html);
  assert.equal(fs.readFileSync(w.file, 'utf8'), html);
  assert.match(w.url, /^file:/);
  assert.ok(P.isPreviewUrl(w.url, dir));
  assert.ok(!P.isPreviewUrl('https://trivedipos.com/', dir));
  assert.ok(!P.isPreviewUrl('file:///etc/passwd', dir));
  const html2 = html + '<p>new</p>'; P.writePreview(dir, html2);   // a change replaces the same file
  assert.equal(fs.readFileSync(w.file, 'utf8'), html2);
});
test('empty, wrong-type or huge pages are refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-pv-'));
  assert.equal(P.writePreview(dir, ''), null); assert.equal(P.writePreview(dir, 42), null);
  assert.equal(P.writePreview(dir, 'x'.repeat(P.MAX_HTML + 1)), null);
});
test('main, preload and toolbar are wired for the live page', () => {
  const main = read('main.js'), pre = read('preload.js'), tb = read('ui/toolbar.html');
  assert.match(pre, /previewHtml: \(html, name\) => ipcRenderer\.invoke\('tai:preview-html', String\(html \|\| ''\), String\(name \|\| ''\)\)/);
  assert.match(main, /ipcMain\.handle\('tai:preview-html', \(e, html, name\) => \{\s*if \(!fromLeft\(e\)\) return false;/);   // only the TrivediAI chat page may use it
  assert.match(main, /showBrowser\(\);\s*const same = tabs\.findPreview/);   // the pane is shown if it was hidden (0.6.0: the page opens in its own tab)
  assert.match(main, /preview: pv && preview\.isPageUrl/);
  assert.match(main, /name === 'download'\) savePreviewAs\(\)/);
  assert.match(main, /session: paneSes/);   // the pane never shares the chat's sign-in session
  assert.match(tb, /Preview: /); assert.match(tb, /id="dl"[^>]*>Download</);
  assert.match(tb, /background:#1f1e1d/);
});

test('each page name has its own address (own saved data); same name keeps it', () => {
  const a = P.pageUrl('Subway calculator'), b = P.pageUrl('Gas tracker');
  assert.match(a, /^taipage:\/\/[a-z0-9-]+\/$/);
  assert.notEqual(new URL(a).host, new URL(b).host);
  assert.equal(P.pageUrl('Subway calculator.html'), a);   // same chat page name -> same storage
  assert.equal(P.pageUrl('  subway   CALCULATOR '), a);
  assert.notEqual(P.pageUrl('a b'), P.pageUrl('a-b'));   // look-alike names stay apart
  assert.notEqual(P.pageUrl('\u0939\u093f\u0902\u0926\u0940'), P.pageUrl('\u0917\u0923\u093f\u0924'));   // other alphabets too
  assert.equal(P.originFor('Subway calculator'), a.replace(/\/$/, ''));
  assert.ok(P.isPageUrl(a + 'index.html', 'Subway calculator')); assert.ok(!P.isPageUrl(b, 'Subway calculator'));
  assert.ok(!P.isPageUrl('https://trivedipos.com/', 'Subway calculator'));
});
test('odd names give a safe address', () => {
  for (const n of ['', null, undefined, '../../etc/passwd', 'a'.repeat(500), '<script>"x"</script>', 'C:\\Windows\\x', '\u0000\u202e', '..']) {
    const u = new URL(P.pageUrl(n)); assert.equal(u.protocol, 'taipage:'); assert.match(u.hostname, /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/); assert.ok(u.hostname.length <= 60); assert.equal(u.pathname, '/');
  }
});
test('the page handler serves only the pages the chat wrote, front page only, GET only', () => {
  const pg = P.makePages(2);
  assert.equal(pg.respond('taipage://nothing-000000/', 'GET').status, 404);
  const url = pg.set('One', '<p>one</p>'); assert.equal(url, P.pageUrl('One'));
  assert.equal(pg.respond(url, 'GET').body, '<p>one</p>'); assert.equal(pg.respond(url, 'GET').html, true);
  pg.set('One', '<p>one v2</p>'); assert.equal(pg.respond(url).body, '<p>one v2</p>');   // changed page, same address
  assert.equal(pg.respond(url + 'secret.txt').status, 404); assert.equal(pg.respond(url + '../x').status, 404);
  assert.equal(pg.respond(url, 'POST').status, 405); assert.equal(pg.respond('file:///etc/passwd').status, 400); assert.equal(pg.respond('nonsense').status, 400);
  assert.equal(pg.set('Two', ''), null); assert.equal(pg.set('Two', 'x'.repeat(P.MAX_HTML + 1)), null);
  pg.set('Two', '2'); pg.set('Three', '3'); assert.ok(!pg.has('One') && pg.has('Two') && pg.has('Three'));   // oldest dropped
  pg.clear('Two'); assert.ok(!pg.has('Two'));
});
test('main is wired for own-storage pages', () => {
  const main = read('main.js'), tb = read('ui/toolbar.html');
  assert.match(main, /registerSchemesAsPrivileged\(\[\{ scheme: preview\.SCHEME, privileges: \{ standard: true, secure: true, supportFetchAPI: true, corsEnabled: false \} \}\]\)/);
  assert.match(main, /paneSes\.protocol\.handle\(preview\.SCHEME/);   // served in the pane's session only
  assert.match(main, /pages\.set\(nm, html\)/); assert.match(main, /preview\.isPageUrl\(wc\.getURL\(\), nm\)/);
  assert.match(main, /clearStorageData\(\{ origin: preview\.originFor/); assert.match(main, /name === 'cleardata'/);
  assert.match(main, /pw\.on\('will-navigate', fileGuard\); pw\.on\('will-redirect', fileGuard\); pw\.on\('will-navigate', pageGuard\)/); assert.match(tb, /id="cd"/);
});
