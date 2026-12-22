// End-to-end test of entering a loan's payment list on the Import page (real Chromium; all data made up: "Sample Checking", "Sample Home Loan").
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/loan-e2e.mjs [screenshot-folder]
// Checks: dropping the file changes nothing; a new loan account with its opening balance; interest lines (source 'loan', fitid); the bank lines are pointed at the
// loan with the payee unchanged; the loan owes what the bank's list says; Undo puts everything back; the same file again offers nothing; next month's file picks the
// account by its balance; a payment missing from the bank is left out; a deleted interest line comes back; escrow; a CSV dropped in the AI Assistant; phone width.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'loan-e2e-')); fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const PW = 'correct horse battery';

const h = await start(); await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main');
{ const nv = await V.newVault(PW), user = { username: 'raj', name: 'Raj Trivedi', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  L.setPw(user, await V.authFor('raj', PW)); L.setRec(user, await V.recAuthFor('raj', nv.recovery)); L.saveUser(user); }

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1300, height: 1100 } });
const page = await ctx.newPage(); page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
await page.goto(h.url + '/books/login'); await page.fill('#user', 'raj'); await page.fill('#pw', PW); await page.click('#go');
await page.waitForURL(/books\/$/, { timeout: 20000 }); await page.waitForSelector('#main', { timeout: 20000 });
await page.waitForFunction(() => window.ledgerDeskApp && window.LedgerCsv && window.LedgerCsv.loanPlan, null, { timeout: 30000 });
ok(true, 'Ledger Desk is open and the loan planner is loaded');

// the books: one bank account with the loan payments as the bank shows them (uncategorized, payee as the bank wrote it)
await page.evaluate(() => {
  const S = window.ledgerDeskApp.S, uo = S.accounts.find(a => a.sys === 'uncatOut').id; S.accounts.push({ id: 'ckg', name: 'Sample Checking', type: 'asset', detail: 'bank', ofxId: '', sys: '' });
  const row = (id, d, a, payee) => S.txns.push({ id, seq: 1, date: d, payee, memo: '', amount: a, accountId: 'ckg', categoryId: uo, source: 'csv' });
  row('b0', '2024-12-20', 5000, 'Sample Deposit'); row('b1', '2025-01-06', -1000, 'SAMPLE BANK LOAN PMT'); row('b2', '2025-02-05', -1000, 'SAMPLE BANK LOAN PMT'); row('b3', '2025-03-07', -1000, 'SAMPLE BANK LOAN PMT');
});
const S = (fn, arg) => page.evaluate(fn, arg);
const snap = () => S(() => JSON.stringify([window.ledgerDeskApp.S.accounts, window.ledgerDeskApp.S.txns]));
const goImport = async () => { await page.evaluate(() => { window.ledgerDeskApp.viewState.import.pending = null; window.ledgerDeskApp.go('import'); }); await page.waitForSelector('#csvIn', { state: 'attached' }); };
const csv = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const load = async f => { await goImport(); await page.setInputFiles('#csvIn', f); await page.waitForSelector('.stmt', { timeout: 15000 }); };
const card = () => page.locator('.stmt').first();
const txt = async () => card().innerText();
const HEAD = 'Date,Description,Amount,Principal,Interest,Escrow,Late Charge,Balance\n';
const line = (d, paid, prin, int, bal, esc) => `${d},Payment,${paid},${prin},${int},${esc || 0},0,${bal}\n`;
const F1 = line('03/05/2025', 1000, 704.21, 295.79, 97893.69) + line('02/05/2025', 1000, 702.10, 297.90, 98597.90) + line('01/05/2025', 1000, 700.00, 300.00, 99300.00);
const F2 = line('04/05/2025', 1000, 706.34, 293.66, 97187.35) + F1;
const bankBal = () => S(() => window.ledgerDeskApp.S.txns.filter(t => t.accountId === 'ckg' && !t.ignored).reduce((a, t) => a + t.amount, 0));
const owedOn = id => S(id => { const A = window.ledgerDeskApp, S = A.S, d = window.LedgerCore.debits(S.txns.filter(t => !t.ignored))[id] || 0; return Math.round(-d * 100) / 100; }, id);
const loanId = () => S(() => { const a = window.ledgerDeskApp.S.accounts.find(x => x.name === 'Sample Home Loan'); return a ? a.id : ''; });
const loanLines = () => S(() => { const A = window.ledgerDeskApp.S, a = A.accounts.find(x => x.name === 'Sample Home Loan'); return a ? A.txns.filter(t => t.accountId === a.id).map(t => ({ d: t.date, a: t.amount, s: t.source, f: t.fitid || '', c: (A.accounts.find(x => x.id === t.categoryId) || {}).name, p: t.payee })) : []; });
const BANK0 = await bankBal();

// 1. dropping the file changes nothing; the plan is shown
const before = await snap();
await load(csv('Loan.csv', HEAD + F1));
let t = await txt();
ok(/Loan payment list \(not a statement\)/.test(t) && /Each payment in your bank account is pointed at the loan/.test(t), 'the loan card explains what it does');
ok(await snap() === before, 'dropping the file changes nothing in the books');
ok(await card().locator('[data-change=loanTarget]').inputValue() === '', 'no loan account is picked (there is none to prove it with)');
ok(/3 payments: 3 will be entered · 0 already entered · 0 not in your bank account yet/.test(t), 'the count line');
ok(await card().locator('[data-act=loanEnter]').isDisabled() && /Choose the loan account first/.test(await card().locator('[data-act=loanEnter]').innerText()), 'Enter is disabled: "Choose the loan account first"');
ok(await card().locator('[data-change=loanIntCat] option:checked').innerText() === 'Interest Paid', '"Interest goes to" is Interest Paid');
ok(await card().locator('tbody tr').count() === 3 && /Sample Checking · 01\/06\/2025 · SAMPLE BANK LOAN PMT/.test(await card().locator('tbody tr').first().innerText()) && /Will be entered: point the payment at the loan, add the interest line/.test(await card().locator('tbody tr').first().innerText()), 'each row names its bank line and what will happen');
// 2. a new loan account
await card().locator('[data-change=loanTarget]').selectOption('new'); await page.waitForTimeout(150);
await card().locator('[data-input=loanName]').fill('Sample Home Loan'); await page.waitForTimeout(100);
t = await txt();
ok(/Start the loan at \$100,000\.00 owed on 01\/04\/2025/.test(t) && await card().locator('[data-change=loanOpen]').isChecked(), 'the opening balance is offered (ticked)');
ok(/After this the loan will show \$97,893\.69 owed after the 03\/05\/2025 payment, the same as the bank's list/.test(t), 'the green check before anything is entered');
ok(/Enter 3 payments/.test(await card().locator('[data-act=loanEnter]').innerText()) && !(await card().locator('[data-act=loanEnter]').isDisabled()), 'the button says "Enter 3 payments"');
ok(await snap() === before, 'choosing a loan account still changes nothing');
await page.screenshot({ path: OUT + '/loan-plan.png', fullPage: true });
// a name that is already used or empty blocks Enter
await card().locator('[data-input=loanName]').fill('sample checking'); await page.waitForTimeout(100);
ok(await card().locator('[data-act=loanEnter]').isDisabled(), 'a name already used by another account blocks Enter');
await card().locator('[data-input=loanName]').fill('Sample Home Loan'); await page.waitForTimeout(100);
// 3. Enter
await card().locator('[data-act=loanEnter]').click(); await page.waitForTimeout(500);
const LID = await loanId();
ok(!!LID && await S(() => { const a = window.ledgerDeskApp.S.accounts.find(x => x.name === 'Sample Home Loan'); return a.type === 'liability' && a.detail === 'loan'; }), 'the loan account was made (liability, loan)');
let LL = await loanLines();
ok(LL.filter(x => x.s === 'opening').length === 1 && LL.find(x => x.s === 'opening').a === -100000 && LL.find(x => x.s === 'opening').d === '2025-01-04' && LL.find(x => x.s === 'opening').c === 'Opening Balance Equity', 'one opening line: $100,000.00 owed on 01/04/2025 against Opening Balance Equity');
const ints = LL.filter(x => x.s === 'loan');
ok(ints.length === 3 && JSON.stringify(ints.map(x => x.a)) === JSON.stringify([-300, -297.9, -295.79]) && ints.every(x => x.c === 'Interest Paid' && x.p === 'Loan interest'), 'three interest lines (source loan) with the file\'s amounts in Interest Paid');
ok(ints.map(x => x.f).join() === 'loan:2025-01-05:1000.00:300.00:1,loan:2025-02-05:1000.00:297.90:1,loan:2025-03-05:1000.00:295.79:1', 'each carries its fitid key');
const bl = await S(() => window.ledgerDeskApp.S.txns.filter(t => t.accountId === 'ckg' && t.amount === -1000).map(t => [t.categoryId, t.payee, t.date, t.amount]));
ok(bl.length === 3 && bl.every(x => x[0] === LID && x[1] === 'SAMPLE BANK LOAN PMT'), 'the three bank lines now point at the loan; payee, date and amount are as the bank wrote them');
ok(await owedOn(LID) === 97893.69, 'the loan owes $97,893.69, the same as the file');
ok(await bankBal() === BANK0, 'the bank balance did not change');
t = await txt();
ok(/3 payments entered/.test(t) && /✓/.test(t) && /\$97,893\.69/.test(t) && /same as the bank's list/.test(t), 'the done state says so, in green');
ok(await card().locator('[data-act=loanOpenAcct]').count() === 1 && await card().locator('[data-act=loanEnter]').count() === 0 && /Already entered/.test(await card().locator('tbody tr').first().innerText()), 'Open the loan account is offered; rows read "Already entered"');
await page.screenshot({ path: OUT + '/loan-done.png', fullPage: true });
const entered = await snap();
// 4. Undo
await page.locator('#toastAct').click(); await page.waitForTimeout(400);
ok(await snap() === before, 'Undo: the books are exactly as before (account removed, lines removed, bank lines back)');
ok(/Enter 3 payments/.test(await card().locator('[data-act=loanEnter]').innerText()), 'the card is back at the plan');
// 5. enter again, then the same file again: nothing to do
await card().locator('[data-change=loanTarget]').selectOption('new'); await card().locator('[data-input=loanName]').fill('Sample Home Loan'); await page.waitForTimeout(100);
await card().locator('[data-act=loanEnter]').click(); await page.waitForTimeout(500);
await load(csv('Loan.csv', HEAD + F1)); t = await txt(); const LID2 = await loanId();
ok(await card().locator('[data-change=loanTarget]').inputValue() === LID2 && /The file's balance agrees with Sample Home Loan, so it was picked\. Check that it is the right loan\./.test(t), 'the same file again: the loan is picked because its balance agrees');
ok(/0 will be entered · 3 already entered/.test(t) && /Nothing new to enter/.test(await card().locator('[data-act=loanEnter]').innerText()) && await card().locator('[data-act=loanEnter]').isDisabled(), 'everything is "Already entered"; nothing is offered');
ok(/✓ The loan shows \$97,893\.69 owed after the 03\/05\/2025 payment, the same as the bank's list/.test(t) && !/After this/.test(t), 'and the check agrees, worded for a loan that is already in ("The loan shows", not "After this")');
await card().locator('[data-act=csvLoanClose]').click(); await page.waitForTimeout(200);
ok(await S(() => window.ledgerDeskApp.S.txns.filter(t => t.source === 'loan').length) === 3, 'still exactly 3 interest lines');
// 6. next month's file: overlap plus one new payment (its bank line arrived)
await S(() => window.ledgerDeskApp.S.txns.push({ id: 'b4', seq: 1, date: '2025-04-07', payee: 'SAMPLE BANK LOAN PMT', memo: '', amount: -1000, accountId: 'ckg', categoryId: window.ledgerDeskApp.S.accounts.find(a => a.sys === 'uncatOut').id, source: 'csv' }));
await load(csv('Loan2.csv', HEAD + F2)); t = await txt();
ok(await card().locator('[data-change=loanTarget]').inputValue() === LID2, 'next month\'s file: the loan is picked by its balance');
ok(/4 payments: 1 will be entered · 3 already entered/.test(t) && /Enter 1 payment\b/.test(await card().locator('[data-act=loanEnter]').innerText()), '3 already entered, 1 new');
ok(await owedOn(LID2) === 97893.69, 'the loan owes $97,893.69 before');
await card().locator('[data-act=loanEnter]').click(); await page.waitForTimeout(500);
ok(await owedOn(LID2) === 97187.35 && /1 payment entered/.test(await txt()) && /\$97,187\.35/.test(await txt()), 'one more entered; the loan owes $97,187.35');
ok(await S(() => window.ledgerDeskApp.S.txns.filter(t => t.source === 'loan').length) === 4 && (await loanLines()).filter(x => x.s === 'opening').length === 1, '4 interest lines in all and still one opening line');
// 7. a payment that is not in the bank account yet is left out
await S(() => window.ledgerDeskApp.S.txns.push({ id: 'b6', seq: 1, date: '2025-06-05', payee: 'SAMPLE BANK LOAN PMT', memo: '', amount: -1000, accountId: 'ckg', categoryId: window.ledgerDeskApp.S.accounts.find(a => a.sys === 'uncatOut').id, source: 'csv' }));
const F3 = line('06/05/2025', 1000, 709.04, 290.96, 95769.83) + line('05/05/2025', 1000, 708.48, 291.52, 96478.87) + F2;
await load(csv('Loan3.csv', HEAD + F3)); t = await txt();
ok(/6 payments: 1 will be entered · 4 already entered · 1 not in your bank account yet/.test(t), 'the count line shows one payment not in the bank yet');
const may = card().locator('tbody tr', { hasText: '05/05/2025' });
ok(/Not in your bank account yet: left out/.test(await may.innerText()) && /not found/.test(await may.innerText()), 'the May payment says "not found" and "left out"');
ok(/After this the loan will show \$97,187\.35 owed after the 04\/05\/2025 payment/.test(t), 'the check stops before the missing payment');
await card().locator('[data-act=loanEnter]').click(); await page.waitForTimeout(500);
LL = await loanLines();
ok(LL.some(x => x.d === '2025-06-05' && x.s === 'loan') && !LL.some(x => x.d === '2025-05-05'), 'only June was entered; nothing at all for the missing May payment');
// 7b. the done card keeps an Undo button (the toast is gone after a few seconds)
await page.evaluate(() => { document.querySelector('#toast').hidden = true; });
ok(await card().locator('[data-act=loanUndo]').count() === 1, 'the done card has its own Undo button');
await card().locator('[data-act=loanUndo]').click(); await page.waitForTimeout(400);
LL = await loanLines();
ok(!LL.some(x => x.d === '2025-06-05') && await S(() => { const A = window.ledgerDeskApp; return A.isUncat(A.S.txns.find(t => t.id === 'b6')); }), 'Undo on the card takes the June entry back out and frees its bank line');
ok(/Enter 1 payment\b/.test(await card().locator('[data-act=loanEnter]').innerText()), 'and the card is back at the plan');
await card().locator('[data-act=loanEnter]').click(); await page.waitForTimeout(500);
LL = await loanLines(); ok(LL.filter(x => x.d === '2025-06-05' && x.s === 'loan').length === 1, 'entered again, once');
// 8. a deleted interest line comes back when the file is dropped again
const del = LL.find(x => x.d === '2025-03-05' && x.s === 'loan');
await S(() => { const A = window.ledgerDeskApp, t = A.S.txns.find(x => x.source === 'loan' && x.date === '2025-03-05'); A.deleteTxns([t.id]); });
ok((await loanLines()).filter(x => x.s === 'loan').length === 4, 'one interest line was deleted by hand');
await load(csv('Loan2.csv', HEAD + F2)); t = await txt();
ok(/1 will be entered/.test(t) && /Will be entered: add the interest line/.test(await card().locator('tbody tr', { hasText: '03/05/2025' }).innerText()), 'dropping the file again offers just the deleted interest line');
await card().locator('[data-act=loanEnter]').click(); await page.waitForTimeout(500);
LL = await loanLines(); ok(LL.filter(x => x.f === del.f).length === 1 && LL.filter(x => x.s === 'loan').length === 5, 'the interest line is back, once');
// 9. escrow is left out, in words
await load(csv('Escrow.csv', HEAD + line('05/05/2025', 1200, 708.48, 291.52, 96478.87, 200)));
t = await txt(); ok(/This list has escrow amounts\. Entering those is not built yet, so those payments are left out\./.test(t) && /Left out: escrow is not built yet/.test(t), 'escrow: the notice and the row say it is left out');
await card().locator('[data-change=loanTarget]').selectOption(LID2); await page.waitForTimeout(100);
ok(await card().locator('[data-act=loanEnter]').isDisabled(), 'and there is nothing to enter');
// 10. nothing in this company's bank accounts
await load(csv('Elsewhere.csv', HEAD + line('03/05/2019', 777, 500, 277, 50000)));
ok(/None of these payments are in this company's bank accounts\. Check that you are in the right company, or import the bank statement first\./.test(await txt()), 'a file with no payment in this company\'s bank accounts says so in red');
// 10b. a loan account that exists but has nothing in it yet: it is not picked by itself, and it gets the starting balance
await S(() => { const A = window.ledgerDeskApp, S = A.S, uo = S.accounts.find(a => a.sys === 'uncatOut').id; S.accounts.push({ id: 'ln2', name: 'Sample Second Loan', type: 'liability', detail: 'loan', sys: '' });
  S.txns.push({ id: 'b7', seq: 1, date: '2025-02-10', payee: 'SAMPLE BANK LOAN PMT', memo: '', amount: -500, accountId: 'ckg', categoryId: uo, source: 'csv' }, { id: 'b8', seq: 1, date: '2025-03-10', payee: 'SAMPLE BANK LOAN PMT', memo: '', amount: -500, accountId: 'ckg', categoryId: uo, source: 'csv' }); });
await load(csv('Second.csv', HEAD + line('03/10/2025', 500, 382.28, 117.72, 19237.72) + line('02/10/2025', 500, 380.00, 120.00, 19620.00)));
ok(await card().locator('[data-change=loanTarget]').inputValue() === '', 'an empty loan account is not picked by itself (it proves nothing)');
await card().locator('[data-change=loanTarget]').selectOption('ln2'); await page.waitForTimeout(150); t = await txt();
ok(/Start the loan at \$20,000\.00 owed on 02\/09\/2025/.test(t) && /Sample Second Loan has nothing in it yet/.test(t) && await card().locator('[data-change=loanOpen]').isChecked(), 'picked by hand: the starting balance is offered because the account is empty');
ok(/After this the loan will show \$19,237\.72 owed after the 03\/10\/2025 payment/.test(t), 'the check before entering');
await card().locator('[data-act=loanEnter]').click(); await page.waitForTimeout(500);
ok(await owedOn('ln2') === 19237.72 && await S(() => window.ledgerDeskApp.S.txns.filter(t => t.accountId === 'ln2' && t.source === 'opening').length) === 1 && /2 payments entered/.test(await txt()), 'entered: one starting line, and the loan owes $19,237.72');
ok(Math.abs(await owedOn(await loanId()) - 96478.31) < 0.005, 'the first loan was not touched (it still lacks only the May payment: $96,478.31)');
// 11. a CSV dropped in the AI Assistant chat lands on the Import page
await S(() => { window.ledgerDeskApp.viewState.ai.tab = 'chat'; window.ledgerDeskApp.go('ai'); }); await page.waitForTimeout(500);
const hasChat = await page.locator('#bkIn').count();
if (hasChat) {
  await page.setInputFiles('#bkIn', csv('Loan.csv', HEAD + F1)); await page.waitForSelector('.stmt', { timeout: 10000 });
  ok(await page.locator('.stmt').count() === 1 && /Loan payment list/.test(await txt()) && await page.evaluate(() => window.ledgerDeskApp.view) === 'import', 'a CSV dropped in the AI Assistant opens the Import page and is read there');
} else { ok(false, 'the AI Assistant chat has a file box (#bkIn)'); }
// 12. phone width
await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(250);
ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'phone width: nothing scrolls sideways');
await page.screenshot({ path: OUT + '/loan-phone.png', fullPage: true });

await browser.close(); h.close && h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
