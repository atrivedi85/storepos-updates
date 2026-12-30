// End-to-end test of CSV statements on the Import page (real Chromium; all data made up: "Sample Bank", "Hardware Store").
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/csv-e2e.mjs [screenshot-folder]
// Checks: no account is ever pre-picked unless the file names it; rows and totals; import with source 'csv'; the same file again, an overlapping file,
// a .QBO of the same period (and the other way round), deleted rows not coming back; plus-charges on a card and the swap button; Change columns;
// a file that is not a statement; the phone width; a loan payment list (nothing changes until Enter); an account number that belongs to another company;
// the opening balance for a new account.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'csv-e2e-')); fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const PW = 'correct horse battery';

const h = await start(); await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main');
{ const nv = await V.newVault(PW), user = { username: 'raj', name: 'Raj Trivedi', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  L.setPw(user, await V.authFor('raj', PW)); L.setRec(user, await V.recAuthFor('raj', nv.recovery)); L.saveUser(user); }

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
const page = await ctx.newPage(); page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
await page.goto(h.url + '/books/login'); await page.fill('#user', 'raj'); await page.fill('#pw', PW); await page.click('#go');
await page.waitForURL(/books\/$/, { timeout: 20000 }); await page.waitForSelector('#main', { timeout: 20000 });
await page.waitForFunction(() => window.ledgerDeskApp && window.LedgerCsv, null, { timeout: 30000 });
ok(true, 'Ledger Desk is open and csvstmt.js is loaded');

await page.evaluate(() => { const S = window.ledgerDeskApp.S; [['ckg', 'Sample Checking', 'asset', 'bank'], ['ckg2', 'Sample Second Checking', 'asset', 'bank'], ['card', 'Sample Card', 'liability', 'credit'], ['sav', 'Sample Savings 7766', 'asset', 'bank']]
  .forEach(([id, name, type, detail]) => S.accounts.push({ id, name, type, detail, ofxId: '', sys: '' })); });
const goImport = async () => { await page.evaluate(() => { window.ledgerDeskApp.viewState.import.pending = null; window.ledgerDeskApp.go('import'); }); await page.waitForSelector('#csvIn', { state: 'attached' }); };
const csv = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const load = async f => { await goImport(); await page.setInputFiles('#csvIn', f); await page.waitForSelector('.stmt', { timeout: 15000 }); };
const card = () => page.locator('.stmt').first();
const pick = async id => { await card().locator('[data-change=impTarget]').selectOption(id); await page.waitForTimeout(150); };
const txt = async () => card().innerText();
const rowsOf = async acct => page.evaluate(a => window.ledgerDeskApp.S.txns.filter(t => t.accountId === a).map(t => ({ p: t.payee, a: t.amount, d: t.date, s: t.source })), acct);
const doImp = async () => { await card().locator('[data-act=doImport]').click(); await page.waitForTimeout(700); };

const A = `Date,Description,Amount,Balance
01/02/2025,Payroll,500.00,1500.00
01/05/2025,Hardware Store,-40.25,1459.75
01/09/2025,Cafe,-9.75,1450.00
01/12/2025,Hardware Store,-20.00,1430.00
`;
// 1. no account in the file: nothing is pre-picked, Import is disabled until one is chosen
await load(csv('sample.csv', A));
ok(await card().locator('[data-change=impTarget]').inputValue() === '', 'no account is pre-picked');
ok(/Choose the account first/.test(await txt()) && await card().locator('[data-act=doImport]').isDisabled(), 'Import is disabled and says "Choose the account first"');
ok(/^CSV file/.test((await card().locator('h2').innerText()).trim()), 'the title says "CSV file" before an account is chosen');
ok(/does not say which company or account/.test(await txt()), 'the notice about the company and account is shown');
await page.screenshot({ path: OUT + '/1-no-account.png', fullPage: true });
await pick('ckg');
let t = await txt();
ok(/Bank statement \(CSV\)/.test(t) && /\$70\.00 out/.test(t) && /\$500\.00 in/.test(t) && /4 transactions/.test(t), 'after choosing the account: 4 rows, $70.00 out, $500.00 in');
ok(/Checked against the running balance in the file: \$1,000\.00 to \$1,430\.00/.test(t), 'the running balance check is green');
ok(/Date = "Date"/.test(t) && /Amount = "Amount"/.test(t), '"Read as" names the columns');
await doImp();
let R = await rowsOf('ckg');
ok(R.length === 4 && R.every(x => x.s === 'csv') && R.find(x => x.p === 'Payroll').a === 500 && R.find(x => x.d === '2025-01-05').a === -40.25, 'imported 4 rows with source csv and the right signs');
ok(await page.evaluate(() => window.ledgerDeskApp.S.accounts.find(a => a.id === 'ckg').ofxId) === '', 'the account got no ofxId from a CSV');

// 2. the same file again
await load(csv('sample.csv', A)); await pick('ckg');
ok(/Nothing new to import/.test(await txt()) && /4 transactions were imported or deleted before/.test(await txt()), 'the same file again: Nothing new to import');
// 3. an overlapping file
await load(csv('sample2.csv', `Date,Description,Amount,Balance
01/09/2025,Cafe,-9.75,1450.00
01/12/2025,Hardware Store,-20.00,1430.00
01/15/2025,Fuel Stop,-30.00,1400.00
`)); await pick('ckg');
ok(/Import 1 transaction/.test(await txt()), 'an overlapping file: only the new row is offered');
await doImp(); R = await rowsOf('ckg'); ok(R.length === 5 && R.filter(x => x.p === 'Fuel Stop').length === 1, 'only Fuel Stop was added (5 rows in all)');

// 4. a .QBO of the same period into the same account: all skipped
const qbo = (rows, id) => `OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKACCTFROM><BANKID>1<ACCTID>${id}<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>` +
  rows.map((r, i) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>${r[0]}<TRNAMT>${r[2]}<FITID>Q${i}<NAME>${r[1]}</STMTTRN>`).join('') + `</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
const QROWS = [['20250103', 'PAYROLL', '500.00'], ['20250106', 'HARDWARE STORE', '-40.25'], ['20250110', 'CAFE', '-9.75'], ['20250113', 'HARDWARE STORE', '-20.00']];
await goImport(); await page.setInputFiles('#fileIn', { name: 'bank.qbo', mimeType: 'application/octet-stream', buffer: Buffer.from(qbo(QROWS, '99001234')) }); await page.waitForSelector('.stmt');
await pick('ckg');
ok(/Nothing new to import/.test(await txt()) && /4 transactions were imported/.test(await txt()), 'a .QBO of the same period into the same account: all 4 skipped');
// 5. the other way round: QBO first, then the CSV
await pick('ckg2'); await doImp();
R = await rowsOf('ckg2'); ok(R.length === 4 && R.every(x => x.s === 'qbo'), 'QBO imported into the second account');
await load(csv('sample.csv', A)); await pick('ckg2');
ok(/Nothing new to import/.test(await txt()), 'a CSV after the QBO: all skipped');

// 6. deleted CSV rows are not brought back
await page.evaluate(() => { const S = window.ledgerDeskApp.S, t = S.txns.find(x => x.accountId === 'ckg' && x.payee === 'Payroll'); window.ledgerDeskApp.deleteTxns([t.id]); });
await load(csv('sample.csv', A)); await pick('ckg');
ok(/Nothing new to import/.test(await txt()), 'a deleted CSV row is remembered and not imported again');

// 7. a card CSV with plus charges
const CARD = `Date,Description,Amount
01/03/2025,Hardware Store,25.50
01/05/2025,Fuel Stop,40.00
01/07/2025,PAYMENT RECEIVED,-65.50
01/09/2025,Cafe,8.00
`;
await load(csv('card.csv', CARD));
ok(await card().locator('[data-act=doImport]').isDisabled(), 'card file: Import disabled until an account is chosen');
await pick('card'); t = await txt();
ok(/Credit card statement \(CSV\)/.test(t) && /\$73\.50 out/.test(t) && /\$65\.50 in/.test(t), 'plus charges are shown as money out once the card account is chosen');
ok(/Most amounts in this file are plus/.test(t), 'the notice explains the decision');
await card().locator('[data-act=csvSwap]').click(); await page.waitForTimeout(150); t = await txt();
ok(/\$65\.50 out/.test(t) && /\$73\.50 in/.test(t), 'the swap button flips money in and money out');
await card().locator('[data-act=csvSwap]').click(); await page.waitForTimeout(150);
await pick('new'); ok(await card().locator('[data-change=csvKind]').count() === 1, 'a new account asks "Bank account / Credit card"');
await card().locator('[data-change=csvKind]').selectOption('bank'); await page.waitForTimeout(150);
ok(/\$25\.50 in/.test(await txt()) === false && /\$73\.50 in/.test(await txt()), 'the same file as a new BANK account reads plus as money in');
await card().locator('[data-change=csvKind]').selectOption('credit'); await page.waitForTimeout(150);
ok(/\$73\.50 out/.test(await txt()), 'as a new CREDIT CARD account the charges are money out again');
await pick('card'); await doImp(); R = await rowsOf('card');
ok(R.length === 4 && R.find(x => x.p === 'Fuel Stop').a === -40 && R.find(x => x.p === 'PAYMENT RECEIVED').a === 65.5, 'card import: charges minus, payment plus');

// 8. Change columns
await load(csv('cols.csv', `Date,Description,Amount,Other\n01/03/2025,A,-10.00,3.00\n01/04/2025,B,-20.00,4.00\n`)); await pick('ckg');
ok(/\$30\.00 out/.test(await txt()), 'columns: first reading');
await card().locator('[data-act=csvCols]').click();
ok(await card().locator('[data-change=csvCol]').count() === 7, 'Change columns shows one drop-down per role');
await card().locator('[data-change=csvCol][data-role=amount]').selectOption({ label: 'Other' }); await page.waitForTimeout(150);
t = await txt(); ok(/\$7\.00 in/.test(t) && /Amount = "Other"/.test(t), 'changing the Amount column re-reads the file');
// phone width
await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(200);
ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'phone width: nothing scrolls sideways');
await page.screenshot({ path: OUT + '/phone.png', fullPage: true }); await page.setViewportSize({ width: 1300, height: 1000 });

// 9. the file names the account: it is pre-picked
await load(csv('sav.csv', `Account Number,Post Date,Description,Debit,Credit\n000099887766,01/03/2025,Interest,,1.00\n000099887766,01/04/2025,Fee,2.00,\n`));
ok(await card().locator('[data-change=impTarget]').inputValue() === 'sav' && /Bank statement \(CSV\)/.test(await txt()), 'a CSV whose account number matches exactly one account: that account is pre-picked');
// two accounts match -> not picked
await page.evaluate(() => window.ledgerDeskApp.S.accounts.push({ id: 'sav2', name: 'Other Savings 7766', type: 'asset', detail: 'bank', ofxId: '', sys: '' }));
await load(csv('sav.csv', `Account Number,Post Date,Description,Debit,Credit\n000099887766,01/03/2025,Interest,,1.00\n`));
ok(await card().locator('[data-change=impTarget]').inputValue() === '', 'two accounts end the same: nothing is picked for the owner');

// 10. not a statement
await goImport(); await page.setInputFiles('#csvIn', csv('junk.csv', 'Name,City\nAnn,Paris\nBob,Rome\n')); await page.waitForTimeout(800);
ok(/does not look like a bank or card download/.test(await page.locator('body').innerText()) && await page.locator('.stmt').count() === 0, 'a non-statement CSV: the plain error and nothing pending');

// 10b. a ledger or journal export is refused in plain words
await goImport(); await page.setInputFiles('#csvIn', csv('journal.csv', `Date,Transaction Type,Num,Name,Memo/Description,Account,Debit,Credit\n01/05/2025,Check,1001,Hardware Store,supplies,Sample Checking,,40.25\n01/05/2025,Check,1001,Hardware Store,supplies,Office Supplies,40.25,\n`)); await page.waitForTimeout(800);
ok(/ledger or journal export/.test(await page.locator('body').innerText()) && await page.locator('.stmt').count() === 0, 'a journal export: refused, nothing pending');

// 10c. a payment that repeats every few days: the same-day row is matched first, so the new one is not mistaken for an old one
await page.evaluate(() => window.ledgerDeskApp.S.accounts.push({ id: 'rent', name: 'Sample Rent Checking', type: 'asset', detail: 'bank', ofxId: '', sys: '' }));
await goImport(); await page.setInputFiles('#fileIn', { name: 'rent.qbo', mimeType: 'application/octet-stream', buffer: Buffer.from(qbo([['20250101', 'STORAGE UNIT', '-75.00'], ['20250104', 'STORAGE UNIT', '-75.00']], '99005678')) }); await page.waitForSelector('.stmt');
await pick('rent'); await doImp();
await load(csv('rent.csv', `Date,Description,Amount\n01/04/2025,STORAGE UNIT,-75.00\n01/07/2025,STORAGE UNIT,-75.00\n`)); await pick('rent');
ok(/Import 1 transaction/.test(await txt()) && /1 transaction was imported or deleted before/.test(await txt()), 'a repeating $75.00: the Jan 4 row is matched to Jan 4, and Jan 7 is offered as new');
await doImp(); R = await rowsOf('rent'); ok(R.length === 3 && R.filter(x => x.d === '2025-01-07' && x.s === 'csv').length === 1, 'only the Jan 7 row was added');

// 11. a loan's payment list gets its own card; dropping it changes NOTHING until Enter is clicked (the entering itself is tested in loan-e2e.mjs)
const LOAN = `Date, Type, Description, Amount, Principal, Interest, Escrow, Late Charge, Balance, Note
03-20-2025,"Payment","Payment",1000,400.5,599.5,0,0,98899,""
02-18-2025,"Payment","Payment",1000,0,1000,0,0,99299.5,""
01-20-2025,"Payment","Payment",1000,700.5,299.5,0,0,99299.5,""
`;
const snapBooks = () => page.evaluate(() => JSON.stringify([window.ledgerDeskApp.S.accounts, window.ledgerDeskApp.S.txns, window.ledgerDeskApp.S.deleted]));
const nBefore = await snapBooks();
await load(csv('Transactions.csv', LOAN)); t = await txt();
ok(/Loan payment list \(not a statement\)/.test(t) && /It is not imported like a statement/.test(t) && /Nothing changes until you click/.test(t), 'a loan payment list gets its own card and says it is not a statement');
ok(/3 payments/.test(t) && /\$3,000\.00 paid/.test(t) && /interest \$1,899\.00/.test(t), 'the loan card adds up payments and interest');
ok(await card().locator('[data-act=doImport]').count() === 0 && await card().locator('[data-change=impTarget]').count() === 0 && await card().locator('[data-change=loanTarget]').count() === 1, 'the loan card has no statement Import button and no statement account picker, but a loan account picker');
ok(await card().locator('[data-act=loanEnter]').isDisabled() && /Choose the loan account first/.test(await card().locator('[data-act=loanEnter]').innerText()), 'Enter is disabled until a loan account is chosen');
ok(await card().locator('tbody tr').count() === 3 && /01\/20\/2025/.test(await card().locator('tbody tr').first().innerText()), 'each payment is listed with its interest, oldest first');
await card().locator('[data-change=loanTarget]').selectOption('new'); await page.waitForTimeout(150);
await page.screenshot({ path: OUT + '/loan.png', fullPage: true });
ok(await snapBooks() === nBefore, 'dropping the file and choosing a loan account changes NOTHING in the books');
await card().locator('[data-act=csvLoanClose]').click(); await page.waitForTimeout(200);
ok(await page.locator('.stmt').count() === 0 && await page.locator('#csvIn').count() === 1, 'Close takes the loan card away');
ok(await snapBooks() === nBefore, 'the books are unchanged by a loan payment list that was never entered');
// a loan list dropped together with a statement: the statement still works, and closing the loan card keeps it
await goImport(); await page.setInputFiles('#csvIn', [csv('Transactions.csv', LOAN), csv('sample3.csv', `Date,Description,Amount\n02/01/2025,Hardware Store,-11.00\n`)]); await page.waitForSelector('.stmt');
ok(await page.locator('.stmt').count() === 2, 'a loan list and a statement together: two cards');
await page.locator('[data-act=csvLoanClose]').click(); await page.waitForTimeout(200);
ok(await page.locator('.stmt').count() === 1 && /CSV file/.test(await txt()), 'closing the loan card keeps the statement card');

// 12. the file names an account this company does not have, and another company does
await page.evaluate(() => { const co = window.ledgerFile.companies, orig = co.list.bind(co); co.list = () => { const r = orig(); return { list: r.list.concat([{ file: 'other.ldb', name: 'Sample Other Co', plainName: 'Sample Other Co', ofxIds: ['000055509911'], role: 'owner' }]), current: r.current }; }; });
await load(csv('other.csv', `Account Number,Post Date,Description,Debit,Credit\n000055509911,01/03/2025,Interest,,1.00\n`)); t = await txt();
ok(/This may be Sample Other Co's file/.test(t) && await card().locator('[data-change=impTarget]').inputValue() === '', 'an account number that belongs to another company: a red warning, and nothing is picked');
await load(csv('sav.csv', `Account Number,Post Date,Description,Debit,Credit\n000099887766,01/03/2025,Interest,,1.00\n`));
ok(!/This may be/.test(await txt()), 'no warning when this company has an account ending the same');

// 13. the opening balance is offered for a new account only while the rows follow the file's balance
await page.evaluate(() => { const S = window.ledgerDeskApp.S; S.accounts = S.accounts.filter(a => a.id !== 'sav2'); });
await load(csv('sav.csv', `Account Number,Post Date,Description,Debit,Credit\n000099887766,01/03/2025,Interest,,1.00\n`)); t = await txt();
ok(/The file names an account ending 7766, so Sample Savings 7766 was picked/.test(t), 'a pre-picked account is explained');
await load(csv('new.csv', A)); await pick('new');
ok(await card().locator('[data-change=impOpen]').count() === 1 && await card().locator('[data-input=impBal]').inputValue() === '1430.00', 'a new account from a CSV with a running balance offers the opening balance');
await card().locator('[data-act=csvSwap]').click(); await page.waitForTimeout(150);
ok(await card().locator('[data-change=impOpen]').count() === 0, 'after a swap the opening balance is no longer offered');
await card().locator('[data-act=csvSwap]').click(); await page.waitForTimeout(150);
await card().locator('[data-input=impName]').fill('Sample New Checking'); await doImp();
R = await page.evaluate(() => { const S = window.ledgerDeskApp.S, a = S.accounts.find(x => x.name === 'Sample New Checking'); return a ? S.txns.filter(t => t.accountId === a.id).map(t => [t.source, t.amount, t.date]) : null; });
ok(R && R.length === 5 && R.filter(x => x[0] === 'opening').length === 1 && R.find(x => x[0] === 'opening')[1] === 1000 && Math.abs(R.reduce((a, x) => a + x[1], 0) - 1430) < 0.005, 'the new account gets an opening balance of $1,000.00 and ends at the file\'s $1,430.00');

await browser.close(); h.close && h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
