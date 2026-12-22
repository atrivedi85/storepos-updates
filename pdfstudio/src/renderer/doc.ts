import * as pdfjsLib from 'pdfjs-dist';
import { PHONE_QUERY } from './mobile-logic';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { Asset, Box, FormFieldInfo, FormValue, ObjectsByPage, PageInfo, Snapshot } from './types';
import { uid, toast } from './util';
import { openWithRepair, REPAIR_NOTICE } from './pdfrepair';
import { newProt, unlockOpen, type ProtState } from './protect';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', location.href).href;
const base = (d: string) => new URL(`./${d}/`, location.href).href;

export { pdfjsLib };

export interface TextRun {
  str: string;
  /** bbox in page "view space" at scale 1 (top-left origin, rotation applied) */
  x: number; y: number; w: number; h: number;
  /** baseline-left in view space */
  bx: number; by: number;
  size: number; fontName: string; horizontal: boolean;
}
export interface PageText { runs: TextRun[]; text: string; map: { start: number; run: number }[] }

export type ZoomMode = 'fitwidth' | 'fitpage' | number;

export class DocTab {
  id = uid('t');
  path: string | null = null;
  name = 'Untitled.pdf';
  bytes!: Uint8Array;
  pdf!: PDFDocumentProxy;
  pages: PageInfo[] = [];
  objects: ObjectsByPage = {};
  formValues: Record<string, FormValue> = {};
  formFields: FormFieldInfo[] = [];
  assets = new Map<string, Asset>();
  past: Snapshot[] = [];
  future: Snapshot[] = [];
  dirty = false;
  // A new document opens showing the whole page; on a phone-size screen it fits the width instead (a whole page would be too small to read).
  zoomMode: ZoomMode = (typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches) ? 'fitwidth' : 'fitpage';
  zoom = 1;
  currentPage = 0;
  selectedPages = new Set<number>();
  /** bumps whenever bytes change; used to invalidate caches */
  version = 0;
  private textCache = new Map<number, Promise<PageText>>();
  private pageCache = new Map<number, Promise<PDFPageProxy>>();
  private badPages = new Set<number>();
  /** true when this document was damaged and PdfStudio opened a repaired copy */
  repairedNote = false;
  /** password / limits state (the tab always works on an unlocked copy; see protect.ts) */
  prot: ProtState = newProt();

  static async create(bytes: Uint8Array, path: string | null, name?: string) {
    const t = new DocTab();
    t.path = path;
    t.name = name || (path ? path.split(/[\\/]/).pop()! : 'Untitled.pdf');
    const un = await unlockOpen(bytes, t.name);   // protected file: asks for the password, then we work on an unlocked copy
    t.prot = un.prot;
    await t.load(un.bytes);
    return t;
  }

  async load(bytes: Uint8Array) {
    const old = this.pdf;
    this.bytes = bytes;
    // A damaged file (broken page list, missing page, bad xref) opens from a repaired copy; those are the bytes we keep and save.
    const opened = await openWithRepair(pdfjsLib, bytes, {
      cMapUrl: base('cmaps'), cMapPacked: true,
      standardFontDataUrl: base('standard_fonts'),
      iccUrl: base('iccs'), wasmUrl: base('wasm'),
    });
    this.pdf = opened.pdf;
    // Forget the old pages only now that the new document is in place. Cleared any earlier, something that asked for a page while
    // the new one was still opening (a thumbnail being drawn) put the OLD page back, and the screen showed the wrong pages.
    this.version++;
    this.scanCache.clear(); this.scanKnown.clear();
    this.textCache.clear();
    this.pageCache.clear();
    this.badPages = new Set(opened.badPages);
    if (opened.repaired) { this.bytes = opened.bytes; this.dirty = true; }
    if (old) (old as any).destroy?.()?.catch?.(() => {});
    this.pages = [];
    const fields: FormFieldInfo[] = [];
    for (let i = 0; i < this.pdf.numPages; i++) {
      if (this.badPages.has(i)) { this.pages.push({ w: 612, h: 792, rotation: 0 }); continue; }   // unreadable page: blank placeholder
      const p = await this.getPage(i);
      const vp = p.getViewport({ scale: 1 });
      this.pages.push({ w: vp.width, h: vp.height, rotation: p.rotate });
      try {
        const annots = await p.getAnnotations({ intent: 'display' });
        for (const a of annots) {
          if (a.subtype !== 'Widget' || !a.fieldName) continue;
          const p1 = vp.convertToViewportPoint(a.rect[0], a.rect[1]), p2 = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
          const r = [p1[0], p1[1], p2[0], p2[1]];
          const rect: Box = { x: Math.min(r[0], r[2]), y: Math.min(r[1], r[3]), w: Math.abs(r[2] - r[0]), h: Math.abs(r[3] - r[1]) };
          let type: FormFieldInfo['type'] | null = null;
          if (a.fieldType === 'Tx') type = 'text';
          else if (a.fieldType === 'Btn') type = a.checkBox ? 'check' : a.radioButton ? 'radio' : 'button';
          else if (a.fieldType === 'Ch') type = a.combo ? 'dropdown' : 'list';
          if (!type || type === 'button') continue;
          let value: FormValue = a.fieldValue ?? '';
          if (type === 'check') value = !!a.fieldValue && a.fieldValue !== 'Off' || (a.exportValue !== undefined && a.fieldValue === a.exportValue);
          if (type === 'radio') value = a.fieldValue ?? '';
          if (Array.isArray(value)) value = value[0] ?? '';
          const opts: string[] = (a.options || []).map((o: any) => (typeof o === 'string' ? o : o.displayValue ?? o.exportValue));
          const fs = (a as any).defaultAppearanceData?.fontSize || 0;
          fields.push({
            name: a.fieldName, type, page: i, rect, options: opts, value: value as FormValue,
            multiline: !!a.multiLine, fontSize: fs, radioValue: a.buttonValue ?? a.exportValue, readOnly: !!a.readOnly,
          });
        }
      } catch { /* ignore annotation errors */ }
    }
    this.formFields = fields;
    for (const f of fields) {
      if (!(f.name in this.formValues) && f.type !== 'radio') this.formValues[f.name] = f.value;
      if (f.type === 'radio' && !(f.name in this.formValues)) this.formValues[f.name] = f.value;
    }
    if (this.currentPage >= this.pages.length) this.currentPage = Math.max(0, this.pages.length - 1);
    if (opened.repaired) { this.repairedNote = true; try { toast(REPAIR_NOTICE(this.pages.length), false, 9000); } catch { /* no screen (tests) */ } }
  }

  getPage(i: number): Promise<PDFPageProxy> {
    let p = this.pageCache.get(i);
    if (!p) { p = this.pdf.getPage(i + 1); this.pageCache.set(i, p); }
    return p;
  }

  /** pages known to be scans (answers of isScan), so the editor can switch tools without waiting */
  scanKnown = new Map<number, boolean>();
  private scanCache = new Map<number, Promise<boolean>>();
  /**
   * A scan = a page with (almost) no real text whose content is one big picture.
   * Real text is looked for with getTextContent; the picture with the page's drawing instructions
   * (an image that covers at least 40% of the page, tracking the matrix as the page draws it).
   */
  isScan(i: number): Promise<boolean> {
    let p = this.scanCache.get(i);
    if (!p) { p = this.detectScan(i).catch(() => false).then((v) => { this.scanKnown.set(i, v); return v; }); this.scanCache.set(i, p); }
    return p;
  }
  private async detectScan(i: number): Promise<boolean> {
    const page = await this.getPage(i);
    const tc = await page.getTextContent();
    let chars = 0;
    for (const it of tc.items as any[]) if (typeof it.str === 'string') chars += it.str.replace(/\s/g, '').length;
    if (chars > 6) return false;
    const [vx0, vy0, vx1, vy1] = page.view as number[];
    const pageArea = Math.abs((vx1 - vx0) * (vy1 - vy0)) || 1;
    const ol = await page.getOperatorList();
    const OPS = (pdfjsLib as any).OPS;
    type M = [number, number, number, number, number, number];
    const mul = (m: M, n: M): M => [n[0] * m[0] + n[1] * m[2], n[0] * m[1] + n[1] * m[3], n[2] * m[0] + n[3] * m[2], n[2] * m[1] + n[3] * m[3], n[4] * m[0] + n[5] * m[2] + m[4], n[4] * m[1] + n[5] * m[3] + m[5]];
    let ctm: M = [1, 0, 0, 1, 0, 0];
    const stack: M[] = [];
    let best = 0;
    for (let k = 0; k < ol.fnArray.length; k++) {
      const fn = ol.fnArray[k], a = ol.argsArray[k];
      if (fn === OPS.save) stack.push(ctm);
      else if (fn === OPS.restore) { if (stack.length) ctm = stack.pop()!; }
      else if (fn === OPS.transform) ctm = mul(ctm, a as M);
      else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject || fn === OPS.paintJpegXObject) {
        best = Math.max(best, Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]));
      }
    }
    return best / pageArea >= 0.4;
  }

  getText(i: number): Promise<PageText> {
    let t = this.textCache.get(i);
    if (!t) { t = this.buildText(i).catch((): PageText => ({ runs: [], text: '', map: [] })); this.textCache.set(i, t); }
    return t;
  }

  private async buildText(i: number): Promise<PageText> {
    const page = await this.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const raw: TextRun[] = [];
    for (const it of tc.items as any[]) {
      if (typeof it.str !== 'string') continue;
      const [a, b, c, d, e, f] = it.transform as number[];
      const size = Math.hypot(c, d) || Math.abs(d) || 10;
      const [bx, by] = vp.convertToViewportPoint(e, f);
      // direction vector of the text baseline in view space
      const [ex, ey] = vp.convertToViewportPoint(e + a, f + b);
      const dx = ex - bx, dy = ey - by;
      const horizontal = Math.abs(dy) < Math.abs(dx) * 0.05 && dx > 0;
      const w = it.width as number;
      raw.push({
        str: it.str, x: bx, y: by - size * 0.92, w, h: size * 1.17, bx, by,
        size, fontName: it.fontName, horizontal,
      });
      (raw[raw.length - 1] as any).eol = it.hasEOL;
    }
    // 1.3.2: one stored text piece that holds several words far apart (e.g. "12/09/2026        1434" written as one line by
    // some PDF makers) is split at the wide gaps, so clicking 1434 edits only 1434 and the cover doesn't reach the lines
    // between table cells.
    const split: TextRun[] = [];
    for (const r of raw) split.push(...splitWideGaps(r));
    // merge neighbouring items on the same baseline into runs (for editing)
    const runs: TextRun[] = [];
    let apart = false;   // the item before was a wide blank: start a new run
    for (const r of split) {
      // 1.3.2: a blank piece much wider than a space is a gap between table cells, not a space inside a sentence
      if (r.horizontal && r.str.trim() === '' && r.w > r.size * 0.8) { apart = true; continue; }
      const last = apart ? undefined : runs[runs.length - 1];
      apart = false;
      if (
        last && last.horizontal && r.horizontal && last.fontName === r.fontName &&
        Math.abs(last.by - r.by) < 0.8 && Math.abs(last.size - r.size) < 0.5 &&
        r.bx >= last.bx && r.bx - (last.bx + last.w) < last.size * 0.45 && !(last as any).eol
      ) {
        const gap = r.bx - (last.bx + last.w);
        last.str += (gap > last.size * 0.12 && !last.str.endsWith(' ') && !r.str.startsWith(' ') ? ' ' : '') + r.str;
        last.w = r.bx + r.w - last.bx;
        (last as any).eol = (r as any).eol;
      } else if (r.str.trim() !== '' || r.w > 0) runs.push({ ...r });
    }
    for (const r of runs) { r.x = r.bx; }
    let text = '';
    const map: { start: number; run: number }[] = [];
    runs.forEach((r, idx) => { map.push({ start: text.length, run: idx }); text += r.str + ' '; });
    return { runs, text, map };
  }

  // ---------- history ----------
  snapshot(): Snapshot {
    return { bytes: this.bytes, objects: JSON.stringify(this.objects), formValues: JSON.stringify(this.formValues) };
  }
  /** call BEFORE mutating state */
  push() {
    this.past.push(this.snapshot());
    if (this.past.length > 100) this.past.shift();
    this.future = [];
    this.dirty = true;
  }
  async restore(s: Snapshot): Promise<boolean> {
    const pagesChanged = s.bytes !== this.bytes;
    this.objects = JSON.parse(s.objects);
    this.formValues = JSON.parse(s.formValues);
    if (pagesChanged) {
      const vals = this.formValues;
      await this.load(s.bytes);
      this.formValues = { ...Object.fromEntries(this.formFields.map((f) => [f.name, f.value])), ...vals };
    }
    return pagesChanged;
  }
  async undo(): Promise<boolean | null> {
    const s = this.past.pop();
    if (!s) return null;
    this.future.push(this.snapshot());
    this.dirty = true;
    return this.restore(s);
  }
  async redo(): Promise<boolean | null> {
    const s = this.future.pop();
    if (!s) return null;
    this.past.push(this.snapshot());
    this.dirty = true;
    return this.restore(s);
  }

  hasObjects() { return Object.values(this.objects).some((l) => l.length) || this.hasFormEdits(); }
  hasFormEdits() {
    return this.formFields.some((f) => {
      const v = this.formValues[f.name];
      return v !== undefined && v !== f.value;
    });
  }
  objectsOn(page: number) { return (this.objects[page] ||= []); }

  destroy() { (this.pdf as any)?.destroy?.()?.catch?.(() => {}); }
}




/** Width of a piece of text relative to the whole, measured with a stand-in font (the PDF's own widths are not known here). */
let measureCtx: CanvasRenderingContext2D | null | undefined;
function relWidth(str: string, size: number): (part: string) => number {
  if (measureCtx === undefined) { try { measureCtx = document.createElement('canvas').getContext('2d'); } catch { measureCtx = null; } }
  const c = measureCtx;
  if (c) { c.font = `${size}px Arial, Helvetica, sans-serif`; const full = c.measureText(str).width || 1; return (p) => c.measureText(p).width / full; }
  return (p) => p.length / Math.max(1, str.length);
}

/**
 * Split one horizontal text item at wide gaps (two or more spaces, or a tab). Each part keeps the item's font and baseline;
 * its position is estimated from the text widths.
 */
export function splitWideGaps(r: TextRun): TextRun[] {
  if (!r.horizontal || !/\S(\s{2,}|\t)\S/.test(r.str)) return [r];
  const rel = relWidth(r.str, r.size);
  const out: TextRun[] = [];
  const re = /\S+(?: \S+)*/g;   // words joined by single spaces stay together
  let m: RegExpExecArray | null;
  while ((m = re.exec(r.str))) {
    const x0 = r.bx + rel(r.str.slice(0, m.index)) * r.w;
    const w = rel(m[0]) * r.w;
    out.push({ ...r, str: m[0], bx: x0, x: x0, w });
  }
  const last = out[out.length - 1] as any;
  if (last) last.eol = (r as any).eol;
  return out.length ? out : [r];
}
