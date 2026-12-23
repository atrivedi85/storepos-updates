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
const { initTestDb } = require('./helpers/test-setup');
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
