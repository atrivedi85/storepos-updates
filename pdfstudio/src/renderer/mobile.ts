// Phone layout: the home screen is your documents with one big Scan button; an open document has a slim top bar
// (back, name, share, more) and a bottom tool bar whose buttons open bottom sheets. Used on narrow screens (<= 820px)
// and always inside the Android / iPhone apps. The desktop layout never sees any of this (everything is behind html.mob).
import type { App } from './app';
import type { DocTab } from './doc';
import type { ToolName } from './types';
import { $, baseName, closeMenu, download, el, esc, modal, prompt, showMenu, toast, toastAction, type MenuItem } from './util';
import { icon } from './icons';
import { appBridge, appLock, isAndroid, shareBytes } from './native';
import { getBytes, fmtSize, fmtWhen, listRecents, putRecent, recordRecent, removeRecent, type RecentEntry } from './recents';
import { openScanner, scannerBack, scannerOpen } from './scan';
import { appendPdfs, buildPdf } from './pdfops';
import { finalizeForSave, unlockForAppend } from './protect';
import { esignPhoneBack } from './esign-phone';
import { startSend, requestsPanel, templatesPanel, settingsPanel } from './esign';
import { editEmbeddedImage, readScanText } from './pdf-editing';
import { scanAiMenu } from './scan-ai';
import { renderPagesForPrint } from './print';
import { PDFDocument } from 'pdf-lib';
import { closeSheet, openSheet, sheetOpen } from './sheet';
import {
  DOC_SHEETS, HOME_TOOLS, SORT_LABEL, isInApp, listDocs, metaLine, pdfName, uniqueName,
  type Filter, type SortBy, PHONE_QUERY,
} from './mobile-logic';

type View = 'home' | 'files' | 'tools';

const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const ssGet = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ssSet = (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* private window */ } };

/** The Trivedi all-in-one app says so with ?inapp=1, "TrivediApp" in its user agent, or window.trivediApp. */
export function detectInApp(): boolean {
  const yes = isInApp({ search: location.search, userAgent: navigator.userAgent, hasTrivediApp: !!(window as any).trivediApp, remembered: ssGet('pdfstudio.inapp') === '1' });
  if (yes) ssSet('pdfstudio.inapp', '1');   // a sign-in round trip can drop ?inapp=1
  return yes;
}

const EMPTY_ART = `<svg class="mh-art" viewBox="0 0 160 140" aria-hidden="true">
  <rect x="46" y="18" width="68" height="92" rx="8" fill="#f4f5fa" transform="rotate(-4 80 64)"/>
  <path d="M60 42h36M58 56h44M59 70h40M61 84h24" stroke="#c3c7d6" stroke-width="5" stroke-linecap="round" transform="rotate(-4 80 64)"/>
  <path d="M26 34V18a8 8 0 0 1 8-8h16M134 34V18a8 8 0 0 0-8-8h-16M26 98v16a8 8 0 0 0 8 8h16M134 98v16a8 8 0 0 1-8 8h-16" stroke="#7c5cff" stroke-width="5" fill="none" stroke-linecap="round"/>
</svg>`;

export class Mobile {
  mob = false;
  inApp = false;
  view: View = 'home';
  tab: Filter = 'recent';
  sort: SortBy = (lsGet('pdfstudio.sort') as SortBy) || 'new';
  grid = lsGet('pdfstudio.grid') === '1';
  home = true;                    // the home screen is showing (no document in front)
  query = '';
  searching = false;
  user: string | null = null;
  private keys = new WeakMap<DocTab, string>();
  private root!: HTMLElement;
  private listBox!: HTMLElement;
  private mq = window.matchMedia(PHONE_QUERY);

  constructor(private app: App) {}

  init() {
    this.inApp = detectInApp();
    document.documentElement.classList.toggle('inapp', this.inApp);
    this.root = el('div', 'hidden');
    this.root.id = 'mhome';
    document.body.appendChild(this.root);
    this.buildDocChrome();
    this.mq.addEventListener('change', () => this.refreshMode());
    $('#mobBack').onclick = () => void this.backFromDoc();
    this.refreshMode();
  }

  // ---------- phone mode on/off ----------
  refreshMode() {
    this.mob = isAndroid() || this.mq.matches;
    document.documentElement.classList.toggle('mob', this.mob);
    this.root.classList.toggle('hidden', !this.mob);
    closeSheet();
    if (!this.mob) { document.body.classList.remove('mhome', 'mtool', 'midle', 'msign'); this.redrawSignPanel(); return; }
    this.home = !this.app.active;
    this.sync();
    this.render();
    this.redrawSignPanel();
    this.syncDoc();
  }

  /** Turning the phone can switch between the two layouts while boxes are being placed. */
  private redrawSignPanel() { if (this.app.editor?.tool === 'signfield') this.app.editor.buildOptions(); }

  private sync() {
    document.body.classList.toggle('mhome', this.mob && this.home);
    this.root.classList.toggle('on', this.mob && this.home);
  }

  setUser(name: string | null) { this.user = name; }
  // Free trial (no account): a strip on the home screen with the days left and Sign in / Create an account (set from app.ts showTrial)
  trial: { daysLeft: number; signIn: () => void; join: () => void } | null = null;
  setTrial(t: { daysLeft: number; signIn: () => void; join: () => void } | null) { this.trial = t; if (this.mob) this.render(); }

  /** Called whenever a document comes to the front (tab) or none is left. */
  onActivate(tab: DocTab | null) {
    if (!this.mob) return;
    closeSheet();
    this.home = !tab;
    // a tool left on (Highlight, Edit text...) does not follow the person to the next document
    if (!tab && this.app.editor.tool !== 'select') this.app.editor.setTool('select');
    this.sync();
    if (this.home) this.render();
    this.syncDoc();
  }
  showHome(view: View = 'home') {
    this.home = true; this.view = view;
    document.body.classList.remove('side-open');
    this.sync(); this.render();
    if (view === 'tools') this.openTools();
  }
  async backFromDoc() {
    const t = this.app.active;
    if (t && !(await this.app.closeTab(t))) return;
    this.showHome();
  }

  // ---------- recents bookkeeping ----------
  keyFor(path: string | null, name: string) {
    const m = path?.match(/^cloud:\/\/([a-f0-9]+)\//);
    return m ? `cloud:${m[1]}` : `local:${name.toLowerCase()}`;
  }
  keyOfTab(t: DocTab) { return this.keys.get(t) || this.keyFor(t.path, t.name); }

  /** Remember a document (with its bytes) so it can be reopened from Recent, even offline. */
  async record(tab: DocTab, bytes: Uint8Array, source?: RecentEntry['source']) {
    if (!this.mob) return;
    try {
      const key = this.keyFor(tab.path, tab.name);
      this.keys.set(tab, key);
      const old = (await listRecents()).find((e) => e.key === key);
      const src = source || (tab.path?.startsWith('cloud://') ? 'cloud' : old?.source || 'device');
      const meta = await recordRecent({ key, name: tab.name, source: src, path: tab.path?.startsWith('cloud://') ? tab.path : undefined }, bytes);
      meta.pages = tab.pages.length;
      const thumb = await this.thumbOf(tab).catch(() => '');
      if (thumb) meta.thumb = thumb;
      await putRecent(meta);
      if (this.home) void this.renderList();
    } catch (e) { console.warn('recent files not saved', e); }
  }

  private async thumbOf(tab: DocTab): Promise<string> {
    const page = await tab.getPage(0);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 280 / base.width });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.floor(vp.width)); c.height = Math.max(1, Math.floor(vp.height));
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: c, canvasContext: g, viewport: vp } as any).promise;
    return c.toDataURL('image/jpeg', 0.7);
  }

  async openEntry(e: RecentEntry) {
    const open = this.app.tabs.find((t) => this.keyOfTab(t) === e.key);
    if (open) { await this.app.activate(open); return; }
    let bytes: Uint8Array | null = null, path: string | null = null;
    if (e.source === 'cloud' && e.path) { try { bytes = await this.app.api.readFile(e.path); path = e.path; } catch { /* offline: use the saved copy */ } }
    if (!bytes) bytes = await getBytes(e.id);
    if (!bytes || !bytes.length) { toast('That file is no longer stored on this phone. Open it again.', true); await removeRecent(e.id); void this.renderList(); return; }
    await this.app.openBytes(bytes, e.name, e.source, path);
  }

  // ---------- doing things ----------
  private async pickAnd(after?: () => void | Promise<void>) {
    const paths = await this.app.api.openDialog(false);
    if (!paths.length) return;
    await this.app.openPaths(paths);
    if (after && this.app.active) await after();
  }
  private scan(mode: 'scan' | 'photos') {
    openScanner(mode, {
      finish: async (bytes, name, opts) => {
        const taken = (await listRecents()).map((e) => e.name);
        await this.app.openBytes(bytes, uniqueName(name, taken), 'scan');
        const t = this.app.active;
        // text recognition runs on the phone itself (the same reader as "Make searchable"), no AI PC needed
        if (opts?.searchable && t) await readScanText(this.app, t.pages.map((_, i) => i));
        // say it is kept, with Share right there
        if (t && this.mob && this.app.active === t) toastAction(`Saved ${t.name} on this phone`, 'Share', () => void this.app.share());
      },
    });
  }
  private async merge() {
    const paths = await this.app.api.openDialog(true);
    if (!paths.length) return;
    if (paths.length < 2) { toast('Choose two or more PDFs to merge', true); return; }
    try {
      const files: Uint8Array[] = [];
      for (const p of paths) { const f = await unlockForAppend(await this.app.api.readFile(p), baseName(p)); if (f) files.push(f); }   // protected files ask for their password
      if (files.length < 2) { toast('Two or more PDFs are needed to merge', true); return; }
      const doc = await PDFDocument.create();
      await appendPdfs(doc, files);
      const d = new Date(), pad = (n: number) => String(n).padStart(2, '0');
      await this.app.openBytes(await doc.save(), `Merged ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}.pdf`, 'new');
      toast(`Merged ${paths.length} PDFs`);
    } catch (e: any) { toast(`Could not merge: ${e?.message || e}`, true); }
  }

  runTool(id: string) {
    const app = this.app;
    switch (id) {
      case 'scan': return this.scan('scan');
      case 'create': return this.scan('photos');
      case 'open': return void this.pickAnd();
      case 'blank': return void app.newBlank();
      case 'merge': return void app.combineFiles();
      case 'cloud': return void app.cloudPanel();
      case 'sign': return void this.pickAnd(() => this.openDocSheet('sign'));
      case 'edit': return void this.pickAnd(() => app.editor.setTool('edittext'));
      case 'highlight': case 'draw': case 'textbox': case 'date': case 'erase': case 'snip': return void this.pickAnd(() => app.editor.setTool(id as ToolName));
      case 'image': return void this.pickAnd(() => app.insertImage());
      case 'send': return void this.pickAnd(() => app.sendForSignature());
      case 'password': return void this.pickAnd(() => app.passwordScreen());
      case 'organize': return void this.pickAnd(() => app.openOrganize());
    }
  }

  /** The "All tools" sheet of the home screen. */
  openTools() {
    const foot = el('div', 'msheet-foot');
    const find = el('button', 'mh-find', { type: 'button', 'data-id': 'findTool' }, `${icon('finder')}<span>Find a tool</span>`);
    find.onclick = () => { closeSheet(); this.app.findTool.open(); };
    foot.append(find);
    const invite = $('#inviteBtn');
    if (invite && !invite.classList.contains('hidden')) {
      const b = el('button', 'mh-invite', { type: 'button', 'data-id': 'invite' }, `${icon('invite')}<span>Invite a friend</span>`);
      b.onclick = () => { closeSheet(); invite.click(); };
      foot.append(b);
    }
    const set = this.settingsBox(); if (set) foot.append(set);
    openSheet({ title: 'All tools', groups: HOME_TOOLS, onPick: (id) => this.runTool(id), foot });
  }

  // ---------- drawing the home screen ----------
  render() {
    if (!this.mob) return;
    const r = this.root;
    r.replaceChildren();
    const scroll = el('div', 'mh-body');
    const head = el('div', 'mh-head');
    head.append(el('h1', 'mh-title', {}, 'Documents'));
    const search = el('button', 'mh-ico', { type: 'button', id: 'mhSearch', 'aria-label': 'Search your files', 'aria-pressed': String(this.searching) }, icon('search'));
    search.onclick = () => { this.searching = !this.searching; if (!this.searching) this.query = ''; this.render(); if (this.searching) (this.root.querySelector('.mh-q input') as HTMLInputElement | null)?.focus(); };
    const tools = el('button', 'mh-ico', { type: 'button', id: 'mhTools', 'aria-label': 'All tools' }, icon('tools'));
    tools.onclick = () => this.openTools();
    head.append(search, tools);
    scroll.append(head);
    if (this.trial) {
      const t = this.trial, d = t.daysLeft;
      const bar = el('div', 'mh-trial', {}, `<span><b>Free trial: ${d} day${d === 1 ? '' : 's'} left.</b> Cloud files and Send for signature need an account.</span>`);
      const a = el('button', 'btn', {}, 'Sign in'), j = el('button', 'btn', {}, 'Create an account');
      a.onclick = () => t.signIn(); j.onclick = () => t.join();
      const row = el('div', 'mh-trial-btns'); row.append(a, j); bar.append(row);
      scroll.append(bar);
    }
    if (this.searching) scroll.append(this.searchRow());
    scroll.tabIndex = 0; scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', 'Your documents');   // reachable with a keyboard
    scroll.append(this.filterRow(), this.listBox = el('div', 'mh-list' + (this.grid ? ' grid' : '')));
    r.append(scroll);

    const bar = el('div', 'mh-actions');
    for (const [id, label, ic] of [['open', 'Open a PDF', 'open'], ['scan', 'Scan', 'camera'], ['create', 'From photos', 'photos']]) {
      const b = el('button', id === 'scan' ? 'mh-scan' : 'mh-side', { type: 'button', 'data-id': id }, `${icon(ic)}<span>${label}</span>`);
      b.onclick = () => this.runTool(id);
      bar.append(b);
    }
    r.append(bar);
    void this.renderList();
  }

  private searchRow() {
    const row = el('div', 'mh-q', {}, `${icon('search')}<input type="search" placeholder="Search your files" value="${esc(this.query)}" aria-label="Search your files"><button type="button" aria-label="Close search">${icon('close')}</button>`);
    const inp = row.querySelector('input')!;
    inp.oninput = () => { this.query = inp.value; void this.renderList(); };
    row.querySelector('button')!.onclick = () => { this.query = ''; this.searching = false; this.render(); };
    return row;
  }

  private filterRow() {
    const line = el('div', 'mh-filter');
    const tabs: [Filter, string][] = [['recent', 'Recent'], ['starred', 'Starred'], ['device', 'On phone'], ['cloud', 'Cloud']];
    const row = el('div', 'mh-tabs', { role: 'tablist' });
    for (const [id, label] of tabs) {
      const b = el('button', this.tab === id ? 'on' : '', { type: 'button', role: 'tab', 'data-tab': id, 'aria-selected': String(this.tab === id) }, label);
      b.onclick = () => { this.tab = id; row.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); }); void this.renderList(); };
      row.append(b);
    }
    line.append(row);
    return line;
  }

  private sortRow() {
    const row = el('div', 'mh-sortrow');
    const sort = el('button', 'mh-sort', { type: 'button', 'aria-label': `Sort: ${SORT_LABEL[this.sort]}` }, `<span>${SORT_LABEL[this.sort]}</span>${icon('down')}`);
    sort.onclick = () => openSheet({
      title: 'Sort by', layout: 'list', active: this.sort, onPick: (id) => { this.sort = id as SortBy; lsSet('pdfstudio.sort', id); void this.renderList(); },
      groups: [{ label: '', items: [{ id: 'new', label: SORT_LABEL.new, icon: 'calendar' }, { id: 'name', label: SORT_LABEL.name, icon: 'type' }, { id: 'size', label: SORT_LABEL.size, icon: 'files' }] }],
    });
    const view = el('button', 'mh-ico mh-view', { type: 'button', 'aria-label': this.grid ? 'Show as a list' : 'Show as a grid', 'aria-pressed': String(this.grid) }, icon(this.grid ? 'files' : 'apps'));
    view.innerHTML = this.grid ? '<svg viewBox="0 0 24 24"><path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/></svg>';
    view.onclick = () => { this.grid = !this.grid; lsSet('pdfstudio.grid', this.grid ? '1' : '0'); this.listBox.classList.toggle('grid', this.grid); void this.renderList(); };
    row.append(sort, view);
    return row;
  }

  /** Android app only: the app-lock switch (fingerprint / face / phone PIN). Hidden in the all-in-one app (it has its own). */
  private settingsBox(): HTMLElement | null {
    const st = appLock.status();
    if (!st || st === 'unavailable' || this.inApp) return null;
    const box = el('div', 'mh-settings');
    const row = el('div', 'mh-set', { 'data-set': 'applock' });
    const txt = el('div', 'tx', {}, `<b>App lock</b><small>${st === 'ok'
      ? 'Ask for your fingerprint, face or phone PIN when PdfStudio is opened.'
      : 'Set up a screen lock or fingerprint in your phone settings first.'}</small>`);
    row.append(txt);
    if (st === 'ok') {
      const on = appLock.enabled();
      const sw = el('button', 'mh-switch' + (on ? ' on' : ''), { type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': 'App lock' }, '<i></i>');
      sw.onclick = () => {
        appLock.set(!appLock.enabled());
        const now = appLock.enabled();
        sw.classList.toggle('on', now); sw.setAttribute('aria-checked', String(now));
        toast(now ? 'App lock is on' : 'App lock is off');
      };
      row.append(sw);
    }
    box.append(row);
    return box;
  }

  private listSeq = 0;
  private drawn = false;   // skeletons only for the first load, so a refresh never flashes
  async renderList() {
    const box = this.listBox;
    if (!box || !box.isConnected) return;
    const mine = ++this.listSeq;
    if (this.tab === 'cloud') { await this.renderCloud(box, this.query.trim().toLowerCase(), mine); return; }
    if (!this.drawn && !box.childElementCount) box.append(this.skeleton(3));
    const all = await listRecents();
    if (mine !== this.listSeq) return;
    this.drawn = true;
    const rows = listDocs(all, this.tab, this.query, this.sort);
    box.replaceChildren();
    if (this.tab === 'device') {
      const b = el('button', 'btn mh-choose', { type: 'button' }, `${icon('open')}<span>Choose a PDF from this phone</span>`);
      b.onclick = () => void this.pickAnd();
      box.append(b);
    }
    if (!rows.length) {
      if (!all.length && this.tab === 'recent' && !this.query.trim()) {
        const empty = el('div', 'mh-empty first', {}, `${EMPTY_ART}<h2>Scan your first document</h2><p>Tap Scan and point your camera at a page. PdfStudio finds the edges, cleans it up and makes a PDF.</p>`);
        box.append(empty);
        return;
      }
      const msg = this.query.trim() ? 'No files match your search.'
        : this.tab === 'starred' ? 'Nothing starred yet. Tap the three dots next to a file, then Star.'
        : 'Files you open from this phone will show up here.';
      box.append(el('div', 'mh-empty', {}, esc(msg)));
      return;
    }
    box.append(this.sortRow());
    const items = el('div', 'mh-items');
    for (const e of rows) items.append(this.row(e));
    box.append(items);
    if (this.tab === 'recent' && !this.query) box.append(el('p', 'mh-note', {}, 'This phone keeps your last 20 documents, plus starred ones. Download or save to cloud files what you need to keep.'));
  }

  private skeleton(n: number) {
    return el('div', 'mh-skel', { 'aria-hidden': 'true' }, '<div><i></i><span><b></b><em></em></span></div>'.repeat(n));
  }

  private docRow(name: string, meta: string, thumb: string | undefined, starred: boolean, onOpen: () => void, onMore: ((b: HTMLElement) => void) | null) {
    const r = el('div', 'mh-row', { 'data-name': name });
    const main = el('button', 'mh-main', { type: 'button' });
    main.append(
      el('span', 'th', {}, thumb ? `<img alt="" src="${thumb}">` : icon('pages')),
      el('span', 'inf', {}, `<b>${esc(name)}</b><small>${starred ? `<span class="st" role="img" aria-label="Starred">${icon('star')}</span>` : ''}${esc(meta)}</small>`),
    );
    main.onclick = onOpen;
    r.append(main);
    if (onMore) {
      const more = el('button', 'more', { type: 'button', 'aria-label': `More for ${name}` }, icon('more'));
      more.onclick = (ev) => { ev.stopPropagation(); onMore(more); };
      r.append(more);
    }
    return r;
  }

  private row(e: RecentEntry) {
    return this.docRow(e.name, metaLine(fmtWhen(e.time), e.pages, fmtSize(e.size)), e.thumb, e.starred, () => void this.openEntry(e), (b) => this.entryMenu(e, b));
  }

  private entryMenu(e: RecentEntry, anchor: HTMLElement) {
    const b = anchor.getBoundingClientRect();
    const then = async (f: () => void) => { await this.openEntry(e); if (this.app.active) f(); };
    const items: MenuItem[] = [
      { label: 'Open', icon: 'open', action: () => void this.openEntry(e) },
      { label: e.starred ? 'Unstar' : 'Star', icon: 'star', action: async () => { await putRecent({ ...e, starred: !e.starred }); void this.renderList(); } },
      { label: 'Share', icon: 'share', action: () => void this.shareEntry(e) },
      { label: 'Download', icon: 'extract', action: () => void this.downloadEntry(e) },
      { label: 'Print', icon: 'print', action: () => void then(() => this.app.printDoc()) },
      { label: 'Send for signature', icon: 'sign', action: () => void then(() => void this.app.sendForSignature()) },
      { label: 'Rename', icon: 'rename', action: () => void this.renameEntry(e) },
      { sep: true },
      { label: 'Delete', icon: 'trash', action: () => void this.deleteEntry(e) },
    ];
    showMenu(items, b.right - 210, b.bottom + 2);
  }

  async shareEntry(e: RecentEntry) {
    const bytes = await getBytes(e.id);
    if (!bytes) { toast('That file is no longer stored on this phone.', true); return; }
    const r = await shareBytes(e.name, bytes);
    if (r === 'downloaded') toast(`Saved ${e.name} to your downloads`);
  }
  private async downloadEntry(e: RecentEntry) {
    const bytes = await getBytes(e.id);
    if (!bytes) { toast('That file is no longer stored on this phone.', true); return; }
    download(bytes, e.name);
    if (!appBridge()) toast(`Downloaded ${e.name}`);
  }

  private async renameEntry(e: RecentEntry) {
    const n = await prompt('Rename file', 'Name', e.name.replace(/\.pdf$/i, ''));
    const name = n ? pdfName(n) : '';
    if (!name) return;
    let path = e.path;
    const cid = e.path?.match(/^cloud:\/\/([a-f0-9]+)\//)?.[1];
    if (cid) { try { await this.app.api.cloudRename(cid, name); path = `cloud://${cid}/${name}`; } catch (x: any) { toast(String(x?.message || x), true); return; } }
    await putRecent({ ...e, name, path, key: cid ? e.key : this.keyFor(null, name) });
    void this.renderList();
  }

  /** Delete with a confirm. A cloud file is deleted from the cloud; anything else only from this app's own list. */
  private async confirmDelete(name: string, cloudId: string | undefined) {
    const r = await modal('Delete this document?', cloudId
      ? `<b>${esc(name)}</b> will be deleted from your cloud files. This cannot be undone.`
      : `<b>${esc(name)}</b> will be removed from PdfStudio on this phone. Copies you downloaded or shared stay where they are.`,
      [{ label: 'Cancel', value: 'cancel' }, { label: 'Delete', kind: 'danger', value: 'delete' }]);
    if (r !== 'delete') return false;
    if (cloudId) { try { await this.app.api.cloudDelete(cloudId); } catch (x: any) { toast(String(x?.message || x), true); return false; } }
    return true;
  }
  private async deleteEntry(e: RecentEntry) {
    if (!(await this.confirmDelete(e.name, e.path?.match(/^cloud:\/\/([a-f0-9]+)\//)?.[1]))) return;
    await removeRecent(e.id);
    toast('Deleted');
    void this.renderList();
  }

  private async renderCloud(box: HTMLElement, q: string, mine: number) {
    box.replaceChildren(this.skeleton(3));
    let l: Awaited<ReturnType<App['api']['cloudList']>>;
    try { l = await this.app.api.cloudList(); }
    catch (x: any) { if (mine === this.listSeq) box.replaceChildren(el('div', 'mh-empty', {}, esc(`Could not load your files: ${String(x?.message || x)}`))); return; }
    const recents = new Map((await listRecents()).map((e) => [e.key, e]));
    if (mine !== this.listSeq) return;
    box.replaceChildren();
    const all = el('button', 'btn mh-choose', { type: 'button' }, `${icon('cloud')}<span>Manage cloud files</span>`);
    all.onclick = () => void this.app.cloudPanel();
    box.append(all);
    if (l.offline) box.append(el('div', 'mh-empty', {}, 'You are offline. Connect to see your cloud files.'));
    const files = (l.files || []).filter((f) => !q || f.name.toLowerCase().includes(q));
    if (!files.length && !l.offline) box.append(el('div', 'mh-empty', {}, q ? 'No files match your search.' : 'No cloud files yet. Open a PDF, then More, then Save to cloud files.'));
    const items = el('div', 'mh-items');
    for (const f of files) {
      const seen = recents.get(`cloud:${f.id}`);
      items.append(this.docRow(f.name, metaLine(fmtWhen(f.updatedAt), seen?.pages, fmtSize(f.size)), seen?.thumb, false,
        () => void this.app.openPaths([`cloud://${f.id}/${f.name}`]), null));
    }
    box.append(items);
  }

  // ---------- the open document ----------
  private buildDocChrome() {
    const top = el('div', '', { id: 'mdocTop' });
    top.innerHTML = `<button type="button" id="mdocName" aria-label="Rename document"><b></b><small></small></button>
      <button type="button" class="mh-ico" id="mdocAsk" aria-label="Ask AI">${icon('sparkle')}</button>
      <button type="button" class="mh-ico" id="mdocShare" aria-label="Share">${icon('share')}</button>
      <button type="button" class="mh-ico" id="mdocMore" aria-label="More">${icon('more')}</button>`;
    $('#mobBack').after(top);
    $('#mdocName', top).onclick = () => void this.renameDoc();
    $('#mdocAsk', top).onclick = () => this.app.askPanel.toggle();
    $('#mdocShare', top).onclick = () => void this.app.share();
    $('#mdocMore', top).onclick = () => this.openDocSheet('file');

    const bar = el('nav', '', { id: 'mdocBar', 'aria-label': 'Tools' });
    for (const [id, label, ic] of [['comment', 'Comment', 'comment'], ['sign', 'Fill & sign', 'sign'], ['text', 'Text', 'text'], ['organize', 'Organize', 'pages'], ['more', 'More', 'tools']]) {
      const b = el('button', '', { type: 'button', 'data-doc': id }, `${icon(ic)}<span>${label}</span>`);
      b.onclick = () => { if (id === 'organize') this.app.openOrganize(); else this.openDocSheet(id as 'comment'); };
      bar.append(b);
    }
    const tool = el('div', '', { id: 'mdocTool' }, '<span></span><button type="button" class="btn primary">Done</button>');
    (tool.querySelector('button') as HTMLElement).onclick = () => this.app.editor.setTool('select');
    $('#app').append(tool, bar);

    const float = el('div', '', { id: 'mdocFloat' });
    float.innerHTML = `<div class="hist"><button type="button" data-action="undo" aria-label="Undo">${icon('undo')}</button><button type="button" data-action="redo" aria-label="Redo">${icon('redo')}</button></div>
      <button type="button" id="mdocPage" aria-label="Page list"></button>`;
    $('#stage').append(float);
    $('#mdocPage', float).onclick = () => this.togglePageList();

    // the options of a tool (or of the chosen object) show only when there is something to choose
    new MutationObserver(() => this.syncDoc()).observe($('#optionsbar'), { childList: true });
    // the number of comments, shown on the Comment button too
    const badge = document.querySelector('[data-action=comments] .cbadge');
    if (badge) {
      const copy = el('b', 'cbadge hidden');
      $('#mdocBar [data-doc=comment]').append(copy);
      new MutationObserver(() => { copy.textContent = badge.textContent; copy.className = badge.className; })
        .observe(badge, { childList: true, characterData: true, subtree: true, attributes: true });
    }
    $('#pageInput').addEventListener('change', () => this.syncDoc());
  }

  private togglePageList() { document.body.classList.toggle('side-open'); }

  /** Keep the phone's document bars in step with the editor. */
  syncDoc() {
    if (!this.mob) return;
    const t = this.app.active;
    const tool = this.app.editor?.tool || 'select';
    const idle = tool === 'select' && !this.app.editor?.selObj;
    document.body.classList.toggle('midle', idle);
    document.body.classList.toggle('mtool', !!t && tool !== 'select' && tool !== 'signfield');
    document.body.classList.toggle('mmulti', this.app.tabs.length > 1);
    // placing boxes for Send for signature: its own panel replaces the bottom bar (esign-phone.ts)
    document.body.classList.toggle('msign', !!t && tool === 'signfield' && !!this.app.editor.esign);
    const name = document.querySelector('#mdocName b');
    if (!name) return;
    name.textContent = t ? `${t.dirty ? '• ' : ''}${t.name}` : '';
    $('#mdocName small').textContent = t ? `${t.pages.length} page${t.pages.length === 1 ? '' : 's'}${t.dirty ? ' · not saved' : ''}` : '';
    $('#mdocPage').textContent = t ? `${t.currentPage + 1} / ${t.pages.length}` : '';
    const all = [...DOC_SHEETS.comment, ...DOC_SHEETS.sign, ...DOC_SHEETS.text, ...DOC_SHEETS.more].flatMap((g) => g.items);
    const on = all.find((i) => i.id === tool);
    $('#mdocTool span').textContent = on ? on.label : tool === 'place' ? 'Tap the page to place it' : tool === 'shape' ? 'Shapes' : '';
    ($('#mdocFloat .hist') as HTMLElement).classList.toggle('hidden', !t || (!t.past.length && !t.future.length));
    ($('#mdocFloat [data-action=undo]') as HTMLButtonElement).disabled = !t?.past.length;
    ($('#mdocFloat [data-action=redo]') as HTMLButtonElement).disabled = !t?.future.length;
  }

  openDocSheet(which: keyof typeof DOC_SHEETS) {
    const t = this.app.active; if (!t) return;
    const titles = { comment: 'Comment and draw', sign: 'Fill & sign', text: 'Text', more: 'More tools', file: t.name };
    openSheet({
      title: titles[which], groups: DOC_SHEETS[which], layout: which === 'file' ? 'list' : 'grid',
      active: this.app.editor.tool === 'select' ? undefined : this.app.editor.tool,
      disabled: which === 'file' && t.path?.startsWith('cloud://') ? ['saveCloud'] : [],
      note: which === 'sign' ? 'To fill in a form, tap a box on the page and type.' : which === 'more' ? 'AI scan tools use your AI PC. Everything else works on this phone.' : undefined,
      onPick: (id) => this.docAction(id),
    });
  }

  /** What each tile of the document sheets does. */
  docAction(id: string) {
    const app = this.app;
    const tools: string[] = ['highlight', 'underline', 'strike', 'draw', 'shape', 'note', 'erase', 'textbox', 'date', 'field', 'edittext', 'snip'];
    if (tools.includes(id)) { app.editor.setTool(app.editor.tool === id ? 'select' : id as ToolName); return; }
    const anchor = $('#mdocBar [data-doc=more]');
    switch (id) {
      case 'signature': return void app.sign('signature');
      case 'initials': return void app.sign('initials');
      case 'send': return void startSend(app);
      case 'requests': return void requestsPanel(app);
      case 'templates': return void templatesPanel(app);
      case 'esettings': return void settingsPanel(app);
      case 'ocr': return void readScanText(app);
      case 'scanAi': return scanAiMenu(app, anchor);
      case 'askAi': return app.askPanel.open();
      case 'embeddedImage': return void editEmbeddedImage(app);
      case 'thumbs': return this.togglePageList();
      case 'rename': return void this.renameDoc();
      case 'saveCloud': return void (app.active && app.saveToCloud(app.active));
      case 'delete': return void this.deleteDoc();
      case 'image': return void app.insertImage();
      case 'pasteImage': return void app.editor.pasteImage();
      default: app.actions[id]?.(anchor);
    }
  }

  private async renameDoc() {
    const t = this.app.active; if (!t) return;
    const typed = await prompt('Rename document', 'Name', t.name.replace(/\.pdf$/i, ''));
    const name = typed ? pdfName(typed) : '';
    if (!name || name === t.name || this.app.active !== t) return;
    const cid = t.path?.match(/^cloud:\/\/([a-f0-9]+)\//)?.[1];
    const oldKey = this.keyOfTab(t);
    if (cid) { try { await this.app.api.cloudRename(cid, name); } catch (x: any) { toast(String(x?.message || x), true); return; } }
    t.name = name;
    t.path = cid ? `cloud://${cid}/${name}` : null;   // the next Save asks where, with the new name
    const old = (await listRecents()).find((e) => e.key === oldKey);
    if (old) {
      const key = this.keyFor(t.path, name);
      await putRecent({ ...old, name, key, path: cid ? t.path! : undefined });
      this.keys.set(t, key);
    }
    this.app.renderTabs(); this.app.updateUi(); this.syncDoc();
  }

  private async deleteDoc() {
    const t = this.app.active; if (!t) return;
    const cid = t.path?.match(/^cloud:\/\/([a-f0-9]+)\//)?.[1];
    if (!(await this.confirmDelete(t.name, cid)) || this.app.active !== t) return;
    const key = this.keyOfTab(t);
    const old = (await listRecents()).find((e) => e.key === key);
    if (old) await removeRecent(old.id);
    t.dirty = false;
    await this.app.closeTab(t);
    toast('Deleted');
    this.showHome();
  }

  // ---------- Android / phone back button ----------
  /** true = handled here (the app stays open); false = nothing to go back to, let the app close. */
  back(): boolean {
    if (!$('#lock').classList.contains('hidden')) return false;
    const mb = document.querySelector('#modal-root .modal-bg');
    if (mb) {
      const m = mb.querySelector('.modal') as any;
      if (m?._done) m._done('cancel'); else (mb.querySelector('.footer button') as HTMLElement | null)?.click();
      return true;
    }
    if (document.querySelector('#menu-root .menu')) { closeMenu(); return true; }
    if (sheetOpen()) { closeSheet(); return true; }
    if (esignPhoneBack(this.app)) return true;
    if (this.app.askPanel?.isOpen) { this.app.askPanel.close(); return true; }
    if (this.app.findTool?.isOpen) { this.app.findTool.close(); return true; }
    if (this.app.panels?.isOpen) { this.app.panels.hide(); return true; }
    if (scannerOpen()) { void scannerBack(); return true; }
    if (!$('#searchbar').classList.contains('hidden')) { this.app.closeSearch(); return true; }
    if (document.body.classList.contains('side-open')) { document.body.classList.remove('side-open'); return true; }
    if (!this.mob) return false;
    if (this.home) {
      if (this.searching) { this.searching = false; this.query = ''; this.render(); return true; }
      if (this.tab !== 'recent') { this.tab = 'recent'; this.render(); return true; }
      return false;
    }
    if (this.app.active) {
      if (this.app.editor.tool !== 'select') { this.app.editor.setTool('select'); return true; }
      void this.backFromDoc(); return true;
    }
    return false;
  }
}
