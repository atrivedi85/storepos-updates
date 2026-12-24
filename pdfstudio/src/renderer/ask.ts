// "✨ Ask AI": a side panel (a bottom sheet on a phone) to ask about the open PDF or ask for a change to it.
// The words of the needed pages go to the owner's AI computer only when the person asks something (cloud/src/pdf-intent.js).
// A change is shown first and done only after Yes, with the editor's own tools, as ONE step of Undo. Nothing is ever signed,
// sent, e-mailed, printed or saved from here. The conversation lives in memory only and goes when the document is closed.
import type { App } from './app';
import type { DocTab } from './doc';
import type { MarkupObj, TextObj } from './types';
import type { AskAction, AskRequest } from '../shared/ask-ai';
import { appendPdfs, applyDocChange, buildPdf, deletePages, extractPages, reorderPages, rotatePages } from './pdfops';
import { searchDoc, type Hit } from './search';
import { readScanText } from './pdf-editing';
import { startSend } from './esign';
import { isAndroid } from './native';
import { icon } from './icons';
import { $, el, toast, uid } from './util';
import { LIMITS, checkActions, pagesWord, pickPages, readLabel, wantsFields, wantsFiles } from './ask-logic';

interface Plan {
  actions: AskAction[];
  bytes: Uint8Array;                       // the document the answer was about
  fields: { id: number; name: string; type: string }[];
  files: { n: number; tab: DocTab }[];
  places: Map<AskAction, Hit[]>;
  state: 'ask' | 'doing' | 'done' | 'no';
  result?: string;
}
interface Msg {
  who: 'me' | 'ai' | 'err' | 'scan';
  text: string;
  read?: string;
  cites?: number[];
  version?: number;
  notes?: string[];
  plan?: Plan;
  scans?: number[];
  question?: string;
}

const EXAMPLES = ['Summarize this document', 'Find the dates and amounts', 'Explain this page in simpler words', 'Translate this page to Spanish'];
const CONSENT = 'When you ask something, PdfStudio sends your question and the words of the pages it needs (not the file, not pictures of the pages) through this website to the Trivedi POS owner\'s own AI computer. If the form or other open files matter, their box names or file names go too. If you speak, the recording goes to another of the owner\'s AI computers to be turned into words. Your question and the words of your document are not kept and not written in any log. Nobody reads them, and they are not used to train an AI.';

export class AskPanel {
  private logs = new WeakMap<DocTab, Msg[]>();
  private drafts = new WeakMap<DocTab, string>();
  private shown: DocTab | null = null;
  private box!: HTMLElement;
  private list!: HTMLElement;
  private input!: HTMLTextAreaElement;
  private send!: HTMLButtonElement;
  private mic!: HTMLButtonElement;
  private off!: HTMLButtonElement;
  private status: { consent: boolean; voice: boolean } | null = null;
  private waiting = false;
  private pending: string | null = null;    // the question that waits for the Yes to the consent box
  private asking = false;                   // the consent box is showing
  private recorder: { stop(): Promise<{ b64: string; seconds: number }>; cancel(): void } | null = null;
  private micThere = false;
  isOpen = false;

  constructor(private app: App) {
    this.box = $('#askPanel');
    this.build();
  }

  private build() {
    const head = el('div', 'ak-head', {}, '<h2>✨ Ask AI</h2>');
    const close = el('button', 'ak-x', { type: 'button', 'aria-label': 'Close Ask AI', title: 'Close (Esc)' }, icon('close'));
    close.onclick = () => this.close();
    head.append(close);
    this.list = el('div', 'ak-log', { role: 'log', 'aria-live': 'polite', tabindex: '0' });
    const form = el('form', 'ak-form');
    this.input = el('textarea', '', { rows: '2', maxlength: '500', placeholder: 'Ask about this PDF…', 'aria-label': 'Your question' });
    this.input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.close();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
    };
    this.mic = el('button', 'ak-mic hidden', { type: 'button', 'aria-label': 'Speak', title: 'Speak' }, '<svg viewBox="0 0 24 24"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3"/></svg>');
    this.mic.onclick = () => void this.speak();
    this.send = el('button', 'ak-send', { type: 'submit' }, 'Ask');
    form.append(this.input, this.mic, this.send);
    form.onsubmit = (e) => { e.preventDefault(); void this.ask(this.input.value.trim()); };
    this.off = el('button', 'ak-off hidden', { type: 'button' }, 'Turn Ask AI off');
    this.off.onclick = () => void this.setConsent(false);
    this.box.append(head, this.list, form, this.off);
  }

  toggle() { if (this.isOpen) this.close(); else this.open(); }
  open() {
    if (!this.app.active) { toast('Open a PDF first.'); return; }
    this.isOpen = true;
    this.box.classList.remove('hidden');
    document.body.classList.add('asking');
    this.app.panels?.hide();
    this.refresh();
    void this.loadStatus();
    if (!document.documentElement.classList.contains('mob')) this.input.focus();
  }
  close() {
    this.isOpen = false;
    this.recorder?.cancel(); this.recorder = null; this.mic.classList.remove('on');
    this.box.classList.add('hidden');
    document.body.classList.remove('asking');
  }
  /** another document came to the front */
  refresh() {
    if (!this.isOpen) return;
    const t = this.app.active;
    if (!t) { this.close(); return; }
    if (this.shown !== t) {
      if (this.shown) this.drafts.set(this.shown, this.input.value);
      this.input.value = this.drafts.get(t) || '';
      this.shown = t;
    }
    this.draw();
  }

  private log(t: DocTab) {
    let l = this.logs.get(t);
    if (!l) { l = []; this.logs.set(t, l); }
    return l;
  }
  private say(t: DocTab, m: Msg) { this.log(t).push(m); if (this.log(t).length > 40) this.log(t).shift(); this.draw(); }

  private async loadStatus(): Promise<boolean> {
    try {
      const s = await this.app.api.askAi();
      this.status = { consent: s.consent === true, voice: s.voice === true };
    } catch (e: any) {
      const t = this.app.active;
      this.status = null;
      const text = cleanError(e);
      if (t && this.log(t).at(-1)?.text !== text) this.say(t, { who: 'err', text });
      this.draw();
      return false;
    }
    await this.checkMic();
    this.draw();
    return true;
  }

  /** a microphone button only where there is a microphone this program may use (the phone apps may not) */
  private async checkMic() {
    this.micThere = false;
    const w = window as any;
    if (!w.PCSpeech || !w.MediaRecorder || !navigator.mediaDevices?.getUserMedia || isAndroid() || this.app.mobile?.inApp) return;
    try { this.micThere = (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'audioinput'); } catch { /* no button */ }
  }

  private async setConsent(yes: boolean) {
    const t = this.app.active; if (!t) return;
    try {
      await this.app.api.askAi({ consent: yes });
    } catch (e: any) { this.say(t, { who: 'err', text: cleanError(e) }); return; }
    if (this.status) this.status.consent = yes;
    this.asking = false;
    if (!yes) { this.pending = null; this.say(t, { who: 'ai', text: 'Ask AI is off. Nothing is sent. Ask a question any time to turn it on again.' }); return; }
    const q = this.pending; this.pending = null;
    this.draw();
    if (q) void this.ask(q);
  }

  private async speak() {
    const t = this.app.active; if (!t) return;
    if (this.recorder) {
      const r = this.recorder; this.recorder = null;
      this.mic.classList.remove('on'); this.mic.disabled = true;
      try {
        const { b64 } = await r.stop();
        const out = await this.app.api.askAi({ audio: b64 });
        if (out.text) { this.input.value = out.text.slice(0, 500); this.input.focus(); }
        else toast('No words were heard. Try again.');
      } catch (e: any) { toast(cleanError(e), true); }
      finally { this.mic.disabled = false; }
      return;
    }
    if (!this.status?.consent) { this.pending = null; this.asking = true; this.draw(); return; }
    try {
      this.recorder = await (window as any).PCSpeech.record({ onAuto: () => void this.speak() });
      this.mic.classList.add('on');
      toast('Listening. Press the microphone again when you are done.');
      setTimeout(() => { if (this.recorder) void this.speak(); }, 58_000);
    } catch (e: any) { toast(cleanError(e), true); }
  }

  // ---------- asking ----------
  async ask(question: string) {
    const tab = this.app.active;
    if (!tab || !question || this.waiting) return;
    if (!this.status && !(await this.loadStatus())) return;
    if (!this.status!.consent) { this.pending = question; this.asking = true; this.draw(); return; }
    this.waiting = true;
    this.input.value = '';
    this.say(tab, { who: 'me', text: question });
    try { await this.answer(tab, question); }
    catch (e: any) {
      if (!this.input.value) this.input.value = question;   // nothing has to be typed twice
      this.say(tab, { who: 'err', text: cleanError(e) });
    } finally { this.waiting = false; this.draw(); }
  }

  private async answer(tab: DocTab, question: string) {
    const texts: string[] = [];
    for (let i = 0; i < tab.pages.length; i++) texts.push((await tab.getText(i)).text.replace(/[ \t]+/g, ' ').trim());
    const current = tab.currentPage + 1;
    const marked = markedText().slice(0, 2000);
    const picked = pickPages(question, texts, current, marked);
    const wanted = wantsFields(question);
    const fields: NonNullable<AskRequest['fields']> = [], names: Plan['fields'] = [];
    if (wanted) {
      for (const f of tab.formFields) {
        if (f.readOnly || fields.length >= 80 || names.some((x) => x.name === f.name)) continue;
        const options = f.type === 'radio' ? tab.formFields.filter((x) => x.name === f.name).map((x) => String(x.radioValue ?? '')) : f.type === 'check' || f.type === 'text' ? [] : f.options.slice(0, 30);
        const id = fields.length + 1;
        fields.push({ id, type: f.type, page: f.page + 1, name: f.name.slice(0, 100), options });
        names.push({ id, name: f.name, type: f.type });
      }
    }
    // a scan has no words yet: offer to read it first (that reading happens on this device)
    if (!picked.pages.length && picked.scans.length && !fields.length) {
      this.say(tab, { who: 'scan', text: picked.scans.length === 1 ? `Page ${picked.scans[0]} is a picture (a scan), so there are no words to read yet.` : 'These pages are pictures (a scan), so there are no words to read yet.', scans: picked.scans.slice(0, LIMITS.pages), question });
      return;
    }
    const others = wantsFiles(question) ? this.app.tabs.filter((x) => x !== tab).slice(0, 10).map((x, i) => ({ n: i + 1, tab: x })) : [];
    const bytes = tab.bytes;
    const r = await this.app.api.askAi({
      text: question, name: tab.name, pageCount: tab.pages.length, current,
      selected: [...tab.selectedPages].map((i) => i + 1).slice(0, 200), pages: picked.pages,
      picked: marked && picked.pages.some((p) => p.n === current) ? marked : undefined,
      fields: fields.length ? fields : undefined,
      files: others.length ? others.map((o) => ({ n: o.n, name: o.tab.name, pages: o.tab.pages.length })) : undefined,
    });
    const actions = checkActions(r.actions, { question, pageCount: tab.pages.length, fields, files: others.map((o) => o.n) });
    const notes = [...(r.notes || [])].map(String);
    const places = new Map<AskAction, Hit[]>();
    for (let i = actions.length - 1; i >= 0; i--) {
      const a = actions[i];
      if (a.kind !== 'highlight') continue;
      const hits: Hit[] = [], found: string[] = [];
      for (const w of a.words) {
        const h = await searchDoc(tab, w, false);
        if (h.length) { hits.push(...h); found.push(w); } else notes.push(`“${w}” was not found.`);
      }
      a.words = found;
      if (hits.length) places.set(a, hits); else actions.splice(i, 1);
    }
    const sent = new Set(picked.pages.map((p) => p.n));
    this.say(tab, {
      who: 'ai', text: String(r.reply || ''), read: readLabel(picked, tab.pages.length), notes, version: tab.version,
      cites: (r.pages || []).filter((n) => sent.has(n)),
      plan: actions.length ? { actions, bytes, fields: names, files: others, places, state: 'ask' } : undefined,
    });
  }

  // ---------- drawing ----------
  private draw() {
    const tab = this.app.active;
    if (!this.isOpen || !tab) return;
    const l = this.log(tab);
    this.list.replaceChildren();
    if (!l.length && !this.asking) {
      this.list.append(el('p', 'ak-hello', {}, 'Ask about this PDF, or ask for a change, like “delete page 3” or “add page numbers”. You see every change first.'));
      const ex = el('div', 'ak-examples');
      for (const q of EXAMPLES) {
        const b = el('button', 'ak-ex', { type: 'button' }); b.textContent = q;
        b.onclick = () => void this.ask(q);
        ex.append(b);
      }
      this.list.append(ex);
    }
    for (const m of l) this.list.append(this.message(tab, m));
    if (this.asking) this.list.append(this.consentBox());
    if (this.waiting) this.list.append(el('div', 'ak-wait', { role: 'status' }, '<i></i><i></i><i></i> The AI computer is reading…'));
    this.send.disabled = this.waiting;
    this.mic.classList.toggle('hidden', !(this.micThere && this.status?.voice));
    this.off.classList.toggle('hidden', !this.status?.consent);
    // show the start of a new answer (not its end) when it is long
    const last = this.list.lastElementChild as HTMLElement | null;
    if (last) this.list.scrollTop = Math.max(0, Math.min(this.list.scrollHeight, last.offsetTop - 8));
  }

  private consentBox() {
    const box = el('div', 'ak-card ak-consent', { role: 'group', 'aria-label': 'Turn on Ask AI' });
    box.append(el('h3', '', {}, 'Turn on Ask AI?'));
    const p = el('p'); p.textContent = CONSENT; box.append(p);
    const row = el('div', 'ak-row');
    const yes = el('button', 'ak-yes', { type: 'button' }, 'Yes, turn it on'), no = el('button', 'ak-no', { type: 'button' }, 'No');
    yes.onclick = () => { yes.disabled = no.disabled = true; void this.setConsent(true); };
    no.onclick = () => {
      this.asking = false; this.pending = null;
      const t = this.app.active; if (t) this.say(t, { who: 'ai', text: 'Okay, nothing was sent. Everything else in PdfStudio works as before.' });
    };
    row.append(yes, no); box.append(row);
    return box;
  }

  private message(tab: DocTab, m: Msg): HTMLElement {
    const box = el('div', 'ak-msg ak-' + m.who);
    const text = el('div', 'ak-text'); text.textContent = m.text;   // never as HTML: it can quote the document
    if (m.text) box.append(text);
    if (m.who === 'scan') {
      const b = el('button', 'ak-yes', { type: 'button' }, 'Read the words first');
      b.onclick = async () => {
        if (this.app.active !== tab) return;
        b.disabled = true;
        const before = tab.bytes;
        await readScanText(this.app, m.scans!.map((n) => n - 1));
        if (tab.bytes === before) { b.disabled = false; return; }
        this.log(tab).splice(this.log(tab).indexOf(m), 1);
        const last = this.log(tab).at(-1);
        if (last?.who === 'me' && last.text === m.question) this.log(tab).pop();
        void this.ask(m.question!);
      };
      box.append(b, el('p', 'ak-small', {}, 'This happens on your device. It reads English.'));
    }
    if (m.cites?.length) {
      const row = el('div', 'ak-cites', {}, '<span>From:</span>');
      const stale = m.version !== tab.version;
      for (const n of m.cites) {
        const b = el('button', 'ak-page', { type: 'button' }, `Page ${n}`);
        b.disabled = stale;
        b.onclick = () => this.goto(n);
        row.append(b);
      }
      if (stale) row.append(el('small', '', {}, '(the pages changed since)'));
      box.append(row);
    }
    if (m.read) { const r = el('p', 'ak-small ak-read'); r.textContent = m.read; box.append(r); }
    for (const n of m.notes || []) { const p = el('p', 'ak-note'); p.textContent = n; box.append(p); }
    if (m.plan) box.append(this.card(tab, m.plan));
    return box;
  }

  private goto(n: number) {
    this.app.view?.scrollToPage(n - 1);
    if (document.documentElement.classList.contains('mob')) { this.close(); toast(`Page ${n}. Tap ✨ to go back to your answer.`); }
  }

  private card(tab: DocTab, plan: Plan) {
    const danger = plan.actions.some((a) => a.kind === 'delete');
    const box = el('div', 'ak-card' + (danger ? ' danger' : ''), { role: 'group', 'aria-label': 'Change to confirm' });
    box.append(el('h3', '', {}, plan.state === 'done' ? 'Done' : plan.state === 'no' ? 'Not done' : danger ? '⚠ This removes pages' : 'Do this?'));
    const ul = el('ul');
    for (const a of plan.actions) { const li = el('li'); li.textContent = describe(a, plan, tab); ul.append(li); }
    box.append(ul);
    if (plan.state === 'ask' || plan.state === 'doing') {
      const hint = danger ? 'The pages leave this document. Undo brings them back until you close it.' : plan.actions.every((a) => a.kind === 'sign') ? 'Nothing is signed or sent for you.'
        : plan.actions.every((a) => a.kind === 'extract') ? 'This document stays as it is.' : 'Undo takes it back. Nothing is saved until you press Save.';
      box.append(el('p', 'ak-small', {}, hint));
      const row = el('div', 'ak-row');
      const yes = el('button', 'ak-yes' + (danger ? ' red' : ''), { type: 'button' }, danger ? 'Yes, delete' : 'Yes, do it'), no = el('button', 'ak-no', { type: 'button' }, 'No');
      yes.disabled = no.disabled = plan.state === 'doing';
      yes.onclick = () => void this.apply(tab, plan);
      no.onclick = () => { plan.state = 'no'; this.draw(); };
      row.append(yes, no); box.append(row);
    } else if (plan.result) { const p = el('p', 'ak-small'); p.textContent = plan.result; box.append(p); }
    return box;
  }

  // ---------- doing it (only after Yes) ----------
  async apply(tab: DocTab, plan: Plan) {
    if (plan.state !== 'ask' || this.app.active !== tab) return;
    if (this.app.busy) { toast('One moment, something else is still running.'); return; }
    if (tab.bytes !== plan.bytes) { plan.state = 'no'; plan.result = 'The document changed after this answer. Please ask again.'; this.draw(); return; }
    plan.state = 'doing'; this.draw();
    let ok = false, copy: { bytes: Uint8Array; name: string } | null = null, sign: 'me' | 'others' | null = null, changed = false;
    await this.app.runOp(async () => {
      const before = tab.snapshot(), past = tab.past.slice(), future = tab.future.slice(), dirty = tab.dirty, start = tab.bytes;
      const touch = () => { if (!changed) { tab.push(); changed = true; } };
      const order = ['highlight', 'fill', 'rotate', 'delete', 'move', 'merge', 'page_numbers', 'watermark', 'extract', 'sign'];
      try {
        for (const a of [...plan.actions].sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind))) {
          if (a.kind === 'highlight') {
            touch();
            const byPage = new Map<number, MarkupObj['rects']>();
            for (const h of plan.places.get(a) || []) { const l = byPage.get(h.page) || []; l.push(h.box); byPage.set(h.page, l); }
            for (const [page, rects] of byPage) tab.objectsOn(page).push({ id: uid(), type: 'markup', kind: 'highlight', color: this.app.editor.opt.hl, rects });
          } else if (a.kind === 'fill') {
            touch();
            for (const f of a.fields) { const box = plan.fields.find((x) => x.id === f.field); if (box) tab.formValues[box.name] = f.value; }
          } else if (a.kind === 'rotate') {
            await applyDocChange(tab, (d) => rotatePages(d, a.pages.map((n) => n - 1), a.degrees)); changed = true;
          } else if (a.kind === 'delete') {
            await applyDocChange(tab, (d) => deletePages(d, a.pages.map((n) => n - 1))); changed = true;
            tab.selectedPages.clear(); tab.currentPage = Math.min(a.pages[0] - 1, tab.pages.length - 1);
          } else if (a.kind === 'move') {
            await applyDocChange(tab, (d) => { reorderPages(d, a.pages.map((n) => n - 1), a.after); }); changed = true;
            tab.selectedPages.clear();
          } else if (a.kind === 'merge') {
            const files: Uint8Array[] = [];
            for (const n of a.files) {
              const other = plan.files.find((x) => x.n === n)?.tab;
              if (!other || !this.app.tabs.includes(other)) throw new Error('One of those files was closed. Ask again.');
              files.push((await buildPdf(other)).bytes);
            }
            await applyDocChange(tab, (d) => appendPdfs(d, files)); changed = true;
          } else if (a.kind === 'page_numbers') { touch(); addPageNumbers(tab, a); }
          else if (a.kind === 'watermark') { touch(); addWatermark(tab, a.text, a.pages); }
          else if (a.kind === 'extract') copy = { bytes: await extractPages(tab, a.pages.map((n) => n - 1)), name: tab.name.replace(/\.pdf$/i, '') + '_extract.pdf' };
          else if (a.kind === 'sign') sign = a.who;
        }
        // everything done with one Yes is one step of Undo
        if (changed) { tab.past = [...past, before]; tab.future = []; tab.dirty = true; }
        ok = true;
      } catch (e) {
        if (changed) { await tab.restore(before); tab.past = past; tab.future = future; tab.dirty = dirty; }
        throw e;
      } finally {
        if (changed) { if (tab.bytes !== start) await this.app.rebuildView(tab); else this.app.editor.refresh(); this.app.onDocChanged(); }
      }
    });
    if (!ok) { plan.state = 'no'; plan.result = 'That did not work, so the document was left as it was.'; this.draw(); return; }
    plan.state = 'done';
    plan.result = changed ? 'Undo takes it back. Press Save to keep it.' : copy ? 'Opened as a new copy. It is not saved yet.' : '';
    this.draw();
    const c = copy as { bytes: Uint8Array; name: string } | null, s = sign as 'me' | 'others' | null;
    if (c) await this.app.openBytes(c.bytes, c.name, 'new');
    if (s) { this.close(); if (s === 'me') void this.app.sign('signature'); else void startSend(this.app); }
  }
}

const cleanError = (e: any) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** the words the person has selected on the page, if any */
function markedText(): string {
  const s = window.getSelection();
  if (!s || s.isCollapsed || !s.anchorNode) return '';
  return (s.anchorNode.parentElement?.closest('.textLayer') ? s.toString() : '').replace(/\s+/g, ' ').trim();
}

const WHERE = { 'bottom-center': 'at the bottom middle', 'bottom-right': 'at the bottom right', 'top-right': 'at the top right' };

/** one plain line that says exactly what will change */
export function describe(a: AskAction, plan: Plan, tab: DocTab): string {
  const total = tab.pages.length;
  const which = (p: number[]) => (p.length === total && total > 1 ? `all ${total} pages` : pagesWord(p));
  // once done, the page count of the document is no longer the one before: say only what was done
  const was = plan.state === 'ask';
  switch (a.kind) {
    case 'rotate': return `Turn ${which(a.pages)} ${a.degrees === 180 ? 'upside down' : a.degrees > 0 ? 'to the right' : 'to the left'}`;
    case 'delete': return `Delete ${pagesWord(a.pages)} (${a.pages.length} page${a.pages.length === 1 ? '' : 's'})` + (was ? `: ${total} pages become ${total - a.pages.length}` : '');
    case 'move': return `Move ${pagesWord(a.pages)} ${a.after === 0 ? 'to the start' : `to after page ${a.after}`}`;
    case 'extract': return `Make a new PDF from ${pagesWord(a.pages)}`;
    case 'merge': {
      const f = a.files.map((n) => plan.files.find((x) => x.n === n)!.tab);
      return `Add ${f.map((t) => `“${t.name}” (${t.pages.length} page${t.pages.length === 1 ? '' : 's'})`).join(' and ')} at the end`;
    }
    case 'page_numbers': {
      const first = a.format === 'page n' ? `Page ${a.start}` : a.format === 'n of total' ? `${a.start} of ${total + a.start - 1}` : String(a.start);
      return `Add page numbers ${WHERE[a.where]} of every page, starting with “${first}”`;
    }
    case 'watermark': return `Put a light “${a.text}” watermark across ${which(a.pages)}`;
    case 'highlight': {
      const hits = plan.places.get(a) || [];
      const pages = [...new Set(hits.map((h) => h.page + 1))].sort((x, y) => x - y);
      return `Highlight ${a.words.map((w) => `“${w}”`).join(', ')}: ${hits.length} place${hits.length === 1 ? '' : 's'} on ${pagesWord(pages)}`;
    }
    case 'fill': return `Fill ${a.fields.length} form box${a.fields.length === 1 ? '' : 'es'}: ` + a.fields.map((f) => {
      const box = plan.fields.find((x) => x.id === f.field)!;
      return `${box.name} = ${f.value === true ? 'ticked' : f.value === false ? 'not ticked' : `“${f.value}”`}`;
    }).join('; ');
    case 'sign': return a.who === 'me' ? 'Open the signing screen, so you can draw and place your signature' : 'Open “Send for signature”, where you choose who signs and press Send yourself';
  }
}

let meter: CanvasRenderingContext2D | null = null;
function widthOf(text: string, size: number) {
  meter ||= document.createElement('canvas').getContext('2d');
  meter!.font = `${size}px Helvetica, Arial, sans-serif`;
  return meter!.measureText(text).width;
}
const textObj = (x: number, y: number, text: string, size: number, color: string): TextObj =>
  ({ id: uid(), type: 'text', x, y, w: widthOf(text, size) + 2, h: size * 1.2, text, size, color, font: 'helv', bold: false, italic: false });

/** page numbers are ordinary text boxes, so they can be moved or removed like any other */
function addPageNumbers(tab: DocTab, a: Extract<AskAction, { kind: 'page_numbers' }>) {
  const size = 11, last = a.start + tab.pages.length - 1;
  tab.pages.forEach((p, i) => {
    const n = a.start + i, text = a.format === 'page n' ? `Page ${n}` : a.format === 'n of total' ? `${n} of ${last}` : String(n);
    const w = widthOf(text, size);
    const x = a.where === 'bottom-center' ? (p.w - w) / 2 : p.w - w - 28;
    tab.objectsOn(i).push(textObj(x, a.where === 'top-right' ? 18 : p.h - 30, text, size, '#222222'));
  });
}
function addWatermark(tab: DocTab, text: string, pages: number[]) {
  for (const n of pages) {
    const p = tab.pages[n - 1];
    let size = 96;
    while (size > 14 && widthOf(text, size) > p.w * 0.82) size -= 2;
    tab.objectsOn(n - 1).push({ ...textObj((p.w - widthOf(text, size)) / 2, p.h / 2 - size * 0.6, text, size, '#7a7f8c'), opacity: 0.3 });
  }
}
