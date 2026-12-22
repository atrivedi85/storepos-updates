// Organize pages (cards on a table), Combine files and Split. Uses the same page functions as the Pages menu (pdfops.ts).
import type { App } from './app';
import { pdfjsLib, type DocTab } from './doc';
import { PDFDocument } from 'pdf-lib';
import { $, baseName, el, esc, modal, toast, toastAction } from './util';
import { icon } from './icons';
import { mostlyPaper, phoneCardWidth } from './mobile-logic';
import { enableDragSort } from './dragsort';
import {
  applyDocChange, applyPageOrder, combineFiles, deletePages, duplicatePages, extractPages, insertBlank, insertFilesAt,
  pdfPageCount, planSplit, rangeLabel, reorderPages, rotatePages, shiftOrder, splitDoc, type PickedFile, type SplitPlan,
} from './pdfops';

// a few icons the shared list does not have
const EXTRA: Record<string, string> = {
  chevr: 'M9 6l6 6-6 6',
  copy: 'M9 9h11v11H9z M5 15V5a1 1 0 0 1 1-1h10',
  selall: 'M4 4h16v16H4z M8 12l3 3 5-6',
  clear: 'M4 4h16v16H4z',
  pdfin: 'M12 3v12 M7 10l5 5 5-5 M4 21h16',
};
const ic = (n: string) => (EXTRA[n] ? `<svg viewBox="0 0 24 24">${EXTRA[n].split(' M').map((d, i) => `<path d="${i ? 'M' : ''}${d}"/>`).join('')}</svg>` : icon(n));

const SIZE_KEY = 'pdfstudio.organize.size';
const isMob = () => document.documentElement.classList.contains('mob');
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}`;
const isPdfName = (f: File) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
const isImgName = (f: File) => /\.(jpe?g|png|gif|webp|bmp)$/i.test(f.name) || /^image\//.test(f.type);
export const isCombinable = (f: File) => isPdfName(f) || isImgName(f);

export async function readPicked(files: File[]): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  for (const f of files) {
    if (!isCombinable(f)) continue;
    out.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), kind: isPdfName(f) ? 'pdf' : 'image' });
  }
  return out;
}

/** Ask for files with the normal "choose files" window (PDFs and pictures). Works in the desktop app, the web and phones. */
export function chooseFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.multiple = multiple;
    inp.style.display = 'none';
    document.body.appendChild(inp);
    const done = (v: File[]) => { inp.remove(); resolve(v); };
    inp.onchange = () => done([...(inp.files || [])]);
    inp.oncancel = () => done([]);
    inp.click();
  });
}
const PDF_AND_PICS = '.pdf,application/pdf,image/jpeg,image/png,image/gif,image/webp,image/bmp';

/** Phone thumbnails: a text page is drawn over itself once, which keeps the paper white and makes grey letters darker. */
function darkenText(c: HTMLCanvasElement) {
  const g = c.getContext('2d');
  if (!g || !c.width || !c.height || !mostlyPaper(g.getImageData(0, 0, c.width, c.height).data)) return;
  g.globalCompositeOperation = 'multiply';
  g.drawImage(c, 0, 0);
  g.globalCompositeOperation = 'source-over';
}

// =====================================================================================================
//  Organize pages
// =====================================================================================================
export class Organize {
  root: HTMLElement | null = null;
  private tab: DocTab | null = null;
  private grid!: HTMLElement;
  private bar!: HTMLElement;
  private info!: HTMLElement;
  private io?: IntersectionObserver;
  private cw = 150;
  private anchor = 0;
  private cursor = 0;
  private stopDrag?: () => void;
  get isOpen() { return !!this.root; }

  constructor(private app: App) {}

  open() {
    const t = this.app.active; if (!t || this.root) return;
    this.tab = t;
    this.cw = Number(lsGet(SIZE_KEY)) || (isMob() ? phoneCardWidth(window.innerWidth) : 150);
    const r = el('div', '', { id: 'organize', role: 'dialog', 'aria-label': 'Organize pages' });
    r.innerHTML = `
      <div class="org-head">
        <div class="org-title"><b>Organize pages</b><span id="orgName"></span></div>
        <label class="org-size" title="Card size">${ic('pages')}<input id="orgSize" type="range" min="70" max="300" step="5" aria-label="Card size"></label>
        <button class="btn primary" id="orgDone">Done</button>
      </div>
      <div class="org-bar" id="orgBar"></div>
      <div class="org-info" id="orgInfo"></div>
      <div class="org-grid" id="orgGrid" tabindex="-1"></div>`;
    document.body.appendChild(r);
    this.root = r;
    this.grid = $('#orgGrid', r); this.bar = $('#orgBar', r); this.info = $('#orgInfo', r);
    const size = $('#orgSize', r) as HTMLInputElement;
    size.value = String(this.cw);
    size.oninput = () => { this.cw = Number(size.value); this.applySize(); };
    size.onchange = () => { lsSet(SIZE_KEY, String(this.cw)); this.redrawAll(); };
    $('#orgDone', r).onclick = () => this.close();
    this.buildBar();
    this.stopDrag = enableDragSort({
      container: this.grid, scroller: this.grid, itemSel: '.org-card', grid: true,
      dragSet: (i) => {
        const t2 = this.tab!;
        if (!t2.selectedPages.has(i)) { t2.selectedPages = new Set([i]); this.cursor = this.anchor = i; this.updateSel(); }
        return [...t2.selectedPages].sort((a, b) => a - b);
      },
      onDrop: (from, to) => void this.drop(from, to),
    });
    document.addEventListener('keydown', this.onKey, true);
    this.render();
    this.grid.focus();
  }

  close() {
    if (!this.root) return;
    document.removeEventListener('keydown', this.onKey, true);
    this.stopDrag?.(); this.io?.disconnect();
    this.root.remove(); this.root = null;
    const t = this.tab; this.tab = null;
    if (t && this.app.active === t) { const p = [...t.selectedPages].sort((a, b) => a - b)[0]; if (p !== undefined) this.app.view?.scrollToPage(p); }
  }

  /** The document changed (a change here, or Undo/Redo, or another tab): draw the cards again. */
  refresh() {
    if (!this.root) return;
    if (!this.app.active) { this.close(); return; }
    if (this.app.active !== this.tab) { this.tab = this.app.active; }
    this.render();
  }

  // ---------- drawing ----------
  private pages() { return this.tab!.pages; }

  private buildBar() {
    const defs: [string, string, string, () => void][] = [
      ['selall', 'Select all', 'Select every page (Ctrl+A)', () => this.toggleAll()],
      ['rotl', 'Rotate left', 'Turn the chosen pages left', () => this.rotate(-90)],
      ['rotr', 'Rotate right', 'Turn the chosen pages right', () => this.rotate(90)],
      ['chevl', 'Move left', 'Move the chosen pages one place earlier (Alt+Left)', () => this.shift(-1)],
      ['chevr', 'Move right', 'Move the chosen pages one place later (Alt+Right)', () => this.shift(1)],
      ['copy', 'Duplicate', 'Make a copy of each chosen page', () => this.duplicate()],
      ['addpage', 'Blank page', 'Add a blank page after the chosen page (or at the end)', () => this.addBlank()],
      ['merge', 'From a PDF', 'Add the pages of another PDF (or pictures) after the chosen page (or at the end)', () => this.addFromFile()],
      ['trash', 'Delete', 'Delete the chosen pages (Delete key)', () => this.remove()],
      ['extract', 'Save as new PDF', 'Save the chosen pages as a new PDF file', () => this.saveSelected()],
      ['undo', 'Undo', 'Undo (Ctrl+Z)', () => void this.app.undo(false)],
      ['redo', 'Redo', 'Redo (Ctrl+Y)', () => void this.app.undo(true)],
    ];
    for (const [i, label, title, fn] of defs) {
      const b = el('button', 'tb', { title, 'data-org': label.toLowerCase().replace(/[^a-z]+/g, '-') }, `${ic(i)}<span>${esc(label)}</span>`);
      b.onclick = fn;
      this.bar.appendChild(b);
    }
  }

  private render() {
    const t = this.tab!;
    const n = t.pages.length;
    t.selectedPages = new Set([...t.selectedPages].filter((i) => i < n));
    this.cursor = Math.min(this.cursor, n - 1); this.anchor = Math.min(this.anchor, n - 1);
    $('#orgName', this.root!).textContent = `${t.name} - ${n} page${n === 1 ? '' : 's'}`;
    this.io?.disconnect();
    this.io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { this.io!.unobserve(e.target); void this.draw(e.target as HTMLElement); }
    }, { root: this.grid, rootMargin: '500px' });
    this.grid.replaceChildren();
    t.pages.forEach((p, i) => {
      const card = el('div', 'org-card', { 'data-i': String(i), role: 'option' });
      const hold = el('div', 'org-page');
      hold.style.aspectRatio = `${p.w} / ${p.h}`;
      const chk = el('input', 'org-chk', { type: 'checkbox', 'aria-label': `Choose page ${i + 1}` }) as HTMLInputElement;
      chk.onclick = (e) => { e.stopPropagation(); this.toggle(i); };
      card.append(hold, chk, el('div', 'org-num', {}, String(i + 1)));
      card.onclick = (e) => this.click(i, e);
      card.ondblclick = () => { if (isMob()) return; this.close(); this.app.view?.scrollToPage(i); };
      this.grid.appendChild(card);
      this.io!.observe(card);
    });
    this.applySize();
    this.updateSel();
  }

  private applySize() {
    this.grid.style.setProperty('--cw', `${this.cw}px`);
  }
  private redrawAll() {
    this.grid.querySelectorAll<HTMLElement>('.org-card').forEach((c) => { c.dataset.rw = ''; this.io?.unobserve(c); this.io?.observe(c); });
  }

  private async draw(card: HTMLElement) {
    const t = this.tab; if (!t) return;
    const i = Number(card.dataset.i), ver = t.version;
    const want = Math.round(this.cw * (window.devicePixelRatio || 1));
    if (card.dataset.rw === String(want)) return;
    try {
      const page = await t.getPage(i);
      if (ver !== t.version || !card.isConnected) return;
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: want / base.width });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      await page.render({ canvas: c, viewport: vp } as any).promise;
      if (ver !== t.version || !card.isConnected) return;
      if (isMob()) darkenText(c);
      card.dataset.rw = String(want);
      card.querySelector('.org-page')!.replaceChildren(c);
    } catch { /* leave blank */ }
  }

  private updateSel() {
    const t = this.tab!; const sel = t.selectedPages; const n = t.pages.length;
    this.grid.querySelectorAll<HTMLElement>('.org-card').forEach((c) => {
      const i = Number(c.dataset.i), on = sel.has(i);
      c.classList.toggle('sel', on);
      c.classList.toggle('cur', i === this.cursor && this.grid.matches(':focus-within'));
      (c.querySelector('.org-chk') as HTMLInputElement).checked = on;
    });
    this.info.textContent = sel.size
      ? `${sel.size} page${sel.size === 1 ? '' : 's'} chosen. ${isMob() ? 'Press and hold, then drag to move them.' : 'Drag them to move them.'}`
      : isMob() ? 'Tap pages to choose them. Press and hold a page, then drag it to move it.' : 'Click a page to choose it. Drag pages to move them. Hold Ctrl or Shift to choose more than one.';
    const has = sel.size > 0;
    const set = (k: string, on: boolean) => { const b = this.bar.querySelector<HTMLButtonElement>(`[data-org=${k}]`); if (b) b.disabled = !on; };
    for (const k of ['rotate-left', 'rotate-right', 'duplicate', 'save-as-new-pdf']) set(k, has);
    set('delete', has && sel.size < n);
    set('move-left', has && !this.atEdge(-1)); set('move-right', has && !this.atEdge(1));
    set('undo', t.past.length > 0); set('redo', t.future.length > 0);
    const all = this.bar.querySelector('[data-org=select-all] span'); if (all) all.textContent = sel.size === n ? 'Clear' : 'Select all';
  }
  private atEdge(dir: -1 | 1) {
    const t = this.tab!; const n = t.pages.length, sel = t.selectedPages;
    const want = dir < 0 ? [...sel].sort((a, b) => a - b).every((v, k) => v === k) : [...sel].sort((a, b) => b - a).every((v, k) => v === n - 1 - k);
    return want;
  }

  // ---------- choosing ----------
  private click(i: number, e: MouseEvent) {
    const t = this.tab!;
    if (e.ctrlKey || e.metaKey) this.toggle(i);
    else if (e.shiftKey) {
      const [a, b] = [Math.min(this.anchor, i), Math.max(this.anchor, i)];
      t.selectedPages = new Set(); for (let k = a; k <= b; k++) t.selectedPages.add(k);
      this.cursor = i; this.updateSel();
    } else if (isMob() || (e as PointerEvent).pointerType === 'touch') this.toggle(i);
    else { t.selectedPages = new Set([i]); this.anchor = this.cursor = i; this.updateSel(); }
    this.grid.focus({ preventScroll: true });
  }
  private toggle(i: number) {
    const s = this.tab!.selectedPages;
    s.has(i) ? s.delete(i) : s.add(i);
    this.anchor = this.cursor = i; this.updateSel();
  }
  private toggleAll() {
    const t = this.tab!;
    t.selectedPages = t.selectedPages.size === t.pages.length ? new Set() : new Set(t.pages.map((_, i) => i));
    this.updateSel();
  }
  private chosen() { return [...this.tab!.selectedPages].sort((a, b) => a - b); }

  // ---------- doing things ----------
  /** One undo step: change the document, choose `afterSel` afterwards, redraw. */
  private async op(fn: (d: PDFDocument, idx: number[]) => Promise<number[] | void> | number[] | void) {
    // a quick second tap waits for the first change to finish instead of being lost
    for (let k = 0; this.app.busy && k < 200; k++) await new Promise((r) => setTimeout(r, 30));
    await this.app.runOp(async () => {
      const t = this.tab!;
      let sel: number[] | void = undefined as number[] | void;
      const idx = this.chosen();   // read now, after any earlier change has finished
      await applyDocChange(t, async (d) => { sel = await fn(d, idx); });
      t.selectedPages = new Set(sel || []);
      this.cursor = this.anchor = (sel && sel[0]) || 0;
      await this.app.rebuildView(t);   // redraws this screen too
    });
  }
  private rotate(deg: number) {
    if (!this.chosen().length) return;
    return this.op((d, idx) => { rotatePages(d, idx, deg); return idx; });
  }
  private shift(dir: -1 | 1) {
    if (!this.chosen().length) return;
    return this.op((d, idx) => { const r = shiftOrder(d.getPageCount(), idx, dir); applyPageOrder(d, r.order); return r.moved; });
  }
  private async drop(from: number[], to: number) {
    await this.op((d) => {
      const order = reorderPages(d, from, to);
      const moved = new Set(from);
      return order.map((o, i) => (moved.has(o) ? i : -1)).filter((i) => i >= 0);
    });
  }
  private duplicate() {
    if (!this.chosen().length) return;
    return this.op((d, idx) => (idx.length ? duplicatePages(d, idx) : []));
  }
  private addBlank() {
    return this.op((d, idx) => { const after = idx.length ? idx[idx.length - 1] : d.getPageCount() - 1; insertBlank(d, after); return [after + 1]; });
  }
  private async addFromFile() {
    const files = await chooseFiles(PDF_AND_PICS, true);
    if (!files.length) return;
    let picked: PickedFile[];
    try { picked = await readPicked(files); } catch (e: any) { toast(`Could not read that file: ${e?.message || e}`, true); return; }
    if (!picked.length) { toast('Please choose PDF files or pictures (JPG or PNG)', true); return; }
    await this.op(async (d, idx) => {
      const at = idx.length ? idx[idx.length - 1] + 1 : d.getPageCount();
      const k = await insertFilesAt(d, picked, at);
      return Array.from({ length: k }, (_, j) => at + j);
    });
  }
  private remove() {
    const idx = this.chosen(); if (!idx.length) return;
    if (idx.length >= this.tab!.pages.length) { toast('A document needs at least one page', true); return; }
    void this.op((d, ix) => { deletePages(d, ix); return []; }).then(() =>
      toastAction(`Deleted ${idx.length === 1 ? `page ${idx[0] + 1}` : `${idx.length} pages`}`, 'Undo', () => void this.app.undo(false)));
  }
  private saveSelected() {
    const idx = this.chosen(); if (!idx.length) { toast('Choose the pages you want to save first', true); return; }
    return this.app.runOp(async () => {
      const t = this.tab!;
      const path = await this.app.api.saveDialog(t.name.replace(/\.pdf$/i, '') + ' pages.pdf');
      if (!path) return;
      await this.app.api.writeFile(path, await extractPages(t, idx));
      toast(`Saved ${idx.length} page${idx.length > 1 ? 's' : ''} as ${baseName(path)}`);
    });
  }

  // ---------- keyboard ----------
  private cols() {
    const cs = [...this.grid.querySelectorAll<HTMLElement>('.org-card')];
    if (!cs.length) return 1;
    const top = cs[0].offsetTop; let k = 0;
    while (k < cs.length && cs[k].offsetTop === top) k++;
    return Math.max(1, k);
  }
  private onKey = (e: KeyboardEvent) => {
    if (!this.root || document.querySelector('.modal-bg')) return;
    const tg = e.target as HTMLElement;
    if (tg.matches?.('input[type=text],input[type=number],input[type=search],textarea,select,[contenteditable=true]')) return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key;
    const t = this.tab!; const n = t.pages.length;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'Escape') { stop(); this.close(); }
    else if (ctrl && k.toLowerCase() === 'a') { stop(); t.selectedPages = new Set(t.pages.map((_, i) => i)); this.updateSel(); }
    else if (ctrl && k.toLowerCase() === 'r') { stop(); if (!e.repeat) void this.rotate(e.shiftKey ? -90 : 90); }
    else if (!ctrl && (k === 'Delete' || k === 'Backspace')) { stop(); this.remove(); }
    else if (e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) { stop(); if (!e.repeat && !(this.chosen().length === 0)) void this.shift(k === 'ArrowLeft' ? -1 : 1); }
    else if (!ctrl && !e.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(k) && !tg.matches?.('input[type=range]')) {
      stop();
      const c = this.cols();
      let to = this.cursor;
      if (k === 'ArrowLeft') to--; else if (k === 'ArrowRight') to++; else if (k === 'ArrowUp') to -= c; else if (k === 'ArrowDown') to += c;
      else if (k === 'Home') to = 0; else to = n - 1;
      to = Math.max(0, Math.min(n - 1, to));
      if (e.shiftKey) { const [a, b] = [Math.min(this.anchor, to), Math.max(this.anchor, to)]; t.selectedPages = new Set(); for (let j = a; j <= b; j++) t.selectedPages.add(j); }
      else { t.selectedPages = new Set([to]); this.anchor = to; }
      this.cursor = to; this.updateSel();
      this.grid.querySelector(`[data-i="${to}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  };
}

// =====================================================================================================
//  Combine files
// =====================================================================================================
interface Item { id: number; file: PickedFile; pages: number; thumb?: string }
let itemId = 0;

async function thumbOf(f: PickedFile): Promise<string | undefined> {
  try {
    if (f.kind === 'image') return URL.createObjectURL(new Blob([f.bytes as BlobPart]));
    const pdf = await pdfjsLib.getDocument({ data: f.bytes.slice() }).promise;
    const page = await pdf.getPage(1);
    const vp0 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 84 / vp0.width });
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    await page.render({ canvas: c, viewport: vp } as any).promise;
    const url = c.toDataURL('image/jpeg', 0.7);
    void (pdf as any).destroy?.();
    return url;
  } catch { return undefined; }
}

export async function combineDialog(app: App, initial: File[] = []) {
  const items: Item[] = [];
  const wrap = el('div', 'org-combine');
  const list = el('div', 'cmb-list');
  const empty = el('div', 'cmb-empty', {}, 'Add PDFs and pictures (JPG or PNG). Each picture becomes one page.');
  const summary = el('div', 'cmb-sum');
  const addBtn = el('button', 'btn', { id: 'cmbAdd' }, 'Add files…');
  wrap.append(addBtn, list, summary);

  const total = () => items.reduce((a, b) => a + b.pages, 0);
  const paint = () => {
    list.replaceChildren();
    if (!items.length) list.appendChild(empty);
    items.forEach((it, k) => {
      const row = el('div', 'cmb-row', { 'data-i': String(k) });
      const th = el('div', 'cmb-th'); if (it.thumb) th.innerHTML = `<img alt="" src="${it.thumb}">`; else th.innerHTML = icon('pages');
      const info = el('div', 'cmb-info', {}, `<b>${esc(it.file.name)}</b><span>${it.file.kind === 'image' ? 'Picture - 1 page' : `${it.pages} page${it.pages === 1 ? '' : 's'}`}</span>`);
      const up = el('button', 'cmb-btn', { title: 'Move up', 'aria-label': 'Move up' }, icon('up')) as HTMLButtonElement;
      const dn = el('button', 'cmb-btn', { title: 'Move down', 'aria-label': 'Move down' }, icon('down')) as HTMLButtonElement;
      const rm = el('button', 'cmb-btn', { title: 'Remove', 'aria-label': 'Remove' }, icon('close')) as HTMLButtonElement;
      up.disabled = k === 0; dn.disabled = k === items.length - 1;
      up.onclick = () => { [items[k - 1], items[k]] = [items[k], items[k - 1]]; paint(); };
      dn.onclick = () => { [items[k + 1], items[k]] = [items[k], items[k + 1]]; paint(); };
      rm.onclick = () => { items.splice(k, 1); paint(); };
      row.append(el('span', 'cmb-n', {}, String(k + 1)), th, info, up, dn, rm);
      list.appendChild(row);
    });
    summary.textContent = items.length ? `${items.length} file${items.length === 1 ? '' : 's'}, ${total()} page${total() === 1 ? '' : 's'} in all` : '';
    const go = document.querySelector<HTMLButtonElement>('.org-modal .footer .primary');
    if (go) go.disabled = !items.length;
  };
  enableDragSort({
    container: list, scroller: list, itemSel: '.cmb-row', grid: false,
    dragSet: (i) => [i],
    onDrop: (from, to) => { const [m] = items.splice(from[0], 1); items.splice(to > from[0] ? to - 1 : to, 0, m); paint(); },
  });

  const add = async (files: File[]) => {
    const picked = await readPicked(files);
    if (picked.length < files.length) toast('Some files were skipped (only PDFs and pictures work)', true);
    for (const f of picked) {
      const pages = f.kind === 'image' ? 1 : await pdfPageCount(f.bytes);
      if (!pages) { toast(`Could not read ${f.name}`, true); continue; }
      const it: Item = { id: ++itemId, file: f, pages };
      items.push(it);
      void thumbOf(f).then((u) => { it.thumb = u; if (items.includes(it)) paint(); });
    }
    paint();
  };
  addBtn.onclick = async () => { const f = await chooseFiles(PDF_AND_PICS, true); if (f.length) await add(f); };

  const p = modal('Combine files', wrap, [{ label: 'Cancel', value: 'cancel' }, { label: 'Combine', kind: 'primary', value: 'ok' }]);
  document.querySelector('#modal-root .modal:last-child')?.classList.add('org-modal');
  paint();
  if (initial.length) await add(initial);
  const r = await p;
  items.forEach((i) => { if (i.file.kind === 'image' && i.thumb?.startsWith('blob:')) URL.revokeObjectURL(i.thumb); });
  if (r !== 'ok' || !items.length) return;
  try {
    const bytes = await combineFiles(items.map((i) => i.file));
    await app.openBytes(bytes, `Combined ${stamp()}.pdf`, 'new');
    toast(`Combined ${items.length} file${items.length === 1 ? '' : 's'} into one PDF`);
  } catch (e: any) { toast(`Could not combine: ${e?.message || e}`, true); }
}

// =====================================================================================================
//  Split
// =====================================================================================================
export async function splitDialog(app: App) {
  const t = app.active; if (!t) return;
  const n = t.pages.length;
  const base = t.name.replace(/\.pdf$/i, '');
  const wrap = el('div', 'org-split');
  wrap.innerHTML = `
    <label class="chk"><input type="radio" name="sm" value="every" checked> Every <input id="spN" type="number" min="1" max="${n}" value="${Math.min(2, n)}" style="width:64px"> pages</label>
    <label class="chk"><input type="radio" name="sm" value="single"> Each page on its own</label>
    <label class="chk"><input type="radio" name="sm" value="before"> Split before the pages I pick</label>
    <div class="spl-pick" id="spPick" style="display:none"></div>
    <label class="chk"><input type="radio" name="sm" value="ranges"> Page ranges <input id="spR" placeholder="1-3, 4, 5-9" style="flex:1;min-width:0"></label>
    <div class="spl-prev" id="spPrev"></div>`;
  const pick = $('#spPick', wrap); const prev = $('#spPrev', wrap);
  const cuts = new Set<number>();
  const mode = () => (wrap.querySelector('input[name=sm]:checked') as HTMLInputElement).value;
  const plan = (): number[][] | null => {
    const m = mode();
    const p: SplitPlan = m === 'every' ? { mode: 'every', n: Number(($('#spN', wrap) as HTMLInputElement).value) }
      : m === 'single' ? { mode: 'single' } : m === 'before' ? { mode: 'before', at: [...cuts] } : { mode: 'ranges', spec: ($('#spR', wrap) as HTMLInputElement).value };
    return planSplit(n, p);
  };
  const go = () => document.querySelector<HTMLButtonElement>('.org-modal .footer .primary');
  const paint = () => {
    pick.style.display = mode() === 'before' ? '' : 'none';
    const g = plan();
    if (!g) {
      const m = mode();
      prev.textContent = m === 'before' ? 'Tap the pages where a new file should start.' : m === 'ranges' ? `Type page numbers between 1 and ${n}, like 1-3, 4, 5-9.` : 'Type a number of pages, 1 or more.';
      prev.classList.add('bad');
    } else {
      prev.classList.remove('bad');
      const shown = g.slice(0, 12).map((x, k) => `<li><b>${esc(`${base} part ${k + 1}.pdf`)}</b> <span>${rangeLabel(x)}</span></li>`).join('');
      prev.innerHTML = `<div>${g.length} file${g.length === 1 ? '' : 's'} will be made:</div><ul>${shown}${g.length > 12 ? `<li>…and ${g.length - 12} more</li>` : ''}</ul>`;
    }
    const b = go(); if (b) b.disabled = !g;
  };
  // small page cards for "split before"
  for (let i = 0; i < n; i++) {
    const c = el('button', 'spl-card', { type: 'button', 'data-i': String(i), title: i === 0 ? 'The first page always starts the first file' : `Start a new file at page ${i + 1}` }, `<div class="spl-pg"></div><span>${i + 1}</span>`);
    if (i === 0) c.disabled = true;
    c.onclick = () => { cuts.has(i) ? cuts.delete(i) : cuts.add(i); c.classList.toggle('cut', cuts.has(i)); paint(); };
    pick.appendChild(c);
  }
  wrap.addEventListener('input', (e) => {
    const x = e.target as HTMLInputElement;
    if (x.id === 'spN' || x.id === 'spR') (wrap.querySelector(`input[value=${x.id === 'spN' ? 'every' : 'ranges'}]`) as HTMLInputElement).checked = true;
    paint();
  });
  wrap.addEventListener('change', paint);
  const p = modal('Split document', wrap, [{ label: 'Cancel', value: 'cancel' }, { label: 'Split and save', kind: 'primary', value: 'ok' }]);
  document.querySelector('#modal-root .modal:last-child')?.classList.add('org-modal');
  paint();
  // thumbnails for the pick grid, drawn lazily
  void (async () => {
    for (let i = 0; i < Math.min(n, 120); i++) {
      if (!wrap.isConnected) return;
      try {
        const page = await t.getPage(i); const vp0 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: 56 / vp0.width });
        const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
        await page.render({ canvas: c, viewport: vp } as any).promise;
        pick.children[i]?.querySelector('.spl-pg')?.replaceChildren(c);
      } catch { /* skip */ }
    }
  })();
  const r = await p;
  if (r !== 'ok') return;
  const groups = plan(); if (!groups) return;
  await app.runOp(async () => {
    const folder = await app.api.folderDialog();
    if (!folder) return;
    const files = await splitDoc(t, groups, base, (k) => `${base} part ${k}.pdf`);
    await app.api.writeMany(folder, files);
    toast(`Made ${files.length} file${files.length === 1 ? '' : 's'}`);
  });
}
