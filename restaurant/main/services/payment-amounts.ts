import { getCurrencyFractionDigits, getCurrencyMinorUnitFactor } from '../countries';

/** Stable text form of a payment request, used for idempotency hashing. */
export function canonicalizePaymentRequest(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalizePaymentRequest).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalizePaymentRequest((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  }
  if (value === undefined) return 'undefined';
  return JSON.stringify(value);
}

export function paymentAmountMinorUnits(
  value: unknown,
  currency: string,
  label = 'Payment amount',
): number {
  if (typeof value !== 'number' && typeof value !== 'string') {
    throw Object.assign(new Error(`${label} must be a finite number greater than zero`), {
      statusCode: 400,
    });
  }
  const decimals = getCurrencyFractionDigits(currency);
  const factor = getCurrencyMinorUnitFactor(currency);
  const text = String(value).trim();
  const pattern = decimals === 0 ? /^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`);
  if (!pattern.test(text)) {
    const decDesc = decimals === 0 ? 'without decimals' : `with at most ${decimals} decimal places`;
    throw Object.assign(
      new Error(`${label} must be a finite number greater than zero ${decDesc}`),
      { statusCode: 400 },
    );
  }
  const parsed = Number(text);
  const minorUnits = Math.round(parsed * factor);
  if (!Number.isFinite(parsed) || parsed <= 0 || !Number.isSafeInteger(minorUnits)) {
    throw Object.assign(new Error(`${label} must be a finite number greater than zero`), {
      statusCode: 400,
    });
  }
  return minorUnits;
}

export function paymentAmountCents(value: unknown, label = 'Payment amount'): number {
  return paymentAmountMinorUnits(value, 'USD', label);
}
