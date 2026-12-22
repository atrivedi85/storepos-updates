// Side panel with two lists for the open PDF:
//  - Comments: every sticky note and highlight / underline / strike, both the ones made in PdfStudio (not saved yet or saved)
//    and the ones that were already inside the PDF (read with pdf.js). Click one to jump to it; PdfStudio notes can be edited,
//    answered and deleted from here.
//  - Attachments: files stored inside the PDF (the paperclip). Open, save, add and remove.
import { PHONE_QUERY } from './mobile-logic';
import {
  PDFDict, PDFArray, PDFName, PDFString, PDFHexString, PDFRef, type PDFDocument,
} from 'pdf-lib';
import type { App } from './app';
import type { DocTab } from './doc';
import type { Box, MarkupObj, NoteObj } from './types';
import { applyDocChange } from './pdfops';
import { $, download, el, esc, modal, toast } from './util';
import { icon } from './icons';

type Kind = 'note' | 'text' | 'highlight' | 'underline' | 'strike';
interface Item {
  src: 'ps' | 'pdf';
  kind: Kind;
  page: number;
  box: Box;
  author: string;
  date: string;
  text: string;
  color?: string;
  obj?: NoteObj | MarkupObj;
}
export interface Attached { name: string; bytes: Uint8Array }

const MAX_ATTACH = 25 * 1024 * 1024;
const SUBTYPE: Record<string, Kind> = { Text: 'note', FreeText: 'text', Highlight: 'highlight', Underline: 'underline', Squiggly: 'underline', StrikeOut: 'strike' };
const isNote = (k: Kind) => k === 'note' || k === 'text';
const KIND_LABEL: Record<Kind, string> = { note: 'Note', text: 'Text', highlight: 'Highlight', underline: 'Underline', strike: 'Strikethrough' };

function pdfDate(s: string | undefined): string {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?/.exec(s || '');
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2] || 1) - 1, Number(m[3] || 1));
  return isNaN(+d) ? '' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}
const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);

/** take one named file out of the PDF for good (name list, file entry and the data itself) */
export function removeAttachment(doc: PDFDocument, name: string) {
  const ctx = doc.context;
  const root = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  if (!root) return;
  const gone: PDFRef[] = [];
  const text = (v: unknown) => (v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : '');
  const walk = (node: PDFDict) => {
    const names = node.lookupMaybe(PDFName.of('Names'), PDFArray);
    if (names) {
      for (let i = names.size() - 2; i >= 0; i -= 2) {
        const key = text(names.lookup(i));
        const raw = names.get(i + 1);
        const fs = ctx.lookupMaybe(raw, PDFDict);
        const fname = text(fs?.get(PDFName.of('UF'))) || text(fs?.get(PDFName.of('F')));
        if (key === name || fname === name) {
          names.remove(i + 1); names.remove(i);
          if (raw instanceof PDFRef) gone.push(raw);
          const ef = fs?.lookupMaybe(PDFName.of('EF'), PDFDict);
          const f = ef?.get(PDFName.of('F')); if (f instanceof PDFRef) gone.push(f);
        }
      }
    }
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
    if (kids) for (let i = 0; i < kids.size(); i++) { const k = kids.lookupMaybe(i, PDFDict); if (k) walk(k); }
  };
  walk(root);
  const af = doc.catalog.lookupMaybe(PDFName.of('AF'), PDFArray);
  if (af) for (let i = af.size() - 1; i >= 0; i--) { const r = af.get(i); if (r instanceof PDFRef && gone.some((g) => g.toString() === r.toString())) af.remove(i); }
  for (const r of gone) ctx.delete(r);
}

export class Panels {
  private root: HTMLElement;
  private mode: 'comments' | 'attachments' = 'comments';
  private filter: 'all' | 'notes' | 'marks' = 'all';
  private open = false;
  private mute = 0;
  private pdfItems = new WeakMap<DocTab, { v: number; p: Promise<Item[]> }>();
  private attCache = new WeakMap<DocTab, { v: number; p: Promise<Attached[]> }>();
  private psCount = 0;
  private pdfCount = 0;
  private attCount = 0;
  private sig = '';
  private seq = 0;
  private cseq = 0;

  constructor(private app: App) {
    this.root = $('#cpanel');
    this.root.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.cp-close')) this.hide(); });
  }

  // ---------- show / hide ----------
  show(mode: 'comments' | 'attachments' = this.mode) {
    if (!this.app.active) { toast('Open a PDF first'); return; }
    this.mode = mode; this.open = true;
    this.root.classList.remove('hidden');
    document.body.classList.add('cp-open');
    document.body.classList.remove('side-open');
    this.render(true);
  }
  hide() {
    this.open = false;
    this.root.classList.add('hidden');
    document.body.classList.remove('cp-open');
    this.syncButtons();
  }
  toggle() { if (this.open) this.hide(); else this.show(); }
  get isOpen() { return this.open; }

  /** the document in front changed or was edited: update the badge and the list */
  refresh() {
    void this.updateCounts();
    if (this.mute) return;
    if (!this.app.active) { if (this.open) this.hide(); return; }
    if (this.open) this.render(false);
  }
  /** toolbar buttons: disabled with no document */
  sync() { this.syncButtons(); }

  private syncButtons() {
    const b = document.querySelector('[data-action=comments]') as HTMLButtonElement | null;
    if (b) { b.disabled = !this.app.active; b.classList.toggle('active', this.open && !!this.app.active); }
  }

  // ---------- collecting ----------
  private psItems(tab: DocTab): Item[] {
    const out: Item[] = [];
    for (const [pg, list] of Object.entries(tab.objects)) {
      for (const o of list || []) {
        if (o.type === 'note') out.push({ src: 'ps', kind: 'note', page: Number(pg), box: { x: o.x, y: o.y, w: o.w, h: o.h }, author: 'You', date: '', text: o.text, color: o.color, obj: o });
        else if (o.type === 'markup') {
          const xs = o.rects.map((r) => r.x), ys = o.rects.map((r) => r.y);
          const x = Math.min(...xs), y = Math.min(...ys);
          out.push({ src: 'ps', kind: o.kind, page: Number(pg), box: { x, y, w: Math.max(...o.rects.map((r) => r.x + r.w)) - x, h: Math.max(...o.rects.map((r) => r.y + r.h)) - y }, author: 'You', date: '', text: '', color: o.color, obj: o });
        }
      }
    }
    return out;
  }

  private pdfComments(tab: DocTab): Promise<Item[]> {
    const c = this.pdfItems.get(tab);
    if (c && c.v === tab.version) return c.p;
    const v = tab.version;
    const p = (async () => {
      const out: Item[] = [];
      for (let i = 0; i < tab.pages.length; i++) {
        try {
          const page = await tab.getPage(i);
          const vp = page.getViewport({ scale: 1 });
          for (const a of await page.getAnnotations({ intent: 'display' })) {
            const kind = SUBTYPE[a.subtype];
            if (!kind || !a.rect) continue;
            if ((a.annotationFlags || 0) & (2 | 32)) continue;      // hidden
            const p1 = vp.convertToViewportPoint(a.rect[0], a.rect[1]), p2 = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
            const col = a.color ? `rgb(${a.color[0]},${a.color[1]},${a.color[2]})` : undefined;
            out.push({
              src: 'pdf', kind, page: i,
              box: { x: Math.min(p1[0], p2[0]), y: Math.min(p1[1], p2[1]), w: Math.abs(p2[0] - p1[0]), h: Math.abs(p2[1] - p1[1]) },
              author: a.titleObj?.str || a.title || '', date: pdfDate(a.modificationDate || a.creationDate),
              text: a.contentsObj?.str ?? a.contents ?? '', color: col,
            });
          }
        } catch { /* a page that cannot be read has no comments */ }
      }
      return out;
    })();
    this.pdfItems.set(tab, { v, p });
    return p;
  }

  private attachments(tab: DocTab): Promise<Attached[]> {
    const c = this.attCache.get(tab);
    if (c && c.v === tab.version) return c.p;
    const p = (async () => {
      try {
        const a = await tab.pdf.getAttachments();
        const out: Attached[] = [];
        if (a) for (const [id, info] of a as Map<string, any>) {
          try {
            const c: any = await (tab.pdf as any).getAttachmentContent(id);
            const data = c?.content ?? c;
            if (data) out.push({ name: String(info?.filename || id), bytes: new Uint8Array(data) });
          } catch { /* unreadable attachment: skip */ }
        }
        return out;
      } catch { return []; }
    })();
    this.attCache.set(tab, { v: tab.version, p });
    return p;
  }

  private async updateCounts() {
    const tab = this.app.active;
    const badge = document.querySelector('[data-action=comments] .cbadge') as HTMLElement | null;
    if (!tab) { if (badge) badge.classList.add('hidden'); this.syncButtons(); return; }
    this.psCount = this.psItems(tab).length;
    const mine = ++this.cseq;
    const [pdf, att] = await Promise.all([this.pdfComments(tab), this.attachments(tab)]);
    if (mine !== this.cseq || tab !== this.app.active) return;
    this.pdfCount = pdf.length; this.attCount = att.length;
    const n = this.psCount + this.pdfCount;
    if (badge) { badge.textContent = String(n > 99 ? '99+' : n); badge.classList.toggle('hidden', n === 0); }
    this.syncButtons();
    const t = this.root.querySelector('[data-mode=comments]'); if (t) t.textContent = `Comments (${n})`;
    const u = this.root.querySelector('[data-mode=attachments]'); if (u) u.textContent = `Attachments (${att.length})`;
  }

  // ---------- drawing ----------
  private async render(force: boolean) {
    const tab = this.app.active;
    if (!tab || !this.open) return;
    const mine = ++this.seq;
    const [pdf, att] = await Promise.all([this.pdfComments(tab), this.attachments(tab)]);
    if (mine !== this.seq || !this.open || tab !== this.app.active) return;
    const ps = this.psItems(tab);
    this.psCount = ps.length; this.pdfCount = pdf.length; this.attCount = att.length;
    const sig = JSON.stringify([tab.id, this.mode, this.filter, ps.map((i) => [i.page, i.text, i.kind, (i.obj as any).id]), pdf.length, att.map((a) => a.name + a.bytes.length)]);
    if (!force && sig === this.sig) return;
    this.sig = sig;
    const keepScroll = this.root.querySelector('.cp-body')?.scrollTop || 0;
    this.root.replaceChildren();
    const n = ps.length + pdf.length;
    const head = el('div', 'cp-head');
    const tabs = el('div', 'cp-tabs');
    for (const [m, label] of [['comments', `Comments (${n})`], ['attachments', `Attachments (${att.length})`]] as const) {
      const b = el('button', this.mode === m ? 'on' : '', { 'data-mode': m }, label);
      b.onclick = () => { this.mode = m; this.render(true); };
      tabs.append(b);
    }
    const close = el('button', 'cp-close', { 'aria-label': 'Close the list', title: 'Close' }, icon('close'));
    head.append(tabs, close);
    this.root.append(head);
    const body = el('div', 'cp-body');
    this.root.append(body);
    if (this.mode === 'comments') this.drawComments(body, tab, [...pdf, ...ps]);
    else this.drawAttachments(body, tab, att);
    body.scrollTop = keepScroll;
    this.syncButtons();
  }

  private drawComments(body: HTMLElement, tab: DocTab, items: Item[]) {
    const bar = el('div', 'cp-filter seg');
    for (const [f, label] of [['all', 'All'], ['notes', 'Notes'], ['marks', 'Highlights']] as const) {
      const b = el('button', this.filter === f ? 'sel' : '', { 'data-filter': f }, label);
      b.onclick = () => { this.filter = f; this.render(true); };
      bar.append(b);
    }
    body.append(bar);
    const shown = items.filter((i) => this.filter === 'all' || (this.filter === 'notes' ? isNote(i.kind) : !isNote(i.kind)));
    if (!shown.length) {
      body.append(el('div', 'cp-empty', {}, items.length ? 'Nothing in this group.' : 'No comments yet. Use Note or Highlight on the page and they will be listed here.'));
      return;
    }
    shown.sort((a, b) => a.page - b.page || a.box.y - b.box.y || a.box.x - b.box.x);
    let page = -1;
    for (const it of shown) {
      if (it.page !== page) { page = it.page; body.append(el('div', 'cp-page', {}, `Page ${page + 1}`)); }
      body.append(this.card(tab, it));
    }
  }

  private card(tab: DocTab, it: Item): HTMLElement {
    const c = el('div', 'cp-item', { 'data-kind': it.kind, 'data-src': it.src });
    const top = el('div', 'cp-top');
    const dot = el('span', 'cp-dot ' + it.kind, {}, icon(isNote(it.kind) ? 'note' : it.kind === 'highlight' ? 'highlight' : it.kind === 'underline' ? 'underline' : 'strike'));
    if (it.color && it.color !== 'rgb(0,0,0)') dot.style.setProperty('--c', it.color);
    const who = [KIND_LABEL[it.kind], it.author && it.author, it.date].filter(Boolean).join(' · ');
    top.append(dot, el('span', 'cp-who', {}, esc(who)));
    c.append(top);
    c.onclick = (e) => { if (!(e.target as HTMLElement).closest('textarea,input,button')) this.jump(it); };

    const o = it.obj;
    if (it.src === 'ps' && o && o.type === 'note') {
      const ta = el('textarea', 'cp-text', { rows: '2', 'aria-label': 'Note text' });
      ta.value = o.text;
      ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 4 + 'px'; };
      ta.onchange = () => {
        if (ta.value === o.text) return;
        tab.push(); o.text = ta.value;
        this.quiet(() => this.app.editor.refresh(it.page));
      };
      c.append(ta);
      queueMicrotask(() => ta.oninput?.(null as any));
      const reply = el('div', 'cp-reply');
      const ri = el('input', '', { type: 'text', placeholder: 'Write a reply…', 'aria-label': 'Reply' });
      const rb = el('button', 'btn', {}, 'Reply');
      const send = () => {
        const t = ri.value.trim(); if (!t) return;
        const who = this.app.mobile?.user || 'Me';
        const day = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        tab.push(); o.text = (o.text ? o.text + '\n\n' : '') + `Reply (${who}, ${day}): ${t}`;
        this.app.editor.refresh(it.page);
        this.render(true);
      };
      rb.onclick = send;
      ri.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } e.stopPropagation(); };
      reply.append(ri, rb);
      c.append(reply);
      const del = el('button', 'cp-del', { title: 'Delete this note', 'aria-label': 'Delete this note' }, icon('trash'));
      del.onclick = (e) => { e.stopPropagation(); this.removePs(tab, it); };
      top.append(del);
    } else if (it.src === 'ps' && o) {
      const t = el('div', 'cp-quote', {}, '');
      c.append(t);
      void this.quote(tab, it).then((s) => { if (s) { t.textContent = '“' + s + '”'; } else t.remove(); });
      const del = el('button', 'cp-del', { title: 'Delete this mark', 'aria-label': 'Delete this mark' }, icon('trash'));
      del.onclick = (e) => { e.stopPropagation(); this.removePs(tab, it); };
      top.append(del);
    } else {
      if (it.text) c.append(el('div', 'cp-text ro', {}, esc(it.text)));
      c.append(el('div', 'cp-from', {}, 'Already in the PDF'));
    }
    return c;
  }

  private async quote(tab: DocTab, it: Item): Promise<string> {
    try {
      const pt = await tab.getText(it.page);
      const b = it.box;
      return pt.runs.filter((r) => r.x < b.x + b.w && r.x + r.w > b.x && r.y < b.y + b.h && r.y + r.h > b.y).map((r) => r.str).join(' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    } catch { return ''; }
  }

  /** run an edit without redrawing the list under the person's cursor */
  private quiet(fn: () => void) { this.mute++; try { fn(); } finally { this.mute--; } void this.updateCounts(); }

  private removePs(tab: DocTab, it: Item) {
    const o = it.obj!;
    this.app.editor.select(null);
    tab.push();
    tab.objects[it.page] = (tab.objects[it.page] || []).filter((x) => x !== o);
    this.app.editor.refresh(it.page);
  }

  jump(it: Item) {
    const v = this.app.view; if (!v) return;
    v.scrollToPage(it.page, Math.max(0, it.box.y - 90));
    v.scrollToBox(it.page, it.box);
    const pv = v.pages[it.page];
    if (pv) {
      const f = el('div', 'cflash');
      f.style.cssText = `left:${it.box.x - 3}px;top:${it.box.y - 3}px;width:${Math.max(it.box.w, 10) + 6}px;height:${Math.max(it.box.h, 10) + 6}px`;
      pv.searchLayer.appendChild(f);
      setTimeout(() => f.remove(), 1800);
    }
    if (window.matchMedia(PHONE_QUERY).matches) this.hide();
  }

  // ---------- attachments ----------
  private drawAttachments(body: HTMLElement, tab: DocTab, att: Attached[]) {
    const add = el('button', 'btn primary cp-add', {}, `${icon('clip')}<span>Attach a file…</span>`);
    add.onclick = () => void this.attachFile();
    body.append(add);
    if (!att.length) body.append(el('div', 'cp-empty', {}, 'No files are attached to this PDF. Attached files travel inside the PDF when you save or send it.'));
    for (const a of att) {
      const row = el('div', 'cp-att', { 'data-name': a.name });
      row.append(el('span', 'cp-clip', {}, icon('clip')), el('div', 'cp-ainfo', {}, `<b>${esc(a.name)}</b><small>${esc(fmtSize(a.bytes.length))}</small>`));
      const acts = el('div', 'cp-aacts');
      if (/\.pdf$/i.test(a.name)) {
        const o = el('button', 'btn', { 'data-do': 'open' }, 'Open');
        o.onclick = () => void this.app.openBytes(new Uint8Array(a.bytes), a.name, 'device');
        acts.append(o);
      }
      const s = el('button', 'btn', { 'data-do': 'save' }, 'Save');
      s.onclick = () => { download(new Uint8Array(a.bytes), a.name); };
      const r = el('button', 'btn danger', { 'data-do': 'remove' }, 'Remove');
      r.onclick = () => void this.removeFile(tab, a);
      acts.append(s, r);
      row.append(acts);
      body.append(row);
    }
  }

  private async removeFile(tab: DocTab, a: Attached) {
    const ok = await modal('Remove attached file', `Take <b>${esc(a.name)}</b> out of this PDF? You can undo this.`, [
      { label: 'Cancel', value: 'cancel' }, { label: 'Remove', kind: 'danger', value: 'ok' }]);
    if (ok !== 'ok') return;
    await this.app.runOp(async () => {
      await applyDocChange(tab, (d) => removeAttachment(d, a.name));
      await this.app.rebuildView(tab);
    });
  }

  /** pick any file from the device and put it inside the PDF */
  async attachFile(files?: File[]) {
    const tab = this.app.active; if (!tab) { toast('Open a PDF first'); return; }
    if (!files) {
      const inp = el('input', '', { type: 'file', multiple: '' });
      inp.style.display = 'none'; document.body.appendChild(inp);
      files = await new Promise<File[]>((res) => {
        inp.onchange = () => res([...(inp.files || [])]);
        inp.addEventListener('cancel', () => res([]));
        inp.click();
      });
      inp.remove();
    }
    if (!files.length) return;
    const big = files.filter((f) => f.size > MAX_ATTACH);
    if (big.length) {
      const r = await modal('This file is big', `<b>${esc(big[0].name)}</b> is ${fmtSize(big[0].size)}. Attaching it makes the PDF that much bigger, and it may be slow to save, e-mail or open on a phone.`, [
        { label: 'Cancel', value: 'cancel' }, { label: 'Attach anyway', kind: 'primary', value: 'ok' }]);
      if (r !== 'ok') return;
    }
    const have = new Set((await this.attachments(tab)).map((a) => a.name.toLowerCase()));
    const prepared: { name: string; bytes: Uint8Array; type: string }[] = [];
    for (const f of files) {
      let name = f.name.replace(/[\\/]/g, '_') || 'file';
      const dot = name.lastIndexOf('.');
      const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
      for (let n = 2; have.has(name.toLowerCase()); n++) name = `${stem} (${n})${ext}`;
      have.add(name.toLowerCase());
      prepared.push({ name, bytes: new Uint8Array(await f.arrayBuffer()), type: f.type });
    }
    await this.app.runOp(async () => {
      await applyDocChange(tab, async (d) => {
        for (const p of prepared) {
          await d.attach(p.bytes, p.name, { mimeType: p.type || 'application/octet-stream', creationDate: new Date(), modificationDate: new Date() });
        }
      });
      await this.app.rebuildView(tab);
      toast(prepared.length === 1 ? `Attached ${prepared[0].name}` : `Attached ${prepared.length} files`);
    });
    this.mode = 'attachments';
    if (!this.open) this.show('attachments'); else this.render(true);
  }
}
