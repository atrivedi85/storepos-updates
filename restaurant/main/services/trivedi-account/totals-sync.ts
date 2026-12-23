/**
 * Sends the business days whose numbers changed to the owner's Trivedi account: every 15 minutes
 * and soon after the day is closed. Works in the background one day at a time, so the register
 * never waits for it, and does nothing at all until this PC is connected.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { getDatabase, isDatabaseOpen, onDatabaseReplaced, parseDbTimestamp } from '../../db';
import { isOfflineMode } from '../offline-mode';
import {
  buildDayTotals,
  businessDayOf,
  dayHasRecords,
  dayStartMinutes,
  readDayBasis,
} from './day-totals';
import type { DayBasis, DayTotals } from './day-totals';
import { postDevice, readDeviceToken } from './device-client';

const STATE_FILE = 'trivedi-totals.json';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const TICK_MS = MINUTE;
const SEND_EVERY_MS = 15 * MINUTE;
const RETRY_FIRST_MS = 2 * MINUTE;
const RETRY_MAX_MS = 60 * MINUTE;
const DAYS_PER_CALL = 14;
const DAYS_KEPT = 92;
const PAUSE_BETWEEN_DAYS_MS = 250;

type SentState = {
  /** Which connection the days were sent on; a new connection starts from nothing. */
  link: string;
  /** The time zone, day start and currency the days were worked out with. */
  basis: string;
  /** Hash of what was last accepted, per business day. */
  days: Record<string, string>;
};

/** What the sender needs from outside, so tests can bring their own clock and website. */
export interface TotalsSyncDeps {
  now: () => number;
  pause: () => Promise<void>;
  token: () => string | null;
  post: (name: string, body: unknown) => Promise<{ ok: boolean; status: number; reason?: string }>;
}

const realDeps: TotalsSyncDeps = {
  now: () => Date.now(),
  pause: () =>
    new Promise((resolve) => {
      setTimeout(resolve, PAUSE_BETWEEN_DAYS_MS).unref?.();
    }),
  token: readDeviceToken,
  post: postDevice,
};

const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 32);
const sqlStamp = (ms: number) => new Date(ms).toISOString().replace('T', ' ').replace(/\..*$/, '');
const shiftDay = (day: string, by: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY).toISOString().slice(0, 10);

function statePath(): string {
  return path.join(app.getPath('userData'), STATE_FILE);
}

/** Kept beside the database, not in it: restoring a backup must not restore "already sent" too. */
function readState(link: string): SentState {
  try {
    const saved = JSON.parse(fs.readFileSync(statePath(), 'utf8')) as SentState;
    if (saved.link === link && saved.days && typeof saved.days === 'object') return saved;
  } catch {
    // Missing or unreadable: everything is simply sent again.
  }
  return { link, basis: '', days: {} };
}

function writeState(state: SentState): void {
  const target = statePath();
  const temp = `${target}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(temp, target);
  } catch {
    // A full or locked disk only means the same days are sent again later.
  }
}

type Outcome = 'idle' | 'sent' | 'nothing_changed' | 'failed' | 'stopped';

export class TotalsSync {
  private readonly deps: TotalsSyncDeps;
  private stopped = false;
  private running: Promise<Outcome> | null = null;
  private nextAt = 0;
  private failures = 0;
  private link = '';
  private lastClose: number | null = null;
  private checkAllAt = 0;
  private changesFrom = 0;
  /** Raised when the database is swapped, so a pass that is under way gives up. */
  private generation = 0;
  /** Days the website refused, by content: not offered again until they change. */
  private readonly refused = new Map<string, string>();

  constructor(deps: Partial<TotalsSyncDeps> = {}) {
    this.deps = { ...realDeps, ...deps };
  }

  /** Called every minute; almost always returns at once. */
  tick(): Promise<Outcome> {
    if (this.running) return this.running;
    this.running = this.pass()
      .catch(() => this.fail())
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }

  stop(): void {
    this.stopped = true;
    this.generation += 1;
  }

  /** A restored or replaced database: every day has to be compared again. */
  databaseReplaced(): void {
    this.generation += 1;
    this.checkAllAt = 0;
    this.lastClose = null;
    this.nextAt = 0;
  }

  private fail(): Outcome {
    const wait = Math.min(RETRY_FIRST_MS * 2 ** this.failures, RETRY_MAX_MS);
    this.failures += 1;
    this.nextAt = this.deps.now() + wait;
    return 'failed';
  }

  private async pass(): Promise<Outcome> {
    if (this.stopped || !isDatabaseOpen() || isOfflineMode()) return 'idle';
    const token = this.deps.token();
    if (!token) return 'idle';
    const startedAt = this.deps.now();
    const link = digest(token);
    if (link !== this.link) {
      this.link = link;
      this.checkAllAt = 0;
      this.failures = 0;
      this.nextAt = 0;
    }
    const db = getDatabase();
    const close = (
      db
        .prepare("SELECT COALESCE(MAX(id), 0) AS id FROM cash_closures WHERE scope = 'day'")
        .get() as { id: number }
    ).id;
    const dayClosed = this.lastClose !== null && close > this.lastClose;
    if (startedAt < this.nextAt && !(dayClosed && this.failures === 0)) return 'idle';

    const basis = readDayBasis(db);
    const state = readState(link);
    // Another day start or time zone moves orders between days that were already sent.
    const moved = state.basis !== JSON.stringify(basis);
    const checkAll = moved || startedAt >= this.checkAllAt;
    if (checkAll) this.refused.clear();
    const outcome = await this.sendChanged(this.daysToCheck(startedAt, basis, checkAll), {
      basis,
      state,
      moved,
    });
    if (outcome === 'stopped') return outcome;
    if (outcome === 'failed') return this.fail();

    this.failures = 0;
    this.lastClose = close;
    if (moved) writeState({ ...state, basis: JSON.stringify(basis) });
    // A little overlap, for writes that landed in the second this pass began.
    this.changesFrom = startedAt - 2 * MINUTE;
    if (checkAll) this.checkAllAt = startedAt + DAY;
    this.nextAt = startedAt + SEND_EVERY_MS;
    return outcome;
  }

  /** Newest first, so the owner sees today before the history arrives. */
  private daysToCheck(at: number, basis: DayBasis, all: boolean): string[] {
    const today = businessDayOf(new Date(at), basis);
    const oldest = shiftDay(today, 1 - DAYS_KEPT);
    const days = new Set<string>();
    if (all) {
      for (let back = 0; back < DAYS_KEPT; back++) days.add(shiftDay(today, -back));
    } else {
      // Only days with an order or bill written since the last pass; adding up a busy day is not free.
      const since = sqlStamp(this.changesFrom);
      const kept = sqlStamp(at - (DAYS_KEPT + 1) * DAY);
      const touched = getDatabase()
        .prepare(
          `SELECT created_at, paid_at FROM bills WHERE created_at >= ? AND updated_at >= ?
           UNION SELECT created_at, NULL FROM orders WHERE created_at >= ? AND updated_at >= ?`,
        )
        .all(kept, since, kept, since) as { created_at: string; paid_at: string | null }[];
      for (const row of touched) {
        const from = businessDayOf(parseDbTimestamp(row.created_at), basis);
        const to = row.paid_at ? businessDayOf(parseDbTimestamp(row.paid_at), basis) : from;
        for (let day = from; day <= to; day = shiftDay(day, 1)) days.add(day);
      }
    }
    return [...days].filter((day) => day >= oldest).sort((a, b) => (a < b ? 1 : -1));
  }

  private async sendChanged(
    days: string[],
    { basis, state, moved }: { basis: DayBasis; state: SentState; moved: boolean },
  ): Promise<Outcome> {
    const generation = this.generation;
    const current = () => !this.stopped && generation === this.generation && isDatabaseOpen();
    const waiting: { totals: DayTotals; hash: string }[] = [];
    let unchanged: (typeof waiting)[number] | null = null;
    let sent = false;

    const flush = async (batch: typeof waiting): Promise<Outcome> => {
      const answer = await this.deps.post('totals', {
        tz: basis.timezone,
        dayStart: dayStartMinutes(basis),
        days: batch.map((row) => row.totals),
      });
      if (!current()) return 'stopped';
      if (answer.ok) {
        for (const row of batch) state.days[row.totals.day] = row.hash;
        writeState(state);
        sent = true;
        return 'sent';
      }
      // 400/413 is about the content: find the one bad day, so it cannot hold up the others.
      if (answer.status !== 400 && answer.status !== 413) return 'failed';
      if (batch.length === 1) {
        this.refused.set(batch[0].totals.day, batch[0].hash);
        console.warn(`[Trivedi] The website refused the numbers of ${batch[0].totals.day}`);
        return 'nothing_changed';
      }
      for (const row of batch) {
        const outcome = await flush([row]);
        if (outcome === 'failed' || outcome === 'stopped') return outcome;
      }
      return 'sent';
    };

    for (const day of days) {
      if (!current()) return 'stopped';
      const db = getDatabase();
      // A day with nothing in it is not sent: a new PC or an emptied database must not wipe history.
      // The exception is a day whose orders now belong to its neighbour.
      if (dayHasRecords(db, day, basis) || (moved && state.basis && state.days[day])) {
        const totals = buildDayTotals(db, day, basis);
        const hash = digest(JSON.stringify([basis.timezone, totals]));
        if (state.days[day] !== hash && this.refused.get(day) !== hash) {
          waiting.push({ totals, hash });
        } else {
          unchanged ??= { totals, hash };
        }
        await this.deps.pause();
        if (!current()) return 'stopped';
      }
      if (waiting.length === DAYS_PER_CALL) {
        const outcome = await flush(waiting.splice(0));
        if (outcome === 'failed' || outcome === 'stopped') return outcome;
      }
    }
    if (waiting.length > 0) {
      const outcome = await flush(waiting);
      if (outcome === 'failed' || outcome === 'stopped') return outcome;
    }
    if (moved && !sent && unchanged) {
      // The website learns the new day start or time zone only together with a day.
      const outcome = await flush([unchanged]);
      if (outcome === 'failed' || outcome === 'stopped') return outcome;
    }
    const oldest = days[days.length - 1];
    if (days.length >= DAYS_KEPT && Object.keys(state.days).some((day) => day < oldest)) {
      state.days = Object.fromEntries(Object.entries(state.days).filter(([day]) => day >= oldest));
      writeState(state);
    }
    return sent ? 'sent' : 'nothing_changed';
  }
}

let active: { sync: TotalsSync; timer: NodeJS.Timeout; unsubscribe: () => void } | null = null;

/** Starts the background check; the first look waits a minute so opening the program stays quick. */
export function startTotalsSync(): void {
  stopTotalsSync();
  const sync = new TotalsSync();
  const timer = setInterval(() => void sync.tick(), TICK_MS);
  timer.unref?.();
  active = { sync, timer, unsubscribe: onDatabaseReplaced(() => sync.databaseReplaced()) };
}

export function stopTotalsSync(): void {
  if (!active) return;
  clearInterval(active.timer);
  active.unsubscribe();
  active.sync.stop();
  active = null;
}
