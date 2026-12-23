// Credit card payments recognized by rules (ledger/app/cardpay.js). Made-up names and amounts only.
// Run: node --test ledger/test/cardpay.test.mjs   (GitHub runs it through cloud/test/ledger-cardpay.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
await import('../app/core.js'); await import('../app/merchants.js'); await import('../app/cardpay.js');
const C = globalThis.LedgerCore, CP = globalThis.LedgerCardPay;

function books(extra = []) {
  const a = (id, name, type, detail = 'other', sys = '') => ({ id, name, type, detail, sys });
  return {
    accounts: [a('chk', 'Business Checking', 'asset', 'bank'), a('sav', 'Second Checking', 'asset', 'bank'), a('amex', 'Amex Sample Card •1111', 'liability', 'credit'),
      a('chase', 'Chase Sample Card •2222', 'liability', 'credit'), a('loan', 'Truck Loan', 'liability', 'loan'), a('obe', 'Opening Balance Equity', 'equity', 'other', 'obe'),
      a('own', "Owner's Equity", 'equity'), a('draw', "Owner's Draw", 'equity'), a('dep', 'Bank Deposits (not income)', 'liability', 'other', 'deposits'),
      a('uin', 'Uncategorized Money In', 'equity', 'other', 'uncatIn'), a('uout', 'Uncategorized Expense', 'expense', 'other', 'uncatOut'),
      a('sales', 'Sales', 'income'), a('util', 'Utilities', 'expense'), ...extra],
    txns: [], rules: [], deleted: []
  };
}
let seq = 0;
function add(S, accountId, date, payee, amount, more = {}) {
  const t = { id: 't' + (++seq), date, payee, memo: '', amount, accountId, categoryId: amount < 0 ? 'uout' : accountId === 'chk' || accountId === 'sav' ? 'dep' : 'uin', source: 'qbo', ...more };
  S.txns.push(t); return t;
}
// the numbers that must be right: bank and card balances, income, expenses
function totals(S) {
  const d = C.debits(S.txns.filter(t => !t.ignored)), by = id => C.natural(S.accounts.find(x => x.id === id), d[id]);
  const sum = type => Math.round(S.accounts.filter(x => x.type === type).reduce((n, x) => n + by(x.id), 0) * 100) / 100;
  const assets = sum('asset'), owed = sum('liability'), equity = sum('equity'), income = sum('income'), expense = sum('expense');
  assert.ok(Math.abs(assets - owed - equity - income + expense) < 0.005, 'the balance sheet balances');
  return { chk: by('chk'), sav: by('sav'), amex: by('amex'), chase: by('chase'), income, expense };
}
// a card with a purchase (the real expense) and a payment on it
function amexBooks(payDate = '2026-03-10') {
  const S = books();
  add(S, 'chk', '2026-01-01', 'Opening balance', 5000, { categoryId: 'obe', source: 'opening' });
  add(S, 'amex', '2026-02-15', 'SAMPLE HARDWARE', -800, { categoryId: 'util' });
  const pay = add(S, 'amex', payDate, 'MOBILE PAYMENT THANK YOU', 500);
  return { S, pay };
}
const DONE = { chk: 4500, sav: 0, amex: 300, chase: 0, income: 0, expense: 800 };
const settled = S => { const n = JSON.stringify(S); const r = CP.run(S); assert.equal(JSON.stringify(S), n, 'running again changes nothing'); assert.equal(r.changed, false); };

test('what counts as a card payment', () => {
  const S = books(), card = S.accounts[2], bank = S.accounts[0];
  const on = (payee, amount = 100) => CP.isCardPay({ payee, amount }, card), from = (payee, amount = -100) => CP.isCardPay({ payee, amount }, bank);
  for (const p of ['MOBILE PAYMENT THANK YOU', 'ONLINE PAYMENT - THANK YOU', 'AUTOPAY PAYMENT RECEIVED', 'Payment Thank You-Web', 'DIRECTPAY FULL BALANCE']) assert.ok(on(p), p);
  for (const p of ['REFUND PAYMENT', 'STATEMENT CREDIT', 'CASHBACK REWARD', 'REWARDS PAYMENT', 'RETURNED PAYMENT', 'PAYMENT REVERSED', 'PAYMENT REVERSAL', 'LATE PAYMENT FEE CREDIT', 'SAMPLE STORE']) assert.ok(!on(p), p);
  assert.ok(!on('MOBILE PAYMENT THANK YOU', -100), 'money out on a card is never a payment');
  assert.ok(from('AMEX EPAYMENT ACH PMT') && from('CHASE CREDIT CRD AUTOPAY'));
  for (const p of ['AMEX EPAYMENT RETURNED', 'CAPITAL ONE AUTO LOAN PAYMENT', 'CHECK 1001']) assert.ok(!from(p), p);
  assert.ok(!from('AMEX EPAYMENT', 100), 'money back into the bank is not a payment');
});

test('the bank side is there: matched, in any open bank account, once', () => {
  const { S, pay } = amexBooks();
  const bank = add(S, 'sav', '2026-03-12', 'AMEX EPAYMENT ACH PMT', -500);
  const r = CP.run(S);
  assert.equal(r.matched, 1);
  assert.equal(bank.categoryId, 'amex'); assert.equal(bank.transferWith, pay.id); assert.equal(pay.matchOf, bank.id); assert.ok(pay.ignored);
  assert.match(bank.why, /Second Checking.*not income or an expense/);
  assert.equal(CP.paidFrom(bank, S), 'Second Checking');
  assert.deepEqual(totals(S), { ...DONE, chk: 5000, sav: -500 });
  assert.equal(CP.message(S), 'Matched 1 card payment with Second Checking');
  settled(S);
});

test('no bank side and nothing remembered: it asks, one group for the card', () => {
  const { S, pay } = amexBooks();
  const more = [add(S, 'amex', '2026-01-09', 'MOBILE PAYMENT THANK YOU', 100), add(S, 'amex', '2026-02-09', 'MOBILE PAYMENT THANK YOU', 200)];
  assert.equal(CP.run(S).changed, false);
  const g = CP.groups(S);
  assert.equal(g.length, 1); assert.equal(g[0].kind, 'bank'); assert.equal(g[0].ids.length, 3); assert.equal(g[0].total, 800);
  assert.equal(CP.waiting(pay, S), 'bank');
  const before = totals(S);
  assert.equal(before.income, 0); assert.equal(before.expense, 800, 'waiting on the card side is neither income nor expense');
  const r = CP.answer(S, g[0].ids, 'chk');
  assert.equal(r.n, 3);
  assert.equal(S.cardPayFrom.amex, 'chk');
  assert.deepEqual(totals(S), { ...before, chk: before.chk - 800, amex: before.amex }, 'the card was already down; the bank goes down once');
  assert.equal(CP.groups(S).length, 0); assert.ok(more.every(t => CP.paidFrom(t, S) === 'Business Checking'));
  settled(S);
});

for (const off of [-3, 0, 2, 5, 7, 11]) {
  test(`answered first, the bank statement arrives later with a date ${off} days off: matched, never counted twice`, () => {
    const { S, pay } = amexBooks();
    CP.answer(S, [pay.id], 'chk');
    assert.deepEqual(totals(S), DONE);
    const date = new Date(Date.UTC(2026, 2, 10 + off)).toISOString().slice(0, 10);
    add(S, 'chk', '2026-03-01', 'SAMPLE FEE', -0.01, { categoryId: 'util' }); add(S, 'chk', '2026-03-28', 'SAMPLE FEE', -0.01, { categoryId: 'util' });
    const bank = add(S, 'chk', date, 'AMEX EPAYMENT ACH PMT', -500);
    CP.run(S);
    assert.equal(bank.transferWith, pay.id); assert.ok(pay.ignored);
    assert.deepEqual(totals(S), { ...DONE, chk: 4499.98, expense: 800.02 });
    settled(S);
  });
}

test('the bank is remembered: filed while its statement is not in, then matched', () => {
  const { S, pay } = amexBooks(); S.cardPayFrom = { amex: 'chk' };
  const r = CP.run(S);
  assert.equal(r.filed, 1); assert.equal(pay.categoryId, 'chk'); assert.deepEqual(totals(S), DONE);
  assert.match(pay.why, /Paid from Business Checking/);
  assert.match(CP.message(S), /Filed 1 card payment as paid from Business Checking/);
  settled(S);
  const bank = add(S, 'chk', '2026-03-11', 'ONLINE PAYMENT', -500);
  assert.equal(CP.run(S).matched, 1); assert.equal(bank.categoryId, 'amex'); assert.deepEqual(totals(S), DONE);
});

test('remembered, but that statement covers the date and does not show it: ask', () => {
  const { S, pay } = amexBooks(); S.cardPayFrom = { amex: 'chk' };
  add(S, 'chk', '2026-03-05', 'SAMPLE FEE', -5, { categoryId: 'util' }); add(S, 'chk', '2026-03-20', 'SAMPLE FEE', -5, { categoryId: 'util' });
  const r = CP.run(S);
  assert.equal(r.filed, 0); assert.equal(pay.categoryId, 'uin'); assert.equal(CP.groups(S)[0].covered[0], 'chk');
});

test('assumed first, then the statement covers the date without it: taken back to a question', () => {
  const { S, pay } = amexBooks(); S.cardPayFrom = { amex: 'chk' };
  CP.run(S); assert.equal(pay.categoryId, 'chk');
  add(S, 'chk', '2026-03-05', 'SAMPLE FEE', -5, { categoryId: 'util' }); add(S, 'chk', '2026-03-20', 'SAMPLE FEE', -5, { categoryId: 'util' });
  assert.equal(CP.run(S).back, 1);
  assert.equal(pay.categoryId, 'uin'); assert.equal(CP.waiting(pay, S), 'bank'); assert.equal(CP.message(S), '');
  assert.equal(totals(S).chk, 4990);
  settled(S);
});

test('the bank line was filed as an expense, income or draw by mistake: moved out, only on the words and only one', () => {
  for (const cat of ['util', 'draw', 'sales']) {
    const { S } = amexBooks();
    const bank = add(S, 'chk', '2026-03-11', 'AMEX EPAYMENT', -500, { categoryId: cat });
    assert.equal(CP.run(S).matched, 1, cat);
    assert.equal(bank.categoryId, 'amex'); assert.match(bank.why, /It was under/);
    assert.deepEqual(totals(S), DONE);
  }
  let { S } = amexBooks();
  const plain = add(S, 'chk', '2026-03-11', 'SAMPLE SUPPLY CO', -500, { categoryId: 'util' });
  assert.equal(CP.run(S).matched, 0); assert.equal(plain.categoryId, 'util', 'words name no card: left alone');
  ({ S } = amexBooks());
  add(S, 'chk', '2026-03-11', 'AMEX EPAYMENT', -500, { categoryId: 'util' }); add(S, 'sav', '2026-03-09', 'AMEX EPAYMENT', -500, { categoryId: 'util' });
  assert.equal(CP.run(S).matched, 0, 'two candidates: ask');
});

test('several equally good candidates: ask, do not guess', () => {
  const { S, pay } = amexBooks(); S.cardPayFrom = { amex: 'chk' };
  add(S, 'chk', '2026-03-11', 'AMEX EPAYMENT', -500); add(S, 'sav', '2026-03-11', 'AMEX EPAYMENT', -500);
  const r = CP.run(S);
  assert.equal(r.matched, 0); assert.equal(pay.categoryId, 'uin'); assert.ok(r.hold.has(pay.id));
  CP.answer(S, [pay.id], 'sav');
  assert.equal(pay.matchOf && S.txns.find(t => t.id === pay.matchOf).accountId, 'sav', 'the answer decides');
});

test('the date window: 7 days, wider only for clearly worded lines with one candidate', () => {
  let { S } = amexBooks(); add(S, 'chk', '2026-03-20', 'CHECK 1001', -500);
  assert.equal(CP.run(S).matched, 0);
  ({ S } = amexBooks()); add(S, 'chk', '2026-03-20', 'AMEX EPAYMENT', -500);
  assert.equal(CP.run(S).matched, 1);
  ({ S } = amexBooks()); add(S, 'chk', '2026-03-20', 'AMEX EPAYMENT', -500); add(S, 'sav', '2026-03-19', 'AMEX EPAYMENT', -500);
  assert.equal(CP.run(S).matched, 0);
  ({ S } = amexBooks()); add(S, 'chk', '2026-03-24', 'AMEX EPAYMENT', -500);
  assert.equal(CP.run(S).matched, 0, '14 days is too far');
  ({ S } = amexBooks()); add(S, 'chk', '2026-03-11', 'CHASE CREDIT CRD AUTOPAY', -500);
  assert.equal(CP.run(S).matched, 0, 'a payment to another card company is not this one');
});

test('refunds, credits, rewards, returned payments and loans are not card payments', () => {
  const S = books(); S.cardPayFrom = { amex: 'chk' };
  for (const [p, n] of [['REFUND SAMPLE STORE', 50], ['STATEMENT CREDIT', 25], ['CASHBACK REWARDS', 10], ['RETURNED PAYMENT', -500], ['PAYMENT RETURNED', 500]]) add(S, 'amex', '2026-03-10', p, n, n < 0 ? {} : {});
  add(S, 'chk', '2026-03-10', 'CARD PAYMENT RETURNED', 500); add(S, 'chk', '2026-03-10', 'CAPITAL ONE AUTO LOAN PAYMENT', -300);
  const r = CP.run(S);
  assert.equal(r.changed, false); assert.equal(CP.groups(S).length, 0);
});

test('lines unmatched on purpose, personal card lines, and matches the person changed are left alone', () => {
  let { S, pay } = amexBooks(); S.cardPayFrom = { amex: 'chk' };
  const bank = add(S, 'chk', '2026-03-11', 'AMEX EPAYMENT', -500);
  CP.run(S);
  // what the app's Unmatch does
  delete bank.transferWith; bank.categoryId = 'uout'; delete pay.matchOf; pay.ignored = false; CP.leave(S, [bank.id, pay.id]);
  const n = JSON.stringify(S.txns); const r = CP.run(S);
  assert.equal(JSON.stringify(S.txns), n); assert.ok(r.hold.has(bank.id) && r.hold.has(pay.id));
  ({ S, pay } = amexBooks()); S.cardPayFrom = { amex: 'chk' };
  const mine = add(S, 'chk', '2026-03-11', 'AMEX EPAYMENT', -500, { categoryId: 'draw', personalCard: true });
  CP.run(S); assert.equal(mine.categoryId, 'draw');
  ({ S, pay } = amexBooks());
  const b2 = add(S, 'chk', '2026-03-11', 'AMEX EPAYMENT', -500); CP.run(S);
  delete b2.transferWith; b2.categoryId = 'util'; delete pay.matchOf; pay.ignored = false;   // the person picked a category instead
  CP.run(S); assert.equal(b2.categoryId, 'util');
});

test('an older match gets noted, so a later change by the person is respected', () => {
  const { S, pay } = amexBooks();
  const bank = add(S, 'chk', '2026-03-11', 'AMEX EPAYMENT', -500, { categoryId: 'amex', transferWith: pay.id });
  Object.assign(pay, { ignored: true, matchOf: bank.id });
  CP.run(S); assert.equal(bank.cardAuto.how, 'matched');
});

test('from the bank side: the only card of that company, else ask', () => {
  let S = books();
  const one = add(S, 'chk', '2026-03-10', 'AMEX EPAYMENT ACH PMT', -500);
  assert.equal(CP.run(S).filed, 1); assert.equal(one.categoryId, 'amex');
  assert.equal(totals(S).expense, 0); assert.equal(totals(S).chk, -500); assert.equal(totals(S).amex, -500);
  const card = add(S, 'amex', '2026-03-09', 'MOBILE PAYMENT THANK YOU', 500);
  assert.equal(CP.run(S).matched, 1); assert.ok(card.ignored); assert.equal(totals(S).chk, -500); assert.equal(totals(S).amex, -500);
  S = books([{ id: 'amex2', name: 'Amex Other Card •3333', type: 'liability', detail: 'credit', sys: '' }]);
  const two = add(S, 'chk', '2026-03-10', 'AMEX EPAYMENT ACH PMT', -500);
  assert.equal(CP.run(S).filed, 0); assert.equal(two.categoryId, 'uout'); assert.equal(CP.waiting(two, S), 'card');
  assert.equal(CP.groups(S)[0].kind, 'card');
  CP.answer(S, [two.id], 'amex2'); assert.equal(two.categoryId, 'amex2'); assert.equal(totals(S).expense, 0);
  settled(S);
});

test('from the bank side: the card statement covers the date without it: ask', () => {
  const S = books();
  add(S, 'amex', '2026-03-01', 'SAMPLE STORE', -5, { categoryId: 'util' }); add(S, 'amex', '2026-03-18', 'SAMPLE STORE', -5, { categoryId: 'util' });
  const t = add(S, 'chk', '2026-03-10', 'AMEX EPAYMENT', -500);
  assert.equal(CP.run(S).filed, 0); assert.equal(CP.waiting(t, S), 'card');
});

test("another company or own money: money put in, never income; remembered for the card", () => {
  const { S, pay } = amexBooks();
  assert.deepEqual(CP.ownerAccounts(S).map(a => a.id), ['own']);
  CP.answer(S, [pay.id], 'own');
  assert.deepEqual(totals(S), { ...DONE, chk: 5000 });
  assert.equal(S.cardPayFrom.amex, 'own');
  const next = add(S, 'amex', '2026-04-10', 'MOBILE PAYMENT THANK YOU', 100);
  CP.run(S); assert.equal(next.categoryId, 'own');
  assert.equal(totals(S).income, 0);
  // two likely accounts: the person is asked which
  const T = books([{ id: 'c1', name: 'Owner Contribution', type: 'equity', detail: 'other', sys: '' }, { id: 'c2', name: 'Partner Investment', type: 'equity', detail: 'other', sys: '' }]);
  assert.deepEqual(CP.ownerAccounts(T).map(a => a.id), ['c1', 'c2']);
});

test('Undo puts everything back exactly and does not do it again', () => {
  const { S, pay } = amexBooks(); S.cardPayFrom = { amex: 'chk' };
  add(S, 'amex', '2026-04-10', 'MOBILE PAYMENT THANK YOU', 70);
  add(S, 'chk', '2026-03-11', 'AMEX EPAYMENT', -500, { categoryId: 'util', why: 'Your rule: “sample”' });
  const before = JSON.stringify(S.txns), sums = totals(S);
  const r = CP.run(S); assert.equal(r.matched, 1); assert.equal(r.filed, 1);
  assert.equal(CP.undo(S), 3);
  assert.equal(JSON.stringify(S.txns), before); assert.deepEqual(totals(S), sums);
  CP.run(S); assert.equal(JSON.stringify(S.txns), before, 'not redone');
  CP.answer(S, [pay.id], 'chk'); assert.ok(pay.ignored, 'the person can still say so, and it is matched');
  assert.deepEqual(totals(S), { ...sums, expense: sums.expense - 500 });
});

test('Undo of an answer also forgets what it learned', () => {
  const { S, pay } = amexBooks(); const before = JSON.stringify(S.txns);
  CP.answer(S, [pay.id], 'chk'); CP.undo(S);
  assert.equal(JSON.stringify(S.txns), before); assert.equal(S.cardPayFrom.amex, undefined);
});

test('20,000 lines: quick, and the second run changes nothing', () => {
  const S = books(); S.cardPayFrom = { chase: 'sav' };
  for (let i = 0; i < 19000; i++) add(S, i % 2 ? 'chk' : 'amex', new Date(Date.UTC(2024, 0, 1 + (i % 700))).toISOString().slice(0, 10), 'SAMPLE STORE ' + (i % 50), -(1 + i % 997), { categoryId: 'util' });
  for (let i = 0; i < 250; i++) { const d = new Date(Date.UTC(2024, 0, 1 + i * 2)).toISOString().slice(0, 10); add(S, 'amex', d, 'MOBILE PAYMENT THANK YOU', 1000 + i); add(S, 'chk', d, 'AMEX EPAYMENT', -(1000 + i)); add(S, 'chase', d, 'PAYMENT THANK YOU', 3000 + i); }
  let at = performance.now(); const r = CP.run(S); const first = performance.now() - at;
  assert.equal(r.matched, 250);
  at = performance.now(); assert.equal(CP.run(S).changed, false); const second = performance.now() - at;
  assert.ok(first < 2000 && second < 1000, `first ${first.toFixed(0)}ms, again ${second.toFixed(0)}ms`);
  console.log(`# 20,000 lines: first run ${first.toFixed(0)}ms, again ${second.toFixed(0)}ms`);
});
