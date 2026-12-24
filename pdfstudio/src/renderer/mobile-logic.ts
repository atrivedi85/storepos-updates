// The phone layout's plain rules, kept away from the screen code so they can be tested on their own (scripts/t-phone-logic.mjs).

export interface SheetItem { id: string; label: string; icon: string }
export interface SheetGroup { label: string; items: SheetItem[] }

const it = (id: string, label: string, icon: string): SheetItem => ({ id, label, icon });

/** The tool sheets of an open document. Every desktop toolbar button has a home here (or in DOC_ELSEWHERE). */
export const DOC_SHEETS: Record<'comment' | 'sign' | 'text' | 'more' | 'file', SheetGroup[]> = {
  comment: [{ label: 'Mark up', items: [
    it('highlight', 'Highlight', 'highlight'), it('underline', 'Underline', 'underline'), it('strike', 'Strikethrough', 'strike'),
    it('draw', 'Draw', 'pen'), it('shape', 'Shapes', 'shapes'), it('note', 'Note', 'note'),
    it('erase', 'Erase', 'eraser'), it('comments', 'All comments', 'comment'),
  ] }],
  sign: [
    { label: 'Fill and sign', items: [
      it('signature', 'Signature', 'sign'), it('initials', 'Initials', 'type'), it('textbox', 'Type text', 'textfield'),
      it('date', 'Date', 'calendar'), it('field', 'Form fields', 'form'),
    ] },
    { label: 'Ask others to sign', items: [
      it('send', 'Send for signature', 'share'), it('requests', 'Signing requests', 'files'),
      it('templates', 'Templates', 'pages'), it('esettings', 'Email settings', 'tools'),
    ] },
  ],
  text: [{ label: 'Text', items: [
    it('textbox', 'Add text', 'text'), it('edittext', 'Edit text', 'edittext'), it('ocr', 'Make searchable', 'scan'),
    it('date', 'Date', 'calendar'), it('search', 'Find words', 'search'),
  ] }],
  more: [
    { label: 'AI', items: [it('askAi', 'Ask AI', 'sparkle')] },
    { label: 'Pictures', items: [
      it('image', 'Add image', 'image'), it('pasteImage', 'Paste image', 'photos'), it('embeddedImage', 'Edit images', 'edittext'),
      it('snip', 'Snip', 'snip'), it('scanAi', 'AI scan tools', 'camera'),
    ] },
    { label: 'Pages and file', items: [
      it('thumbs', 'Page list', 'files'), it('rotateMenu', 'Rotate', 'rotr'), it('pagesMenu', 'Page tools', 'pages'),
      it('shrink', 'Make smaller', 'shrink'), it('password', 'Password', 'lock'),
    ] },
    { label: 'View', items: [
      it('search', 'Find words', 'search'), it('zoomIn', 'Zoom in', 'zoomin'), it('zoomOut', 'Zoom out', 'zoomout'),
      it('zoomFit', 'Fit width', 'fitw'), it('findTool', 'Find a tool', 'finder'),
    ] },
  ],
  file: [{ label: '', items: [
    it('share', 'Share', 'share'), it('rename', 'Rename', 'rename'), it('save', 'Save', 'save'), it('saveAs', 'Download a copy', 'extract'),
    it('print', 'Print', 'print'), it('send', 'Send for signature', 'sign'), it('saveCloud', 'Save to cloud files', 'cloud'),
    it('cloud', 'Cloud files', 'files'), it('open', 'Open another PDF', 'open'), it('delete', 'Delete', 'trash'),
  ] }],
};

/** Desktop toolbar buttons that are not tiles in a sheet, and where they are on a phone. */
export const DOC_ELSEWHERE: Record<string, string> = {
  organize: 'Organize in the bottom bar',
  sign: 'Fill & sign in the bottom bar',
  undo: 'round button above the bottom bar',
  redo: 'round button above the bottom bar',
  select: 'Done button while a tool is on',
  checkUpdate: 'desktop only (the Windows app updates itself; the web is always up to date)',
  searchPrev: 'arrows in the find box', searchNext: 'arrows in the find box', searchClose: 'close button in the find box',
  prevPage: 'scroll, or the page number button', nextPage: 'scroll, or the page number button',
};

/** The "All tools" sheet on the home screen. */
export const HOME_TOOLS: SheetGroup[] = [
  { label: 'Make a PDF', items: [
    it('scan', 'Scan', 'camera'), it('create', 'From photos', 'photos'), it('open', 'Open a PDF', 'open'),
    it('blank', 'Blank PDF', 'addpage'), it('merge', 'Combine files', 'merge'),
  ] },
  { label: 'Work on a PDF', items: [
    it('sign', 'Fill & sign', 'sign'), it('edit', 'Edit text', 'edittext'), it('organize', 'Organize pages', 'pages'),
    it('highlight', 'Highlight', 'highlight'), it('draw', 'Draw', 'pen'), it('textbox', 'Add text', 'text'),
    it('date', 'Add date', 'calendar'), it('image', 'Add image', 'image'), it('erase', 'Erase', 'eraser'),
    it('snip', 'Snip', 'snip'), it('send', 'Send for signature', 'share'), it('password', 'Password', 'lock'),
  ] },
  { label: 'Your files', items: [it('cloud', 'Cloud files', 'cloud')] },
];

// ---------- names ----------
const pad = (n: number) => String(n).padStart(2, '0');
/** "Scan 2026-12-21 3.15 PM.pdf" in the phone's local time (no colons: they are not allowed in file names). */
export function scanName(prefix = 'Scan', d = new Date()) {
  const h = d.getHours();
  return `${prefix} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${h % 12 || 12}.${pad(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'}.pdf`;
}

/** A safe file name ending in .pdf; '' when nothing usable was typed. */
export function pdfName(typed: string): string {
  const n = typed.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/(\.pdf)+$/i, '').trim();
  return n ? `${n}.pdf` : '';
}

/** Two scans in the same minute must not replace each other in the list: "name (2).pdf". */
export function uniqueName(name: string, taken: string[]): string {
  const has = new Set(taken.map((n) => n.toLowerCase()));
  if (!has.has(name.toLowerCase())) return name;
  const base = name.replace(/\.pdf$/i, '');
  for (let i = 2; ; i++) if (!has.has(`${base} (${i}).pdf`.toLowerCase())) return `${base} (${i}).pdf`;
}

// ---------- the document list ----------
export type SortBy = 'new' | 'name' | 'size';
export type Filter = 'recent' | 'starred' | 'device' | 'cloud';
export const SORT_LABEL: Record<SortBy, string> = { new: 'Newest first', name: 'Name', size: 'Largest first' };

export interface ListDoc { name: string; time: number; size: number; starred?: boolean; source?: string; pages?: number }

export function listDocs<T extends ListDoc>(docs: T[], filter: Filter, query: string, sort: SortBy): T[] {
  const q = query.trim().toLowerCase();
  const out = docs.filter((d) => (filter === 'starred' ? !!d.starred : filter === 'device' ? d.source !== 'cloud' : true)
    && (!q || d.name.toLowerCase().includes(q)));
  return out.sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    : sort === 'size' ? b.size - a.size : b.time - a.time);
}

/** "Today 3:15 PM · 2 pages · 86.0 KB" (the parts that are known). */
export function metaLine(when: string, pages: number | undefined, size: string): string {
  return [when, pages ? `${pages} page${pages === 1 ? '' : 's'}` : '', size].filter(Boolean).join(' · ');
}

// ---------- scanned page list ----------
/** Move the items at `from` so they come before item number `to` (to = length means "at the end"). */
export function moveItems<T>(list: T[], from: number[], to: number): T[] {
  const set = new Set(from.filter((i) => i >= 0 && i < list.length));
  const moving = list.filter((_, i) => set.has(i));
  const before = list.filter((_, i) => i < to && !set.has(i));
  const after = list.filter((_, i) => i >= to && !set.has(i));
  return [...before, ...moving, ...after];
}
export const removeItem = <T>(list: T[], i: number): T[] => list.filter((_, k) => k !== i);
/** Add at the end, or at place `at` (used by Retake, so the new picture takes the old one's place). */
export function insertItem<T>(list: T[], item: T, at: number | null = null): T[] {
  const out = list.slice();
  out.splice(at === null || at < 0 || at > out.length ? out.length : at, 0, item);
  return out;
}
/** A quarter turn to the right swaps the sides. */
export const turnedSize = (w: number, h: number) => ({ w: h, h: w });

// ---------- Organize pages ----------
/** Card width that puts two pages side by side on a phone (360-430px wide). The grid has 10px at each side and between
 *  cards, and each card adds 20px of its own. Kept to the slider's steps and limits; wider screens get more per row. */
export function phoneCardWidth(screenWidth: number): number {
  const two = Math.floor((screenWidth - 30) / 2) - 20;
  return Math.max(70, Math.min(180, two - (two % 5)));
}
/** A page that is almost all white paper (text, lines): its thin letters fade when drawn small, so they are darkened. */
export function mostlyPaper(rgba: ArrayLike<number>): boolean {
  let ink = 0, n = 0;
  for (let i = 0; i + 2 < rgba.length; i += 16, n++) if (rgba[i] + rgba[i + 1] + rgba[i + 2] < 690) ink++;
  return n > 0 && ink / n < 0.2;
}

// ---------- inside the Trivedi app ----------
export interface AppEnv { search: string; userAgent: string; hasTrivediApp: boolean; remembered?: boolean }
/** True inside the owner's all-in-one app, which shows its own account menu and app name. */
export function isInApp(e: AppEnv): boolean {
  return !!e.remembered || e.hasTrivediApp || /(^|[\s;(])TrivediApp\b/.test(e.userAgent) || new URLSearchParams(e.search).get('inapp') === '1';
}

/** The phone layout: a narrow window, or a phone turned sideways (short touch screen whose shorter side is small, so tablets keep theirs).
 *  styles.css uses the same test in its @media rules. */
export const PHONE_QUERY = '(max-width: 820px), (pointer: coarse) and (max-height: 500px) and (max-device-width: 500px), (pointer: coarse) and (max-height: 500px) and (max-device-height: 500px)';
