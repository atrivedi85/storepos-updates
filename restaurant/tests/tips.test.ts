/**
 * Tips: money rules, settings, cash drawer, refunds, and reports.
 *
 * Usage: node tests/run-electron-node-test.cjs tests/tips.test.ts
 */

const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-tips-'));
Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === 'electron')
    return { app: { isPackaged: true, getPath: () => testDir, getVersion: () => 'test' } };
  return originalLoad.apply(this, arguments as any);
};

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {
  initTestDb,
  createApp,
  startServer,
  seedOwnerUser,
  seedCategory,
  seedProduct,
  seedCustomer,
  installAndActivateTestTaxPack,
  api,
  assertOrThrow,
  assertEqualOrThrow,
  getResults,
  closeDatabase,
  now,
} = require('./helpers/test-setup');
const { getJWTSecret } = require('../main/routes/auth');
const { orderRoutes } = require('../main/routes/orders');
const { billRoutes } = require('../main/routes/bills');
const { refundRoutes } = require('../main/routes/refunds');
const { reportRoutes } = require('../main/routes/reports');
const { cashSessionRoutes } = require('../main/routes/cash-sessions');
const { cashClosureRoutes, sessionExpectedCash } = require('../main/routes/cash-closures');
const { tipReportRoutes, tipSettingsRoutes } = require('../main/routes/tips');
const { buildStaffSales } = require('../main/services/staff-sales-report');
const { localDateInTimezone } = require('../main/db');
const {
  cashTenderWithTipMinor,
  maxTipForBillMinor,
  parseTipPercentages,
  resolveTipSettings,
  tipBaseMinor,
  tipForPercentageMinor,
} = require('../shared/tips');

const PRICE = 200;

function lines(bill: any): any[] {
  return Array.isArray(bill.payment_details)
    ? bill.payment_details
    : JSON.parse(bill.payment_details || '[]');
}

async function main() {
  console.log('Tips');
  console.log('='.repeat(50));

  // ── Pure arithmetic shared by the backend and the tip step ──────────────
  assertEqualOrThrow(
    JSON.stringify(resolveTipSettings({})),
    JSON.stringify({ enabled: false, percentages: [18, 20, 22], calculationBase: 'pre_tax' }),
    'defaults: off, 18/20/22, before tax',
  );
  assertEqualOrThrow(
    JSON.stringify(parseTipPercentages('15, 18,25')),
    '[15,18,25]',
    'percentages parse',
  );
  assertEqualOrThrow(parseTipPercentages('15,18'), null, 'two percentages rejected');
  assertEqualOrThrow(parseTipPercentages([0, 18, 20]), null, 'zero percentage rejected');
  assertEqualOrThrow(parseTipPercentages([18, 18, 20]), null, 'repeated percentage rejected');
  assertEqualOrThrow(parseTipPercentages([18, 20, 101]), null, 'percentage above 100 rejected');
  const taxedBill = { totalMinor: 10800, taxMinor: 800 };
  assertEqualOrThrow(tipBaseMinor(taxedBill, 10800, 'pre_tax'), 10000, 'pre-tax base drops tax');
  assertEqualOrThrow(tipBaseMinor(taxedBill, 10800, 'post_tax'), 10800, 'post-tax base keeps tax');
  assertEqualOrThrow(tipBaseMinor(taxedBill, 5400, 'pre_tax'), 5000, 'half payment, half base');
  assertEqualOrThrow(tipForPercentageMinor(10000, 20), 2000, '20% of 100.00 is 20.00');
  assertEqualOrThrow(tipForPercentageMinor(3333, 18), 600, 'tip rounds to the minor unit');
  assertEqualOrThrow(maxTipForBillMinor(2000), 10000, 'cap is five times the bill');
  assertEqualOrThrow(cashTenderWithTipMinor(5000, 5000, 500), 5500, 'exact cash grows by the tip');
  assertEqualOrThrow(cashTenderWithTipMinor(6000, 5000, 500), 6000, 'larger tender already covers');
  assertEqualOrThrow(cashTenderWithTipMinor(2000, 5000, 300), 2300, 'part payment grows by tip');

  const db = initTestDb();
  const { authHeader, userId: ownerId } = seedOwnerUser(db);
  db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(
    bcrypt.hashSync('1234', 10),
    ownerId,
  );
  db.prepare(
    `INSERT INTO users (id, name, email, password, role, is_active, created_at, updated_at)
     VALUES ('cashier-tips', 'Tips Cashier', 'cashier-tips@test.local', 'x', 'cashier', 1, ?, ?)`,
  ).run(now(), now());
  const cashierHeader = {
    Authorization: `Bearer ${jwt.sign(
      { userId: 'cashier-tips', email: 'cashier-tips@test.local', role: 'cashier' },
      getJWTSecret(),
      { expiresIn: '1h' },
    )}`,
  };
  seedCategory(db, 'cat-tips', 'Tips Menu');
  seedProduct(db, 'prod-tips', 'cat-tips', 'Burger', PRICE, { cb_percent: 10 });
  seedCustomer(db, 'cust-tips', 'Tip Customer', '9876500000');
  db.prepare(
    "INSERT INTO payment_methods (name, is_active, sort_order, created_at, updated_at) VALUES ('Voucher', 1, 10, ?, ?)",
  ).run(now(), now());

  const app = createApp({
    '/api/orders': orderRoutes,
    '/api/bills': billRoutes,
    '/api/refunds': refundRoutes,
    '/api/settings/tips': tipSettingsRoutes,
    '/api/reports/tips': tipReportRoutes,
    '/api/reports': reportRoutes,
    '/api/cash-sessions': cashSessionRoutes,
    '/api/cash-closures': cashClosureRoutes,
  });
  const { baseUrl, server } = await startServer(app);
  const post = (url: string, body: unknown, headers: Record<string, string> = authHeader) =>
    api(baseUrl, url, { method: 'POST', body, headers });
  const get = (url: string, headers: Record<string, string> = authHeader) =>
    api(baseUrl, url, { headers });

  async function newBill(quantity = 1, customerId?: string, headers = authHeader) {
    const order = await post(
      '/api/orders',
      {
        type: 'takeaway',
        items: [{ product_id: 'prod-tips', quantity }],
        ...(customerId ? { customer_id: customerId } : {}),
      },
      headers,
    );
    assertEqualOrThrow(order.status, 201, 'order created');
    const bill = await post('/api/bills/generate', { order_id: order.data.order.id }, headers);
    assertEqualOrThrow(bill.status, 201, 'bill created');
    return { order: order.data.order, bill: bill.data.bill };
  }
  const salesSnapshot = async () => {
    const summary = await get('/api/reports/financial-summary');
    assertEqualOrThrow(summary.status, 200, 'financial summary loads');
    return JSON.stringify(summary.data);
  };

  try {
    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Tips off (default): nothing changes ───');
    const initial = await get('/api/settings/tips');
    assertEqualOrThrow(initial.status, 200, 'settings readable');
    assertEqualOrThrow(initial.data.tips.enabled, false, 'tips are off by default');
    assertEqualOrThrow(initial.data.tips.percentages.join(','), '18,20,22', 'default percentages');
    assertEqualOrThrow(initial.data.tips.calculation_base, 'pre_tax', 'default base is before tax');
    const cashierRead = await get('/api/settings/tips', cashierHeader);
    assertEqualOrThrow(cashierRead.status, 200, 'cashier can read tip settings');

    const off = await newBill();
    const rejectedOff = await post(`/api/bills/${off.bill.id}/payment`, {
      method: 'card',
      amount: off.bill.total,
      tip_amount: 20,
    });
    assertEqualOrThrow(rejectedOff.status, 400, 'tip is refused while tips are off');
    assertEqualOrThrow(
      rejectedOff.data.display_code,
      'payment_input_invalid',
      'known display code',
    );
    const untouched = db.prepare('SELECT * FROM bills WHERE id = ?').get(off.bill.id) as any;
    assertEqualOrThrow(untouched.payment_status, 'unpaid', 'refused tip writes no payment');
    assertEqualOrThrow(untouched.tip_amount, 0, 'refused tip stores no tip');
    const paidOff = await post(`/api/bills/${off.bill.id}/payment`, {
      method: 'cash',
      amount: off.bill.total + 50,
      tip_amount: 0,
    });
    assertEqualOrThrow(paidOff.status, 200, 'zero tip is an ordinary payment');
    assertEqualOrThrow(paidOff.data.bill.tip_amount, 0, 'bill carries no tip');
    const offLine = lines(paidOff.data.bill)[0];
    assertOrThrow(!('tip_amount' in offLine), 'ledger line has no tip field without a tip');
    assertEqualOrThrow(offLine.change_amount, 50, 'change is unchanged without a tip');
    const offOrder = await get(`/api/orders/${off.order.id}`);
    assertEqualOrThrow(offOrder.data.order.tip_amount, 0, 'order reports a zero tip');
    const offReport = await get('/api/reports/tips');
    assertEqualOrThrow(offReport.status, 200, 'tips report loads with tips off');
    assertEqualOrThrow(offReport.data.tips.total, 0, 'tips report is empty');
    assertEqualOrThrow(offReport.data.staff.length, 0, 'no staff tip rows');
    const offExport = await (globalThis as any).fetch(
      `${baseUrl}/api/reports/daily-sales/export?format=csv&part=payments&date=${localDateInTimezone(
        new Date(),
        'Asia/Kolkata',
      )}`,
      { headers: authHeader },
    );
    assertOrThrow(
      !(await offExport.text()).includes('tip_amount'),
      'payments export has no tip column without tips',
    );
    const offX = await get('/api/reports/x-report');
    assertEqualOrThrow(offX.status, 200, 'X report loads');
    assertOrThrow(!('tips' in offX.data.xReport.extras), 'X report has no tips entry without tips');
    assertEqualOrThrow(
      offX.data.xReport.expectedCashCents,
      Math.round(off.bill.total * 100),
      'expected cash is cash sales only',
    );

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Settings ───');
    const cashierWrite = await api(baseUrl, '/api/settings/tips', {
      method: 'PUT',
      body: { enabled: true },
      headers: cashierHeader,
    });
    assertEqualOrThrow(cashierWrite.status, 403, 'cashier cannot change tip settings');
    const put = (body: unknown) =>
      api(baseUrl, '/api/settings/tips', { method: 'PUT', body, headers: authHeader });
    assertEqualOrThrow((await put({ percentages: [18, 20] })).status, 400, 'two percentages');
    assertEqualOrThrow((await put({ percentages: [18, 20, 150] })).status, 400, 'over 100');
    assertEqualOrThrow((await put({ calculation_base: 'net' })).status, 400, 'unknown base');
    assertEqualOrThrow((await put({ enabled: 'yes' })).status, 400, 'non-boolean enabled');
    const stillOff = await get('/api/settings/tips');
    assertEqualOrThrow(stillOff.data.tips.enabled, false, 'rejected updates change nothing');
    const saved = await put({
      enabled: true,
      percentages: [15, 20, 25],
      calculation_base: 'post_tax',
    });
    assertEqualOrThrow(saved.status, 200, 'owner saves tip settings');
    assertEqualOrThrow(saved.data.tips.percentages.join(','), '15,20,25', 'percentages saved');
    assertEqualOrThrow(saved.data.tips.calculation_base, 'post_tax', 'base saved');
    const audit = db
      .prepare(`SELECT COUNT(*) AS c FROM audit_log WHERE action = 'settings.updated'`)
      .get() as { c: number };
    assertOrThrow(audit.c > 0, 'settings change is audited');
    await put({ percentages: [18, 20, 22], calculation_base: 'pre_tax' });
    const salesBefore = await salesSnapshot();

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Card tip ───');
    const card = await newBill();
    const total = card.bill.total;
    const cardPay = await post(
      `/api/bills/${card.bill.id}/payment`,
      { method: 'card', amount: total, tip_amount: 40 },
      cashierHeader,
    );
    assertEqualOrThrow(cardPay.status, 200, 'card payment with a tip is accepted');
    assertEqualOrThrow(cardPay.data.bill.payment_status, 'paid', 'bill is paid');
    assertEqualOrThrow(cardPay.data.bill.total, total, 'tip is not part of the bill total');
    assertEqualOrThrow(cardPay.data.bill.paid_amount, total, 'paid amount excludes the tip');
    assertEqualOrThrow(cardPay.data.bill.balance, 0, 'balance is zero');
    assertEqualOrThrow(cardPay.data.bill.tip_amount, 40, 'bill reports its tip');
    assertEqualOrThrow(cardPay.data.bill.tax_amount, card.bill.tax_amount, 'tip is not taxed');
    assertEqualOrThrow(
      cardPay.data.bill.discount_amount,
      card.bill.discount_amount,
      'tip is not discounted',
    );
    const cardLine = lines(cardPay.data.bill)[0];
    assertEqualOrThrow(cardLine.amount, total, 'ledger amount is the bill portion');
    assertEqualOrThrow(cardLine.tip_amount, 40, 'ledger line carries the tip');
    assertEqualOrThrow(cardLine.collected_by, 'cashier-tips', 'tip is tied to who took payment');
    const cardOrder = await get(`/api/orders/${card.order.id}`);
    assertEqualOrThrow(cardOrder.data.order.total, card.order.total, 'order total is unchanged');
    assertEqualOrThrow(cardOrder.data.order.tip_amount, 40, 'order reports its total tip');

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Cash tip: change is worked out after the tip ───');
    const cash = await newBill();
    const cashPay = await post(`/api/bills/${cash.bill.id}/payment`, {
      method: 'cash',
      amount: total + 100,
      tip_amount: 30,
    });
    assertEqualOrThrow(cashPay.status, 200, 'cash payment with a tip is accepted');
    const cashLine = lines(cashPay.data.bill)[0];
    assertEqualOrThrow(cashLine.amount, total, 'cash applied to the bill');
    assertEqualOrThrow(cashLine.tendered_amount, total + 100, 'cash handed over');
    assertEqualOrThrow(cashLine.tip_amount, 30, 'cash tip');
    assertEqualOrThrow(cashLine.change_amount, 70, 'change = tendered - tip - bill');
    assertEqualOrThrow(cashPay.data.bill.paid_amount, total, 'paid amount excludes the cash tip');

    const exact = await newBill();
    const exactPay = await post(`/api/bills/${exact.bill.id}/payment`, {
      method: 'cash',
      tip_amount: 25,
    });
    assertEqualOrThrow(exactPay.status, 200, 'omitted cash amount settles balance plus tip');
    const exactLine = lines(exactPay.data.bill)[0];
    assertEqualOrThrow(exactLine.tendered_amount, total + 25, 'exact tender includes the tip');
    assertEqualOrThrow(exactLine.change_amount, 0, 'no change on an exact tender');
    assertEqualOrThrow(exactPay.data.bill.payment_status, 'paid', 'exact tender pays the bill');

    const short = await newBill();
    const tipOnly = await post(`/api/bills/${short.bill.id}/payment`, {
      method: 'cash',
      amount: 20,
      tip_amount: 20,
    });
    assertEqualOrThrow(tipOnly.status, 400, 'cash that only covers the tip is refused');
    const belowTip = await post(`/api/bills/${short.bill.id}/payment`, {
      method: 'cash',
      amount: 10,
      tip_amount: 20,
    });
    assertEqualOrThrow(belowTip.status, 400, 'cash below the tip is refused');
    const partial = await post(`/api/bills/${short.bill.id}/payment`, {
      method: 'cash',
      amount: 70,
      tip_amount: 20,
    });
    assertEqualOrThrow(partial.status, 200, 'part payment in cash with a tip');
    assertEqualOrThrow(partial.data.bill.paid_amount, 50, 'bill gets tender minus tip');
    assertEqualOrThrow(partial.data.bill.balance, total - 50, 'balance drops by the bill part');
    assertEqualOrThrow(partial.data.bill.payment_status, 'partial', 'bill stays partial');
    assertEqualOrThrow(lines(partial.data.bill)[0].change_amount, 0, 'no change on a part payment');

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Bounds and refusals ───');
    const reject = async (body: Record<string, unknown>, label: string) => {
      const res = await post(`/api/bills/${short.bill.id}/payment`, body);
      assertEqualOrThrow(res.status, 400, label);
    };
    await reject({ method: 'card', amount: 10, tip_amount: -5 }, 'negative tip refused');
    await reject({ method: 'card', amount: 10, tip_amount: '1.234' }, 'too many decimals refused');
    await reject({ method: 'card', amount: 10, tip_amount: 'abc' }, 'non-numeric tip refused');
    await reject({ method: 'card', amount: 10, tip_amount: {} }, 'object tip refused');
    const sameBillAfter = db.prepare('SELECT * FROM bills WHERE id = ?').get(short.bill.id) as any;
    assertEqualOrThrow(sameBillAfter.paid_amount, 50, 'refused payments write nothing');
    assertEqualOrThrow(sameBillAfter.tip_amount, 20, 'refused payments store no tip');

    const limit = await newBill();
    const overLimit = await post(`/api/bills/${limit.bill.id}/payment`, {
      method: 'card',
      amount: 10,
      tip_amount: total * 5 + 0.01,
    });
    assertEqualOrThrow(overLimit.status, 400, 'tip above five times the bill refused');
    const atLimit = await post(`/api/bills/${limit.bill.id}/payment`, {
      method: 'card',
      amount: 10,
      tip_amount: total * 5 - 1,
    });
    assertEqualOrThrow(atLimit.status, 200, 'large tip inside the limit is accepted');
    const pastLimit = await post(`/api/bills/${limit.bill.id}/payment`, {
      method: 'card',
      amount: 10,
      tip_amount: 1.01,
    });
    assertEqualOrThrow(pastLimit.status, 400, 'limit counts tips already on the bill');
    const toLimit = await post(`/api/bills/${limit.bill.id}/payment`, {
      method: 'card',
      amount: 10,
      tip_amount: 1,
    });
    assertEqualOrThrow(toLimit.status, 200, 'tips may add up to exactly the limit');
    assertEqualOrThrow(toLimit.data.bill.tip_amount, total * 5, 'bill tip is the running sum');

    const paidBillTip = await post(`/api/bills/${card.bill.id}/payment`, {
      method: 'card',
      tip_amount: 5,
    });
    assertEqualOrThrow(paidBillTip.status, 400, 'a tip cannot be added to a paid bill');
    assertEqualOrThrow(
      (db.prepare('SELECT tip_amount FROM bills WHERE id = ?').get(card.bill.id) as any).tip_amount,
      40,
      'paid bill tip is untouched',
    );

    const wallet = await newBill(1, 'cust-tips');
    db.prepare(
      `INSERT INTO loyalty_ledger (customer_id, type, amount, description, created_at, updated_at)
       VALUES ('cust-tips', 'credit', 100000, 'seed', ?, ?)`,
    ).run(now(), now());
    const walletTip = await post(`/api/bills/${wallet.bill.id}/payments`, {
      payments: [{ method: 'wallet', amount: 50, tip_amount: 5 }],
    });
    assertEqualOrThrow(walletTip.status, 400, 'loyalty points cannot pay a tip');

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Loyalty ignores tips ───');
    db.prepare(
      `INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('loyalty_enabled', 'true', ?)`,
    ).run(now());
    db.prepare(
      `INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('global_cashback_percent', '10', ?)`,
    ).run(now());
    const plain = await newBill(1, 'cust-tips');
    const plainPay = await post(`/api/bills/${plain.bill.id}/payment`, {
      method: 'card',
      amount: total,
    });
    const tipped = await newBill(1, 'cust-tips');
    const tippedPay = await post(`/api/bills/${tipped.bill.id}/payment`, {
      method: 'card',
      amount: total,
      tip_amount: 100,
    });
    assertEqualOrThrow(tippedPay.status, 200, 'tipped loyalty payment accepted');
    assertOrThrow(plainPay.data.loyaltyPointsEarned > 0, 'loyalty earns on the bill');
    assertEqualOrThrow(
      tippedPay.data.loyaltyPointsEarned,
      plainPay.data.loyaltyPointsEarned,
      'a tip earns no extra loyalty points',
    );
    db.prepare(`UPDATE settings SET value = 'false' WHERE key = 'loyalty_enabled'`).run();

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Split payment: a tip on each tender ───');
    const split = await newBill(2);
    const splitTotal = split.bill.total;
    const splitPay = await post(`/api/bills/${split.bill.id}/payments`, {
      payments: [
        { method: 'card', amount: splitTotal - 150, tip_amount: 30, transaction_id: 'TIP-CARD-1' },
        { method: 'cash', amount: 200, tip_amount: 20 },
      ],
    });
    assertEqualOrThrow(splitPay.status, 200, 'split payment with two tips accepted');
    assertEqualOrThrow(splitPay.data.bill.payment_status, 'paid', 'split bill is paid');
    assertEqualOrThrow(splitPay.data.bill.paid_amount, splitTotal, 'paid amount is the bill only');
    assertEqualOrThrow(splitPay.data.bill.tip_amount, 50, 'bill tip is the sum of both tenders');
    const [splitCard, splitCash] = lines(splitPay.data.bill);
    assertEqualOrThrow(splitCard.tip_amount, 30, 'card tender keeps its tip');
    assertEqualOrThrow(splitCash.tip_amount, 20, 'cash tender keeps its tip');
    assertEqualOrThrow(splitCash.amount, 150, 'cash applied to the bill');
    assertEqualOrThrow(splitCash.change_amount, 30, 'cash change after tip and bill');
    const replay = await post(`/api/bills/${split.bill.id}/payments`, {
      payments: [
        { method: 'card', amount: splitTotal - 150, tip_amount: 99, transaction_id: 'TIP-CARD-1' },
      ],
    });
    assertEqualOrThrow(replay.status, 409, 'same card reference with another tip is a conflict');

    const keyed = await newBill();
    const keyedBody = { method: 'card', amount: total, tip_amount: 12 };
    const keyHeaders = { ...authHeader, 'Idempotency-Key': 'tips-replay-key-1' };
    const first = await post(`/api/bills/${keyed.bill.id}/payment`, keyedBody, keyHeaders);
    const second = await post(`/api/bills/${keyed.bill.id}/payment`, keyedBody, keyHeaders);
    assertEqualOrThrow(first.status, 200, 'keyed tip payment accepted');
    assertEqualOrThrow(second.status, 200, 'keyed replay returns the committed response');
    assertEqualOrThrow(second.data.bill.tip_amount, 12, 'replay does not add the tip twice');
    assertEqualOrThrow(lines(second.data.bill).length, 1, 'replay writes no second line');
    const changedTip = await post(
      `/api/bills/${keyed.bill.id}/payment`,
      { ...keyedBody, tip_amount: 13 },
      keyHeaders,
    );
    assertEqualOrThrow(changedTip.status, 409, 'same key with another tip is a conflict');

    const custom = await newBill();
    const customPay = await post(`/api/bills/${custom.bill.id}/payment`, {
      method: 'Voucher',
      amount: total,
      tip_amount: 8,
    });
    assertEqualOrThrow(customPay.status, 200, 'custom method can carry a tip');

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Correcting the payment method carries the tip ───');
    const correct = (method: string) =>
      api(baseUrl, `/api/bills/${custom.bill.id}/payments/0/method`, {
        method: 'PATCH',
        body: { method, reason: 'Wrong button', approver_id: ownerId, override_pin: '1234' },
        headers: authHeader,
      });
    const tipSplit = async () => (await get('/api/reports/tips')).data.tips;
    const beforeCorrection = await tipSplit();
    const toCash = await correct('cash');
    assertEqualOrThrow(toCash.status, 200, 'voucher corrected to cash');
    const cashedLine = lines(toCash.data.bill)[0];
    assertEqualOrThrow(cashedLine.tip_amount, 8, 'corrected line keeps its tip');
    assertEqualOrThrow(cashedLine.tendered_amount, total + 8, 'cash tendered covers bill and tip');
    assertEqualOrThrow(cashedLine.change_amount, 0, 'no change on a corrected line');
    const duringCorrection = await tipSplit();
    assertEqualOrThrow(duringCorrection.cash, beforeCorrection.cash + 8, 'tip joins cash tips');
    assertEqualOrThrow(duringCorrection.total, beforeCorrection.total, 'total tips unchanged');
    assertEqualOrThrow((await correct('card')).status, 200, 'and back to a non-cash method');
    assertEqualOrThrow((await tipSplit()).cash, beforeCorrection.cash, 'tip leaves cash tips');

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Sales figures never include tips ───');
    const tipsTaken = { cash: 30 + 25 + 20 + 20, nonCash: 40 + 100 + 30 + 12 + 8 + PRICE * 5 };
    const billsPaid = db
      .prepare(`SELECT COALESCE(SUM(paid_amount), 0) AS paid FROM bills WHERE paid_at IS NOT NULL`)
      .get() as { paid: number };
    const summary = await get('/api/reports/financial-summary');
    assertOrThrow(
      JSON.stringify(summary.data) !== salesBefore,
      'sales report moved with new sales',
    );
    const expectedGross = billsPaid.paid;
    assertEqualOrThrow(
      summary.data.financialSummary.grossCollected,
      expectedGross,
      'gross sales are bill payments only, no tips mixed in',
    );
    const methodTotal = summary.data.financialSummary.paymentMethods.reduce(
      (sum: number, row: any) => sum + Number(row.total || 0),
      0,
    );
    assertEqualOrThrow(methodTotal, expectedGross, 'payment-method totals exclude tips');
    const today = localDateInTimezone(new Date(), 'Asia/Kolkata');
    const staffSales = buildStaffSales(db, {
      from: today,
      to: today,
      timezone: 'Asia/Kolkata',
      businessDayStart: '00:00',
      minorFactor: 100,
    });
    assertEqualOrThrow(
      staffSales.collected_cents,
      Math.round(expectedGross * 100),
      'staff sales exclude tips',
    );

    const exported = await (globalThis as any).fetch(
      `${baseUrl}/api/reports/daily-sales/export?date=${today}&format=csv&part=payments`,
      { headers: authHeader },
    );
    assertEqualOrThrow(exported.status, 200, 'daily sales payments export loads');
    const exportRows = (await exported.text()).trim().split(/\r?\n/);
    const columns = exportRows[0].replace(/^\uFEFF/, '').split(',');
    const column = (name: string) =>
      exportRows
        .slice(1)
        .reduce(
          (sum: number, row: string) => sum + Number(row.split(',')[columns.indexOf(name)]),
          0,
        );
    assertOrThrow(columns.includes('tip_amount'), 'export lists tips in their own column');
    assertEqualOrThrow(column('amount'), expectedGross, 'exported amounts exclude tips');
    assertEqualOrThrow(
      column('tip_amount'),
      tipsTaken.cash + tipsTaken.nonCash - PRICE * 5 - 20,
      'exported tips cover every payment on a paid bill',
    );

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Tips report: cash versus card, per staff member ───');
    const report = await get('/api/reports/tips');
    assertEqualOrThrow(report.status, 200, 'tips report loads');
    assertEqualOrThrow(report.data.tips.cash, tipsTaken.cash, 'cash tips total');
    assertEqualOrThrow(report.data.tips.non_cash, tipsTaken.nonCash, 'card and other tips total');
    assertEqualOrThrow(
      report.data.tips.total,
      tipsTaken.cash + tipsTaken.nonCash,
      'tips total is cash plus non-cash',
    );
    const byStaff = new Map<string, any>(report.data.staff.map((row: any) => [row.staff_id, row]));
    assertEqualOrThrow(byStaff.get('cashier-tips')?.tips, 40, 'cashier is credited their tip');
    assertEqualOrThrow(byStaff.get('cashier-tips')?.name, 'Tips Cashier', 'staff name resolved');
    assertEqualOrThrow(
      byStaff.get(ownerId)?.tips,
      tipsTaken.cash + tipsTaken.nonCash - 40,
      'owner is credited the tips on payments they took',
    );
    assertEqualOrThrow(byStaff.get(ownerId)?.cash_tips, tipsTaken.cash, 'staff cash tips');
    const cashierReport = await get('/api/reports/tips', cashierHeader);
    assertEqualOrThrow(cashierReport.status, 403, 'tips report needs the reports.view permission');
    const otherDay = await get('/api/reports/tips?from=2020-01-01&to=2020-01-02');
    assertEqualOrThrow(otherDay.data.tips.total, 0, 'another date range has no tips');

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Refund: the tip is never refunded ───');
    const overRefund = await post('/api/refunds', {
      bill_id: card.bill.id,
      amount: total + 40,
      method: 'card',
      approver_id: ownerId,
      override_pin: '1234',
    });
    assertOrThrow(overRefund.status >= 400, 'refund cannot reach into the tip');
    const fullRefund = await post('/api/refunds', {
      bill_id: card.bill.id,
      amount: total,
      method: 'card',
      approver_id: ownerId,
      override_pin: '1234',
    });
    assertEqualOrThrow(fullRefund.status, 201, 'full refund of the bill succeeds');
    const refunded = db.prepare('SELECT * FROM bills WHERE id = ?').get(card.bill.id) as any;
    assertEqualOrThrow(refunded.payment_status, 'refunded', 'bill is refunded');
    assertEqualOrThrow(refunded.tip_amount, 40, 'refund leaves the tip in place');
    const refundRow = db
      .prepare('SELECT SUM(amount_cents) AS cents FROM refunds WHERE bill_id = ?')
      .get(card.bill.id) as { cents: number };
    assertEqualOrThrow(refundRow.cents, Math.round(total * 100), 'refund equals the bill only');
    const afterRefund = await get('/api/reports/tips');
    assertEqualOrThrow(
      afterRefund.data.tips.total,
      tipsTaken.cash + tipsTaken.nonCash,
      'tips report is unchanged by the refund',
    );

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Cash drawer: day figures ───');
    const dayX = await get('/api/reports/x-report');
    assertEqualOrThrow(dayX.status, 200, 'day X report loads');
    const cashLinesCents = Math.round(
      (
        db
          .prepare(
            `SELECT COALESCE(SUM(CAST(json_extract(je.value, '$.amount') AS REAL)), 0) AS cash
             FROM bills b, json_each(b.payment_details) je
             WHERE json_extract(je.value, '$.method') = 'cash'`,
          )
          .get() as { cash: number }
      ).cash * 100,
    );
    assertEqualOrThrow(
      dayX.data.xReport.expectedCashCents,
      cashLinesCents + tipsTaken.cash * 100,
      'expected cash = cash sales + cash tips (card tips stay out)',
    );
    assertEqualOrThrow(
      dayX.data.xReport.extras.tips.cashCents,
      tipsTaken.cash * 100,
      'X cash tips',
    );
    assertEqualOrThrow(
      dayX.data.xReport.extras.tips.nonCashCents,
      tipsTaken.nonCash * 100,
      'X card and other tips',
    );
    const xCsv = await (globalThis as any).fetch(
      `${baseUrl}/api/reports/x-report/export?format=csv`,
      {
        headers: authHeader,
      },
    );
    const xCsvText = await xCsv.text();
    assertOrThrow(xCsvText.includes('Cash Tips'), 'X export lists cash tips');
    assertOrThrow(xCsvText.includes('Card and Other Tips'), 'X export lists card tips');

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Cash drawer: shift close balances with tips ───');
    const opened = await post(
      '/api/cash-sessions/open',
      { opening_float_cents: 10000 },
      cashierHeader,
    );
    assertEqualOrThrow(opened.status, 200, 'cashier opens a shift');
    const sessionId = opened.data.id;
    const shiftCash = await newBill(1, undefined, cashierHeader);
    await post(
      `/api/bills/${shiftCash.bill.id}/payment`,
      { method: 'cash', amount: total + 50, tip_amount: 15 },
      cashierHeader,
    );
    const shiftCard = await newBill(1, undefined, cashierHeader);
    await post(
      `/api/bills/${shiftCard.bill.id}/payment`,
      { method: 'card', amount: total, tip_amount: 33 },
      cashierHeader,
    );
    const expectedShiftCents = 10000 + Math.round(total * 100) + 1500;
    const current = await get('/api/cash-sessions/current', cashierHeader);
    assertEqualOrThrow(
      current.data.expected_cash_cents,
      expectedShiftCents,
      'shift expected cash = float + cash sale + cash tip',
    );
    const sessionRow = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(sessionId);
    assertEqualOrThrow(
      sessionExpectedCash(db, sessionRow, now()),
      expectedShiftCents,
      'shared expected-cash formula agrees',
    );
    const shiftX = await get(`/api/reports/x-report?session_id=${sessionId}`, cashierHeader);
    assertEqualOrThrow(shiftX.status, 200, 'shift X report loads');
    assertEqualOrThrow(shiftX.data.xReport.extras.tips.cashCents, 1500, 'shift X cash tips');
    assertEqualOrThrow(shiftX.data.xReport.extras.tips.nonCashCents, 3300, 'shift X card tips');
    const closed = await post(
      `/api/cash-sessions/${sessionId}/close`,
      { counted_cash_cents: expectedShiftCents },
      cashierHeader,
    );
    assertEqualOrThrow(closed.status, 200, 'shift closes');
    assertEqualOrThrow(closed.data.variance_cents, 0, 'drawer balances when cash tips are counted');
    const shiftClosure = db
      .prepare('SELECT * FROM cash_closures WHERE id = ?')
      .get(closed.data.closure_id) as any;
    const shiftExtras = JSON.parse(shiftClosure.extras_json);
    assertEqualOrThrow(shiftExtras.tips.cashCents, 1500, 'shift close stores its cash tips');
    assertEqualOrThrow(shiftExtras.tips.nonCashCents, 3300, 'shift close stores its card tips');
    assertEqualOrThrow(
      shiftClosure.gross_collected_cents,
      Math.round(total * 200),
      'shift sales exclude tips',
    );

    // ═════════════════════════════════════════════════════════════════════
    console.log('\n─── Cash drawer: day close balances with tips ───');
    const beforeClose = await get('/api/reports/x-report');
    const dayExpected = beforeClose.data.xReport.expectedCashCents;
    const allCashTips = tipsTaken.cash * 100 + 1500;
    const allOtherTips = tipsTaken.nonCash * 100 + 3300;
    const dayClose = await post('/api/cash-closures', {
      business_date: today,
      opening_float_cents: 10000,
      counted_cash_cents: dayExpected + 10000,
    });
    assertEqualOrThrow(dayClose.status, 201, 'day closes');
    const dayRow = db
      .prepare(`SELECT * FROM cash_closures WHERE scope = 'day' AND business_date = ?`)
      .get(today) as any;
    assertEqualOrThrow(dayRow.variance_cents, 0, 'day drawer balances with cash tips');
    const dayExtras = JSON.parse(dayRow.extras_json);
    assertEqualOrThrow(dayExtras.tips.cashCents, allCashTips, 'day close stores cash tips');
    assertEqualOrThrow(dayExtras.tips.nonCashCents, allOtherTips, 'day close stores card tips');
    const allPaid = db
      .prepare(`SELECT COALESCE(SUM(paid_amount), 0) AS paid FROM bills WHERE paid_at IS NOT NULL`)
      .get() as {
      paid: number;
    };
    assertEqualOrThrow(
      dayRow.gross_collected_cents,
      Math.round(allPaid.paid * 100),
      'day sales exclude tips',
    );
    const zReport = await get(`/api/reports/z-report?date=${today}`);
    assertEqualOrThrow(zReport.status, 200, 'Z report loads');
    assertOrThrow(
      JSON.stringify(zReport.data).includes(`"cashCents":${allCashTips}`),
      'Z report shows the stored cash tips',
    );
  } finally {
    server.close();
    closeDatabase();
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch {}
  }

  const { passed, failed, total } = getResults();
  console.log('\n' + '='.repeat(50));
  console.log(`${passed}/${total} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err: any) => {
  console.error('Test runner error:', err);
  process.exit(1);
});
