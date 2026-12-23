// "Record the income for the year" from bank deposits: reading the words, sorting the deposits, never twice. Every name and figure is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../app/core.js'); await import('../app/yearincome-rules.js');
const Y = globalThis.LedgerYearIncome, C = globalThis.LedgerCore;
const TODAY = '2026-12-23';

test('the words: what records income, for which months, and what is left alone', () => {
  const p = q => { const u = Y.parse(q, TODAY); return u && u.kind === 'record' ? (u.period ? u.period.from + '..' + u.period.to : 'ask') : u ? u.kind : null; };
  for (const [q, want] of [['record the income for the whole year', '2026-01-01..2026-12-31'], ['record income for 2026', '2026-01-01..2026-12-31'], ["record this year's income", '2026-01-01..2026-12-31'],
    ['record income through november', '2026-01-01..2026-11-30'], ['record my income for october', '2026-10-01..2026-10-31'], ['put the deposits as income up to september', '2026-01-01..2026-09-30'],
    ['Can you please record the income for the year?', '2026-01-01..2026-12-31'], ['i will have to record the income for this year as well', '2026-01-01..2026-12-31'], ['record income for last month', '2026-11-01..2026-11-30'],
    ['record income from march to june', '2026-03-01..2026-06-30'], ['record the income for 2025', '2025-01-01..2025-12-31'], ['record income up to the end of last month', '2026-01-01..2026-11-30'],
    ['record income', 'ask'], ['record the income', 'ask'], ['record my deposits as income', 'ask']]) assert.equal(p(q), want, q);
  for (const q of ['how much income this year', 'what is my income for 2026', 'did we record the income for october', 'record income of $500 from a guest', 'record income from River Tours for the roof',
    'how do i record income', 'add sales', 'record a payment to the gas company', 'put the deposits under utilities', 'show me the deposits', 'is october done', 'undo', 'undo that']) assert.equal(p(q), null, q);
  assert.equal(Y.parse('undo the income for 2026', TODAY).period.from, '2026-01-01');
  assert.equal(Y.parse('undo the income', TODAY).period, null);
  assert.equal(Y.parse('take back the income for october', TODAY).period.to, '2026-10-31');
  assert.equal(Y.parse('record income through november', '2027-01-05').period.to, '2026-11-30');
  assert.deepEqual(Y.choices(TODAY, [2026, 2025]).map(c => c.period.label), ['Jan – Dec 2026', 'Jan – Nov 2026', 'November 2026', 'Jan – Dec 2025']);
  assert.equal(Y.choices('2027-01-10').map(c => c.period.label)[1], 'Jan – Dec 2026');
});

const acct = (id, name, type, detail, sys) => ({ id, name, type, detail: detail || 'other', sys: sys || '' });
const accounts = () => [acct('chk', 'Business Checking 1111', 'asset', 'bank'), acct('pay', 'Payroll Checking 2222', 'asset', 'bank'), acct('dep', 'Bank Deposits (not income)', 'liability', 'other', 'deposits'),
  acct('un', 'Uncategorized Expense', 'expense', 'other', 'uncatOut'), acct('sales', 'Sales', 'income'), acct('rooms', 'Room Sales', 'income')];
function books() {
  let n = 0;
  const b = { accounts: accounts(), txns: [], journals: [], storeOf: t => t.store || '' };
  b.add = (date, payee, amount, more) => { const t = Object.assign({ id: 't' + n++, date, payee, amount, accountId: 'chk', categoryId: 'dep', source: 'qbo', memo: '' }, more); b.txns.push(t); return t; };
  return b;
}
function year(b) {
  for (let m = 1; m <= 11; m++) {
    const d = x => '2026-' + String(m).padStart(2, '0') + '-' + x;
    b.add(d('03'), 'STRIPE TRANSFER ST-' + (1000 + m), 1000.10); b.add(d('04'), 'BOOKING.COM BV ' + m, 500.20);
    b.add(d('07'), 'ORIG CO NAME:RIVER TOURS CCD ID 99' + m, 300); b.add(d('09'), 'MOBILE DEPOSIT', 200);
  }
  return b;
}
const YEAR = Y.period(2026, 1, 12);
const run = (b, p, pick) => { const a = Y.analyse(b, p || YEAR, TODAY); return { a, c: Y.compute(a, pick) }; };
let runs = 0;
const record = (b, c) => { const r = 'r' + ++runs; c.entries.forEach((e, i) => b.txns.push(Object.assign({ id: r + '-' + i, source: 'income', accountId: 'dep' }, e, { yearInc: Object.assign({ run: r, at: runs }, e.yearInc) }))); return r; };
const balance = (b, id) => Math.round(C.natural(b.accounts.find(a => a.id === id), C.debits(b.txns)[id]) * 100);

test('sales are ticked, doubtful ones are not, and what is not income is never counted', () => {
  const b = year(books());
  b.add('2026-05-11', 'EFT Debit Reversal', 80); b.add('2026-05-12', 'RETURN CHECK', 90); b.add('2026-05-13', 'SUPPLY BARN REFUND', 25); b.add('2026-05-14', 'MICRO TEST', 0.32);
  b.add('2026-05-15', 'SBA LOAN ADVANCE', 9000); b.add('2026-05-16', 'ONLINE TRANSFER FROM CHK 2222', 700); b.add('2026-05-17', 'OWNER CONTRIBUTION', 4000);
  b.add('2026-05-18', 'DEPOSIT', 150); b.add('2026-05-19', 'BIG ONE TIME BUYER', 60000); b.add('2026-05-20', 'WIRE TRANSFER IN', 800); b.add('2026-05-21', 'CHECK DEPOSIT 5512', 640);
  const { a, c } = run(b);
  const where = k => a.rows.filter(r => r.section === k).map(r => r.label).sort();
  assert.deepEqual(where('sales'), ['Booking.com', 'RIVER TOURS', 'Stripe']);
  assert.deepEqual(where('unsure'), ['BIG ONE TIME BUYER', 'Check deposits', 'Mobile deposits', 'Transfers with no name', 'Unnamed deposits']);
  assert.equal(a.rows.filter(r => r.section === 'not').reduce((s, r) => s + r.lines.length, 0), 7);
  assert.equal(c.total, 11 * 180030);
  assert.equal(c.months.length, 11);
  assert.ok(c.total < balance(b, 'dep'), 'never the whole balance');
  assert.equal(c.entries.length, 33);
  const oct = c.entries.find(e => e.payee === 'Stripe deposits, October 2026');
  assert.equal(oct.date, '2026-10-31'); assert.equal(oct.amount, 1000.10); assert.equal(oct.categoryId, 'sales'); assert.equal(oct.memo, '1 deposit');
});

test('one month, through a month, and twice records nothing new; a later line is the only thing offered', () => {
  const b = year(books());
  assert.equal(run(b, Y.period(2026, 10, 10)).c.total, 180030);
  record(b, run(b, Y.period(2026, 1, 9)).c);
  assert.equal(run(b).c.total, 2 * 180030);
  record(b, run(b).c);
  assert.equal(run(b).c.total, 0); assert.equal(run(b, Y.period(2026, 10, 10)).c.total, 0);
  b.add('2026-11-28', 'STRIPE TRANSFER ST-LATE', 77.77);
  const again = run(b).c; assert.equal(again.total, 7777); assert.equal(again.entries.length, 1);
  assert.equal(balance(b, 'dep'), 11 * 20000 + 7777, 'only the mobile deposits and the new line are left');
});

test('the running month is dated at its last deposit', () => {
  const b = books(); b.add('2026-12-02', 'STRIPE', 10); b.add('2026-12-09', 'STRIPE', 20);
  assert.equal(run(b).c.entries[0].date, '2026-12-09');
});

test('a deleted entry frees its lines; lines brought in again under new ids stay covered', () => {
  const b = year(books()); record(b, run(b).c);
  const e = b.txns.find(t => t.yearInc && t.payee === 'Stripe deposits, March 2026');
  b.txns = b.txns.filter(t => t !== e);
  assert.equal(run(b).c.total, 100010);
  b.txns.push(e);
  b.txns.forEach(t => { if (/STRIPE/.test(t.payee) && t.source === 'qbo') t.id = 'new-' + t.id; });
  assert.equal(run(b).c.total, 0);
});

test('income recorded line by line (Do my books) is not counted again', () => {
  const b = year(books());
  const l = b.txns.find(t => t.payee.startsWith('STRIPE') && t.date === '2026-02-03');
  b.txns.push({ id: 's1', date: l.date, payee: l.payee, amount: l.amount, accountId: 'dep', categoryId: 'rooms', source: 'income' });
  const { a, c } = run(b);
  assert.equal(a.already.n, 1); assert.equal(a.hand.length, 0); assert.equal(c.total, 11 * 180030 - 100010);
  assert.equal(a.category, 'rooms', 'the category used before');
});

test('hand-typed income is taken off month by month, also a year-end lump, and only once', () => {
  const b = year(books());
  b.txns.push({ id: 'h1', date: '2026-03-31', payee: 'March rooms', amount: 900, accountId: 'dep', categoryId: 'rooms', source: 'income' });
  let { a, c } = run(b);
  assert.equal(a.hand.length, 1); assert.equal(c.total, 11 * 180030 - 90000); assert.equal(Object.fromEntries(c.months)['2026-03'], 90030);
  assert.equal(run(b, YEAR, { hand: { h1: false } }).c.total, Math.min(11 * 180030, a.allowed), 'unticked: not taken off, but never more than the account holds');
  b.txns.push({ id: 'h2', date: '2026-12-31', payee: 'Year end', amount: 5000, accountId: 'dep', categoryId: 'rooms', source: 'income' });
  c = run(b).c; assert.equal(c.total, 11 * 180030 - 590000);
  record(b, c);
  assert.equal(run(b).c.total, 0);
  b.add('2026-11-29', 'STRIPE', 45);
  assert.equal(run(b).c.total, 4500, 'what was typed by hand is not taken off a second time');
  assert.equal(run(b).a.hand.length, 0);
});

test('a month covered entirely by hand-typed income is not offered again', () => {
  const b = year(books());
  b.txns.push({ id: 'h1', date: '2026-01-31', payee: 'January', amount: 1800.30, accountId: 'dep', categoryId: 'rooms', source: 'income' });
  record(b, run(b).c);
  assert.equal(run(b).c.total, 0); assert.equal(run(b, Y.period(2026, 1, 1)).c.selected, 0);
  assert.equal(run(b).a.lost, 0);
  b.txns = b.txns.filter(t => t.id !== 'h1');
  assert.equal(run(b).a.lost, 180030, 'the typed entry was deleted afterwards: said on the card');
});

test('never more than the deposits account holds', () => {
  const b = year(books());
  b.add('2026-06-15', 'MOVED AWAY', -15000, { source: 'manual' });   // money out filed under deposits
  const { a, c } = run(b);
  assert.equal(c.total, a.allowed); assert.ok(c.trimmed > 0); assert.equal(c.total, balance(b, 'dep'));
});

test('income typed straight into the bank is not recorded again from the statement line', () => {
  const b = books(); b.add('2026-04-02', 'STRIPE', 400);
  b.txns.push({ id: 'd', date: '2026-04-01', payee: 'Cash sales', amount: 400, accountId: 'chk', categoryId: 'sales', source: 'income' });
  const { a, c } = run(b); assert.equal(c.total, 0); assert.match(a.rows[0].why, /already typed/);
});

test('stores are kept apart', () => {
  const b = books(); b.add('2026-04-02', 'STRIPE', 100, { store: 'east' }); b.add('2026-04-03', 'STRIPE', 200, { store: 'west' });
  const { a, c } = run(b);
  assert.equal(a.rows.length, 2);
  assert.deepEqual(c.entries.map(e => [e.store, e.amount]).sort(), [['east', 100], ['west', 200]]);
});

test('a nameless deposit is ticked only after it was recorded as income before; a much bigger one is asked', () => {
  const b = year(books());
  record(b, run(b, Y.period(2026, 1, 1), { on: { 'unsure|n:mobile|': true } }).c);
  let a = run(b).a; assert.equal(a.rows.find(r => r.label === 'Mobile deposits').section, 'sales');
  b.add('2026-11-30', 'MOBILE DEPOSIT', 25000);
  a = run(b).a; assert.equal(a.rows.find(r => r.label === 'Mobile deposits' && r.section === 'unsure').cents, 2500000);
});

test('what is still waiting, after recording, leaves out what is not income', () => {
  const b = year(books()); b.add('2026-05-11', 'EFT Debit Reversal', 80);
  assert.equal(Y.waiting(b), null);
  record(b, run(b).c);
  assert.equal(Y.waiting(b).cents, 11 * 20000); assert.equal(Y.waiting(b).ids.length, 11);
});

test('2,000 lines stay quick', () => {
  const b = books();
  for (let i = 0; i < 2000; i++) b.add('2026-' + String(1 + i % 11).padStart(2, '0') + '-' + String(1 + i % 28).padStart(2, '0'), ['STRIPE', 'EXPEDIA', 'MOBILE DEPOSIT', 'RIVER TOURS', 'ONLINE TRANSFER'][i % 5], 10 + i % 97);
  const t0 = Date.now(); const { c } = run(b); record(b, c); run(b); Y.waiting(b);
  assert.ok(Date.now() - t0 < 1500, Date.now() - t0 + ' ms');
});

test('month by month is the same request', () => {
  const Y = globalThis.LedgerYearIncome;
  for (const q of ['record income for each month this year', 'record the income by month for 2026', 'record this years income month by month']) assert.deepEqual(Y.parse(q, '2026-12-23'), { kind: 'record', period: Y.period(2026, 1, 12) }, q);
});
