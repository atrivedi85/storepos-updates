import type { PaymentsBlock, SemanticLabel } from './document';

/** Coerce a persisted optional payment amount; absent or invalid values stay undefined. */
export function optionalPaymentAmount(value: unknown): number | undefined {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '')
    return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

/** Cash receipt rows beyond the applied payment amount. */
export interface CashTenderProjection {
  /** Cash received: the persisted tendered amount, falling back to the applied amount. */
  readonly tendered: number;
  /** Change handed back; zero keeps the change row off the receipt. */
  readonly change: number;
}

/**
 * Project the optional tender fields of one cash payment. Rows print only when
 * the tender exceeded the applied amount or the persisted change is positive,
 * so exact payments and legacy records without the optional fields keep their
 * existing output and never show derived change.
 */
export function projectCashTender(payment: {
  readonly method: string;
  readonly amount: number;
  readonly tendered?: number;
  readonly change?: number;
}): CashTenderProjection | null {
  if (payment.method.toLowerCase() !== 'cash') return null;
  const tendered = optionalPaymentAmount(payment.tendered);
  const change = optionalPaymentAmount(payment.change);
  const overTendered = tendered !== undefined && tendered > payment.amount;
  const positiveChange = change !== undefined && change > 0 ? change : 0;
  if (!overTendered && positiveChange === 0) return null;
  return { tendered: tendered ?? payment.amount, change: positiveChange };
}

/**
 * The optional money fields of one persisted payment line: cash handed over,
 * change handed back, and the tip that rode on the payment.
 */
export function paymentTenderFields(entry: {
  readonly tendered_amount?: unknown;
  readonly change_amount?: unknown;
  readonly tip_amount?: unknown;
}): { tendered?: number; change?: number; tip?: number } {
  const tendered = optionalPaymentAmount(entry.tendered_amount);
  const change = optionalPaymentAmount(entry.change_amount);
  const tip = optionalPaymentAmount(entry.tip_amount);
  return {
    ...(tendered !== undefined ? { tendered } : {}),
    ...(change !== undefined ? { change } : {}),
    ...(tip !== undefined && tip > 0 ? { tip } : {}),
  };
}

/**
 * What the guest paid in all when any payment carried a tip: every applied
 * amount plus every tip. Null without a tip, so untipped receipts are unchanged.
 */
export function totalPaidWithTips(
  payments: readonly { readonly amount: number; readonly tip?: number }[],
): number | null {
  const tips = payments.reduce((sum, payment) => sum + (payment.tip ?? 0), 0);
  if (!(tips > 0)) return null;
  return payments.reduce((sum, payment) => sum + payment.amount, tips);
}

/**
 * Rows to print for one payment line: the applied amount first, then the tip,
 * the cash-received and change rows when the payment projects them, and the
 * total-paid row the last line carries on a tipped bill. Every renderer walks
 * this list so the row order stays identical across surfaces.
 */
export function paymentDisplayRows(line: PaymentsBlock['lines'][number]): readonly {
  readonly label: SemanticLabel;
  readonly amount: number;
}[] {
  return [
    { label: line.label, amount: line.amount },
    ...(line.tip ? [line.tip] : []),
    ...(line.tendered ? [line.tendered] : []),
    ...(line.change ? [line.change] : []),
    ...(line.totalPaid ? [line.totalPaid] : []),
  ];
}
