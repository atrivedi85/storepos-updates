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
  /** Extra cash asked for so a cash line still covers its tip; not money toward the bill. */
  tipTenderBumpMinor?: number;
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
  const bump = nextTendered - tendered;
  return {
    ...attempt,
    lines: attempt.lines.map((entry, index) =>
      index === target.index
        ? { ...entry, amount: nextTendered / minorFactor, tip_amount: tipMinor / minorFactor }
        : entry,
    ),
    ...(bump > 0 ? { tipTenderBumpMinor: bump } : {}),
  };
}
