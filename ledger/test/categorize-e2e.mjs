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
{ const nv = await V.newVault(PW), user = { username: 'raj', name: 'Raj Trivedi', admin: true, created: new Date().toISOString(), vault: nv.vault };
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
ok(r.vendor[0] === 'Office Supplies' && /Same as before/.test(r.vendor[1]) && r.steady[0] === 'Insurance' && r.changed === 2, 'Auto-categorize still fills in the two real payees ("Same as before for this payee")');

// the same through an import: a new "On-Us Check" line stays uncategorized, a new "Steady Supplier" line is filled in
const qbo = rows => `OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKACCTFROM><BANKID>1<ACCTID>99001234<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>` +
  rows.map((x, i) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>${x[0]}<TRNAMT>${x[2]}<FITID>N${i}<NAME>${x[1]}<MEMO>${x[3]}</STMTTRN>`).join('') + `</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
await page.evaluate(() => window.ledgerDeskApp.go('import')); await page.waitForSelector('#fileIn', { state: 'attached' });
await page.setInputFiles('#fileIn', { name: 'bank.qbo', mimeType: 'application/octet-stream', buffer: Buffer.from(qbo([['20250201', 'On-Us Check', '-77.00', 'On-Us Check ZQX 20'], ['20250202', 'Steady Supplier', '-88.00', '']])) });
await page.waitForSelector('.stmt'); ok(await page.locator('.stmt [data-change=impTarget]').inputValue() === 'ckg', 'the .QBO goes to its own account');
await page.locator('.stmt [data-act=doImport]').click(); await page.waitForTimeout(700);
const imp = await page.evaluate(() => { const A = window.ledgerDeskApp, name = id => (A.acc(id) || {}).name; return A.S.txns.filter(t => t.amount === -77 || t.amount === -88).map(t => [t.payee, name(t.categoryId)]); });
ok(imp.length === 2 && imp.find(x => x[0] === 'On-Us Check')[1] === 'Uncategorized Expense' && imp.find(x => x[0] === 'Steady Supplier')[1] === 'Insurance', 'import: the new "On-Us Check" line stays uncategorized, the real payee is filled in');

await browser.close(); h.close && h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
