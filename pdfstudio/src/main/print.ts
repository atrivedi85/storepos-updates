// Windows printing. The editor sends one JPEG picture per page (already including the person's unsaved edits).
// We put them in a temporary folder, open a hidden window on a small web page that shows one picture per sheet,
// ask Windows to show its normal print dialog, and delete the temporary folder afterwards (also when printing fails or is cancelled).
//
// Why pictures and not Electron's built-in PDF viewer in a hidden window: that viewer needs a visible window and its
// print button is not reachable from code, so printing a PDF there is unreliable. A page of pictures prints the same everywhere
// and can be tested without a screen (see scripts/t-print-main.mjs).
import { buildPrintHtml } from '../shared/print-html';

export interface PrintPageData { jpeg: Uint8Array; wPt: number; hPt: number }
export interface PrintWindowLike {
  loadFile(p: string): Promise<void>;
  print(opts: { silent: boolean; printBackground: boolean; margins: { marginType: 'none' } }, cb: (ok: boolean, reason: string) => void): void;
  destroy(): void;
}
export interface PrintDeps {
  tmpdir: string;
  fs: { mkdtempSync(prefix: string): string; writeFileSync(p: string, d: any): void; rmSync(p: string, o: { recursive: boolean; force: boolean }): void };
  join(...p: string[]): string;
  createWindow(): PrintWindowLike;
}

export async function printPages(pages: PrintPageData[], deps: PrintDeps, title = 'PdfStudio'): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> {
  if (!Array.isArray(pages) || !pages.length) return { ok: false, error: 'Nothing to print.' };
  if (pages.length > 2000) return { ok: false, error: 'Too many pages to print.' };
  let dir = '';
  let win: PrintWindowLike | null = null;
  try {
    dir = deps.fs.mkdtempSync(deps.join(deps.tmpdir, 'pdfstudio-print-'));
    const list = pages.map((p, i) => {
      if (!(p.wPt > 0 && p.hPt > 0 && p.wPt < 20000 && p.hPt < 20000)) throw new Error('Bad page size.');
      const name = `page-${i + 1}.jpg`;
      deps.fs.writeFileSync(deps.join(dir, name), Buffer.from(p.jpeg));
      return { src: name, wPt: p.wPt, hPt: p.hPt };
    });
    deps.fs.writeFileSync(deps.join(dir, 'print.html'), buildPrintHtml(list, title));
    win = deps.createWindow();
    await win.loadFile(deps.join(dir, 'print.html'));
    const r = await new Promise<{ ok: boolean; reason: string }>((resolve) => {
      win!.print({ silent: false, printBackground: true, margins: { marginType: 'none' } }, (ok, reason) => resolve({ ok, reason: String(reason || '') }));
    });
    if (r.ok) return { ok: true };
    if (/cancel/i.test(r.reason)) return { ok: false, cancelled: true };
    return { ok: false, error: r.reason || 'Printing did not start.' };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  } finally {
    try { win?.destroy(); } catch { /* ignore */ }
    if (dir) { try { deps.fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } }
  }
}
