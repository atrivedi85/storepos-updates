// Run:  node --test cloud/test/store-paperwork.test.mjs
// What Apple and Google are told must include the e-mail and calendar TrivediAI can read when a person connects them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(repo, f), 'utf8');

test('the Apple privacy answers say Yes for e-mails', () => {
  const t = read('ios-suite/appstore/store-privacy-label.md');
  assert.match(t, /\| User Content > Emails or Text Messages \| Yes \|/);
  assert.doesNotMatch(t, /Emails or Text Messages[^|]*\| No \|/);
});
test('the Google data safety answers have e-mails and calendar events', () => {
  const t = read('android-suite/play/listing/data-safety.md');
  assert.match(t, /\| Messages > Emails \| Yes \|/);
  assert.match(t, /\| Calendar > Calendar events \| Yes \|/);
  assert.doesNotMatch(t, /Calendar[^|]*\| No \|/);
});
test('the store review answers are in the repository', () => {
  for (const f of ['apple-answers.md', 'play-answers.md']) assert.ok(read('docs/store-review/' + f).length > 500, f);
});
