// Run:  node ledger/test/loanplan.test.mjs
// Unit tests for LedgerCsv.loanPlan (the plan for entering a loan's payment list). All data is made up ("Sample Checking", "Sample Bank").
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
require('../app/csvstmt.js'); const X = globalThis.LedgerCsv;
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('  FAIL', m); } else console.log('  ok  ', m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : '  got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)));
const r2 = n => Math.round(n * 100) / 100;

const ACC = { ck: 'asset', ck2: 'asset', ln: 'liability', ln2: 'liability', cc: 'liability', uo: 'equity', ui: 'equity', int: 'expense', office: 'expense', fees: 'expense' };
const NAMES = { ln: 'Sample Loan', int: 'Interest Paid', office: 'Office Supplies', ln2: 'Other Loan', cc: 'Sample Card', fees: 'Bank & Card Fees', uo: 'Uncategorized Money Out' };
const pay = (date, paid, interest, balance, extra) => Object.assign({ date, paid, interest, principal: r2(paid - interest - ((extra && extra.late) || 0)), escrow: 0, late: 0, balance }, extra || {});
const file = list => { const f = { payments: list }; return f; };
const P = [pay('2025-01-05', 1000, 300, 99300), pay('2025-02-05', 1000, 297.9, 98597.9), pay('2025-03-05', 1000, 295.79, 97893.69)];
// the bank's own line for a payment
let n = 0; const bk = (date, amt, cat, extra) => Object.assign({ id: 'b' + (++n), date, payee: 'SAMPLE BANK LOAN PMT', memo: '', amount: amt, accountId: 'ck', categoryId: cat === undefined ? 'uo' : cat, source: 'csv' }, extra || {});
const owed = (txns, id, to) => r2(-txns.filter(t => !t.ignored && (!to || t.date <= to)).reduce((a, t) => a + (t.accountId === id ? t.amount : 0) - (t.categoryId === id ? t.amount : 0), 0));
function books(txns, o) {
  o = o || {}; const loanId = o.loanId === undefined ? '' : o.loanId;
  const bank = txns.filter(t => ['ck', 'ck2'].includes(t.accountId)).map(t => t.date).sort();
  const op = txns.filter(t => t.source === 'opening').map(t => t.date).sort();
  const ls = loanId ? txns.filter(t => !t.ignored && (t.accountId === loanId || t.categoryId === loanId)).map(t => t.date).sort() : [];
  return { txns, bankIds: ['ck', 'ck2'], registerIds: ['ck', 'ck2', 'ln', 'ln2', 'cc'], uncatIds: ['uo', 'ui'], loanId, catName: id => NAMES[id] || id, balanceAt: d => owed(txns, loanId, d), booksStart: bank[0] || '', openingDate: op[0] || '', loanStart: ls[0] || '' };
}
const allBank = () => [bk('2025-01-06', -1000), bk('2025-02-05', -1000), bk('2025-03-07', -1000)];
// does what the plan says: enter it into a copy of the books the way the page does
function apply(plan, txns, loanId, intCat) {
  const out = txns.map(t => Object.assign({}, t));
  if (plan.opening) out.push({ id: 'o', date: plan.opening.date, amount: -plan.opening.amount, accountId: loanId, categoryId: 'obe', source: 'opening' });
  plan.rows.filter(r => r.state === 'enter').forEach(r => {
    if (r.payPart === 'point') out.find(t => t.id === r.bank.id).categoryId = loanId;
    if (r.intPart === 'add') out.push({ id: 'i' + r.key, date: r.date, amount: -r.interest, accountId: loanId, categoryId: intCat, fitid: r.key, source: 'loan' });
    if (r.latePart === 'add') out.push({ id: 'l' + r.key, date: r.date, amount: -r.late, accountId: loanId, categoryId: 'fees', fitid: r.key + ':late', source: 'loan' });
  });
  return out;
}

console.log('a new loan account: opening balance and a matching check');
{ const t = allBank(), snap = JSON.stringify(t), plan = X.loanPlan(file(P), books(t));
  eq(plan.counts, { enter: 3, done: 0, missing: 0, before: 0, unsupported: 0 }, 'three payments will be entered'); eq(plan.todo, 3, 'todo');
  eq(plan.opening, { amount: 100000, date: '2025-01-04' }, 'opening = balance after the first payment + what it paid down, the day before it');
  eq(plan.rows.map(r => r.bank.date), ['2025-01-06', '2025-02-05', '2025-03-07'], 'each payment found its bank line (a day or two late is fine)');
  eq(plan.rows.map(r => [r.payPart, r.intPart, r.latePart, r.state]), [['point', 'add', 'none', 'enter'], ['point', 'add', 'none', 'enter'], ['point', 'add', 'none', 'enter']], 'parts');
  eq(plan.rows[0].key, 'loan:2025-01-05:1000.00:300.00:1', 'the key'); eq(plan.rows[0].does, ['point the payment at the loan', 'add the interest line'], 'plain words of what happens'); eq(plan.rows[0].bank.was, 'uncat', 'the bank line was uncategorized');
  eq(plan.check, { at: '2025-03-05', book: 97893.69, bank: 97893.69, match: true }, 'the books would owe what the bank says');
  eq(JSON.stringify(t), snap, 'the books it was given are not changed');
  const after = apply(plan, t, 'ln', 'int'); eq(owed(after, 'ln'), 97893.69, 'entering it really gives the bank\'s balance');
  const again = X.loanPlan(file(P), books(after, { loanId: 'ln' }));
  eq(again.counts, { enter: 0, done: 3, missing: 0, before: 0, unsupported: 0 }, 'the same file again: everything is already entered'); eq(again.todo, 0, 'nothing to do'); eq(again.opening, null, 'no opening for an existing account');
  eq(again.check && again.check.match, true, 'and the check still agrees'); }

console.log('next month\'s file: overlap plus one new payment');
{ const t = allBank(), plan = X.loanPlan(file(P), books(t)), after = apply(plan, t, 'ln', 'int');
  const P2 = P.concat([pay('2025-04-05', 1000, 293.66, 97187.35)]), t2 = after.concat([bk('2025-04-05', -1000)]);
  const p2 = X.loanPlan(file(P2), books(t2, { loanId: 'ln' }));
  eq(p2.counts, { enter: 1, done: 3, missing: 0, before: 0, unsupported: 0 }, '3 already entered, 1 new'); eq(p2.rows[3].key, 'loan:2025-04-05:1000.00:293.66:1', 'new key');
  eq(p2.check, { at: '2025-04-05', book: 97187.35, bank: 97187.35, match: true }, 'check after the new one'); }

console.log('a payment missing from the bank in the middle');
{ const t = [bk('2025-01-06', -1000), bk('2025-03-07', -1000)], plan = X.loanPlan(file(P), books(t));
  eq(plan.counts.missing, 1, 'one is not in the bank'); eq(plan.rows[1].state, 'missing', 'the middle one'); eq(plan.rows[1].does, [], 'nothing is entered for it');
  eq(plan.counts.enter, 2, 'the others are entered');
  eq(plan.check, { at: '2025-01-05', book: 99300, bank: 99300, match: true }, 'the check stops before the missing one');
  eq(plan.opening.amount, 100000, 'opening still from the first entered');
  // the oldest is the missing one: the loan must start right before the first entered, so the missing one can never be counted twice
  const t2 = [bk('2025-02-05', -1000), bk('2025-03-07', -1000)], p2 = X.loanPlan(file(P), books(t2));
  eq(p2.rows[0].state, 'before', 'before the books start (more than 3 days)'); eq(p2.opening, { amount: 99300, date: '2025-02-04' }, 'opening from the first payment entered');
  const t3 = [bk('2025-02-05', -1000), bk('2025-03-07', -1000), bk('2024-12-01', -5, 'office')], p3 = X.loanPlan(file(P), books(t3));
  eq(p3.rows[0].state, 'missing', 'books start earlier: the first one is missing, not before'); eq(p3.opening.date, '2025-02-04', 'opening is the day before the first entered');
  const t4 = t3.concat([{ id: 'ob', date: '2024-12-01', amount: 10, accountId: 'ck', categoryId: 'obe', source: 'opening' }]), p4 = X.loanPlan(file(P), books(t4));
  eq(p4.opening.date, '2025-02-04', 'with a missing payment before it, the books\' opening date is not used');
  const t5 = [bk('2025-01-06', -1000), bk('2025-02-05', -1000), bk('2025-03-07', -1000), { id: 'ob', date: '2024-12-01', amount: 10, accountId: 'ck', categoryId: 'obe', source: 'opening' }], p5 = X.loanPlan(file(P), books(t5));
  eq(p5.opening.date, '2024-12-01', 'no missing payment: the books\' opening date is used'); }

console.log('payments before the books start');
{ const t = [bk('2025-02-05', -1000), bk('2025-03-07', -1000), bk('2025-02-01', -3, 'office')], plan = X.loanPlan(file(P), books(t));
  eq(plan.rows.map(r => r.state), ['before', 'enter', 'enter'], 'January is before the books start'); eq(plan.counts.before, 1, 'counted');
  eq(plan.check && plan.check.match, true, 'the check skips the left-out payment and still matches');
  const t2 = [bk('2025-01-02', -3, 'office'), bk('2025-01-06', -1000)], p2 = X.loanPlan(file(P), books(t2));
  eq(p2.rows.map(r => r.state), ['enter', 'missing', 'missing'], 'later ones are not in the bank yet'); }

console.log('entered by hand before this feature existed');
{ const t = allBank().concat([{ id: 'h1', date: '2025-01-05', amount: -300, accountId: 'ln', categoryId: 'int', source: 'manual' }]);
  t[0].categoryId = 'ln';
  const plan = X.loanPlan(file(P), books(t, { loanId: 'ln' }));
  eq(plan.rows[0].intPart, 'have', 'a hand-typed interest line on the same day with the same amount counts'); eq(plan.rows[0].state, 'done', 'so that payment is done');
  eq(plan.rows[1].intPart, 'add', 'the next one still needs its line');
  // a hand-typed line is used for one payment only
  const dup = [pay('2025-01-05', 1000, 300, 99300), pay('2025-01-05', 1000, 300, 98600)], t2 = [bk('2025-01-05', -1000, 'ln'), bk('2025-01-05', -1000, 'ln'), t[3]];
  const p2 = X.loanPlan(file(dup), books(t2, { loanId: 'ln' })); eq(p2.rows.map(r => r.intPart), ['have', 'add'], 'one hand-typed line covers one payment only'); eq(p2.rows.map(r => r.key.slice(-1)), ['1', '2'], 'same day, same amounts: keys 1 and 2'); }

console.log('a deleted interest line comes back; our own line is found by its key');
{ const t = allBank(); t.forEach(x => { x.categoryId = 'ln'; });
  const plan = X.loanPlan(file(P), books(t, { loanId: 'ln' })); eq(plan.rows.map(r => r.state), ['enter', 'enter', 'enter'], 'bank lines are already on the loan but the interest lines are gone: they are added again');
  eq(plan.rows.map(r => r.does), [['add the interest line'], ['add the interest line'], ['add the interest line']], 'only the interest lines'); }

console.log('a bank line under an expense category is moved; one pointing at another account is not taken');
{ const t = [bk('2025-01-06', -1000, 'office'), bk('2025-02-05', -1000, 'ln2'), bk('2025-03-07', -1000, 'cc')], plan = X.loanPlan(file(P), books(t));
  eq(plan.rows[0].bank.was, 'other', 'the expense line is a candidate'); eq(plan.rows[0].bank.catName, 'Office Supplies', 'its category is named'); eq(plan.rows[0].state, 'enter', 'it will be moved');
  eq(plan.rows.map(r => r.bank && r.bank.id), ['b' + (n - 2), null, null].map(x => x), 'a bank line already pointing at another loan or a card is never taken');
  eq(plan.rows[1].state, 'missing', 'so that payment is missing'); }

console.log('the same amount twice within 3 days: same-day first');
{ const two = [pay('2025-01-05', 1000, 300, 99300), pay('2025-01-07', 1000, 299, 98599)];
  const t = [bk('2025-01-07', -1000), bk('2025-01-05', -1000)], plan = X.loanPlan(file(two), books(t));
  eq(plan.rows.map(r => r.bank.date), ['2025-01-05', '2025-01-07'], 'each payment takes the bank line of its own day');
  const t2 = [bk('2025-01-06', -1000), bk('2025-01-08', -1000)], p2 = X.loanPlan(file(two), books(t2));
  eq(p2.rows.map(r => r.bank.date), ['2025-01-06', '2025-01-08'], 'otherwise the nearest day, one for one');
  const t3 = [bk('2025-01-06', -1000, 'office'), bk('2025-01-06', -1000, 'ln'), bk('2025-01-06', -1000)], p3 = X.loanPlan(file([two[0]]), books(t3, { loanId: 'ln' }));
  eq(p3.rows[0].bank.was, 'loan', 'on a tie the one already on the loan is preferred'); }

console.log('a late charge');
{ const late = [pay('2025-01-05', 1025, 300, 99300, { late: 25 })], t = [bk('2025-01-05', -1025)], plan = X.loanPlan(file(late), books(t));
  eq([plan.rows[0].principal, plan.rows[0].latePart], [700, 'add'], 'late charge to add'); eq(plan.rows[0].does, ['point the payment at the loan', 'add the interest line', 'add the late charge line'], 'words');
  eq(plan.check.match, true, 'the check counts the late charge'); eq(plan.opening.amount, 100000, 'opening from the file');
  const after = apply(plan, t, 'ln', 'int'), again = X.loanPlan(file(late), books(after, { loanId: 'ln' }));
  eq(again.rows[0].latePart, 'have', 'the late line is found by its key'); eq(again.counts.done, 1, 'done'); }

console.log('escrow, reversals, zero interest, no balance');
{ const esc = [pay('2025-01-05', 1200, 300, 99300, { escrow: 200, principal: 700 })], plan = X.loanPlan(file(esc), books([bk('2025-01-05', -1200)]));
  eq([plan.rows[0].state, plan.escrow, plan.counts.unsupported], ['unsupported', true, 1], 'escrow: left out'); eq(plan.rows[0].bank, null, 'and it takes no bank line'); eq([plan.opening, plan.check], [null, null], 'no opening, no check');
  const rev = [pay('2025-01-05', -500, 0, 99300, { principal: -500 })], p2 = X.loanPlan(file(rev), books([bk('2025-01-05', 500)])); eq(p2.rows[0].state, 'unsupported', 'a reversal is left out');
  const zero = [pay('2025-01-05', 500, 0, 99500)], p3 = X.loanPlan(file(zero), books([bk('2025-01-05', -500)])); eq([p3.rows[0].intPart, p3.rows[0].state, p3.rows[0].does], ['none', 'enter', ['point the payment at the loan']], 'interest 0: no interest line'); eq(p3.opening.amount, 100000, 'opening'); eq(p3.check.match, true, 'check');
  const nb = P.map(p => Object.assign({}, p, { balance: null })), p4 = X.loanPlan(file(nb), books(allBank()));
  eq([p4.opening, p4.check, p4.counts.enter], [null, null, 3], 'no balance column: no opening and no check, payments still entered');
  const mixed = [P[0], pay('2025-02-05', 1200, 297.9, 98597.9, { escrow: 200, principal: 702.1 }), P[2]], p5 = X.loanPlan(file(mixed), books(allBank()));
  eq(p5.check, { at: '2025-01-05', book: 99300, bank: 99300, match: true }, 'the check stops before an unsupported payment'); }

console.log('the payment is not in the bank but its interest is entered; a wrong balance is reported');
{ const t = [bk('2025-02-05', -1000, 'ln'), { id: 'i1', date: '2025-01-05', amount: -300, accountId: 'ln', categoryId: 'int', fitid: 'loan:2025-01-05:1000.00:300.00:1', source: 'loan' }, bk('2025-01-02', -1, 'office')];
  const plan = X.loanPlan(file(P.slice(0, 2)), books(t, { loanId: 'ln' }));
  eq([plan.rows[0].state, plan.rows[0].payMissing], ['done', true], 'interest there, payment missing: done, with the flag'); eq(plan.rows[0].does, [], 'nothing to do');
  const t2 = allBank(); const bad = X.loanPlan(file(P.map((p, i) => i === 2 ? Object.assign({}, p, { balance: p.balance + 10 }) : p)), books(t2));
  eq([bad.check.match, bad.check.book, bad.check.bank], [false, 97893.69, 97903.69], 'a balance that does not agree is reported, not hidden'); }

console.log('an existing loan account: a payment before it starts is left out; a start balance already has it');
{ const t = [bk('2025-02-06', -1000, 'ln'), bk('2025-01-06', -1000), { id: 'o', date: '2025-01-31', amount: -98597.9 - 0, accountId: 'ln', categoryId: 'obe', source: 'opening' }];
  t[0].categoryId = 'ln'; const plan = X.loanPlan(file(P), books(t, { loanId: 'ln' }));
  eq(plan.rows[0].state, 'before', 'January is before the loan starts: not counted twice'); eq(plan.rows[1].state, 'enter', 'February: its bank line is already on the loan, the interest line is new');
  eq(plan.opening, null, 'no opening for an existing account'); }

console.log('a real file through open()');
{ const o = X.open('Date,Description,Amount,Principal,Interest,Escrow,Late Charge,Balance\n03/05/2025,Pmt,1000,704.21,295.79,0,0,97893.69\n02/05/2025,Pmt,1000,702.10,297.90,0,0,98597.90\n01/05/2025,Pmt,1000,700.00,300.00,0,0,99300.00\n');
  const plan = X.loanPlan(o.loan, books(allBank())); eq([plan.counts.enter, plan.opening.amount, plan.check.match], [3, 100000, true], 'file to plan'); }

console.log('reviewer: a payment entered before is claimed by its own line first, even a day off');
{ // payment of 02/05 was entered earlier: its bank line (dated 02/06) points at the loan and its interest line exists. Another line of the same amount sits on 02/05 itself.
  const t = [{ id: 'op', date: '2025-01-04', payee: 'Opening balance', memo: '', amount: -100000, accountId: 'ln', categoryId: 'obe', source: 'opening' },
    bk('2025-01-05', -1000, 'ln'), { id: 'i1', date: '2025-01-05', payee: 'Loan interest', memo: '', amount: -300, accountId: 'ln', categoryId: 'int', fitid: 'loan:2025-01-05:1000.00:300.00:1', source: 'loan' },
    bk('2025-02-06', -1000, 'ln'), { id: 'i2', date: '2025-02-05', payee: 'Loan interest', memo: '', amount: -297.9, accountId: 'ln', categoryId: 'int', fitid: 'loan:2025-02-05:1000.00:297.90:1', source: 'loan' },
    bk('2025-02-05', -1000, 'office')];
  const snap = JSON.stringify(t), plan = X.loanPlan(file(P.slice(0, 2)), books(t, { loanId: 'ln' }));
  eq(plan.rows.map(r => [r.state, r.payPart, r.bank && r.bank.date]), [['done', 'have', '2025-01-05'], ['done', 'have', '2025-02-06']], 'both payments are already entered; the same-amount line under Office Supplies is left alone');
  eq([plan.todo, plan.check && plan.check.match, plan.check && plan.check.book], [0, true, 98597.9], 'nothing to enter and the balance agrees'); ok(JSON.stringify(t) === snap, 'the books were not touched'); }

console.log('reviewer: a loan account with nothing in it yet gets the starting balance');
{ const t = allBank(), plan = X.loanPlan(file(P), books(t, { loanId: 'ln' }));
  eq([plan.opening, plan.todo, plan.check && plan.check.match], [{ amount: 100000, date: '2025-01-04' }, 3, true], 'an empty existing account: starting balance the day before the first payment, and the check will match');
  const after = apply(plan, t, 'ln', 'int'), again = X.loanPlan(file(P), books(after, { loanId: 'ln' }));
  eq([owed(after, 'ln'), again.todo, again.opening, again.check && again.check.match], [97893.69, 0, null, true], 'entered: owes what the bank says; the same file again does nothing and offers no second starting balance'); }

console.log('reviewer: a payment that is left out before the first entered one keeps the loan start right before it');
{ const esc = [pay('2025-01-05', 1050, 300, 99300, { escrow: 50 }), P[1], P[2]];
  const t = [{ id: 'ob', date: '2024-12-31', payee: 'Opening balance', memo: '', amount: 500, accountId: 'ck', categoryId: 'obe', source: 'opening' }, bk('2025-01-05', -1050), bk('2025-02-05', -1000), bk('2025-03-05', -1000)];
  const plan = X.loanPlan(file(esc), books(t));
  eq([plan.rows.map(r => r.state), plan.opening], [['unsupported', 'enter', 'enter'], { amount: 99300, date: '2025-02-04' }], 'the escrow payment is left out, and the loan starts the day before the next one (not at the books\' opening date)');
  const after = apply(plan, t, 'ln', 'int'); eq(owed(after, 'ln'), 97893.69, 'after entering the other two the loan owes what the bank says');
  const again = X.loanPlan(file(esc), books(after, { loanId: 'ln' })); eq([again.rows[0].state, again.todo], ['before', 0], 'later the left-out payment counts as before the loan account starts'); }

console.log('reviewer: where the starting line is dated');
{ const withOpen = d => allBank().concat([{ id: 'ob', date: d, payee: 'Opening balance', memo: '', amount: 500, accountId: 'ck', categoryId: 'obe', source: 'opening' }]);
  eq(X.loanPlan(file(P), books(withOpen('2024-12-31'))).opening, { amount: 100000, date: '2024-12-31' }, 'books that began just before the first payment: the loan starts when the books start');
  eq(X.loanPlan(file(P), books(withOpen('2023-06-01'))).opening, { amount: 100000, date: '2025-01-04' }, 'books that began long before: the loan starts the day before its first payment, not years earlier');
  eq(X.loanPlan(file(P), books(allBank())).opening, { amount: 100000, date: '2025-01-04' }, 'no opening lines in the books at all: the day before the first payment'); }

console.log(fail ? fail + ' FAILED' : 'ALL OK'); process.exit(fail ? 1 : 0);
