/**
 * Tips (gratuity) - shared contracts and pure arithmetic.
 *
 * A tip rides on one payment line and is kept apart from the bill: it is not
 * part of the bill total, is never taxed or discounted, earns no loyalty
 * points, and is never counted as sales. All arithmetic is in integer minor
 * units so every currency rounds the same way on the backend and in the UI.
 */

export type TipCalculationBase = 'pre_tax' | 'post_tax';

export interface TipSettings {
  enabled: boolean;
  /** Three suggested percentages, in the order they are offered. */
  percentages: [number, number, number];
  calculationBase: TipCalculationBase;
}

export const TIP_SETTING_KEYS = {
  enabled: 'tips_enabled',
  percentages: 'tip_percentages',
  calculationBase: 'tip_calculation_base',
} as const;

export const DEFAULT_TIP_SETTINGS: TipSettings = Object.freeze({
  enabled: false,
  percentages: [18, 20, 22] as [number, number, number],
  calculationBase: 'pre_tax' as const,
});

export const TIP_PERCENTAGE_COUNT = 3;
export const MAX_TIP_PERCENTAGE = 100;
/** Tips on one bill may not add up to more than this many times the bill total. */
export const MAX_TIP_BILL_MULTIPLE = 5;

export function isTipCalculationBase(value: unknown): value is TipCalculationBase {
  return value === 'pre_tax' || value === 'post_tax';
}

/** Accepts an array or a comma-separated string; returns null unless it is three valid whole percentages. */
export function parseTipPercentages(value: unknown): [number, number, number] | null {
  const parts: unknown[] = Array.isArray(value)
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? value.split(',').map((part) => part.trim())
      : [];
  if (parts.length !== TIP_PERCENTAGE_COUNT) return null;
  const numbers = parts.map((part) =>
    typeof part === 'number' || (typeof part === 'string' && /^\d{1,3}$/.test(part))
      ? Number(part)
      : NaN,
  );
  if (numbers.some((n) => !Number.isInteger(n) || n < 1 || n > MAX_TIP_PERCENTAGE)) return null;
  if (new Set(numbers).size !== numbers.length) return null;
  return numbers as [number, number, number];
}

/** Builds settings from stored key/value rows; anything missing or invalid falls back to the default. */
export function resolveTipSettings(stored: Record<string, string | null | undefined>): TipSettings {
  const base = stored[TIP_SETTING_KEYS.calculationBase];
  return {
    enabled: stored[TIP_SETTING_KEYS.enabled] === 'true',
    percentages:
      parseTipPercentages(stored[TIP_SETTING_KEYS.percentages]) ??
      ([...DEFAULT_TIP_SETTINGS.percentages] as [number, number, number]),
    calculationBase: isTipCalculationBase(base) ? base : DEFAULT_TIP_SETTINGS.calculationBase,
  };
}

export interface TipBillAmounts {
  totalMinor: number;
  taxMinor: number;
}

/**
 * The amount a percentage tip is worked out on, for one payment of `paymentMinor`
 * toward the bill. Before tax, the payment carries its share of the bill's tax.
 */
export function tipBaseMinor(
  bill: TipBillAmounts,
  paymentMinor: number,
  base: TipCalculationBase,
): number {
  const payment = Math.max(0, Math.round(paymentMinor));
  if (base === 'post_tax' || bill.totalMinor <= 0) return payment;
  const tax = Math.min(Math.max(0, bill.taxMinor), bill.totalMinor);
  return Math.max(0, payment - Math.round((payment * tax) / bill.totalMinor));
}

export function tipForPercentageMinor(baseMinor: number, percentage: number): number {
  return Math.max(0, Math.round((baseMinor * percentage) / 100));
}

/** The most that all tips on one bill may add up to. */
export function maxTipForBillMinor(billTotalMinor: number): number {
  return Math.max(0, Math.round(billTotalMinor)) * MAX_TIP_BILL_MULTIPLE;
}

/**
 * Cash a guest must hand over once a tip is added to a cash line: the tip is
 * taken first, so the tender grows only when it no longer covers what the line
 * was paying toward the bill.
 */
export function cashTenderWithTipMinor(
  tenderedMinor: number,
  owedMinor: number,
  tipMinor: number,
): number {
  const applied = Math.min(Math.max(0, tenderedMinor), Math.max(0, owedMinor));
  return Math.max(tenderedMinor, applied + Math.max(0, tipMinor));
}
