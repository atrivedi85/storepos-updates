/**
 * When the daily numbers are sent to the owner's Trivedi account, with a fake clock and a fake
 * website: only when connected, only days that changed, 14 days a call, 92 days at the first
 * connection, again after a day close, a late refund or a restored database, and slower after
 * every failure.
 *
 * Usage: node tests/run-electron-node-test.cjs tests/trivedi-totals-sync.test.ts
 */
const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-trivedi-sync-'));
Module._load = function (request: string, _parent: unknown, _isMain: boolean) {
  if (request === 'electron')
    return {
      app: { isPackaged: true, getPath: () => testDir, getVersion: () => 'test' },
      safeStorage: { isEncryptionAvailable: () => false },
    };
  return originalLoad.apply(this, arguments as any);
};

import * as assert from 'node:assert/strict';
const { initTestDb, seedOwnerUser, closeDatabase } = require('./helpers/test-setup');
const {
  TotalsSync,
  startTotalsSync,
  stopTotalsSync,
} = require('../main/services/trivedi-account/totals-sync');

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const TODAY = '2026-12-23';
const stamp = (ms: number) => new Date(ms).toISOString().replace('T', ' ').replace(/\..*$/, '');
const dayBack = (back: number) =>
  new Date(Date.parse(`${TODAY}T00:00:00Z`) - back * DAY).toISOString().slice(0, 10);

type Answer = { ok: boolean; status: number };
type Call = { at: number; days: any[]; tz: string; dayStart: number };

async function main() {
  const db = initTestDb();
  const set = (key: string, value: string) =>
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
  set('country', 'US');
  set('currency', 'USD');
  set('timezone', 'UTC');
  const { userId } = seedOwnerUser(db);

  let clock = Date.parse(`${TODAY}T18:00:00Z`);
  let token: string | null = null;
  let answer: (days: any[]) => Answer = () => ({ ok: true, status: 200 });
  let calls: Call[] = [];
  let pauses = 0;
  let onPause: (() => void) | null = null;
  const deps = {
    now: () => clock,
    pause: async () => {
      pauses += 1;
      onPause?.();
    },
    token: () => token,
    post: async (name: string, body: any) => {
      assert.equal(name, 'totals');
      calls.push({ at: clock, days: body.days, tz: body.tz, dayStart: body.dayStart });
      return answer(body.days);
    },
  };
  const make = () => new TotalsSync(deps);
  const tick = async (sync: any, forwardMs = 0) => {
    clock += forwardMs;
    calls = [];
    pauses = 0;
    return sync.tick();
  };
  const sentDays = () => calls.flatMap((call) => call.days.map((day) => day.day));

  let number = 0;
  const sell = (when: number, amount: number) => {
    number += 1;
    const time = stamp(when);
    const orderId = db
      .prepare(
        `INSERT INTO orders (order_number, user_id, type, status, subtotal, total, created_at, updated_at)
         VALUES (?, ?, 'takeaway', 'completed', ?, ?, ?, ?)`,
      )
      .run(`O-${number}`, userId, amount, amount, time, time).lastInsertRowid;
    return db
      .prepare(
        `INSERT INTO bills (bill_number, order_id, subtotal, total, paid_amount, payment_status, payment_details, paid_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?)`,
      )
      .run(
        `B-${number}`,
        orderId,
        amount,
        amount,
        amount,
        JSON.stringify([{ method: 'cash', amount, timestamp: time }]),
        time,
        time,
        time,
      ).lastInsertRowid;
  };
  const noonOf = (back: number) => Date.parse(`${dayBack(back)}T12:00:00Z`);
  const bills = Array.from({ length: 30 }, (_, back) => sell(noonOf(back * 3), 10 + back));
  sell(noonOf(91), 5);
  sell(noonOf(92), 5);
  sell(noonOf(200), 5);

  try {
    console.log('Not connected');
    const sync = make();
    assert.equal(await tick(sync), 'idle');
    assert.deepEqual([calls.length, pauses], [0, 0], 'nothing is sent or even added up');
    assert.deepEqual(
      fs.readdirSync(testDir).filter((name: string) => name.includes('totals')),
      [],
      'nothing is written',
    );

    console.log('First connection');
    token = 'a'.repeat(64);
    assert.equal(await tick(sync, MINUTE), 'sent', 'starts on the next minute');
    assert.equal(calls.length, 3, '31 days with sales in batches');
    assert.deepEqual(
      calls.map((call) => call.days.length),
      [14, 14, 3],
      'at most 14 days a call',
    );
    assert.equal(calls[0].tz, 'UTC');
    assert.ok(
      calls.every((call) => call.dayStart === 0),
      'midnight is minute 0, in every call',
    );
    assert.equal(sentDays()[0], TODAY, 'today first');
    assert.ok(sentDays().includes(dayBack(91)), 'the 92nd day is included');
    assert.ok(!sentDays().includes(dayBack(92)), 'older days are not');
    assert.ok(!sentDays().includes(dayBack(1)), 'days without any order are not sent');
    assert.equal(calls[0].days[0].sales, 10, 'the real numbers');
    assert.equal(pauses, 31, 'a pause after every day, so orders are never held up');
    const saved = fs.readFileSync(path.join(testDir, 'trivedi-totals.json'), 'utf8');
    assert.ok(!saved.includes(token), 'the token is not in the file');

    console.log('Every 15 minutes, only what changed');
    assert.equal(await tick(sync, 14 * MINUTE), 'idle', 'not before 15 minutes');
    assert.equal(await tick(sync, MINUTE), 'nothing_changed');
    assert.deepEqual([calls.length, pauses], [0, 0], 'a quiet register is not added up again');
    sell(clock, 7);
    await tick(sync, 15 * MINUTE);
    assert.deepEqual(sentDays(), [TODAY], 'a new sale sends today');
    assert.equal(calls[0].days[0].sales, 17);

    console.log('A refund on an old sale');
    const old = bills[10]; // 30 days back
    db.prepare(
      `INSERT INTO refunds (bill_id, amount_cents, method, approved_by, created_by, created_at) VALUES (?, 400, 'cash', ?, ?, ?)`,
    ).run(old, userId, userId, stamp(clock));
    db.prepare("UPDATE bills SET payment_status = 'partial', updated_at = ? WHERE id = ?").run(
      stamp(clock),
      old,
    );
    await tick(sync, 15 * MINUTE);
    assert.deepEqual(sentDays(), [dayBack(30)], 'the day of the sale is sent again');
    assert.deepEqual(calls[0].days[0].refunds, { n: 1, amount: 4 });
    assert.equal(calls[0].days[0].sales, 16);

    console.log('Closing the day');
    const close = (date: string) =>
      db
        .prepare(
          `INSERT INTO cash_closures (scope, business_date, period_start, period_end, opening_float_cents,
             expected_cash_cents, counted_cash_cents, variance_cents, gross_collected_cents, refunded_cents,
             net_collected_cents, bill_count, refund_count, payment_methods_json, staff_sales_json,
             tax_components_json, z_number, closed_by, created_at)
           VALUES ('day', ?, 'a', 'b', 0, 0, 0, 0, 0, 0, 0, 0, 0, '[]', '[]', '[]', ?, ?, ?)`,
        )
        .run(date, ++number, userId, stamp(clock));
    await tick(sync, 15 * MINUTE);
    sell(clock, 3);
    close(TODAY);
    assert.equal(await tick(sync, MINUTE), 'sent', 'sent the next minute, not after 15');
    assert.equal(calls[0].days[0].sales, 20);
    assert.equal(await tick(sync, MINUTE), 'idle', 'and only once');

    console.log('Restart');
    const again = make();
    assert.equal(await tick(again, MINUTE), 'nothing_changed', 'what was sent is remembered');
    assert.equal(calls.length, 0);

    console.log('Failures');
    sell(clock, 1);
    answer = () => ({ ok: false, status: 0 });
    const attempts: number[] = [];
    let quiet = 0;
    await tick(again, 15 * MINUTE);
    const failedAt = clock;
    for (let minute = 1; minute <= 260; minute++) {
      if (minute === 100) close(dayBack(1));
      const outcome = await tick(again, MINUTE);
      if (outcome === 'failed') attempts.push((clock - failedAt) / MINUTE);
      else quiet += 1;
    }
    assert.deepEqual(
      attempts,
      [2, 6, 14, 30, 62, 122, 182, 242],
      'waits 2, 4, 8, 16, 32, then 60 minutes, also when a day is closed meanwhile',
    );
    assert.equal(quiet, 252);
    answer = () => ({ ok: false, status: 503 });
    assert.equal(await tick(again, 60 * MINUTE), 'failed', 'a server error is a failure too');
    answer = () => ({ ok: true, status: 200 });
    assert.equal(await tick(again, 60 * MINUTE), 'sent', 'nothing was lost');
    assert.deepEqual(sentDays(), [TODAY]);
    assert.equal(calls[0].days[0].sales, 21);
    assert.equal(await tick(again, 15 * MINUTE), 'nothing_changed', 'back to every 15 minutes');

    console.log('A batch that fails half way');
    token = 'b'.repeat(64);
    let accepted = 0;
    answer = () => ({ ok: accepted++ < 1, status: accepted <= 1 ? 200 : 500 });
    assert.equal(await tick(again, MINUTE), 'failed', 'a new connection sends at once');
    assert.equal(calls.length, 2);
    answer = () => ({ ok: true, status: 200 });
    assert.equal(await tick(again, 2 * MINUTE), 'sent');
    assert.deepEqual(
      calls.map((call) => call.days.length),
      [14, 2], // midnight has passed since, so the oldest day dropped out of the 92
      'only the days that were not accepted yet',
    );

    console.log('A day the website refuses');
    token = 'c'.repeat(64);
    const bad = dayBack(6);
    const refuseBad = (days: any[]) =>
      days.some((day) => day.day === bad) ? { ok: false, status: 400 } : { ok: true, status: 200 };
    answer = refuseBad;
    assert.equal(await tick(again, MINUTE), 'sent');
    assert.equal(calls.length, 1 + 14 + 2, 'the refused batch goes one by one');
    assert.equal(await tick(again, 15 * MINUTE), 'nothing_changed');
    assert.equal(calls.length, 0, 'the bad day is not offered again and again');

    console.log('A restored database');
    answer = () => ({ ok: true, status: 200 });
    db.prepare('UPDATE bills SET paid_amount = 99 WHERE id = ?').run(bills[20]); // 60 days back
    assert.equal(await tick(again, 15 * MINUTE), 'nothing_changed', 'an old silent change waits');
    again.databaseReplaced();
    assert.equal(await tick(again, MINUTE), 'sent', 'every day is compared');
    assert.deepEqual(sentDays(), [bad, dayBack(60)], 'only the different ones are sent');

    console.log('Once a day everything is compared');
    db.prepare('UPDATE bills SET paid_amount = 98 WHERE id = ?').run(bills[20]);
    clock += DAY - 15 * MINUTE;
    await tick(again, 0);
    assert.deepEqual(sentDays(), [], 'not before a day has passed');
    await tick(again, 15 * MINUTE);
    assert.deepEqual(sentDays(), [dayBack(60)]);

    console.log('Another day start');
    // An order at 01:00 moves to the day before when the day starts at 04:00.
    const early = Date.parse(`${dayBack(4)}T01:00:00Z`);
    sell(early, 40);
    db.prepare('UPDATE orders SET updated_at = ? WHERE id = (SELECT MAX(id) FROM orders)').run(
      stamp(clock),
    );
    await tick(again, 15 * MINUTE);
    assert.deepEqual(sentDays(), [dayBack(4)]);
    set('business_day_start_time', '04:00');
    await tick(again, 15 * MINUTE);
    const moved = Object.fromEntries(calls.flatMap((c) => c.days.map((d) => [d.day, d.sales])));
    assert.deepEqual(moved, { [dayBack(5)]: 40, [dayBack(4)]: 0 }, 'both days are corrected');
    assert.equal(calls[0].dayStart, 240);
    // No order lies between 04:00 and 04:30, so every number stays the same.
    set('business_day_start_time', '04:30');
    answer = () => ({ ok: false, status: 503 });
    assert.equal(await tick(again, 15 * MINUTE), 'failed');
    answer = () => ({ ok: true, status: 200 });
    assert.equal(await tick(again, 2 * MINUTE), 'sent', 'tried again until the website knows it');
    assert.equal(sentDays().length, 1, 'one day is enough to carry the new day start');
    assert.equal(calls[0].dayStart, 270);
    assert.equal(await tick(again, 15 * MINUTE), 'nothing_changed', 'and it is told only once');

    console.log('An emptied database keeps the history on the website');
    const orders = db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
    assert.ok(orders > 0);
    db.exec(
      'PRAGMA foreign_keys = OFF; DELETE FROM refunds; DELETE FROM bills; DELETE FROM orders;',
    );
    again.databaseReplaced();
    assert.equal(await tick(again, 15 * MINUTE), 'nothing_changed');
    assert.equal(calls.length, 0, 'no zeros are sent over real numbers');

    console.log('Stopping, offline mode');
    for (let back = 0; back < 5; back++) sell(noonOf(back), 50);
    onPause = () => again.stop();
    again.databaseReplaced();
    assert.equal(await tick(again, 15 * MINUTE), 'stopped', 'gives up between two days');
    assert.deepEqual([pauses, calls.length], [1, 0]);
    onPause = null;
    assert.equal(await tick(again, 15 * MINUTE), 'idle');
    const offline = make();
    set('offline_mode', 'true');
    assert.equal(await tick(offline, 15 * MINUTE), 'idle', 'the offline switch stops it');
    set('offline_mode', 'false');

    console.log('Two ticks at once');
    calls = [];
    const [one, two] = await Promise.all([offline.tick(), offline.tick()]);
    assert.deepEqual([one, two, calls.length], ['sent', 'sent', 1], 'share one pass');

    console.log('A damaged memory file');
    fs.writeFileSync(path.join(testDir, 'trivedi-totals.json'), '{oops');
    assert.equal(await tick(make(), MINUTE), 'sent', 'everything is sent again');

    console.log('Start and stop');
    const realSetInterval = global.setInterval;
    let started = 0;
    (global as any).setInterval = (...args: any[]) => {
      started += 1;
      return (realSetInterval as any)(...args);
    };
    startTotalsSync();
    startTotalsSync();
    stopTotalsSync();
    stopTotalsSync();
    global.setInterval = realSetInterval;
    assert.equal(started, 2, 'starting twice replaces the first timer');
    console.log('Totals sync passed');
  } finally {
    closeDatabase();
    fs.rmSync(testDir, { recursive: true, force: true });
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
