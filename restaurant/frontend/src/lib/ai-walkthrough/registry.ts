/**
 * "Show me": the fixed list of screens and fields the assistant's pointer may visit.
 *
 * A walkthrough is worked out here, in the app, from a pending proposal (what kind of thing, which
 * one, which field, old and new value). The AI model never supplies a page address, an element, a
 * position or any script: a change that is not in this list simply stays a card.
 */
import type { AiProposalChange } from '@shared/ai';

export type WalkthroughFormat = 'money' | 'text' | 'availability' | 'onOff' | 'number';

/** Where the app goes. Only these pages exist for a walkthrough. */
export type WalkthroughPage = 'products' | 'categories' | 'settings-receipts' | 'settings-pos';

export type WalkthroughAnchor =
  /** A row marked `data-ai-row` (or the categories table's own `data-category-id`), then a field in it. */
  | { kind: 'row'; rowAttribute: 'data-ai-row' | 'data-category-id'; rowId: string; field: string }
  /** One fixed element of a settings screen, by its `id`. */
  | { kind: 'element'; elementId: string };

export type WalkthroughPlan = {
  changeId: string;
  target: WalkthroughTargetKey;
  page: WalkthroughPage;
  /** Internal address built from the fixed page list; never from the model. */
  href: string;
  anchor: WalkthroughAnchor;
  format: WalkthroughFormat;
  entityName: string;
  field: string;
  before: string | number | null;
  after: string | number | null;
  /** A price more than three times, or less than a third of, the current one: worth a second look. */
  bigChange: boolean;
};

type TargetSpec = {
  page: WalkthroughPage;
  format: WalkthroughFormat;
  /** The field marker inside the row, or the element id for a settings field. */
  field: string;
};

/** Every (kind of thing, field) the pointer knows. Add a line here to teach it a new one. */
export const WALKTHROUGH_TARGETS = {
  'product:price': { page: 'products', format: 'money', field: 'price' },
  'product:name': { page: 'products', format: 'text', field: 'name' },
  'product:is_available': { page: 'products', format: 'availability', field: 'is_available' },
  'category:name': { page: 'categories', format: 'text', field: 'name' },
  'category:is_available': { page: 'categories', format: 'availability', field: 'is_available' },
  'setting:receipt_footer': { page: 'settings-receipts', format: 'text', field: 'footer-message' },
  'charge:name': { page: 'settings-pos', format: 'text', field: 'name' },
  'charge:value': { page: 'settings-pos', format: 'number', field: 'value' },
} as const satisfies Record<string, TargetSpec>;

export type WalkthroughTargetKey = keyof typeof WALKTHROUGH_TARGETS;

const PAGE_PATHS: Record<WalkthroughPage, string> = {
  products: '/products',
  categories: '/products?tab=categories',
  'settings-receipts': '/settings?tab=receipts-printers',
  'settings-pos': '/settings?tab=pos',
};

/** Record ids as the app makes them; anything else is not looked for on screen. */
const SAFE_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const MAX_TEXT = 300;

function scalar(value: unknown): value is string | number | null {
  return (
    value === null ||
    (typeof value === 'string' && value.length <= 4000) ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

/** The page address: a fixed path, plus the item's own name in the search box for list pages. */
function hrefFor(page: WalkthroughPage, searchName: string, stamp: number): string {
  const base = PAGE_PATHS[page];
  if (page !== 'products' && page !== 'categories') return base;
  if (!searchName) return base;
  const join = base.includes('?') ? '&' : '?';
  return `${base}${join}search=${encodeURIComponent(searchName)}&opened=${stamp}`;
}

export const BIG_PRICE_CHANGE_FACTOR = 3;

/**
 * A typing slip catcher, for display only: true when the new price is more than three times the
 * current price or less than a third of it. A current price of zero (or less) is never flagged.
 */
export function isBigPriceChange(before: unknown, after: unknown): boolean {
  if (typeof before !== 'number' || typeof after !== 'number') return false;
  if (!Number.isFinite(before) || !Number.isFinite(after) || before <= 0 || after < 0) return false;
  return after > before * BIG_PRICE_CHANGE_FACTOR || after < before / BIG_PRICE_CHANGE_FACTOR;
}

/** The walkthrough for one change, or null when it has to stay a card. */
export function planWalkthrough(change: AiProposalChange, stamp = 0): WalkthroughPlan | null {
  if (!change || typeof change !== 'object') return null;
  // New records and removals have no existing field to point at.
  if (change.operation) return null;
  const key = `${change.entityType}:${change.field}`;
  if (!Object.prototype.hasOwnProperty.call(WALKTHROUGH_TARGETS, key)) return null;
  const spec: TargetSpec = WALKTHROUGH_TARGETS[key as WalkthroughTargetKey];
  if (typeof change.id !== 'string' || !change.id) return null;
  if (typeof change.entityId !== 'string' || !SAFE_ID.test(change.entityId)) return null;
  if (!scalar(change.before) || !scalar(change.after)) return null;
  if (spec.format === 'money' || spec.format === 'number') {
    if (typeof change.after !== 'number') return null;
  }
  const name =
    typeof change.entityName === 'string' ? change.entityName.trim().slice(0, MAX_TEXT) : '';
  let anchor: WalkthroughAnchor;
  if (change.entityType === 'setting') {
    anchor = { kind: 'element', elementId: spec.field };
  } else {
    anchor = {
      kind: 'row',
      rowAttribute: change.entityType === 'category' ? 'data-category-id' : 'data-ai-row',
      rowId: change.entityId,
      field: spec.field,
    };
  }
  return {
    changeId: change.id,
    target: key as WalkthroughTargetKey,
    page: spec.page,
    href: hrefFor(spec.page, name, stamp),
    anchor,
    format: spec.format,
    entityName: name,
    field: change.field,
    before: change.before,
    after: change.after,
    bigChange: spec.format === 'money' && isBigPriceChange(change.before, change.after),
  };
}

/** The changes of a proposal that can be shown, in order; the rest stay on the card. */
export function planProposalWalkthrough(
  changes: readonly AiProposalChange[],
  selectedIds: readonly string[],
  stamp = 0,
): WalkthroughPlan[] {
  const selected = new Set(selectedIds);
  return changes
    .filter((change) => selected.has(change.id))
    .map((change) => planWalkthrough(change, stamp))
    .filter((plan): plan is WalkthroughPlan => plan !== null);
}

/** Pages the app never leaves by itself: a sale or the kitchen screen may be in progress. */
export function canAutoShowFrom(pathname: string | null | undefined): boolean {
  const path = (pathname ?? '').replace(/\/+$/, '') || '/';
  return path !== '/pos' && path !== '/kds';
}
