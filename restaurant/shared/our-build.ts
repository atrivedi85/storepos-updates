/**
 * Restaurant Desk: the one place that says what this product is called and that
 * the services run by the FloCafe project (the open-source code we started from)
 * are switched off. See OUR-COPY.md.
 */

/** The name staff and customers see. Change it here. */
export const PRODUCT_NAME = 'Restaurant Desk';
export const PRODUCT_SHORT_NAME = 'Restaurant Desk';
export const PRODUCT_APP_ID = 'com.trivedipos.restaurant';
export const PRODUCT_WEBSITE = 'https://trivedipos.com';
/**
 * The FloCafe version this code was taken from. Our own version number is in package.json and starts
 * at 1.0.0; anything that asks "is the engine new enough" (tax packs) must compare with this one.
 */
export const UPSTREAM_BASE_VERSION = '3.19.5';
/** The honest credit shown on the About screen. */
export const UPSTREAM_CREDIT = 'Built on the open-source FloCafe project (MIT License)';

/**
 * Host names owned by the FloCafe project or used only by its own services
 * (analytics, cloud, updates). Our build must never connect to any of them.
 * GitHub is included because the only things this app fetched from GitHub were
 * FloCafe's own releases and tax-pack downloads.
 */
export const UPSTREAM_HOST_SUFFIXES: readonly string[] = [
  'flopos.com',
  'flo.best',
  'flocafe.com',
  'flocafe.app',
  'flocafe.io',
  'flocafe.org',
  'posthog.com',
  'github.com',
  'githubusercontent.com',
  'githubassets.com',
];

function cleanHost(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
}

/** True for a host name that belongs to FloCafe's own services. */
export function isUpstreamHost(host: unknown): boolean {
  if (typeof host !== 'string' || !host) return false;
  const value = cleanHost(host);
  if (/(^|\.)flocafe\.[a-z]+$/.test(value) && !value.endsWith('.example.com')) return true;
  return UPSTREAM_HOST_SUFFIXES.some((suffix) => value === suffix || value.endsWith(`.${suffix}`));
}

/** True for a web address on one of FloCafe's own hosts. Unreadable addresses are not matched. */
export function isUpstreamUrl(url: unknown): boolean {
  if (typeof url !== 'string' && !(url instanceof URL)) return false;
  try {
    return isUpstreamHost(new URL(String(url)).hostname);
  } catch {
    return false;
  }
}

/**
 * Whether FloCafe's own online services (analytics, their cloud, their update
 * feed, review prompts and the rest) may run. In the real app this is always
 * false. The only exception is the automated tests of that dormant code, which
 * set FLO_UPSTREAM_TEST_MODE=1 and never run as the Electron app itself: they
 * run in plain Node, or in Electron's "run as Node" mode, where no window and
 * no app exist.
 */
export function upstreamServicesEnabled(): boolean {
  if (typeof process === 'undefined' || !process.env) return false;
  if (process.env.FLO_UPSTREAM_TEST_MODE !== '1') return false;
  const insideElectron = Boolean(process.versions?.electron);
  if (insideElectron && process.env.ELECTRON_RUN_AS_NODE !== '1') return false;
  return true;
}

/**
 * Google Drive and Dropbox (backups there, and the QR menu that is published through Google Drive)
 * need app keys of our own, which we do not have yet. Until then their screens are hidden.
 */
export function driveFeaturesEnabled(): boolean {
  return upstreamServicesEnabled();
}

/** The opposite of `upstreamServicesEnabled`, for readability at call sites. */
export function upstreamServicesOff(): boolean {
  return !upstreamServicesEnabled();
}
