// A bank's general wording, and the real name after it in the memo (isBankWording, realPayee in ledger/app/core.js). Made-up names only.
// Run: node ledger/test/realpayee.test.mjs
await import('../app/core.js');
const C = globalThis.LedgerCore;
let fail = 0;
const ok = (c, m) => { console.log((c ? '  ok ' : '  FAIL ') + m); if (!c) fail++; };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : '  got ' + JSON.stringify(a) + ' wanted ' + JSON.stringify(b)));

console.log('bank wording');
eq(['On-Us Check', 'Miscellaneous Charge', 'POS Purchase', 'CHECK 1234', 'Online Transfer to CHK', 'Deposit', 'Payment Thank You-Mobile', '', '1234', 'A'].map(C.isBankWording), Array(10).fill(true), 'only banking words, or no words: not a payee');
eq(['Sample Store #9953', 'A SAMPLE', 'Loan payment (Sample Bank loan 123)', 'EFT Debit Reversal', 'Sample Insurance Group', "Sample's Food & Fuel"].map(C.isBankWording), Array(6).fill(false), 'one word that is not a banking word makes it a payee');

console.log('the real name from the memo');
const rp = (p, m) => C.realPayee(p, m);
eq(rp('On-Us Check', 'On-Us Check SAMPLE PAYROLL CO ABC5KY'), 'SAMPLE PAYROLL CO ABC5KY', 'the rest of the memo is the name');
eq(rp('ON-US CHECK', 'On-Us  Check   Sample Vendor'), 'Sample Vendor', 'upper and lower case and extra spaces do not matter');
eq(rp('Deposit', 'Deposit - SAMPLE CARD SETTLEMENT'), 'SAMPLE CARD SETTLEMENT', 'a dash between the two is dropped');
eq(rp('Deposit', 'Deposit: SAMPLE CARD SETTLEMENT'), 'SAMPLE CARD SETTLEMENT', 'so is a colon');
eq(rp('Miscellaneous Charge', 'Miscellaneous Charge RETURN ITEM FEE SAMPLE PAYROLL CO'), 'RETURN ITEM FEE SAMPLE PAYROLL CO', 'a fee keeps its own words in front');
eq(rp('On-Us Check', 'On-Us Check SAMPLE LODGING 4 WEK DRF DB 64881 - SAMPLE INN'), 'SAMPLE LODGING 4 WEK DRF DB 64881 - SAMPLE INN', 'numbers inside the name stay');
eq(rp('On-Us Check', 'On-Us Check CK # 1176'), '', 'a check number is still only the bank\'s wording');
eq(rp('On-Us Check', 'On-Us Check TRANSFER TO LOANS 1234567- 12345'), '', 'so is a transfer to a loan');
eq(rp('Miscellaneous Charge', 'Miscellaneous Charge PAID ITEM FEE -0001'), '', 'and a bare fee');
eq(rp('ACH Debit', 'SAMPLE INSURANCE PREM'), '', 'a memo that does not start with the name is not used');
eq(rp('Service Charge', 'Service Charge For questions please call 800-555-0100'), '', 'a notice from the bank is not a name');
eq(rp('Sample Store', 'Sample Store #12 TOWN ST'), '', 'a real payee is left alone');
eq(rp('Check', 'Checkers Sample Drive-In 55'), '', 'the name must end where a word ends');
eq([rp('Deposit', ''), rp('Deposit', 'Deposit'), rp('Deposit', 'Deposit  '), rp('', 'SAMPLE THING'), rp(null, null)], ['', '', '', '', ''], 'no memo, the same text, or no name: nothing');
eq(rp('Deposit', 'Deposit ' + 'SAMPLE '.repeat(40)).length, 120, 'a very long name is cut at 120 letters');
eq(rp('On-Us Check', 'On-Us Check #SAMPLE REF CO'), '#SAMPLE REF CO', 'a number sign right after the wording still counts as the end of it');

console.log(fail ? fail + ' FAILED' : 'ALL OK'); process.exit(fail ? 1 : 0);
