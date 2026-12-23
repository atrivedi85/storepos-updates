// Run:  node --test cloud/test/payee-clean.test.mjs
// What of a bank line may be typed into an internet search (ledger/app/payeeclean.js). Made-up names only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import '../../ledger/app/payeeclean.js';
const P = globalThis.LedgerPayee, C = createRequire(import.meta.url)('./payee-clean-cases.json');

test('every case: what is searched, or why nothing is', () => {
  for (const [name, q, skip] of C.cases) {
    const r = P.clean(name, { own: C.own });
    assert.deepEqual([r.q, r.skip], [q, skip], name);
    assert.equal(!!r.why, !!skip, name);
  }
});

test('nothing that is searched keeps a long number, an e-mail, or the company or person name', () => {
  for (const [name] of C.cases) {
    const { q } = P.clean(name, { own: C.own });
    assert.ok(!/\d{4}|@|maple|lodge|sampleperson|fakeman/i.test(q), name + ' -> ' + q);
    assert.equal(P.scrub(q), q, 'cleaning twice changes nothing: ' + q);
  }
});

test('the browser cleans first and the website cleans that again: nothing changes and nothing new is refused', () => {
  for (const [name, q, skip] of C.cases) {
    if (skip) continue;
    const again = P.clean(q, { own: C.own });
    assert.deepEqual([again.q, again.skip], [q, ''], name);
  }
});
