/**
 * The restaurant's Trivedi account, as the POS server and the screens both see it.
 * The rules themselves live in main/services/trivedi-account/state.ts.
 */
export const TRIVEDI_ACCOUNT_NAME = 'Trivedi';
export const RESTAURANT_LINK_PAGE = 'https://trivedipos.com/restaurant/link';
export const RESTAURANT_TERMS_PAGE = 'https://trivedipos.com/restaurant/terms';
/** The code a refused new order carries. */
export const ACCOUNT_STOPPED_CODE = 'account_new_orders_stopped';
/** The code of a refused addition to an order that has been open too long. */
export const ACCOUNT_OLD_ORDER_CODE = 'account_order_too_old';
/** Where the settings card lives. */
export const ACCOUNT_SETTINGS_PATH = '/settings?tab=account';

/**
 * - `not_connected`: no account yet (or disconnected here); new orders work for a while.
 * - `connected`: all good, also when the internet is down for less than 30 days.
 * - `offline`: connected, but no good answer for 30 days or more.
 * - `off`: the account says this restaurant is switched off.
 * - `unlinked`: the account no longer knows this PC.
 */
export type AccountPhase = 'not_connected' | 'connected' | 'offline' | 'off' | 'unlinked';

/** What every signed-in screen may know: enough for the banner, nothing about the account. */
export type AccountNotice = {
  phase: AccountPhase;
  /** New orders are refused. Open orders, payments, reports, backup and settings still work. */
  stopped: boolean;
  /** Whole days left before new orders stop, or null when nothing is counting. */
  daysLeft: number | null;
};

export type AccountStatus = AccountNotice & {
  /** False in Demo mode, where nothing can be connected. */
  available: boolean;
  /** This computer can keep the connection safely (Windows protected storage). */
  storageAvailable: boolean;
  offlineMode: boolean;
  linked: boolean;
  placeName: string | null;
  accountName: string | null;
  accountEmail: string | null;
  connectedAt: string | null;
  lastContactAt: string | null;
};

/** One attempt to connect: the web page to open and the code to compare. */
export type AccountConnect = {
  state: 'idle' | 'waiting' | 'connected' | 'expired' | 'failed';
  url: string | null;
  code: string | null;
  expiresInSeconds: number;
  /** The last check could not reach the website; it keeps trying. */
  unreachable: boolean;
};

export type AccountAnswer = { status: AccountStatus; connect: AccountConnect };

/** Only pages of the restaurant part of the website, over HTTPS, are ever opened from here. */
export function isRestaurantPage(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > 300) return false;
  try {
    const url = new URL(raw);
    return (
      url.origin === 'https://trivedipos.com' &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith('/restaurant/')
    );
  } catch {
    return false;
  }
}
