import api from './api';
import { useAuthStore } from '@/store/auth';
import {
  MenuPopupBlockedError,
  printMenuInBrowser,
  reservePrintGesture,
} from './printer/menu-web-print';

export { MenuPopupBlockedError };

/** Countries that print on US Letter paper; everywhere else it is A4. */
const LETTER_COUNTRIES = new Set(['US', 'CA', 'MX', 'PR', 'PH']);

function storePaper(): 'A4' | 'Letter' {
  const country = useAuthStore.getState().currentTenant?.country;
  return country && LETTER_COUNTRIES.has(country) ? 'Letter' : 'A4';
}

export interface ExportHtmlDocumentPdfOptions {
  html: string;
  filename: string;
  pageSize?: 'A4' | 'Letter';
  reservedWindow?: Window | null;
}

export async function exportHtmlDocumentAsPdf({
  html: source,
  filename,
  pageSize = storePaper(),
  reservedWindow,
}: ExportHtmlDocumentPdfOptions): Promise<void> {
  // The page's own @page rule wins over pageSize, so both must say the same.
  const html =
    pageSize === 'Letter' ? source.replace(/(@page\s*\{\s*size:\s*)A4\b/g, '$1Letter') : source;
  const saveHtmlAsPdf =
    typeof window !== 'undefined' ? window.electronAPI?.saveHtmlAsPdf : undefined;
  if (saveHtmlAsPdf) {
    const result = await saveHtmlAsPdf({
      html,
      defaultFileName: filename,
      pageSize,
    });
    if (result?.canceled) return;
    if (!result?.success) {
      throw new Error(result?.error || 'Failed to export PDF');
    }
    return;
  }

  printMenuInBrowser(html, reservedWindow);
}

export interface ExportReportPdfOptions {
  endpoint: string;
  params?: Record<string, string | number | undefined>;
  filename: string;
  pageSize?: 'A4' | 'Letter';
}

export async function exportReportAsPdf({
  endpoint,
  params,
  filename,
  pageSize,
}: ExportReportPdfOptions): Promise<void> {
  const saveHtmlAsPdf =
    typeof window !== 'undefined' ? window.electronAPI?.saveHtmlAsPdf : undefined;
  let reservedWindow: Window | null = null;
  if (!saveHtmlAsPdf && typeof window !== 'undefined') {
    reservedWindow = reservePrintGesture(window);
    if (!reservedWindow && window.electronAPI) {
      try {
        reservedWindow = window.open('', '_blank');
      } catch {
        reservedWindow = null;
      }
    }
  }

  let handedOff = false;
  try {
    const res = await api.get<string>(endpoint, {
      params: { ...params, format: 'html' },
      responseType: 'text',
    });
    const html = typeof res.data === 'string' ? res.data : String(res.data ?? '');
    await exportHtmlDocumentAsPdf({
      html,
      filename,
      pageSize,
      reservedWindow,
    });
    if (!saveHtmlAsPdf) {
      handedOff = true;
    }
  } finally {
    if (!handedOff && reservedWindow && !reservedWindow.closed) {
      reservedWindow.close();
    }
  }
}
