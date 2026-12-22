// iPhone (WebKit) QA fixes, Dec 22 2026. The real-browser checks are in cloud/test/webkit/fixes.mjs (they need a browser);
// these run with every publish so the fixes are not lost in a merge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(repo, f), 'utf8');

test('PdfStudio on the web is built with the pdf.js that older iPhones can run', () => {
  const b = read('pdfstudio/build.mjs');
  assert.match(b, /webPdfjs = \{ 'pdfjs-dist': 'pdfjs-dist\/legacy\/build\/pdf\.mjs' \}/);
  assert.equal((b.match(/alias: webPdfjs/g) || []).length, 2);   // the app and the signing page
  assert.match(b, /legacy\/build\/pdf\.worker\.min\.mjs`, `\$\{web\}/);
});
test('typing boxes are at least 16px on touch phones (an iPhone zooms the page otherwise)', () => {
  assert.match(read('ledger/app/login.html'), /pointer: coarse\) \{ \.card input:not\(\.check\) \{ font-size: max\(16px, 1rem\)/);
  assert.match(read('ledger/app/phone.css'), /\.modal-card select[^{]*\{ font-size: max\(16px, 1rem\) !important/);
  assert.match(read('cloud/site/ai/phone.css'), /html\.ph \.dk :is\(input[^{]*\{font-size:max\(16px,1rem\)!important\}/);
});
test('TrivediAI: microphone for the AI PC, dark behind the page, side bar reachable on a short screen', () => {
  assert.match(read('cloud/site/ai/app.js'), /!SR && window\.PCSpeech[^\n]*\n?[^\n]*onclick = pcMic/);
  const css = read('cloud/site/ai/style.css');
  assert.match(css, /html:has\(\.dk\),html:has\(\.dk\) body\{background:var\(--c-bg\)\}/);
  assert.match(css, /max-height:520px\)\{html:not\(\.ph\) \.dk \.side\{overflow-y:auto\}/);
});
