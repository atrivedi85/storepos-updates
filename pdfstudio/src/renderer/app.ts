import { PHONE_QUERY } from './mobile-logic';
import { printTab } from './print';
import { shrinkDialog } from './shrink';
import { DocTab } from './doc';
import { DocView, PageView, PageHooks } from './viewer';
import { Thumbs } from './thumbs';
import { Organize, combineDialog, splitDialog, isCombinable } from './organize';
import { searchDoc, Hit } from './search';
import { hydrateIcons, icon } from './icons';
import { $, baseName, el, esc, toast, toastAction, modal, showMenu, uid, type MenuItem } from './util';
import { Editor } from './editor';
import {
  applyDocChange, buildPdf, reorderPages, rotatePages, deletePages, insertBlank, extractPages, appendPdfs,
  parseRanges, splitDoc, blankPdf,
} from './pdfops';
import { getSignature, dataUrlToBytes, SigKind } from './sign';
import { openCloudPanel } from './cloud';
import { setupEsign, startSend, requestsPanel, templatesPanel, settingsPanel } from './esign';
import type { ToolName } from './types';
import { Mobile } from './mobile';
import { appBridge, fromBase64, shareBytes } from './native';
import { scanAiMenu } from './scan-ai';
import { openScanner } from './scan';
import { editEmbeddedImage, readScanText } from './pdf-editing';
import { PasswordCancelled, commitSaved, finalizeForSave, passwordDialog, protStatus, unlockForAppend } from './protect';
import { Panels } from './panels';
import { FindTool } from './findtool';
import { AskPanel } from './ask';
import type { Api } from '../main/preload';

declare global { interface Window { api: Api; app: App } }

const api = window.api;
const w = window as any;

/** Android: the document whose Save / Save As screen is open right now (so the result can say "Saved" + Share, or undo "saved"). */
let pendingNativeSave: { tab: DocTab; bytes: Uint8Array; name: string } | null = null;
async function shareSaved(name: string, bytes: Uint8Array) {
  try {
    const r = await shareBytes(name, bytes);
    if (r === 'downloaded') toast(`Saved ${name} to your downloads`);
  } catch (e: any) { toast(`Could not share: ${e?.message || e}`, true); }
}

export class App implements PageHooks {
  tabs: DocTab[] = [];
  views = new Map<string, DocView>();
  active: DocTab | null = null;
  thumbs: Thumbs;
  editor: Editor;
  hits: Hit[] = [];
  hitIdx = -1;
  searchTimer = 0;
  busy = false;
  api = api;
  mobile!: Mobile;
  organize = new Organize(this);   // 'Organize pages' screen
  /** comments + attachments panel, and the Ctrl+K box (see panels.ts, findtool.ts) */
  panels!: Panels;
  findTool!: FindTool;
  askPanel!: AskPanel;
  /** every toolbar action by name (filled in bind(); the Ctrl+K box runs commands through it) */
  actions: Record<string, (b: HTMLElement) => void> = {};

  constructor() {
    this.editor = new Editor(this);
    setupEsign(this);
    this.thumbs = new Thumbs($('#thumbs'), {
      goto: (i) => this.view?.scrollToPage(i),
      reorder: (from, to) => this.reorder(from, to),
      rotate: (pages, deg) => this.rotate(pages, deg),
      del: (pages) => this.deletePages(pages),
      insertBlank: (after) => this.insertBlankAfter(after),
    });
  }

  get view() { return this.active ? this.views.get(this.active.id) || null : null; }

  // ---- hooks ----
  pageCreated(pv: PageView) { this.editor.attach(pv); this.editor.renderPage(pv); }
  pageLaidOut(_pv: PageView) {}
  cancelTouchEdit() { this.editor.cancelTouchEdit(); }
  pageRendered(pv: PageView) { this.applySearchToPage(pv); }

  // ---- tabs ----
  async openPaths(paths: string[]) {
    for (const p of paths) {
      const existing = this.tabs.find((t) => t.path && t.path.toLowerCase() === p.toLowerCase());
      if (existing) { await this.activate(existing); continue; }
      try {
        const bytes = await api.readFile(p);
        const tab = await DocTab.create(bytes, p);
        await this.addTab(tab);
        void this.mobile?.record(tab, bytes, p.startsWith('cloud://') ? 'cloud' : 'device');
      } catch (e: any) {
        if (e instanceof PasswordCancelled) continue;   // the person closed the password box
        toast(`Could not open ${baseName(p)}: ${e?.message || e}`, true);
      }
    }
  }

  /** Open a document from bytes (scan, "Open with" from another app, a copy saved on the phone). */
  async openBytes(bytes: Uint8Array, name: string, source: 'device' | 'cloud' | 'scan' | 'new' = 'device', path: string | null = null) {
    try {
      const tab = await DocTab.create(bytes, path, name);
      await this.addTab(tab);
      void this.mobile?.record(tab, bytes, source);
    } catch (e: any) { if (!(e instanceof PasswordCancelled)) toast(`Could not open ${name}: ${e?.message || e}`, true); }
  }

  async newBlank() {
    const n = this.tabs.filter((t) => !t.path).length + 1;
    await this.addTab(await DocTab.create(await blankPdf(), null, `Untitled${n > 1 ? n : ''}.pdf`));
  }

  async addTab(tab: DocTab) {
    this.tabs.push(tab);
    const v = new DocView(tab, this);
    v.onZoomChange = () => { if (this.active === tab) this.updateZoomUi(); };
    this.views.set(tab.id, v);
    $('#docs').appendChild(v.root);
    v.onPageChange = (i) => { if (tab === this.active) this.onPageChanged(i); };
    await this.activate(tab);
  }

  async activate(tab: DocTab | null) {
    this.active = tab;
    this.editor.select(null);
    for (const [id, v] of this.views) v.root.classList.toggle('active', tab?.id === id);
    $('#welcome').classList.toggle('hidden', !!tab);
    this.mobile?.onActivate(tab);
    if (tab) {
      const v = this.views.get(tab.id)!;
      if (!v.pages.length) v.build(); else v.refit();
      await this.thumbs.show(tab);
      if (tab.currentPage) v.scrollToPage(tab.currentPage);
      this.editor.setTool(this.editor.tool);
    } else {
      await this.thumbs.show(null);
      this.refreshRecent();
    }
    this.closeSearchResults();
    this.renderTabs();
    this.updateUi();
    this.syncToolbar();
    this.editor.buildOptions();
    this.organize?.refresh();
    this.panels?.refresh();
    this.askPanel?.refresh();
  }

  async closeTab(tab: DocTab) {
    if (tab.dirty) {
      await this.activate(tab);
      const r = await modal('Unsaved changes', `Save changes to <b>${esc(tab.name)}</b> before closing?`, [
        { label: 'Cancel', value: 'cancel' }, { label: "Don't save", kind: 'danger', value: 'no' }, { label: 'Save', kind: 'primary', value: 'yes' },
      ]);
      if (r === 'cancel') return false;
      if (r === 'yes' && !(await this.saveTab(tab, false))) return false;
    }
    const idx = this.tabs.indexOf(tab);
    this.tabs.splice(idx, 1);
    this.views.get(tab.id)?.destroy();
    this.views.delete(tab.id);
    tab.destroy();
    if (this.active === tab) await this.activate(this.tabs[Math.min(idx, this.tabs.length - 1)] || null);
    else this.renderTabs();
    return true;
  }

  renderTabs() {
    const bar = $('#tabbar');
    bar.replaceChildren();
    bar.style.display = this.tabs.length ? '' : 'none';
    for (const t of this.tabs) {
      const d = el('div', 'tab' + (t === this.active ? ' active' : ''), { title: t.path || t.name });
      d.innerHTML = `${t.dirty ? '<span class="dot"></span>' : ''}<span class="tname">${esc(t.name)}</span><span class="x">${icon('close')}</span>`;
      d.onclick = () => { if (this.tabDragged) { this.tabDragged = false; return; } this.activate(t); };
      d.onpointerdown = (e) => this.tabPointerDown(e, d, t);
      d.onauxclick = (e) => { if (e.button === 1) this.closeTab(t); };
      (d.querySelector('.x') as HTMLElement).onclick = (e) => { e.stopPropagation(); this.closeTab(t); };
      bar.appendChild(d);
    }
  }

  tabDragged = false;

  /** Chrome-style tab dragging: press, move more than 5px, other tabs slide aside, drop to reorder. */
  tabPointerDown(e: PointerEvent, d: HTMLElement, t: DocTab) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.x')) return;
    const bar = $('#tabbar');
    const els = Array.from(bar.children) as HTMLElement[];
    const from = els.indexOf(d);
    if (from < 0 || els.length < 2) return;
    const startX = e.clientX, startScroll = bar.scrollLeft;
    const lefts = els.map((x) => x.offsetLeft), widths = els.map((x) => x.offsetWidth);
    const gap = els.length > 1 ? lefts[1] - lefts[0] - widths[0] : 2;
    let dragging = false, curX = startX, to = from, raf = 0;
    const layout = () => {
      const dx = curX - startX + (bar.scrollLeft - startScroll);
      const lo = -lefts[from], hi = bar.scrollWidth - lefts[from] - widths[from];
      const mx = Math.max(lo, Math.min(hi, dx));
      d.style.transform = `translateX(${mx}px)`;
      const centre = lefts[from] + widths[from] / 2 + mx;
      to = 0;
      els.forEach((x, i) => { if (i !== from && lefts[i] + widths[i] / 2 < centre) to++; });
      els.forEach((x, i) => {
        if (i === from) return;
        let sh = 0;
        if (i > from && i <= to) sh = -(widths[from] + gap);
        else if (i < from && i >= to) sh = widths[from] + gap;
        x.style.transform = sh ? `translateX(${sh}px)` : '';
      });
    };
    const tick = () => {
      if (!dragging) return;
      const r = bar.getBoundingClientRect();
      if (curX < r.left + 30) bar.scrollLeft -= 12; else if (curX > r.right - 30) bar.scrollLeft += 12;
      layout();
      raf = requestAnimationFrame(tick);
    };
    const move = (ev: PointerEvent) => {
      curX = ev.clientX;
      if (!dragging) {
        if (Math.abs(curX - startX) < 5) return;
        dragging = true;
        try { d.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
        d.style.transition = 'none'; d.style.zIndex = '5'; d.style.position = 'relative'; d.style.opacity = '.9';
        els.forEach((x) => { if (x !== d) x.style.transition = 'transform .15s ease'; });
        raf = requestAnimationFrame(tick);
      }
      layout();
    };
    const end = (ev: PointerEvent) => {
      d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', end); d.removeEventListener('pointercancel', end);
      cancelAnimationFrame(raf);
      if (!dragging) return;
      dragging = false;
      this.tabDragged = true;
      setTimeout(() => { this.tabDragged = false; }, 0);
      if (ev.type === 'pointercancel') to = from;
      if (to !== from) { this.tabs.splice(from, 1); this.tabs.splice(to, 0, t); }
      this.renderTabs();
    };
    d.addEventListener('pointermove', move); d.addEventListener('pointerup', end); d.addEventListener('pointercancel', end);
  }

  onPageChanged(i: number) {
    this.mobile?.syncDoc();
    this.thumbs.setCurrent(i);
    ($('#pageInput') as HTMLInputElement).value = String(i + 1);
  }

  /** called after any content mutation */
  onDocChanged() {
    this.panels?.refresh();
    this.renderTabs();
    this.updateUi();
    this.syncToolbar();
  }

  updateUi() {
    this.mobile?.syncDoc();
    const t = this.active;
    $('#pageTotal').textContent = `/ ${t ? t.pages.length : 0}`;
    ($('#pageInput') as HTMLInputElement).value = t ? String(t.currentPage + 1) : '1';
    $('#stProt').textContent = protStatus(t);
    $('#stDoc').textContent = t ? (t.path?.startsWith('cloud://') ? `Cloud: ${t.name}` : (t.path || t.name)) : 'No document';
    this.updateZoomUi();
    const title = t ? `${t.name}${t.dirty ? ' •' : ''} — PdfStudio` : 'PdfStudio';
    document.title = title;
    api.setTitle(title);
  }

  private updateZoomUi() {
    const t = this.active;
    $('#stZoom').textContent = t ? `${Math.round(t.zoom * 100)}%` : '';
    $('#zoomFloat').classList.toggle('hidden', !t);
    if (t) $('#zfPct').textContent = `${Math.round(t.zoom * 100)}%`;
    const sel = $('#zoomSelect') as HTMLSelectElement;
    if (t) {
      const v = typeof t.zoomMode === 'number' ? String(t.zoomMode) : t.zoomMode;
      sel.querySelectorAll('[data-tmp]').forEach((x) => x.remove());
      if (![...sel.options].some((o) => o.value === v)) sel.appendChild(el('option', '', { value: v, 'data-tmp': '1' }, `${Math.round(t.zoom * 100)}%`));
      sel.value = v;
    }
  }

  syncToolbar() {
    this.mobile?.syncDoc();
    const t = this.active;
    document.querySelectorAll<HTMLButtonElement>('.tb.tool').forEach((b) => b.classList.toggle('active', !!t && b.dataset.tool === this.editor.tool));
    document.querySelectorAll<HTMLButtonElement>('#toolbar .tb').forEach((b) => {
      const a = b.dataset.action;
      if (b.classList.contains('tool') || (a && ['image', 'pasteImage', 'embeddedImage', 'ocr', 'scanAi', 'askAi', 'save', 'saveAs', 'share', 'print', 'rotateMenu', 'shrink', 'password', 'pagesMenu', 'organize', 'zoomIn', 'zoomOut', 'search'].includes(a))) b.disabled = !t;
    });
    ($('[data-action=undo]') as HTMLButtonElement).disabled = !t || !t.past.length;
    ($('[data-action=redo]') as HTMLButtonElement).disabled = !t || !t.future.length;
    this.panels?.sync();
  }

  // ---- zoom ----
  zoomBy(f: number) {
    const t = this.active; if (!t) return;
    this.view!.setZoom(Math.round(Math.min(6, Math.max(0.1, t.zoom * f)) * 100) / 100);
    this.updateZoomUi();
  }
  setZoomMode(v: string) {
    if (!this.active) return;
    this.view!.setZoom(v === 'fitwidth' || v === 'fitpage' ? v : Number(v));
    this.updateZoomUi();
  }

  // ---- search ----
  openSearch() {
    if (!this.active) return;
    $('#searchbar').classList.remove('hidden');
    const i = $('#searchInput') as HTMLInputElement;
    i.focus(); i.select();
  }
  closeSearch() { $('#searchbar').classList.add('hidden'); this.closeSearchResults(); }
  closeSearchResults() {
    this.hits = []; this.hitIdx = -1;
    $('#searchCount').textContent = '';
    this.views.forEach((v) => v.pages.forEach((p) => p.setSearch([])));
  }
  async runSearch() {
    const t = this.active; if (!t) return;
    const q = ($('#searchInput') as HTMLInputElement).value;
    const mc = ($('#searchCase') as HTMLInputElement).checked;
    this.hits = await searchDoc(t, q, mc);
    this.hitIdx = this.hits.length ? 0 : -1;
    this.paintSearch(true);
  }
  stepSearch(d: number) {
    if (!this.hits.length) return;
    this.hitIdx = (this.hitIdx + d + this.hits.length) % this.hits.length;
    this.paintSearch(true);
  }
  paintSearch(scroll: boolean) {
    const v = this.view; if (!v) return;
    $('#searchCount').textContent = this.hits.length ? `${this.hitIdx + 1} of ${this.hits.length}` : ($('#searchInput') as HTMLInputElement).value ? 'No results' : '';
    v.pages.forEach((p) => this.applySearchToPage(p));
    if (scroll && this.hitIdx >= 0) { const h = this.hits[this.hitIdx]; v.scrollToBox(h.page, h.box); }
  }
  applySearchToPage(pv: PageView) {
    const out: { box: any; cur: boolean }[] = [];
    this.hits.forEach((h, i) => { if (h.page === pv.index) out.push({ box: h.box, cur: i === this.hitIdx }); });
    pv.setSearch(out);
  }

  // ---- welcome ----
  async refreshRecent() {
    const list = await api.getRecent();
    const box = $('#recentList');
    box.replaceChildren();
    if (!list.length) { box.innerHTML = '<div class="hint" style="color:var(--muted)">No recent files yet.</div>'; return; }
    for (const p of list.slice(0, 8)) {
      const d = el('div', 'recent-item', {}, `<span>${esc(baseName(p))}</span><small>${esc(p)}</small>`);
      d.onclick = () => this.openPaths([p]);
      box.appendChild(d);
    }
    const clr = el('button', 'btn', {}, 'Clear list'); clr.style.marginTop = '8px';
    clr.onclick = async () => { await api.clearRecent(); this.refreshRecent(); };
    box.appendChild(clr);
  }

  async openDialog() {
    const paths = await api.openDialog(true);
    if (paths.length) await this.openPaths(paths);
  }

  // ---- save / history ----
  async saveTab(tab: DocTab, saveAs: boolean): Promise<boolean> {
    let path = tab.path;
    if (!path || saveAs) {
      path = await api.saveDialog(tab.path ? tab.name : tab.name);
      if (!path) return false;
    }
    try {
      this.editor.select(null);
      const built = await buildPdf(tab);
      const bytes = await finalizeForSave(tab, built.bytes);   // password: keep / set / remove (see protect.ts)
      if (!bytes) return false;
      const warnings = built.warnings;
      await api.writeFile(path, bytes);
      commitSaved(tab);
      tab.path = path; tab.name = baseName(path); tab.dirty = false;
      this.renderTabs(); this.updateUi();
      void this.mobile?.record(tab, bytes);
      if (!path.startsWith('cloud://') && typeof appBridge()?.saveFile === 'function') {
        // Android: the phone's "Save as" screen is still open; the app tells us how it went (pdfAndroidSaved below).
        pendingNativeSave = { tab, bytes, name: tab.name };
      } else if (this.mobile?.mob) {
        toastAction(`Saved ${tab.name}`, 'Share', () => void shareSaved(tab.name, bytes));
      } else toast(`Saved ${tab.name}`);
      for (const w of warnings) toast(w, true);
      return true;
    } catch (e: any) {
      toast(`Save failed: ${e?.message || e}`, true);
      return false;
    }
  }
  save(as = false) { if (this.active) return this.saveTab(this.active, as); }

  /** Share the open document (Android share sheet, or the browser's share sheet, or a download). */
  async share() {
    const t = this.active; if (!t) return;
    try {
      this.editor.select(null);
      const built = await buildPdf(t);
      const bytes = await finalizeForSave(t, built.bytes);
      if (!bytes) return;
      const r = await shareBytes(t.name, bytes);
      commitSaved(t); this.updateUi();
      if (r === 'downloaded') toast(`Saved ${t.name} to your downloads`);
    } catch (e: any) { toast(`Could not share: ${e?.message || e}`, true); }
  }
  /** "Password..." : set, change or remove the password; it is applied when the file is saved */
  async passwordScreen() {
    const t = this.active; if (!t) return;
    if (await passwordDialog(t)) { this.renderTabs(); this.updateUi(); toast(t.prot.next?.action === 'remove' ? 'The password will be taken off when you save' : 'The password will be put on when you save'); }
  }
  async sendForSignature() { await startSend(this); }
  /** Scan / Photos to PDF on the desktop layout. */
  scanMenu(b: HTMLElement) {
    const r = b.getBoundingClientRect();
    const host = { finish: (bytes: Uint8Array, name: string) => this.openBytes(bytes, name, 'scan') };
    showMenu([
      { label: 'Scan with the camera…', icon: 'camera', action: () => { openScanner('scan', host); } },
      { label: 'Photos to PDF…', icon: 'photos', action: () => { openScanner('photos', host); } },
    ], r.left, r.bottom + 4);
  }

  // ---- cloud library ----
  async saveToCloud(tab: DocTab) {
    try {
      this.editor.select(null);
      const built = await buildPdf(tab);
      const bytes = await finalizeForSave(tab, built.bytes);
      if (!bytes) return;
      const warnings = built.warnings;
      const path = await api.cloudCreate(tab.name, bytes);
      commitSaved(tab);
      tab.path = path; tab.name = baseName(path); tab.dirty = false;
      this.renderTabs(); this.updateUi();
      void this.mobile?.record(tab, bytes, 'cloud');
      toast(`Saved ${tab.name} to your cloud files`);
      for (const w of warnings) toast(w, true);
    } catch (e: any) {
      toast(`Could not save to the cloud: ${String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`, true);
    }
  }
  cloudPanel() {
    return openCloudPanel({
      api,
      openPaths: (p) => this.openPaths(p),
      hasActive: () => !!this.active,
      saveActive: async () => { if (this.active) await this.saveToCloud(this.active); },
    });
  }

  async undo(redo = false) {
    const t = this.active; if (!t) return;
    if (document.activeElement && (document.activeElement as HTMLElement).isContentEditable) return;
    await this.runOp(async () => {
      const r = redo ? await t.redo() : await t.undo();
      if (r === null) return;
      if (r) await this.rebuildView(t); else this.editor.refresh();
      this.onDocChanged();
    });
  }

  async rebuildView(t: DocTab) {
    const v = this.views.get(t.id)!;
    const keep = t.currentPage;
    v.build();
    await this.thumbs.show(t);
    v.scrollToPage(Math.min(keep, t.pages.length - 1));
    this.editor.setTool(this.editor.tool);
    this.onDocChanged();
    this.organize.refresh();
  }

  // ---- page operations ----
  targetPages(): number[] {
    const t = this.active!;
    return t.selectedPages.size ? [...t.selectedPages].sort((a, b) => a - b) : [t.currentPage];
  }

  async runOp(fn: () => Promise<void>) {
    if (this.busy || !this.active) return;
    this.busy = true;
    try { this.editor.select(null); await fn(); }
    catch (e: any) { console.error(e); toast(`Operation failed: ${e?.message || e}`, true); }
    finally { this.busy = false; }
  }

  reorder(from: number[], to: number) {
    return this.runOp(async () => {
      const t = this.active!;
      let order: number[] = [];
      await applyDocChange(t, (d) => { order = reorderPages(d, from, to); });
      const moved = new Set(from);
      t.selectedPages = new Set(order.map((o, i) => (moved.has(o) ? i : -1)).filter((i) => i >= 0));
      t.currentPage = [...t.selectedPages][0] ?? 0;
      await this.rebuildView(t);
    });
  }
  rotate(pages: number[], deg: number) {
    return this.runOp(async () => {
      const t = this.active!;
      await applyDocChange(t, (d) => rotatePages(d, pages, deg));
      await this.rebuildView(t);
    });
  }
  printDoc() { if (this.active) { this.editor.select(null); void printTab(this.active); } }
  /** Replace the open document with new bytes (Shrink). One undo step, and the document counts as changed. */
  replaceWithBytes(bytes: Uint8Array) {
    return this.runOp(async () => {
      const t = this.active!;
      t.push(); t.objects = {}; t.formValues = {};
      await t.load(bytes);
      await this.rebuildView(t);
    });
  }
  shrinkDoc() { if (this.active) { this.editor.select(null); void shrinkDialog(this.active, (b) => this.replaceWithBytes(b)); } }
  rotateMenu(b: HTMLElement) {
    const t = this.active; if (!t) return;
    const r = b.getBoundingClientRect();
    const cur = t.currentPage;
    const all = t.pages.map((_, i) => i);
    const sel = [...t.selectedPages].sort((a, c) => a - c);
    const items: MenuItem[] = [
      { label: 'Rotate this page right 90\u00b0', icon: 'rotr', kbd: 'Ctrl+R', action: () => this.rotate([cur], 90) },
      { label: 'Rotate this page left 90\u00b0', icon: 'rotl', kbd: 'Ctrl+Shift+R', action: () => this.rotate([cur], -90) },
      { sep: true },
      { label: 'Rotate all pages right 90\u00b0', icon: 'rotr', action: () => this.rotate(all, 90) },
      { label: 'Rotate all pages left 90\u00b0', icon: 'rotl', action: () => this.rotate(all, -90) },
    ];
    if (sel.length && !(sel.length === 1 && sel[0] === cur)) {
      items.push({ sep: true },
        { label: `Rotate selected pages right (${sel.length})`, icon: 'rotr', action: () => this.rotate(sel, 90) },
        { label: `Rotate selected pages left (${sel.length})`, icon: 'rotl', action: () => this.rotate(sel, -90) });
    }
    showMenu(items, r.left, r.bottom + 4);
  }
  deletePages(pages: number[]) {
    return this.runOp(async () => {
      const t = this.active!;
      if (pages.length >= t.pages.length) { toast('A document needs at least one page', true); return; }
      const r = await modal('Delete pages', `Delete ${pages.length === 1 ? `page ${pages[0] + 1}` : `${pages.length} pages`}? You can undo this.`, [
        { label: 'Cancel', value: 'cancel' }, { label: 'Delete', kind: 'danger', value: 'ok' }]);
      if (r !== 'ok') return;
      await applyDocChange(t, (d) => deletePages(d, pages));
      t.selectedPages.clear();
      t.currentPage = Math.min(pages[0], t.pages.length - 1);
      await this.rebuildView(t);
    });
  }
  insertBlankAfter(after: number) {
    return this.runOp(async () => {
      const t = this.active!;
      await applyDocChange(t, (d) => insertBlank(d, after));
      t.currentPage = after + 1;
      await this.rebuildView(t);
    });
  }
  extract() {
    return this.runOp(async () => {
      const t = this.active!;
      const pages = this.targetPages();
      const path = await api.saveDialog(t.name.replace(/\.pdf$/i, '') + '_extract.pdf');
      if (!path) return;
      await api.writeFile(path, await extractPages(t, pages));
      toast(`Extracted ${pages.length} page${pages.length > 1 ? 's' : ''} to ${baseName(path)}` + (t.prot.had !== 'none' || t.prot.next ? ' (the new file has no password)' : ''));
    });
  }
  merge() {
    return this.runOp(async () => {
      const t = this.active!;
      const paths = await api.openDialog(true);
      if (!paths.length) return;
      const files: Uint8Array[] = [];
      for (const p of paths) { const f = await unlockForAppend(await api.readFile(p), baseName(p)); if (f) files.push(f); }   // protected files ask for their password
      if (!files.length) return;
      await applyDocChange(t, (d) => appendPdfs(d, files));
      t.currentPage = Math.max(0, t.pages.length - 1);
      await this.rebuildView(t);
      toast(`Merged ${files.length} file${files.length > 1 ? 's' : ''} (appended at the end)`);
    });
  }
  split() { if (this.active) void splitDialog(this); }
  // ---- organize pages / combine files (organize.ts) ----
  openOrganize() { if (this.active) this.organize.open(); }
  combineFiles(files: File[] = []) { return combineDialog(this, files); }

  pagesMenu(b: HTMLElement) {
    if (!this.active) return;
    const r = b.getBoundingClientRect();
    const pg = this.targetPages();
    const label = pg.length === 1 ? `page ${pg[0] + 1}` : `${pg.length} pages`;
    showMenu([
      { label: 'Organize pages…', icon: 'pages', action: () => this.openOrganize() },
      { sep: true },
      { label: `Rotate left (${label})`, icon: 'rotl', action: () => this.rotate(pg, -90) },
      { label: `Rotate right (${label})`, icon: 'rotr', action: () => this.rotate(pg, 90) },
      { label: `Delete ${label}`, icon: 'trash', action: () => this.deletePages(pg) },
      { sep: true },
      { label: 'Insert blank page after current', icon: 'addpage', action: () => this.insertBlankAfter(this.active!.currentPage) },
      { label: `Extract ${label}…`, icon: 'extract', action: () => this.extract() },
      { sep: true },
      { label: 'Merge PDFs into this document…', icon: 'merge', action: () => this.merge() },
      { label: 'Combine files into a new PDF…', icon: 'merge', action: () => void this.combineFiles() },
      { label: 'Split document…', icon: 'split', action: () => this.split() },
    ], r.left, r.bottom + 4);
  }

  /** Install a downloaded update, making sure the user does not lose unsaved work. */
  async restartForUpdate(): Promise<void> {
    const dirty = this.tabs.filter((t) => t.dirty);
    if (dirty.length) {
      const r = await modal('Save your work first', `You have unsaved changes in ${dirty.length} document${dirty.length > 1 ? 's' : ''}:<br><b>${dirty.map((t) => esc(t.name)).join('<br>')}</b>`, [
        { label: 'Cancel', value: 'cancel' }, { label: "Don't save, restart", kind: 'danger', value: 'no' }, { label: 'Save all & restart', kind: 'primary', value: 'yes' },
      ]);
      if (r === 'cancel') return;
      if (r === 'yes') for (const t of dirty) { if (!(await this.saveTab(t, false))) return; }
    }
    api.installUpdate();
  }

  // ---- update pop-up: opens the moment an update is found, shows the download, then offers "Restart now" ----
  private upPop: { bg: HTMLElement; title: HTMLElement; msg: HTMLElement; bar: HTMLElement; fill: HTMLElement; notes: HTMLElement; now: HTMLButtonElement; later: HTMLButtonElement } | null = null;
  private upDismissed = '';
  private upReady = false;

  private openUpdatePopup(version: string, notes?: string) {
    if (this.upPop || this.upDismissed === version) return;
    const bg = el('div', 'modal-bg'); const m = el('div', 'modal');
    const title = el('h2', '', {}, 'Update available'); m.appendChild(title);
    const body = el('div', 'body');
    body.style.cssText = 'display:flex;flex-direction:column;gap:10px;min-width:360px;max-width:480px';
    body.innerHTML = `<div style="display:flex;align-items:center;gap:12px"><div style="width:44px;height:44px;border-radius:12px;background:linear-gradient(135deg,var(--accent),var(--accent2));display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:26px;height:26px;stroke:#fff;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg></div><div><div style="color:var(--text);font-size:15px;font-weight:600">PdfStudio ${esc(version)} is available</div><div data-k="msg">Downloading the update…</div></div></div><div data-k="bar" style="height:6px;border-radius:3px;background:var(--line);overflow:hidden"><div data-k="fill" style="height:100%;width:0%;background:var(--accent2);transition:width .3s"></div></div><div data-k="notes" style="background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px 12px;white-space:pre-wrap;max-height:160px;overflow:auto;display:none"></div>`;
    m.appendChild(body);
    const f = el('div', 'footer');
    const later = el('button', 'btn', {}, 'Later') as HTMLButtonElement;
    const now = el('button', 'btn primary', {}, 'Restart now') as HTMLButtonElement; now.disabled = true;
    f.appendChild(later); f.appendChild(now); m.appendChild(f); bg.appendChild(m);
    document.getElementById('modal-root')!.appendChild(bg);
    const close = () => { this.upDismissed = version; bg.remove(); this.upPop = null; document.removeEventListener('keydown', onKey, true); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    later.onclick = close;
    now.onclick = async () => { close(); await this.restartForUpdate(); };
    this.upPop = { bg, title, msg: body.querySelector('[data-k=msg]') as HTMLElement, bar: body.querySelector('[data-k=bar]') as HTMLElement, fill: body.querySelector('[data-k=fill]') as HTMLElement, notes: body.querySelector('[data-k=notes]') as HTMLElement, now, later };
    if (notes) { this.upPop.notes.textContent = "What's new\n" + notes; this.upPop.notes.style.display = ''; }
    if (this.upReady) this.updateReady(version, notes);
  }

  /** An update was found (shown right away, even while it downloads). */
  updateFound(version: string, notes?: string) { this.upReady = false; this.openUpdatePopup(version, notes); }

  updateProgress(percent: number | undefined) {
    if (!this.upPop || this.upReady) return;
    this.upPop.fill.style.width = `${Math.max(2, Math.min(100, percent || 0))}%`;
    this.upPop.msg.textContent = `Downloading the update… ${percent || 0}%`;
  }

  /** The update has finished downloading: offer to restart. */
  updateReady(version: string, notes?: string) {
    this.upReady = true;
    if (!this.upPop) { this.openUpdatePopup(version, notes); return; }
    const p = this.upPop;
    p.title.textContent = 'Update ready to install';
    p.msg.textContent = 'It has been downloaded. Restart now to finish, or choose Later - it installs automatically the next time you close PdfStudio.';
    p.fill.style.width = '100%';
    if (notes && !p.notes.textContent) { p.notes.textContent = "What's new\n" + notes; p.notes.style.display = ''; }
    p.now.disabled = false; p.now.focus();
  }

  // ---- images & signatures ----
  async makeAsset(bytes: Uint8Array, tab = this.active): Promise<{ id: string; w: number; h: number } | null> {
    if (!tab) return null;
    let mime: 'image/png' | 'image/jpeg' = 'image/png';
    let data = bytes;
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    let blob = new Blob([bytes as BlobPart]);
    let bmp: ImageBitmap;
    try { bmp = await createImageBitmap(blob); } catch { toast('Unsupported image file', true); return null; }
    const { width: w, height: h } = bmp;
    try {
      if (isJpg) mime = 'image/jpeg';
      else if (!isPng) {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d')!.drawImage(bmp, 0, 0);
        blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'));
        data = new Uint8Array(await blob.arrayBuffer());
      }
    } finally { bmp.close(); }
    if (this.active !== tab) return null;
    const id = uid('img');
    tab.assets.set(id, { bytes: data, mime, url: URL.createObjectURL(new Blob([data as BlobPart], { type: mime })) });
    return { id, w, h };
  }

  startPlacing(a: { id: string; w: number; h: number }, targetW: number, repeat = false) {
    const t = this.active!;
    const pageW = t.pages[t.currentPage]?.w ?? 600;
    const w = Math.min(targetW, pageW * 0.6);
    this.editor.pending = { asset: a.id, w, h: w * (a.h / a.w), repeat };
    this.editor.setTool('place');
    // phones already say "Tap the page to place it" in the bar; this mouse-and-Esc message sat on top of the buttons (QA Dec 21)
    if (!document.documentElement.classList.contains('mob')) toast('Click on the page to place it (or drag to size it). Esc cancels.');
  }

  async insertImage() {
    if (!this.active) return;
    const f = await api.imageDialog();
    if (!f) return;
    const a = await this.makeAsset(f.bytes);
    if (a) this.startPlacing(a, 260);
  }

  async sign(kind: SigKind = 'signature') {
    if (!this.active) return;
    const url = await getSignature(kind);
    if (!url) return;
    const a = await this.makeAsset(await dataUrlToBytes(url));
    if (a) this.startPlacing(a, kind === 'initials' ? 80 : 170, false);
  }

  signMenu(b: HTMLElement) {
    const r = b.getBoundingClientRect();
    const has = !!this.active;
    showMenu([
      { label: 'Add signature…', icon: 'sign', action: () => this.sign('signature'), disabled: !has },
      { label: 'Add initials…', icon: 'type', action: () => this.sign('initials'), disabled: !has },
      { sep: true },
      { label: 'Send for others to sign…', icon: 'sign', action: () => { void startSend(this); }, disabled: !has },
      { label: 'Signing requests…', icon: 'open', action: () => { void requestsPanel(this); } },
      { label: 'Signing templates…', icon: 'open', action: () => { void templatesPanel(this); } },
      { label: 'E-signature settings…', icon: 'open', action: () => { void settingsPanel(this); } },
    ], r.left, r.bottom + 4);
  }
}

const app = new App();
window.app = app;
app.mobile = new Mobile(app);
app.panels = new Panels(app);
app.findTool = new FindTool(app);
app.askPanel = new AskPanel(app);

// ---- Android wrapper hooks (harmless in a normal browser) ----
let ready = false;
const pendingOpen: { name: string; b64: string }[] = [];
/** The wrapper calls this when a PDF is opened while the app is running. With no arguments (what the app does) the file is fetched from the app. */
w.pdfAndroidOpen = (name?: string, b64?: string) => {
  if (!b64 && typeof appBridge()?.takeOpenedFile === 'function') {
    try { const j = JSON.parse(appBridge().takeOpenedFile() || 'null'); if (j?.b64) { name = j.name; b64 = j.b64; } } catch (e) { console.warn('opened file not read', e); }
  }
  if (!b64) return;
  if (!ready) { pendingOpen.push({ name: name || 'Document.pdf', b64 }); return; }
  void app.openBytes(fromBase64(b64), name || 'Document.pdf', 'device');
};
/** The wrapper calls this when the phone's "Save as" screen finishes: ok + file name, or not ok + "Cancelled" / the problem. */
w.pdfAndroidSaved = (ok: boolean, msg: string) => {
  const p = pendingNativeSave; pendingNativeSave = null;
  if (ok) {
    const name = String(msg || p?.name || 'file');
    if (p) toastAction(`Saved ${name}`, 'Share', () => void shareSaved(p.name, p.bytes));
    else toast(`Saved ${name}`);
    return;
  }
  if (p) { p.tab.dirty = true; app.renderTabs(); app.updateUi(); }   // nothing was written, so it still has unsaved changes
  const m = String(msg || '');
  if (m === 'Cancelled') toast('Not saved');
  else toast(m || 'Could not save', true);
};
/** The wrapper calls this on the Android back button. true = handled here; false = let the app close. */
w.pdfAndroidBack = (): boolean => {
  try { return app.mobile.back(); } catch (e) { console.warn(e); return false; }
};

function bind() {
  hydrateIcons();
  app.mobile.init();
  const actions: Record<string, (b: HTMLElement) => void> = {
    open: () => app.openDialog(),
    newBlank: () => app.newBlank(),
    save: () => app.save(false),
    saveAs: () => app.save(true),
    cloud: () => app.cloudPanel(),
    share: () => app.share(),
    scan: (b) => app.scanMenu(b),
    undo: () => app.undo(false),
    redo: () => app.undo(true),
    zoomIn: () => app.zoomBy(1.2),
    zoomOut: () => app.zoomBy(1 / 1.2),
    zoomFit: () => app.setZoomMode('fitwidth'),
    search: () => app.openSearch(),
    searchClose: () => app.closeSearch(),
    searchNext: () => app.stepSearch(1),
    searchPrev: () => app.stepSearch(-1),
    prevPage: () => app.view?.scrollToPage(Math.max(0, (app.active?.currentPage ?? 0) - 1)),
    nextPage: () => app.view?.scrollToPage(Math.min((app.active?.pages.length ?? 1) - 1, (app.active?.currentPage ?? 0) + 1)),
    image: () => app.insertImage(),
    pasteImage: () => app.editor.pasteImage(),
    embeddedImage: () => editEmbeddedImage(app),
    ocr: () => readScanText(app),
    scanAi: (button) => scanAiMenu(app, button),
    sign: (b) => app.signMenu(b),
    pagesMenu: (b) => app.pagesMenu(b),
    organize: () => app.openOrganize(),
    combine: () => void app.combineFiles(),
    split: () => app.split(),
    print: () => app.printDoc(),
    rotateMenu: (b) => app.rotateMenu(b),
    shrink: () => app.shrinkDoc(),
    password: () => app.passwordScreen(),   // password protection (see protect.ts)
    // panels (comments / attachments) and the find-a-tool box
    comments: () => app.panels.toggle(),
    findTool: () => app.findTool.toggle(),
    askAi: () => app.askPanel.toggle(),
  };
  app.actions = actions;
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const tool = t.closest('[data-tool]') as HTMLElement | null;
    if (tool) {
      const name = tool.dataset.tool as ToolName;
      app.editor.setTool(app.editor.tool === name && name !== 'select' ? 'select' : name);
      return;
    }
    const b = t.closest('[data-action]') as HTMLElement | null;
    if (b && actions[b.dataset.action!]) actions[b.dataset.action!](b);
  });

  setupToolbarFit();
  ($('#zoomSelect') as HTMLSelectElement).onchange = (e) => app.setZoomMode((e.target as HTMLSelectElement).value);
  const pi = $('#pageInput') as HTMLInputElement;
  pi.onchange = () => { const n = Number(pi.value) - 1; if (app.active && n >= 0 && n < app.active.pages.length) app.view!.scrollToPage(n); };
  const si = $('#searchInput') as HTMLInputElement;
  si.oninput = () => { clearTimeout(app.searchTimer); app.searchTimer = window.setTimeout(() => app.runSearch(), 200); };
  si.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); app.stepSearch(e.shiftKey ? -1 : 1); } };
  ($('#searchCase') as HTMLInputElement).onchange = () => app.runSearch();

  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || document.querySelector('.modal-bg, .ft-bg')) return;
    const target = e.target as HTMLElement;
    const inTextEntry = target.isContentEditable || target.matches?.('input:not([type=button],[type=checkbox],[type=radio],[type=range]),textarea');
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (!ctrl) {
      if (e.key === 'Escape' && app.askPanel.isOpen) app.askPanel.close();
      if (e.key === 'Escape' && !$('#searchbar').classList.contains('hidden')) app.closeSearch();
      return;
    }
    if (k === 'k') { e.preventDefault(); app.findTool.toggle(); }
    else if (k === 'o') { e.preventDefault(); app.openDialog(); }
    else if (k === 'n') { e.preventDefault(); app.newBlank(); }
    else if (k === 's') { e.preventDefault(); app.save(e.shiftKey); }
    else if (k === 'f') { e.preventDefault(); app.openSearch(); }
    else if (k === 'p') { e.preventDefault(); app.printDoc(); }
    else if (k === 'r') {   // never reload the window; rotate the current page
      e.preventDefault();
      if (app.active && !inTextEntry && !e.repeat) void app.rotate([app.active.currentPage], e.shiftKey ? -90 : 90);
    }
    else if ((k === 'z' || k === 'y') && !inTextEntry && app.active) {
      e.preventDefault();
      if (!e.repeat) void app.undo(k === 'y' || e.shiftKey);
    }
    else if (app.active && !inTextEntry && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      app.view?.scrollToPage(e.key === 'ArrowUp' ? 0 : app.active.pages.length - 1);
    }
    else if (e.key === '=' || e.key === '+') { e.preventDefault(); app.zoomBy(1.2); }
    else if (e.key === '-') { e.preventDefault(); app.zoomBy(1 / 1.2); }
    else if (e.key === '0') { e.preventDefault(); app.setZoomMode('fitwidth'); }
    else if (k === 'w') { e.preventDefault(); if (app.active) app.closeTab(app.active); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      if (app.tabs.length > 1) { const i = app.tabs.indexOf(app.active!); app.activate(app.tabs[(i + (e.shiftKey ? -1 : 1) + app.tabs.length) % app.tabs.length]); }
    }
  });

  const drop = $('#dropOverlay');
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { depth++; drop.classList.remove('hidden'); } });
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; drop.classList.add('hidden'); } });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', async (e) => {
    depth = 0; drop.classList.add('hidden');
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    // several PDFs / pictures dropped on the empty start screen: offer to combine them
    const dropped = [...e.dataTransfer.files];
    if (!app.active && dropped.length > 1 && dropped.every(isCombinable)) { void app.combineFiles(dropped); return; }
    const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter((p) => /\.pdf$/i.test(p));
    if (paths.length) await app.openPaths(paths);
  });

  // ---- auto-update ----
  const upBtn = $('#stUpdate') as HTMLButtonElement, upTxt = $('#stUpdateText');
  const tbBtn = $('#tbUpdate') as HTMLButtonElement, tbTxt = $('#tbUpdateText'), dot = $('#updDot');
  let upReady = false;
  api.version().then((v) => { $('#stVer').textContent = `v${v}`; $('#stVer').style.marginLeft = '10px'; tbBtn.title = `Check for updates (you have v${v})`; });
  const clickUpdate = () => { if (upReady) app.restartForUpdate(); else api.checkUpdates(); };
  upBtn.onclick = clickUpdate;
  tbBtn.onclick = (e) => { e.stopPropagation(); clickUpdate(); };
  const setBusy = (b: boolean) => tbBtn.classList.toggle('busy', b);
  const onUpdate = (m: { state: string; version?: string; percent?: number; message?: string; notes?: string }) => {
    setBusy(m.state === 'checking' || m.state === 'available' || m.state === 'downloading');
    switch (m.state) {
      case 'checking': upTxt.textContent = 'Checking…'; tbTxt.textContent = 'Checking…'; break;
      case 'available': upTxt.textContent = `Downloading v${m.version}…`; tbTxt.textContent = 'Downloading…'; app.updateFound(`v${m.version}`, m.notes); break;
      case 'downloading': upTxt.textContent = `Downloading update ${m.percent}%`; tbTxt.textContent = `${m.percent}%`; app.updateProgress(m.percent); break;
      case 'none': upTxt.textContent = 'Check for updates'; tbTxt.textContent = 'Updates'; toast('You are on the latest version'); break;
      case 'error': upTxt.textContent = 'Check for updates'; tbTxt.textContent = 'Updates'; toast(`Update check failed: ${m.message}`, true); break;
      case 'ready':
        upReady = true; upTxt.textContent = `Restart to update to v${m.version}`; upBtn.style.color = 'var(--accent2)';
        tbTxt.textContent = 'Restart to update'; tbBtn.classList.add('ready'); dot.classList.remove('hidden');
        tbBtn.title = `Update v${m.version} is ready - click to restart and install`;
        app.updateReady(`v${m.version}`, m.notes);
        break;
    }
  };
  api.onUpdate(onUpdate);
  ((window as any).__dbg ||= {}).fakeUpdate = onUpdate;
  new ResizeObserver(() => app.view?.refit()).observe($('#stage'));
  // Phones: the page thumbnails are a slide-in drawer (button in the toolbar, tap the dark area or a page to close)
  const phone = window.matchMedia(PHONE_QUERY);
  const setDrawer = (open: boolean) => document.body.classList.toggle('side-open', open && phone.matches);
  $('#sideToggle').onclick = () => setDrawer(!document.body.classList.contains('side-open'));
  $('#sideBackdrop').onclick = () => setDrawer(false);
  $('#thumbs').addEventListener('click', () => { if (phone.matches) setTimeout(() => setDrawer(false), 150); });
  phone.addEventListener('change', () => setDrawer(false));
  api.onOpenFiles((f) => app.openPaths(f));
  api.onCloudEvent((e) => {
    if (e.pending !== undefined) $('#stCloud').textContent = e.pending ? `Cloud: ${e.pending} waiting to sync` : '';
    if (e.message) toast(e.message, e.type === 'error');
  });
  api.onCloseRequest(async () => {
    for (const t of [...app.tabs]) { if (t.dirty && !(await app.closeTab(t))) return; }
    api.confirmClose();
  });
}

type AuthSt = Awaited<ReturnType<typeof api.authStatus>>;

function showAccount(st: AuthSt) {
  const el = $('#stLic');
  el.textContent = '';
  if (st.trial) { showTrial(st); return; }
  app.mobile.setTrial(null);
  const who = document.createElement('span');
  who.textContent = `Signed in as ${st.username}` + (st.offline ? ` (offline - reconnect within ${st.daysLeft} day${st.daysLeft === 1 ? '' : 's'})` : '');
  const out = document.createElement('button');
  out.className = 'tb small';
  out.textContent = 'Sign out';
  out.onclick = signOut;
  el.append(who, out);

  const inv = $('#inviteBtn') as HTMLButtonElement;
  inv.classList.toggle('hidden', !!st.offline);
  inv.onclick = () => inviteFriend();
  // Account button, top right
  const btn = $('#acctBtn') as HTMLButtonElement;
  const name = st.username || 'Account';
  app.mobile.setUser(st.username || null);
  btn.classList.remove('hidden');
  btn.title = `Account: ${name}`; btn.classList.remove('trial');
  btn.innerHTML = `<span class="av"></span><span class="nm"></span>`;
  btn.querySelector('.av')!.textContent = name.charAt(0).toUpperCase();
  btn.querySelector('.nm')!.textContent = name;
  btn.onclick = () => {
    const r = btn.getBoundingClientRect();
    const items: MenuItem[] = [{ label: `Signed in as ${name}`, disabled: true }];
    if (st.offline) items.push({ label: `Offline: reconnect within ${st.daysLeft} day${st.daysLeft === 1 ? '' : 's'}`, disabled: true });
    items.push({ sep: true }, { label: 'Invite a friend…', icon: 'invite', action: () => inviteFriend() }, { label: 'My cloud files', icon: 'cloud', action: () => app.cloudPanel() }, { label: 'Switch app', icon: 'apps', action: () => appsMenu() }, { label: 'Sign out', icon: 'logout', action: signOut });
    showMenu(items, r.right - 220, r.bottom + 4);
  };
}

// Free trial (no account, this device only; see web/webapi.ts): the status bar and the account button say how many days are left
// and offer Sign in. Sign in here leaves the trial: the normal sign-in screen opens (unsaved work stays in the open tabs).
function showTrial(st: AuthSt) {
  const left = `Free trial: ${st.daysLeft} day${st.daysLeft === 1 ? '' : 's'} left`;
  const el = $('#stLic');
  const who = document.createElement('span');
  who.textContent = left;
  const inBtn = document.createElement('button');
  inBtn.className = 'tb small';
  inBtn.textContent = 'Sign in';
  inBtn.onclick = () => trialSignIn();
  el.append(who, inBtn);
  $('#inviteBtn').classList.add('hidden');
  app.mobile.setUser(null);
  app.mobile.setTrial({ daysLeft: st.daysLeft || 0, signIn: () => trialSignIn(), join: () => openSiteApp('/signin?signup=1&next=%2Fpdfstudio%2Fapp%2F') });
  const btn = $('#acctBtn') as HTMLButtonElement;
  btn.classList.remove('hidden');
  btn.title = left; btn.classList.add('trial');
  btn.innerHTML = `<span class="av">★</span><span class="nm"></span>`;
  btn.querySelector('.nm')!.textContent = 'Free trial';
  btn.onclick = () => {
    const r = btn.getBoundingClientRect();
    showMenu([
      { label: left, disabled: true },
      { label: 'Cloud files and Send for signature need an account', disabled: true },
      { sep: true },
      { label: 'Sign in…', icon: 'logout', action: () => trialSignIn() },
      { label: 'Create an account', icon: 'invite', action: () => openSiteApp('/signin?signup=1&next=%2Fpdfstudio%2Fapp%2F') },
    ], r.right - 260, r.bottom + 4);
  };
}
function trialSignIn() {
  lockCanTrial = false;
  void promptLogin('');
  const lock = $('#lock');
  if (!$('#lockClose')) {
    const x = document.createElement('button');
    x.id = 'lockClose'; x.type = 'button'; x.className = 'btn'; x.textContent = 'Back to my free trial';
    x.style.marginTop = '8px';
    x.onclick = () => { lock.classList.add('hidden'); x.remove(); prompting = null; };
    lock.querySelector('.lock-card')!.appendChild(x);
  }
}

// The toolbar now wraps onto a second row on a PC (styles.css), so every tool stays visible with its name and nothing is
// folded into "More" (Dec 10, Milan). FOLD_ORDER / the "More" button below are kept only for phones, where the row scrolls.
const FOLD_ORDER = [
  '#tbUpdate', '[data-action="findTool"]', '[data-action="pasteImage"]', '[data-action="ocr"]', '[data-action="scanAi"]',
  '[data-action="embeddedImage"]', '[data-action="shrink"]', '[data-action="comments"]', '[data-action="password"]',
  '[data-action="cloud"]', '[data-tool="date"]', '[data-tool="strike"]', '[data-tool="underline"]', '[data-action="rotateMenu"]',
  '[data-action="pagesMenu"]', '[data-tool="note"]', '[data-tool="shape"]', '[data-action="saveAs"]', '[data-action="organize"]',
  '[data-action="search"]', '[data-tool="field"]', '[data-tool="erase"]', '[data-action="image"]', '[data-action="print"]',
];
function setupToolbarFit() {
  const bar = $('#toolbar') as HTMLElement, more = $('#tbMore') as HTMLButtonElement;
  if (!bar || !more) return;
  let raf = 0;
  const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => fit()); };
  const folded = () => [...bar.querySelectorAll<HTMLElement>('.ovf')];
  // a group whose buttons all moved to "More" loses its divider and padding
  const markGroups = () => bar.querySelectorAll<HTMLElement>('.group').forEach((g) => {
    const kids = ([...g.children] as HTMLElement[]).filter((k) => k.classList.contains('ovf') || getComputedStyle(k).display !== 'none');
    g.classList.toggle('ovfg', kids.length > 0 && kids.every((k) => k.classList.contains('ovf')));
  });
  const fits = () => bar.scrollWidth <= bar.clientWidth + 1;
  bar.addEventListener('scroll', () => { if (bar.scrollLeft && !document.documentElement.classList.contains('mob') && !window.matchMedia(PHONE_QUERY).matches) bar.scrollLeft = 0; });   // never slide sideways
  const fit = () => {
    folded().forEach((e) => e.classList.remove('ovf'));
    bar.querySelectorAll('.ovfg').forEach((g) => g.classList.remove('ovfg'));
    more.classList.add('hidden');
    if (document.documentElement.classList.contains('mob') || window.matchMedia(PHONE_QUERY).matches) return;
    if (fits()) return;
    more.classList.remove('hidden');
    for (const sel of FOLD_ORDER) {
      const e = bar.querySelector<HTMLElement>(sel);
      if (!e || e.classList.contains('hidden') || getComputedStyle(e).display === 'none') continue;
      e.classList.add('ovf'); markGroups();
      if (fits()) break;
    }
    syncMore();
  };
  const syncMore = () => more.classList.toggle('has-active', folded().some((e) => e.classList.contains('active')));
  // re-check when a button appears / disappears or changes (but not for the changes fit() itself makes)
  const own = /\b(ovf|ovfg|has-active)\b/g;
  const strip = (v: string | null) => (v || '').replace(own, '').replace(/\s+/g, ' ').trim();
  new MutationObserver((recs) => {
    syncMore();
    if (recs.some((r) => r.type === 'childList' || (r.target !== more && strip(r.oldValue) !== strip((r.target as HTMLElement).getAttribute('class'))))) later();
  }).observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  more.onclick = (ev) => {
    ev.stopPropagation();
    const r = more.getBoundingClientRect();
    const items = folded().map((e) => ({
      label: ((e.querySelector('span')?.textContent || e.getAttribute('aria-label') || e.title || '').trim() || e.title) + (e.classList.contains('active') ? '  ✓' : ''),
      icon: e.querySelector('i')?.getAttribute('data-icon') || undefined,
      action: () => {
        // tools that open their own menu place it at the button: put the hidden button where "More" is first
        e.style.left = `${r.left}px`; e.style.top = `${r.top}px`; e.style.width = `${r.width}px`; e.style.height = `${r.height}px`;
        e.click();
        setTimeout(() => { e.style.left = e.style.top = e.style.width = e.style.height = ''; }, 0);
      },
    }));
    showMenu(items, Math.max(8, r.right - 230), r.bottom + 4);
  };
  const ro = new ResizeObserver(() => later());
  ro.observe($('#topbar') as HTMLElement); ro.observe(bar);   // the toolbar's own space shrinks when Invite / the account appear
  window.addEventListener('resize', later);
  void (document as any).fonts?.ready?.then(later);
  later();
}

// "Invite a friend" (Dec 8, asked for by Milan): the friend gets an email from this person (their name, replies go to them)
// with a link to make a free account and the links to use / download PdfStudio. Signing up with that link is ready right away.
async function inviteFriend(email = '', note = '', error = '') {
  const form = el('div', 'friend-form');
  form.innerHTML = `<p style="margin:0">Your friend gets an email <b>from you</b> with a link to make a free account and to use or download PdfStudio. Replies come to your email.</p>
    <label for="frEmail">Friend's email</label><input id="frEmail" type="email" autocomplete="off" placeholder="friend@example.com" value="${esc(email)}">
    <label for="frNote">A short note (optional)</label><textarea id="frNote" maxlength="500" placeholder="Try this, it's what I use for my PDFs.">${esc(note)}</textarea>
    <div class="err" role="alert">${esc(error)}</div><div class="sent"></div>`;
  api.esign('GET', 'friends').then((d: any) => {
    const list = (d && d.invites) || [];
    if (!list.length) return;
    const words: Record<string, string> = { waiting: 'invited', joined: 'joined ✓', expired: 'link expired', cancelled: 'replaced' };
    const box = form.querySelector('.sent') as HTMLElement;
    box.innerHTML = '<b>Invites you sent</b>' + list.map((i: any) => `<div><span>${esc(i.email)}</span><span>${esc(words[i.status] || i.status)}</span></div>`).join('');
  }).catch(() => { /* the list is only a nicety */ });
  const r = await modal('Invite a friend to PdfStudio', form, [{ label: 'Cancel', value: 'cancel' }, { label: 'Send invite', kind: 'primary', value: 'send' }]);
  if (r !== 'send') return;
  const em = (form.querySelector('#frEmail') as HTMLInputElement).value.trim(), nt = (form.querySelector('#frNote') as HTMLTextAreaElement).value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(em)) return inviteFriend(em, nt, 'Type your friend\'s full email address.');
  try {
    await api.esign('POST', 'friends/invite', { email: em, note: nt });
    toast(`Invite sent to ${em}`);
  } catch (e: any) {
    return inviteFriend(em, nt, (e && e.message) || 'The invite could not be sent.');
  }
}

// Same list as the Apps button on the other trivedipos.com apps (worker/apps-switcher.txt).
const SITE = 'https://trivedipos.com';
const SITE_APPS: { name: string; path: string; icon?: string; current?: boolean }[] = [
  { name: 'Home: all apps', path: '/', icon: 'home' },
  { name: 'Ledger Desk (accounting)', path: '/books/' },
  { name: 'Hotel Desk (front desk)', path: '/hotel/' },
  { name: 'Store POS (back office)', path: '/pos/' },
  { name: 'PdfStudio (you are here)', path: '/pdfstudio/', current: true },
];
function openSiteApp(path: string) {
  if (location.protocol.startsWith('http')) location.href = path;   // web: same tab, so the browser Back button works
  else window.open(SITE + path);                                    // desktop app: opens in the default browser
}
function appsMenu() {
  const b = $('#appsBtn').getBoundingClientRect();
  showMenu(SITE_APPS.map((a) => ({ label: a.name, icon: a.icon, disabled: a.current, action: () => openSiteApp(a.path) })), b.left, b.bottom + 4);
}
$('#appsBtn').onclick = appsMenu;

async function signOut() {
  if (app.tabs.some((t) => t.dirty) && !confirm('You have unsaved changes. Sign out anyway?')) return;
  await api.logout();
}

let prompting: Promise<void> | null = null;
let lockCanTrial = false;   // set from the last auth status: true when this device can still start the 7-day free trial
function promptLogin(message?: string): Promise<void> {
  if (prompting) return prompting;
  prompting = new Promise<void>((resolve) => {
    const lock = $('#lock');
    const forgot = $('#lockForgot') as HTMLAnchorElement;
    forgot.onclick = (e) => {
      e.preventDefault();
      openSiteApp(forgot.pathname + forgot.search);
    };
    const signup = $('#lockSignup') as HTMLAnchorElement;
    signup.onclick = (e) => { e.preventDefault(); openSiteApp(signup.pathname + signup.search); };
    // free trial (web, iPhone/iPad, Android): offered until it has been used up on this device
    const trialBox = $('#lockTrial');
    trialBox.classList.toggle('hidden', !lockCanTrial);
    ($('#lockTrialGo') as HTMLButtonElement).onclick = async () => {
      const r = await api.trialStart();
      if (!r) return;
      if (r.signedIn) { lock.classList.add('hidden'); showAccount(r); prompting = null; resolve(); return; }
      err.textContent = r.error || 'The free trial could not start.';
      trialBox.classList.add('hidden');
    };
    const form = $('#lockForm') as HTMLFormElement;
    const err = $('#lockErr'), go = $('#lockGo') as HTMLButtonElement;
    const user = $('#lockUser') as HTMLInputElement, pass = $('#lockPass') as HTMLInputElement;
    lock.classList.remove('hidden');
    err.textContent = message || '';
    pass.value = '';
    const code = $('#lockCode') as HTMLInputElement, pwRows = $('#lockPwRows'), codeRows = $('#lockCodeRows');
    const sub = $('#lockSub');
    let ticket: string | null = null;
    const reset2fa = () => { ticket = null; pwRows.classList.remove('hidden'); codeRows.classList.add('hidden'); code.value = ''; sub.textContent = 'Use your Ledger Desk username and password.'; };
    reset2fa();
    $('#lockResend').onclick = async () => {
      if (!ticket) return;
      const r = await api.login2faEmail(ticket);
      err.textContent = r.ok ? `We emailed a new code to ${r.to || 'you'}.` : r.error || 'Could not send a code.';
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!ticket && (!user.value.trim() || !pass.value)) { err.textContent = 'Enter your username and password.'; return; }
      if (ticket && !code.value.trim()) { err.textContent = 'Enter the 6-digit code.'; return; }
      err.textContent = '';
      go.disabled = true;
      const r = ticket ? await api.login2fa(ticket, code.value) : await api.login(user.value, pass.value);
      go.disabled = false;
      if (r.signedIn) {
        $('#lockClose')?.remove();
        pass.value = '';
        reset2fa();
        lock.classList.add('hidden');
        showAccount(r);
        prompting = null;
        resolve();
      } else if (r.need2fa && r.ticket) {
        ticket = r.ticket;
        pwRows.classList.add('hidden'); codeRows.classList.remove('hidden');
        $('#lockResend').classList.toggle('hidden', !r.canEmail);
        sub.textContent = r.need2fa === 'email' ? `We emailed a 6-digit code to ${r.to || 'you'}.` : r.need2fa === 'app' ? 'Open your authenticator app and type the 6-digit code for Trivedi (older set-ups show it as Ledger Desk).' : 'Two-step sign-in is required. Set it up in Ledger Desk first, then sign in here.';
        code.focus();
      } else {
        err.textContent = r.error || 'Sign-in failed.';
        if (ticket && /Sign in again|Too many/.test(r.error || '')) reset2fa();
      }
    };
    (user.value ? pass : user).focus();
  });
  return prompting;
}

async function ensureSignedIn(): Promise<void> {
  const st = await api.authStatus();
  if (st.signedIn) { showAccount(st); return; }
  lockCanTrial = !!st.canTrial;
  await promptLogin(st.error);
}
async function main() {
  bind();
  await ensureSignedIn();
  api.onAuthChanged((s) => {
    if (s.signedIn) { showAccount(s); return; }
    app.editor.clearImageClipboard();
    $('#stLic').textContent = '';
    $('#acctBtn').classList.add('hidden');
    $('#inviteBtn').classList.add('hidden');
    app.mobile.setUser(null);
    lockCanTrial = !!s.canTrial;
    $('#lockClose')?.remove();
    app.mobile.setTrial(null);
    promptLogin(s.error || (s.canTrial ? '' : 'You have been signed out. Sign in to continue.'));
  });
  app.renderTabs();
  app.updateUi();
  app.syncToolbar();
  app.editor.buildOptions();
  app.refreshRecent();
  const files = await api.initFiles();
  if (files.length) await app.openPaths(files);
  // Android: a PDF that was opened from another app ("Open with PdfStudio") before we were ready
  try {
    const s = appBridge()?.takeOpenedFile?.();
    if (s) { const j = JSON.parse(s); if (j?.b64) await app.openBytes(fromBase64(j.b64), j.name || 'Document.pdf', 'device'); }
  } catch (e) { console.warn('opened file not read', e); }
  ready = true;
  for (const f of pendingOpen.splice(0)) await app.openBytes(fromBase64(f.b64), f.name, 'device');
}
main();

(window as any).__dbg = Object.assign((window as any).__dbg || {}, { buildPdf });
