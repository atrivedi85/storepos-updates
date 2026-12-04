// Print the open document, including edits that are not saved yet (same bytes as Save).
//  Windows app: pages are drawn as pictures and sent to the main process, which shows Windows' print dialog.
//  Android app: the PDF goes to Android's own print screen (PdfAndroid.printPdf).
//  Web: pages are drawn as pictures into a hidden frame and the browser's print dialog opens.
import { pdfjsLib } from './doc';
import { buildPdf } from './pdfops';
import type { DocTab } from './doc';
import { buildPrintHtml, type PrintPage } from '../shared/print-html';
import { appBridge, toBase64 } from './native';
import { toast } from './util';

const w = window as any;
const DPI = 300;   // 1.2.9: was 200; scanned pages printed soft
const MAX_SIDE = 4200;   // px; keeps one page picture to a sane size

export interface PrintPicture { jpeg: Blob; wPt: number; hPt: number }

/** Draws every page of these PDF bytes to a JPEG at about 300 dpi. */
export async function renderPagesForPrint(bytes: Uint8Array, onProgress?: (done: number, total: number) => void): Promise<PrintPicture[]> {
  const base = (d: string) => new URL(`./${d}/`, location.href).href;
  const pdf = await pdfjsLib.getDocument({
    data: bytes.slice(), cMapUrl: base('cmaps'), cMapPacked: true, standardFontDataUrl: base('standard_fonts'), iccUrl: base('iccs'), wasmUrl: base('wasm'),
  } as any).promise;
  const out: PrintPicture[] = [];
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      const scale = Math.min(DPI / 72, MAX_SIDE / Math.max(v1.width, v1.height));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvas: c, canvasContext: ctx, viewport: vp } as any).promise;
      const jpeg = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the page'))), 'image/jpeg', 0.95));
      out.push({ jpeg, wPt: v1.width, hPt: v1.height });
      c.width = c.height = 0;
      page.cleanup();
      onProgress?.(i, pdf.numPages);
    }
  } finally { (pdf as any).destroy?.(); }
  return out;
}

/** Web: put the pages in a hidden frame and print it. Returns the frame (the test looks inside it). */
export function printInFrame(pics: PrintPicture[]): Promise<HTMLIFrameElement> {
  const urls = pics.map((p) => URL.createObjectURL(p.jpeg));
  const pages: PrintPage[] = pics.map((p, i) => ({ src: urls[i], wPt: p.wPt, hPt: p.hPt }));
  const f = document.createElement('iframe');
  f.id = 'printFrame';
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  const cleanup = () => { setTimeout(() => { f.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); }, 1000); };
  return new Promise((resolve, reject) => {
    f.onload = async () => {
      try {
        const win = f.contentWindow!;
        await Promise.all([...win.document.images].map((im) => (im.complete ? Promise.resolve() : new Promise((r) => { im.onload = im.onerror = () => r(null); }))));
        win.addEventListener('afterprint', cleanup, { once: true });
        win.focus();
        win.print();
        resolve(f);
      } catch (e) { cleanup(); reject(e); }
    };
    f.srcdoc = buildPrintHtml(pages);
    document.body.appendChild(f);
  });
}

export async function printTab(tab: DocTab): Promise<void> {
  let bytes: Uint8Array;
  try { bytes = (await buildPdf(tab)).bytes; } catch (e: any) { toast(`Could not print: ${e?.message || e}`, true); return; }
  if (typeof appBridge()?.printPdf === 'function') {
    try { appBridge().printPdf(toBase64(bytes), tab.name); } catch (e: any) { toast(`Could not print: ${e?.message || e}`, true); }
    return;
  }
  toast('Getting the pages ready to print...');
  try {
    const pics = await renderPagesForPrint(bytes);
    const api = w.api;
    const desktop = typeof api?.printPages === 'function';
    if (desktop) {
      const pages = await Promise.all(pics.map(async (p) => ({ jpeg: new Uint8Array(await p.jpeg.arrayBuffer()), wPt: p.wPt, hPt: p.hPt })));
      const r = await api.printPages(pages);
      if (r.ok || r.cancelled) return;
      if (r.error !== 'web') { toast(`Could not print: ${r.error || 'unknown problem'}`, true); return; }
    }
    await printInFrame(pics);
  } catch (e: any) { toast(`Could not print: ${e?.message || e}`, true); }
}
