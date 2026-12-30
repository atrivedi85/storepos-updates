// "Same as before for this payee" (memorized() in ledger/app/app.js), in a real Chromium. All data is made up.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/categorize-e2e.mjs
// Checks: a bank's general wording ("On-Us Check", "Miscellaneous Charge", "CHECK 1001": every word is a banking word) is never
// remembered and never grouped as "similar", even after one such line was categorized; a payee whose lines went to three or more
// different categories is not remembered either; a real payee with one or two categories is still remembered (the newest wins).
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const PW = 'correct horse battery';

const h = await start(); await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main');
{ const nv = await V.newVault(PW), user = { username: 'raj', name: 'Raj Trivedi', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  L.setPw(user, await V.authFor('raj', PW)); L.setRec(user, await V.recAuthFor('raj', nv.recovery)); L.saveUser(user); }

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
await page.goto(h.url + '/books/login'); await page.fill('#user', 'raj'); await page.fill('#pw', PW); await page.click('#go');
await page.waitForURL(/books\/$/, { timeout: 20000 }); await page.waitForSelector('#main', { timeout: 20000 });
await page.waitForFunction(() => window.ledgerDeskApp, null, { timeout: 30000 });

// a checking account; lines the bank calls "On-Us Check" that went to three categories; a payee with two; a payee with one
const r = await page.evaluate(() => {
  const A = window.ledgerDeskApp, S = A.S, cat = n => S.accounts.find(a => a.name === n).id, un = A.sysAcc('uncatOut').id;
  S.accounts.push({ id: 'ckg', name: 'Sample Checking', type: 'asset', detail: 'bank', ofxId: '99001234', sys: '' });
  let n = 0; const add = (payee, memo, c) => S.txns.push({ id: 't' + (++n), seq: n, date: '2025-01-' + String(n).padStart(2, '0'), payee, memo, amount: -10 - n, accountId: 'ckg', categoryId: c, source: 'qbo', fitid: 'F' + n });
  add('On-Us Check', 'On-Us Check ZQX 1', cat('Insurance')); add('On-Us Check', 'On-Us Check ZQX 2', cat('Travel')); add('On-Us Check', 'On-Us Check ZQX 3', cat('Shopping'));
  add('On-Us Check', 'On-Us Check ZQX 8', un); add('On-Us Check', 'On-Us Check ZQX 9', un);
  add('Sample Vendor Co', '', cat('Utilities')); add('Sample Vendor Co', '', cat('Office Supplies')); add('Sample Vendor Co', '', un);
  add('Steady Supplier', '', cat('Insurance')); add('Steady Supplier', '', cat('Insurance')); add('Steady Supplier', '', un);
  // one categorized line each of two more general wordings, and a real payee that went to three categories
  add('Miscellaneous Charge', 'Miscellaneous Charge ZQX A', cat('Insurance')); add('Miscellaneous Charge', 'Miscellaneous Charge ZQX B', un);
  add('CHECK 1001', '', cat('Contractors')); add('CHECK 1002', '', un);
  add('Mixed Goods Mart', '', cat('Groceries')); add('Mixed Goods Mart', '', cat('Shopping')); add('Mixed Goods Mart', '', cat('Office Supplies')); add('Mixed Goods Mart', '', un);
  const memo = A.memorized(), name = id => (A.acc(id) || {}).name;
  const before = { onUs: name(memo['on us']), vendor: name(memo['sample vendor']), steady: name(memo['steady supplier']), misc: name(memo['miscellaneous charge']), check: name(memo['check']), mixed: name(memo['mixed goods']) };
  const groupsBefore = A.similarGroups(S.txns.filter(t => A.isUncat(t))).map(g => g.ts.map(t => t.payee).join('+'));
  const changed = A.smartCategorizeExisting();
  const of = id => { const t = S.txns.find(x => x.id === id); return [name(t.categoryId), t.why || '']; };
  return { before, changed, groupsBefore, onUs: [of('t4'), of('t5')], vendor: of('t8'), steady: of('t11'), misc: of('t13'), check: of('t15'), mixed: of('t19') };
});
ok(r.before.misc === undefined && r.before.check === undefined, 'general wording with only one categorized line ("Miscellaneous Charge", "CHECK 1001") is not remembered either');
ok(r.before.mixed === undefined, 'a real payee that went to three categories is not remembered');
ok(r.misc[0] === 'Uncategorized Expense' && r.check[0] === 'Uncategorized Expense' && r.mixed[0] === 'Uncategorized Expense', 'Auto-categorize leaves those lines uncategorized');
ok(r.groupsBefore.filter(g => /On-Us Check/.test(g)).length === 2 && !r.groupsBefore.some(g => /On-Us Check\+On-Us Check/.test(g)), 'two "On-Us Check" lines are never shown as one group of similar lines');
ok(r.groupsBefore.length === 7, 'every uncategorized line here is its own group (7 groups)');
ok(r.before.onUs === undefined, 'a payee that went to three categories is not remembered');
ok(r.before.vendor === 'Office Supplies', 'a payee with two categories is remembered: the newest one wins');
ok(r.before.steady === 'Insurance', 'a payee with one category is remembered');
ok(r.onUs.every(x => x[0] === 'Uncategorized Expense'), 'Auto-categorize leaves the "On-Us Check" lines uncategorized');
// The owner's rule since Dec 22 2026: a payee filed two ways is asked about, not guessed (dobooks-rules.js, loaded before app.js).
ok(r.steady[0] === 'Insurance' && /Same as before|before/.test(r.steady[1]) && r.vendor[0] === 'Uncategorized Expense' && r.changed === 1, 'Auto-categorize fills in the payee that always went to one category, and leaves the one filed two ways to be asked about');

// the same through an import: a new "On-Us Check" line stays uncategorized, a new "Steady Supplier" line is filled in
const qbo = rows => `OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKACCTFROM><BANKID>1<ACCTID>99001234<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>` +
  rows.map((x, i) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>${x[0]}<TRNAMT>${x[2]}<FITID>N${i}<NAME>${x[1]}<MEMO>${x[3]}</STMTTRN>`).join('') + `</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
await page.evaluate(() => window.ledgerDeskApp.go('import')); await page.waitForSelector('#fileIn', { state: 'attached' });
await page.setInputFiles('#fileIn', { name: 'bank.qbo', mimeType: 'application/octet-stream', buffer: Buffer.from(qbo([['20250201', 'On-Us Check', '-77.00', 'On-Us Check CK # 20'], ['20250202', 'Steady Supplier', '-88.00', '']])) });
await page.waitForSelector('.stmt'); ok(await page.locator('.stmt [data-change=impTarget]').inputValue() === 'ckg', 'the .QBO goes to its own account');
await page.locator('.stmt [data-act=doImport]').click(); await page.waitForTimeout(700);
const imp = await page.evaluate(() => { const A = window.ledgerDeskApp, name = id => (A.acc(id) || {}).name; return A.S.txns.filter(t => t.amount === -77 || t.amount === -88).map(t => [t.payee, name(t.categoryId)]); });
ok(imp.length === 2 && imp.find(x => x[0] === 'On-Us Check')[1] === 'Uncategorized Expense' && imp.find(x => x[0] === 'Steady Supplier')[1] === 'Insurance', 'import: the new "On-Us Check" line stays uncategorized, the real payee is filled in');

// ---- the bank's wording in the name, the real name after it in the memo: the line takes the real name ----
const FILE2 = qbo([['20250301', 'On-Us Check', '-500.00', 'On-Us Check SAMPLE PAYROLL CO ABC5KY'], ['20250308', 'On-Us Check', '-510.00', 'On-Us  Check SAMPLE PAYROLL CO ABC5KY'],
  ['20250309', 'On-Us Check', '-45.00', 'On-Us Check CK # 1176'], ['20250310', 'Deposit', '900.00', 'Deposit SAMPLE CARD SETTLEMENT'], ['20250311', 'Miscellaneous Charge', '-36.00', 'Miscellaneous Charge RETURN ITEM FEE SAMPLE PAYROLL CO']]).replace(/<FITID>N/g, '<FITID>M');
const drop = async () => { await page.evaluate(() => window.ledgerDeskApp.go('import')); await page.waitForSelector('#fileIn', { state: 'attached' }); await page.setInputFiles('#fileIn', { name: 'bank2.qbo', mimeType: 'application/octet-stream', buffer: Buffer.from(FILE2) }); await page.waitForSelector('.stmt'); };
await drop();
let card = await page.locator('.stmt').innerText();
ok(/SAMPLE PAYROLL CO ABC5KY/.test(card) && /SAMPLE CARD SETTLEMENT/.test(card), 'the review already shows who was paid');
await page.locator('.stmt [data-act=doImport]').click(); await page.waitForTimeout(700);
let R = await page.evaluate(() => { const A = window.ledgerDeskApp, name = id => (A.acc(id) || {}).name; return A.S.txns.filter(t => /^M\d$/.test(t.fitid || '')).sort((a, b) => a.date < b.date ? -1 : 1).map(t => [t.payee, t.origPayee, name(t.categoryId), t.memo]); });
ok(R.length === 5 && R[0][0] === 'SAMPLE PAYROLL CO ABC5KY' && R[1][0] === 'SAMPLE PAYROLL CO ABC5KY' && R[0][1] === 'On-Us Check' && /^On-Us Check SAMPLE PAYROLL/.test(R[0][3]), 'imported: the name is who was paid; the bank\'s wording is kept as the original name and the memo is untouched');
ok(R[2][0] === 'On-Us Check' && R[3][0] === 'SAMPLE CARD SETTLEMENT' && R[3][2] === 'Bank Deposits (not income)' && R[4][0] === 'RETURN ITEM FEE SAMPLE PAYROLL CO', 'a check number stays as the bank wrote it; a deposit gets its source as the name and is still not income; a fee keeps its own name');
ok(R[0][2] === 'Uncategorized Expense' && R[1][2] === 'Uncategorized Expense', 'nothing is guessed for the new name yet');
const G = await page.evaluate(() => { const A = window.ledgerDeskApp; return A.similarGroups(A.S.txns.filter(t => /^M\d$/.test(t.fitid || '') && A.isUncat(t))).map(g => g.ts.map(t => t.payee).join('+')); });
ok(G.includes('SAMPLE PAYROLL CO ABC5KY+SAMPLE PAYROLL CO ABC5KY') && G.length === 2 && R[4][2] === 'Bank & Card Fees', 'the two payroll lines are one group now, the check is on its own, and a bank\'s return item fee is known as a bank fee');
const mem = await page.evaluate(() => { const A = window.ledgerDeskApp, S = A.S, name = id => (A.acc(id) || {}).name; S.txns.find(t => t.fitid === 'M0').categoryId = S.accounts.find(a => a.name === 'Contractors').id; const n = A.smartCategorizeExisting(); const t = S.txns.find(x => x.fitid === 'M1'); return [n, name(t.categoryId), t.why || '', name(S.txns.find(x => x.fitid === 'M4').categoryId)]; });
ok(mem[0] === 1 && mem[1] === 'Contractors' && /Same as before/.test(mem[2]) && mem[3] === 'Bank & Card Fees', 'one choice for the first payroll line is remembered for the second ("Same as before for this payee"); the fee is not touched');
await drop(); card = await page.locator('.stmt').innerText();
ok(/Nothing new to import/.test(card) || /5 transactions were imported or deleted before/.test(card), 'the same file again: every line is recognised (duplicates still go by the bank\'s own name)');
await page.evaluate(() => { window.ledgerDeskApp.viewState.import.pending = null; });

// ---- lines that were imported before this rule existed get their name once, when the books are opened ----
await page.evaluate(async () => { const A = window.ledgerDeskApp, S = A.S, un = A.sysAcc('uncatOut').id;
  const add = (id, o) => S.txns.push(Object.assign({ id, seq: 1, date: '2025-04-01', memo: '', amount: -20, accountId: 'ckg', categoryId: un, source: 'qbo', fitid: id }, o));
  add('o1', { payee: 'On-Us Check', origPayee: 'On-Us Check', memo: 'On-Us Check SAMPLE UTILITY CO' });
  add('o2', { payee: 'On-Us Check', memo: 'On-Us Check SAMPLE UTILITY CO' });                                  // an older line without the original name
  add('o3', { payee: 'Check', origPayee: 'On-Us Check', memo: 'Check SAMPLE OTHER' });                          // renamed by hand: left alone
  add('o4', { payee: 'Deposit', memo: 'Deposit SAMPLE THING', amount: 20, source: 'manual' });                 // typed by hand: left alone
  add('o5', { payee: 'On-Us Check', memo: 'On-Us Check TRANSFER TO LOANS 123- 456' });                         // still only the bank's wording
  add('o6', { payee: 'Sample Real Store', memo: 'Sample Real Store #12 TOWN' });                               // a real name already
  delete S.migr4; A.save(); await window.ledgerServer.flushed(); });
await page.reload(); await page.waitForFunction(() => window.ledgerDeskApp && window.ledgerDeskApp.S.txns.length > 5, null, { timeout: 30000 }); await page.waitForTimeout(2200);
const toast1 = await page.evaluate(() => { const t = document.querySelector('#toast'); return t && !t.hidden ? t.innerText : ''; });
let O = await page.evaluate(() => { const S = window.ledgerDeskApp.S, o = {}; S.txns.filter(t => /^o\d$/.test(t.id)).forEach(t => { o[t.id] = [t.payee, t.origPayee || '']; }); return { o, migr4: S.migr4, all: S.txns.length }; });
ok(O.o.o1[0] === 'SAMPLE UTILITY CO' && O.o.o1[1] === 'On-Us Check' && O.o.o2[0] === 'SAMPLE UTILITY CO' && O.o.o2[1] === 'On-Us Check', 'opened again: older lines show who was paid, and keep the bank\'s wording as the original name');
ok(O.o.o3[0] === 'Check' && O.o.o4[0] === 'Deposit' && O.o.o5[0] === 'On-Us Check' && O.o.o6[0] === 'Sample Real Store', 'lines renamed or typed by hand, lines with only bank wording and real names are left alone');
ok(O.migr4 === true && /9 lines now show who was paid/.test(toast1), 'it is done once and says so in plain words (these 2 and the 7 older test lines with a name in their memo): ' + toast1.slice(0, 60));
const saved = await page.evaluate(async () => { await window.ledgerServer.flushed(); const d = JSON.parse(window.ledgerFile.load()); return [d.migr4, d.txns.find(t => t.id === 'o1').payee]; });
ok(saved[0] === true && saved[1] === 'SAMPLE UTILITY CO', 'and it is saved');
await page.reload(); await page.waitForFunction(() => window.ledgerDeskApp && window.ledgerDeskApp.S.txns.length > 5, null, { timeout: 30000 }); await page.waitForTimeout(2200);
const toast2 = await page.evaluate(() => { const t = document.querySelector('#toast'); return t && !t.hidden ? t.innerText : ''; });
const O2 = await page.evaluate(() => { const S = window.ledgerDeskApp.S; return [S.txns.find(t => t.id === 'o1').payee, S.txns.length]; });
ok(O2[0] === 'SAMPLE UTILITY CO' && O2[1] === O.all && !/now show/.test(toast2), 'opening the books a third time changes nothing');

await browser.close(); h.close && h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
