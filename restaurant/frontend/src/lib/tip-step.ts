import {
  cashTenderWithTipMinor,
  maxTipForBillMinor,
  tipBaseMinor,
  tipForPercentageMinor,
  type TipSettings,
} from '@shared/tips';

/** One payment line of a frozen checkout request. */
export interface PaymentAttemptLine {
  method: string;
  amount: number | null;
  payment_method_id?: number;
  transaction_id?: string;
  /** Tip riding on this line; sent to the backend, never part of `amount` for non-cash. */
  tip_amount?: number;
}

// One payment request frozen at submission. The backend hashes the bill, the
// payment lines and the customer, so a retry that changes any of them conflicts
// with the key already recorded for a committed attempt.
export type PendingPaymentAttempt = {
  billId: string | number;
  key: string;
  operationId: string | null;
  zeroBalance: boolean;
  lines: PaymentAttemptLine[];
  customerId: string | number | null;
  balanceAtSubmit?: number;
};

export interface TipTarget {
  /** Index into the attempt's lines. */
  index: number;
  isCash: boolean;
  /** What this line pays toward the bill. */
  appliedMinor: number;
}

export interface TipStepPlan {
  targets: TipTarget[];
  /** What the whole request pays toward the bill. */
  paymentMinor: number;
  /** Line a tip goes on unless the cashier picks another: card first, then cash. */
  defaultIndex: number;
}

const toMinor = (amount: number | null, factor: number) =>
  Math.round((Number(amount) || 0) * factor);

/**
 * Works out which lines of a request can carry a tip and what each pays toward
 * the bill. Loyalty-point lines cannot carry a tip; cash is applied after
 * non-cash lines, the way the backend applies it. Null when nothing can.
 */
export function planTipStep(
  lines: readonly PaymentAttemptLine[],
  remainingMinor: number,
  minorFactor: number,
): TipStepPlan | null {
  const nonCash = lines
    .filter((line) => line.method !== 'cash')
    .reduce((sum, line) => sum + toMinor(line.amount, minorFactor), 0);
  let cashLeft = Math.max(0, remainingMinor - nonCash);
  let paymentMinor = 0;
  const targets: TipTarget[] = [];
  lines.forEach((line, index) => {
    const requested = toMinor(line.amount, minorFactor);
    const isCash = line.method === 'cash';
    const appliedMinor = isCash ? Math.min(requested, cashLeft) : requested;
    if (isCash) cashLeft -= appliedMinor;
    paymentMinor += appliedMinor;
    if (appliedMinor > 0 && line.method !== 'wallet') targets.push({ index, isCash, appliedMinor });
  });
  if (targets.length === 0) return null;
  const preferred = targets.find((target) => !target.isCash) ?? targets[0];
  return { targets, paymentMinor, defaultIndex: preferred.index };
}

export interface TipSuggestion {
  percentage: number;
  tipMinor: number;
}

/** Money a request brings to the bill: every line's amount, less the tip a cash line holds. */
export function billMoneyMinor(lines: readonly PaymentAttemptLine[], minorFactor: number): number {
  return lines.reduce(
    (sum, line) =>
      sum +
      toMinor(line.amount, minorFactor) -
      (line.method === 'cash' ? toMinor(line.tip_amount ?? null, minorFactor) : 0),
    0,
  );
}

/**
 * Change handed back on a settled pay-first bill: what the server recorded, else
 * what was submitted beyond the bill. Null when there is nothing to work it out from.
 */
export function settledChangeMinor(
  bill: {
    total: number;
    payment_details?: { change_amount?: number; tendered_amount?: number }[] | null;
  },
  submitted: { lines: readonly PaymentAttemptLine[]; walletAmount: number } | null,
  minorFactor: number,
): number | null {
  const recorded = Array.isArray(bill.payment_details) ? bill.payment_details : [];
  if (
    recorded.some(
      (line) =>
        typeof line?.change_amount === 'number' || typeof line?.tendered_amount === 'number',
    )
  ) {
    return Math.max(
      0,
      recorded.reduce((sum, line) => sum + toMinor(line?.change_amount ?? null, minorFactor), 0),
    );
  }
  if (!submitted) return null;
  const hasCash = submitted.lines.some((line) => line.method === 'cash' && Number(line.amount) > 0);
  if (!hasCash) return 0;
  const brought =
    billMoneyMinor(submitted.lines, minorFactor) + toMinor(submitted.walletAmount, minorFactor);
  return Math.max(0, brought - toMinor(bill.total, minorFactor));
}

/** The three suggested tips for a payment, each held to the bill's tip limit. */
export function suggestTips(
  settings: TipSettings,
  bill: { totalMinor: number; taxMinor: number },
  paymentMinor: number,
  maxTipMinor: number,
): TipSuggestion[] {
  const base = tipBaseMinor(bill, paymentMinor, settings.calculationBase);
  return settings.percentages.map((percentage) => ({
    percentage,
    tipMinor: Math.min(maxTipMinor, tipForPercentageMinor(base, percentage)),
  }));
}

/** Tip room left on a bill, in minor units. */
export function remainingTipLimitMinor(billTotalMinor: number, alreadyTippedMinor: number): number {
  return Math.max(0, maxTipForBillMinor(billTotalMinor) - Math.max(0, alreadyTippedMinor));
}

/**
 * Returns the attempt with the tip on one line. A cash line's tender grows only
 * when it would no longer cover both the tip and what it was paying.
 */
export function applyTipToAttempt(
  attempt: PendingPaymentAttempt,
  target: TipTarget,
  tipMinor: number,
  minorFactor: number,
): PendingPaymentAttempt {
  if (!(tipMinor > 0)) return attempt;
  const line = attempt.lines[target.index];
  const tendered = toMinor(line.amount, minorFactor);
  const nextTendered = target.isCash
    ? cashTenderWithTipMinor(tendered, target.appliedMinor, tipMinor)
    : tendered;
  return {
    ...attempt,
    lines: attempt.lines.map((entry, index) =>
      index === target.index
        ? { ...entry, amount: nextTendered / minorFactor, tip_amount: tipMinor / minorFactor }
        : entry,
    ),
  };
}
