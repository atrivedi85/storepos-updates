/** What a restaurant in the United States finds on its first day. */
const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-us-'));
Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === 'electron')
    return { app: { isPackaged: true, getPath: () => testDir, getVersion: () => 'test' } };
  return originalLoad.apply(this, arguments as any);
};

const assert = require('node:assert/strict');
const { initTestDb, createApp, startServer, seedOwnerUser, api } = require('./helpers/test-setup');
const { billLineItems, lineAmount } = require('../shared/bill-item-consolidation');

async function run() {
  // Setup form: a visible suggestion, never a stored default.
  const {
    COUNTRIES,
    sortCountriesByLocalizedName,
    getCountryByCode,
  } = require('../frontend/src/lib/countries');
  const { suggestedRegion, suggestedTimeZone } = require('../frontend/src/lib/setup-region');
  assert.equal(sortCountriesByLocalizedName(COUNTRIES, 'en')[0].code, 'US');
  assert.deepEqual(suggestedRegion('America/Chicago'), {
    country: 'US',
    currency: 'USD',
    timezone: 'America/Chicago',
  });
  assert.equal(suggestedRegion('').timezone, 'America/New_York', 'a PC without a usable zone');
  assert.equal(suggestedTimeZone(getCountryByCode('IN'), 'America/Chicago'), 'Asia/Kolkata');

  // Sales tax: asked in setup, first on Get Started until the store really charges it.
  const {
    needsSalesTaxRate,
    parseSalesTaxRate,
    salesTaxPayload,
  } = require('../frontend/src/lib/sales-tax');
  assert.equal(needsSalesTaxRate('US'), true);
  assert.equal(needsSalesTaxRate('DE'), false);
  for (const [typed, rate] of [
    ['8.25', '8.25'],
    [' 8,25 % ', '8.25'],
    ['0', '0'],
    ['07', '7'],
    ['', null],
    ['31', null],
    ['-1', null],
    ['8.25.1', null],
    ['abc', null],
  ]) {
    assert.equal(parseSalesTaxRate(typed), rate, `rate typed as "${typed}"`);
  }
  const { getChecklistSteps, LIVE_CHECKLIST_STEPS } = require('../frontend/src/lib/onboarding');
  const owner = (country: string) => ({ country, permission_ids: ['tax-packs.manage'] });
  assert.equal(getChecklistSteps(false, owner('US'))[0].id, 'set_sales_tax');
  assert.equal(getChecklistSteps(false, owner('DE')), LIVE_CHECKLIST_STEPS);

  // PDFs: US Letter paper, in the save window and in the page's own rule.
  const { useAuthStore } = require('../frontend/src/store/auth');
  const { exportHtmlDocumentAsPdf } = require('../frontend/src/lib/export-pdf');
  const savedPdfs: { html: string; pageSize: string }[] = [];
  (globalThis as any).window = {
    electronAPI: {
      saveHtmlAsPdf: async (input: any) => {
        savedPdfs.push(input);
        return { success: true };
      },
    },
  };
  const page = '<style>@page { size: A4 landscape; margin: 10mm; }</style>';
  for (const country of ['US', 'DE']) {
    useAuthStore.setState({ currentTenant: { country } });
    await exportHtmlDocumentAsPdf({ html: page, filename: 'x.pdf' });
  }
  delete (globalThis as any).window;
  assert.equal(savedPdfs[0].pageSize, 'Letter');
  assert.match(savedPdfs[0].html, /size: Letter landscape;/);
  assert.equal(savedPdfs[1].pageSize, 'A4');
  assert.equal(savedPdfs[1].html, page);

  // Bills: with tax added at the bottom, a line is the menu price and the lines add up to the subtotal.
  const burger = { product_name: 'Burger', quantity: 1, unit_price: 12.5, total: 13.53 };
  const taxed = { ...burger, tax_amount: 1.03, tax_type: 'exclusive' };
  assert.equal(lineAmount(taxed), 12.5);
  assert.equal(
    lineAmount({ ...taxed, tax_type: 'inclusive' }),
    13.53,
    'tax inside the price stays',
  );
  assert.equal(lineAmount(burger), 13.53, 'older rows without a tax kind stay as stored');
  assert.equal(billLineItems([taxed, { ...taxed }], true)[0].total, 25, 'merged lines');
  assert.equal(billLineItems([taxed], false)[0].total, 12.5);
  assert.equal(taxed.total, 13.53, 'the order itself is not changed');

  // Express setup: prices and tips that make sense for the country.
  const { getSettingValue, upsertSettings, closeDatabase } = require('../main/db');
  const { seedSetupProfile } = require('../main/setup/seed-data');
  const { evaluateBackupState } = require('../main/services/store-doctor-probes');
  const db = initTestDb();
  for (const [country, currency, meal, tips] of [
    ['US', 'USD', 12, 'true'],
    ['IN', 'INR', 150, null],
  ] as const) {
    db.exec(
      "DELETE FROM orders; DELETE FROM products; DELETE FROM settings WHERE key = 'tips_enabled'",
    );
    upsertSettings({ country, currency });
    seedSetupProfile(db, 'express', 'finedine', 'en', country);
    const row = db.prepare("SELECT price FROM products WHERE id = 'prod-express-meal'").get();
    assert.equal((row as { price: number }).price, meal, `${country} starter price`);
    assert.equal(getSettingValue('tips_enabled'), tips, `${country} tips`);

    if (country === 'US') {
      const app = createApp({
        '/api/tax-packs': require('../main/routes/tax-packs').taxPackRoutes,
      });
      const { baseUrl, server } = await startServer(app);
      const { authHeader } = seedOwnerUser(db);
      const saved = await api(baseUrl, '/api/tax-packs/manual-config', {
        method: 'POST',
        headers: authHeader,
        body: salesTaxPayload('Sales Tax', '8.25'),
      });
      assert.equal(saved.status, 200, JSON.stringify(saved.data));
      assert.equal(getSettingValue('taxes_enabled'), 'true', 'the rate from setup is charged');
      server.close();
    }

    const nowMs = Date.now();
    const backup = () =>
      evaluateBackupState(
        {
          now: () => nowMs,
          getDb: () => db,
          isLocalBackupEnabled: () => true,
          listLocalBackups: () => [],
        },
        {},
        false,
      ).overdue;
    assert.equal(backup(), false, 'a brand-new restaurant is not told its backup is overdue');
    db.prepare(
      "INSERT INTO orders (order_number, type, status, created_at) VALUES ('X-1', 'dine_in', 'completed', ?)",
    ).run(new Date(nowMs - 25 * 3600_000).toISOString().slice(0, 19).replace('T', ' '));
    assert.equal(backup(), true, 'a day after the first order it is');
  }
  closeDatabase();
  fs.rmSync(testDir, { recursive: true, force: true });
  console.log('us-first-run tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
