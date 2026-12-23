/**
 * Keeps this PC connected to the restaurant's Trivedi account: connecting, the regular check-in,
 * disconnecting, and the one question the order routes ask (may new orders be taken?).
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import {
  ACCOUNT_OLD_ORDER_CODE,
  ACCOUNT_STOPPED_CODE,
  isRestaurantPage,
  type AccountConnect,
  type AccountNotice,
  type AccountStatus,
} from '../../../shared/trivedi-account';
import { getSettingValue, parseDbTimestamp } from '../../db';
import { isDemoMode } from '../../demo/runtime';
import { sanitizeLogTail } from '../../lib/log-sanitizer';
import { isOfflineMode, onOfflineModeDisabled } from '../offline-mode';
import {
  DEVICE_TOKEN_PATTERN,
  deviceStorageAvailable,
  readDeviceToken,
  removeDeviceToken,
  requestDevice,
  saveDeviceToken,
  TRIVEDI_ORIGIN,
  trivediOrigin,
  type DeviceAnswer,
} from './device-client';
import {
  applyHeartbeat,
  connected,
  countGap,
  countRunning,
  cutHere,
  DAY_MS,
  evaluate,
  newState,
  parseState,
  readAccount,
  readHeartbeat,
  readPlace,
  tokenFound,
  type AccountState,
  type Clock,
} from './state';

const MINUTE_MS = 60_000;
/** While new orders are stopped, a table already being served can order more for this long. */
export const ADD_ITEMS_MS = DAY_MS;
export const HEARTBEAT_MS = 15 * MINUTE_MS;
/** After a check-in without a clear answer, sooner at first, then the normal rhythm. */
export const RETRY_MS = [1, 2, 5, 10].map((minutes) => minutes * MINUTE_MS);
export const POLL_MS = 3_000;
export const LINK_LIFETIME_MS = 15 * MINUTE_MS;
const STATE_FILE = 'trivedi-account.json';
const CODE_PATTERN = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const POLL_PATTERN = /^[a-f0-9]{64}$/;

export class AccountError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'AccountError';
  }
}

export type AccountServiceDeps = {
  clock: Clock;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
};

const realDeps: AccountServiceDeps = {
  clock: { wall: () => Date.now(), steady: () => performance.now() },
  setTimer: (run, ms) => {
    const timer = setTimeout(run, ms);
    timer.unref();
    return timer;
  },
  clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout),
};

type Attempt = {
  state: AccountConnect['state'];
  url: string;
  code: string;
  poll: string;
  endsAt: number;
  unreachable: boolean;
};

const NO_ATTEMPT: AccountConnect = {
  state: 'idle',
  url: null,
  code: null,
  expiresInSeconds: 0,
  unreachable: false,
};

function statePath(): string {
  return path.join(app.getPath('userData'), STATE_FILE);
}

function loadState(wall: number): AccountState {
  try {
    if (!fs.existsSync(statePath())) return newState(wall);
    return parseState(JSON.parse(fs.readFileSync(statePath(), 'utf8')), wall);
  } catch {
    return newState(wall);
  }
}

function saveState(state: AccountState): void {
  const target = statePath();
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(temp, target);
  } catch (error) {
    console.error('[Account] State could not be saved:', sanitizeLogTail(String(error)));
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/** The page the server names, if it is one of ours. A development stand-in may use its own origin. */
function acceptedLinkUrl(raw: unknown): string | null {
  if (isRestaurantPage(raw)) return raw;
  const origin = trivediOrigin();
  if (origin === TRIVEDI_ORIGIN || typeof raw !== 'string') return null;
  return raw.startsWith(`${origin}/restaurant/`) ? raw : null;
}

function timezone(): string {
  return getSettingValue('timezone') || Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function plainError(answer: DeviceAnswer): AccountError {
  if (answer.reason === 'offline_mode') {
    return new AccountError(409, 'Offline mode is on. Turn it off to connect.', 'offline_mode');
  }
  if (answer.status === 429) {
    return new AccountError(429, 'Too many tries. Wait a few minutes and try again.', 'busy');
  }
  return new AccountError(502, 'trivedipos.com could not be reached. Try again.', 'unreachable');
}

export function createAccountService(deps: AccountServiceDeps = realDeps) {
  let state: AccountState | null = null;
  let countedSteady = 0;
  let hasToken = false;
  let beatTimer: unknown = null;
  let pollTimer: unknown = null;
  let beating: Promise<void> | null = null;
  let failures = 0;
  let attempt: Attempt | null = null;
  let stopListening: (() => void) | null = null;
  /** Raised whenever the connection itself changes, so a late answer is thrown away. */
  let generation = 0;
  /** Raised whenever a connecting attempt starts or is cancelled. */
  let attemptNumber = 0;

  const { clock } = deps;
  const isoNow = () => new Date(clock.wall()).toISOString();

  function count(): AccountState {
    if (!state) throw new Error('The account service is not running');
    const steady = clock.steady();
    state = countRunning(state, steady - countedSteady, clock.wall());
    countedSteady = steady;
    return state;
  }

  function commit(next: AccountState): void {
    state = next;
    saveState(next);
  }

  function checkToken(): void {
    hasToken = readDeviceToken() !== null;
    const current = count();
    if (hasToken) state = tokenFound(current);
    else if (current.link) state = cutHere(current, 'token_lost');
  }

  function scheduleBeat(ms: number): void {
    deps.clearTimer(beatTimer);
    beatTimer = state && hasToken ? deps.setTimer(() => void heartbeat(), ms) : null;
  }

  async function beatOnce(): Promise<void> {
    checkToken();
    const token = readDeviceToken();
    const mine = generation;
    if (!token) {
      commit(count());
      return;
    }
    const answer = await requestDevice(
      'heartbeat',
      { ver: app.getVersion(), tz: timezone() },
      token,
    );
    if (!state || mine !== generation) return;
    const current = count();
    const heard = readHeartbeat(answer, current.link?.place?.id ?? null);
    commit(applyHeartbeat(current, heard, isoNow()));
    if (heard.meaning !== 'unclear') {
      failures = 0;
      scheduleBeat(HEARTBEAT_MS);
    } else {
      const waited = answer.status === 429 ? HEARTBEAT_MS : RETRY_MS[failures];
      failures += 1;
      scheduleBeat(waited ?? HEARTBEAT_MS);
    }
  }

  /** One check-in with the website. Never throws; asked twice at once, it runs once. */
  function heartbeat(): Promise<void> {
    if (!state) return Promise.resolve();
    beating ??= beatOnce()
      .catch((error) => {
        console.error('[Account] Check-in failed:', sanitizeLogTail(String(error)));
        scheduleBeat(HEARTBEAT_MS);
      })
      .finally(() => {
        beating = null;
      });
    return beating;
  }

  function start(): void {
    if (state || isDemoMode()) return;
    countedSteady = clock.steady();
    state = countGap(loadState(clock.wall()), clock.wall());
    checkToken();
    saveState(count());
    stopListening = onOfflineModeDisabled(() => void heartbeat());
    void heartbeat();
  }

  function stop(): void {
    if (!state) return;
    saveState(count());
    deps.clearTimer(beatTimer);
    deps.clearTimer(pollTimer);
    stopListening?.();
    generation += 1;
    attemptNumber += 1;
    beatTimer = pollTimer = stopListening = attempt = null;
    state = null;
    failures = 0;
  }

  function getNotice(): AccountNotice {
    return state ? evaluate(count()) : { phase: 'connected', stopped: false, daysLeft: null };
  }

  function getStatus(): AccountStatus {
    const link = state?.link ?? null;
    return {
      ...getNotice(),
      available: state !== null,
      storageAvailable: deviceStorageAvailable(),
      offlineMode: isOfflineMode(),
      linked: Boolean(state && link && hasToken),
      placeName: link?.place?.name || null,
      accountName: link?.account?.name || null,
      accountEmail: link?.account?.email || null,
      connectedAt: link?.connectedAt ?? null,
      lastContactAt: state?.lastContactAt ?? null,
    };
  }

  function getConnect(): AccountConnect {
    if (!attempt) return NO_ATTEMPT;
    const left = Math.max(0, attempt.endsAt - clock.steady());
    return {
      state: attempt.state,
      url: attempt.url,
      code: attempt.code,
      expiresInSeconds: attempt.state === 'waiting' ? Math.ceil(left / 1000) : 0,
      unreachable: attempt.unreachable,
    };
  }

  function assertRunning(): void {
    if (!state) throw new AccountError(409, 'This cannot be connected here', 'unavailable');
  }

  async function startConnect(): Promise<AccountConnect> {
    assertRunning();
    if (!deviceStorageAvailable()) {
      throw new AccountError(
        409,
        'This computer cannot keep the connection safely: Windows protected storage is not available.',
        'storage_unavailable',
      );
    }
    if (hasToken && !state?.cut) {
      throw new AccountError(409, 'This PC is already connected', 'already_connected');
    }
    cancelConnect();
    const mine = attemptNumber;
    const answer = await requestDevice(
      'start',
      { name: os.hostname().slice(0, 60) || 'PC', ver: app.getVersion() },
      null,
    );
    if (mine !== attemptNumber) throw new AccountError(409, 'Try again', 'busy');
    const { code, poll } = (answer.data ?? {}) as { code?: unknown; poll?: unknown };
    const url = acceptedLinkUrl(answer.data?.url);
    if (
      !answer.ok ||
      !url ||
      typeof code !== 'string' ||
      !CODE_PATTERN.test(code) ||
      typeof poll !== 'string' ||
      !POLL_PATTERN.test(poll)
    ) {
      throw plainError(answer);
    }
    attempt = {
      state: 'waiting',
      url,
      code,
      poll,
      // Counted here, because this PC's clock may not agree with the server's.
      endsAt: clock.steady() + LINK_LIFETIME_MS,
      unreachable: false,
    };
    pollTimer = deps.setTimer(() => void pollOnce(), POLL_MS);
    return getConnect();
  }

  function cancelConnect(): void {
    attemptNumber += 1;
    deps.clearTimer(pollTimer);
    pollTimer = null;
    attempt = null;
  }

  async function pollOnce(): Promise<void> {
    const current = attempt;
    if (!current || current.state !== 'waiting') return;
    if (clock.steady() >= current.endsAt) {
      current.state = 'expired';
      return;
    }
    const answer = await requestDevice('poll', { poll: current.poll }, null);
    const token = answer.data?.token;
    const linked =
      answer.ok &&
      answer.data?.status === 'linked' &&
      typeof token === 'string' &&
      DEVICE_TOKEN_PATTERN.test(token);
    if (attempt !== current || !state) {
      // Cancelled while the website said yes: give the connection back.
      if (linked) void requestDevice('unlink', {}, token);
      return;
    }
    if (linked) {
      finishConnect(current, token, answer.data ?? {});
      return;
    }
    if (answer.ok && answer.data?.status === 'expired') {
      current.state = 'expired';
      return;
    }
    current.unreachable = !answer.ok;
    pollTimer = deps.setTimer(() => void pollOnce(), POLL_MS);
  }

  function finishConnect(current: Attempt, token: string, data: Record<string, unknown>): void {
    try {
      saveDeviceToken(token);
    } catch (error) {
      console.error('[Account] Connection not saved:', sanitizeLogTail(String(error)));
      current.state = 'failed';
      void requestDevice('unlink', {}, token);
      return;
    }
    generation += 1;
    hasToken = true;
    failures = 0;
    const at = isoNow();
    const link = { place: readPlace(data.place), account: readAccount(data.account) };
    commit(connected(count(), { ...link, connectedAt: at }, at));
    current.state = 'connected';
    scheduleBeat(POLL_MS);
  }

  /** Forgets the connection here, and tells the website when it can be reached. */
  async function disconnect(): Promise<{ told: boolean }> {
    assertRunning();
    const token = readDeviceToken();
    cancelConnect();
    generation += 1;
    deps.clearTimer(beatTimer);
    removeDeviceToken();
    hasToken = false;
    commit(cutHere(count(), 'disconnected'));
    if (!token) return { told: false };
    const answer = await requestDevice('unlink', {}, token);
    return { told: answer.ok || answer.status === 401 };
  }

  /** Null whenever new orders may be taken, which includes every doubt. */
  function newOrdersStopped(): AccountNotice | null {
    try {
      const notice = state ? getNotice() : null;
      return notice?.stopped ? notice : null;
    } catch {
      return null;
    }
  }

  return {
    start,
    stop,
    heartbeat,
    getNotice,
    getStatus,
    getConnect,
    startConnect,
    cancelConnect,
    disconnect,
    newOrdersStopped,
  };
}

export type AccountService = ReturnType<typeof createAccountService>;

let service = createAccountService();

/** Only the running program starts this; until then nothing is ever refused. */
export function trivediAccount(): AccountService {
  return service;
}

/** Tests swap in a service with their own clock. */
export function setTrivediAccountForTests(next: AccountService | null): void {
  service.stop();
  service = next ?? createAccountService();
}

const STOPPED_REASON: Record<AccountNotice['phase'], string> = {
  not_connected: 'this PC is not connected to a Trivedi account yet',
  connected: '',
  offline: 'this PC has not reached trivedipos.com for 45 days',
  off: 'this restaurant is switched off in the Trivedi account',
  unlinked: 'this PC is no longer connected to the Trivedi account',
};

/** Throws a clear refusal when new orders have stopped. Paying, reports and settings never ask. */
export function assertNewOrdersAllowed(): void {
  const stopped = service.newOrdersStopped();
  if (!stopped) return;
  throw Object.assign(
    new Error(
      `New orders are stopped: ${STOPPED_REASON[stopped.phase]}. ` +
        'Open orders can still be finished and paid. The owner can connect in Settings > Account.',
    ),
    { statusCode: 409, code: ACCOUNT_STOPPED_CODE },
  );
}

/**
 * Adding to an order that is already open works for its first 24 hours, also when new orders have
 * stopped. An unreadable or future time (a changed clock) counts as recent.
 */
export function assertItemsAllowed(orderCreatedAt: unknown): void {
  const age = Date.now() - parseDbTimestamp(String(orderCreatedAt ?? '')).getTime();
  if (!(age >= ADD_ITEMS_MS) || !service.newOrdersStopped()) return;
  throw Object.assign(
    new Error(
      'This order is more than 24 hours old and new orders are stopped, so nothing can be added ' +
        'to it. It can still be finished and paid. The owner can connect in Settings > Account.',
    ),
    { statusCode: 409, code: ACCOUNT_OLD_ORDER_CODE },
  );
}
