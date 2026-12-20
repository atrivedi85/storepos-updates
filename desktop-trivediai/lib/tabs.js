'use strict';
// The list of tabs in the browser on the right (Dec 19 2026). Pure bookkeeping, no Electron: main.js keeps one view per tab.
// A tab is { id, kind: 'web' | 'preview', url, title, favicon, key, src }.  key = what makes a preview tab "the same page" (its page name).
// src = 'code' for a preview that Code mode opened (a project file or a localhost address); its key is made by codeKey().
const MAX_TABS = 12;
const START_URL = 'https://www.google.com/';

class Tabs {
  constructor(opts) {
    const o = opts || {};
    this.max = o.max || MAX_TABS; this.list = []; this.activeId = null; this.seq = 0;
  }
  get(id) { return this.list.find(t => t.id === id) || null; }
  active() { return this.get(this.activeId); }
  index(id) { return this.list.findIndex(t => t.id === id); }
  get full() { return this.list.length >= this.max; }

  // Opens a tab. Returns the new tab, or null when 12 are open (evict:true closes the oldest PREVIEW tab to make room; null when there is none).
  // The second item says which tab was closed to make room (so the caller can close its view).
  open(o) {
    const a = o || {}; let evicted = null;
    if (this.full) {
      if (!a.evict) return null;
      // only a page-preview tab may be closed to make room (the oldest one that is not shown, else the shown one if it is a preview); an ordinary tab is never closed silently
      evicted = this.list.find(t => t.kind === 'preview' && t.id !== this.activeId) || this.list.find(t => t.kind === 'preview' && t.id === this.activeId) || null;
      if (!evicted) return null;
      this.list.splice(this.index(evicted.id), 1);
    }
    const tab = { id: 't' + (++this.seq), kind: a.kind === 'preview' ? 'preview' : 'web', url: String(a.url || ''), title: String(a.title || ''), favicon: '', key: a.key == null ? '' : String(a.key), src: a.src === 'code' ? 'code' : '' };
    // a new tab goes next to the one that opened it (like Chrome); otherwise at the end
    const at = a.after ? this.index(a.after) : -1;
    if (at >= 0) this.list.splice(at + 1, 0, tab); else this.list.push(tab);
    if (a.activate !== false || !this.activeId) this.activeId = tab.id;
    this.evicted = evicted;
    return tab;
  }
  // The preview tab that shows this page name, if any (so "make the header blue" reloads that tab).
  findPreview(key) { return this.list.find(t => t.kind === 'preview' && t.key === String(key)) || null; }
  // Closes a tab. When it was the shown one, the one to its right (else left) is shown. Returns { closed, active } ; active is null when no tabs are left.
  close(id) {
    const i = this.index(id); if (i < 0) return null;
    const [closed] = this.list.splice(i, 1);
    if (this.activeId === id) { const n = this.list[i] || this.list[i - 1] || null; this.activeId = n ? n.id : null; }
    return { closed, active: this.active() };
  }
  activate(id) { if (!this.get(id)) return null; this.activeId = id; return this.active(); }
  step(dir) {   // next (+1) / previous (-1), round the ends
    if (!this.list.length) return null;
    const i = Math.max(0, this.index(this.activeId)); return this.activate(this.list[(i + dir + this.list.length) % this.list.length].id);
  }
  next() { return this.step(1); }
  prev() { return this.step(-1); }
  update(id, patch) { const t = this.get(id); if (t) Object.assign(t, patch); return t; }

  // What is remembered between runs: the addresses of the ordinary web tabs only (never the pages the chat wrote), and which one was shown.
  serialize() {
    const web = this.list.filter(t => t.kind === 'web' && /^https?:\/\//i.test(t.url));
    const act = web.findIndex(t => t.id === this.activeId);
    return { tabs: web.map(t => ({ url: t.url.slice(0, 2000), title: String(t.title || '').slice(0, 120) })), active: act >= 0 ? act : 0 };
  }
}
// What makes two Code-mode previews "the same page" (so the second one reloads the first one's tab): a project file by its address,
// a local server by its host and port. Anything else (not a file: page or http(s)://localhost / 127.0.0.1) is not a Code preview: ''.
function codeKey(url) {
  try {
    const u = new URL(String(url));
    if (u.protocol === 'file:') return 'code:' + u.protocol + '//' + u.pathname.toLowerCase();
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]')) return 'code:' + u.host.toLowerCase();
  } catch (e) { /* not an address */ }
  return '';
}
// Reads what serialize() wrote (or anything odd from the disk) into a clean list: only http(s) addresses, at most max of them.
function cleanSaved(data, max) {
  const m = max || MAX_TABS, out = { tabs: [], active: 0 };
  if (!data || !Array.isArray(data.tabs)) return out;
  for (const t of data.tabs) {
    if (out.tabs.length >= m) break;
    const url = t && typeof t.url === 'string' ? t.url.trim() : '';
    if (/^https?:\/\//i.test(url) && url.length <= 2000) out.tabs.push({ url, title: typeof t.title === 'string' ? t.title.slice(0, 120) : '' });
  }
  const a = Number(data.active); out.active = Number.isInteger(a) && a >= 0 && a < out.tabs.length ? a : 0;
  return out;
}
// Builds a Tabs from saved data; { tabs, shownIndex } or an empty model when nothing usable was saved.
function restore(data, max) {
  const c = cleanSaved(data, max), t = new Tabs({ max }), made = [];
  for (const s of c.tabs) made.push(t.open({ url: s.url, title: s.title, activate: false }));
  if (made.length) t.activate(made[c.active].id);
  return t;
}
module.exports = { Tabs, cleanSaved, restore, codeKey, MAX_TABS, START_URL };
