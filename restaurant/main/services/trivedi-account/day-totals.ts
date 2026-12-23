/**
 * One business day as the owner's Trivedi account shows it: numbers and item names only. Money
 * comes from the services behind the dashboard and the X/Z report, so the two cannot disagree.
 * Never add customers, staff names, notes or card data here.
 */
import type BetterSqlite3 from 'better-sqlite3';
import { businessDateForInstant, dateTimeFormat } from '../../../shared/business-date';
import { getCurrencyFractionDigits, getCurrencyMinorUnitFactor } from '../../countries';
import { dayBoundsInTimezone, parseDbTimestamp, tenantBusinessDayStartTime } from '../../db';
import { computeDayAggregates } from '../../routes/cash-closures';
import { computeCashReportExtras } from '../cash-report-extras';
import { parseAppliedCharges, toStandardChargeColumns } from '../charges';
import { resolveExportTimezone } from '../daily-sales-export';
import { orderTypeBreakdown } from '../order-type-report';
import { paymentMethodBreakdown } from '../payment-method-breakdown';
import { getTenantCurrency } from '../refund';

type Db = BetterSqlite3.Database;
type TypeTotals = { n: number; sales: number };

export interface DayTotals {
  day: string;
  orders: number;
  guests: number;
  /** The dashboard's "Sales": collected less refunds, without tips. Tax and charges are inside. */
  sales: number;
  tax: number;
  tips: number;
  charges: number;
  discounts: number;
  refunds: { n: number; amount: number };
  voids: number;
  pay: Record<string, number>;
  types: { dineIn: TypeTotals; takeaway: TypeTotals; delivery: TypeTotals };
  hours: number[];
  cats: Record<string, { qty: number; net: number }>;
  top: { name: string; qty: number; net: number }[];
}

/** What decides which orders belong to a day; when it changes, every day has to be looked at again. */
export interface DayBasis {
  timezone: string;
  startTime: string;
  currency: string;
}

const MAX_PAY = 12;
const MAX_CATEGORIES = 40;
const MAX_TOP = 20;
const MAX_NAME = 60;
const OTHER = 'Other';
// Matches the dashboard's top products: voided, cancelled and refunded lines are not sales.
const SOLD_ITEMS_SQL = `FROM orders o
  JOIN order_items oi ON oi.order_id = o.id
  LEFT JOIN products p ON p.id = oi.product_id
  LEFT JOIN categories c ON c.id = p.category_id
  WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'
    AND COALESCE(oi.status, 'active') NOT IN ('cancelled', 'voided', 'void_adjustment', 'refunded')`;

/** Hides anything that could be a phone, card or account number typed into a name. */
export function safeName(value: unknown, fallback: string): string {
  const text = String(value ?? '')
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\p{Nd}{6,}|\p{Nd}(?:[ .-]?\p{Nd}){9,}/gu, (run) =>
      '*'.repeat(Math.min(run.length, 6)),
    )
    .trim();
  return [...text].slice(0, MAX_NAME).join('').trim() || fallback;
}

/** Built-in methods are stored in lower case; methods the restaurant named itself stay as typed. */
function payLabel(method: string): string {
  const name = safeName(method.replace(/_/g, ' '), OTHER);
  return /^[a-z ]+$/.test(name) ? name[0].toUpperCase() + name.slice(1) : name;
}

/** Keeps the largest `max` rows, folding the rest into "Other" so the sum stays right. */
function foldRest<T>(
  rows: Map<string, T>,
  max: number,
  size: (row: T) => number,
  add: (into: T, row: T) => T,
): Record<string, T> {
  const sorted = [...rows].sort(
    (a, b) => Math.abs(size(b[1])) - Math.abs(size(a[1])) || (a[0] < b[0] ? -1 : 1),
  );
  if (sorted.length <= max) return Object.fromEntries(sorted);
  const kept = new Map(sorted.filter(([name]) => name !== OTHER).slice(0, max - 1));
  const rest = sorted.filter(([name]) => !kept.has(name)).map(([, row]) => row);
  return Object.fromEntries([...kept, [OTHER, rest.reduce(add)]]);
}

export function readDayBasis(db: Db): DayBasis {
  return {
    timezone: resolveExportTimezone(db),
    startTime: tenantBusinessDayStartTime(db),
    currency: getTenantCurrency(db),
  };
}

/** Minutes after midnight at which the business day starts. */
export function dayStartMinutes(basis: DayBasis): number {
  const [hours, minutes] = basis.startTime.split(':').map(Number);
  return hours * 60 + minutes;
}

export function businessDayOf(instant: Date, basis: DayBasis): string {
  return businessDateForInstant({ instant, ...basis });
}

/** True when the day has any order or paid bill, including cancelled ones. */
export function dayHasRecords(db: Db, day: string, basis: DayBasis): boolean {
  const [start, end] = dayBoundsInTimezone(day, basis.timezone, basis.startTime);
  return Boolean(
    (
      db
        .prepare(
          `SELECT EXISTS (SELECT 1 FROM orders WHERE created_at >= ? AND created_at < ?)
             OR EXISTS (SELECT 1 FROM bills WHERE paid_at >= ? AND paid_at < ?) AS found`,
        )
        .get(start, end, start, end) as { found: number }
    ).found,
  );
}

/**
 * Sales by local hour, adding up to the day's sales. A refund counts in the hour it was given, or in
 * the hour its bill was paid when it was given on a later day, because the dashboard and the X/Z
 * report take a refund off the day the bill was paid.
 */
function salesByHour(
  db: Db,
  start: string,
  end: string,
  timeZone: string,
  factor: number,
): number[] {
  const format = dateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' });
  const minor = new Array<number>(24).fill(0);
  const add = (stored: string, amount: number) => {
    const instant = parseDbTimestamp(stored);
    if (!Number.isNaN(instant.getTime())) minor[Number(format.format(instant)) % 24] += amount;
  };
  const bills = db
    .prepare('SELECT paid_at, paid_amount FROM bills WHERE paid_at >= ? AND paid_at < ?')
    .all(start, end) as { paid_at: string; paid_amount: number | null }[];
  for (const bill of bills) add(bill.paid_at, Number(bill.paid_amount || 0) * factor);
  const refunds = db
    .prepare(
      `SELECT b.paid_at, r.created_at, r.amount_cents FROM bills b JOIN refunds r ON r.bill_id = b.id
       WHERE b.paid_at >= ? AND b.paid_at < ?`,
    )
    .all(start, end) as { paid_at: string; created_at: string; amount_cents: number }[];
  for (const refund of refunds) {
    add(refund.created_at < end ? refund.created_at : refund.paid_at, -Number(refund.amount_cents));
  }
  return minor.map((amount) => Math.round(amount) / factor);
}

/** Service, packaging, delivery and the restaurant's own extra charges on the bills paid that day. */
function chargesMinor(db: Db, start: string, end: string, factor: number, decimals: number) {
  const bills = db
    .prepare(
      `SELECT service_charge, packaging_charge, delivery_charge, charges_breakdown
       FROM bills WHERE paid_at >= ? AND paid_at < ?`,
    )
    .all(start, end) as {
    service_charge: number | null;
    packaging_charge: number | null;
    delivery_charge: number | null;
    charges_breakdown: string | null;
  }[];
  return bills.reduce((sum, bill) => {
    const other = toStandardChargeColumns(parseAppliedCharges(bill.charges_breakdown), decimals);
    const charges =
      Number(bill.service_charge || 0) +
      Number(bill.packaging_charge || 0) +
      Number(bill.delivery_charge || 0) +
      other.other_charges;
    return sum + Math.round(charges * factor);
  }, 0);
}

/** Reads one business day; synchronous, so callers space several days out. */
export function buildDayTotals(db: Db, day: string, basis: DayBasis = readDayBasis(db)): DayTotals {
  const [start, end] = dayBoundsInTimezone(day, basis.timezone, basis.startTime);
  const factor = getCurrencyMinorUnitFactor(basis.currency);
  const minor = (value: unknown) => Math.round(Number(value || 0) * factor);
  const money = (value: unknown) => minor(value) / factor;

  const collected = computeDayAggregates(db, day);
  const extras = computeCashReportExtras(db, start, end);

  const pay = new Map<string, number>();
  for (const row of paymentMethodBreakdown(db, {
    startDate: day,
    paidOnly: true,
    attributeRefundsToBillDate: true,
  })) {
    const label = payLabel(row.method);
    pay.set(label, (pay.get(label) ?? 0) + minor(row.total));
  }

  const types = {
    dineIn: { n: 0, sales: 0 },
    takeaway: { n: 0, sales: 0 },
    delivery: { n: 0, sales: 0 },
  };
  for (const row of orderTypeBreakdown(db, start, end)) {
    // Online, drive-through and anything else that is picked up counts as takeaway.
    const into =
      row.type === 'dine_in'
        ? types.dineIn
        : row.type === 'delivery'
          ? types.delivery
          : types.takeaway;
    into.n += Number(row.orders);
    into.sales = money(into.sales + Number(row.total));
  }

  const guests = db
    .prepare(
      `SELECT COALESCE(SUM(guest_count), 0) AS n FROM orders
       WHERE created_at >= ? AND created_at < ? AND status != 'cancelled' AND type = 'dine_in'`,
    )
    .get(start, end) as { n: number };

  const cats = new Map<string, { qty: number; net: number }>();
  for (const row of db
    .prepare(
      `SELECT c.name AS name, SUM(oi.quantity) AS qty, SUM(oi.subtotal) AS net
       ${SOLD_ITEMS_SQL} GROUP BY c.id`,
    )
    .all(start, end) as { name: string | null; qty: number; net: number }[]) {
    const name = safeName(row.name, 'Uncategorized');
    const known = cats.get(name) ?? { qty: 0, net: 0 };
    cats.set(name, { qty: known.qty + Number(row.qty), net: money(known.net + Number(row.net)) });
  }

  const top = db
    .prepare(
      `SELECT oi.product_name AS name, SUM(oi.quantity) AS qty, SUM(oi.subtotal) AS net
       ${SOLD_ITEMS_SQL} GROUP BY oi.product_id
       ORDER BY qty DESC, net DESC, oi.product_id LIMIT ${MAX_TOP}`,
    )
    .all(start, end) as { name: string; qty: number; net: number }[];

  const payMinor = foldRest(
    pay,
    MAX_PAY,
    (amount) => amount,
    (a, b) => a + b,
  );
  return {
    day,
    orders: types.dineIn.n + types.takeaway.n + types.delivery.n,
    guests: Number(guests.n),
    sales: collected.netCollectedCents / factor,
    tax: money(collected.taxComponents.reduce((sum, row) => sum + Number(row.amount || 0), 0)),
    tips: ((extras.tips?.cashCents ?? 0) + (extras.tips?.nonCashCents ?? 0)) / factor,
    charges:
      chargesMinor(db, start, end, factor, getCurrencyFractionDigits(basis.currency)) / factor,
    discounts: extras.discountCents / factor,
    refunds: { n: collected.refundCount, amount: collected.refundedCents / factor },
    voids: extras.voidCount,
    pay: Object.fromEntries(
      Object.entries(payMinor).map(([name, amount]) => [name, amount / factor]),
    ),
    types,
    hours: salesByHour(db, start, end, basis.timezone, factor),
    cats: foldRest(
      cats,
      MAX_CATEGORIES,
      (row) => row.net,
      (a, b) => ({ qty: a.qty + b.qty, net: money(a.net + b.net) }),
    ),
    top: top.map((row) => ({
      name: safeName(row.name, 'Item'),
      qty: Number(row.qty),
      net: money(row.net),
    })),
  };
}
