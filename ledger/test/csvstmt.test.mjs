// Run:  node ledger/test/csvstmt.test.mjs
// Unit tests for CSV statements (ledger/app/csvstmt.js). All data is made up ("Sample Bank", "Hardware Store").
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
require('../app/csvstmt.js'); const X = globalThis.LedgerCsv;
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('  FAIL', m); } else console.log('  ok  ', m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : '  got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)));
const run = (text, opts) => { const o = X.open(text); const r = X.build(o.parts[0].rows, o.header, o.map, opts || {}); return Object.assign({ o }, r); };
const am = r => r.txns.map(t => t.amount);

// 1. bank, newest first, running balance
const L1 = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,01/15/2025,"HARDWARE STORE #12, MAIN ST",-40.25,DEBIT_CARD,1309.75,
CHECK,01/09/2025,CHECK 1001,-100.00,CHECK_PAID,1350.00,1001
CREDIT,01/06/2025,PAYROLL DEPOSIT,500.00,ACH_CREDIT,1450.00,
DEBIT,01/02/2025,Coffee Shop,-50.00,DEBIT_CARD,950.00,`.replace('1450.00,\nDEBIT', '1450.00,\nDEBIT');
// balances: begin 1000; 01/02 -50 => 950; 01/06 +500 => 1450; 01/09 -100 => 1350; 01/15 -40.25 => 1309.75
console.log('layout 1');
{ const r = run(L1, { kind: 'bank' });
  eq(r.o.map.date, 1, 'posting date preferred'); eq(r.o.map.payee, 2, 'description is the payee'); eq(r.o.map.type, 0, 'Details is the type'); eq(r.o.map.check, 6, 'check column'); eq(r.o.map.balance, 5, 'balance column');
  eq(am(r), [-50, 500, -100, -40.25], 'amounts, oldest first'); eq(r.txns.map(t => t.date), ['2025-01-02', '2025-01-06', '2025-01-09', '2025-01-15'], 'dates');
  eq(r.order, 'newest-first', 'order'); eq(r.check.state, 'pass', 'balance check passes'); eq([r.check.begin, r.check.end], [1000, 1309.75], 'begin and end');
  eq(r.txns[3].payee, 'HARDWARE STORE #12, MAIN ST', 'quoted comma kept'); eq(r.txns[2].checkNum, '1001', 'check number'); ok(r.how === 'balance', 'direction from balance'); ok(r.o.map.sure, 'sure'); }

// 2. card, charges minus
const L2 = `Transaction Date,Post Date,Description,Category,Type,Amount,Memo
01/03/2025,01/04/2025,Hardware Store,Home,Sale,-25.50,
01/05/2025,01/06/2025,PAYMENT THANK YOU,,Payment,100.00,autopay
01/07/2025,01/08/2025,Online Shop,Shopping,Sale,-10.00,Order 5
01/09/2025,01/10/2025,Online Shop,Shopping,Return,10.00,`;
console.log('layout 2');
{ const r = run(L2, { kind: 'credit' }); eq(r.o.map.date, 1, 'post date preferred'); eq(am(r), [-25.5, 100, -10, 10], 'charges stay minus'); eq(r.txns[1].memo, 'autopay', 'memo'); eq(r.check.state, 'none', 'no balance'); ok(/Type|type/.test(r.assumed) || r.how === 'type', 'decided by type'); }

// 3. card, charges plus -> flipped for a card
const L3 = `Date,Description,Card Member,Account #,Amount
01/03/2025,Hardware Store,A SAMPLE,-12345,25.50
01/05/2025,Fuel Stop,A SAMPLE,-12345,40.00
01/06/2025,PAYMENT,A SAMPLE,-12345,-100.00
01/08/2025,Cafe,A SAMPLE,-12345,5.00`;
console.log('layout 3');
{ const c = run(L3, { kind: 'credit' }); eq(am(c), [-25.5, -40, 100, -5], 'plus charges flipped to money out'); eq(c.last4, '2345', 'last4 from account column'); eq(c.how, 'plusCard', 'rule c');
  const b = run(L3, { kind: 'bank' }); eq(am(b), [25.5, 40, -100, 5], 'same file as a bank: not flipped'); eq(b.how, 'minus', 'rule d');
  const s = run(L3, { kind: 'credit', swap: true }); eq(am(s), [25.5, 40, -100, 5], 'swap flips the answer'); }

// 4. Status,Date,Description,Debit,Credit (credits negative in Credit column)
const L4 = `Status,Date,Description,Debit,Credit
Cleared,2025-01-03,Hardware Store,25.50,
Cleared,2025-01-05,PAYMENT THANKS,,-100.00
Pending,2025-01-06,Gas Pump,40.00,
Cleared,2025-01-07,Cafe,5.00,`;
console.log('layout 4');
{ const r = run(L4, { kind: 'credit' }); eq(am(r), [-25.5, 100, -5], 'debit out, credit in (absolute values)'); eq(r.pending, 1, 'pending counted'); eq(r.how, 'columns', 'no guessing'); eq(am(run(L4, { kind: 'credit', swap: true })), [25.5, -100, 5], 'swap works on columns'); }

// 5. Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
const L5 = `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2025-01-03,2025-01-04,1111,Hardware Store,Home,25.50,
2025-01-05,2025-01-06,1111,PAYMENT,Payment,,100.00`;
console.log('layout 5');
{ const r = run(L5, { kind: 'credit' }); eq(r.o.map.account, 2, 'Card No. is the account'); eq(r.o.map.date, 1, 'posted date'); eq(am(r), [-25.5, 100], 'amounts'); eq(r.last4, '1111', 'last4'); }

// 6. summary block above the header; Beginning balance row; Total row
const L6 = `Account Summary
Account Number: XXXXXX4321
Beginning Balance,1000.00
Ending Balance,1100.00

Date,Description,Amount,Running Bal.
01/01/2025,Beginning balance as of 01/01/2025,,1000.00
01/05/2025,Payroll,200.00,1200.00
01/08/2025,Hardware Store,-100.00,1100.00
Total,,100.00,`;
console.log('layout 6');
{ const r = run(L6, { kind: 'bank' }); eq(r.o.header.at, 4, 'header found below the preamble'); eq(am(r), [200, -100], 'amounts'); eq(r.last4, '4321', 'last4 from the preamble');
  eq(r.skipped.length, 2, 'beginning-balance row and Total skipped'); eq(r.skipped[0].line, 7, 'line number of the first skipped row'); eq([r.check.state, r.check.begin, r.check.end], ['pass', 1000, 1100], 'balance'); }

// 7. no header, five quoted columns
const L7 = `"01/03/2025","-25.50","*","","Hardware Store"
"01/05/2025","100.00","*","","Payroll"
"01/09/2025","-10.00","*","","Cafe"`;
console.log('layout 7');
{ const r = run(L7, { kind: 'bank' }); eq(r.o.header.at, -1, 'no header'); eq(r.o.map.sure, false, 'not sure'); eq([r.o.map.date, r.o.map.amount, r.o.map.payee], [0, 1, 4], 'columns by values'); eq(am(r), [-25.5, 100, -10], 'amounts'); eq(r.txns[0].payee, 'Hardware Store', 'payee'); }

// 8. Trans. Date,Post Date,Description,Amount,Category (card, charges PLUS, payments minus)
const L8 = `Trans. Date,Post Date,Description,Amount,Category
01/03/2025,01/04/2025,Hardware Store,25.50,Home
01/05/2025,01/06/2025,Fuel Stop,40.00,Auto
01/07/2025,01/08/2025,PAYMENT RECEIVED,-65.50,Payment
01/09/2025,01/10/2025,Cafe,8.00,Food`;
console.log('layout 8');
{ const r = run(L8, { kind: 'credit' }); eq(am(r), [-25.5, -40, 65.5, -8], 'charges money out, payment money in'); eq(r.o.map.date, 1, 'post date'); eq(r.txns[0].memo, 'Home', 'category as memo'); }

// 9. small bank: Account Number,Post Date,Check,Description,Debit,Credit,Status,Balance
const L9 = `Account Number,Post Date,Check,Description,Debit,Credit,Status,Balance
000099887766,01/02/2025,,Payroll,,500.00,Posted,1500.00
000099887766,01/03/2025,1042,,100.00,,Posted,1400.00
000099887766,01/04/2025,,Hardware Store,25.00,,Posted,1375.00
000099887766,01/05/2025,,Coffee,5.00,,Pending,`;
console.log('layout 9');
{ const r = run(L9, { kind: 'bank' }); eq(am(r), [500, -100, -25], 'amounts'); eq(r.pending, 1, 'one pending left out'); eq(r.txns[1].payee, 'CHECK 1042', 'empty payee becomes CHECK number'); eq(r.txns[1].checkNum, '1042', 'check number'); eq(r.last4, '7766', 'last4'); eq([r.check.state, r.check.begin, r.check.end], ['pass', 1000, 1375], 'balance'); }

// 10. semicolons
const L10 = `Date;Description;Withdrawals;Deposits;Balance
01/02/2025;Payroll;;500,00;1500.00`.replace('500,00', '500.00') + `
01/03/2025;Hardware Store;25.00;;1475.00`;
console.log('layout 10');
{ const r = run(L10, { kind: 'bank' }); eq(r.o.delimiter, ';', 'semicolon found'); eq(am(r), [500, -25], 'amounts'); eq(r.check.state, 'pass', 'balance passes'); }

// extras
console.log('extras');
{ const t = X.parseTable('\uFEFFDate,Note\r\n"a ""quoted"", thing","line one\nline two"\r\n="0012",x\r\n'); eq(t.rows[1], ['a "quoted", thing', 'line one\nline two'], 'quotes, "" and line break in a cell'); eq(t.rows[2][0], '0012', 'Excel ="0012"'); eq(t.rows[0][0], 'Date', 'BOM removed'); eq(t.delimiter, ',', 'comma'); eq(X.parseTable('a\tb\tc\n1\t2\t3').delimiter, '\t', 'tab'); eq(X.parseTable('a|b|c\n1|2|3').delimiter, '|', 'pipe'); }
{ const csv = 'Date,Description,Amount\r\n01/05/2025,Hardware Store,-20.00\r\n01/05/2025,Hardware Store,-20.00\r\n01/06/2025,Cafe,-3.00\r\nTotal,,-43.00\r\n';
  const a = run(csv, { kind: 'bank' }); eq(a.txns.map(t => t.fitid.slice(-2)), [':1', ':2', ':1'], 'identical rows get n = 1, 2');
  eq(a.skipped.length, 1, 'Total line skipped'); eq(a.txns[0].fitid, 'csv:2025-01-05:-20.00:HARDWARE STORE:1', 'fitid format');
  const b = run('Date,Description,Amount\n01/05/2025,Hardware Store,-20.00\n01/05/2025,Hardware Store,-20.00\n01/06/2025,Cafe,-3.00\n01/07/2025,New Thing,-1.00\n', { kind: 'bank' });
  eq(b.txns.slice(0, 3).map(t => t.fitid), a.txns.map(t => t.fitid), 'overlapping second file gives the same fitids'); }
{ const f = (s, o) => X.parseDate(s, o || 'MDY');
  eq([f('2025-01-05'), f('1/5/2025'), f('1/5/25'), f('1-5-2025'), f('05-Jan-2025'), f('Jan 5, 2025'), f('2025-01-05 13:45:10'), f('01/05/2025 1:45 PM')], Array(8).fill('2025-01-05'), 'date formats');
  eq([f('13/01/2025'), f('2/30/2025'), f('hello')], ['', '', ''], 'impossible dates are not dates'); eq(f('13/01/2025', 'DMY'), '2025-01-13', 'DMY');
  const m = X.parseMoney; eq([m('$1,234.50'), m('(45.00)'), m('45.00-'), m('-45.00'), m('45.00 CR'), m('45.00 DR'), m(''), m('abc'), m('$-5')], [1234.5, -45, -45, -45, 45, -45, null, null, -5], 'money formats');
  const d = run('Date,Description,Amount\n13/01/2025,A,-1.00\n02/01/2025,B,-2.00\n'); eq(d.txns.map(t => t.date), ['2025-01-02', '2025-01-13'], 'one DMY date makes the whole file DMY'); }
{ const csv = 'Date,Description,Account,Amount\n01/05/2025,A,1111,-1.00\n01/06/2025,B,2222,-2.00\n01/07/2025,C,1111,-3.00\nTotal,,,-6.00\n';
  const o = X.open(csv); eq(o.parts.map(p => p.value), ['1111', '2222'], 'split by account');
  const r = X.build(o.parts[0].rows, o.header, o.map, { kind: 'bank' }); eq([am(r), r.last4], [[-1, -3], '1111'], 'first account');
  const q = X.build(o.parts[1].rows, o.header, o.map, { kind: 'bank' }); eq([am(q), q.last4], [[-2], '2222'], 'second account');
  let msg = ''; try { X.open('Date,Description,Account,Amount\n01/05/2025,A,1111,-1.00\n01/06/2025,B,,-2.00\n'); } catch (e) { msg = e.message; } ok(/no account number/.test(msg), 'a dated row with no account number is refused'); }
{ let msg = ''; try { X.open('Name,City\nAnn,Paris\nBob,Rome\n'); } catch (e) { msg = e.message; } eq(msg, 'This file does not look like a bank or card download: no date and amount columns were found.', 'plain error'); }
{ const plus = 'Date,Description,Amount\n01/03/2025,A,10.00\n01/04/2025,B,20.00\n'; eq(am(run(plus, { kind: 'bank' })), [10, 20], 'plus-only as bank = money in'); eq(am(run(plus, { kind: 'credit' })), [-10, -20], 'plus-only as card = charges'); }
{ // a card whose balance goes negative when owing: balance rule must not turn charges into money in
  const csv = 'Date,Description,Amount,Balance\n01/03/2025,A,-10.00,-10.00\n01/04/2025,B,-20.00,-30.00\n01/05/2025,PAYMENT,30.00,0.00\n'; eq(am(run(csv, { kind: 'credit' })), [-10, -20, 30], 'card with negative balance: charges stay money out'); }
{ // card: balance = amount owed, amounts plus for charges
  const csv = 'Date,Description,Amount,Balance\n01/03/2025,A,10.00,10.00\n01/04/2025,B,20.00,30.00\n01/05/2025,PAYMENT,-30.00,0.00\n'; const r = run(csv, { kind: 'credit' }); eq(am(r), [-10, -20, 30], 'owed-balance card read from the balance'); eq(r.check.state, 'pass', 'passes'); }
{ const csv = 'Date,Description,Amount,Balance\n01/03/2025,A,-10.00,90.00\n01/04/2025,B,-20.00,70.00\n01/05/2025,C,5.00,99.00\n01/06/2025,D,5.00,104.00\n'; const r = run(csv, { kind: 'bank' }); eq(r.check.state, 'fail', 'balance break found'); ok(r.check.breaks.length >= 1 && r.check.breaks.includes(4), 'break line given'); }
{ const r = run('Date,Description,Amount\n01/03/2025,A,0.00\n01/04/2025,B,-1.00\n', {}); eq([r.zero, r.txns.length], [1, 1], 'zero rows counted'); }
{ eq([X.looksLikeCsv('a.csv', '', ''), X.looksLikeCsv('a.txt', 'text/plain', 'a,b\n1,2\n3,4\n'), X.looksLikeCsv('a.txt', 'text/plain', 'hello world'), X.looksLikeCsv('a.qbo', '', 'x')], [true, true, false, false], 'looksLikeCsv'); }
// amounts with no minus sign: the type column decides row by row
console.log('unsigned amounts');
{ const U1 = `Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance
1234,Payroll,01/02/2025,Credit,500.00,1500.00
1234,Hardware Store,01/05/2025,Debit,40.25,1459.75
1234,Cafe,01/09/2025,Debit,9.75,1450.00
1234,Refund Hardware Store,01/12/2025,Credit,20.00,1470.00`;
  const r = run(U1, { kind: 'bank' }); eq(am(r), [500, -40.25, -9.75, 20], 'Debit / Credit words give the sign of each row'); eq([r.check.state, r.check.begin, r.check.end, r.check.follows], ['pass', 1000, 1470, true], 'and the running balance agrees');
  eq(r.o.map.type, 3, 'Transaction Type is the type column'); eq(r.o.map.payee, 1, 'Transaction Description is the payee'); ok(/has a minus sign/.test(r.assumed), 'the notice says how it was decided');
  const U2 = `Posting Date,Transaction Date,Amount,Credit Debit Indicator,type,Description
01/02/2025,01/01/2025,500.00,Credit,ACH,Payroll
01/05/2025,01/04/2025,40.25,Debit,POS,Hardware Store
01/09/2025,01/08/2025,9.75,Debit,POS,Cafe`;
  const q = run(U2, { kind: 'bank' }); eq(q.o.map.type, 3, 'the indicator column wins over a plain "type" column'); eq(am(q), [500, -40.25, -9.75], 'indicator gives the sign, no balance needed'); eq(q.how, 'typeRow', 'decided row by row');
  eq(am(run(U2, { kind: 'credit' })), [500, -40.25, -9.75], 'the same on a card: Debit is a charge');
  eq(am(run(U2, { kind: 'bank', swap: true })), [-500, 40.25, 9.75], 'swap still turns everything round');
  const U3 = `Date,Transaction,Name,Memo,Amount
1/2/2025,CREDIT,PAYROLL,Download from the bank,500.00
1/5/2025,DEBIT,HARDWARE STORE,Download from the bank,-40.25`;
  const u = run(U3, { kind: 'bank' }); eq([u.o.map.type, u.o.map.payee, u.o.map.memo], [1, 2, 3], 'a "Transaction" column of DEBIT / CREDIT is the type and "Name" is the payee'); eq(am(u), [500, -40.25], 'signed amounts are left alone'); eq(u.txns[1].payee, 'HARDWARE STORE', 'payee from Name');
  const U4 = `Date,Type,Description,Amount
01/02/2025,Deposit,Payroll,500.00
01/05/2025,Withdrawal,Hardware Store,40.25
01/09/2025,Transfer,To savings,100.00`;
  const g = run(U4, { kind: 'bank' }); eq(am(g), [500, -40.25, 100], 'known words give the sign; a row with an unknown word keeps the file\'s sign');
  ok(g.warn.some(w => /does not say which way the money went for 1 row \(Transfer\)\. It is read as money in/.test(w)), 'and a red warning names the row type that could not be told');
  const U5 = 'Date,Description,Amount\n01/03/2025,A,10.00\n01/04/2025,B,20.00\n01/05/2025,C,30.00\n'; ok(/every row is read as money in/.test(run(U5, { kind: 'bank' }).assumed), 'all-plus bank file: the notice says every row is money in'); }

// a ledger or journal export is refused; a money app's export with account names is split per account
console.log('ledger exports and account names');
{ const J = `Date,Transaction Type,Num,Name,Memo/Description,Account,Debit,Credit
01/05/2025,Check,1001,Hardware Store,supplies,Sample Checking,,40.25
01/05/2025,Check,1001,Hardware Store,supplies,Office Supplies,40.25,
01/06/2025,Deposit,,Customer,sale,Sample Checking,500.00,
01/06/2025,Deposit,,Customer,sale,Sales,,500.00`;
  let msg = ''; try { X.open(J); } catch (e) { msg = e.message; } ok(/ledger or journal export/.test(msg) && /Restore from QuickBooks/.test(msg), 'a journal export (accounts by name, debit and credit) is refused with a pointer to Restore from QuickBooks');
  msg = ''; try { X.open('Date,Transaction Type,Num,Name,Memo/Description,Account,Split,Amount,Balance\n01/05/2025,Check,1001,Hardware Store,supplies,Sample Checking,Office Supplies,-40.25,959.75\n01/06/2025,Deposit,,Customer,sale,Sample Checking,Sales,500.00,1459.75\n'); } catch (e) { msg = e.message; } ok(/ledger or journal export/.test(msg), 'a transaction list with a Split column is refused too');
  const o9 = X.open('Account Number,Post Date,Check,Description,Debit,Credit\n000099887766,01/02/2025,,Payroll,,500.00\n000011112222,01/03/2025,,Store,25.00,\n'); eq(o9.parts.length, 2, 'two account NUMBERS with debit and credit columns are still a bank download');
  const MM = `Date,Description,Original Description,Amount,Transaction Type,Category,Account Name,Labels,Notes
1/05/2025,Hardware Store,HARDWARE STORE 12,40.25,debit,Home,Sample Checking,,
1/06/2025,Payroll,PAYROLL ACH,500.00,credit,Income,Sample Checking,,
1/07/2025,Cafe,CAFE 9,9.75,debit,Food,Sample Card,,
1/08/2025,Payment,PAYMENT THANK YOU,50.00,credit,Transfer,Sample Card,,`;
  const o = X.open(MM); eq(o.parts.map(p => p.value), ['Sample Checking', 'Sample Card'], 'a money app export is split by account name');
  eq(am(X.build(o.parts[0].rows, o.header, o.map, { kind: 'bank' })), [-40.25, 500], 'first account, signs from the debit / credit words');
  eq(am(X.build(o.parts[1].rows, o.header, o.map, { kind: 'credit' })), [-9.75, 50], 'second account'); eq(X.build(o.parts[1].rows, o.header, o.map, { kind: 'credit' }).last4, '', 'a name gives no last 4 digits'); }

// a loan's payment list (Principal and Interest columns) is never offered as a statement
console.log('loan payment list');
{ const LOAN = '﻿Date, Type, Description, Amount, Principal, Interest, Escrow, Late Charge, Balance, Note\r\n03-20-2025,"Payment","Payment",1000,400.5,599.5,0,0,98899,""\r\n02-18-2025,"Payment","Payment",1000,0,1000,0,0,99299.5,""\r\n01-20-2025,"Payment","Payment",1025,700.5,299.5,0,25,99299.5,""\r\n';
  const o = X.open(LOAN); ok(!!o.loan && o.parts.length === 0, 'Principal + Interest columns: a loan list, no statement parts');
  eq([o.loan.count, o.loan.from, o.loan.to], [3, '2025-01-20', '2025-03-20'], 'payments counted, oldest to newest');
  eq([o.loan.paid, o.loan.principal, o.loan.interest, o.loan.late, o.loan.escrow, o.loan.balance], [3025, 1101, 1899, 25, 0, 98899], 'paid, principal, interest, late charge, escrow and the last balance');
  eq(o.loan.payments.map(x => [x.date, x.paid, x.interest, x.principal, x.balance]), [['2025-01-20', 1025, 299.5, 700.5, 99299.5], ['2025-02-18', 1000, 1000, 0, 99299.5], ['2025-03-20', 1000, 599.5, 400.5, 98899]], 'each payment with its interest, oldest first');
  const neg = X.open('Payment Date,Payment Amount,Principal,Interest,Ending Balance\n1/5/2025,-500.00,-300.00,-200.00,9700.00\n2/5/2025,-500.00,-310.00,-190.00,9390.00\n').loan;
  eq([neg.paid, neg.principal, neg.interest, neg.balance], [1000, 610, 390, 9390], 'a file that shows every payment as a minus');
  const noAmt = X.open('Date,Principal,Interest,Balance\n01/05/2025,300.00,200.00,9700.00\n02/05/2025,310.00,190.00,9390.00\n').loan;
  eq([noAmt.paid, noAmt.principal, noAmt.interest], [1000, 610, 390], 'no payment column: paid = principal + interest');
  ok(X.open('Date,Description,Amount,Interest Rate\n01/02/2025,Deposit,5.00,1.5\n01/05/2025,Interest,0.10,1.5\n').loan === null, 'an Interest Rate column alone does not make a loan list');
  ok(X.open('Date,Description,Amount\n01/02/2025,LOAN PRINCIPAL AND INTEREST,-500.00\n01/05/2025,Cafe,-3.00\n').loan === null, 'the words in a description do not make a loan list'); }
// the opening balance is only trusted when the rows, as imported, move the file's own balance the right way
{ const csv = 'Date,Description,Amount,Balance\n01/02/2025,Payroll,500.00,1500.00\n01/05/2025,Store,-40.25,1459.75\n01/09/2025,Cafe,-9.75,1450.00\n';
  eq([run(csv, { kind: 'bank' }).check.follows, run(csv, { kind: 'bank', swap: true }).check.follows], [true, false], 'follows the balance; not after a swap');
  eq(run('Date,Description,Amount\n01/02/2025,A,-1.00\n01/03/2025,B,-2.00\n', { kind: 'bank' }).check.follows, null, 'no balance column: nothing to follow');
  const card = 'Date,Description,Amount,Balance\n01/03/2025,A,10.00,10.00\n01/04/2025,B,20.00,30.00\n01/05/2025,PAYMENT,-30.00,0.00\n'; eq(run(card, { kind: 'credit' }).check.follows, true, 'a card whose balance is the amount owed follows too'); }
console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
