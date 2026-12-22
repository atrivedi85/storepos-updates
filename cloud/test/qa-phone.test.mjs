// Phone QA fixes (Dec 21 2026). The real-browser checks are in ledger/test/qa-phone-e2e.mjs and pdfstudio/scripts/t-qa-phone.js;
// these run with every publish so the fixes are not lost in a merge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(repo, f), 'utf8');

test('My account: the footer year does not need an inline script (the site blocks those)', () => {
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(read('cloud/site/account.html')));
  assert.match(read('cloud/site/account.js'), /getElementById\('y'\)/);
});

test('My account: app names wrap onto their own line instead of being crushed', () => {
  assert.match(read('cloud/site/site.css'), /\.approw\{[^}]*flex-wrap:wrap/);
});

test('TrivediAI: no internet is said in plain words', () => {
  assert.match(read('cloud/site/ai/app.js'), /No internet connection\. Check it and try again\./);
});

test('Ledger Desk: phone windows stay inside the screen and untyped boxes are dark', () => {
  assert.match(read('ledger/app/phone.css'), /\.modal-card \.grid > \* \{ min-width: 0; \}/);
  assert.match(read('ledger/app/style.css'), /input:not\(\[type\]\), input\[type=email\]/);
  assert.match(read('ledger/app/login.html'), /\.card input \{[^}]*min-height: 44px/);
});
