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
    assert.ok(!/\d{4}|@|maple|lodge|sampleperson|fakeman|avery|quill(?!feather llc)/i.test(q), name + ' -> ' + q);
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

test('government payees as banks write them: who it is, and nothing is searched', () => {
  for (const [name, agency] of C.gov) {
    const g = P.gov(name);
    assert.equal(g && g.agency, agency, name);
    const r = P.clean(name, { own: C.own });
    assert.deepEqual([r.q, r.skip, r.gov.agency], ['', g.kind, agency], name);
    assert.ok(r.why.startsWith(agency + '. '), name + ': ' + r.why);
  }
  for (const name of C.notGov) assert.equal(P.gov(name), null, name);
});

test('every state and DC has at least the general pattern', () => {
  assert.equal(P.AGENCY.length, 51);
  for (const [code, state, agency] of P.AGENCY) {
    for (const name of [code + ' DEPT OF REVENUE', code + ' DOR PAYMENT 123456', state + ' DEPT OF REV CCD']) assert.equal((P.gov(name) || {}).agency, agency, name);
  }
});

test('which tax is named only when the text says it', () => {
  assert.equal(P.gov('INDORITS DOR ITS PAYMENTS CCD').what, 'State tax payment');
  assert.equal(P.gov('NYS DTF SALES').what, 'Sales tax payment');
  assert.equal(P.gov('NYS DTF WT').what, 'Withholding tax payment');
  assert.equal(P.gov('IRS USATAXPYMT 2701234567').what, 'Federal tax payment');
  assert.equal(P.clean('INDORITS DOR ITS PAYMENTS CCD').why, 'Indiana Department of Revenue. State tax payment. Which tax was this?');
});

test('the name the bank prints behind a tax office is never read into the answer', () => {
  assert.equal(P.gov('ALLBRIDGE DES:PAYMENT INDN:IN DEPT OF REVENUE'), null);
  assert.match(P.clean('INDIANA DOR INTIME DES:TAX INDN:ROWAN FAKEMAN CO ID:XXXXX PPD').why, /^Indiana Department of Revenue\. State tax payment\./);
});
