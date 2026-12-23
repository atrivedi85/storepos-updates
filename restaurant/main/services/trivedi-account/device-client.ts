/**
 * How this PC talks to the restaurant's Trivedi account: the fixed address, the protected token file
 * and one small request function. Requests never throw and never follow redirects; a failure is
 * `{ ok: false, status: 0 }`, which callers must never read as "switched off".
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import { isDemoMode } from '../../demo/runtime';
import { isLocalDevelopmentUrl, publicLookup } from '../../security/outbound-url';
import { aiSecureStorageAvailable } from '../ai-credentials';
import { getOfflineModeAbortSignal, isOfflineMode } from '../offline-mode';

export const TRIVEDI_ORIGIN = 'https://trivedipos.com';
export const DEVICE_TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const DEVICE_API = '/api/rest/device';
const TOKEN_FILE = 'trivedi-device.enc';
const TIMEOUT_MS = 20_000;
const MAX_ANSWER_BYTES = 256 * 1024;

export type DeviceAnswer = {
  /** A 2xx answer carrying a JSON object. */
  ok: boolean;
  /** The HTTP status, or 0 when there was no answer at all. */
  status: number;
  data: Record<string, unknown> | null;
  /** Why nothing was sent, or why there was no answer. */
  reason?: 'not_connected' | 'offline_mode' | 'unreachable';
};

/**
 * The website's origin. A development build may use a stand-in on this computer (loopback only);
 * the installed program always uses the real address.
 */
export function trivediOrigin(): string {
  const override = process.env.RESTAURANT_DESK_ACCOUNT_URL;
  if (override && !app.isPackaged) {
    try {
      const url = new URL(override);
      if (isLocalDevelopmentUrl(url, true)) return url.origin;
    } catch {
      // An unreadable override is ignored.
    }
  }
  return TRIVEDI_ORIGIN;
}

/** The token uses the same protected storage as the TrivediAI key (Windows DPAPI). */
export function deviceStorageAvailable(): boolean {
  return aiSecureStorageAvailable();
}

function tokenPath(): string {
  return path.join(app.getPath('userData'), TOKEN_FILE);
}

/** Its own file, not the AI vault: that one is dropped when a backup is restored. */
export function saveDeviceToken(token: string): void {
  if (isDemoMode()) throw new Error('The demo cannot be connected');
  if (!deviceStorageAvailable()) throw new Error('Secure credential storage is unavailable');
  if (!DEVICE_TOKEN_PATTERN.test(token)) throw new Error('Unexpected token format');
  const target = tokenPath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const sealed = safeStorage.encryptString(JSON.stringify({ origin: trivediOrigin(), token }));
    fs.writeFileSync(temp, sealed, { mode: 0o600 });
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/** The token, or null. It is bound to the address it was given by. */
export function readDeviceToken(): string | null {
  if (isDemoMode()) return null;
  try {
    if (!deviceStorageAvailable() || !fs.existsSync(tokenPath())) return null;
    const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(tokenPath())));
    if (saved?.origin !== trivediOrigin()) return null;
    return DEVICE_TOKEN_PATTERN.test(saved?.token) ? saved.token : null;
  } catch {
    return null;
  }
}

export function removeDeviceToken(): void {
  fs.rmSync(tokenPath(), { force: true });
}

/** One JSON POST to `/api/rest/device/<name>`. Used directly only while no token exists yet. */
export function requestDevice(
  name: string,
  body: unknown,
  token: string | null,
): Promise<DeviceAnswer> {
  const route = `/${name.replace(/^\/+/, '').replace(/^api\/rest\/device\//, '')}`;
  if (!/^\/[a-z]+$/.test(route)) throw new Error('Unknown device request');
  const none = (reason: DeviceAnswer['reason']): DeviceAnswer => ({
    ok: false,
    status: 0,
    data: null,
    reason,
  });
  if (isOfflineMode()) return Promise.resolve(none('offline_mode'));
  const url = new URL(`${DEVICE_API}${route}`, trivediOrigin());
  const local = isLocalDevelopmentUrl(url, !app.isPackaged);
  const payload = Buffer.from(JSON.stringify(body ?? {}));
  return new Promise((resolve) => {
    const failed = () => resolve(none('unreachable'));
    try {
      const request = (local ? http : https).request(
        url,
        {
          method: 'POST',
          agent: false,
          signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), getOfflineModeAbortSignal()]),
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'Content-Length': payload.length,
            ...(token ? { 'x-rest-device': token } : {}),
          },
          ...(local ? {} : { lookup: publicLookup }),
        },
        (response) => {
          const status = response.statusCode ?? 0;
          const chunks: Buffer[] = [];
          let size = 0;
          response.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_ANSWER_BYTES) response.destroy(new Error('Answer too large'));
            else chunks.push(chunk);
          });
          response.on('error', failed);
          response.on('aborted', failed);
          response.on('end', () => {
            let data: DeviceAnswer['data'] = null;
            try {
              const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
            } catch {
              // Not our JSON (a proxy or error page): data stays null.
            }
            resolve({ ok: status >= 200 && status < 300 && data !== null, status, data });
          });
        },
      );
      request.on('error', failed);
      request.end(payload);
    } catch {
      failed();
    }
  });
}

/**
 * Sends one request with this PC's stored token, for example `postDevice('totals', { tz, days })`.
 * Resolves to `{ ok, status, data }` and never throws for a network or server problem.
 */
export async function postDevice(name: string, body: unknown): Promise<DeviceAnswer> {
  const token = readDeviceToken();
  if (!token) return { ok: false, status: 0, data: null, reason: 'not_connected' };
  return requestDevice(name, body, token);
}
