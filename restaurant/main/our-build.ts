/**
 * Main-process side of shared/our-build.ts: the offline-style checks used by
 * every FloCafe-run service, and a last-resort guard that refuses connections
 * to FloCafe's hosts even if some code path was missed.
 */
import * as net from 'node:net';
import {
  isUpstreamHost,
  isUpstreamUrl,
  upstreamServicesEnabled,
  upstreamServicesOff,
} from '../shared/our-build';
import {
  OfflineModeError,
  assertOnlineAllowed as assertOwnerOnlineAllowed,
  getOfflineModeAbortSignal as getOwnerOfflineModeAbortSignal,
  isOfflineMode as isOwnerOfflineMode,
} from './services/offline-mode';

export * from '../shared/our-build';

export class UpstreamServiceOffError extends OfflineModeError {
  constructor(feature: string) {
    super(feature);
    this.name = 'UpstreamServiceOffError';
    this.message = `${feature} is not part of this product`;
  }
}

/**
 * Drop-in replacements for the offline-mode helpers, for code that only ever
 * talks to FloCafe's services: they report "offline" whenever those services
 * are off, which in the real app is always.
 */
export function isOfflineMode(): boolean {
  return upstreamServicesOff() || isOwnerOfflineMode();
}

export function assertOnlineAllowed(feature: string): void {
  if (upstreamServicesOff()) throw new UpstreamServiceOffError(feature);
  assertOwnerOnlineAllowed(feature);
}

export function getOfflineModeAbortSignal(): AbortSignal {
  if (upstreamServicesOff()) {
    return AbortSignal.abort(new UpstreamServiceOffError('Network request'));
  }
  return getOwnerOfflineModeAbortSignal();
}

/** Throws when asked to fetch an address on one of FloCafe's hosts. */
export function assertNotUpstreamUrl(url: string | URL): void {
  if (upstreamServicesOff() && isUpstreamUrl(url)) {
    throw new UpstreamServiceOffError('This online service');
  }
}

function socketHost(args: readonly unknown[]): unknown {
  // Node passes its own normalized argument list as a single array.
  const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
  if (first && typeof first === 'object') {
    const options = first as {
      path?: unknown;
      host?: unknown;
      servername?: unknown;
    };
    return options.path ? undefined : (options.host ?? options.servername);
  }
  return typeof args[1] === 'string' ? args[1] : undefined;
}

let restoreGuard: (() => void) | null = null;
const blocked: string[] = [];

/** Backstop: the main process refuses every connection to a FloCafe-owned host. */
export function installUpstreamNetworkGuard(): void {
  if (restoreGuard || upstreamServicesEnabled()) return;
  const original = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function guardedConnect(this: net.Socket, ...args: unknown[]) {
    const host = socketHost(args);
    if (isUpstreamHost(host)) {
      if (blocked.length >= 100) blocked.shift();
      blocked.push(String(host));
      const error = new UpstreamServiceOffError(`Connecting to ${String(host)}`);
      process.nextTick(() => this.destroy(error));
      return this;
    }
    return (original as (...values: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;
  restoreGuard = () => {
    net.Socket.prototype.connect = original;
  };
}

export function removeUpstreamNetworkGuard(): void {
  restoreGuard?.();
  restoreGuard = null;
  blocked.length = 0;
}

/** Hosts the guard has refused since it was installed (newest last, at most 100). */
export function blockedUpstreamConnections(): readonly string[] {
  return blocked;
}
