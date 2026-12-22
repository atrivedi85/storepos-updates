import type BetterSqlite3 from 'better-sqlite3';
import { now } from '../db';
import { getCurrencyMinorUnitFactor } from '../countries';
import {
  DEFAULT_TIP_SETTINGS,
  TIP_SETTING_KEYS,
  isTipCalculationBase,
  maxTipForBillMinor,
  parseTipPercentages,
  resolveTipSettings,
  type TipSettings,
} from '../../shared/tips';
import { paymentAmountMinorUnits } from './payment-amounts';
import { getTenantCurrency } from './refund';
import { resolveLineCollector, UNASSIGNED_STAFF_ID } from './staff-sales-report';

/**
 * Tips ride on payment ledger lines (`payment_details[].tip_amount`) with the
 * bill's running sum in `bills.tip_amount`. They never enter bill totals,
 * `paid_amount`, tax, discounts, loyalty, or any sales figure.
 */

type Db = BetterSqlite3.Database;

const PAYMENT_LINES_SQL = `json_each(CASE
  WHEN json_valid(b.payment_details) AND json_type(b.payment_details) = 'array' THEN b.payment_details
  WHEN json_valid(b.payment_details) THEN json_array(b.payment_details)
  ELSE '[]' END)`;

/** Tip failures reuse the payment flow's existing input-invalid display code. */
function tipError(message: string): Error {
  return Object.assign(new Error(message), {
    statusCode: 400,
    displayCode: 'payment_input_invalid',
  });
}

export function getTipSettings(db: Db): TipSettings {
  const rows = db
    .prepare('SELECT key, value FROM settings WHERE key IN (?, ?, ?)')
    .all(
      TIP_SETTING_KEYS.enabled,
      TIP_SETTING_KEYS.percentages,
      TIP_SETTING_KEYS.calculationBase,
    ) as { key: string; value: string | null }[];
  return resolveTipSettings(Object.fromEntries(rows.map((row) => [row.key, row.value])));
}

/** Validates a partial settings update, then stores it; returns the settings now in force. */
export function saveTipSettings(db: Db, input: unknown): TipSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw tipError('Tip settings must be an object');
  }
  const body = input as Record<string, unknown>;
  const updates: [string, string][] = [];
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') {
      throw tipError('enabled must be a boolean');
    }
    updates.push([TIP_SETTING_KEYS.enabled, body.enabled ? 'true' : 'false']);
  }
  if (body.percentages !== undefined) {
    const percentages = parseTipPercentages(body.percentages);
    if (!percentages) {
      throw tipError('percentages must be three different whole numbers between 1 and 100');
    }
    updates.push([TIP_SETTING_KEYS.percentages, percentages.join(',')]);
  }
  if (body.calculation_base !== undefined) {
    if (!isTipCalculationBase(body.calculation_base)) {
      throw tipError('calculation_base must be "pre_tax" or "post_tax"');
    }
    updates.push([TIP_SETTING_KEYS.calculationBase, body.calculation_base]);
  }
  const save = db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  );
  for (const [key, value] of updates) save.run(key, value, now());
  return getTipSettings(db);
}

export function tipSettingsResponse(settings: TipSettings) {
  return {
    enabled: settings.enabled,
    percentages: settings.percentages,
    calculation_base: settings.calculationBase,
    defaults: {
      percentages: DEFAULT_TIP_SETTINGS.percentages,
      calculation_base: DEFAULT_TIP_SETTINGS.calculationBase,
    },
  };
}

/** A payment line's tip in minor units; absent, null, and zero all mean no tip. */
export function tipMinorUnits(value: unknown, currency: string): number {
  if (value === undefined || value === null || value === 0 || value === '0') return 0;
  try {
    return paymentAmountMinorUnits(value, currency, 'Tip amount');
  } catch (error) {
    throw tipError(error instanceof Error ? error.message : 'Tip amount is invalid');
  }
}

/**
 * Backend gate for the tips on one payment request. Call with every requested
 * line's tip before any write; `settlesNothing` is true when the request will
 * not apply money to the bill.
 */
export function assertTipsAllowed(
  db: Db,
  bill: { total?: unknown; tip_amount?: unknown },
  lines: { method: string; tipCents: number }[],
  minorFactor: number,
  settlesNothing = false,
): void {
  const requested = lines.reduce((sum, line) => sum + line.tipCents, 0);
  if (requested === 0) return;
  if (!getTipSettings(db).enabled) throw tipError('Tips are turned off');
  if (settlesNothing) {
    throw tipError('A tip must be added to a payment toward the bill');
  }
  if (lines.some((line) => line.tipCents > 0 && line.method === 'wallet')) {
    throw tipError('A tip cannot be paid with loyalty points');
  }
  const alreadyTipped = Math.round(Number(bill.tip_amount || 0) * minorFactor);
  const cap = maxTipForBillMinor(Math.round(Number(bill.total || 0) * minorFactor));
  if (alreadyTipped + requested > cap) {
    throw tipError(`Tips on one bill cannot exceed ${cap / minorFactor}`);
  }
}

export interface TipTotals {
  /** Tips taken in cash: this money is in the drawer. */
  cashCents: number;
  /** Tips taken by card or any other non-cash method: not in the drawer. */
  nonCashCents: number;
}

interface TipLineRow {
  bill_id: number;
  order_user_id: string | null;
  line: string;
}

interface TipLine {
  billId: number;
  orderUserId: string | null;
  cents: number;
  isCash: boolean;
  raw: Record<string, unknown>;
}

/**
 * Tipped payment lines for a raw timestamp window (by each line's own
 * timestamp, like drawer cash) or, when `sessionId` is given, the lines a shift
 * owns through `cash_session_id`.
 */
function tipLines(db: Db, window: { start: string; end: string; sessionId?: number }): TipLine[] {
  const factor = getCurrencyMinorUnitFactor(getTenantCurrency(db));
  const bySession = window.sessionId !== undefined;
  const rows = db
    .prepare(
      `SELECT b.id AS bill_id, o.user_id AS order_user_id, je.value AS line
       FROM bills b
       LEFT JOIN orders o ON o.id = b.order_id
       JOIN ${PAYMENT_LINES_SQL} je
       WHERE b.tip_amount > 0
         AND json_type(je.value) = 'object'
         AND CAST(json_extract(je.value, '$.tip_amount') AS REAL) > 0
         AND ${
           bySession
             ? `CAST(json_extract(je.value, '$.cash_session_id') AS INTEGER) = ?`
             : `datetime(json_extract(je.value, '$.timestamp')) >= datetime(?)
                AND datetime(json_extract(je.value, '$.timestamp')) < datetime(?)`
         }
       ORDER BY b.id, CAST(je.key AS INTEGER)`,
    )
    .all(...(bySession ? [window.sessionId] : [window.start, window.end])) as TipLineRow[];
  const cashMethodIds = new Set(
    (
      db.prepare(`SELECT id FROM payment_methods WHERE lower(trim(name)) = 'cash'`).all() as {
        id: number;
      }[]
    ).map((row) => Number(row.id)),
  );
  return rows.flatMap((row) => {
    const raw = JSON.parse(row.line) as Record<string, unknown>;
    const cents = Math.round(Number(raw.tip_amount) * factor);
    if (!Number.isFinite(cents) || cents <= 0) return [];
    const method = typeof raw.method === 'string' ? raw.method.trim().toLowerCase() : '';
    const isCash = method === 'cash' || cashMethodIds.has(Number(raw.payment_method_id));
    return [{ billId: row.bill_id, orderUserId: row.order_user_id, cents, isCash, raw }];
  });
}

export function tipTotals(
  db: Db,
  window: { start: string; end: string; sessionId?: number },
): TipTotals {
  const totals: TipTotals = { cashCents: 0, nonCashCents: 0 };
  for (const line of tipLines(db, window)) {
    if (line.isCash) totals.cashCents += line.cents;
    else totals.nonCashCents += line.cents;
  }
  return totals;
}

export interface StaffTipRow {
  staff_id: string;
  name: string;
  cash_tip_cents: number;
  non_cash_tip_cents: number;
  tip_cents: number;
  payment_count: number;
  /** True when a tipped line had no recorded collector and one was inferred. */
  estimated: boolean;
}

/** Tips per staff member, credited to the person who took the payment. */
export function tipsByStaff(
  db: Db,
  window: { start: string; end: string },
): { staff: StaffTipRow[]; totals: TipTotals } {
  const openers = new Map<number, string>(
    (
      db.prepare('SELECT id, opened_by FROM cash_sessions').all() as {
        id: number;
        opened_by: string;
      }[]
    ).map((row) => [row.id, row.opened_by]),
  );
  const names = new Map<string, string>(
    (db.prepare('SELECT id, name FROM users').all() as { id: string; name: string }[]).map(
      (row) => [row.id, row.name],
    ),
  );
  const rows = new Map<string, StaffTipRow>();
  const totals: TipTotals = { cashCents: 0, nonCashCents: 0 };
  for (const line of tipLines(db, window)) {
    const { staffId, source } = resolveLineCollector(line.raw, openers, line.orderUserId);
    const id = staffId ?? UNASSIGNED_STAFF_ID;
    let row = rows.get(id);
    if (!row) {
      row = {
        staff_id: id,
        name: names.get(id) ?? '',
        cash_tip_cents: 0,
        non_cash_tip_cents: 0,
        tip_cents: 0,
        payment_count: 0,
        estimated: false,
      };
      rows.set(id, row);
    }
    if (line.isCash) {
      row.cash_tip_cents += line.cents;
      totals.cashCents += line.cents;
    } else {
      row.non_cash_tip_cents += line.cents;
      totals.nonCashCents += line.cents;
    }
    row.tip_cents += line.cents;
    row.payment_count += 1;
    if (source !== 'recorded') row.estimated = true;
  }
  const staff = [...rows.values()].sort(
    (a, b) =>
      b.tip_cents - a.tip_cents ||
      a.name.localeCompare(b.name) ||
      a.staff_id.localeCompare(b.staff_id),
  );
  return { staff, totals };
}

/** Sum of the tips on every bill of one order, in major units. */
export function orderTipAmount(db: Db, orderId: number | string): number {
  const row = db
    .prepare('SELECT COALESCE(SUM(tip_amount), 0) AS tip FROM bills WHERE order_id = ?')
    .get(orderId) as { tip: number };
  return Number(row.tip || 0);
}
