// "Find a tool": Ctrl+K (or the search button in the toolbar) opens a box. Type a few words, see the matching commands from the
// whole app, use the arrow keys + Enter (or tap) to run one. Forgives small spelling mistakes and understands everyday words
// ("merge" finds Combine, "compress" finds Shrink, "turn" finds Rotate).
//
// ONE list feeds the box (see buildCommands): every toolbar button is read from the page when the box opens (so a new tool
// shows up by itself), plus the entries that live inside menus and dialogs, plus names other tools add later
// (organize, combine, split, password). A command only appears if the app really has that action.
import type { App } from './app';
import { el, esc, toast, $ } from './util';
import { icon } from './icons';

export interface Command {
  key: string;
  label: string;
  /** shortcut shown on the right, e.g. "Ctrl+R" */
  kbd?: string;
  /** one short line under the name */
  hint?: string;
  /** extra words people may type for this command */
  words: string;
  icon?: string;
  /** false = shown dimmed ("Not available right now") */
  enabled: () => boolean;
  run: () => void;
}

// ---- everyday words for the built-in tools (key = the button's data-action / data-tool name) ----
const SYN: Record<string, string> = {
  open: 'open file browse load pdf document',
  save: 'save keep store write',
  saveAs: 'save as copy rename export download',
  print: 'print printer paper',
  share: 'share send email',
  cloud: 'cloud online files storage drive internet',
  undo: 'undo back revert oops mistake',
  redo: 'redo again forward',
  select: 'select pointer cursor choose arrow',
  highlight: 'highlight marker mark yellow',
  underline: 'underline under line',
  strike: 'strikethrough strike cross out delete text',
  draw: 'draw pen pencil freehand ink sketch scribble',
  shape: 'shapes rectangle box circle ellipse line arrow square',
  note: 'note sticky comment memo',
  textbox: 'text box type write add words',
  date: 'date today stamp calendar day',
  embeddedImage: 'edit images picture photo move resize remove image crop trim cut',
  scanAi: 'ai scan clean up extract information',
  ocr: 'recognize text ocr read scan selectable searchable words',
  edittext: 'edit text change words fix typing correct',
  image: 'insert image picture photo add logo',
  erase: 'erase remove whiteout cover blank delete area rubber',
  snip: 'snip snipping tool cut out crop part of page screenshot capture area clip select',
  field: 'form fields fill checkbox boxes',
  sign: 'sign signature initials autograph esign',
  pasteImage: 'paste image clipboard picture',
  pagesMenu: 'pages organize page tools delete insert extract',
  rotateMenu: 'rotate turn flip spin sideways landscape portrait upside down',
  shrink: 'shrink compress smaller reduce size optimize file size lighter',
  zoomIn: 'zoom in bigger larger magnify enlarge',
  zoomOut: 'zoom out smaller shrink view',
  search: 'find search look text word',
  checkUpdate: 'update upgrade version new',
  comments: 'comments list notes annotations review highlights',
  attachments: 'attachments attach paperclip files embedded',
  organize: 'organize reorder rearrange move pages thumbnails sort',
  combine: 'combine merge join together append pdfs glue',
  split: 'split divide separate break apart pages cut',
  password: 'password protect lock secure encrypt unlock decrypt private',
  newBlank: 'new blank empty create pdf',
  scan: 'scan camera photos paper pdf',
  findTool: 'find tool command search commands',
};

/** Names we know about even if the buttons are not there yet: shown only when the app really has that action. */
const FUTURE: { action: string; label: string; icon?: string; hint: string }[] = [
  { action: 'organize', label: 'Organize pages', icon: 'pages', hint: 'Move, rotate or delete pages' },
  { action: 'combine', label: 'Combine PDFs', icon: 'merge', hint: 'Join several PDFs into one' },
  { action: 'split', label: 'Split a PDF', icon: 'split', hint: 'Cut a PDF into parts' },
  { action: 'password', label: 'Password-protect', icon: 'lock', hint: 'Lock the PDF with a password' },
];

const LABELS: Record<string, string> = {
  pagesMenu: 'Page tools', rotateMenu: 'Rotate pages', saveAs: 'Save As', embeddedImage: 'Edit images',
  checkUpdate: 'Check for updates', search: 'Find in this PDF', cloud: 'Cloud files', zoomIn: 'Zoom in', zoomOut: 'Zoom out',
  pasteImage: 'Paste image', scanAi: 'AI scan tools', findTool: 'Find a tool',
};

// ---------- matching ----------
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ');
const words = (s: string) => norm(s).split(/\s+/).filter(Boolean);

/** edit distance (insert / delete / change / swap two neighbours), stops early above `max` */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = [];
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = max + 1;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
      d[i][j] = v; if (v < best) best = v;
    }
    if (best > max) return max + 1;
  }
  return d[a.length][b.length];
}

/** how well one typed word matches one word of a command (0 = not at all) */
function wordScore(q: string, w: string): number {
  if (q === w) return 10;
  if (w.startsWith(q)) return q.length >= 2 ? 8 : 5;
  if (q.length >= 3 && w.includes(q)) return 5;
  if (q.length >= 4) {
    const max = q.length >= 7 ? 2 : 1;
    if (distance(q, w, max) <= max) return 6;
    if (distance(q, w.slice(0, q.length), max) <= max) return 5;   // a typo in the start of a longer word ("rotat", "shrnk")
  }
  return 0;
}

/** Score a command for the typed text; 0 = does not match. Words in the name count more than the helper words. */
export function scoreCommand(query: string, c: Pick<Command, 'label' | 'words' | 'hint'>): number {
  const qs = words(query);
  if (!qs.length) return 1;
  const name = words(c.label), extra = words(c.words), hint = words(c.hint || '');
  let total = 0;
  for (const q of qs) {
    let best = 0;
    for (const w of name) best = Math.max(best, wordScore(q, w) * 1.5);
    for (const w of extra) best = Math.max(best, wordScore(q, w));
    for (const w of hint) best = Math.max(best, wordScore(q, w) * 0.7);
    if (!best) return 0;      // every typed word has to find something
    total += best;
  }
  if (norm(c.label).trim().startsWith(norm(query).trim())) total += 6;
  return total;
}

// ---------- the command list ----------
const kbdFromTitle = (title: string): string | undefined => {
  const m = /\(([^)]*)\)/.exec(title);
  if (!m) return undefined;
  const k = /(?:Ctrl|Shift|Alt)(?:\+(?:Shift|Alt|Ctrl))*\+[A-Za-z0-9=+\-]/.exec(m[1]);
  if (k) return k[0];
  return /^[A-Z]$/.test(m[1].trim()) ? m[1].trim() : undefined;
};

function visible(b: HTMLElement) {
  if (b.closest('.hidden')) return false;
  const cs = getComputedStyle(b);
  return cs.display !== 'none' && cs.visibility !== 'hidden';
}

export function buildCommands(app: App): Command[] {
  const out: Command[] = [];
  const seen = new Set<string>();
  const actions: Record<string, (b: HTMLElement) => void> = (app as any).actions || {};
  const hasDoc = () => !!app.active;
  const anchorFor = (name: string) => (document.querySelector(`#toolbar [data-action="${name}"]`) as HTMLElement | null) || $('#toolbar') || document.body;
  const add = (c: Command) => { if (!seen.has(c.key)) { seen.add(c.key); out.push(c); } };
  const needDoc = (label: string) => () => { if (!app.active) { toast(`Open a PDF first to use "${label}"`); return false; } return true; };
  void needDoc;

  // 1) every button in the toolbar, read from the page (new buttons appear here by themselves)
  document.querySelectorAll<HTMLButtonElement>('#toolbar [data-action], #toolbar [data-tool]').forEach((b) => {
    if (!visible(b)) return;
    const action = b.dataset.action, tool = b.dataset.tool;
    const name = action || tool!;
    if (['zoomOut', 'zoomIn'].includes(name) && false) return;
    const title = b.getAttribute('title') || b.getAttribute('aria-label') || '';
    const span = b.querySelector('span')?.textContent?.trim() || '';
    const label = LABELS[name] || span || title.replace(/\s*\(.*$/, '') || name;
    const hint = title.replace(/\s*\([^)]*\)\s*$/, '');
    add({
      key: (action ? 'a:' : 't:') + name, label, kbd: kbdFromTitle(title), hint: hint.toLowerCase() === label.toLowerCase() ? undefined : hint,
      words: (SYN[name] || '') + ' ' + title, icon: b.querySelector('i')?.getAttribute('data-icon') || undefined,
      enabled: () => !b.disabled,
      run: () => {
        if (tool) { if (!app.active) { toast('Open a PDF first'); return; } app.editor.setTool(tool as any); return; }
        const fn = actions[action!];
        if (fn) fn(b); else b.click();
      },
    });
  });

  // 2) things that live inside menus and dialogs
  const A = (key: string, label: string, hint: string, words: string, ic: string, run: () => void, kbd?: string, needs = true) =>
    add({ key, label, hint, words, icon: ic, kbd, enabled: () => !needs || hasDoc(), run });
  const cur = () => app.active!.currentPage;
  const all = () => app.active!.pages.map((_, i) => i);
  A('m:rotR', 'Rotate this page right', 'Turn the page 90 degrees to the right', 'rotate turn clockwise', 'rotr', () => app.rotate([cur()], 90), 'Ctrl+R');
  A('m:rotL', 'Rotate this page left', 'Turn the page 90 degrees to the left', 'rotate turn anticlockwise counter', 'rotl', () => app.rotate([cur()], -90), 'Ctrl+Shift+R');
  A('m:rotAllR', 'Rotate all pages right', 'Turn every page 90 degrees to the right', 'rotate turn clockwise whole document', 'rotr', () => app.rotate(all(), 90));
  A('m:rotAllL', 'Rotate all pages left', 'Turn every page 90 degrees to the left', 'rotate turn anticlockwise whole document', 'rotl', () => app.rotate(all(), -90));
  A('m:delPage', 'Delete this page', 'Take the page out of the PDF', 'remove page throw away', 'trash', () => app.deletePages(app.targetPages()));
  A('m:blank', 'Insert a blank page', 'Add an empty page after this one', 'add page empty new', 'addpage', () => app.insertBlankAfter(cur()));
  A('m:extract', 'Extract pages', 'Save some pages as a new PDF', 'extract pull out copy pages save part', 'extract', () => app.extract());
  A('m:merge', 'Merge PDFs into this document', 'Add other PDFs at the end', 'merge combine join append together', 'merge', () => app.merge());
  A('m:splitDoc', 'Split document', 'Save the PDF as several smaller PDFs', 'split divide separate cut apart', 'split', () => app.split());
  A('m:sigAdd', 'Add signature', 'Place your saved signature on the page', 'sign signature autograph', 'sign', () => app.sign('signature'));
  A('m:sigInit', 'Add initials', 'Place your initials on the page', 'sign initials', 'type', () => app.sign('initials'));
  A('m:send', 'Send for others to sign', 'E-mail this PDF to be signed', 'signature request esign email sign send', 'sign', () => { void import('./esign').then((m) => m.startSend(app)); });
  A('m:requests', 'Signing requests', 'See who has signed', 'signature requests status esign dashboard', 'open', () => { void import('./esign').then((m) => m.requestsPanel(app)); }, undefined, false);
  A('m:templates', 'Signing templates', 'Saved sets of signing boxes', 'signature templates esign', 'open', () => { void import('./esign').then((m) => m.templatesPanel(app)); }, undefined, false);
  A('m:scanCam', 'Scan with the camera', 'Turn paper into a PDF', 'scan camera paper photo', 'camera', () => { void import('./scan').then((m) => m.openScanner('scan', { finish: (b, n) => app.openBytes(b, n, 'scan') })); }, undefined, false);
  A('m:photos', 'Photos to PDF', 'Make a PDF from pictures', 'photos pictures images create make pdf', 'photos', () => { void import('./scan').then((m) => m.openScanner('photos', { finish: (b, n) => app.openBytes(b, n, 'scan') })); }, undefined, false);
  A('m:new', 'New blank PDF', 'Start an empty document', 'new create empty blank', 'addpage', () => { void app.newBlank(); }, 'Ctrl+N', false);
  A('m:fitW', 'Zoom to fit width', 'Make the page as wide as the window', 'zoom fit width wide', 'fitw', () => app.setZoomMode('fitwidth'), 'Ctrl+0');
  A('m:fitP', 'Zoom to fit the whole page', 'See the whole page at once', 'zoom fit page whole', 'fitw', () => app.setZoomMode('fitpage'));
  A('m:first', 'Go to the first page', '', 'first page start top beginning', 'up', () => app.view?.scrollToPage(0), 'Ctrl+Shift+Up');
  A('m:last', 'Go to the last page', '', 'last page end bottom', 'down', () => app.view?.scrollToPage(app.active!.pages.length - 1), 'Ctrl+Shift+Down');
  A('m:comments', 'Comments list', 'See every note and highlight in this PDF', SYN.comments, 'comment', () => app.panels.show('comments'));
  A('m:attachments', 'Attachments', 'Files stored inside this PDF', SYN.attachments, 'clip', () => app.panels.show('attachments'));
  A('m:attach', 'Attach a file to this PDF', 'Put any file inside the PDF', 'attach paperclip add file embed', 'clip', () => { void app.panels.attachFile(); });

  // 3) names that other tools add (organize, combine, split, password): only when the app really has that action
  for (const f of FUTURE) {
    const exists = !!actions[f.action] || !!document.querySelector(`[data-action="${f.action}"]`);
    if (!exists) continue;
    if (seen.has('a:' + f.action)) continue;      // the toolbar already has a button for it
    add({
      key: 'a:' + f.action, label: f.label, hint: f.hint, words: SYN[f.action] || '', icon: f.icon,
      enabled: () => hasDoc(), run: () => (actions[f.action] || (() => (document.querySelector(`[data-action="${f.action}"]`) as HTMLElement)?.click()))(anchorFor(f.action)),
    });
  }
  // synonyms for the future tools when they come as toolbar buttons
  for (const c of out) { const n = c.key.slice(2); if (c.key.startsWith('a:') && SYN[n] && !c.words.includes(SYN[n])) c.words += ' ' + SYN[n]; }
  return out;
}

export function rank(cmds: Command[], q: string): Command[] {
  if (!q.trim()) return cmds;
  return cmds
    .map((c, i) => ({ c, s: scoreCommand(q, c), i }))
    .filter((x) => x.s > 0)
    .sort((a, b) => (Number(b.c.enabled()) - Number(a.c.enabled())) || b.s - a.s || a.i - b.i)
    .map((x) => x.c);
}

// ---------- the box ----------
export class FindTool {
  private bg: HTMLElement | null = null;
  constructor(private app: App) {}

  get isOpen() { return !!this.bg; }
  /** the current list of commands (read from the page now) */
  commands() { return buildCommands(this.app); }
  toggle() { if (this.bg) this.close(); else this.open(); }

  close() {
    if (!this.bg) return;
    this.bg.remove(); this.bg = null;
    document.removeEventListener('keydown', this.onKey, true);
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.bg) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopPropagation(); this.close(); }
  };

  open() {
    if (this.bg) { (this.bg.querySelector('input') as HTMLInputElement).focus(); return; }
    const cmds = buildCommands(this.app);
    const bg = el('div', 'ft-bg');
    const box = el('div', 'ft-box', { role: 'dialog', 'aria-label': 'Find a tool' });
    const row = el('div', 'ft-input', {}, icon('search'));
    const inp = el('input', '', { type: 'text', placeholder: 'Type what you want to do, e.g. rotate, sign, shrink', 'aria-label': 'Find a tool', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' });
    const x = el('button', 'ft-x', { 'aria-label': 'Close' }, icon('close'));
    row.append(inp, x);
    const list = el('div', 'ft-list', { role: 'listbox' });
    const foot = el('div', 'ft-foot', {}, '<span>Up and down to choose, Enter to run, Esc to close</span>');
    box.append(row, list, foot); bg.append(box);
    document.body.appendChild(bg);
    this.bg = bg;
    let shown: Command[] = [], sel = 0;

    const paint = () => {
      list.replaceChildren();
      if (!shown.length) { list.append(el('div', 'ft-empty', {}, 'Nothing found. Try another word, like "turn", "compress" or "sign".')); return; }
      shown.forEach((c, i) => {
        const on = c.enabled();
        const r = el('div', 'ft-item' + (i === sel ? ' sel' : '') + (on ? '' : ' off'), { role: 'option', 'data-key': c.key, 'aria-selected': String(i === sel) });
        r.innerHTML = `<span class="ico">${c.icon ? icon(c.icon) : ''}</span><span class="tx"><b>${esc(c.label)}</b>${c.hint || !on ? `<small>${esc(on ? c.hint! : 'Open a PDF first')}</small>` : ''}</span>${c.kbd ? `<kbd>${esc(c.kbd)}</kbd>` : ''}`;
        r.onmousemove = () => { if (sel !== i) { sel = i; mark(); } };
        r.onclick = () => run(c);
        list.append(r);
      });
    };
    const mark = () => {
      list.querySelectorAll('.ft-item').forEach((n, i) => { n.classList.toggle('sel', i === sel); n.setAttribute('aria-selected', String(i === sel)); });
      (list.children[sel] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
    };
    const update = () => { shown = rank(cmds, inp.value); sel = 0; paint(); };
    const run = (c: Command) => {
      if (!c.enabled()) { toast('Open a PDF first'); return; }
      this.close();
      setTimeout(() => { try { c.run(); } catch (e: any) { toast(`Could not do that: ${e?.message || e}`, true); } }, 30);
    };
    inp.oninput = update;
    inp.onkeydown = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (shown.length) { sel = (sel + 1) % shown.length; mark(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) { sel = (sel - 1 + shown.length) % shown.length; mark(); } }
      else if (e.key === 'Enter') { e.preventDefault(); if (shown[sel]) run(shown[sel]); }
      e.stopPropagation();
    };
    bg.onmousedown = (e) => { if (e.target === bg) this.close(); };
    x.onclick = () => this.close();
    document.addEventListener('keydown', this.onKey, true);
    update();
    inp.focus();
  }
}
