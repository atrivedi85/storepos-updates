// Store POS web copy (/pos): the sign-in and "Your stores" screens are dark (QA S17, Dec 21 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Store POS web: the sign-in and Your stores screens are dark', () => {
  const shim = fs.readFileSync(new URL('../../source/app/web-shim.js', import.meta.url), 'utf8');
  assert.match(shim, /#webGate \.bx\{background:#132033;/);
  assert.equal(shim.match(/#webGate\{/g).length, 1, 'one set of rules, also for "Connect with a code"');
});
