/** Display-only bill line merging; tax and totals must use the unmerged items. */

import { isExcludedFromBillReceipt } from './order-item-status';

interface ConsolidatableItem {
  product_id?: unknown;
  product_name?: unknown;
  variant_selection?: unknown;
  addons?: unknown;
  unit_price?: unknown;
  price?: unknown;
  special_instructions?: unknown;
  status?: unknown;
  hsn_code?: unknown;
  tax_breakdown?: unknown;
  quantity?: unknown;
  total?: unknown;
  tax_amount?: unknown;
  tax_type?: unknown;
}

function plain(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

/** Canonical form for JSON-ish fields (add-ons, variants) stored as text or objects. */
function stable(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    try {
      return stable(JSON.parse(trimmed));
    } catch {
      return trimmed;
    }
  }
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    return `{${entries.map(([k, v]) => `${k}:${stable(v)}`).join(',')}}`;
  }
  return String(value);
}

function taxRates(breakdown: unknown): string {
  const parsed = typeof breakdown === 'string' ? stable(breakdown) : breakdown;
  if (!Array.isArray(parsed)) return typeof parsed === 'string' ? parsed : '';
  return parsed
    .map((component) => String((component as { rate?: unknown } | null)?.rate ?? ''))
    .join('+');
}

function mergeKey(item: ConsolidatableItem): string {
  return [
    plain(item.product_id),
    plain(item.product_name),
    stable(item.variant_selection),
    stable(item.addons),
    plain(item.unit_price ?? item.price),
    plain(item.special_instructions),
    item.status === 'refunded' ? 'refunded' : '',
    plain(item.hsn_code),
    taxRates(item.tax_breakdown),
  ].join('|');
}

/**
 * What one line shows on a screen or a bill. When tax is added at the bottom (as in the United
 * States) the line is the menu price without tax, so the lines add up to the subtotal; when the
 * menu price already holds the tax, it is the stored total.
 */
export function lineAmount(item: {
  total?: unknown;
  tax_amount?: unknown;
  tax_type?: unknown;
}): number {
  const total = Number(item.total) || 0;
  if (item.tax_type !== 'exclusive') return total;
  return Math.round((total - (Number(item.tax_amount) || 0)) * 10_000) / 10_000;
}

/** Bill lines (call once per bill): sets the shown amount, drops items excluded from receipts, then merges unless `merge` is false. */
export function billLineItems<T extends ConsolidatableItem>(
  items: readonly T[] | null | undefined,
  merge: boolean | undefined,
): T[] {
  const active = (Array.isArray(items) ? items : [])
    .filter((item) => !isExcludedFromBillReceipt(item?.status))
    .map((item) =>
      item.tax_type === 'exclusive' && item.tax_amount
        ? { ...item, total: lineAmount(item) }
        : item,
    );
  return merge === false ? active : consolidateBillItems(active);
}

/** Merges items that match on everything but quantity and total, keeping first-seen order. */
export function consolidateBillItems<T extends ConsolidatableItem>(items: readonly T[]): T[] {
  const merged = new Map<string, T>();
  for (const item of items) {
    const key = mergeKey(item);
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...item });
      continue;
    }
    existing.quantity = (Number(existing.quantity) || 0) + (Number(item.quantity) || 0);
    existing.total = (Number(existing.total) || 0) + (Number(item.total) || 0);
  }
  return [...merged.values()];
}
