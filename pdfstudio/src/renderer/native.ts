// Bridge to the Android wrapper app (window.PdfAndroid) or the iPhone/iPad app (window.PdfIOS, same calls) and phone helpers. Everything here works when the bridge is absent.
import { toastAction } from './util';

const w = window as any;

/** The app around the page: Android's window.PdfAndroid or the iPhone/iPad app's window.PdfIOS (same calls). undefined in a normal browser. */
export const appBridge = (): any => { try { return w.PdfAndroid || w.PdfIOS || undefined; } catch { return undefined; } };
export const isAndroid = () => !!appBridge() || /PdfStudio(Android|IOS)/.test(navigator.userAgent);

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Android app: the sign-in token is kept in the app's private storage, so the person stays signed in (30 days, renewed while used)
 *  even if the web view loses its cookies. Everything is a no-op outside the Android app. */
export const androidToken = {
  available: (): boolean => typeof appBridge()?.saveToken === 'function',
  get(): string { try { return String(appBridge()?.getToken?.() || ''); } catch { return ''; } },
  set(t: string) { try { appBridge()?.saveToken?.(t); } catch { /* ignore */ } },
  clear() { try { appBridge()?.clearToken?.(); } catch { /* ignore */ } },
};

/** Android app lock (fingerprint / face / screen lock). status: 'ok' = can be switched on, 'none' = phone has no screen lock set up,
 *  'unavailable' = this phone cannot do it, '' = not the Android app (or an older app without the feature). */
export const appLock = {
  status(): 'ok' | 'none' | 'unavailable' | '' {
    try { const s = String(appBridge()?.biometricStatus?.() || ''); return s === 'ok' || s === 'none' || s === 'unavailable' ? s : ''; } catch { return ''; }
  },
  enabled(): boolean { try { return !!appBridge()?.getAppLock?.(); } catch { return false; } },
  set(on: boolean) { try { appBridge()?.setAppLock?.(on); } catch { /* ignore */ } },
};

/** Android: opens the native Save dialog. Returns false when there is no Android bridge (caller downloads instead). */
export function androidSave(name: string, bytes: Uint8Array): boolean {
  if (typeof appBridge()?.saveFile !== 'function') return false;
  appBridge().saveFile(name, toBase64(bytes));
  return true;
}

/** Share a file: Android share sheet, else the browser share sheet with the file, else download it.
 *  A browser only opens its share sheet straight after a tap. When preparing the file took too long it refuses; then a
 *  "Share" button is shown (the file is ready, so that tap works) instead of downloading, which the host apps would catch. */
export async function shareBytes(name: string, bytes: Uint8Array, type = 'application/pdf'): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (typeof appBridge()?.shareFile === 'function') { appBridge().shareFile(name, toBase64(bytes)); return 'shared'; }
  try {
    const file = new File([bytes as BlobPart], name, { type });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return 'shared'; }
  } catch (e: any) {
    if (e?.name === 'AbortError') return 'cancelled';
    if (e?.name === 'NotAllowedError') {
      toastAction(`${name} is ready`, 'Share', () => void shareBytes(name, bytes, type));
      return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return 'downloaded';
}
