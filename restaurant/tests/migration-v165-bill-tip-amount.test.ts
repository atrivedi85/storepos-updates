/**
 * Migration 165 adds bills.tip_amount. Covers the upgrade path from v164 with existing bills
 * (kept as they were, tip zero) and a fresh database.
 */
const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-migration-v165-'));
Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === 'electron') {
    return { app: { isPackaged: true, getPath: () => testDir, getVersion: () => 'test' } };
  }
  return originalLoad.apply(this, arguments as any);
};

const {
  initDatabase,
  getDatabase,
  getCurrentSchemaVersion,
  MIGRATIONS,
  closeDatabase,
} = require('../main/db');
const { getTipSettings, tipTotals } = require('../main/services/tips');
const { assertOrThrow, assertEqualOrThrow } = require('./helpers/test-setup');

const billColumns = (db: any) =>
  new Map(
    (
      db.prepare('PRAGMA table_info(bills)').all() as {
        name: string;
        notnull: number;
        dflt_value: string | null;
      }[]
    ).map((c) => [c.name, c]),
  );

function main() {
  const original = MIGRATIONS.slice();
  assertOrThrow(
    original.some((m: any) => m.version === 165 && m.name === 'add_bill_tip_amount'),
    'migration 165 is registered',
  );
  const latest = original[original.length - 1].version;

  MIGRATIONS.length = 0;
  MIGRATIONS.push(...original.filter((m: any) => m.version <= 164));
  initDatabase();
  const db = getDatabase();
  assertEqualOrThrow(getCurrentSchemaVersion(), 164, 'store starts at v164');
  assertOrThrow(!billColumns(db).has('tip_amount'), 'tip_amount absent before v165');

  db.prepare(
    `INSERT OR REPLACE INTO settings (key, value) VALUES ('country', 'US'), ('currency', 'USD'), ('timezone', 'America/Chicago')`,
  ).run();
  const paymentDetails = JSON.stringify([
    { method: 'cash', amount: 60, tendered_amount: 100, change_amount: 40, cash_session_id: 0 },
    { method: 'card', amount: 45.5, transaction_id: 'OLD-1' },
  ]);
  const order = db
    .prepare(
      `INSERT INTO orders (order_number, subtotal, tax_amount, total) VALUES ('ORD-V164-1', 100, 5.5, 105.5)`,
    )
    .run();
  db.prepare(
    `INSERT INTO bills (bill_number, order_id, subtotal, tax_amount, total, paid_amount, balance, payment_status, payment_details, paid_at)
     VALUES ('INV-V164-1', ?, 100, 5.5, 105.5, 105.5, 0, 'paid', ?, '2026-01-05 10:00:00')`,
  ).run(order.lastInsertRowid, paymentDetails);
  db.prepare(
    `INSERT INTO bills (bill_number, order_id, subtotal, total, paid_amount, balance, payment_status)
     VALUES ('INV-V164-2', ?, 20, 20, 0, 20, 'unpaid')`,
  ).run(order.lastInsertRowid);
  const before = db
    .prepare('SELECT * FROM bills ORDER BY id')
    .all()
    .map((row: any) => JSON.stringify(row));

  MIGRATIONS.length = 0;
  MIGRATIONS.push(...original);
  for (const migration of MIGRATIONS) {
    if (migration.version <= getCurrentSchemaVersion()) continue;
    db.transaction(() => {
      migration.up();
      db.pragma(`user_version = ${migration.version}`);
    })();
  }
  assertEqualOrThrow(getCurrentSchemaVersion(), latest, 'upgrade reaches latest');
  const column = billColumns(db).get('tip_amount');
  assertOrThrow(Boolean(column), 'tip_amount added');
  assertEqualOrThrow(column?.notnull, 1, 'tip_amount is NOT NULL');
  assertEqualOrThrow(Number(column?.dflt_value), 0, 'tip_amount defaults to zero');

  const after = db.prepare('SELECT * FROM bills ORDER BY id').all() as any[];
  assertEqualOrThrow(after.length, 2, 'existing bills are kept');
  after.forEach((row, index) => {
    assertEqualOrThrow(row.tip_amount, 0, `${row.bill_number} has no tip after upgrade`);
    const { tip_amount: _tip, ...rest } = row;
    assertEqualOrThrow(
      JSON.stringify(rest),
      before[index],
      `${row.bill_number} is otherwise unchanged`,
    );
  });
  assertEqualOrThrow(after[0].payment_details, paymentDetails, 'payment lines are not rewritten');
  assertEqualOrThrow(getTipSettings(db).enabled, false, 'tips stay off after upgrade');
  const totals = tipTotals(db, { start: '2000-01-01 00:00:00', end: '2100-01-01 00:00:00' });
  assertEqualOrThrow(totals.cashCents + totals.nonCashCents, 0, 'old payments report no tips');

  original.find((m: any) => m.version === 165).up();
  assertEqualOrThrow(
    db.prepare('SELECT COUNT(*) AS c FROM bills').get().c,
    2,
    're-running v165 is an idempotent no-op',
  );
  closeDatabase();

  fs.rmSync(testDir, { recursive: true, force: true });
  fs.mkdirSync(testDir, { recursive: true });
  initDatabase();
  const fresh = getDatabase();
  assertEqualOrThrow(getCurrentSchemaVersion(), latest, 'fresh database is at latest');
  assertOrThrow(billColumns(fresh).has('tip_amount'), 'fresh database has bills.tip_amount');
  assertEqualOrThrow(getTipSettings(fresh).enabled, false, 'tips are off on a fresh database');
  closeDatabase();
  fs.rmSync(testDir, { recursive: true, force: true });
  console.log('all migration v165 checks passed');
}

main();
