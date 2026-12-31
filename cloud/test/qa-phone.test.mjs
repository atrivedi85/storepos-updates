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

test('Signed-in account pages are dark, and only those (public pages that share site.css are not changed)', () => {
  assert.match(read('cloud/site/account.html'), /<body class="acct">/);
  assert.match(read('cloud/site/delete-account.html'), /<body class="acct">/);
  assert.match(read('cloud/site/site.css'), /body\.acct\{color-scheme:dark;/);
  for (const page of ['index.html', 'download.html', 'trivedi-privacy.html']) assert.doesNotMatch(read('cloud/site/' + page), /class="(?:[^"]* )?acct[ "]/);
});

test('My account: owner-only lists are asked for only by the owner, and People stacks on a phone', () => {
  for (const f of ['people.js', 'poscodes.js']) assert.match(read('cloud/site/' + f), /api\('GET', '\/api\/me'\)\.then\(function \(m\) \{[^}]*m\.admin/);
  assert.match(read('cloud/site/people.js'), /<table class="ppl">/);
  assert.match(read('cloud/site/site.css'), /\.ppl,\.ppl tbody,\.ppl tr,\.ppl td\{display:block/);
});

test('A phone turned sideways counts as a phone in PdfStudio and TrivediAI', () => {
  const q = '(pointer: coarse) and (max-height: 500px) and (max-device-width: 500px), (pointer: coarse) and (max-height: 500px) and (max-device-height: 500px)';
  for (const f of ['pdfstudio/src/renderer/mobile-logic.ts', 'pdfstudio/src/renderer/styles.css', 'cloud/site/ai/app.js']) assert.ok(read(f).includes(q), f);
});

test('The Trivedi app on an open iPhone Duo: Ledger Desk picks its layout live from the width, and the money columns fit', () => {
  const css = read('ledger/app/phone.css');
  const wide = css.slice(css.indexOf('@media (min-width: 821px) and (max-width: 900px) and (pointer: coarse)'));
  assert.match(wide, /^@media[^{]*\{\s*html\.inapp \.shell:not\(\.mm-wide\) \{ grid-template-columns: 192px/);
  // no layout is chosen from the kind of device or the screen: only from the width of the page, and it is asked again when that changes
  for (const f of ['ledger/app/phone.js', 'ledger/app/app.js']) assert.doesNotMatch(read(f), /iPhone|iPad|screen\.width|orientation:/);
  assert.match(read('ledger/app/phone.js'), /small\.addEventListener\('change'/);
  for (const q of ['PHONE_Q', 'NARROW_Q']) assert.match(read('cloud/site/ai/app.js'), new RegExp(q + '[^\\n]*addEventListener'), q);
});

test('Ledger Desk: the phone Back button is handled', () => {
  assert.match(read('ledger/app/phone.js'), /addEventListener\('popstate'/);
});
