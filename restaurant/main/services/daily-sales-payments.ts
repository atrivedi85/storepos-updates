import type { getDatabase } from '../db';

export type DailySalesExportPaymentLineRow = {
  bill_number: string;
  order_number: string;
  payment_time: string;
  method: string;
  amount: number;
  transaction_id: string;
  /** Tip on this payment, apart from `amount`; absent when there was none. */
  tip_amount?: number;
};

/** Every ledger line of the bills paid in the window, so the amounts add up to gross collected. */
export function dailySalesPaymentLines(
  db: ReturnType<typeof getDatabase>,
  start: string,
  end: string,
  timezone: string,
  storeLocalTimestamp: (value: string, timezone: string) => string,
): DailySalesExportPaymentLineRow[] {
  const rows = db
    .prepare(
      `
    SELECT
      b.bill_number AS bill_number,
      o.order_number AS order_number,
      COALESCE(NULLIF(json_extract(je.value, '$.timestamp'), ''), b.paid_at) AS payment_time,
      COALESCE(pm.name, NULLIF(json_extract(je.value, '$.method'), ''), 'unknown') AS method,
      json_extract(je.value, '$.amount') AS amount,
      json_extract(je.value, '$.tip_amount') AS tip_amount,
      json_extract(je.value, '$.transaction_id') AS transaction_id
    FROM bills b
    LEFT JOIN orders o ON o.id = b.order_id
    JOIN json_each(CASE
      WHEN json_valid(b.payment_details) AND json_type(b.payment_details) = 'array'
        THEN b.payment_details
      WHEN json_valid(b.payment_details)
        THEN json_array(b.payment_details)
      ELSE '[]'
    END) je
    LEFT JOIN payment_methods pm
      ON pm.id = CAST(json_extract(je.value, '$.payment_method_id') AS INTEGER)
    WHERE b.paid_at >= ? AND b.paid_at < ?
      AND json_type(je.value) = 'object'
    ORDER BY payment_time, b.id, je.key
  `,
    )
    .all(start, end) as Array<{
    bill_number: string | null;
    order_number: string | null;
    payment_time: string | null;
    method: string;
    amount: unknown;
    tip_amount: unknown;
    transaction_id: unknown;
  }>;
  return rows.map((row) => ({
    bill_number: row.bill_number == null ? '' : String(row.bill_number),
    order_number: row.order_number == null ? '' : String(row.order_number),
    payment_time: row.payment_time ? storeLocalTimestamp(row.payment_time, timezone) : '',
    method: String(row.method),
    amount: typeof row.amount === 'number' ? row.amount : 0,
    transaction_id: typeof row.transaction_id === 'string' ? row.transaction_id : '',
    ...(typeof row.tip_amount === 'number' && row.tip_amount > 0
      ? { tip_amount: row.tip_amount }
      : {}),
  }));
}
