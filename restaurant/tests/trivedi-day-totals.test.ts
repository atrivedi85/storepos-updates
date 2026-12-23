/**
 * The numbers sent to the owner's Trivedi account equal the app's own report endpoints for the same
 * business day. The day is a 25-hour one (clocks go back) with a 04:00 day start, run through the
 * real order, bill, payment, refund and void endpoints.
 *
 * Usage: node tests/run-electron-node-test.cjs tests/trivedi-day-totals.test.ts
 */
const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-trivedi-day-'));
Module._load = function (request: string, _parent: unknown, _isMain: boolean) {
  if (request === 'electron')
    return { app: { isPackaged: true, getPath: () => testDir, getVersion: () => 'test' } };
  return originalLoad.apply(this, arguments as any);
};

const RealDate = Date;
let clockMs = RealDate.parse('2026-10-30T16:00:00Z');
class TestDate extends RealDate {
  constructor(...args: any[]) {
    if (args.length === 0) super(clockMs);
    else super(...(args as [any]));
  }
  static now(): number {
    return clockMs;
  }
}
global.Date = TestDate as DateConstructor;
/** Moves the wall clock; `-04:00` is summer time in New York, `-05:00` is winter time. */
const at = (iso: string) => {
  clockMs = RealDate.parse(iso);
};

import * as assert from 'node:assert/strict';
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {
  initTestDb,
  createApp,
  startServer,
  seedOwnerUser,
  seedCategory,
  seedProduct,
  seedTable,
  seedCustomer,
  api,
  getResults,
  closeDatabase,
  now,
} = require('./helpers/test-setup');
const { registerRoutes } = require('../main/routes/index');
const { getJWTSecret } = require('../main/routes/auth');
const { hourlyReport } = require('../main/services/live-reports');
const { buildDayTotals, safeName } = require('../main/services/trivedi-account/day-totals');

const near = (actual: number, expected: number, label: string) =>
  assert.ok(Math.abs(actual - expected) < 0.005, `${label}: got ${actual}, expected ${expected}`);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

async function main() {
  const db = initTestDb();
  const set = (key: string, value: string) =>
    db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value, now());
  for (const [key, value] of Object.entries({
    country: 'US',
    currency: 'USD',
    timezone: 'America/New_York',
    business_day_start_time: '04:00',
    business_type: 'restaurant',
    split_checks_enabled: 'true',
    drive_through_enabled: 'true',
  })) {
    set(key, value);
  }
  const { userId } = seedOwnerUser(db);
  db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(bcrypt.hashSync('1234', 10), userId);
  const token = jwt.sign({ userId, email: 'owner@test.local', role: 'owner' }, getJWTSecret(), {
    expiresIn: '30d',
  });
  const headers = { Authorization: `Bearer ${token}` };
  seedCategory(db, 'food', 'Food');
  seedCategory(db, 'drinks', 'Drinks');
  seedProduct(db, 'steak', 'food', 'Steak', 30);
  seedProduct(db, 'soup', 'food', 'Soup 4111 1111 1111 1111', 9.99);
  seedProduct(db, 'tea', 'drinks', 'Iced Tea', 4);
  seedTable(db, 't1', 1);
  seedTable(db, 't2', 2);
  seedTable(db, 't3', 3);
  seedCustomer(db, 'guest', 'Private Person', '9876500000');
  db.prepare(
    "INSERT INTO payment_methods (id, name, is_active, sort_order, created_at, updated_at) VALUES (77, 'Gift Voucher', 1, 10, ?, ?)",
  ).run(now(), now());

  const app = createApp({});
  registerRoutes(app);
  const { baseUrl, server } = await startServer(app);
  const call = async (method: string, url: string, body?: unknown, wanted?: number) => {
    const answer = await api(baseUrl, `/api${url}`, { method, body, headers });
    if (wanted) {
      assert.equal(answer.status, wanted, `${method} ${url}: ${JSON.stringify(answer.data)}`);
    } else {
      assert.ok(
        answer.status >= 200 && answer.status < 300,
        `${method} ${url} ${answer.status}: ${JSON.stringify(answer.data)}`,
      );
    }
    return answer.data;
  };
  const order = async (type: string, items: [string, number][], extra: object = {}) =>
    (
      await call('POST', '/orders', {
        type,
        items: items.map(([product_id, quantity]) => ({ product_id, quantity })),
        ...extra,
      })
    ).order;
  const bill = async (orderId: number) =>
    (await call('POST', '/bills/generate', { order_id: orderId })).bill;
  const pay = async (billId: number, body: object) =>
    (await call('POST', `/bills/${billId}/payment`, body)).bill;
  const refund = (body: object) =>
    call('POST', '/refunds', {
      method: 'cash',
      reason: 'test',
      approver_id: userId,
      override_pin: '1234',
      ...body,
    });

  /** Every field against the endpoints the dashboard and the X/Z report read. */
  const compare = async (day: string, label: string) => {
    const totals = buildDayTotals(db, day);
    const range = `start_date=${day}&end_date=${day}`;
    const financial = (await call('GET', `/reports/financial-summary?${range}`)).financialSummary;
    const summary = (await call('GET', `/reports/summary?date=${day}`)).summary;
    const x = (await call('GET', `/reports/x-report?date=${day}`)).xReport;
    const types = (await call('GET', `/reports/order-types?from=${day}&to=${day}`)).orderTypes;
    const insights = await call('GET', `/reports/insights?${range}`);
    const products = (await call('GET', `/reports/topProducts?${range}&limit=20`)).topProducts;
    const tips = (await call('GET', `/reports/tips?from=${day}&to=${day}`)).tips;

    near(totals.sales, financial.netCollected, `${label} sales = dashboard`);
    near(totals.sales, x.netCollected, `${label} sales = X report`);
    assert.equal(totals.refunds.n, financial.refundCount, `${label} refund count`);
    near(totals.refunds.amount, financial.refunded, `${label} refunds = dashboard`);
    near(totals.refunds.amount, x.refunded, `${label} refunds = X report`);
    assert.equal(totals.orders, summary.orders.count, `${label} orders = dashboard`);
    near(totals.tax, sum(x.taxComponents.map((row: any) => row.amount)), `${label} tax = X report`);
    near(totals.discounts, x.extras.discountCents / 100, `${label} discounts = X report`);
    assert.equal(totals.voids, x.extras.voidCount, `${label} voids = X report`);
    near(
      totals.tips,
      ((x.extras.tips?.cashCents ?? 0) + (x.extras.tips?.nonCashCents ?? 0)) / 100,
      `${label} tips = X report`,
    );
    near(totals.tips, tips.total, `${label} tips = tips report`);
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(totals.pay).map(([name, amount]) => [name.toLowerCase(), amount]),
      ),
      Object.fromEntries(
        financial.paymentMethods.map((row: any) => [
          row.method.toLowerCase(),
          Math.round(row.total * 100) / 100,
        ]),
      ),
      `${label} payment methods = dashboard`,
    );
    const typeOf = (names: string[]) => {
      const rows = types.filter((row: any) => names.includes(row.type));
      return {
        n: sum(rows.map((row: any) => row.orders)),
        sales: sum(rows.map((r: any) => r.total)),
      };
    };
    for (const [bucket, names] of Object.entries({
      dineIn: ['dine_in'],
      takeaway: ['takeaway', 'online', 'drive_through'],
      delivery: ['delivery'],
    })) {
      const wanted = typeOf(names);
      assert.equal(totals.types[bucket].n, wanted.n, `${label} ${bucket} orders`);
      near(totals.types[bucket].sales, wanted.sales, `${label} ${bucket} sales`);
    }
    for (const row of insights.topCategories) {
      near(totals.cats[row.name].net, row.revenue, `${label} category ${row.name}`);
    }
    assert.equal(totals.top.length, products.length, `${label} top item count`);
    for (const row of products) {
      const own = totals.top.find((item: any) => item.name === safeName(row.product_name, 'Item'));
      assert.equal(own?.qty, row.total_quantity, `${label} ${row.product_name} quantity`);
      near(own.net, row.total_revenue, `${label} ${row.product_name} net`);
    }
    near(
      sum(Object.values(totals.cats).map((row: any) => row.net)),
      sum(products.map((row: any) => row.total_revenue)),
      `${label} categories add up to the items`,
    );
    assert.equal(totals.hours.length, 24, `${label} has 24 hours`);
    near(sum(totals.hours), totals.sales, `${label} hours add up to sales`);
    return { totals, financial, x };
  };

  try {
    await call('PUT', '/settings/tips', { enabled: true });
    await call('POST', '/tax-packs/manual-config', {
      inclusive: false,
      categories: [
        {
          tempId: 'standard',
          label: 'Standard',
          components: [{ label: 'Sales tax', type: 'percent', value: '7' }],
        },
      ],
      defaultProductCategoryTempId: 'standard',
      packagingCategoryTempId: 'standard',
      deliveryCategoryTempId: 'standard',
      serviceChargeCategoryTempId: 'standard',
    });
    set('taxes_enabled', 'true');
    const charge = {
      type: 'percentage',
      calculation_basis: 'net',
      is_optional: false,
      is_default_active: true,
      is_active: true,
    };
    set(
      'custom_charges',
      JSON.stringify([
        { ...charge, id: 'service_charge', name: 'Service', value: 10, order_types: ['dine_in'] },
        {
          ...charge,
          id: 'bag_fee',
          name: 'Bag fee',
          type: 'fixed',
          value: 0.5,
          order_types: ['takeaway'],
        },
      ]),
    );

    at('2026-10-31T10:00:00-04:00');
    const quiet = buildDayTotals(db, '2026-10-31');
    assert.deepEqual(
      [quiet.orders, quiet.sales, quiet.tips, quiet.pay, quiet.cats, quiet.top, quiet.refunds],
      [0, 0, 0, {}, {}, [], { n: 0, amount: 0 }],
      'an empty day is all zeros',
    );

    // Dine-in: four guests, item and order discount, service charge, card and cash, a card tip.
    at('2026-10-31T12:05:00-04:00');
    const dine = await order(
      'dine_in',
      [
        ['steak', 2],
        ['tea', 4],
      ],
      { table_id: 't1', guest_count: 4, customer_id: 'guest', special_instructions: 'no onions' },
    );
    await call('PATCH', `/orders/${dine.id}/items/${dine.items[0].id}/discount`, {
      discount_type: 'percentage',
      discount_value: 5,
    });
    await call('PATCH', `/orders/${dine.id}/discount`, {
      discount_type: 'percentage',
      discount_value: 10,
    });
    const dineBill = await bill(dine.id);
    assert.ok(dineBill.tax_amount > 0 && dineBill.service_charge > 0, 'tax and service apply');
    at('2026-10-31T12:55:00-04:00');
    await pay(dineBill.id, { method: 'card', amount: 40, tip_amount: 8 });
    await pay(dineBill.id, {
      method: 'cash',
      amount: Math.round((dineBill.total - 40) * 100) / 100,
    });

    // Takeaway paid in cash, with a tip; one line voided after the kitchen started it.
    at('2026-10-31T13:10:00-04:00');
    const take = await order('takeaway', [
      ['soup', 3],
      ['tea', 1],
    ]);
    db.prepare("UPDATE order_items SET status = 'preparing' WHERE id = ?").run(take.items[1].id);
    await call('PATCH', `/orders/${take.id}/items/${take.items[1].id}/cancel`, {
      override_pin: '1234',
    });
    const takeBill = await bill(take.id);
    await pay(takeBill.id, { method: 'cash', amount: takeBill.total + 2, tip_amount: 2 });

    // Delivery with a delivery fee, paid by the restaurant's own method.
    at('2026-10-31T18:30:00-04:00');
    const sent = await order('delivery', [['steak', 1]], {
      customer_id: 'guest',
      delivery_address: '1 Hidden Street',
      delivery_charge: 6,
    });
    const sentBill = await bill(sent.id);
    await pay(sentBill.id, {
      method: 'Gift Voucher',
      payment_method_id: 77,
      amount: sentBill.total,
    });

    // One table, two checks; one is refunded in full, and one item of another order is refunded.
    at('2026-10-31T19:00:00-04:00');
    const shared = await order(
      'dine_in',
      [
        ['steak', 1],
        ['soup', 1],
      ],
      { table_id: 't2', guest_count: 2 },
    );
    const sharedBill = await bill(shared.id);
    const checks = (
      await call('POST', `/bills/${sharedBill.id}/split-check`, {
        checks: shared.items.map((item: any, index: number) => ({
          label: `Guest ${index + 1}`,
          items: [{ order_item_id: item.id, quantity: 1 }],
        })),
      })
    ).bills;
    await pay(checks[0].id, { method: 'card', amount: checks[0].total });
    await pay(checks[1].id, { method: 'cash', amount: checks[1].total });
    await compare('2026-10-31', 'before refunds');
    at('2026-10-31T20:15:00-04:00');
    await refund({ bill_id: checks[1].id, amount: checks[1].total });
    db.prepare("UPDATE order_items SET status = 'served' WHERE id = ?").run(take.items[0].id);
    await refund({ bill_id: takeBill.id, order_item_id: take.items[0].id });

    // Out of every number: a cancelled order and a held one. An unpaid one counts as an order only.
    const dropped = await order('takeaway', [['tea', 9]]);
    await call('PATCH', `/orders/${dropped.id}/status`, {
      status: 'cancelled',
      reason: 'left',
      override_pin: '1234',
    });
    await call('POST', '/held-orders', {
      tableId: 't3',
      items: [
        {
          id: 'line-1',
          product: { id: 'tea', name: 'Iced Tea', price: 4 },
          quantity: 50,
          unit_price: 4,
          addons: [],
          special_instructions: '',
          subtotal: 200,
        },
      ],
      guestCount: 9,
    });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM held_orders').get().n, 1, 'order is held');
    await order('online', [['tea', 2]]);

    // Past midnight but before 04:00 is still Oct 31, on both passes of the repeated 1 o'clock hour.
    for (const stamp of [
      '2026-11-01T00:30:00-04:00',
      '2026-11-01T01:30:00-04:00',
      '2026-11-01T01:30:00-05:00',
    ]) {
      at(stamp);
      const late = await bill((await order('takeaway', [['tea', 1]])).id);
      await pay(late.id, { method: 'cash', amount: late.total });
    }
    // Ordered before the day ends, paid after it.
    at('2026-11-01T03:50:00-05:00');
    const across = await bill((await order('takeaway', [['steak', 1]])).id);
    const { totals: first } = await compare('2026-10-31', 'the evening');
    at('2026-11-01T04:10:00-05:00');
    await pay(across.id, { method: 'card', amount: across.total, tip_amount: 3 });

    const { totals, x } = await compare('2026-10-31', 'the 25-hour day');
    assert.equal(totals.sales, first.sales, 'money taken after 04:00 is not on this day');
    assert.equal(totals.orders, 9, 'every order that was not cancelled');
    assert.equal(totals.guests, 6, 'dine-in guests, not the held table');
    assert.equal(totals.voids, 1, 'one voided line');
    assert.equal(totals.refunds.n, 2, 'a full and a partial refund');
    assert.equal(totals.tips, 10, 'tips apart from sales');
    near(
      sum(Object.values(totals.pay) as number[]),
      totals.sales,
      'payment methods add up to sales, split payments included',
    );
    assert.deepEqual(
      Object.keys(totals.pay).sort(),
      ['Card', 'Cash', 'Gift Voucher'],
      'readable payment names',
    );
    const charged = db
      .prepare('SELECT SUM(service_charge) AS service, SUM(delivery_charge) AS delivery FROM bills')
      .get();
    // Four takeaway bills were paid on this day; the fifth was paid after 04:00.
    near(totals.charges, charged.service + charged.delivery + 4 * 0.5, 'all charges');
    assert.ok(charged.delivery > 0 && charged.service > 0, 'both kinds of charge were used');
    assert.ok(x.taxComponents.length > 0 && totals.tax > 0, 'tax was charged');
    const perTea = across.total ? totals.hours[1] / 2 : 0;
    near(perTea, totals.hours[0], 'both passes of 1 am land in hour 1');
    assert.ok(totals.hours[12] > 0 && totals.hours[20] < 0, 'sales at noon, refunds at 8 pm');
    const hourly = hourlyReport({ date: '2026-10-31' }).hours.map((row: any) => row.sales);
    totals.hours.forEach((value: number, hour: number) =>
      near(value, hourly[hour], `hour ${hour} = hourly report`),
    );
    const next = (await compare('2026-11-01', 'the day after')).totals;
    near(next.sales, across.total, 'paid after 04:00 is the next day');
    assert.equal(next.orders, 0, 'its order was taken the day before');
    assert.equal(next.tips, 3, 'its tip is on the next day');

    // A refund given days later comes off the day of the sale, like the dashboard and the X/Z.
    at('2026-11-03T12:00:00-05:00');
    await refund({ bill_id: sentBill.id, amount: 10 });
    const later = (await compare('2026-10-31', 'after a late refund')).totals;
    near(later.sales, totals.sales - 10, 'late refund lowers the day of the sale');
    near(later.hours[18], totals.hours[18] - 10, 'in the hour the bill was paid');
    const refundDay = (await compare('2026-11-03', 'the refund day')).totals;
    assert.deepEqual(
      [refundDay.sales, refundDay.refunds.n],
      [0, 0],
      'and not the day it was given',
    );

    // The stored Z report of a closed day.
    await call('POST', '/cash-closures', {
      business_date: '2026-11-01',
      opening_float_cents: 0,
      counted_cash_cents: 0,
    });
    const z = (await call('GET', '/reports/z-report?date=2026-11-01')).zReport;
    near(next.sales, z.net_collected_cents / 100, 'sales = Z report');
    near(
      next.tips,
      (z.extras.tips.cashCents + z.extras.tips.nonCashCents) / 100,
      'tips = Z report',
    );

    // Nothing personal.
    const text = JSON.stringify([totals, next, later]);
    for (const secret of [
      'Private',
      '98765',
      'Hidden',
      'onions',
      'Test Owner',
      '4111',
      'Guest 1',
    ]) {
      assert.ok(!text.includes(secret), `"${secret}" is never in the numbers`);
    }
    assert.ok(
      totals.top.some((item: any) => item.name === 'Soup ******'),
      'long number masked',
    );
    assert.equal(safeName('Combo 12345', 'x'), 'Combo 12345', 'short numbers stay');
    assert.equal(safeName('Call 555-123-4567', 'x'), 'Call ******', 'phone number masked');
    assert.equal(safeName('  ', 'Item'), 'Item', 'an empty name has a fallback');

    // Long lists are folded, not cut, so the sums stay right.
    at('2026-11-05T12:00:00-05:00');
    for (let i = 0; i < 45; i++) {
      seedCategory(db, `c${i}`, `Group ${i}`);
      seedProduct(db, `p${i}`, `c${i}`, `Dish ${i}`, 1 + i);
      await order('takeaway', [[`p${i}`, 1]]);
    }
    const wide = buildDayTotals(db, '2026-11-05');
    assert.equal(Object.keys(wide.cats).length, 40, 'at most 40 categories');
    assert.equal(wide.top.length, 20, 'at most 20 items');
    near(
      sum(Object.values(wide.cats).map((row: any) => row.net)),
      sum(Array.from({ length: 45 }, (_, i) => 1 + i)),
      'the smallest categories are in Other',
    );
    assert.equal(wide.cats.Other.qty, 6, 'six categories folded');
    assert.ok(Buffer.byteLength(JSON.stringify(wide)) < 8_000, 'a full day stays small');
    console.log('Day totals equal the dashboard, X/Z, hourly and tips reports');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    closeDatabase();
    global.Date = RealDate;
    fs.rmSync(testDir, { recursive: true, force: true });
  }
  assert.equal(getResults().failed ?? 0, 0);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
