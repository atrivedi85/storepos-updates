// Run from the checkout with ws, playwright-core, and Chrome available:
// node --import ./cloud/test/hooks.mjs ledger/test/workspace-e2e.mjs [screenshot-folder]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { start } from '../../cloud/test/harness.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const publicDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ledger-workspace-'));
const screenshotFolder = process.argv[2];
let h, browser;

try {
  const books = path.join(publicDir, 'books');
  await fs.cp(path.join(root, 'ledger/app'), books, { recursive: true });
  await fs.copyFile(path.join(root, 'cloud/site/account-bar.js'), path.join(publicDir, 'account-bar.js'));
  await fs.copyFile(path.join(root, 'cloud/site/pweye.js'), path.join(publicDir, 'pweye.js'));   // the show-password eye, on every page since Dec 22
  const indexFile = path.join(books, 'index.html');
  const index = await fs.readFile(indexFile, 'utf8');
  await fs.writeFile(indexFile, index.replace('</body>', '<script src="/account-bar.js" defer></script></body>'));

  h = await start({ publicDir });
  await fetch(h.url + '/api/setup-needed');
  const ledger = h.inst('ledger|main');
  globalThis.window = globalThis;
  await import('../app/vault.js');
  const V = globalThis.LDVault;
  const password = 'fixture password for local tests';
  const { vault, recovery } = await V.newVault(password);
  const user = { username: 'tester', name: 'Test Bookkeeper', admin: true, created: new Date().toISOString(), vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(user, await V.authFor(user.username, password));
  ledger.setRec(user, await V.recAuthFor(user.username, recovery));
  ledger.saveUser(user);

  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill(user.username);
  await page.locator('#pw').fill(password);
  await page.locator('#go').click();
  await page.getByRole('heading', { name: 'Chart of Accounts', exact: true }).waitFor();
  await page.locator('#nav [data-view="ai"]').waitFor();
  await page.locator('[data-account-bar]').getByRole('button', { name: 'Account menu' }).waitFor();
  const seed = await page.evaluate(() => {
    const L = window.ledgerDeskApp;
    const id = name => L.S.accounts.find(a => a.name === name).id;
    const bank = id('Business Checking'), sales = id('Sales');
    const office = id('Office Supplies'), opening = id('Opening Balance Equity');
    const current = new Date();
    const date = (monthOffset) => {
      const day = new Date(current.getFullYear(), current.getMonth() + monthOffset, 1);
      return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), '01'].join('-');
    };
    const txn = (id, month, payee, amount, categoryId, fields = {}) => ({
      id, date: date(month), payee, amount, accountId: bank, categoryId, ...fields,
    });
    L.S.company = 'Harbor Street Supply';
    L.S.stores = [{ id: 'east', name: 'East' }, { id: 'west', name: 'West' }];
    L.S.txns = [
      txn('opening', -1, 'Opening', 500, opening, { store: 'east' }),
      txn('sale', 0, 'Sample sale', 100, sales, { store: 'east' }),
      txn('east-supplies', 0, 'Paper Supply', -40, office, { store: 'east' }),
      txn('west-supplies', 0, 'West Supplies', -10, office, { store: 'west' }),
      txn('ignored', 0, 'Ignore this', -99, office, { ignored: true, store: 'east' }),
      txn('future', 1, 'Next month', 1000, sales, { store: 'east' }),
    ];
    L.save();
    L.render();
    return { bank, office, snapshot: JSON.stringify(L.S) };
  });

  const heading = name => page.getByRole('heading', { name, exact: true });
  const openSearch = async (query) => {
    await page.keyboard.press('Control+k');
    await page.locator('#quickQuery').fill(query);
  };
  const screenshot = async name => {
    if (!screenshotFolder) return;
    await fs.mkdir(screenshotFolder, { recursive: true });
    await page.screenshot({ path: path.join(screenshotFolder, name + '.png') });
  };

  await page.locator('#nav [data-view="dashboard"]').click();
  await heading('Dashboard').waitFor();
  let cards = await page.locator('.dashboard-summary .val').allTextContents();
  assert.deepEqual(cards, ['$100.00', '$50.00', '$50.00']);
  assert.match(await page.locator('.kpis').innerText(), /Bank & assets\n\$550\.00/);
  await screenshot('desktop-dashboard');
  await page.getByLabel('Dashboard period').selectOption('lastMonth');
  cards = await page.locator('.dashboard-summary .val').allTextContents();
  assert.deepEqual(cards, ['$0.00', '$0.00', '$0.00']);
  assert.ok(await page.getByText('Opening', { exact: true }).isVisible());

  await openSearch('Trial Balance');
  await page.keyboard.press('Enter');
  await heading('Trial Balance').waitFor();
  assert.deepEqual(await page.locator('tfoot td').allTextContents(), ['$600.00', '$600.00']);
  await page.getByLabel('Store', { exact: true }).selectOption('east');
  assert.deepEqual(await page.locator('tfoot td').allTextContents(), ['$600.00', '$600.00']);
  await page.getByRole('button', { name: 'Business Checking', exact: true }).click();
  await heading('General Ledger').waitFor();
  assert.equal(await page.locator('#ledgerAcct').inputValue(), seed.bank);
  await page.getByLabel('Report period').selectOption('thisMonth');
  assert.match(await page.locator('tbody tr').first().innerText(), /Opening balance.*\$500\.00 Dr/s);
  assert.match(await page.locator('tfoot').innerText(), /Closing balance.*\$560\.00 Dr/is);
  assert.equal(await page.getByText('West Supplies', { exact: true }).count(), 0);
  assert.equal(await page.getByText('Ignore this', { exact: true }).count(), 0);
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV', exact: true }).click()]);
  assert.match(await fs.readFile(await csv.path(), 'utf8'), /Opening balance,,,,,500[\s\S]*Closing balance,,,,,560/);
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel' }).click()]);
  assert.match(xlsx.suggestedFilename(), /General Ledger.*\.xlsx$/);

  await openSearch('Office Supplies');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await heading('General Ledger').waitFor();
  assert.equal(await page.locator('#ledgerAcct').inputValue(), seed.office);
  assert.match(await page.locator('tfoot').innerText(), /\$50\.00 Dr/);
  await openSearch('Paper Supply');
  await page.keyboard.press('Enter');
  await heading('Transactions').waitFor();
  assert.equal(await page.locator('#fQ').inputValue(), 'Paper Supply');
  assert.ok((await page.getByText('Paper Supply', { exact: true }).count()) > 0);

  await page.setViewportSize({ width: 390, height: 820 });
  await page.locator('#mobileNav').getByRole('button', { name: 'Dashboard' }).click();
  await heading('Dashboard').waitFor();
  await page.getByLabel('Dashboard period').selectOption('thisMonth');
  await screenshot('phone-dashboard');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  assert.equal(await page.locator('#navToggle').getAttribute('aria-expanded'), 'true');
  await page.locator('#nav [data-view="import"]').click();
  assert.equal(await page.locator('#navToggle').getAttribute('aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => window.ledgerDeskApp.view), 'import');
  await page.getByRole('button', { name: 'Quick search' }).click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#quickSearch').evaluate(d => d.open), false);

  assert.equal(await page.evaluate(() => JSON.stringify(window.ledgerDeskApp.S)), seed.snapshot);
  assert.deepEqual(errors, []);
  console.log('PASS: signed-in desktop and phone navigation, account bar, dashboard periods, quick search, Trial Balance, General Ledger, exports, and unchanged books');

  await page.setViewportSize({ width: 1440, height: 960 });
  const nav = view => page.locator('#nav [data-view="' + view + '"]').click();
  const button = name => page.getByRole('button', { name, exact: true });
  const form = page.locator('#modalCard form');
  const txnCount = () => page.evaluate(() => window.ledgerDeskApp.S.txns.length);

  await nav('contacts');
  for (const [name, kind] of [['Sample Customer', 'customer'], ['Sample Supplier', 'supplier']]) {
    await button('New contact').click();
    await form.getByLabel('Name', { exact: true }).fill(name);
    await form.getByLabel('Type').selectOption(kind);
    await button('Save contact').click();
    await page.getByText(name, { exact: true }).waitFor();
  }
  await nav('items');
  await button('New item').click();
  await form.getByLabel('Name', { exact: true }).fill('Printer paper');
  await form.getByLabel('SKU').fill('PAPER');
  await form.getByLabel('Selling price').fill('10.00');
  await form.getByLabel('Purchase cost').fill('6.00');
  await button('Save item').click();
  await page.getByText('Printer paper', { exact: true }).waitFor();
  const item = await page.evaluate(() => window.ledgerDeskApp.S.business.items[0].id);
  const initialTxnCount = await txnCount();

  await nav('salesQuotes');
  await button('New quote').click();
  await form.locator('[data-catalog]').selectOption(item);
  await form.getByLabel('Quantity').fill('3');
  await form.getByLabel('Discount (%)').fill('10');
  await button('Save draft').click();
  await heading('QUO-0001').waitFor();
  assert.match(await page.locator('[data-print-doc] tfoot').innerText(), /\$30\.00[\s\S]*\$3\.00[\s\S]*\$27\.00/);
  await button('Issue quote').click();
  await button('Create invoice').click();
  await button('Save draft').click();
  await heading('INV-0001').waitFor();
  await button('Issue invoice').click();
  assert.equal(await txnCount(), initialTxnCount, 'drafts and issued documents must not create a ledger entry');
  assert.match(await page.locator('[data-print-doc] tfoot').innerText(), /\$27\.00/);

  await button('Record payment').click();
  assert.equal(await page.locator('#iAmt').inputValue(), '27.00');
  await page.locator('#iAmt').fill('28.00');
  await button('Save income').click();
  await page.getByText('The payment is above the balance due.', { exact: true }).waitFor();
  await page.locator('#iAmt').fill('12.00');
  await button('Save income').click();
  assert.match(await page.locator('[data-print-doc] tfoot').innerText(), /\$15\.00/);
  const payment = await page.evaluate(() => {
    const L = window.ledgerDeskApp;
    const t = L.S.txns.find(txn => txn.businessDocument);
    return { amount: t.amount, source: t.source, offset: L.acc(t.accountId).sys, category: L.acc(t.categoryId).type };
  });
  assert.deepEqual(payment, { amount: 12, source: 'income', offset: 'deposits', category: 'income' });
  assert.equal(await txnCount(), initialTxnCount + 1);

  await nav('dashboard');
  await button('Record income').click();
  await page.locator('#iPayee').fill('Second invoice payment');
  await page.locator('#iAmt').fill('15.00');
  await button('Save income').click();
  await nav('salesInvoices');
  await button('Link recorded payment').click();
  await form.getByLabel('Transaction').selectOption({ label: await form.locator('select option').first().textContent() });
  await button('Link payment').click();
  assert.match(await page.locator('[data-print-doc] tfoot').innerText(), /\$0\.00/);
  assert.equal(await txnCount(), initialTxnCount + 2, 'linking an already recorded payment must not post it again');

  await nav('purchaseBills');
  await button('New bill').click();
  await form.locator('[data-catalog]').selectOption(item);
  await form.getByLabel('Quantity').fill('10');
  await button('Save draft').click();
  await heading('BILL-0001').waitFor();
  await button('Issue bill').click();
  assert.match(await page.locator('[data-print-doc] tfoot').innerText(), /\$60\.00/);
  await button('Link recorded payment').click();
  await form.getByLabel('Transaction').selectOption('east-supplies');
  await button('Link payment').click();
  assert.match(await page.locator('[data-print-doc] tfoot').innerText(), /\$20\.00/);
  assert.equal(await txnCount(), initialTxnCount + 2);
  await nav('businessPayments');
  assert.equal(await page.locator('#main tbody tr').count(), 3);
  await button('INV-0001').first().click();
  await heading('INV-0001').waitFor();
  await screenshot('paid-invoice');
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => { window.print = () => {}; });
  await button('Print').click();
  assert.equal(await page.locator('.workspace-top').isVisible(), false);
  assert.equal(await page.locator('[data-print-doc]').isVisible(), true);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: 'screen' });
  await page.locator('.business-payments button').first().click();
  assert.equal(await txnCount(), initialTxnCount + 2, 'unlinking a payment must preserve its transaction');

  await page.route('**/api/pos/stores', route => route.fulfill({ json: { stores: [
    { name: 'Example Store', storeId: 'store_ok', pending: false, role: 'owner' },
    { name: 'Waiting Store', storeId: 'store_waiting', pending: true, role: 'reports' },
  ] } }));
  await nav('storePos');
  await heading('Store POS').waitFor();
  const backoffice = page.getByRole('link', { name: 'Open back office' });
  await backoffice.waitFor();
  assert.equal(await backoffice.getAttribute('href'), '/backoffice/?store=store_ok');
  assert.equal(await backoffice.count(), 1);
  await page.getByText('Waiting for store access', { exact: true }).waitFor();

  await nav('dashboard');
  assert.match(await page.locator('.business-summary').innerText(), /Invoice payments received\s*\$15\.00[\s\S]*Open invoices\s*\$12\.00[\s\S]*Open bills\s*\$20\.00/);
  await page.evaluate(() => window.ledgerServer.flushed());
  await page.reload();
  await heading('Chart of Accounts').waitFor();
  await nav('salesInvoices');
  await button('INV-0001').click();
  await heading('INV-0001').waitFor();
  assert.match(await page.locator('[data-print-doc] tfoot').innerText(), /\$12\.00/);
  assert.deepEqual(errors, []);
  console.log('PASS: contacts, items, discounts, quote conversion, cash-basis invoices, partial payments, bill payment linking, print, and Store POS access');

  const transactionsBeforeJournal = await txnCount();
  const shipping = await page.evaluate(() => window.ledgerDeskApp.S.accounts.find(a => a.name === 'Shipping & Postage').id);
  await nav('journals');
  await heading('Journals').waitFor();
  await button('New journal entry').click();
  const journalForm = page.locator('#modalCard form');
  const journalLine = index => journalForm.locator('.journal-line').nth(index);
  await journalForm.getByLabel('Posting date').fill('2000-01-01');
  await journalForm.getByLabel('Description').fill('Split adjustment');
  await journalForm.getByLabel('Store').selectOption('east');
  await journalLine(0).getByLabel('Account').selectOption(seed.office);
  await journalLine(0).getByLabel('Debit', { exact: true }).fill('20.10');
  await journalLine(1).getByLabel('Account').selectOption(seed.bank);
  await journalLine(1).getByLabel('Credit', { exact: true }).fill('20.29');
  await button('Add line').click();
  await journalLine(2).getByRole('button', { name: 'Remove line' }).click();
  assert.equal(await journalForm.locator('.journal-line').count(), 2);
  await button('Add line').click();
  await journalLine(2).getByLabel('Account').selectOption(shipping);
  await journalLine(2).getByLabel('Debit', { exact: true }).fill('0.20');
  await button('Post journal').click();
  await journalForm.getByRole('alert').getByText('Total debits and credits must match.').waitFor();
  await journalLine(1).getByLabel('Credit', { exact: true }).fill('20.30');
  await journalLine(1).getByLabel('Debit', { exact: true }).fill('1');
  await button('Post journal').click();
  await journalForm.getByRole('alert').getByText(/one positive debit or credit/).waitFor();
  await journalLine(1).getByLabel('Debit', { exact: true }).fill('');
  await button('Post journal').click();
  await button('Split adjustment').waitFor();
  assert.equal(await txnCount(), transactionsBeforeJournal, 'a journal is never an imported transaction');
  assert.match(await page.locator('#main tbody').innerText(), /Split adjustment\s+East\s+Posted\s+\$20\.30/);
  await page.evaluate(() => window.ledgerServer.flushed());
  await page.reload();
  await heading('Chart of Accounts').waitFor();

  await nav('accounts');
  await page.locator(`tr[data-acct="${shipping}"]`).getByRole('button', { name: 'Delete' }).click();
  await page.getByText('Shipping & Postage is used in a posted journal and cannot be deleted.').waitFor();
  await page.locator(`tr[data-acct="${seed.bank}"]`).getByRole('button', { name: 'Transactions' }).click();
  await page.getByText('Journal entries for this account appear in the').waitFor();
  await button('General Ledger').click();
  await heading('General Ledger').waitFor();
  await button('Balance Sheet').click();
  await page.locator('#rTo').fill('2000-01-01');
  assert.match(await page.locator('#main .report').innerText(), /Total Assets\s+−\$20\.30/);
  await button('Profit & Loss').click();
  await page.getByLabel('Report period').selectOption('custom');
  await page.getByLabel('From', { exact: true }).fill('2000-01-01');
  await page.getByLabel('To', { exact: true }).fill('2000-01-01');
  await page.getByLabel('Store', { exact: true }).selectOption('east');
  assert.match(await page.locator('#main .report').innerText(), /Shipping & Postage\s+0\.20/);
  await button('Shipping & Postage').click();
  assert.match(await page.locator('#main tbody').innerText(), /Split adjustment\s+Journal entry\s+\$0\.20/);
  await nav('reports');
  await button('Trial Balance').click();
  await page.locator('#rTo').fill('2000-01-01');
  await page.getByLabel('Store', { exact: true }).selectOption('east');
  assert.match(await page.locator('#main tfoot').innerText(), /Total\s+\$20\.30\s+\$20\.30/i);
  await page.getByLabel('Store', { exact: true }).selectOption('west');
  assert.equal(await page.getByText('No posted balances as of this date.').count(), 1);
  await page.getByLabel('Store', { exact: true }).selectOption('east');
  await button('Shipping & Postage').click();
  await heading('General Ledger').waitFor();
  await page.getByLabel('Report period').selectOption('all');
  assert.match(await page.locator('#main tfoot').innerText(), /\$0\.20 Dr/);
  await button('Split adjustment').click();
  assert.equal(await page.locator('#modalCard tbody tr').count(), 3);
  await page.locator('#modalCard').getByLabel('Reversal date').fill('2000-01-02');
  await button('Post reversal').click();
  await page.getByRole('button', { name: 'Reversal of: Split adjustment' }).waitFor();
  assert.match(await page.locator('#main tfoot').innerText(), /Closing balance\s+\$0\.00/i);
  await button('Trial Balance').click();
  await page.locator('#rTo').fill('2000-01-01');
  assert.match(await page.locator('#main tfoot').innerText(), /Total\s+\$20\.30\s+\$20\.30/i);
  await page.locator('#rTo').fill('2000-01-02');
  assert.equal(await page.getByText('No posted balances as of this date.').count(), 1);
  await nav('journals');
  await page.getByRole('button', { name: 'Split adjustment', exact: true }).click();
  assert.equal(await button('Post reversal').count(), 0, 'a posted journal can only be reversed once');
  await button('Close').click();
  await page.evaluate(() => {
    const current = window.ledgerServer.current;
    window.ledgerServer.current = () => ({ ...current(), role: 'view' });
    window.ledgerDeskApp.render();
  });
  assert.equal(await button('New journal entry').count(), 0);
  await page.getByRole('button', { name: 'Reversal of: Split adjustment' }).click();
  assert.equal(await page.locator('#modalCard tbody tr').count(), 3);
  assert.deepEqual(errors, []);
  console.log('PASS: journal posting, validation, store filters, persistence, ledger balances, dated reversal, and read-only access');

  await page.reload();
  await heading('Chart of Accounts').waitFor();
  const companyPicker = page.locator('#coSel');
  const keptCompany = await companyPicker.inputValue();
  const deletedCompany = await page.evaluate(async () => {
    const server = window.ledgerServer;
    await server.flushed();
    const file = server.newFile();
    const books = { ...window.ledgerDeskApp.S, company: 'Temporary Test Company', txns: [], journals: [] };
    await server.createLocked(file, JSON.stringify(books));
    await server.post('/api/companies/current', { file });
    return file;
  });
  await page.reload();
  await page.waitForFunction(() => window.ledgerDeskApp?.S.company === 'Temporary Test Company');
  assert.equal(await companyPicker.inputValue(), deletedCompany);
  assert.notEqual(deletedCompany, keptCompany);
  await nav('settings');
  const deleteButton = button('Delete company…');
  await deleteButton.click();
  await heading('Delete Temporary Test Company?').waitFor();
  await page.locator('#cNo').click();
  assert.equal(await companyPicker.inputValue(), deletedCompany);
  assert.equal(await deleteButton.isVisible(), true);
  await deleteButton.click();
  await heading('Delete Temporary Test Company?').waitFor();
  await page.locator('#cYes').click();
  await page.waitForFunction(() => window.ledgerDeskApp?.S.company === 'Harbor Street Supply');
  await page.getByText('Company deleted.', { exact: true }).waitFor();
  assert.equal(await companyPicker.inputValue(), keptCompany);
  assert.equal(await companyPicker.locator(`option[value="${deletedCompany}"]`).count(), 0);

  await nav('settings');
  await page.evaluate(() => {
    const current = window.ledgerServer.current;
    window.ledgerServer.current = () => ({ ...current(), role: 'edit' });
    window.ledgerDeskApp.render();
  });
  assert.equal(await deleteButton.count(), 0);
  await page.reload();
  await heading('Chart of Accounts').waitFor();
  await nav('settings');
  await deleteButton.click();
  await page.locator('#cYes').click();
  await page.getByText('Company deleted. No saved companies remain.', { exact: true }).waitFor();
  const savedCompanies = await page.evaluate(() => window.ledgerServer.api('/api/companies'));
  assert.deepEqual(savedCompanies, { list: [], current: null, hist: 1 });
  await nav('settings');
  assert.equal(await deleteButton.count(), 0, 'the empty placeholder cannot be deleted');
  assert.deepEqual(errors, []);
  console.log('PASS: company deletion confirmation, cancellation, fallback company, last-company deletion, and hidden action for editors');

} finally {
  await browser?.close();
  await h?.close();
  await fs.rm(publicDir, { recursive: true, force: true });
}
