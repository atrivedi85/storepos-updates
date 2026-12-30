// Which check picture goes with which line (ledger/app/checkpics-rules.js). Made-up numbers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../app/checkpics-rules.js';
import '../app/core.js';
const { match } = globalThis.LedgerCheckPicRules, C = globalThis.LedgerCore;
const L = (id, n, amount, date, acct = 'a') => ({ id, n: String(n), amount, date, acct, check: true });
const R = (n, amount, date = '', o = {}) => Object.assign({ n: String(n), amount, date, yg: false, acct: '' }, o);
const pairs = m => m.hits.map(h => [h.read.n, h.line.id, h.how, h.warn]);

test('number and amount, then number with a warning, then the only amount around that date', () => {
  const m = match([R(101, 50, '2026-01-05'), R(102, 99, '2026-01-06'), R(0, 70, '2026-01-08'), R(555, 1, '2026-01-09')],
    [L('x', 101, 50, '2026-01-05'), L('y', 102, 60, '2026-01-06'), L('z', '', 70, '2026-01-09')]);
  assert.deepEqual(pairs(m), [['101', 'x', 'number and amount', ''], ['102', 'y', 'number', 'amount'], ['0', 'z', 'amount', '']]);
  assert.deepEqual(m.missing.map(r => r.n), ['555']);
});

test('two checks with the same number and amount never both take one picture, and no guess between equals', () => {
  const two = [L('jan', 106, 100, '2026-01-28'), L('mar', 106, 100, '2026-03-20')];
  assert.deepEqual(pairs(match([R(106, 100, '2026-03-20')], two)).map(p => p[1]), ['mar']);
  assert.deepEqual(pairs(match([R(106, 100, '2026-03-20'), R(106, 100, '2026-01-28')], two)).map(p => p[1]).sort(), ['jan', 'mar']);
  const m = match([R(106, 100)], two);   // no date: which of the two it is cannot be told
  assert.equal(m.hits.length, 0); assert.equal(m.unsure.length, 1);
  const twice = match([R(101, 50, '2026-01-05'), R(101, 50, '2026-01-05')], [L('x', 101, 50, '2026-01-05')]);
  assert.equal(twice.hits.length, 1); assert.equal(twice.missing.length, 0); assert.equal(twice.extra.length, 1);
});

test('the bank account of the statement decides, and a printed month and day take the nearest year', () => {
  const two = [L('x', 7, 10, '2026-01-05', 'a'), L('y', 7, 10, '2026-01-05', 'b')];
  assert.deepEqual(pairs(match([R(7, 10, '2026-01-05', { acct: 'b' })], two)).map(p => p[1]), ['y']);
  const years = [L('old', 8, 10, '2025-12-30'), L('new', 8, 10, '2026-06-30')];
  assert.deepEqual(pairs(match([R(8, 10, '2026-12-30', { yg: true })], years)).map(p => p[1]), ['old']);
});

test('a different number is a different check, even for the same amount', () => {
  assert.equal(match([R(201, 40, '2026-01-05')], [L('x', 202, 40, '2026-01-05')]).hits.length, 0);
});

test('a bank\'s general wording for a check is nobody\'s name', () => {
  ['On-Us Check', 'Check', 'Paid check', 'Check paid', 'CHECK #1042', 'On Us Check'].forEach(p => assert.ok(C.isBankWording(p), p));
});
