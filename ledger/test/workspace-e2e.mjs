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
  const user = { username: 'tester', name: 'Test Bookkeeper', admin: true, created: new Date().toISOString(), vault };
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
} finally {
  await browser?.close();
  await h?.close();
  await fs.rm(publicDir, { recursive: true, force: true });
}
