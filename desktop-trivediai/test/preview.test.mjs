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
  assert.match(main, /showBrowser\(\); pane\.webContents\.loadURL\(w\.url\)/);   // the pane is shown if it was hidden
  assert.match(main, /preview: previewHtmlNow && preview\.isPreviewUrl/);
  assert.match(main, /name === 'download'\) savePreviewAs\(\)/);
  assert.match(main, /session: paneSes/);   // the pane never shares the chat's sign-in session
  assert.match(tb, /Preview: /); assert.match(tb, /id="dl"[^>]*>Download</);
  assert.match(tb, /background:#1f1e1d/);
});
