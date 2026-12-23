/**
 * When may this PC take new orders? Pure rules, no files, network or timers.
 *
 * Time is counted, not compared: each limit has its own running total, so changing the PC's clock
 * cannot use a limit up. While the program runs, the steady clock is used. The time the PC was off
 * can only come from the calendar clock, so each such gap counts for at most a part of the limit.
 */
import type { AccountNotice } from '../../../shared/trivedi-account';

const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
/** Never connected: new orders work this long from the first start on this PC. */
export const TRIAL_MS = 14 * DAY_MS;
/** Connected, but no good answer: say so after 30 days, stop new orders after 45. */
export const OFFLINE_NOTICE_MS = 30 * DAY_MS;
export const OFFLINE_STOP_MS = 45 * DAY_MS;
/** Switched off or unlinked: new orders stop after 72 hours. */
export const CUT_STOP_MS = 72 * HOUR_MS;
/** The most one switched-off period of the PC can count, so one wrong clock never stops orders. */
export const MAX_GAP_MS = 7 * DAY_MS;
export const MAX_CUT_GAP_MS = DAY_MS;

export type AccountCut =
  /** The server's own words. */
  | 'off'
  | 'unlinked'
  /** Disconnected on this PC. */
  | 'disconnected'
  /** The saved connection can no longer be read (for example another Windows user). */
  | 'token_lost';

export type AccountLink = {
  place: { id: string; name: string } | null;
  account: { name: string; email: string } | null;
  connectedAt: string | null;
};

export type AccountState = {
  v: 1;
  /** Calendar time of the last count, for the next start. */
  countedAt: number;
  trialMs: number;
  offlineMs: number;
  cutMs: number;
  cut: AccountCut | null;
  link: AccountLink | null;
  lastContactAt: string | null;
};

export type Clock = { wall: () => number; steady: () => number };

export function newState(wall: number): AccountState {
  return {
    v: 1,
    countedAt: wall,
    trialMs: 0,
    offlineMs: 0,
    cutMs: 0,
    cut: null,
    link: null,
    lastContactAt: null,
  };
}

const CUTS: readonly unknown[] = ['off', 'unlinked', 'disconnected', 'token_lost'];
const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';
const total = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
const stamp = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
};

export function readPlace(value: unknown): { id: string; name: string } | null {
  const place = value as { id?: unknown; name?: unknown } | null | undefined;
  const id = text(place?.id, 64);
  return /^[A-Za-z0-9_-]+$/.test(id) ? { id, name: text(place?.name, 80) } : null;
}

export function readAccount(value: unknown): { name: string; email: string } | null {
  if (!value || typeof value !== 'object') return null;
  const account = value as { name?: unknown; email?: unknown };
  return { name: text(account.name, 80), email: text(account.email, 200) };
}

/** Reads a saved state; anything unreadable starts afresh, never as "stopped". */
export function parseState(raw: unknown, wall: number): AccountState {
  const saved = raw as Partial<AccountState> | null;
  if (!saved || typeof saved !== 'object' || saved.v !== 1) return newState(wall);
  return {
    v: 1,
    countedAt: total(saved.countedAt) || wall,
    trialMs: total(saved.trialMs),
    offlineMs: total(saved.offlineMs),
    cutMs: total(saved.cutMs),
    cut: CUTS.includes(saved.cut) ? (saved.cut as AccountCut) : null,
    link:
      saved.link && typeof saved.link === 'object'
        ? {
            place: readPlace(saved.link.place),
            account: readAccount(saved.link.account),
            connectedAt: stamp(saved.link.connectedAt),
          }
        : null,
    lastContactAt: stamp(saved.lastContactAt),
  };
}

function add(state: AccountState, ms: number, cutMs: number, wall: number): AccountState {
  return {
    ...state,
    countedAt: wall,
    trialMs: state.trialMs + ms,
    offlineMs: state.link && !state.cut ? state.offlineMs + ms : state.offlineMs,
    cutMs: state.cut ? state.cutMs + cutMs : 0,
  };
}

/** Counts time while the program runs, by the steady clock only. */
export function countRunning(state: AccountState, steadyMs: number, wall: number): AccountState {
  const ms = Math.max(0, steadyMs);
  return add(state, ms, ms, wall);
}

/** Counts, once at start, the time the PC was off. A clock set back counts nothing. */
export function countGap(state: AccountState, wall: number): AccountState {
  const gap = Math.max(0, wall - state.countedAt);
  return add(state, Math.min(gap, MAX_GAP_MS), Math.min(gap, MAX_CUT_GAP_MS), wall);
}

export function connected(state: AccountState, link: AccountLink, at: string): AccountState {
  return { ...state, link, cut: null, cutMs: 0, offlineMs: 0, lastContactAt: at };
}

export function cutHere(state: AccountState, cut: 'disconnected' | 'token_lost'): AccountState {
  if (state.cut === cut) return state;
  return { ...state, cut, cutMs: 0, link: cut === 'disconnected' ? null : state.link };
}

/** A connection that was unreadable for a while and is readable again. */
export function tokenFound(state: AccountState): AccountState {
  return state.cut === 'token_lost' ? { ...state, cut: null, cutMs: 0 } : state;
}

export type HeartbeatMeaning = 'active' | 'off' | 'unlinked' | 'unclear';

/**
 * What an answer means. Only the exact words of the contract count; a server error, a timeout or
 * anything unexpected is "unclear" and changes nothing.
 */
export function readHeartbeat(
  answer: { status: number; data: Record<string, unknown> | null },
  linkedPlaceId: string | null,
): { meaning: HeartbeatMeaning; place: { id: string; name: string } | null } {
  const unclear = { meaning: 'unclear' as const, place: null };
  if (answer.status === 401) {
    return answer.data?.code === 'unlinked' ? { meaning: 'unlinked', place: null } : unclear;
  }
  if (answer.status !== 200 || !answer.data) return unclear;
  const place = readPlace(answer.data.place);
  if (!place || (linkedPlaceId && place.id !== linkedPlaceId)) return unclear;
  if (answer.data.status === 'active') return { meaning: 'active', place };
  if (answer.data.status === 'off') return { meaning: 'off', place };
  return unclear;
}

export function applyHeartbeat(
  state: AccountState,
  heard: ReturnType<typeof readHeartbeat>,
  at: string,
): AccountState {
  if (heard.meaning === 'unclear') return state;
  const link: AccountLink = state.link ?? { place: null, account: null, connectedAt: null };
  const next = {
    ...state,
    lastContactAt: at,
    link: { ...link, place: heard.place ?? link.place },
  };
  if (heard.meaning === 'active') return { ...next, cut: null, cutMs: 0, offlineMs: 0 };
  // Going from "off" to "unlinked" or back does not start the 72 hours again.
  const alreadyCut = state.cut === 'off' || state.cut === 'unlinked';
  return { ...next, cut: heard.meaning, cutMs: alreadyCut ? state.cutMs : 0 };
}

function notice(phase: AccountNotice['phase'], leftMs: number): AccountNotice {
  const stopped = leftMs <= 0;
  return { phase, stopped, daysLeft: stopped ? 0 : Math.ceil(leftMs / DAY_MS) };
}

export function evaluate(state: AccountState): AccountNotice {
  if (state.cut === 'off' || state.cut === 'unlinked') {
    return notice(state.cut, CUT_STOP_MS - state.cutMs);
  }
  if (state.cut || !state.link) {
    // Disconnecting here never leaves less time than the 72 hours an unlinked PC gets.
    const grace = state.cut ? CUT_STOP_MS - state.cutMs : 0;
    return notice('not_connected', Math.max(TRIAL_MS - state.trialMs, grace));
  }
  if (state.offlineMs < OFFLINE_NOTICE_MS) {
    return { phase: 'connected', stopped: false, daysLeft: null };
  }
  return notice('offline', OFFLINE_STOP_MS - state.offlineMs);
}
