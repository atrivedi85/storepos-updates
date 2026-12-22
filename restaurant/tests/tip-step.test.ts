/**
 * Tips outside the payment API: the checkout tip step's arithmetic, and the
 * tip / total-paid rows on receipts and X/Z reports.
 *
 * Usage: tsx --tsconfig tests/tsconfig.json -r ./tests/register-tsx.cjs tests/tip-step.test.ts
 */
import assert from 'node:assert/strict';

import {
  buildBillDocument,
  buildZReportDocument,
  getBlock,
  paymentDisplayRows,
  paymentTenderFields,
  totalPaidWithTips,
  zExtrasSnapshot,
  type PrintContext,
} from '../shared/print';
import { DEFAULT_TIP_SETTINGS, type TipSettings } from '../shared/tips';
import {
  applyTipToAttempt,
  billMoneyMinor,
  planTipStep,
  remainingTipLimitMinor,
  suggestTips,
  type PendingPaymentAttempt,
} from '../frontend/src/lib/tip-step';
import {
  buildBillPrintData,
  renderBillDocumentToClassicLines,
} from '../main/printers/document-classic';
import { renderBillDocumentToCompactLines } from '../main/printers/document-compact';
import { buildParityFixtures } from './print-parity.test';

let passed = 0;
function ok(message: string): void {
  passed++;
  console.log(`  ✓ ${message}`);
}

const attempt = (lines: PendingPaymentAttempt['lines']): PendingPaymentAttempt => ({
  billId: 1,
  key: 'k',
  operationId: null,
  zeroBalance: false,
  lines,
  customerId: null,
});

console.log('\n▶ Tip step arithmetic');
{
  // A 108.00 bill (8.00 tax) paid in full by card.
  const card = attempt([{ method: 'card', amount: 108 }]);
  const plan = planTipStep(card.lines, 10800, 100);
  assert(plan, 'a card payment can carry a tip');
  assert.equal(plan.paymentMinor, 10800);
  assert.deepEqual(plan.targets, [{ index: 0, isCash: false, appliedMinor: 10800 }]);
  const bill = { totalMinor: 10800, taxMinor: 800 };
  assert.deepEqual(
    suggestTips(DEFAULT_TIP_SETTINGS, bill, plan.paymentMinor, 54000).map((s) => s.tipMinor),
    [1800, 2000, 2200],
    'default suggestions are 18/20/22% of the amount before tax',
  );
  const postTax: TipSettings = {
    enabled: true,
    percentages: [10, 15, 20],
    calculationBase: 'post_tax',
  };
  assert.deepEqual(
    suggestTips(postTax, bill, plan.paymentMinor, 54000).map((s) => s.tipMinor),
    [1080, 1620, 2160],
    'after-tax suggestions use the full payment',
  );
  assert.deepEqual(
    suggestTips(postTax, bill, plan.paymentMinor, 1500).map((s) => s.tipMinor),
    [1080, 1500, 1500],
    'suggestions never exceed the room left under the limit',
  );
  ok('suggested tips follow the percentages and the before/after tax setting');

  const tipped = applyTipToAttempt(card, plan.targets[0], 2000, 100);
  assert.deepEqual(tipped.lines, [{ method: 'card', amount: 108, tip_amount: 20 }]);
  assert.equal(billMoneyMinor(tipped.lines, 100), 10800, 'the card tip is not bill money');
  assert.equal(applyTipToAttempt(card, plan.targets[0], 0, 100), card, 'no tip leaves the request');
  ok('a card tip rides beside the amount, never inside it');

  // Cash: exact tender grows by the tip; a larger tender already covers it.
  const exact = attempt([{ method: 'cash', amount: 50 }]);
  const exactPlan = planTipStep(exact.lines, 5000, 100)!;
  const exactTipped = applyTipToAttempt(exact, exactPlan.targets[0], 500, 100);
  assert.deepEqual(exactTipped.lines, [{ method: 'cash', amount: 55, tip_amount: 5 }]);
  assert.equal(billMoneyMinor(exactTipped.lines, 100), 5000, 'the extra cash is the tip');
  const over = attempt([{ method: 'cash', amount: 60 }]);
  const overPlan = planTipStep(over.lines, 5000, 100)!;
  assert.equal(overPlan.paymentMinor, 5000, 'cash pays only what is owed');
  const overTipped = applyTipToAttempt(over, overPlan.targets[0], 500, 100);
  assert.deepEqual(overTipped.lines, [{ method: 'cash', amount: 60, tip_amount: 5 }]);
  assert.equal(billMoneyMinor(overTipped.lines, 100), 5500, 'change falls from 10 to 5');
  ok('a cash tender grows only when it no longer covers the tip');

  // Split: card 30 + wallet 5 + cash 20 on a 50.00 balance (cash pays the last 15.00).
  const split = attempt([
    { method: 'card', amount: 30, transaction_id: 'T1' },
    { method: 'wallet', amount: 5 },
    { method: 'cash', amount: 20 },
  ]);
  const splitPlan = planTipStep(split.lines, 5000, 100)!;
  assert.equal(splitPlan.paymentMinor, 5000);
  assert.deepEqual(
    splitPlan.targets.map((target) => [target.index, target.isCash, target.appliedMinor]),
    [
      [0, false, 3000],
      [2, true, 1500],
    ],
    'loyalty points cannot carry a tip; cash is applied after non-cash',
  );
  assert.equal(splitPlan.defaultIndex, 0, 'the card line is offered first');
  const onCash = applyTipToAttempt(split, splitPlan.targets[1], 400, 100);
  assert.equal(onCash.lines[2].tip_amount, 4);
  assert.equal(onCash.lines[2].amount, 20, 'cash of 20 covers 15 owed plus a 4 tip');
  assert.equal(onCash.lines[0].tip_amount, undefined);
  assert.equal(onCash.lines[0].transaction_id, 'T1', 'other fields are untouched');
  ok('split payments pick which tender carries the tip');

  assert.equal(planTipStep([{ method: 'wallet', amount: 10 }], 5000, 100), null);
  assert.equal(planTipStep([{ method: 'cash', amount: null }], 0, 100), null);
  assert.equal(remainingTipLimitMinor(2000, 0), 10000);
  assert.equal(remainingTipLimitMinor(2000, 9500), 500);
  assert.equal(remainingTipLimitMinor(2000, 20000), 0);
  ok('nothing to tip on, and the limit, are handled');
}

console.log('\n▶ Receipt rows');
{
  assert.deepEqual(paymentTenderFields({ tendered_amount: 60, change_amount: 5, tip_amount: 5 }), {
    tendered: 60,
    change: 5,
    tip: 5,
  });
  assert.deepEqual(paymentTenderFields({ tip_amount: 0 }), {}, 'a zero tip is no tip');
  assert.deepEqual(paymentTenderFields({ tip_amount: 'x' }), {});
  assert.equal(totalPaidWithTips([{ amount: 50 }, { amount: 25 }]), null);
  assert.equal(totalPaidWithTips([{ amount: 50, tip: 5 }, { amount: 25 }]), 80);
  ok('persisted payment lines project their tip');

  const context: PrintContext = {
    columns: 42,
    languages: ['en'],
    baseDirection: 'ltr',
    locale: 'en-US',
    currency: 'USD',
    currencySymbol: '$',
    trimDecimals: false,
    resolveLabel: (conceptId: string, language: string) => `${conceptId}[${language}]`,
  };
  const { order, bill, business } = buildParityFixtures();
  const documentFor = (paymentDetails: unknown[]) =>
    buildBillDocument(
      buildBillPrintData(order, { ...bill, payment_details: paymentDetails }, business, false),
      context,
    );
  const rowsOf = (document: ReturnType<typeof buildBillDocument>) => {
    const block = getBlock(document, 'payments');
    assert(block, 'document carries a payments block');
    return block.lines.flatMap((line) =>
      paymentDisplayRows(line).map((row) => [row.label.conceptId, row.amount]),
    );
  };

  const tippedDocument = documentFor([
    { method: 'card', amount: 30, tip_amount: 6 },
    { method: 'cash', amount: 20, tendered_amount: 30, change_amount: 6, tip_amount: 4 },
  ]);
  assert.deepEqual(rowsOf(tippedDocument), [
    ['pos.methodCard', 30],
    ['receipt.tip', 6],
    ['pos.methodCash', 20],
    ['receipt.tip', 4],
    ['receipt.cashReceived', 30],
    ['pos.changeReturned', 6],
    ['receipt.totalPaid', 60],
  ]);
  ok('each tender prints its tip, and the receipt ends with total paid');

  const plainRows = rowsOf(
    documentFor([
      { method: 'card', amount: 30 },
      { method: 'cash', amount: 20, tendered_amount: 30, change_amount: 10 },
    ]),
  );
  assert.deepEqual(plainRows, [
    ['pos.methodCard', 30],
    ['pos.methodCash', 20],
    ['receipt.cashReceived', 30],
    ['pos.changeReturned', 10],
  ]);
  ok('a receipt without tips has no tip or total-paid row');

  const renderOptions = {
    columns: 42,
    language: 'en',
    locale: 'en-US',
    currency: 'USD',
    currencySymbol: '$',
    trimDecimals: false,
    useUnicode: true,
    arabicShaping: false,
    cutMode: 'full' as const,
  };
  for (const [renderer, lines] of [
    ['classic', renderBillDocumentToClassicLines(tippedDocument, renderOptions)],
    ['compact', renderBillDocumentToCompactLines(tippedDocument, renderOptions)],
  ] as const) {
    assert(
      lines.some((line) => line.includes('receipt.tip[en]') && line.includes('6.00')),
      `${renderer} prints the card tip`,
    );
    const totalPaidIndex = lines.findIndex(
      (line) => line.includes('receipt.totalPaid[en]') && line.includes('60.00'),
    );
    const changeIndex = lines.findIndex((line) => line.includes('pos.changeReturned[en]'));
    assert(totalPaidIndex > changeIndex && changeIndex > 0, `${renderer} ends with total paid`);
  }
  ok('classic and compact receipts render the tip and total-paid rows');
}

console.log('\n▶ X/Z report rows');
{
  const base = {
    zNumber: 3,
    businessDate: '2026-12-22',
    periodStart: '12/22/2026 09:00',
    periodEnd: '12/22/2026 23:00',
    openingFloatCents: 10000,
    payInCents: 0,
    payOutCents: 0,
    safeDropCents: 0,
    paymentMethods: [{ method: 'cash', count: 2, totalCents: 5000 }],
    refundCount: 0,
    refundedCents: 0,
    taxComponents: [],
    staffSales: [],
    expectedCashCents: 16500,
    countedCashCents: 16500,
    varianceCents: 0,
    closedByName: 'Owner',
    businessName: 'Cafe',
    businessAddress: '',
    taxRegistrationNumber: '',
    isReprint: false,
  };
  const zContext = {
    languages: ['en'] as const,
    baseDirection: 'ltr' as const,
    resolveLabel: (conceptId: string, language: string) => `${conceptId}[${language}]`,
  };
  const extras = {
    discountCents: 0,
    voidCount: 0,
    voidedCents: 0,
    cancellationCount: 0,
    cancelledCents: 0,
    salesByOrderType: [],
  };
  const labelsOf = (raw: unknown) =>
    (
      buildZReportDocument({ ...base, extras: zExtrasSnapshot(raw) }, zContext as never).extras
        ?.rows ?? []
    ).map((row) => [row.label.conceptId, row.cents]);
  const withTips = labelsOf({ ...extras, tips: { cashCents: 1500, nonCashCents: 3300 } });
  assert.deepEqual(withTips.slice(-2), [
    ['dashboard.tipsCash', 1500],
    ['dashboard.tipsCard', 3300],
  ]);
  const withoutTips = labelsOf(extras);
  assert(
    !withoutTips.some(([concept]) => String(concept).startsWith('dashboard.tips')),
    'a report without tips has no tips rows',
  );
  assert.equal(withoutTips.length, withTips.length - 2);
  ok('X/Z reports list cash tips and card tips apart from sales');
}

console.log(`\n${passed} tip step and print checks passed`);
