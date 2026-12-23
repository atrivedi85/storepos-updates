// Money questions answered from the books by code (askbooks-rules.js). Every name and figure is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../app/core.js'); await import('../app/chatlist-rules.js'); await import('../app/askbooks-rules.js');
const A = globalThis.LedgerAskBooks, C = globalThis.LedgerCore, R = globalThis.LedgerChatRules;

const TODAY = '2026-12-23';
const acct = (id, name, type, detail, sys) => ({ id, name, type, detail: detail || 'other', sys: sys || '' });
const accounts = [acct('chk', 'Business Checking', 'asset', 'bank'), acct('pay', 'Maple Payroll Checking 2222', 'asset', 'bank'),
  acct('amex', 'Amex Gold 1001', 'liability', 'credit'), acct('citi', 'Citi Card 3003', 'liability', 'credit'),
  acct('dep', 'Bank Deposits (not income)', 'liability', 'other', 'deposits'), acct('un', 'Uncategorized Expense', 'expense', 'other', 'uncatOut'), acct('obe', 'Opening Balance Equity', 'equity', 'other', 'obe'),
  acct('util', 'Utilities', 'expense'), acct('ptax', 'Payroll Taxes', 'expense'), acct('payr', 'Payroll', 'expense'), acct('travel', 'Travel', 'expense'),
  acct('rep', 'Repairs & Maintenance', 'expense'), acct('sales', 'Sales', 'income'), acct('rooms', 'Room Sales', 'income'), acct('ins', 'Insurance', 'expense')];
let n = 0;
const t = (date, payee, amount, accountId, categoryId, more) => Object.assign({ id: 't' + n++, date, payee, amount, accountId, categoryId, source: 'qbo', memo: '' }, more);
const txns = [t('2026-01-01', 'Opening balance', 50000, 'chk', 'obe', { source: 'opening' }), t('2026-01-01', 'Opening balance', -900, 'citi', 'obe', { source: 'opening' })];
for (let m = 1; m <= 11; m++) {
  const d = x => '2026-' + String(m).padStart(2, '0') + '-' + x;
  txns.push(t(d('05'), 'DUKE ENERGY', -(400 + m), 'chk', 'util'), t(d('06'), 'SPECTRUM', -120, 'chk', 'util'),
    t(d('10'), 'CITI CARD ONLINE PAYMENT', -(1000 + m), 'chk', 'citi'), t(d('15'), 'GUSTO PAYROLL', -5000, 'pay', 'payr'),
    t(d('20'), 'DELTA AIR', -350, 'citi', 'travel'), t(d('22'), 'HOME DEPOT 0412', -(150 + m), 'amex', 'rep'),
    t(d('23'), 'RIVER GAS SERVICE', -20, 'chk', 'util'), t(d('24'), 'SHELL GAS', -30, 'amex', 'travel'),
    t(d('25'), 'Room sales', 30000 + m, 'dep', 'rooms', { source: 'income' }), t(d('25'), 'MOBILE DEPOSIT', 30000 + m, 'chk', 'dep'));
}
txns.push(t('2026-10-02', 'BEST BUY', -899, 'amex', 'travel'), t('2026-11-20', 'BLUE HERON LLC', -450, 'chk', 'un'), t('2026-11-21', 'BLUE HERON LLC', -450, 'chk', 'un'),
  t('2026-12-09', 'MOBILE DEPOSIT', 700, 'chk', 'dep'), t('2026-12-11', 'SALES TAX PAYMENT', -80, 'chk', 'un'));
const books = { accounts, txns, journals: [], isUncat: x => x.categoryId === 'un', isCardPay: x => /THANK YOU|PAYMENT/.test(x.payee) && ['amex', 'citi'].includes(x.accountId),
  dups: list => list.filter(a => a.payee === 'BLUE HERON LLC').length === 2 ? [{ t: list.find(a => a.date === '2026-11-21'), other: list.find(a => a.date === '2026-11-20') }] : [] };
const vocab = R.makeVocab(accounts, txns);
const ask = q => { const u = A.parse(q, vocab, TODAY); return u && A.answer(u, books, TODAY); };
// what the Profit & Loss and the account balances would show
const report = (id, from, to) => C.natural(accounts.find(a => a.id === id), C.debits(txns, { from, to })[id]);
const out = test_ => Math.round(txns.filter(test_).reduce((s, x) => s - x.amount * 100, 0)) / 100;

test('paid to and spent on: the number is the report\'s number', () => {
  assert.equal(ask('how much i paid to citi this year').total, out(x => x.categoryId === 'citi'));
  assert.equal(ask('how much did i pay duke energy').total, out(x => x.payee === 'DUKE ENERGY'));
  assert.match(ask('how much did i pay duke energy').say, /^You paid \$4,466\.00 to DUKE ENERGY, 01\/05\/2026 – 11\/05\/2026: 11 transactions\.$/);
  assert.equal(ask('how much we spend on payroll').total, report('payr'));
  assert.equal(ask('how much is utilities').total, report('util'));
  assert.equal(ask('how much was utilities in march').total, report('util', '2026-03-01', '2026-03-31'));
  assert.equal(ask('home depot how much').total, out(x => x.payee === 'HOME DEPOT 0412'));
  assert.equal(ask('how much did we pay home depot in march').total, 153);
  assert.equal(ask('what did we buy from home depot in march').total, 153);
  assert.equal(ask('how much did we pay to the citi card last month').total, 1011);
  assert.equal(ask('add up all the travel').total, report('travel'));
  assert.equal(ask('how much deposit in november').total, 30011);
});

test('last time, how many times, did we pay', () => {
  assert.match(ask('when did we last pay spectrum').say, /last payment to SPECTRUM was \$120\.00 on 11\/06\/2026 from Business Checking/);
  assert.match(ask('how many times we paid delta').say, /^You paid DELTA AIR 11 times, 01\/20\/2026 – 11\/20\/2026, \$3,850\.00 in all\.$/);
  const no = ask('did spectrum get paid this month');
  assert.match(no.say, /^I found no payment to SPECTRUM in the books in this month \(12\/01\/2026 – 12\/31\/2026\)\.|^I found no payment to SPECTRUM in the books this month \(12\/01\/2026 – 12\/31\/2026\)\./);
  assert.match(no.say, /last payment to SPECTRUM was \$120\.00 on 11\/06\/2026/);
  assert.match(ask('did we pay spectrum in november').say, /^Yes\./);
  assert.match(ask('did we pay rent').say, /found no payee, category or account called “rent”/);
});

test('a name that fits several things or nothing is asked about, never guessed', () => {
  const gas = ask('how much did we spend on gas');
  assert.deepEqual(gas.choices.map(c => c.label), ['RIVER GAS SERVICE', 'SHELL GAS', 'All of them']);
  assert.equal(gas.total, undefined);
  assert.equal(A.answer(A.parse('how much did we spend on gas', vocab, TODAY), books, TODAY, gas.choices[2].pick).total, 550);
  assert.deepEqual(ask('how much tax i paid').choices.map(c => c.label), ['Payroll Taxes', 'SALES TAX PAYMENT']);
  // a word inside one payee's name is not the whole of what was bought: "spend on energy" goes to the AI, "pay Duke Energy" does not
  assert.equal(ask('how much did we spend on energy'), null);
  assert.equal(ask('how much did we spend on spectrum').total, 1320);
  assert.match(ask('how much did we pay acme widgets').say, /found no payee, category or account called “acme widgets”/);
  assert.match(ask('how much i owe on discover').say, /found no card or loan called “discover”/);
  // for the AI, not for the books
  ['how much did i spend on flour', 'how much is a new roof', 'how much should i pay in estimated taxes', 'how much did we spend on things we could cut back on', 'how much was it last month', 'how much is that',
    'balance on the roof job', 'did the drywall work', 'was for plumbing', 'paid to Mike for AC repair', 'all of it is supplies', 'what was check 1042 for', 'total for home depot']
    .forEach(q => assert.equal(ask(q), null, q));
});

test('income, profit, owed and in the bank equal the reports', () => {
  const Y = ['2026-01-01', TODAY], inc = report('rooms', ...Y), exp = ['util', 'ptax', 'payr', 'travel', 'rep', 'ins', 'un'].reduce((s, id) => s + Math.round(report(id, ...Y) * 100), 0) / 100;
  for (const q of ['total sales this year', 'income this year', 'what is my income']) assert.equal(ask(q).total, inc, q);
  assert.match(ask('total sales this year').note, /bank deposits \(all dates\) is not recorded as income yet, so income and profit can be too low/);
  assert.equal(ask('whats my profit').total, Math.round((inc - exp) * 100) / 100);
  assert.match(ask('whats my profit').note, /no category yet; the Profit & Loss counts them as Uncategorized Expense/);
  assert.equal(ask('how much money i made this year').total, Math.round((inc - exp) * 100) / 100);
  assert.match(ask('whats my profit this month').say, /12\/01\/2026 – 12\/31\/2026/);
  assert.equal(ask('how much i owe on amex').total, C.natural(accounts[2], C.debits(txns, { to: TODAY }).amex));
  assert.equal(ask('balance of citi card').total, C.natural(accounts[3], C.debits(txns, { to: TODAY }).citi));
  assert.equal(ask('how much do we owe on all credit cards').items.length, 2);
  const bank = ask('what is in my bank now'), d = C.debits(txns, { to: TODAY });
  assert.equal(bank.total, Math.round((d.chk + d.pay) * 100) / 100);
});

test('which bank paid a card, double charges, what an amount was for, undo', () => {
  assert.match(ask('which bank paid the citi card').say, /^Citi Card 3003 was paid from Business Checking \(11 payments, \$11,066\.00\)/);
  assert.match(ask('any double charges').say, /^I found 1 possible double charge/);
  assert.equal(ask('any double charges').ids.length, 2);
  assert.match(ask('what was the 899 for').say, /^\$899\.00 on 10\/02\/2026 went to BEST BUY \(Amex Gold 1001\), filed under Travel\.$/);
  assert.match(ask('what was the 450 for').say, /There are 2 transactions/);
  for (const q of ['undo what you did', 'undo that', 'go back', 'undo', 'put it back']) assert.equal(A.parse(q, vocab, TODAY).kind, 'undo', q);
});

test('"all X is Y" and "why X is Y" need a payee in the books and a category', () => {
  const x = A.about(books, 'home depot', 'repairs');
  assert.equal(x.cat.id, 'rep'); assert.equal(x.lines.length, 11);
  assert.deepEqual(A.whyParts(books, 'best buy is travel'), { name: 'best buy', cat: 'travel' });
  assert.deepEqual(A.whyParts(books, 'is this in travel'), { name: 'this', cat: 'travel' });
  assert.equal(A.about(books, 'best buy', 'nonsense'), null);
});
