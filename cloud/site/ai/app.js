/* TrivediAI chat page (trivedipos.com/ai). Server: cloud/src/ai.js (/api/tai/*). Chats are saved in the person's own account
   (/api/tai/chats*, Dec 16 2026), so they show on every computer and phone they sign in on. Older chats kept in this browser are
   moved into the account once. */
(() => {
'use strict';
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/></svg>';
const CK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
let tasks = [], unreadIds = new Set(), schedEdit = null, schedMax = 10;   // scheduled tasks (Dec 19 2026), chats a task wrote into that were not opened yet
let ST = null, chats = [], cur = null, busy = null, KEY = 'tai.chats', projects = [], newProj = '', shut = {}, pics = [];   // pics: pictures for the next chat question (read by the picture reader)
const BIG = {};   // message time -> the full-size pictures of that question, while the page is open (the chat keeps small copies)
const I = {
  bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3L5 14h6l-1 7 8-11h-6z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>', chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 118 8H4l2.3-2.6A8 8 0 014 12z"/></svg>',
  folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>', caret: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>', stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/></svg>', pen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>', clip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.6-8.6a3.7 3.7 0 015.2 5.2l-8.6 8.6a1.8 1.8 0 01-2.6-2.6l8-8"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 5.5A1.5 1.5 0 0013.5 4H6a2 2 0 00-2 2v7.5A1.5 1.5 0 005.5 15"/></svg>',
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5l4.5 4v-13l-4.500 4zM15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 7.5l4-4 4 4M6 11v7a2 2 0 002 2h8a2 2 0 002-2v-7"/></svg>',
  again: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 11-2.2-5.3M19.5 3.5v4h-4"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18.5" cy="12" r="1.4" fill="currentColor"/></svg>',
  flag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4M5 5h11l-2 3.5 2 3.5H5"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  chev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  image: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M5 18l5-5 3.5 3.500L17 13l3.500 3.500"/></svg>',
  film: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M10 9.5v5l4.5-2.5z"/></svg>',
  ad: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h3l8 4V6l-8 4zM18.500 9.500a3.500 3.500 0 010 5M7 14l1.500 5h2.500"/></svg>',
  page: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7a2 2 0 01-2-2V5a2 2 0 012-2zM14 3v5h5M9 13h6M9 17h6"/></svg>',
  globe: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c3 3 3 14 0 17M12 3.500c-3 3-3 14 0 17"/></svg>',
  screen: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M9 21h6M12 17v4"/></svg>',
  code: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/></svg>',
  cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13" r="3.5"/></svg>',
};
try { shut = JSON.parse(localStorage.getItem('tai.shut') || '{}') || {}; } catch (e) { /* none */ }
/* ----- Where the page is running (Dec 21 2026) -----
   "In app" = shown inside the owner's own Android / iPhone app. Any ONE of these says so:
     1. the address has ?inapp=1 (remembered for the rest of the visit),
     2. the browser name (user agent) has "TrivediApp" (both apps send "TrivediApp/<version>"),
     3. the app set window.trivediApp before the page loaded.
   In app the page hides what the app already shows (account button, brand, app download links).
   The app may set the CSS variable --app-bottom-inset (for example "56px") on <html> when its own bar covers the bottom of the page.
   Hooks for the app: window.trivediAI (see hooks() below). "Phone" = a window 600 px wide or less (class "ph" on <html>). */
const ROOT = document.documentElement;
function inAppNow() {
  let v = false;
  try { if (/[?&]inapp=1(&|$)/.test(location.search)) { v = true; sessionStorage.setItem('tai.inapp', '1'); } else v = sessionStorage.getItem('tai.inapp') === '1'; } catch (e) { /* private mode */ }
  return v || !!window.trivediApp || /\bTrivediApp\b/.test(navigator.userAgent || '');
}
const INAPP = inAppNow();
const media = q => (window.matchMedia ? window.matchMedia(q) : null);
// a phone turned sideways is still a phone: short touch screen whose shorter side is small (tablets and computer windows are not)
const SIDEWAYS = '(pointer: coarse) and (max-height: 500px) and (max-device-width: 500px), (pointer: coarse) and (max-height: 500px) and (max-device-height: 500px)';
const PHONE_Q = media('(max-width: 600px), ' + SIDEWAYS), NARROW_Q = media('(max-width: 860px), ' + SIDEWAYS);
const phone = () => !!(PHONE_Q && PHONE_Q.matches), narrow = () => !!(NARROW_Q && NARROW_Q.matches);
const pageClasses = () => { ROOT.classList.toggle('inapp', INAPP); ROOT.classList.toggle('ph', phone()); };
pageClasses();
const focusQ = () => { const q = $('#q'); if (q && !phone() && !INAPP) q.focus(); };   // on a phone the keyboard only opens when the person taps the box
const eyesOn = () => !!(ST && (ST.models || []).some(m => /(^|[-:_])vl\b|vision|llava/i.test(m.name)));   // the picture reader is on the Mac
let mode = 'chat', picked = false, attach = null, more = [], docs = [], shape = 'auto', secs = 5;   // attach: the first picture/video (or the ad recording); more: up to 7 more pictures; docs: files read into a chat question   // pictures and video (site owner): what the next message makes
const PIECE = 4 * 1024 * 1024, PIC = /\.(jpe?g|jfif|png|webp|heic|heif|avif|gif|bmp|tiff?)$/i, VID = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
const fileUrl = (job, kind, dl) => '/api/tai/file?job=' + encodeURIComponent(job) + (['source', 'pdf', 'preview', 'previewHtml'].includes(kind) ? '&kind=' + kind : '') + (dl ? '&dl=1' : '');
const mmss = ms => { const t = Math.max(0, Math.round(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const mediaOn = () => !!(ST && ST.media);   // pictures and video; the Ad button also needs ST.ad (adOn)
const adOn = () => mediaOn() && !!ST.ad;
const docOn = () => !!(ST && ST.online && ST.doc);   // Document mode: Word, Excel, PowerPoint and PDF files; for everyone with TrivediAI chat
let docCtx = '';   // the words of files attached for "Try again"
const DESKTOP_LIVE = true;   // the "Desktop app" link in the sidebar footer (Dec 19 2026: owner OK'd; installer is on the release trivediai-desktop-latest)
const deskOn = () => !!(window.trivediDesktop && window.trivediDesktop.start);   // inside the TrivediAI Desktop app (Windows): the Browser mode works the browser on the right
const deskAllowed = () => deskOn() && !!(ST && ST.desk && ST.desk.allowed);   // Browser and Computer mode: the owner, and logins with the "desktop helpers" switch (Dec 19 2026)
const compOn = () => deskAllowed() && !!(window.trivediDesktop.computer && window.trivediDesktop.computer.start);   // Computer mode: the AI sees the whole screen and uses the mouse and keyboard on this PC
const filesOn = () => deskAllowed() && !!(window.trivediDesktop.files && window.trivediDesktop.files.start);   // Files mode: the AI works with files and folders on this PC, only in the folders the person chose (same switch as Browser and Computer)
const modesOn = () => mediaOn() || deskAllowed() || buildOn();
const buildOn = () => deskOn() && !!(ST && ST.build && ST.build.allowed) && !!(window.trivediDesktop.code && window.trivediDesktop.code.start);   // Code mode inside the Windows app: the AI builds a website or small app in a folder on this PC (only for people the owner turned it on for)
const codeOn = () => false;   // Code mode moved to its own page, /ai/code (owner, Dec 16 2026: keep code changes apart from chats); old code cards in chats still show

async function api(method, path, body) {
  const r = await fetch('/api/tai/' + path, { method, credentials: 'same-origin', headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    .catch(() => { throw new Error('No internet connection. Check it and try again.'); });   // not the browser's "Failed to fetch"
  let d = {}; try { d = await r.json(); } catch (e) { /* none */ }
  if (!r.ok) throw Object.assign(new Error(d.error || 'Error ' + r.status), { status: r.status }); return d;
}
// A chat is { id, title, upd, msgs }; msgs is null until the chat is opened (then it is fetched from the account).
const fixMsgs = msgs => { for (const m of msgs || []) { if (m.src && /^blob:/.test(m.src.local || '')) m.src.local = ''; if (m.wait) { m.wait = false; if (!m.content && !m.error) m.error = 'The answer was cut off when the page closed. Ask again.'; } if (m.media && (m.media.state === 'uploading' || m.media.state === 'rewriting')) { m.media.state = 'failed'; m.media.error = 'This was cut off when the page closed. Try again.'; } } return msgs; };
const cleanMsgs = msgs => JSON.parse(JSON.stringify(msgs, (k, v) => (k === 'big' || k === 'diff' || k === 'diffOpen' || k === 'pct' || (k === 'local' && /^blob:/.test(v || '')) ? undefined : v)));
const saved = {};             // chat id -> what the account holds now (to send only chats that changed)
let saveT = null, saving = false, saveErr = '';
async function load() {
  try { const r = await api('GET', 'chats'); chats = (r.chats || []).map(c => ({ id: c.id, title: c.title, upd: c.upd, proj: c.proj || '', msgs: null })); projects = r.projects || []; unreadIds = new Set((r.chats || []).filter(c => c.unread).map(c => c.id)); }
  catch (e) { chats = []; saveErr = 'Your saved chats could not be loaded (' + e.message + '). Reload the page to try again.'; }
  let old = []; try { old = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { /* none */ }
  if (Array.isArray(old) && old.length && !saveErr) {      // chats from before they were saved in the account: move them in, once
    for (const c of old.reverse()) if (c && c.id && Array.isArray(c.msgs) && !chats.some(x => x.id === c.id)) chats.unshift({ id: c.id, title: title(c), msgs: fixMsgs(c.msgs), moved: true });
    save(true);
  }
}
let loadingId = '';   // the chat that is being fetched (a placeholder is on screen)
const SKEL = '<div class="skel" role="status" aria-label="Loading the chat"><i class="u"></i><i></i><i></i><i class="s"></i><i class="u s"></i><i></i><i class="s"></i></div>';
async function openChat(c) {
  loadingId = '';
  if (!c.msgs || unreadIds.has(c.id)) {
    if (!c.msgs) { loadingId = c.id; const col = $('#col'); col.dataset.key = ''; col._parts = null; col.innerHTML = SKEL; drawTitle(String(title(c)).slice(0, 80), ''); $('#jump').hidden = true; }
    const want = loadingId;
    try {
      const r = await api('GET', 'chats/one?id=' + encodeURIComponent(c.id));
      if (!c.msgs) { c.msgs = fixMsgs(r.msgs || []); saved[c.id] = JSON.stringify(cleanMsgs(c.msgs)); } else mergeSrv(c, fixMsgs(r.msgs || []));
      unreadIds.delete(c.id);
    }
    catch (e) { if (want && loadingId !== want) return; loadingId = ''; drawThread(); alert(e.message); return; }
    if (want && loadingId !== want) return;   // the person went somewhere else while it loaded
  }
  loadingId = ''; cur = c; drawChats(); drawThread(); if (mediaOn() || docOn()) watch();
}
const gone = [];   // chats the server erased (password or two-step reset): taken off this page too
function dropErased(list) {
  chats = chats.filter(c => !list.includes(c)); list.forEach(c => delete saved[c.id]);
  const open = list.includes(cur); if (open) cur = null;
  drawChats(); if (open) drawThread();
  alert('A chat that used your e-mail or calendar was erased because your password or two-step sign-in was reset.');
}
function save(now) { clearTimeout(saveT); saveT = setTimeout(flush, now ? 0 : 700); }
async function flush() {
  if (saving) return save();
  saving = true;
  try {
    for (const c of chats) {
      if (!c.msgs || !c.msgs.length) continue;
      const body = cleanMsgs(c.msgs), j = JSON.stringify(body);
      if (saved[c.id] === j) continue;
      const r = await api('POST', 'chats/save', { id: c.id, title: title(c).slice(0, 120), msgs: body, project: c.proj || '' });
      saved[c.id] = j; c.moved = false;
      if (r.erased) gone.push(c);
    }
    if (gone.length) dropErased(gone.splice(0));
    if (!chats.some(c => c.moved)) try { localStorage.removeItem(KEY); } catch (e) { /* none */ }
    if (saveErr) { saveErr = ''; drawStatus(); }
  } catch (e) { saveErr = 'Not saved to your account yet (' + e.message + '). Trying again…'; drawStatus(); setTimeout(() => save(), 10000); }
  saving = false;
}
addEventListener('pagehide', () => { for (const c of chats) { if (!c.msgs || !c.msgs.length) continue; const body = cleanMsgs(c.msgs), j = JSON.stringify(body); if (saved[c.id] !== j && j.length < 60000) fetch('/api/tai/chats/save', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'x-ld': '1', 'content-type': 'application/json' }, body: JSON.stringify({ id: c.id, title: title(c).slice(0, 120), msgs: body, project: c.proj || '' }) }); } });

/* ----- answer text -> safe HTML: code blocks with a Copy button, `code`, **bold**, headings, lists ----- */
function link(m, t, u, bare) { let tail = ''; if (bare) { const x = /[.,;:!?]+$/.exec(bare); if (x) { tail = x[0]; bare = bare.slice(0, -tail.length); } u = bare; t = bare.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60); } return '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + t + '</a>' + tail; }
function inline(s) { return esc(s).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()\]]+)/g, link); }   /* links open in a new tab (web search answers end with "Sources:") */
/* Dec 19 2026: while a page / file is being written the chat shows a small working card, not the code; the finished card has a folded "Show code".
   Dec 21 2026 (owner: "no need to see all this coding"): EVERY code block of FOLD_LINES lines or more is folded into one dark card (title, line
   count, Show code, Copy, Download, and Open website for a web page). The "Show code in answers" switch under the message box un-folds them all. */
const FOLD_LINES = 8, OPENED = new Map();   // OPENED: blocks the person opened or closed by hand (the answer is redrawn while it streams)
let showCode = false; try { showCode = localStorage.getItem('tai.showCode') === '1'; } catch (e) { /* none */ }
const BAR = '<div class="cprog" aria-hidden="true"><i></i></div>';
const hash = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return h.toString(36) + t.length.toString(36); };
const lineCount = code => (code ? code.split('\n').length : 0);
const linesWord = n => n + ' line' + (n === 1 ? '' : 's');
function codeKind(head, code) {   // the block's first line and its text -> what to call it, and the file ending for Download
  const l = (String(head || '').split(/\s+/)[0] || '').toLowerCase();
  if (/^(html?|webpage)$/.test(l) || (!l && /<(html|body)[\s>]/i.test(code))) return { title: 'Website code', lang: 'HTML', ext: '.html', page: /<(html|body)[\s>]/i.test(code) || l === 'webpage' };
  const k = { css: ['CSS', '.css'], js: ['JavaScript', '.js'], javascript: ['JavaScript', '.js'], jsx: ['JavaScript', '.js'], py: ['Python', '.py'], python: ['Python', '.py'] }[l];
  if (k) return { title: k[0] + ' code', lang: k[0], ext: k[1] };
  if (l === 'text' || l === 'txt') return { title: 'Text', lang: '', ext: '.txt' };
  return { title: 'Code', lang: l.slice(0, 20), ext: '.txt' };
}
function codeDetails(code) {
  const k = hash(code), open = OPENED.has(k) ? OPENED.get(k) : showCode;
  return '<details class="fcode"' + (open ? ' open' : '') + '><summary data-ck="' + k + '"><span class="sh">Show code</span><span class="hd">Hide code</span></summary><pre><code>' + esc(code) + '</code></pre></details>';
}
// the dark card for one finished block; f: its entry in FILES (the buttons work from it)
function codeCard(f, info, code) {
  const n = lineCount(code), btn = (label, attr) => '<button type="button" class="cbtn" ' + attr + ' data-fk="' + f.id + '">' + label + '</button>';
  return '<div class="ccard"><div class="chead"><span aria-hidden="true">📄</span><b>' + esc(info.title) + '</b><span>' + (info.lang && !info.title.startsWith(info.lang) ? ' · ' + esc(info.lang) : '') + ' · ' + linesWord(n) + '</span></div>' +
    '<div class="cacts">' + codeDetails(code) + btn('Copy', 'data-fact="copy"') + (info.ext === '.html' ? btn('Download .html', 'data-fact="html"') : btn('Download', 'data-fact="dl"')) +
    (info.page ? btn(info.openLabel || 'Open website', 'data-fact="open"') : '') + '</div></div>';
}
function blockCard(head, code) {
  const info = codeKind(head, code), name = info.ext === '.html' ? 'website.html' : 'code' + info.ext, k = 'code|' + name + '|' + code;
  if (!FILES.has(k)) FILES.set(k, { id: 'f' + FILES.size, kind: 'code', name, ext: info.ext, body: code });
  return codeCard(FILES.get(k), info, code);
}
function writingCard(head, code) {
  const info = codeKind(head, code);
  return '<div class="ccard writing"><div class="chead"><span aria-hidden="true">📄</span><b>Writing code… ' + linesWord(lineCount(code)) + '</b><span>' + (info.lang ? ' · ' + esc(info.lang) : '') + '</span></div>' + BAR + '</div>';
}
function workCard(head, code) {   // a page or a file being written (not plain code)
  const fm = /^(document|sheet|pdfedit|webpage|html?|csv|xlsx|doc)\b\s*(.*)$/i.exec(head); if (!fm) return null;
  const k = fm[1].toLowerCase(), file = /^(html?|webpage)$/.test(k) || (k === 'document' && /\.html?\s*$/i.test(fm[2])), name = fm[2].trim(), n = lineCount(code);
  if (file && showCode) return null;
  return '<div class="fcard working"><div class="fhead"><b>' + esc(file ? 'Building your page' : 'Writing your file') + '</b><span class="wait"><i></i><i></i><i></i></span></div><p class="hint">' + (name ? esc(name) + ' · ' : '') + (file ? 'Writing code… ' : '') + 'about ' + linesWord(n) + ' so far</p>' + BAR + '</div>';
}
function withCode(card, code) { return code ? card.replace(/<\/div>$/, () => codeDetails(code) + '</div>') : card; }
// The coding model sometimes wraps the page it wrote in its own tool words ("<tool_call> <function=webpage name.html"): turned back into the ```webpage block it was told to write.
const tidyPage = s => s.includes('<function=webpage') || /<\/(?:webpage|function|tool_call)>/.test(s) ? s.replace(/\s*(?:<tool_call>\s*)?<function=webpage[ \t]+([^\n>`]{1,80}?)>?[ \t]*\n+```(?:html|webpage[^\n]*)?[ \t]*\n/g, '\n\n```webpage $1\n').replace(/(\n```)(?:\s*<\/(?:webpage|parameter|function|tool_call)>)+/g, '$1') : s;
function md(text, live) {
  const out = [], parts = String(text).split(/```/);
  parts.forEach((part, i) => {
    if (i % 2) { const nl = part.indexOf('\n'), head = nl >= 0 ? part.slice(0, nl).trim() : '', lang = head.slice(0, 20), code = (nl >= 0 ? part.slice(nl + 1) : part).replace(/\n$/, '');
      if (live && i === parts.length - 1) {   // still being written: no code on screen, just a working card
        const wc = workCard(head, code); if (wc) { out.push(wc); return; }
        if (!showCode && lineCount(code) >= FOLD_LINES && !/^chart$/i.test(head)) { out.push(writingCard(head, code)); return; }
      }
      const fm = /^(document|sheet|pdfedit|webpage)\b\s*(.*)$/i.exec(head); if (fm && (i < parts.length - 1)) { const kind = fm[1].toLowerCase() === 'document' && /\.html?\s*$/i.test(fm[2]) ? 'webpage' : fm[1].toLowerCase(), card = fileCard(kind, fm[2].trim(), code); out.push(kind === 'webpage' || kind === 'pdfedit' ? card : withCode(card, code)); return; }
      if (/^chart$/i.test(head) && i < parts.length - 1 && window.TaiCharts) { const ch = window.TaiCharts.card(code); if (ch) { out.push(ch); return; } }   // Dec 19 2026: a ```chart block is drawn as a chart; bad JSON falls through to the plain code block below
      if (/^html?$/i.test(head) && i < parts.length - 1 && isPage(code)) { out.push(fileCard('webpage', 'website.html', code)); return; }   // a whole page written in a plain html block is a web page too
      if (lineCount(code) >= FOLD_LINES) { out.push(blockCard(head, code)); return; }
      out.push('<div class="code"><div class="bar"><span>' + esc(lang || 'code') + '</span><button type="button" data-copy>Copy</button></div><pre><code>' + esc(code) + '</code></pre></div>'); return; }
    let list = null, tbl = null;
    const endT = () => {   // | a | b | with a |---| line under the first row: a table in its own sideways-scrolling box
      if (!tbl) return; const rows = tbl; tbl = null;
      const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(x => x.trim());
      if (rows.length < 2 || !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(rows[1])) { out.push('<p>' + rows.map(inline).join('<br>') + '</p>'); return; }
      out.push('<div class="tbl" tabindex="0"><table><thead><tr>' + cells(rows[0]).map(x => '<th>' + inline(x) + '</th>').join('') + '</tr></thead><tbody>' + rows.slice(2).map(l => '<tr>' + cells(l).map(x => '<td>' + inline(x) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>');
    };
    const flush = () => { if (list) { out.push('<' + list.t + '>' + list.items.map(x => '<li>' + x + '</li>').join('') + '</' + list.t + '>'); list = null; } };
    for (const blk of part.split(/\n{2,}/)) {
      const lines = blk.split('\n').filter(l => l.trim()); if (!lines.length) continue; let para = [];
      const endP = () => { if (para.length) { out.push('<p>' + para.join('<br>') + '</p>'); para = []; } };
      for (const l of lines) {
        let m;
        if (/^\s*\|.*\|\s*$/.test(l)) { endP(); flush(); (tbl = tbl || []).push(l); continue; }
        endT();
        if ((m = /^\s{0,3}#{1,4}\s+(.*)$/.exec(l))) { endP(); flush(); out.push('<h3>' + inline(m[1]) + '</h3>'); }
        else if ((m = /^\s*[-*•]\s+(.*)$/.exec(l))) { endP(); if (!list || list.t !== 'ul') { flush(); list = { t: 'ul', items: [] }; } list.items.push(inline(m[1])); }
        else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(l))) { endP(); if (!list || list.t !== 'ol') { flush(); list = { t: 'ol', items: [] }; } list.items.push(inline(m[1])); }
        else { flush(); para.push(inline(l)); }
      }
      endP(); endT();
    }
    flush();
  });
  return out.join('');
}

/* ----- signed in, but TrivediAI is not turned on for this login (signed out goes straight to the sign-in page) ----- */
function noAccess() {
  document.title = 'No access · TrivediAI';
  app.innerHTML = `<div class="intro"><div class="itop"><a class="sp" href="/"><span class="mark">${STAR}</span>TrivediAI</a><a href="/">Trivedi POS home</a></div>
    <div class="ibody one"><div><h1>You don\'t have access to this page.</h1>
      <p class="lead">TrivediAI is not turned on for your login. If you need it, ask the owner to turn it on for you in People and logins.</p>
      <a class="btn sun" href="/">Go to the home page</a></div></div></div>`;
}

/* ----- the chat ----- */
const title = c => (c.msgs ? (c.msgs.find(m => m.role === 'user') || {}).content : c.title) || 'New chat';
function shell() {
  // Dec 17 2026 (owner): looks like the Claude app, the same as TrivediAI Code: dark; projects with their chats, then the other chats;
  // the message box at the bottom with + (photos, files, camera), the mic and send.
  ROOT.classList.add('tai-chat');
  app.innerHTML = `<div class="shell dk" id="sh"><aside class="side" id="side" aria-label="Chats and settings"><div class="brand"><span class="mark">${STAR}</span>TrivediAI</div>
      <label class="find">${I.search}<input type="search" id="find" class="tvfind" placeholder="Search chats" aria-label="Search chats" autocomplete="off" enterkeyhint="search"></label>
      <button type="button" class="snew" id="new">${I.plus}<span>New chat</span></button>
      <button type="button" class="snew" id="schBtn">${I.clock}<span>Scheduled</span><b class="sbadge" id="schCnt"></b><i class="udot" id="schDot" hidden></i></button>
      <div class="shead"><span>Projects</span><button type="button" class="ib" id="newProj" aria-label="New project" title="New project">${I.plus}</button></div>
      <nav class="tree" id="projs" aria-label="Projects"></nav>
      <div class="shead"><span>Chats</span></div>
      <div class="chats" id="chats"></div>
      <div class="sfoot"><button type="button" class="me" id="setBtn"><i aria-hidden="true">${esc((firstName()[0] || 'T').toUpperCase())}</i><span><b>${esc(ST.name || '')}</b><small>Settings</small></span>${I.gear}</button><span id="stat"></span><span class="webonly"><a href="/account">My account</a> · <a href="/ai/android">Android app</a>${DESKTOP_LIVE ? ' · <a href="https://github.com/atrivedi85/storepos-updates/releases/download/trivediai-desktop-latest/TrivediAI-Setup.exe">Desktop app</a>' : ''} · <a href="/">Home</a></span></div></aside>
    <div class="scrim" id="scrim"></div>
    <section class="main"><div class="top"><button type="button" class="ib menu" id="menu" aria-label="Chats and projects" aria-expanded="false" aria-controls="side">${I.menu}</button><h1 id="ttl"></h1>
      <select id="proj" class="tsel" aria-label="Project for this chat"></select><select id="model" class="tsel" aria-label="AI model"></select><div class="mid" id="mid"><button type="button" class="mbtn" id="mbtn" aria-haspopup="dialog"><b id="mttl"></b><span><small id="mmodel"></small>${I.chev}</span></button></div><button type="button" class="ib" id="newTop" aria-label="New chat" title="New chat">${I.pen}</button></div>
      <div class="thread" id="thread"><div class="col" id="col"></div></div>
      <div class="compose"><button type="button" class="jump" id="jump" aria-label="Jump to the latest message" title="Jump to latest" hidden>${I.down}</button><dialog class="kit" id="kit" aria-labelledby="kitT"><form method="dialog" class="kitbox"><h2 id="kitT">Brand kit</h2><p class="hint">Saved on the Mac and put on every ad.</p>
          <div class="ksite"><label for="siteUrl"><b>Your business</b><span>Type your website, or your business name and city. We find your Google Maps, Facebook and Instagram too. You can also paste links, one per line.</span></label><div class="krow2"><textarea id="siteUrl" rows="2" placeholder="yourbusiness.com&#10;or: Evansville Inn &amp; Suites, Evansville IN" autocomplete="off"></textarea><button type="button" class="btn dark sm" id="siteGo">Get my business info</button></div><div id="siteOut"></div></div>
          <div id="kitRows"></div><div class="acts"><button class="btn dark" value="close">Done</button></div></form></dialog>
        <dialog class="kit" id="setdlg" aria-labelledby="setT"><div class="kitbox"><h2 id="setT">Settings</h2>
          ${ST.build && ST.build.allowed ? '<a class="setgo" id="myCodeGo" href="/ai/mycode/"><span><b>My code</b><small>Build your own small apps and games. They are yours, kept on this device.</small></span>' + I.caret + '</a>' : ''}
          ${ST.admin ? '<a class="setgo" id="codeGo" href="/ai/code/"><span><b>Code mode (only you)</b><small>Ask the AI on your Mac to change Hotel Desk, Store POS, your website and more.</small></span>' + I.caret + '</a>' : ''}
          <div id="setSws"></div>
          ${ST.admin && ST.uncensored && (ST.uncensored.on || ST.uncensored.count) ? '<label class="ownsw"><span><b>Uncensored models (only you)</b><small>Off keeps them out of the model list. Nobody else ever sees them.</small></span><input type="checkbox" id="uncSw"' + (ST.uncensored.on ? ' checked' : '') + '></label>' : ''}
          ${ST.admin ? '<button type="button" class="btn line" id="repsBtn">Reported answers</button>' : ''}
          <p class="hint">To report an answer, press the three dots under it.</p>
          <div class="acts"><button type="button" class="btn line" id="setClose">Close</button><span class="tsp"></span><a class="webonly" href="/account">My account</a></div></div></dialog>
        <dialog class="kit" id="msheet" aria-labelledby="msT"><div class="kitbox"><h2 id="msT">Model</h2><div class="picks" id="mlist"></div>
          <label class="pf" id="sProjL">Project for this chat<select id="sProj"></select></label></div></dialog>
        <dialog class="kit" id="tools" aria-labelledby="tlT"><div class="kitbox"><h2 id="tlT">Add to your message</h2><div class="picks" id="tlist"></div></div></dialog>
        <dialog class="kit" id="adsheet" aria-labelledby="asT"><div class="kitbox"><h2 id="asT">Ad settings</h2><div id="adbody"></div></div></dialog>
        <dialog class="kit" id="rdlg" aria-labelledby="rpT"><div class="kitbox" id="rbody"></div></dialog>
        <dialog class="kit" id="reps" aria-labelledby="rsT"><div class="kitbox" id="repbody"></div></dialog>
        <dialog class="kit" id="sdlg" aria-labelledby="sdT"><div class="kitbox" id="sbody"></div></dialog>
        <dialog class="kit" id="pdlg" aria-labelledby="pdT"><form method="dialog" class="kitbox" id="pform"><h2 id="pdT">New project</h2>
          <label class="pf">Name<input id="pName" maxlength="80" placeholder="For example: Hotel marketing" required></label>
          <label class="pf">Notes for the AI <span>(optional) What TrivediAI should know or do in every chat of this project</span><textarea id="pNotes" rows="5" maxlength="8000" placeholder="For example: We run 3 hotels in Evansville, Indiana. Answer in simple words."></textarea></label>
          <div class="acts"><button type="submit" class="btn sun" value="save" id="pSave">Save</button><button type="button" class="btn line" id="pCancel">Cancel</button><span class="tsp"></span><button type="button" class="btn line danger" id="pDel" hidden>Delete project</button></div></form></dialog>
        <form class="box" id="form"><div class="att" id="att" hidden></div><div class="att fchip" id="fchip" hidden></div>
          <textarea id="q" rows="1" placeholder="Ask TrivediAI anything" aria-label="Your question" enterkeyhint="send"></textarea>
          <div class="crow"><div class="plus"><button type="button" class="ib" id="clip" aria-label="Add photos, files or a picture from the camera" aria-expanded="false">${I.plus}</button>
            <div class="pmenu" id="pmenu" hidden><button type="button" id="pmFiles">${I.clip}<span>Add photos or files <i>Pictures, PDF, Word, Excel, text</i></span></button><button type="button" id="pmCam">${I.cam}<span>Take a photo <i>For example a math problem to solve</i></span></button></div></div>
            <button type="button" class="mchip" id="mchip" hidden></button>
            <input type="file" id="file" multiple hidden><input type="file" id="cam" accept="image/*" capture="environment" hidden>
            ${modesOn() ? `<div class="modes" id="modes"><div class="seg" role="radiogroup" aria-label="What to make">${[['chat', 'Chat']].concat(adOn() ? [['ad', 'Ad']] : []).concat(docOn() ? [['doc', 'Document']] : []).concat(deskAllowed() ? [['browser', 'Browser']] : []).concat(compOn() ? [['computer', 'Computer']] : []).concat(buildOn() ? [['build', 'Code']] : []).concat(filesOn() ? [['files', 'Files']] : []).concat(codeOn() ? [['code', 'Code']] : []).map(([k, t]) => '<button type="button" role="radio" data-mode="' + k + '">' + t + '</button>').join('')}</div>
          <label class="opt" id="shapeL">Shape <select id="shape"><option value="auto">Automatic</option><option value="wide">Wide</option><option value="square">Square</option><option value="tall">Tall (phone)</option></select></label>
          <label class="opt" id="secsL">Length <select id="secs"><option value="3">3 seconds</option><option value="5">5 seconds</option><option value="8">8 seconds</option><option value="10">10 seconds</option><option value="15">15 seconds</option><option value="20">20 seconds</option><option value="30">30 seconds</option><option value="45">45 seconds</option><option value="60">1 minute</option></select></label>
          <span class="adopts" id="docOpts" hidden><label class="opt">Make a <select id="docKind"><option value="auto">Let the AI pick</option><option value="word">Word document</option><option value="excel">Excel spreadsheet</option><option value="powerpoint">PowerPoint slides</option><option value="pdf">PDF</option></select></label></span>
          <span class="adopts" id="adOpts"><button type="button" class="adsum" id="adSum" aria-haspopup="dialog"><b>Ad settings</b><span id="adSumT"></span></button><label class="opt" id="adStyleL" hidden>Style <select id="adStyle"><option value="normal">Normal</option><option value="cinema">Cinematic</option></select></label><label class="opt">Shape <select id="adShape"><option value="tall">Tall (phone)</option><option value="wide">Wide</option><option value="square">Square</option></select></label>
          <label class="opt">Length <select id="adLen"><option value="15">About 15 s</option><option value="30">About 30 s</option><option value="60">About 1 min</option><option value="90">About 1½ min</option></select></label>
          <label class="opt">Voice <select id="adVoice"><option value="woman">AI voice, woman</option><option value="man">AI voice, man</option><option value="upload">My recording</option><option value="none">No voice</option></select></label>
          <label class="opt">Your photos <select id="adPhotos"><option value="move">Bring to life (people move)</option><option value="still">Show as they are</option></select></label>
          <button type="button" class="btn line sm" id="kitBtn">Brand kit</button></span>
          ${codeOn() ? '<span class="adopts" id="codeOpts"><label class="opt">Project <select id="codeProj"><option value="">Pick one</option>' + (ST.code.projects || []).map(x => '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>').join('') + '</select></label></span>' : ''}</div>` : ''}
        
            <span class="tsp"></span>${SR || window.PCSpeech ? '<select id="micLang" class="mlang"' + (SR ? '' : ' hidden') + ' aria-label="Language you speak"><option value="en-US">EN</option><option value="gu-IN">ગુ</option><option value="hi-IN">हि</option></select><button type="button" class="mic" id="mic"' + (SR ? '' : ' hidden') + ' aria-label="Speak instead of typing" title="Speak instead of typing"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zm5-3a5 5 0 01-10 0M12 17v4m-3 0h6"/></svg></button><span class="micsec" id="micSec" hidden></span>' : ''}<button class="send" id="send" type="submit" aria-label="Send">${I.up}</button></div></form>
      <p class="fine" id="fine">TrivediAI can be wrong. Check anything important. Your chats are saved in your account.</p></div></section></div>`;
  if (window.TaiApps) window.TaiApps.mount({ api, side: $('.side') });   // Your apps button + panel (apps.js)
  if (window.TaiMemory) window.TaiMemory.mount({ api, side: $('.side') });   // Memory button + panel (memory.js)
  if (window.TaiBooks) window.TaiBooks.mount({ api, add: booksAdd, redraw: () => drawThread(true), askAi: t => { if (!busy) send(t, { noBooks: true }); } });   // Dec 30 2026: Ledger Desk answers from its own tab in this browser (books.js)
  if (window.TaiGauge) window.TaiGauge.mount({ api, top: $('.top') });   // "Mac: Busy" chip + panel (gauge.js)
  $('#new').onclick = () => { newChat(); drawer(false); };
  $('#newTop').onclick = () => newChat();
  $('#menu').onclick = () => drawer(!$('#sh').classList.contains('open')); $('#scrim').onclick = () => drawer(false);
  wireShell();
  $('#newProj').onclick = () => editProj(null);
  $('#schBtn').onclick = () => { schedEdit = null; drawSched(); $('#sdlg').showModal(); drawer(false); };
  $('#sdlg').addEventListener('click', schedClick); $('#sdlg').addEventListener('submit', schedSave); $('#sdlg').addEventListener('change', e => { if (e.target.id === 'sRep') schedShow(); });
  $('#thread').addEventListener('click', e => { const sc = e.target.closest('[data-sact]'); if (sc) schedAct(sc.dataset.sact, sc.dataset.sid); });
  $('#fchip').addEventListener('click', foldersClick);
  $('#pCancel').onclick = () => $('#pdlg').close();
  $('#pform').onsubmit = saveProj; $('#pDel').onclick = delProj;
  $('#projs').addEventListener('click', sideClick); $('#chats').addEventListener('click', sideClick);
  $('#proj').onchange = moveChat;
  $('#clip').onclick = e => { e.stopPropagation(); if (phone()) return openTools(); const m = $('#pmenu'); m.hidden = !m.hidden; $('#clip').setAttribute('aria-expanded', String(!m.hidden)); };
  document.addEventListener('click', e => { if (!e.target.closest('.plus')) { $('#pmenu').hidden = true; $('#clip').setAttribute('aria-expanded', 'false'); } });
  $('#pmFiles').onclick = () => { $('#pmenu').hidden = true; $('#file').accept = mode === 'ad' ? 'audio/*,video/*,image/*,.m4a,.mp3,.wav,.jpg,.jpeg,.png,.heic' : mode === 'image' || mode === 'video' ? 'image/*,video/*,.jpg,.jpeg,.jfif,.png,.heic,.heif,.webp,.mov,.mp4' : ''; $('#file').click(); };
  $('#pmCam').onclick = () => { $('#pmenu').hidden = true; $('#cam').click(); };
  $('#cam').onchange = () => { const fs = [...$('#cam').files]; $('#cam').value = ''; if (fs.length) addFiles(fs); };
  $('#file').onchange = () => { const fs = [...$('#file').files]; $('#file').value = ''; if (fs.length) addFiles(fs); };
  $('#att').addEventListener('click', attClick);
  const main = $('.main');
  main.addEventListener('paste', e => { const fs = [...((e.clipboardData || {}).files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
  main.addEventListener('dragover', e => { e.preventDefault(); main.classList.add('drop'); });
  main.addEventListener('dragleave', e => { if (e.target === main) main.classList.remove('drop'); });
  main.addEventListener('drop', e => { e.preventDefault(); main.classList.remove('drop'); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
  $('#form').onsubmit = e => { e.preventDefault(); if (!busy && window.TaiSpell) TaiSpell.beforeSend(); if (busy) return stop(); if (loadingId) return; stick = true; if (cur) cur.upd = Date.now(); if (phone() && $('#q').value.trim()) $('#q').blur(); send($('#q').value); };   // spelling help (spell.js): fix the last word first
  const q = $('#q'); q.oninput = () => { q.style.height = 'auto'; const top = phone() ? Math.round((parseFloat(getComputedStyle(q).lineHeight) || 24) * 6 + 14) : Math.max(160, Math.round(window.innerHeight * 0.5)); q.style.height = Math.min(top, q.scrollHeight + 2) + 'px'; q.style.overflowY = q.scrollHeight > top ? 'auto' : 'hidden'; };   // grows with what he types, up to half the window (owner, Dec 18: like the Claude app)
  addEventListener('resize', () => q.oninput());   // the mode changes only when he taps it (owner, Dec 17)
  if (modesOn()) {
    $('#modes').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) { mode = b.dataset.mode; picked = true; takePics(); drawModes(); } });
    $('#shape').onchange = () => { shape = $('#shape').value; }; $('#secs').value = String(secs); $('#secs').onchange = () => { secs = Number($('#secs').value); drawModes(); };
    $('#kitBtn').onclick = openKit;
    $('#adVoice').onchange = () => { if ($('#adVoice').value !== 'upload' && attach && attach.audio) setAttach(null); drawModes(); };
    $('#kitRows').addEventListener('click', kitClick); $('#kitRows').addEventListener('change', kitPick);
    $('#siteGo').onclick = getSite; $('#siteUrl').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); getSite(); } };
    $('#siteOut').addEventListener('click', e => {
      if (e.target.closest('[data-sitedel]') && confirm('Forget everything taken from your business links (details, reviews and photos)?')) { api('POST', 'brand/delete', { kind: 'site' }).then(drawKit).catch(err => alert(err.message)); return; }
      const y = e.target.closest('[data-ans]'); if (y) { api('POST', 'brand/answer', { kind: y.dataset.ans, use: y.dataset.use === '1' }).then(drawKit).catch(err => alert(err.message)); return; }
    });
    $('#siteOut').addEventListener('change', e => { const c = e.target.closest('[data-ph]'); if (c) api('POST', 'brand/answer', { photo: c.dataset.ph, on: c.checked }).then(drawKit).catch(err => alert(err.message)); });
    drawModes();
  }
  if (SR || window.PCSpeech) { const ml = $('#micLang'); try { ml.value = localStorage.getItem('tai.micLang') || 'en-US'; } catch (e) { /* none */ } ml.onchange = () => { try { localStorage.setItem('tai.micLang', ml.value); } catch (e) { /* none */ } }; if (SR) $('#mic').onclick = mic; }
  // no speech recognition of its own (the iPhone app's web view): the mic records for the AI PC, shown only when that can write it down
  if (!SR && window.PCSpeech && navigator.mediaDevices && window.MediaRecorder) PCSpeech.available('/api/tai/transcribe').then(can => { const b = $('#mic'); if (can && b) { b.hidden = false; $('#micLang').hidden = false; b.onclick = pcMic; } });
  if (window.TaiSpell) TaiSpell.mount({ q, form: $('#form'), fine: $('#fine'), langOk: () => { const ml = $('#micLang'); return !ml || /^en/i.test(ml.value); } });   // "Did you mean" line, fix as you type, on/off switch
  codeSwitch();
  q.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#form').requestSubmit(); } };
  $('#thread').addEventListener('click', e => { const sm = e.target.closest('summary[data-ck]'); if (sm) OPENED.set(sm.dataset.ck, !sm.parentNode.open);   // remembered before the browser flips it
    if (answerClick(e)) return;
    if (agentClick(e)) return; const ch = e.target.closest('[data-change]'); if (ch) { const m = findMedia(ch.dataset.change); if (m) { setAttach({ from: m.job, name: m.mode === 'video' ? 'the video above' : 'the picture above', video: m.mode === 'video', edit: m.mode === 'video', thumb: m.mode === 'image' ? fileUrl(m.job) : '' }); mode = m.mode; picked = true; drawModes(); $('#q').focus(); } return; }
    const ca = e.target.closest('[data-cancel]'); if (ca) { const m = findMedia(ca.dataset.cancel); if (m) api('POST', m.mode === 'ad' ? 'ad/cancel' : m.mode === 'code' ? 'code/cancel' : 'media/cancel', { job: m.job }).then(() => poll(m)).catch(err => alert(err.message)); return; }
    const fb = e.target.closest('[data-fact]'); if (fb) { fileAct(fb.dataset.fact, fb.dataset.fk, fb); return; }
    const sp = e.target.closest('[data-speak]'); if (sp) { speak(sp); return; }
    const cl = e.target.closest('[data-cact]'); if (cl) { const m = findMedia(cl.dataset.k); if (m) codeAct(m, cl.dataset.cact, cl); return; }
    const dv = e.target.closest('[data-cdiff]'); if (dv) { const m = findMedia(dv.dataset.cdiff); if (m) showDiff(m, dv); return; }
    const mk = e.target.closest('[data-make]'); if (mk) { const m = findMedia(mk.dataset.make); if (m) makeAd(m, mk); return; }
    const rm = e.target.closest('[data-drop]'); if (rm) { const m = findMedia(rm.dataset.drop); if (m && m.plan && m.plan.length > 1) { m.plan.splice(Number(rm.dataset.i), 1); save(); drawThread(true); } return; }
    const ag = e.target.closest('[data-again]'); if (ag) { const m = findMedia(ag.dataset.again); if (m && m.up) { const q = $('#q'); q.value = (m.ask && m.ask.prompt) || ''; q.dispatchEvent(new Event('input')); if (mode !== 'chat') { mode = 'chat'; drawModes(); } alert('Add your video again with the + button, then press Send.'); return; } if (m && m.ask && m.mode === 'ad') { mode = 'ad'; picked = true; drawModes(); $('#adShape').value = m.ask.shape; $('#adLen').value = String(m.ask.length); $('#adVoice').value = m.ask.voice === 'upload' ? 'woman' : m.ask.voice; if (m.ask.photos) $('#adPhotos').value = m.ask.photos; $('#adStyle').value = m.ask.style === 'cinema' ? 'cinema' : 'normal'; send(m.ask.prompt); return; } if (m && m.ask && m.mode === 'doc') { mode = 'doc'; picked = true; drawModes(); $('#docKind').value = m.ask.kind || 'auto'; docCtx = m.ask.context || ''; send(m.ask.prompt); return; } if (m && m.ask) { againing = true; mode = m.mode; picked = true; shape = m.ask.shape || 'auto'; secs = m.ask.seconds || 5; if ($('#shape')) $('#shape').value = shape; if ($('#secs')) $('#secs').value = String(secs); drawModes(); send(m.ask.prompt); } return; }
    const b = e.target.closest('[data-copy]'); if (b) { navigator.clipboard.writeText(b.closest('.code').querySelector('code').textContent).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }); } const io = e.target.closest('[data-ido]'); if (io) { const k = io.dataset.ido, q = $('#q'); if (k === 'doc') $('#modes [data-mode="doc"]').click(); else if (k === 'photo') $('#pmFiles').click(); else { q.value = io.dataset.say; q.dispatchEvent(new Event('input')); } if (k !== 'photo') q.focus(); return; }
    const i = e.target.closest('[data-idea]'); if (i) { const t = i.dataset.idea; if (/:\s$/.test(t) && phone()) { $('#q').value = t; $('#q').dispatchEvent(new Event('input')); $('#q').focus(); } else send(t); } });
  $('#model').onchange = () => { localStorage.setItem('tai.model', $('#model').value); drawModelName(); };
  const planEdit = e => { const f = e.target.closest('[data-f]'); if (!f) return; const m = findMedia(f.dataset.k); if (m && m.plan && m.plan[f.dataset.i]) { m.plan[f.dataset.i][f.dataset.f] = f.value; save(); if (f.tagName === 'SELECT') { f.blur(); drawThread(true); } } };
  $('#thread').addEventListener('input', planEdit); $('#thread').addEventListener('change', planEdit);
  // Dec 30 2026: the phone layout of the new Android app (look.js): bottom tabs, Projects page, Settings page. Nothing shows on a computer.
  if (window.TaiLook) window.TaiLook.mount({ state: () => ({ ST, chats, projects, tasks, cur }), drawer, editProj, openModels, modelLabel, oldSettings: () => openSettings(true),
    openId: id => { const c = chats.find(x => x.id === id); if (!c || busy) return false; stick = true; openChat(c); return true; },
    newIn: id => { if (busy) return false; newProj = id; shut[id] = false; cur = null; loadingId = ''; stick = true; drawChats(); drawThread(); return true; } });
  place(); drawStatus(); drawChats(); drawThread(); hooks();
}
/* ----- phone layout and the app (Dec 21 2026) ----- */
const FINE = 'TrivediAI can be wrong. Check anything important. Your chats are saved in your account.';
const FINE_PH = 'TrivediAI can be wrong. Check anything important.';
const fineText = () => (phone() ? FINE_PH : FINE);
const firstName = () => { const w = String((ST && ST.name) || '').trim().split(/\s+/)[0] || ''; return w.charAt(0).toUpperCase() + w.slice(1); };
function place() {   // phone / apps: switches live in Settings; on a phone the gauge joins the middle control and the mode options get their own row
  pageClasses();
  const sws = $('#sws'), modes = $('#modes'), gauge = $('#gauge'), sheet = phone() || INAPP;
  if (sws) { if (sheet) { if (sws.parentNode !== $('#setSws')) $('#setSws').appendChild(sws); } else if (sws.previousElementSibling !== $('#fine')) $('#fine').insertAdjacentElement('afterend', sws); }
  if (modes) { if (phone()) { if (modes.nextElementSibling !== $('#form')) $('#form').insertAdjacentElement('beforebegin', modes); } else { const tsp = $('#form .crow .tsp'); if (modes.parentNode !== tsp.parentNode) tsp.parentNode.insertBefore(modes, tsp); } }
  if (gauge) { if (phone()) { if (gauge.parentNode !== $('#mid')) $('#mid').prepend(gauge); } else if (gauge.parentNode === $('#mid')) $('#model').insertAdjacentElement('afterend', gauge); }
  if ($('#fine').textContent === FINE || $('#fine').textContent === FINE_PH) $('#fine').textContent = fineText();
  const foot = $('#side .sfoot'), extra = [$('#appsBtn'), $('#memBtn')].filter(Boolean);   // "Your apps" and Memory sit with the other rows on a phone, at the bottom on a computer
  for (const b of extra) { if (phone() || INAPP) { if (b.nextElementSibling === foot || b.nextElementSibling === $('#memBtn')) $('#schBtn').parentNode.insertBefore(b, $('#side .shead')); } else if (b.nextElementSibling !== foot && b.nextElementSibling !== $('#memBtn')) $('#side').insertBefore(b, foot); }
  drawer($('#sh').classList.contains('open'));
}
const modelLabel = n => (n === 'deepseek-v4-flash' ? 'DeepSeek V4 Flash' : String(n || '').replace(/:latest$/, ''));
function drawModelName() { const el = $('#mmodel'); if (el) el.textContent = $('#model').value ? modelLabel($('#model').value) : 'Not connected'; }
function drawTitle(name, proj) {
  $('#ttl').innerHTML = (proj ? '<span>' + esc(proj) + '</span><i>/</i>' : '') + '<b>' + esc(name || 'New chat') + '</b>';
  $('#mttl').textContent = name || 'TrivediAI';
}
const pickRow = (attr, icon, name, line, on) => '<button type="button" class="pick1' + (on ? ' on' : '') + '" ' + attr + (on ? ' aria-current="true"' : '') + '>' + (icon ? '<i aria-hidden="true">' + icon + '</i>' : '') + '<span><b>' + esc(name) + '</b>' + (line ? '<small>' + esc(line) + '</small>' : '') + '</span>' + (on ? CK : '') + '</button>';
const TOOLS = { ad: [I.ad, 'Ad', 'Turn a script into a video ad'], doc: [I.page, 'Document', 'Word, Excel, PowerPoint or PDF'], browser: [I.globe, 'Browser', 'Let the AI work a web page'], computer: [I.screen, 'Computer', 'Let the AI use this PC'], build: [I.code, 'Code', 'Build a website or small app'], files: [I.folder, 'Files', 'Sort and change files in a folder'] };
function openTools() {   // the + button on a phone: attach, or pick what to make
  let h = pickRow('data-tl="files"', I.clip, 'Photos and files', 'Pictures, PDF, Word, Excel, text') + pickRow('data-tl="cam"', I.cam, 'Camera', 'For example a math problem to solve');
  for (const b of document.querySelectorAll('#modes [data-mode]')) { const t = TOOLS[b.dataset.mode]; if (t) h += pickRow('data-tmode="' + b.dataset.mode + '"', t[0], t[1], t[2], b.classList.contains('on')); }
  if (mediaOn()) h += pickRow('data-tsay="Make a picture of "', I.image, 'Picture', 'Describe it and it is drawn for you') + pickRow('data-tsay="Make a video of "', I.film, 'Video', 'A short clip from your words');
  $('#tlist').innerHTML = h; if (window.TaiLook) window.TaiLook.tools($('#tlist')); $('#tools').showModal();
}
function toolClick(e) {
  const b = e.target.closest('[data-tl],[data-tmode],[data-tsay]'); if (!b) return;
  $('#tools').close();
  if (b.dataset.tl) $(b.dataset.tl === 'cam' ? '#pmCam' : '#pmFiles').click();
  else if (b.dataset.tmode) $('#modes [data-mode="' + b.dataset.tmode + '"]').click();
  else { const q = $('#q'), c = $('#modes [data-mode="chat"]'); if (c && mode !== 'chat') c.click(); if (!q.value.trim()) q.value = b.dataset.tsay; q.dispatchEvent(new Event('input')); q.focus(); }
}
function openModels() {
  $('#mlist').innerHTML = ST.models.map(m => pickRow('data-model="' + esc(m.name) + '"', '', modelLabel(m.name), m.where === 'pc' ? 'On the PC' : 'On the Mac', m.name === $('#model').value)).join('') || '<p class="hint">The AI computer is not connected.</p>';
  drawProjSel(); $('#msheet').showModal();
}
function drawModeChip() {   // the chosen tool shows as a small chip in the message box; its X goes back to chat
  const chip = $('#mchip'); if (!chip) return;
  const ed = editsNow(), name = ownVid() ? 'Your video' : ed ? 'Editing the ' + (editable().mode === 'ad' ? 'ad' : 'video') : TOOLS[mode] ? TOOLS[mode][1] : mode === 'video' ? 'Video' : mode === 'image' ? 'Picture' : '';
  chip.hidden = !name; if (name) { chip.innerHTML = '<span>' + name + '</span><i aria-hidden="true">✕</i>'; chip.setAttribute('aria-label', 'Stop: ' + name + ', back to chat'); }
  if ($('#modes')) $('#modes').classList.toggle('idle', mode === 'chat');
}
function drawer(open) {
  const sh = $('#sh'); if (!sh) return;
  sh.classList.toggle('open', !!open); $('#menu').setAttribute('aria-expanded', String(!!open));
  $('#side').inert = narrow() && !open;   // a closed drawer is not reachable by Tab or a screen reader
  if (open && narrow()) { const q = $('#q'); if (q) q.blur(); }
}
let stick = true;   // true: the list follows the answer as it is written; false: the person scrolled up
const fromEnd = th => th.scrollHeight - th.scrollTop - th.clientHeight;
function drawJump() { const th = $('#thread'), b = $('#jump'); if (th && b) b.hidden = stick || !!loadingId || fromEnd(th) < 80; }
function toEnd() { const th = $('#thread'); stick = true; if (th) th.scrollTop = th.scrollHeight; drawJump(); }
function fit() {   // the keyboard: the chat takes exactly the part of the screen that can be seen
  const vv = window.visualViewport; if (!vv) return;
  if (vv.scale > 1.05) return;   // the person is zooming in: leave the page alone
  if (phone()) { ROOT.style.setProperty('--vvh', Math.round(vv.height) + 'px'); ROOT.style.setProperty('--vvt', Math.round(vv.offsetTop) + 'px'); }
  else { ROOT.style.removeProperty('--vvh'); ROOT.style.removeProperty('--vvt'); }
  ROOT.classList.toggle('kb', window.innerHeight - vv.height > 120);
  if (stick && $('#col') && $('#col').querySelector('.msg')) toEnd();
}
function wireShell() {
  const th = $('#thread');
  th.addEventListener('scroll', () => { stick = fromEnd(th) < 40; drawJump(); }, { passive: true });
  th.addEventListener('load', () => { if (stick && $('#col').querySelector('.msg')) th.scrollTop = th.scrollHeight; }, true);   // a picture that loads late
  $('#jump').onclick = toEnd;
  $('#find').oninput = () => drawChats();
  $('#setBtn').onclick = () => openSettings();
  $('#setClose').onclick = () => $('#setdlg').close();
  $('#mbtn').onclick = openModels;
  $('#mlist').addEventListener('click', e => { const b = e.target.closest('[data-model]'); if (!b) return; $('#model').value = b.dataset.model; $('#model').dispatchEvent(new Event('change')); $('#msheet').close(); });
  $('#tlist').addEventListener('click', toolClick);
  $('#mchip').onclick = () => { if (ownVid()) { setAttach(null); return; } const c = $('#modes [data-mode="chat"]'); if (c) c.click(); };
  $('#sProj').onchange = () => { $('#proj').value = $('#sProj').value; moveChat(); };
  if ($('#repsBtn')) $('#repsBtn').onclick = openReports;
  if ($('#uncSw')) $('#uncSw').onchange = () => { const b = $('#uncSw'); b.disabled = true; api('POST', 'safety', { uncensored: b.checked }).then(() => location.reload()).catch(err => { b.checked = !b.checked; b.disabled = false; alert(err.message); }); };
  if ($('#adSum')) { $('#adSum').onclick = openAdSheet; $('#adbody').addEventListener('click', adSheetClick); $('#adsheet').addEventListener('click', e => { if (e.target.tagName === 'DIALOG') e.target.close(); }); }
  $('#rdlg').addEventListener('click', reportClick); $('#rdlg').addEventListener('submit', sendReport);
  $('#reps').addEventListener('click', reportsClick);
  for (const id of ['#setdlg', '#msheet', '#tools', '#rdlg', '#reps']) $(id).addEventListener('click', e => { if (e.target.tagName === 'DIALOG') e.target.close(); });   // a tap on the dark part around a sheet
  document.addEventListener('click', e => { if (!e.target.closest('.abtns')) closeMenus(); });
  let sx = null; const side = $('#side');   // swipe the drawer closed
  side.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
  side.addEventListener('touchend', e => { if (sx !== null && e.changedTouches[0].clientX - sx < -60) drawer(false); sx = null; }, { passive: true });
  addEventListener('keydown', e => { if (e.key === 'Escape' && $('#sh').classList.contains('open')) drawer(false); });
  for (const q of [PHONE_Q, NARROW_Q]) if (q && q.addEventListener) q.addEventListener('change', () => { place(); fit(); drawChats(); drawThread(true); });
  if (window.visualViewport) { window.visualViewport.addEventListener('resize', fit); window.visualViewport.addEventListener('scroll', fit); fit(); }
  // iPhone zooms the page when a small field is tapped: stop that (pinch zoom still works there)
  if (/iP(hone|ad|od)/.test(navigator.userAgent)) { const v = document.querySelector('meta[name=viewport]'); if (v) v.content += ', maximum-scale=1'; }
}
function openSettings(old) { drawer(false); if (!old && window.TaiLook && window.TaiLook.go('settings')) return; const d = $('#setdlg'); if (!d.open) d.showModal(); }   // on a phone Settings is a page (look.js); old = the window with the owner's extra rows
function hooks() {   // what the owner's apps may call. All are safe to call at any time.
  const h = {
    ready: true, inApp: INAPP,
    newChat: () => { if (busy) return false; while (h.back()) { /* close everything on top */ } newChat(); return true; },
    openHistory: () => { drawer(true); return true; },
    closeHistory: () => { drawer(false); return true; },
    openSettings: () => { openSettings(); return true; },
    focusComposer: () => { while (h.back()) { /* close everything on top */ } $('#q').focus(); return true; },
    back: () => {   // for a Back button: closes what is open on top; false when there is nothing to close
      const d = document.querySelector('dialog[open]'); if (d) { d.close(); return true; }
      if (document.querySelector('.amenu:not([hidden])') || !$('#pmenu').hidden) { $('#pmenu').hidden = true; closeMenus(); return true; }
      if ($('#sh').classList.contains('open')) { drawer(false); return true; }
      if (window.TaiLook && window.TaiLook.back()) return true;   // from Projects or Settings back to the chat
      return false;
    },
    shareIn: (text, files) => {   // words and files from another app, put into a new chat ready to send. files: File objects, or { name, mime, b64 }
      if (!h.newChat()) return false;
      const list = [...(files || [])].map(f => (f && f.b64 !== undefined ? new File([Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))], f.name || 'file', { type: f.mime || '' }) : f));
      if (list.length) addFiles(list);
      if (text) { const q = $('#q'); q.value = q.value ? q.value + '\n' + text : String(text); q.dispatchEvent(new Event('input')); }
      return true;
    },
  };
  window.trivediAI = h;
  dispatchEvent(new Event('trivediai-ready'));
}

/* ----- the row of buttons under an answer (Dec 21 2026): Copy, Listen, Share, Ask again, and More > Report this answer.
   The classes "tvact" and "tvagain" tell the helper scripts of the Android / iPhone apps that these buttons are already here. ----- */
const mid = m => String(m.at || m.srv || (m.media && (m.media.job || m.media.key)) || 'i' + (cur ? cur.msgs.indexOf(m) : 0));
const findMsg = id => (cur ? cur.msgs.find(m => mid(m) === id) : null);
const appBridge = () => !!(window.TrivediNative || (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.trivedi));
function shareText(text) {   // the owner's apps open the phone's own share sheet; a browser uses its own
  try {
    if (window.TrivediNative) return window.TrivediNative.postMessage(JSON.stringify({ t: 'shareText', text }));
    if (appBridge()) return window.webkit.messageHandlers.trivedi.postMessage({ t: 'shareText', text });
  } catch (e) { return; }
  if (navigator.share) navigator.share({ text }).catch(() => {});
}
// The speed of an answer, counted by the AI computer itself (owner, Dec 25 2026: people should see how many tokens and how fast). Nothing when it did not count.
function speedText(st) {
  const n = Math.round(Number(st && st.words) || 0), v = Number(st && st.perSec) || 0; if (n < 1 || v <= 0) return '';
  return (v < 10 ? v.toFixed(1) : Math.round(v)) + ' tokens a second · ' + n.toLocaleString('en-US') + (n === 1 ? ' token' : ' tokens');
}
function answerBar(m, info) {
  const id = esc(mid(m)), last = !!cur && cur.msgs[cur.msgs.length - 1] === m, text = !m.media && !!m.content;
  const b = (cls, attr, label, icon) => '<button type="button" class="abtn ' + cls + '" ' + attr + ' aria-label="' + label + '" title="' + label + '">' + icon + '</button>';
  const speaking = SPEAK.at === m.at && SPEAK.on;
  return '<div class="meta ansacts"><span class="abtns">' +
    (text ? b('tvact', 'data-acopy="' + id + '"', 'Copy', I.copy) : '') +
    (text && m.at && 'speechSynthesis' in window ? b('speak xtra' + (speaking ? ' on' : ''), 'data-speak="' + esc(String(m.at)) + '"', speaking ? 'Stop' : 'Listen', speaking ? I.stop : I.sound) : '') +
    (text && (appBridge() || navigator.share) ? b('xtra', 'data-ashare="' + id + '"', 'Share', I.share) : '') +
    (last && !m.media ? b('tvagain' + (text ? '' : ' tvact'), 'data-reask="' + id + '"', 'Ask again', I.again) : '') +
    (text || m.media ? b('tvact', 'data-more="' + id + '" aria-expanded="false" aria-haspopup="true"', 'More', I.more) + '<span class="amenu" hidden><button type="button" data-report="' + id + '">' + I.flag + '<span>Report this answer</span></button></span>' : '') +
    '</span>' + (m.spd ? '<span class="aspd" title="How fast the AI wrote this answer. A token is about three quarters of a word.">' + I.bolt + esc(m.spd) + '</span>' : '') + (info ? '<span class="ainfo">' + info + '</span>' : '') + '<span class="amark" aria-hidden="true">' + STAR + '</span></div>';
}
function closeMenus(keep) { document.querySelectorAll('.amenu:not([hidden])').forEach(x => { if (x === keep) return; x.hidden = true; const b = x.parentNode.querySelector('[data-more]'); if (b) b.setAttribute('aria-expanded', 'false'); }); }
function answerClick(e) {
  const t = e.target.closest('[data-acopy],[data-ashare],[data-reask],[data-more],[data-report]'); if (!t) return false;
  if (t.dataset.more !== undefined) { const menu = t.parentNode.querySelector('.amenu'), show = menu.hidden; closeMenus(menu); menu.hidden = !show; t.setAttribute('aria-expanded', String(show)); if (show) menu.querySelector('button').focus(); return true; }
  const m = findMsg(t.dataset.acopy || t.dataset.ashare || t.dataset.reask || t.dataset.report); if (!m) return true;
  if (t.dataset.acopy !== undefined) copyText(m.content).then(ok => { t.innerHTML = ok ? CK : I.copy; t.setAttribute('aria-label', ok ? 'Copied' : 'Could not copy'); setTimeout(() => { t.innerHTML = I.copy; t.setAttribute('aria-label', 'Copy'); }, 1500); });
  else if (t.dataset.ashare !== undefined) shareText(m.content);
  else if (t.dataset.reask !== undefined) askAgain(m);
  else { closeMenus(); openReport(m); }
  return true;
}
function askAgain(m) {   // the same question once more (with the same files and pictures)
  if (busy) return;
  let um = null; for (let i = cur.msgs.indexOf(m) - 1; i >= 0; i--) if (cur.msgs[i].role === 'user') { um = cur.msgs[i]; break; }
  if (!um) return;
  if (um.docs) docs = um.docs.map(d => ({ ...d }));
  if (um.imgs) pics = um.imgs.map((x, i) => ({ name: x.name, thumb: x.thumb, big: (BIG[um.at] || [])[i] || x.thumb }));
  stick = true; send(um.content);
}
/* Report this answer: stored for the owner of this TrivediAI (cloud/src/ai.js, /api/tai/report). */
let REP = null;
function openReport(m) {
  REP = { chat: cur.id, msg: mid(m), answer: String(m.content || (m.media && (m.media.did || m.media.prompt)) || (m.media ? m.media.mode : '')).slice(0, 4000) };
  $('#rbody').innerHTML = '<h2 id="rpT">Report this answer</h2><form class="rform"><fieldset class="reasons"><legend>What is wrong with it?</legend>' +
    [['wrong', 'Wrong or harmful'], ['offensive', 'Offensive'], ['other', 'Something else']].map(([v, l], i) => '<label class="reason"><input type="radio" name="reason" value="' + v + '"' + (i ? '' : ' checked') + '><span>' + l + '</span></label>').join('') +
    '</fieldset><label class="pf">Note <span>(optional)</span><textarea id="rNote" rows="3" maxlength="1000" placeholder="Say what happened"></textarea></label>' +
    '<p class="hint">A copy of this answer and your note are sent to the owner of this TrivediAI.</p><p class="err" id="rErr" role="alert"></p>' +
    '<div class="acts"><button type="submit" class="btn sun" id="rSend">Send report</button><button type="button" class="btn line" data-rclose="1">Cancel</button></div></form>';
  $('#rdlg').showModal();
}
function reportClick(e) { if (e.target.closest('[data-rclose]')) $('#rdlg').close(); }
async function sendReport(e) {
  e.preventDefault(); const btn = $('#rSend'), why = $('#rbody input[name=reason]:checked'); btn.disabled = true; $('#rErr').textContent = '';
  try {
    await api('POST', 'report', { ...REP, reason: why ? why.value : 'other', note: $('#rNote').value });
    $('#rbody').innerHTML = '<h2 id="rpT">Report sent</h2><p role="status">Thanks, this was sent to the owner of this TrivediAI.</p><div class="acts"><button type="button" class="btn sun" data-rclose="1">Done</button></div>';
  } catch (err) { $('#rErr').textContent = err.message; btn.disabled = false; }
}
const WHY = { wrong: 'Wrong or harmful', offensive: 'Offensive', other: 'Something else' };
const REPH = '<h2 id="rsT">Reported answers</h2>', REPC = '<div class="acts"><button type="button" class="btn line" data-sclose="1">Close</button></div>';
async function openReports() {
  $('#setdlg').close(); $('#repbody').innerHTML = REPH + '<p class="hint">Loading…</p>'; $('#reps').showModal();
  try { drawReports((await api('GET', 'reports')).reports || []); } catch (e) { $('#repbody').innerHTML = REPH + '<p class="err">' + esc(e.message) + '</p>' + REPC; }
}
function drawReports(list) {
  $('#repbody').innerHTML = REPH + (list.length ? list.map(r => '<div class="schcard rep"><div class="sct"><b>' + esc(WHY[r.reason] || r.reason) + '</b></div><p class="hint">' + esc(r.name || r.user) + ' · ' + esc(new Date(r.at).toLocaleString()) + '</p>' +
    (r.note ? '<p class="sp">' + esc(r.note) + '</p>' : '') + (r.answer ? '<details><summary>The answer</summary><p class="sp">' + esc(r.answer) + '</p></details>' : '') +
    '<div class="acts"><button type="button" class="btn line sm" data-rdone="' + esc(r.id) + '">Done, remove it</button></div></div>').join('') : '<p class="pempty">Nothing has been reported.</p>') + REPC;
}
function reportsClick(e) {
  if (e.target.closest('[data-sclose]')) return $('#reps').close();
  const b = e.target.closest('[data-rdone]'); if (!b) return; b.disabled = true;
  api('POST', 'reports/done', { id: b.dataset.rdone }).then(() => api('GET', 'reports')).then(r => drawReports(r.reports || [])).catch(err => { b.disabled = false; alert(err.message); });
}

function codeSwitch() {   // "Show code in answers", beside "Fix spelling as I type" (Dec 21 2026); off unless the person turns it on
  const row = document.createElement('div'); row.className = 'sws'; row.id = 'sws'; $('#fine').insertAdjacentElement('afterend', row);
  const spell = $('#spellOn'); if (spell) row.appendChild(spell.closest('label'));
  const lab = document.createElement('label'); lab.className = 'spsw'; lab.title = 'When this is off, long code in an answer stays folded';
  lab.innerHTML = '<input type="checkbox" role="switch" id="showCode"><span class="swk" aria-hidden="true"></span><span>Show code in answers</span>'; row.appendChild(lab);
  const cb = lab.querySelector('input'); cb.checked = showCode;
  cb.addEventListener('change', () => { showCode = cb.checked; try { localStorage.setItem('tai.showCode', showCode ? '1' : '0'); } catch (e) { /* none */ } OPENED.clear(); drawThread(true); });
}
function drawStatus() {
  const on = ST.online && ST.ready !== false && ST.models.length;
  $('#stat').innerHTML = '<i class="dot' + (on ? '' : ' off') + '"></i>' + (on ? 'Ready' : !ST.online ? 'The AI computer is not connected' : ST.ready === false ? 'The AI program is not running' : 'No AI model is installed yet')
  if (saveErr) $('#stat').innerHTML += '<br><span class="savewarn">' + esc(saveErr) + '</span>';
  const want = localStorage.getItem('tai.model'), sel = $('#model');
  sel.innerHTML = ST.models.map(m => '<option value="' + esc(m.name) + '"' + (m.name === want ? ' selected' : '') + '>' + esc((m.name === 'deepseek-v4-flash' ? 'DeepSeek V4 Flash' : m.name.replace(/:latest$/, '')) + (m.where === 'pc' ? ' · PC' : '')) + '</option>').join('') || '<option value="">No model</option>';
  sel.hidden = ST.models.length < 2;
  drawModelName();
}
const chatRow = c => '<div class="crow2' + (cur && c.id === cur.id ? ' on' : '') + '"><button type="button" class="citem" data-id="' + c.id + '">' + I.chat + '<span>' + esc(title(c).slice(0, 60)) + '</span>' + (unreadIds.has(c.id) && !(cur && c.id === cur.id) ? '<i class="udot" title="New scheduled answer"></i>' : '') + '</button>' +
  '<button type="button" class="ib cdel" data-del="' + c.id + '" aria-label="Delete chat: ' + esc(title(c).slice(0, 50)) + '" title="Delete this chat">' + I.trash + '</button></div>';
function dayRows(list) {   // phone / apps: the chats under Today, Yesterday, Earlier
  const t0 = new Date(); t0.setHours(0, 0, 0, 0); const y0 = t0.getTime() - 86400000;
  let h = '', was = '';
  for (const c of list) { const u = c.upd || Date.now(), g = u >= t0.getTime() ? 'Today' : u >= y0 ? 'Yesterday' : 'Earlier'; if (g !== was) { h += '<p class="day">' + g + '</p>'; was = g; } h += chatRow(c); }
  return h;
}
function drawChats() {
  const want = ($('#find') ? $('#find').value : '').trim().toLowerCase(), hit = c => !want || String(title(c)).toLowerCase().includes(want);
  $('#projs').innerHTML = projects.map(p => {
    const rows = chats.filter(c => c.proj === p.id && hit(c)), closed = want ? false : shut[p.id] === undefined ? !(cur && cur.proj === p.id) && !rows.length : shut[p.id];
    if (want && !rows.length) return '';
    return '<div class="pgroup"><div class="prow"><button type="button" class="ptog' + (closed ? '' : ' open') + '" data-tog="' + esc(p.id) + '" aria-expanded="' + !closed + '">' + I.caret + I.folder + '<span>' + esc(p.name) + '</span>' + (rows.length ? '<b>' + rows.length + '</b>' : '') + '</button>' +
      '<button type="button" class="ib pact" data-pedit="' + esc(p.id) + '" aria-label="Edit project ' + esc(p.name) + '" title="Name and notes">' + I.pen + '</button>' +
      '<button type="button" class="ib pact" data-pnew="' + esc(p.id) + '" aria-label="New chat in ' + esc(p.name) + '" title="New chat in this project">' + I.plus + '</button></div>' +
      (closed ? '' : rows.map(chatRow).join('') || '<p class="pempty">No chats yet. Press + to start one.</p>') + '</div>';
  }).join('') || (want ? '' : '<p class="pempty">Keep chats about one thing together, with notes the AI reads. Press + to make a project.</p>');
  const loose = chats.filter(c => (!c.proj || !projects.some(p => p.id === c.proj)) && hit(c));
  $('#chats').innerHTML = (phone() || INAPP ? dayRows(loose) : loose.map(chatRow).join('')) || (want && !$('#projs').innerHTML ? '<p class="pempty">No chats match.</p>' : '');
  drawProjSel(); drawSchedBtn();
}
function drawProjSel() {
  const sel = $('#proj'), at = cur ? cur.proj || '' : newProj;
  sel.innerHTML = '<option value="">No project</option>' + projects.map(p => '<option value="' + esc(p.id) + '"' + (p.id === at ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
  sel.value = projects.some(p => p.id === at) ? at : ''; sel.hidden = !projects.length;
  if ($('#sProj')) { $('#sProj').innerHTML = sel.innerHTML; $('#sProj').value = sel.value; $('#sProjL').hidden = !projects.length; }
}
async function sideClick(e) {
  const t = e.target.closest('[data-tog]'); if (t) { shut[t.dataset.tog] = t.classList.contains('open'); try { localStorage.setItem('tai.shut', JSON.stringify(shut)); } catch (er) { /* none */ } drawChats(); return; }
  const pe = e.target.closest('[data-pedit]'); if (pe) { editProj(projects.find(p => p.id === pe.dataset.pedit)); return; }
  const pn = e.target.closest('[data-pnew]'); if (pn) { if (busy) return; newProj = pn.dataset.pnew; shut[newProj] = false; drawer(false); cur = null; loadingId = ''; stick = true; drawChats(); drawThread(); focusQ(); return; }
  const d = e.target.closest('[data-del]');
  if (d) { if (confirm('Delete this chat from your account? It is gone on every device.')) { const id = d.dataset.del; api('POST', 'chats/delete', { id }).then(() => { chats = chats.filter(c => c.id !== id); delete saved[id]; if (cur && cur.id === id) cur = null; drawChats(); drawThread(); }).catch(err => alert(err.message)); } return; }
  const b = e.target.closest('[data-id]'); if (!b || busy) return;
  drawer(false); const c = chats.find(x => x.id === b.dataset.id); if (c) { stick = true; openChat(c); }
}
function editProj(p) {
  const d = $('#pdlg'); d.dataset.id = p ? p.id : '';
  $('#pdT').textContent = p ? 'Edit project' : 'New project'; $('#pName').value = p ? p.name : ''; $('#pNotes').value = p ? p.notes || '' : ''; $('#pDel').hidden = !p;
  d.showModal(); $('#pName').focus();
}
async function saveProj(e) {
  e.preventDefault(); const d = $('#pdlg'), id = d.dataset.id;
  try {
    const r = await api('POST', 'chats/project', { id: id || undefined, name: $('#pName').value, notes: $('#pNotes').value });
    const i = projects.findIndex(p => p.id === r.project.id); if (i >= 0) projects[i] = r.project; else { projects.push(r.project); newProj = r.project.id; shut[r.project.id] = false; if (!cur) { /* the next chat goes in it */ } }
    projects.sort((a, b) => a.name.localeCompare(b.name)); d.close(); drawChats(); drawThread();
  } catch (err) { alert(err.message); }
}
async function delProj() {
  const d = $('#pdlg'), id = d.dataset.id, p = projects.find(x => x.id === id); if (!p) return;
  if (!confirm('Delete the project "' + p.name + '"? Its chats are kept; they move to Chats.')) return;
  try { await api('POST', 'chats/project/delete', { id }); projects = projects.filter(x => x.id !== id); chats.forEach(c => { if (c.proj === id) c.proj = ''; }); if (newProj === id) newProj = ''; d.close(); drawChats(); drawThread(); } catch (err) { alert(err.message); }
}
async function moveChat() {
  const to = $('#proj').value;
  if (!cur) { newProj = to; drawThread(); return; }
  try { if (cur.msgs && cur.msgs.length) await api('POST', 'chats/move', { id: cur.id, project: to }); cur.proj = to; if (to) shut[to] = false; drawChats(); drawThread(); } catch (err) { alert(err.message); drawProjSel(); }
}
function srcThumb(src) {
  if (!src) return '';
  const url = src.local || (src.job ? fileUrl(src.job, src.from ? '' : 'source') : '');
  if (!url) return '<div class="src"><span>' + esc(src.name || 'file') + '</span></div>';
  return '<div class="src">' + (src.video ? '<video src="' + esc(url) + '" muted playsinline preload="metadata"></video>' : '<img src="' + esc(url) + '" alt="">') + '<span>' + esc(src.name || '') + '</span></div>';
}
function adBub(m) {
  const id = esc(m.job || m.key), act = [];
  let body = '';
  if (m.state === 'review' && m.plan) {
    const n = m.plan.length, mv = (m.ask && m.ask.photos) !== 'still', hasPh = m.plan.some(sc => sc.photo), mins = Math.max(2, Math.round(m.plan.reduce((t, sc) => t + (sc.photo && !mv ? 0.5 : 3.5), 0)));   // a moving scene: about 3.5 min on the Mac
    body = '<div class="plan"><p><b>Here is the ' + (m.ask && m.ask.style === 'cinema' ? 'Cinematic ' : '') + 'plan: ' + n + ' scene' + (n > 1 ? 's' : '') + '.</b> Change anything you like, then press Make. Making it takes about ' + mins + ' minutes on the Mac.</p>' +
      (hasPh ? '<label class="opt">Your photos <select data-adph="' + id + '"><option value="move"' + (mv ? ' selected' : '') + '>Bring to life (people move)</option><option value="still"' + (mv ? '' : ' selected') + '>Show as they are</option></select></label>' : '') +
      m.plan.map((sc, i) => '<div class="scene"><div class="sn">' + (i + 1) + '</div><div class="sf">' +
        (sc.size ? '<p class="hint">' + esc({ wide: 'Wide shot', medium: 'Medium shot', close: 'Close-up' }[sc.size] || '') + ', ' + esc({ in: 'camera moves in', out: 'camera pulls back', side: 'camera glides sideways', still: 'camera stays still' }[sc.move] || '') + (sc.turn ? '. <b>The big moment</b>' : '') + '</p>' : '') +
        '<label>What we see <textarea rows="2" data-k="' + id + '" data-i="' + i + '" data-f="show">' + esc(sc.show) + '</textarea></label>' +
        (m.ask && m.ask.voice !== 'none' ? '<label>What is said <textarea rows="2" data-k="' + id + '" data-i="' + i + '" data-f="say">' + esc(sc.say) + '</textarea></label>' : '') +
        '<label>Words on screen <input data-k="' + id + '" data-i="' + i + '" data-f="caption" value="' + esc(sc.caption) + '" placeholder="None"></label>' +
        ((m.picNames || []).length || (KITINFO && KITINFO.site && (KITINFO.site.photos || []).length) ? '<label>Picture <span class="pick"><select data-k="' + id + '" data-i="' + i + '" data-f="photo"><option value="">The AI makes it</option>' + (m.picNames || []).map((nm, n) => '<option value="u' + (n + 1) + '"' + (sc.photo === 'u' + (n + 1) ? ' selected' : '') + '>My picture ' + (n + 1) + ': ' + esc(nm.slice(0, 40)) + '</option>').join('') + ((KITINFO && KITINFO.site && KITINFO.site.photos) || []).filter(p => p.use !== false || sc.photo === p.id).map(p => '<option value="' + p.id + '"' + (sc.photo === p.id ? ' selected' : '') + '>' + (PHN[p.src] || 'Website photo') + ' ' + p.id.slice(1) + '</option>').join('') + '</select>' + (sc.photo && /^[pgfi]/.test(sc.photo) ? '<img src="/api/tai/brand/file?kind=photo:' + esc(sc.photo) + '" alt="">' : '') + '</span></label>' : '') + '</div>' +
        (n > 1 ? '<button type="button" class="x" data-drop="' + id + '" data-i="' + i + '" aria-label="Remove scene ' + (i + 1) + '">✕</button>' : '') + '</div>').join('') + '</div>';
    if (adOn()) act.push('<button type="button" class="btn sun sm" data-make="' + id + '">Make the ad</button>', '<button type="button" class="btn line sm" data-cancel="' + id + '">Cancel</button>');
  } else if (m.state === 'done') {
    body = '<video class="out" controls playsinline preload="metadata" src="' + esc(fileUrl(m.job)) + '"></video>';
    act.push('<a class="btn line sm" href="' + esc(fileUrl(m.job, '', true)) + '" download>Download</a>');
  } else if (m.state === 'failed' || m.state === 'cancelled' || m.error) {
    body = '<p class="err">' + esc(m.state === 'cancelled' ? 'Cancelled.' : (m.error || 'It stopped with a problem.')) + '</p>';
    if (m.ask && mediaOn()) act.push('<button type="button" class="btn line sm" data-again="' + id + '">Try again</button>');
  } else {
    const planning = m.phase !== 'make';
    const t = m.state === 'uploading' ? 'Sending your files to the Mac… ' + (m.pct || 0) + '%' : m.state === 'waiting' ? (m.ahead ? 'Waiting for ' + m.ahead + ' job' + (m.ahead > 1 ? 's' : '') + ' ahead of it' : 'Starting…') : planning ? 'Planning the scenes…' : (m.note || 'Making your ad') + '…';
    const el = m.started ? Date.now() - m.started : 0;
    body = '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(t) + '</b>' + (m.state === 'working' && el ? '<span class="tm">' + mmss(el) + (!planning && m.plan ? ' · usually about ' + Math.max(2, Math.round(m.plan.length * 3.5)) + ' min' : '') + '</span>' : '') + '</div>' +
      (m.state === 'working' && !planning ? '<div class="bar"><i style="width:' + (m.progress || 1) + '%"></i></div>' : '') +
      '<p class="hint">' + (planning ? 'The AI is splitting your script into scenes. You check them before anything is made.' : 'You can close this page. The ad keeps being made on the Mac and shows up here when you come back.') + '</p>';
    if (m.job && (m.state === 'waiting' || m.state === 'working')) act.push('<button type="button" class="btn line sm" data-cancel="' + id + '">Cancel</button>');
  }
  const meta = m.state === 'done' && m.took ? 'Ad' + (m.seconds ? ' · ' + Math.round(m.seconds) + ' s long' : '') + ' · made on the Mac in ' + mmss(m.took) : '';
  return '<div class="msg ai"><div class="bub media">' + body + (act.length ? '<div class="acts">' + act.join('') + '</div>' : '') + '</div>' + (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') + '</div>';
}
function mediaBub(m) {
  if (m.mode === 'ad') return adBub(m);
  if (m.mode === 'code') return codeBub(m);
  if (m.mode === 'doc') return docBub(m);
  const k = m.mode === 'video' ? 'video' : 'picture', id = esc(m.job || m.key), act = [];
  let body = '';
  const rw = m.rewrote ? '<details class="rw"><summary>Changed your earlier request as you asked</summary><p>' + esc(m.rewrote) + '</p></details>' : '';
  if (m.state === 'rewriting') return '<div class="msg ai"><div class="bub media"><div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>Changing your earlier request…</b></div><p class="hint">Your message reads like a change to the last ' + k + ', so the AI is rewriting that request with it first.</p></div></div>';
  if (m.state === 'done') {
    body = (m.did ? '<p class="did">' + esc(m.did) + '</p>' : '') + (m.mode === 'video' ? '<video class="out" controls playsinline preload="metadata" src="' + esc(fileUrl(m.job)) + '"></video>' : '<a href="' + esc(fileUrl(m.job)) + '" target="_blank" rel="noopener"><img class="out" src="' + esc(fileUrl(m.job)) + '" alt="' + esc(m.prompt || '') + '"></a>');
    act.push('<a class="btn line sm" href="' + esc(fileUrl(m.job, '', true)) + '" download>Download</a>', ...(mediaOn() ? ['<button type="button" class="btn line sm" data-change="' + id + '">Change this</button>'] : []));
  } else if (m.state === 'failed' || m.state === 'cancelled' || m.error) {
    body = '<p class="err">' + esc(m.state === 'cancelled' ? 'Cancelled.' : (m.error || 'It stopped with a problem.')) + '</p>';
    if (m.ask && mediaOn()) act.push('<button type="button" class="btn line sm" data-again="' + id + '">Try again</button>');
  } else {
    const t = m.state === 'uploading' ? 'Sending your file to the Mac… ' + (m.pct || 0) + '%' : m.state === 'waiting' ? (m.ahead ? 'Waiting for ' + m.ahead + ' job' + (m.ahead > 1 ? 's' : '') + ' ahead of it' : 'Starting…') : /^Making part/.test(m.note || '') ? m.note + '…' : (m.edit ? 'Changing your ' : 'Making your ') + k + '…';
    const el = m.started ? Date.now() - m.started : 0, eta = (m.eta || 0) * 1000;
    const pct = m.progress > 0 ? m.progress : eta ? Math.min(95, Math.round(el / eta * 100)) : 0;
    body = '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(t) + '</b>' + (m.state === 'working' && el ? '<span class="tm">' + mmss(el) + (eta ? ' · usually about ' + mmss(eta) : '') + '</span>' : '') + '</div>' + (m.state === 'working' ? '<div class="bar"><i style="width:' + pct + '%"></i></div>' : '') + '<p class="hint">' + (m.mode === 'video' ? 'You can close this page. The video keeps being made on the Mac and shows up here when you come back.' : 'This takes about half a minute.') + '</p>';
    if (m.job && (m.state === 'waiting' || m.state === 'working')) act.push('<button type="button" class="btn line sm" data-cancel="' + id + '">Cancel</button>');
  }
  const meta = m.state === 'done' && m.took ? (m.edit ? 'Changed video' : m.mode === 'video' ? 'Video' : 'Picture') + ' · made on the Mac in ' + mmss(m.took) : '';
  return '<div class="msg ai"><div class="bub media">' + rw + body + (act.length ? '<div class="acts">' + act.join('') + '</div>' : '') + '</div>' + (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') + '</div>';
}
function bubble(m) {
  const h = bubble0(m);
  return m.sched && !m.schedCard ? h.replace(/^(<div class="msg [a-z]+">)/, '$1<div class="schlab">' + I.clock + (m.role === 'user' ? 'Scheduled' : 'Scheduled · ' + esc(m.sched.when || '')) + '</div>') : h;
}
function bubble0(m) {
  if (m.schedCard) return schedCardBub(m);
  if (m.agent && m.role === 'assistant') return agentBub(m);
  if (m.media && m.role === 'assistant') {   // a finished picture, video, ad or document can be reported too
    const h = mediaBub(m.media); if (m.media.state !== 'done') return h;
    const was = /<div class="meta">([^<]*)<\/div><\/div>$/.exec(h);
    return (was ? h.slice(0, was.index) : h.replace(/<\/div>$/, '')) + answerBar(m, was ? was[1] : '') + '</div>';
  }
  if (m.role === 'user') return '<div class="msg user">' + (m.src ? srcThumb(m.src) : '') + (m.imgs && m.imgs.length ? '<div class="uimgs">' + m.imgs.map(x => '<a href="' + esc(x.thumb) + '" target="_blank" rel="noopener" title="' + esc(x.name) + '"><img src="' + esc(x.thumb) + '" alt="' + esc(x.name) + '"></a>').join('') + '</div>' : '') + (m.docs && m.docs.length ? '<div class="docs">' + m.docs.map(d => '<span class="doc"><b>' + esc(d.kind) + '</b>' + esc(d.name) + '</span>').join('') + '</div>' : '') + (m.pics ? '<div class="docs"><span class="doc">+ ' + m.pics + ' more picture' + (m.pics > 1 ? 's' : '') + '</span></div>' : '') + '<div class="bub">' + (m.ask ? '<span class="tag">' + ({ video: 'Video', ad: 'Ad', code: 'Code', browser: 'Browser' }[m.ask] || 'Picture') + '</span>' : '') + esc(m.content) + '</div></div>';
  return '<div class="msg ai"><div class="bub">' + (m.content ? md(m.content, m.wait) : '') + (m.wait ? '<span class="wait live"><i></i><i></i><i></i>' + (m.status ? ' <em>' + esc(m.status) + '</em>' : m.thinking ? ' <em>Thinking</em>' : m.content ? '' : ' <em class="phonly">Working</em>') + '</span>' : '') + (m.error ? '<p class="err">' + esc(m.error) + '</p>' : '') + '</div>' + (window.TaiBooks ? window.TaiBooks.under(m) : '') /* Dec 30 2026: Ledger Desk cards (books.js) */ + (window.TaiApps ? window.TaiApps.chips(m) : '') + (window.TaiMemory ? window.TaiMemory.chips(m) : '') + (!m.wait && (m.content || (m.error && cur && cur.msgs[cur.msgs.length - 1] === m)) ? answerBar(m, esc(m.meta || '')) : m.meta ? '<div class="meta">' + esc(m.meta) + '</div>' : '') + '</div>';
}
function drawThread(keep) {
  syncFolders();
  if (loadingId) return;   // the placeholder stays until the chat arrives
  const col = $('#col'), th = $('#thread');
  if (!keep) stick = true;
  const atEnd = stick && th.scrollHeight - th.scrollTop - th.clientHeight < 80;
  const pj = projects.find(p => p.id === (cur ? cur.proj : newProj));
  drawTitle(cur ? title(cur).slice(0, 80) : '', pj ? pj.name : '');
  drawModeChip();
  const off = !ST.online ? '<div class="banner"><b>The AI computer is not connected right now.</b> ' + (ST.admin ? 'Check that the Mac is on and that Trivedi Home is running.' : 'Try again in a little while.') + '</div>' : ST.ready === false ? '<div class="banner"><b>The AI program is not running on the Mac.</b></div>' : !ST.models.length ? '<div class="banner"><b>No AI model is installed on the Mac yet.</b></div>' : '';
  if (!cur || !cur.msgs.length) { col.dataset.key = ''; col._parts = null; col.innerHTML = off + `<div class="empty"><span class="mark" style="width:54px;height:54px;border-radius:16px;margin:0 auto">${STAR}</span><h2 class="ask">What can I help with?</h2><h2 class="greet">${esc(window.TaiLook ? window.TaiLook._.greeting(firstName(), new Date().getHours()) : 'Hi ' + firstName())}</h2><p class="greet2">What can I help with?</p><p>${mediaOn() ? 'Ask a question, add a photo to ask about it (a math problem, a letter, a bill), or make a picture or video.' : eyesOn() ? 'Ask a question, or add a photo with + and ask about it (a math problem, a letter, a bill).' : 'Ask a question, paste something to fix, or try one of these.'}</p>
      <div class="ideas phideas">${(mediaOn() ? '<button type="button" data-ido="say" data-say="Make a picture of ">' + I.image + '<b>Make a picture</b></button>' : '') + '<button type="button" data-ido="say" data-say="Write a message to ">' + I.pen + '<b>Write a message</b></button>' + (docOn() && $('#modes [data-mode="doc"]') ? '<button type="button" data-ido="doc">' + I.page + '<b>Make a document</b></button>' : '') + (eyesOn() || mediaOn() ? '<button type="button" data-ido="photo">' + I.cam + '<b>Ask about a photo</b></button>' : '<button type="button" data-ido="say" data-say="Explain in simple words: ">' + I.chat + '<b>Explain something</b></button>')}</div>
      <div class="ideas">${(mediaOn() ? [['Make a picture', 'Make a picture of a cozy hotel lobby at night with warm lamps and a welcome sign.'], ['Make a video', 'Make a video of rain falling on a hotel parking lot at dusk, the camera slowly moving toward the lit entrance.']] : []).concat([['Write a message', 'Write a friendly reminder to staff about clocking in on time.'], ['Explain something', 'Explain what a night audit does in a hotel, in simple words.'], ['Fix my writing', 'Fix the grammar and make this sound professional: '], ['Help with code', 'Write a JavaScript function that adds up a list of prices in cents and returns dollars.']]).map(([a, b]) => '<button type="button" data-idea="' + esc(b) + '"><b>' + a + '</b><span>' + esc(b) + '</span></button>').join('')}</div></div>`; th.scrollTop = 0; drawJump(); return; }
  // Only messages that changed are redrawn, so a video that is playing keeps playing while another one is being made.
  const parts = cur.msgs.map(bubble), key = cur.id + '|' + off;
  if (col.dataset.key !== key || !col._parts || col._parts.length > parts.length) { col.dataset.key = key; col.innerHTML = off + parts.map(h => '<div class="mw">' + h + '</div>').join(''); col._parts = parts; }
  else {
    const ws = col.querySelectorAll(':scope > .mw');
    parts.forEach((h, i) => { if (col._parts[i] === h) return; if (ws[i] && ws[i].contains(document.activeElement) && document.activeElement.matches('textarea,input')) { parts[i] = col._parts[i]; return; } if (ws[i]) ws[i].innerHTML = h; else col.insertAdjacentHTML('beforeend', '<div class="mw">' + h + '</div>'); });
    col._parts = parts;
  }
  if (atEnd || !keep) th.scrollTop = th.scrollHeight;
  drawJump();
  if ((mediaOn() || docOn()) && $('#modes')) drawModes();   // the hint under the box follows the last video in the chat
}
function newChat() { if (busy) return; if (window.TaiLook) window.TaiLook.back(); cur = null; newProj = ''; pendId = ''; loadingId = ''; drawChats(); drawThread(); focusQ(); }
function setBusy(b) { busy = b; const s = $('#send'); s.innerHTML = b ? I.stop : I.up; s.classList.toggle('stop', !!b); s.setAttribute('aria-label', b ? 'Stop' : 'Send'); }

// Dec 30 2026: a turn Ledger Desk answered on this device (books.js): the question and a line without numbers; nothing went to the AI
function booksAdd(text, a) {
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; }
  cur.upd = Date.now(); cur.msgs.push({ role: 'user', content: text }, a);
  $('#q').value = ''; $('#q').style.height = 'auto'; stick = true; save(); drawChats(); drawThread(); focusQ();
}
async function send(text, o) {
  text = String(text || '').trim();
  if (codeOn() && mode === 'code') return sendCode(text);
  if (deskAllowed() && mode === 'browser') return sendBrowser(text);
  if (compOn() && mode === 'computer') return sendComputer(text);
  if (buildOn() && mode === 'build') return sendBuild(text);
  if (filesOn() && mode === 'files') return sendFiles(text);
  if (docOn() && mode === 'doc') return sendDoc(text);
  if (mediaOn() && mode === 'ad') return sendAd(text);
  const cin = cineAsk(text); if (cin && !busy) return sendAd(text, cin);
  if (text && editsNow()) { const e = editable(); attach = { from: e.job, name: e.mode === 'ad' ? 'the ad above' : 'the video above', video: true, edit: true }; mode = 'video'; return sendMedia(text); }
  if (mediaOn() && (mode === 'image' || mode === 'video')) return sendMedia(text);
  if (ownVid()) {
    if (busy) return;
    if (vidEditOn() && !vidQuestion(text)) { mode = 'video'; attach.edit = true; return sendMedia(text); }
    if (!eyesOn()) { alert(vidEditOn() ? 'Say what to change, for example: cut the first 5 seconds.' : 'Changing videos is not turned on for your login. Ask the account owner.'); return; }
    if (!vidEditOn() && !vidQuestion(text)) { alert(mediaOn() ? 'The Mac cannot change your own videos right now. Try again later.' : 'Changing videos is not turned on for your login. Ask the account owner.'); return; }
    const f = attach.file; let fr; try { fr = await vidFrames(f); } catch (e) { alert(f.name + ' could not be opened here to look at it. You can still say what to change in it.'); return; }
    setAttach(null); pics = fr; docs.push({ name: f.name, kind: 'Video', text: 'A video, ' + fr.len + ' long. The pictures with this message were taken from it at ' + fr.map(x => x.at).join(', ') + '. Its sound was not listened to; say so if the question is about the sound.', chars: 1 });
    if (!text) text = 'What is in this video?';
  }
  if (docs.some(d => !d.chars)) { alert('Still reading a file. Try again in a moment.'); return; }
  if (!text && docs.length) text = docs.length > 1 ? 'Read these files.' : 'Read this file.';
  if (!text && pics.length) text = pics.length > 1 ? 'What is in these pictures?' : 'What is in this picture?';
  if (!text || busy) return;
  if (window.TaiBooks && !(o && o.noBooks) && mode === 'chat' && !pics.length && !docs.length && await window.TaiBooks.local(text)) return;   // Dec 30 2026: a plain money question about the person's own books is answered by their open Ledger Desk tab, on this device (books.js)
  if (busy) return;
  const D0 = window.trivediDesktop, desk = !!(D0 && D0.previewHtml);
  if (desk && cur && !pics.length && !docs.length && REOPEN.test(text) && currentPage()) {   // "open it in the browser" with a page already made: just show it again, no AI needed
    const pg = currentPage(); cur.msgs.push({ role: 'user', content: text });
    showLive(pg).then(ok => { cur.msgs.push({ role: 'assistant', content: ok ? 'It is open in the browser on the right.' : 'I could not open it in the browser. Press Open preview on the page above.' }); $('#q').value = ''; $('#q').style.height = 'auto'; save(); drawChats(); drawThread(true); });
    return;
  }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; }
  const photos = pics.map(x => x.file).filter(Boolean);   // the photos he added: if the AI decides to make a picture / video from them, they are its start
  const um = { role: 'user', content: text }; if (docs.length) { um.docs = docs.map(d => ({ name: d.name, kind: d.kind, chars: d.chars, text: d.text })); docs = []; drawAtt(); }
  if (pics.length) { um.at = Date.now(); um.imgs = pics.map(x => ({ name: x.name, thumb: x.thumb })); BIG[um.at] = pics.map(x => x.big); pics = []; drawAtt(); }
  cur.upd = Date.now(); cur.msgs.push(um); const a = { role: 'assistant', content: '', wait: true, at: Date.now() }; cur.msgs.push(a);
  $('#q').value = ''; $('#q').style.height = 'auto'; setBusy({}); drawChats(); drawThread();
  const t0 = Date.now(); let make = null, bld = null, sch = null, use = null;   // the AI chose to make a picture / video (declared out here: it is used after the try)
  try {
    let room = 4;   // at most 4 pictures go with a question: the newest ones (full size while the page is open, else the small copy)
    const list = cur.msgs.slice(0, -1).map(m => m.media ? mediaNote(m) : !m.ask && m.content ? { role: m.role, content: withDocs(m), m } : null).filter(Boolean).reverse().map(o => {
      const x = { role: o.role, content: o.content }; if (o.m.imgs && o.m.imgs.length && room > 0) { const all = BIG[o.m.at] || o.m.imgs.map(i => i.thumb); x.images = all.slice(0, room).map(u => String(u).replace(/^data:image\/\w+;base64,/, '')); room -= x.images.length; } return x; }).reverse();
    const cp = currentPage(), small = !!(cp && cp.body.length <= PAGE_SEND_MAX);   // the page the person is looking at goes with the question
    const ask = { model: $('#model').value, chat: cur.id, project: cur.proj || '', auto: true, sched: true, tz: TZ(), build: buildOn(), desktop: desk, desk: deskAllowed(), comp: compOn(), apps: window.TaiApps ? window.TaiApps.wanted() : [], messages: cp ? list.map(x => x.role === 'assistant' ? { ...x, content: stripPages(x.content) || x.content } : x) : list };   // old copies of the page never travel (Dec 19 2026: a big page rewritten a few times made 'too much text')
    if (cp) ask.page = small ? { name: cp.name, html: cp.body } : { name: cp.name, tooBig: true };
    const r = await api('POST', 'ask', ask);
    if (r.skills && r.skills.length) a.skills = r.skills;   // the person's own saved instructions were used (Plugins > Skills): a chip under the answer
    busy.id = r.id; let from = 0, miss = 0;
    for (;;) {
      await new Promise(res => setTimeout(res, 450));
      let p; try { p = await api('GET', 'part?id=' + r.id + '&from=' + from); miss = 0; } catch (e) { if (e.status === 404 || ++miss > 6) throw e; continue; }
      if (p.text) { a.content = tidyPage(a.content + p.text); from = p.next; }
      a.thinking = p.thinking && !a.content; a.status = p.status || '';
      if (p.error) a.error = p.error;
      if (p.make) make = p.make;
      if (p.schedule) sch = p.schedule;   // the AI chose to schedule a task: the page keeps it (below)
      if (p.src) a.src = (a.src || []).concat([p.src]);   // the AI looked something up in one of the person's apps (Your apps): a small source chip under the answer
      if (p.ask && window.TaiBooks) window.TaiBooks.asked(p.ask, { id: r.id, a });   // Dec 30 2026: the AI asks for numbers from Ledger Desk: the person sees the exact text and presses Send or Don't send (books.js)
      if (p.mem && p.mem.length) a.mem = (a.mem || []).concat(p.mem);   // the AI saved or forgot something (Memory): a small chip under the answer
      if (p.use && ((p.use.kind === 'browser' && deskAllowed()) || (p.use.kind === 'computer' && compOn()))) use = p.use;   // the AI took over the browser or the PC (Dec 19 2026): the same Browser / Computer task the buttons start (below)
      if (p.build && buildOn()) bld = p.build;   // the AI decided the message asks for a website: Code mode builds it (TrivediAI Desktop only)   // the AI decided the message asks for a picture or a video
      if (p.done) { a.meta = (r.model || '').replace(/:latest$/, '') + ' · ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s' + (busy.stopped ? ' · stopped' : ''); a.spd = speedText(p.stats); break; }
      drawThread(true);
    }
  } catch (e) { a.error = e.message; }
  a.wait = false; delete a.thinking; delete a.status;
  if (sch && !a.error) {   // scheduled task: no answer now, a card with Edit / Pause / Delete
    if (!a.content.trim()) cur.msgs.pop(); else delete a.meta;
    return addSchedCard(sch);
  }
  if (make && !a.error) {   // Dec 19 2026: no Picture / Video buttons: the AI chose to make one. Start the same job Picture / Video mode would (with his photos, if he added any).
    if (!a.content.trim()) cur.msgs.pop(); else delete a.meta;
    setBusy(null); drawChats(); drawThread(true); focusQ();
    return sendMedia(make.prompt, { mode: make.mode, shape: make.shape, seconds: make.seconds, files: photos });
  }
  if (use && !a.error) {   // Dec 19 2026: plain Chat takes over the browser or the PC: no need to press Browser / Computer first, the same task starts in this chat (no second message of his)
    if (AGENT_ACTIVE) { a.content = (a.content.trim() ? a.content.trim() + '\n\n' : '') + 'A task is still running. Press Stop on it (or wait until it finishes), then ask me again.'; }
    else {
      if (!a.content.trim()) cur.msgs.pop(); else delete a.meta;
      setBusy(null); drawChats(); drawThread(true); focusQ();
      return use.kind === 'computer' ? sendComputer(use.task, { fromChat: true }) : sendBrowser(use.task, { fromChat: true });
    }
  }
  if (bld && !a.error && !AGENT_ACTIVE) {   // Dec 19 2026: no need to press Code first: the same building flow starts with his words
    if (!a.content.trim()) cur.msgs.pop(); else delete a.meta;
    setBusy(null); drawChats(); drawThread(true); focusQ();
    return sendBuild(bld.request);
  }
  if (!a.content && !a.error) a.error = 'No answer came back. Try again.';
  setBusy(null); save(); drawThread(true); focusQ();
  if (!a.error && desk) { const ps = pagesIn(a.content); if (ps.length) showLive(ps[ps.length - 1]); }   // a page (or a changed page) is shown in the browser on the right by itself
}
function mediaNote(m) {   // what the AI made earlier, in words, so "make it night" can be written as a full new description
  const x = m.media; if (!x || (x.mode !== 'image' && x.mode !== 'video') || !x.prompt) return null;
  return { role: 'assistant', content: '(I made a ' + (x.mode === 'video' ? 'video' : 'picture') + ' for the person. The description I used: ' + String(x.prompt).slice(0, 600) + ')', m: {} };
}
/* ----- pictures and video (site owner): made on the Mac by Draw Things; the files stay on the Mac ----- */
const VWORDS = /\b(video|videos|clip|animate|animation|animated|movie|film)\b/i, PWORDS = /\b(picture|pictures|image|images|photo|photos|drawing|logo|poster|illustration|wallpaper|flyer|painting|artwork)\b/i, MAKE = /\b(make|create|generate|draw|design|paint|render|produce|give me|show me|turn)\b/i;
/* Owner, Dec 17: TrivediAI must never switch to Picture or Video by itself (he first talks the instructions through in Chat, then
   taps Video or Picture and pastes them). So nothing guesses the mode from the words any more; guess() is kept only as a no-op. */
function takePics() {   // photos added while in Chat become the picture/video's starting photos when he taps Picture or Video
  if ((mode !== 'image' && mode !== 'video') || attach || !pics.some(p => p.file)) return;
  const fs = pics.filter(p => p.file).map(p => p.file); pics = pics.filter(p => !p.file);
  setAttach({ file: fs[0], name: fs[0].name || 'photo.jpg', video: false });
  for (const f of fs.slice(1, 8)) more.push({ file: f, name: f.name || 'photo.jpg', local: URL.createObjectURL(f) });
  drawAtt();
}
function guess() { return; }
function oldGuess() {
  if (!mediaOn() || picked || mode === 'ad' || mode === 'code') return;
  if (pics.length) { if (mode !== 'chat') { mode = 'chat'; drawModes(); } return; }   // a question about the photos he added
  const t = $('#q').value, was = mode, last = !attach && t.length < 400 && FOLLOW.test(t) && !NEWONE.test(t) ? lastAsk() : null;
  if (last) { mode = last.mode; if (mode !== was) drawModes(); return; }   // "make it shorter" right after a video: a change to that video
  mode = attach ? (VWORDS.test(t) || (attach.video && !PWORDS.test(t)) ? 'video' : 'image') : MAKE.test(t) && VWORDS.test(t) ? 'video' : MAKE.test(t) && PWORDS.test(t) ? 'image' : 'chat';
  if (mode !== was) drawModes();
}
/* ----- Ad settings on a phone (Dec 21 2026): one button that says what is picked, and a sheet with every choice in full.
   The four lists (#adShape ...) stay the only place the values live, so a computer shows them as before. ----- */
const cineOn = () => !!(ST && ST.ad && ST.ad.cinema);   // the Mac has the Cinematic style (Trivedi Home 1.40.0)
const adPicks = () => (cineOn() ? [['adStyle', 'Style']] : []).concat(AD_PICKS);
const AD_PICKS = [['adShape', 'Shape'], ['adLen', 'Length'], ['adVoice', 'Voice'], ['adPhotos', 'Your photos']];
function drawAdSum() { const el = $('#adSumT'); if (el) el.textContent = (cineOn() && $('#adStyle').value === 'cinema' ? [['adStyle']] : []).concat(AD_PICKS.slice(0, 3)).map(([id]) => { const s = $('#' + id); return s.options[s.selectedIndex].textContent; }).join(' · '); }
function drawAdSheet() {
  $('#adbody').innerHTML = adPicks().map(([id, name]) => { const s = $('#' + id); return '<fieldset class="adset"><legend>' + name + '</legend><div role="radiogroup" aria-label="' + name + '">' +
    [...s.options].map(o => '<button type="button" role="radio" aria-checked="' + (o.value === s.value) + '" data-adv="' + id + '" data-v="' + esc(o.value) + '">' + esc(o.textContent) + '</button>').join('') + '</div></fieldset>'; }).join('') +
    '<div class="acts"><button type="button" class="btn line" data-adkit>Brand kit</button><span class="tsp"></span><button type="button" class="btn sun" data-addone>Done</button></div>';
}
function openAdSheet() { drawAdSheet(); $('#adsheet').showModal(); }
function adSheetClick(e) {
  const b = e.target.closest('[data-adv]');
  if (b) { const s = $('#' + b.dataset.adv); s.value = b.dataset.v; s.dispatchEvent(new Event('change')); drawAdSheet(); drawAdSum(); const n = $('#adbody [data-adv="' + b.dataset.adv + '"][aria-checked="true"]'); if (n) n.focus(); return; }
  if (e.target.closest('[data-adkit]')) { $('#adsheet').close(); $('#kitBtn').click(); }
  else if (e.target.closest('[data-addone]')) $('#adsheet').close();
}
function drawModes() {
  if (!modesOn()) return;
  drawAdSum();
  const ed = editsNow(); document.querySelectorAll('#modes [data-mode]').forEach(b => { const on = b.dataset.mode === mode && !ed; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  $('#shapeL').hidden = mode === 'chat' || mode === 'ad' || mode === 'code' || mode === 'browser' || mode === 'computer' || mode === 'build' || mode === 'files' || mode === 'doc'; $('#docOpts').hidden = mode !== 'doc'; $('#secsL').hidden = mode !== 'video'; $('#adOpts').hidden = mode !== 'ad'; if ($('#adStyleL')) $('#adStyleL').hidden = !cineOn(); if ($('#codeOpts')) $('#codeOpts').hidden = mode !== 'code'; $('#clip').hidden = mode === 'code' || mode === 'browser' || mode === 'computer' || mode === 'build' || mode === 'files';
  if (mode === 'code' && !codeOn()) mode = 'chat';
  if (mode === 'ad' && !adOn()) mode = 'chat';
  if (mode === 'browser' && !deskAllowed()) mode = 'chat';
  if (mode === 'computer' && !compOn()) mode = 'chat';
  if (mode === 'build' && !buildOn()) mode = 'chat';
  if (mode === 'files' && !filesOn()) mode = 'chat';
  if (mode === 'doc' && !docOn()) mode = 'chat';
  syncFolders();
  const M = ST.media || {}, A = ST.ad || {}, vo = $('#adVoice').value;
  const miss = mode === 'image' && !M.image ? 'The picture maker is not ready on the Mac yet. ' + (M.why || '') : mode === 'video' && !M.video ? 'The video maker is not ready on the Mac yet. ' + (M.why || '') :
    mode === 'ad' && !A.ready ? 'The Ad Maker is not ready on the Mac yet. ' + (A.why || '') : mode === 'ad' && (vo === 'man' || vo === 'woman') && !A.voice ? 'The AI voice is not set up on the Mac yet. Choose "My recording" or "No voice" for now.' : mode === 'ad' && vo === 'upload' && !(attach && attach.audio) ? 'Add your recording with the paperclip.' : mode === 'code' && !ST.code.ready ? 'Code mode is not ready on the Mac yet. ' + (ST.code.why || '') : '';
  $('#q').placeholder = mode === 'doc' ? 'Say what to make, for example: a cleaning checklist for my hotel' : mode === 'files' ? 'Tell the AI what to do with your files' : mode === 'build' ? 'Tell the AI what to build (a website, a small app…)' : mode === 'browser' ? 'Tell the AI what to do in the browser' : mode === 'computer' ? 'Tell the AI what to do on this PC' : ownVid() ? (vidEditOn() ? 'Say what to change in your video' : 'Ask about your video') : editsNow() ? 'Say what to change in the ' + (editable().mode === 'ad' ? 'ad' : 'video') + ' above' : mode === 'video' && attach && attach.edit ? 'Say what to change in the video' : mode === 'image' ? (attach ? 'Say what to change in the picture' : 'Describe the picture to make') : mode === 'video' ? (attach ? 'Say what the video should show' : 'Describe the video to make') : mode === 'ad' ? 'Paste your ad script here' : mode === 'code' ? 'Say what to change, in plain words' : 'Ask TrivediAI anything';
  $('#fine').textContent = mode === 'doc' ? 'The AI writes the file on our own Mac. You can attach a Word, Excel, PDF or text file for it to use. Check it before you use it.' : mode === 'files' ? 'The AI only touches the folders you choose. It asks before it moves, renames or deletes anything (deleted files go to the Recycle Bin).' : mode === 'build' ? 'The AI builds in a folder on this PC (Documents › TrivediAI Projects). It asks before it runs or deletes anything.' : mode === 'browser' ? 'The AI works in the browser on the right. It asks before it saves, sends or deletes anything. You type passwords yourself.' : mode === 'computer' ? 'The AI uses your mouse and keyboard. It asks before it saves, sends, deletes or installs anything. Press Ctrl+Shift+F12 to stop.' : editsNow() ? (editable().mode === 'ad' ? 'Your message changes the ad above (shorter, cut a part, words on screen, music, a voice).' : 'Your message changes the video above (shorter, words on screen, music, a voice, or what it shows).') + (phone() ? ' To ask something else, press the X in the box.' : ' To ask something else, tap Chat first.') : miss || (mode === 'video' ? (secs > 10 ? 'Longer than 10 seconds: made in parts of up to 10 s that carry on from each other, about ' + Math.round(secs / 10 * 4) + ' minutes. Chat waits until it is done.' : 'Videos take a few minutes. While one is being made, chat answers wait until it is done.') : mode === 'image' ? 'Pictures take about half a minute. Everything is made on our own Mac.' : mode === 'ad' ? 'You check the scenes before anything is made. Your logo, ending card and music come from the Brand kit.' : mode === 'code' ? 'The AI on the Mac makes the change in its own copy. Nothing goes live until you press Make it live.' : fineText());
  if (!miss && mode === 'chat' && pics.length) $('#fine').textContent = 'Your picture' + (pics.length > 1 ? 's are' : ' is') + ' read by the picture reader on the Mac (it can read handwriting, math problems and documents).';
  if (!miss && ownVid()) $('#fine').textContent = vidEditOn() ? 'For example: cut the first 5 seconds, make it faster, add the words Grand Opening, add music. Or ask a question about it.' : 'The AI looks at 4 pictures from your video. It does not hear the sound.';
  $('#fine').classList.toggle('warn', !!miss);
  $('#fine').classList.toggle('plain', !miss && $('#fine').textContent === fineText());
  drawModeChip();
}
function setAttach(a) {
  if (attach && attach.local) URL.revokeObjectURL(attach.local);
  if (a && a.file && a.audio) {
    if (!/\.(mp3|m4a|wav|aac|ogg|mp4|mov|webm)$/i.test(a.name)) { alert('Add a sound recording (M4A, MP3, WAV) or a video with your voice.'); return; }
  } else if (a && a.file) {
    if (!PIC.test(a.name) && !VID.test(a.name) && !/^(image|video)\//.test(a.file.type || '')) { alert('Add a picture (JPG, PNG, HEIC, WEBP) or a video (MP4, MOV).'); return; }
    if (a.file.size > 2 * 1024 * 1024 * 1024) { alert('That file is too big. 2 GB at most.'); return; }
    if (!a.audio) a.local = URL.createObjectURL(a.file);
  }
  attach = a;
  drawAtt();
}
function chip(key, thumb, video, label, name) {
  return '<span class="chipx">' + (thumb ? (video ? '<video src="' + esc(thumb) + '" muted playsinline preload="metadata"></video>' : '<img src="' + esc(thumb) + '" alt="">') : '<span class="ic">' + esc(label) + '</span>') + '<span class="nm">' + esc(name) + '</span><button type="button" data-unattach="' + key + '" aria-label="Remove ' + esc(name) + '">✕</button></span>';
}
function drawAtt() {
  const el = $('#att'), a = attach, parts = [];
  if (a) parts.push(a.audio ? chip('a', '', false, 'Voice', 'Your recording: ' + a.name) : chip('a', a.local || a.thumb, a.video, a.video ? 'Video' : 'Picture', (a.from ? 'Changing ' : '') + a.name));
  more.forEach((m, i) => parts.push(chip('m' + i, m.local, false, 'Picture', m.name)));
  docs.forEach((d, i) => parts.push(chip('d' + i, '', false, d.kind, d.name + ' · ' + (d.chars ? Math.round(d.chars / 100) / 10 + 'k letters' : 'reading…'))));
  pics.forEach((x, i) => parts.push(chip('p' + i, x.thumb, false, 'Picture', x.name)));
  el.hidden = !parts.length; el.innerHTML = parts.join('');
  drawModes();
  if (!mediaOn()) $('#fine').textContent = pics.length ? 'Your picture' + (pics.length > 1 ? 's are' : ' is') + ' read by the picture reader on the Mac (it can read handwriting, math problems and documents).' : fineText();
  if (!mediaOn()) $('#fine').classList.toggle('plain', !pics.length);
}
/* Files read into a chat question, in this browser: PDF (pdf.js), Word, Excel, PowerPoint (their XML inside the zip), and text or code files. */
const TXT = /\.(txt|md|markdown|csv|tsv|json|xml|html?|js|mjs|cjs|ts|tsx|jsx|py|css|scss|sql|ya?ml|log|ini|toml|cfg|conf|env\.example|java|kt|swift|c|cc|cpp|h|hpp|cs|php|rb|go|rs|sh|bat|ps1|vb|r|m|pl|lua|dart|svg|rtf)$/i;
const AUDX = /\.(mp3|m4a|wav|aac|ogg)$/i, DOC_MAX = 240000;
async function unzip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), out = {};
  let e = -1; for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('not a zip');
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true);
  for (let k = 0; k < n; k++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    out[name] = async () => { const st = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), raw = u8.subarray(st, st + csize);
      if (method === 0) return new TextDecoder().decode(raw);
      return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); };
  }
  return out;
}
const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(d)).replace(/&amp;/g, '&');
async function readDoc(f) {
  const n = f.name.toLowerCase();
  if (n.endsWith('.pdf') || f.type === 'application/pdf') {
    const pdfjs = await import('/ai/vendor/pdfjs/pdf.min.js'); pdfjs.GlobalWorkerOptions.workerSrc = '/ai/vendor/pdfjs/pdf.worker.min.js';
    const buf = await f.arrayBuffer(); PDFS[f.name] = buf.slice(0);   // kept while the page is open, for "change words in my PDF"
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise; let t = '';
    for (let i = 1; i <= pdf.numPages && t.length < DOC_MAX; i++) { const c = await (await pdf.getPage(i)).getTextContent(); t += '\n--- page ' + i + ' ---\n' + c.items.map(x => x.str + (x.hasEOL ? '\n' : ' ')).join(''); }
    if (!t.replace(/--- page \d+ ---|\s/g, '')) {   // a scanned PDF (only pictures of pages): its first pages go to the picture reader
      if (!eyesOn()) throw new Error('no text in it (it looks like a scanned PDF, and the picture reader is not on the Mac yet)');
      const pages = [];
      for (let i = 1; i <= Math.min(pdf.numPages, 4); i++) {
        const pg = await pdf.getPage(i), v = pg.getViewport({ scale: 1 }), k = Math.min(2.5, 1600 / Math.max(v.width, v.height)), vp = pg.getViewport({ scale: k });
        const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); await pg.render({ canvasContext: cx, viewport: vp }).promise;
        pages.push(shrunk(cv, f.name + (pdf.numPages > 1 ? ' (page ' + i + ')' : '')));
      }
      return { kind: 'PDF', text: '', pages, more: pdf.numPages > 4 };
    }
    return { kind: 'PDF', text: t };
  }
  if (/\.(docx|xlsx|pptx)$/.test(n)) {
    const z = await unzip(await f.arrayBuffer());
    if (n.endsWith('.docx')) { const x = await z['word/document.xml'](); return { kind: 'Word', text: unxml(x.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '')) }; }
    if (n.endsWith('.pptx')) { const names = Object.keys(z).filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/))); let t = '';
      for (const k of names) t += '\n--- slide ' + k.match(/\d+/)[0] + ' ---\n' + unxml((await z[k]()).replace(/<\/a:p>/g, '\n').replace(/<[^>]+>/g, ''));
      return { kind: 'PowerPoint', text: t }; }
    const ss = z['xl/sharedStrings.xml'] ? [...(await z['xl/sharedStrings.xml']()).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => unxml(m[1].replace(/<[^>]+>/g, ''))) : [];
    const wb = z['xl/workbook.xml'] ? await z['xl/workbook.xml']() : '', names = [...wb.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map(m => unxml(m[1]));
    const sheets = Object.keys(z).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/))); let t = '';
    for (const [i, k] of sheets.entries()) {
      t += '\n--- sheet ' + (names[i] || i + 1) + ' ---\n';
      for (const row of (await z[k]()).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells = [...row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(c => { const ty = (c[1].match(/t="(\w+)"/) || [])[1], val = ((c[2] || '').match(/<v>([\s\S]*?)<\/v>/) || [])[1], is = ((c[2] || '').match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
          return ty === 's' ? (ss[Number(val)] || '') : ty === 'inlineStr' ? unxml(is || '') : unxml(val || ''); });
        t += cells.join('\t') + '\n'; if (t.length > DOC_MAX) break;
      }
    }
    return { kind: 'Excel', text: t };
  }
  if (TXT.test(n) || /^text\//.test(f.type) || f.type === 'application/json') return { kind: 'Text', text: await f.text() };
  if (/\.(doc|xls|ppt|pages|numbers|key)$/.test(n)) throw new Error('save it as a newer Word, Excel or PowerPoint file (.docx, .xlsx, .pptx) or as a PDF, then add it again');
  throw new Error('this kind of file cannot be read here');
}
// Pictures for a chat question (Dec 17 2026: "take a picture of a math problem and ask: solve this"): made small here (at most
// 1600 px, JPEG) so a phone photo goes up quickly; the chat keeps a small copy (360 px) to show, the question sends the bigger one.
function shrunk(src, name) {
  const w = src.width, h = src.height, cut = (max, q) => { const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src.el || src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', q); };
  return { name, big: cut(1600, 0.85), thumb: cut(360, 0.7) };
}
async function addPic(f) {
  if (!eyesOn()) { alert('Reading pictures needs the picture reader on the Mac, and it is not there yet. Ask the owner.'); return; }
  if (pics.length >= 4) { alert('Up to 4 pictures in one question.'); return; }
  try {
    let bmp; try { bmp = await createImageBitmap(f); } catch (e) { bmp = await new Promise((ok, no) => { const im = new Image(), u = URL.createObjectURL(f); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => { URL.revokeObjectURL(u); no(new Error('bad picture')); }; im.src = u; }); }
    const sp = shrunk(bmp, f.name || 'photo.jpg'); if (f instanceof Blob) sp.file = f; pics.push(sp);
  } catch (e) { alert((f.name || 'That picture') + ' could not be opened here. Try a JPG or PNG (on an iPhone, a photo from the camera works).'); }
  drawAtt();
}
function attClick(e) {
  const b = e.target.closest('[data-unattach]'); if (!b) return; const k = b.dataset.unattach;
  if (k === 'a') setAttach(more.length ? Object.assign(more.shift(), {}) : null);
  else if (k[0] === 'm') { const x = more.splice(Number(k.slice(1)), 1)[0]; if (x && x.local) URL.revokeObjectURL(x.local); drawAtt(); }
  else if (k[0] === 'd') { docs.splice(Number(k.slice(1)), 1); drawAtt(); }
  else if (k[0] === 'p') { pics.splice(Number(k.slice(1)), 1); drawAtt(); }
}
/* Dec 22 2026 (owner: "I want to be able to upload my video and make edit on that"): a video added in Chat is changed by the next message
   (cut, faster, words, music, voice, light, shape), or, when the message is a question about it, 4 pictures from it go to the picture reader. */
const vidEditOn = () => !!(mediaOn() && ST.videoEdit);
const ownVid = () => !!(mode === 'chat' && attach && attach.video && attach.file);
function addVid(f) {
  if (!vidEditOn() && !eyesOn()) { alert(mediaOn() ? 'The Mac cannot open videos right now. Try again later.' : 'Videos are not turned on for your login. Ask the account owner.'); return; }
  if (attach && attach.file && attach.video) alert('One video at a time. ' + f.name + ' takes the place of ' + attach.name + '.');
  setAttach({ file: f, name: f.name, video: true, own: true });
  if (attach && attach.own) { const q = $('#q'); if (/^make a video of\s*$/i.test(q.value)) q.value = ''; q.focus(); }
}
const VCHANGE = /\b(cut|trim|crop|remove|delete|take out|keep|add|put|insert|write|make|turn|change|edit|replace|speed|slow|fast|faster|slower|short(?:er|en)?|long(?:er)?|loud(?:er)?|quiet(?:er)?|mute|bright(?:er|en)?|dark(?:er|en)?|rotate|resize|music|voice|sound|caption|subtitles?|text|words|logo|fix|convert|merge)\b/i,
  VASK = /^\s*(what|who|whose|where|when|why|which|how|is|are|was|were|does|do|did|describe|explain|summari[sz]e|tell me|read)\b/i;
const vidQuestion = t => !t || (VASK.test(t) ? !/^\s*(can|could|will|would)\b/i.test(t) && !/\b(make|add|cut|remove|change|edit)\s+(it|this|the|that|a|my|some|words|text|music)\b/i.test(t) : /\?\s*$/.test(t) && !VCHANGE.test(t));
async function vidFrames(f) {   // 4 pictures spread over the video, read in this browser
  const v = document.createElement('video'), u = URL.createObjectURL(f), ev = (n, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('slow')), ms); v.addEventListener(n, () => { clearTimeout(t); ok(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(t); no(new Error('bad video')); }, { once: true }); });
  try {
    v.muted = true; v.playsInline = true; v.preload = 'auto'; const w = ev('loadeddata', 20000); v.src = u; v.load(); await w;
    const len = isFinite(v.duration) && v.duration > 0 ? v.duration : 1, out = [];
    for (const k of [0.05, 0.35, 0.65, 0.95]) { const at = len * k, s = ev('seeked', 15000); v.currentTime = at; await s; const p = shrunk({ width: v.videoWidth, height: v.videoHeight, el: v }, f.name); p.at = mmss(at * 1000); out.push(p); }
    out.len = mmss(len * 1000); return out;
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); }
}
async function addFiles(files) {
  for (const f of files) {
    const pic = PIC.test(f.name) || /^image\//.test(f.type), vid = VID.test(f.name) || /^video\//.test(f.type), aud = AUDX.test(f.name) || /^audio\//.test(f.type);
    if (mode === 'doc' && (pic || vid || aud)) { alert(f.name + ': in Document mode attach a Word, Excel, PDF or text file (photos are not read here yet).'); continue; }
    if (mode === 'ad' && (aud || vid)) { $('#adVoice').value = 'upload'; setAttach({ file: f, name: f.name, audio: true }); continue; }
    if (pic && (mode === 'chat' || !mediaOn())) { await addPic(f); continue; }   // in Chat a picture is a question about it (Picture mode changes pictures)
    if (vid && (mode === 'chat' || !mediaOn())) { addVid(f); continue; }   // Dec 22 2026 (owner): his own video, to change it or ask about it
    if (pic || vid) {
      if (mode === 'ad') { if (!pic) continue; if (more.length >= 8) { alert('Up to 8 pictures for an ad.'); break; } more.push({ file: f, name: f.name, local: URL.createObjectURL(f) }); continue; }
      if (!attach || attach.from) { setAttach({ file: f, name: f.name, video: vid }); continue; }
      if (!pic || attach.video) { alert(f.name + ': add one video, or several pictures.'); continue; }
      if (more.length >= 7) { alert('Up to 8 pictures at a time.'); break; }
      more.push({ file: f, name: f.name, local: URL.createObjectURL(f) }); continue;
    }
    if (f.size > 60 * 1024 * 1024) { alert(f.name + ' is too big to read here (60 MB at most).'); continue; }
    if (docs.length >= 10) { alert('Up to 10 files in one question.'); break; }
    const d = { name: f.name, kind: 'File', text: '', chars: 0 }; docs.push(d);
    if (!picked) { mode = 'chat'; } drawAtt();
    try { const r = await readDoc(f); if (r.pages) { docs.splice(docs.indexOf(d), 1); for (const pg of r.pages) if (pics.length < 4) pics.push(pg); if (r.more) alert(f.name + ' has more than 4 pages; the picture reader reads the first 4.'); drawAtt(); continue; }
      d.kind = r.kind; d.text = r.text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); d.chars = d.text.length; }
    catch (e) { docs.splice(docs.indexOf(d), 1); alert('Could not read ' + f.name + ': ' + (e.message || e)); }
    const total = docs.reduce((n, x) => n + x.text.length, 0);
    if (total > DOC_MAX) { const cut = docs[docs.length - 1]; cut.text = cut.text.slice(0, Math.max(0, cut.text.length - (total - DOC_MAX))); cut.chars = cut.text.length; cut.cut = true; alert('That is more text than the AI can read at once, so the end of ' + cut.name + ' was left out.'); }
  }
  drawAtt();
}
const withDocs = m => m.docs && m.docs.length ? (m.content ? m.content + '\n\n' : '') + m.docs.map(d => '[Attached file: ' + d.name + ']\n' + d.text + '\n[End of ' + d.name + ']').join('\n\n') : m.content;
const findMedia = key => { for (const c of chats) for (const m of c.msgs || []) if (m.media && (m.media.job === key || m.media.key === key)) return m.media; return null; };
/* A short message right after a picture or video (for example "make it less than 2,000" or "make it shorter") changes that
   earlier request instead of becoming a new one: the chat AI rewrites the earlier request with the change, and that is made. */
const FOLLOW = /\b(it|that|this|same|again|instead|shorter|longer|less than|more than|under \d|above|previous|last one|the (video|picture|cartoon|clip|script|story))\b/i, NEWONE = /\b(a|an|another|new)\s+(video|picture|photo|image|clip|cartoon|movie|drawing)\b/i;
let againing = false;   // "Try again" re-sends the same request: never a change of the one before
/* Dec 18 2026 (owner: "if I want to make a change in that same video, it starts with a new video every time"): when the last thing in
   the chat is a finished video or ad, the next message changes THAT video, unless he taps Chat (a normal question) or another mode. */
function editable() { if (!cur || !cur.msgs || !cur.msgs.length) return null; const m = cur.msgs[cur.msgs.length - 1].media; return m && m.state === 'done' && m.job && (m.mode === 'video' || m.mode === 'ad') ? m : null; }
const editsNow = () => mediaOn() && mode === 'chat' && !picked && !attach && !docs.length && !pics.length && !!editable();
function lastAsk() { if (!cur) return null; for (let i = cur.msgs.length - 1; i >= 0; i--) { const m = cur.msgs[i]; if (m.media && (m.media.mode === 'image' || m.media.mode === 'video')) return m.media; if (m.role === 'user' && !m.ask) return null; } return null; }
async function askOnce(prompt) {
  const pick = (ST.models.find(m => /gpt-oss/.test(m.name)) || ST.models.find(m => m.name !== 'deepseek-v4-flash') || {}).name;
  if (!pick) throw new Error('no chat model');
  const r = await api('POST', 'ask', { model: pick, messages: [{ role: 'user', content: prompt }] }); let text = '', from = 0;
  for (let i = 0; i < 900; i++) { await new Promise(res => setTimeout(res, 500)); const p = await api('GET', 'part?id=' + r.id + '&from=' + from); text += p.text || ''; from = p.next; if (p.error) throw new Error(p.error); if (p.done) break; }
  return text.trim();
}
async function sendMedia(text, auto) {   // auto: the AI chose to make it from a Chat message {mode, shape, seconds, files} (the question and its photos are already in the chat)
  if (!text) { $('#q').focus(); return; }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; }
  const up = !auto && !!(attach && attach.file && attach.video && attach.own && attach.edit), edit = up || (!auto && !!(attach && attach.from && attach.video)), kind = auto ? auto.mode : mode;
  const prev = !auto && !edit && !againing && !attach && !more.length && text.length < 400 && FOLLOW.test(text) && !NEWONE.test(text) ? lastAsk() : null; againing = false;
  const af = auto ? auto.files || [] : [], fo = f => ({ file: f, name: f.name || 'photo.jpg', video: false });
  const a = auto ? (af[0] ? fo(af[0]) : null) : attach, extra = kind === 'video' ? (auto ? af.slice(1, 8).map(fo) : more.slice()) : [], ask = auto ? { prompt: text, shape: auto.shape || 'auto', seconds: auto.seconds || 5 } : { prompt: text, shape, seconds: secs };
  const md = { key: 'k' + Date.now().toString(36), mode: kind, edit: edit || undefined, up: up || undefined, state: prev ? 'rewriting' : a && a.file ? 'uploading' : 'waiting', prompt: text, ask };
  if (!auto) cur.msgs.push({ role: 'user', content: text, ask: mode, src: a ? { name: a.name, video: !!a.video, local: a.local || a.thumb || '', from: a.from || '' } : null, pics: extra.length || undefined });
  cur.msgs.push({ role: 'assistant', content: '', media: md });
  if (!auto) { attach = null; more = []; $('#q').value = ''; $('#q').style.height = 'auto'; picked = false; mode = 'chat'; drawAtt(); }
  drawChats(); drawThread(); save();
  try {
    let prompt = text;
    if (prev) {
      const was = (prev.ask && prev.ask.prompt) || prev.prompt || '';
      try {
        prompt = await askOnce('You rewrite a description for an AI ' + (md.mode === 'video' ? 'video' : 'picture') + ' maker.\n\nEARLIER DESCRIPTION:\n<<<\n' + was + '\n>>>\n' + (prev.error ? 'Making it failed with: ' + prev.error + '\n' : '') +
          '\nTHE PERSON NOW SAYS: "' + text + '"\n\nWrite the new, complete description that does what they now ask and keeps everything else from the earlier one. It must be under 5,500 letters. Reply with only the description: no notes, no title, no quotes.');
      } catch (e) { prompt = ''; }
      if (!prompt) prompt = (was + '\n\n' + text).slice(0, 6000);
      prompt = prompt.slice(0, 6000); md.rewrote = prompt; md.prompt = prompt; md.ask = { ...ask, prompt }; if (prev.ask) { md.ask.shape = prev.ask.shape || shape; md.ask.seconds = prev.ask.seconds || secs; }
      md.state = 'waiting'; save(); drawThread(true);
    }
    const r = await api('POST', 'media', { mode: md.mode, prompt, shape: md.ask.shape, seconds: md.ask.seconds, source: !!(a && a.file), from: a && a.from ? a.from : '', change: edit ? text : '', ...(up ? { editUp: true } : {}) });
    md.job = r.job.id; const um = cur.msgs[cur.msgs.length - 2]; if (um && um.src) um.src.job = a.from || md.job; save();
    if (a && a.file) {
      const files = [a].concat(extra), all = files.reduce((n, f) => n + f.file.size, 0); let done = 0;
      for (const [i, f] of files.entries()) { await upload('/api/tai/media/upload?job=' + md.job + (i ? '&kind=source' + (i + 1) : ''), f.file, p => { md.pct = Math.round((done + f.file.size * p / 100) / all * 100); drawThread(true); }); done += f.file.size; }
      await api('POST', 'media/start', { job: md.job });
      md.state = 'waiting';
    }
    applyJob(md, r.job);
  } catch (e) { md.state = 'failed'; md.error = e.message; }
  save(); drawThread(true); watch();
}
function applyJob(md, j, now) {
  if (!j) return;
  const skew = now ? Date.now() - now : 0;
  if (j.did) md.did = j.did;
  md.state = j.state === 'new' ? md.state : j.state; md.progress = j.progress || 0; md.eta = j.eta || md.eta; md.ahead = j.ahead || 0;
  if (j.started) md.started = j.started + skew;
  if (j.error) md.error = j.error;
  if (j.state === 'done' && j.started && j.ended) md.took = j.ended - j.started;
  md.note = j.note || md.note;
  if (md.mode === 'doc') { if (j.docKind) md.kind = j.docKind; if (j.docTitle) md.title = j.docTitle; md.hasPdf = !!(j.files && j.files.pdf); md.hasPic = !!(j.files && j.files.preview); md.hasSheet = !!(j.files && j.files.previewHtml); }
  if (md.mode === 'code') { for (const k of ['summary', 'changes', 'tests', 'testsOk', 'steps', 'live', 'sha', 'projectName', 'projectNote', 'more']) if (j[k] !== undefined) md[k] = j[k]; if (!j.error) delete md.error; }
  if (md.mode === 'ad') { md.phase = j.phase || md.phase; md.note = j.note || ''; if (j.seconds) md.seconds = j.seconds; if (j.state === 'review' && !md.plan) { md.plan = (j.scenes || []).map(x => ({ ...x })); if (!KITINFO) api('GET', 'brand').then(k => { KITINFO = k; drawThread(true); }).catch(() => {}); } }
}
async function poll(md) {
  try { const r = await api('GET', (md.mode === 'ad' ? 'ad/job' : md.mode === 'code' ? 'code/job' : 'media/job') + '?job=' + encodeURIComponent(md.job)); applyJob(md, r.job, r.now); md.miss = 0; }
  catch (e) { if (e.status === 400 || e.status === 404 || ++md.miss > 40) { md.state = 'failed'; md.error = e.status === 503 ? e.message : e.message || 'Lost track of it.'; } }
  save(); drawThread(true);
}
let watching = null;
function watch() {
  if (watching) return;
  watching = setInterval(async () => {
    const open = [];
    for (const c of chats) for (const m of c.msgs || []) if (m.media && m.media.job && (m.media.state === 'waiting' || m.media.state === 'working' || m.media.live === 'working')) open.push(m.media);
    if (!open.length) { clearInterval(watching); watching = null; return; }
    for (const md of open) await poll(md);
  }, 3000);
}

/* ----- Document mode (Dec 19 2026): the Mac makes a Word, Excel, PowerPoint or PDF file; here are its progress, a preview and Download ----- */
const SHEETS = {};   // job -> the table preview of an Excel file (text), loaded once while this page is open
const DOCNAME = { docx: 'Word document', xlsx: 'Excel spreadsheet', pptx: 'PowerPoint slides', pdf: 'PDF' }, DOCEXT = { docx: '.docx', xlsx: '.xlsx', pptx: '.pptx', pdf: '.pdf' };
function docBub(m) {
  const id = esc(m.job || m.key), act = []; let body = '';
  if (m.state === 'done') {
    const what = DOCNAME[m.kind] || 'Document', pv = m.hasPic ? '<a href="' + esc(fileUrl(m.job, m.kind === 'pdf' ? '' : 'pdf')) + '" target="_blank" rel="noopener" title="Open it"><img class="out docprev" src="' + esc(fileUrl(m.job, 'preview')) + '" alt="First page of ' + esc(m.title || 'the document') + '"></a>' : '';
    let sheet = '';
    if (m.hasSheet) { if (SHEETS[m.job] === undefined) { SHEETS[m.job] = null; fetch(fileUrl(m.job, 'previewHtml'), { credentials: 'same-origin', headers: { 'x-ld': '1' } }).then(r => r.ok ? r.text() : '').then(t => { SHEETS[m.job] = t; drawThread(true); }).catch(() => { SHEETS[m.job] = ''; }); }
      sheet = SHEETS[m.job] ? '<iframe class="sheetprev" sandbox="" title="Preview of the first sheet" srcdoc="' + esc(SHEETS[m.job]) + '"></iframe>' : ''; }
    body = '<p class="did"><b>' + esc(m.title || what) + '</b> · ' + esc(what) + '</p>' + pv + sheet;
    act.push('<a class="btn sm" href="' + esc(fileUrl(m.job, '', true)) + '" download>Download ' + esc(DOCEXT[m.kind] || '') + '</a>');
    if (m.hasPdf) act.push('<a class="btn line sm" href="' + esc(fileUrl(m.job, 'pdf', true)) + '" download>Download PDF</a>');
  } else if (m.state === 'failed' || m.state === 'cancelled' || m.error) {
    body = '<p class="err">' + esc(m.state === 'cancelled' ? 'Cancelled.' : (m.error || 'It stopped with a problem.')) + '</p>';
    if (m.ask) act.push('<button type="button" class="btn line sm" data-again="' + id + '">Try again</button>');
  } else {
    const t = m.state === 'waiting' ? (m.ahead ? 'Waiting for ' + m.ahead + ' job' + (m.ahead > 1 ? 's' : '') + ' ahead of it' : 'Starting…') : (m.note || 'Working') + '…';
    const el = m.started ? Date.now() - m.started : 0;
    body = '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(t) + '</b>' + (m.state === 'working' && el ? '<span class="tm">' + mmss(el) + '</span>' : '') + '</div>' + (m.state === 'working' ? '<div class="bar"><i style="width:' + Math.max(4, m.progress || 0) + '%"></i></div>' : '') + '<p class="hint">This usually takes a minute or two. You can close this page; the file shows up here when you come back.</p>';
    if (m.job && (m.state === 'waiting' || m.state === 'working')) act.push('<button type="button" class="btn line sm" data-cancel="' + id + '">Cancel</button>');
  }
  const meta = m.state === 'done' && m.took ? (DOCNAME[m.kind] || 'Document') + ' · made on the Mac in ' + mmss(m.took) + ' · check it before you use it' : '';
  return '<div class="msg ai"><div class="bub media">' + body + (act.length ? '<div class="acts">' + act.join('') + '</div>' : '') + '</div>' + (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') + '</div>';
}
async function sendDoc(text) {
  if (!text) { $('#q').focus(); return; }
  if (docs.some(d => !d.chars)) { alert('Still reading a file. Try again in a moment.'); return; }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; }
  const kind = $('#docKind').value, context = docs.length ? docs.map(d => '[Attached file: ' + d.name + ']\n' + d.text + '\n[End of ' + d.name + ']').join('\n\n').slice(0, 60000) : docCtx; docCtx = '';
  const md = { key: 'k' + Date.now().toString(36), mode: 'doc', state: 'waiting', prompt: text, ask: { prompt: text, kind, context: context.slice(0, 20000) } };
  const um = { role: 'user', content: text, ask: 'doc' }; if (docs.length) um.docs = docs.map(d => ({ name: d.name, kind: d.kind, chars: d.chars, text: '' }));
  cur.msgs.push(um, { role: 'assistant', content: '', media: md });
  docs = []; $('#q').value = ''; $('#q').style.height = 'auto'; picked = false; mode = 'chat'; drawAtt(); drawChats(); drawThread(); save();
  try { const r = await api('POST', 'doc', { prompt: text, kind, context }); md.job = r.job.id; applyJob(md, r.job); }
  catch (e) { md.state = 'failed'; md.error = e.message; }
  save(); drawThread(true); watch();
}

/* ----- File skills (Dec 16 2026): the AI writes ```document / ```sheet / ```pdfedit blocks; the page makes the files ----- */
const FILES = new Map(), PDFS = {};   // block text -> card data; attached PDFs (name -> bytes), only while this page is open
const fname2 = (n, ext) => (String(n || '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'TrivediAI').replace(/\.(pdf|docx?|xlsx|csv|html?)$/i, '') + ext;
const isPage = c => c.length > 300 && /^\s*(<!doctype\s+html|<html[\s>])/i.test(c) && /<\/html>\s*$/i.test(c);   // a complete web page (not a snippet)
const PAGE_CSS = 'html,body{margin:0;height:100%;background:#1f1e1d}iframe{border:0;width:100%;height:100%;background:#fff}';
/* Dec 28 2026: inside that frame the browser refuses localStorage (reading it throws) and swallows alert(). A small app or game the AI wrote then stopped at its
   first line that remembers something. So a page shown here gets a stand-in, and a message shows on the page. With "Open preview" what the app remembers is kept
   on this phone or computer (key tai_app_<chat>|<file name>), handed over by the shell around it: the page itself still cannot read anything of this site.
   Only the page on the screen gets this; Download .html is the page exactly as written, where the real ones work. */
const APP_KEEP = 200000;   // at most this many letters are kept for one app
const inJs = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const pageAid = saved => '<script>(function(S){function mem(m,keep){function say(){if(keep)try{parent.postMessage({taiApp:JSON.stringify(m)},"*")}catch(e){}}return{getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},setItem:function(k,v){m[String(k)]=String(v);say()},removeItem:function(k){delete m[String(k)];say()},clear:function(){m={};say()},key:function(i){var a=Object.keys(m);return i<a.length?a[i]:null},get length(){return Object.keys(m).length}}}' +
  '[["localStorage",S||{},true],["sessionStorage",{},false]].forEach(function(x){try{window[x[0]].getItem("x")}catch(e){try{Object.defineProperty(window,x[0],{configurable:true,value:mem(x[1],x[2])})}catch(e2){}}});' +
  'window.alert=function(t){var d=document.createElement("div");d.setAttribute("role","alert");d.textContent=String(t);d.style.cssText="position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;max-width:86%;background:#222;color:#fff;padding:12px 18px;border-radius:10px;font:16px/1.4 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35);white-space:pre-wrap";(document.body||document.documentElement).appendChild(d);setTimeout(function(){d.remove()},3500)}' +
  '})(' + inJs(saved || {}) + ')<\/script>';
function pageForView(html, saved) { const h = String(html), m = /<head(\s[^>]*)?>/i.exec(h) || /<html(\s[^>]*)?>/i.exec(h) || /^\s*<!doctype[^>]*>/i.exec(h), i = m ? m.index + m[0].length : 0; return h.slice(0, i) + pageAid(saved) + h.slice(i); }
function appSaved(key) { try { const o = JSON.parse(localStorage.getItem(key) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
function pageShell(html, name, key) {   // the page sits in a sandboxed frame (no access to this site, its sign-in or its data), whether it opens in a tab or in the desktop app's browser pane
  return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + esc(name || 'Preview') + '</title><style>' + PAGE_CSS + '</style><iframe sandbox="allow-scripts allow-forms allow-popups allow-modals" srcdoc="' + esc(pageForView(html, key ? appSaved(key) : null)) + '" title="' + esc(name || 'Preview') + '"></iframe>' +
    (key ? '<script>(function(K){var f=document.querySelector("iframe");addEventListener("message",function(e){var d=e.source===f.contentWindow&&e.data&&e.data.taiApp;if(typeof d==="string"&&d.length<=' + APP_KEEP + ')try{localStorage.setItem(K,d)}catch(x){}})})(' + inJs(key) + ')<\/script>' : '');
}
/* Dec 19 2026: live page. The latest web page of this chat is the "current page": inside the desktop app it opens by itself in the browser on the right,
   follow-up messages carry it to the AI ("make the header blue"), and the new version replaces it there. */
const PAGE_SEND_MAX = 60000;   // bigger pages are not sent to the AI (the AI is told it is too big)
function pageOf(part) {   // one ``` block (text between the fences) -> a page {name, body} or null, same rules as md()
  const nl = part.indexOf('\n'), head = nl >= 0 ? part.slice(0, nl).trim() : '', code = (nl >= 0 ? part.slice(nl + 1) : part).replace(/\n$/, ''), fm = /^(document|webpage)\b\s*(.*)$/i.exec(head);
  if (fm && (fm[1].toLowerCase() === 'webpage' || /\.html?\s*$/i.test(fm[2]))) return { name: fm[2].trim() || 'website.html', body: code };
  if (/^html?$/i.test(head) && isPage(code)) return { name: 'website.html', body: code };
  return null;
}
function pagesIn(text) { const parts = String(text || '').split(/```/); return parts.map((x, i) => i % 2 && i < parts.length - 1 ? pageOf(x) : null).filter(Boolean); }
function currentPage() {   // the newest page in this chat
  if (!cur) return null;
  for (let i = cur.msgs.length - 1; i >= 0; i--) { const m = cur.msgs[i]; if (m.role !== 'assistant' || !m.content) continue; const ps = pagesIn(m.content); if (ps.length) return ps[ps.length - 1]; }
  return null;
}
function stripPages(text) {   // the page itself travels once, in the note; older copies in the chat history are left out
  const parts = String(text).split(/```/);
  return parts.map((x, i) => i % 2 && i < parts.length - 1 && pageOf(x) ? '(a web page was here)' : (i % 2 ? '```' + x + (i < parts.length - 1 ? '```' : '') : x)).join('');
}
function showLive(p) {   // desktop app: put the page in the browser on the right (raw page: its scripts and saved data work there; the pane keeps no TrivediAI sign-in)
  const D = window.trivediDesktop; if (!D || !D.previewHtml || !p) return Promise.resolve(false);
  return Promise.resolve(D.previewHtml(p.body, p.name)).catch(() => false);
}
const REOPEN = /^\s*(?:(?:ok(?:ay)?|yes|please|hey|now)[,.! ]*\s*)*(?:can you |could you |would you )?(?:please )?(?:go ahead and )?(?:open|show|pull up|display|reopen|launch|run|load|test)\s+(?:me\s+)?(?:it|that|this|the page|that page|this page|the website|the site|the app|my page|my website|the preview)(?:\s+(?:up\s+)?(?:in|on|onto|into)\s+(?:the\s+|my\s+)?(?:browser|preview|right|pane|side|screen))?(?:\s+(?:for me|now|please|again))*\s*[.!?]*\s*$/i;
function fileCard(kind, name, body) {
  const k = kind + '|' + name + '|' + body; if (!FILES.has(k)) FILES.set(k, { id: 'f' + FILES.size, kind, name, body }); const f = FILES.get(k), id = f.id;
  if (kind === 'document') {
    const html = body.replace(/<script[\s\S]*?<\/script>/gi, '');
    return '<div class="fcard"><div class="fhead"><b>' + esc(name || 'Document') + '</b><span>Document</span></div><iframe class="fprev" sandbox="allow-modals allow-scripts" title="Preview of ' + esc(name || 'the document') + '" srcdoc="' + esc(html + '<script>addEventListener("message",e=>{if(e.data==="print")print()})<\/script>') + '"></iframe>' +
      '<div class="acts"><button type="button" class="btn sun sm" data-fact="print" data-fk="' + id + '">Print / Save as PDF</button><button type="button" class="btn line sm" data-fact="word" data-fk="' + id + '">Download Word</button></div></div>';
  }
  if (kind === 'webpage') {
    return '<div class="fcard"><div class="fhead"><b>' + esc(name || 'website.html') + '</b><span>Web page</span></div><iframe class="fprev" sandbox="allow-scripts allow-forms" title="Preview of ' + esc(name || 'the web page') + '" srcdoc="' + esc(pageForView(body)) + '"></iframe>' +
      codeCard(f, { title: 'Website code', lang: 'HTML', ext: '.html', page: true, openLabel: 'Open preview' }, body) + '</div>';   // a ```webpage card keeps the name the AI tells people to press
  }
  if (kind === 'sheet') {
    const rows = csv(body);
    return '<div class="fcard"><div class="fhead"><b>' + esc(name || 'Spreadsheet') + '</b><span>' + rows.length + ' rows</span></div><div class="ftab"><table>' + rows.slice(0, 40).map((r, i) => '<tr>' + r.map(c => i ? '<td>' + esc(c) + '</td>' : '<th>' + esc(c) + '</th>').join('') + '</tr>').join('') + '</table></div>' + (rows.length > 40 ? '<p class="hint">Showing the first 40 rows.</p>' : '') +
      '<div class="acts"><button type="button" class="btn sun sm" data-fact="xlsx" data-fk="' + id + '">Download Excel</button><button type="button" class="btn line sm" data-fact="csv" data-fk="' + id + '">Download CSV</button></div></div>';
  }
  let list = []; try { list = JSON.parse(body); if (!Array.isArray(list)) list = []; } catch (e) { list = []; }
  return '<div class="fcard"><div class="fhead"><b>Change words in ' + esc(name || 'your PDF') + '</b><span>PDF</span></div>' + (list.length ? '<ul class="fedits">' + list.map(x => '<li><s>' + esc(x.find) + '</s> → <b>' + esc(x.replace) + '</b></li>').join('') + '</ul>' : '<p class="err">The AI did not list the changes clearly. Ask again.</p>') +
    (f.out ? '<p class="hint">' + esc(f.out) + '</p>' : '') + '<div class="acts">' + (list.length ? '<button type="button" class="btn sun sm" data-fact="pdfedit" data-fk="' + id + '">Make the new PDF</button>' : '') + '</div></div>';
}
function csv(t) {
  const rows = [], d = t.includes('\t') && !t.split('\n')[0].includes(',') ? '\t' : ','; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true; else if (c === d) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x !== '')) rows.push(row); row = []; } else cell += c; }
  row.push(cell); if (row.some(x => x !== '')) rows.push(row); return rows;
}
function save2(blob, name) { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }; })();
function zip(files) {   // files: [[name, string]], stored (no compression): enough for a small .xlsx
  const enc = new TextEncoder(), parts = [], cd = []; let off = 0;
  for (const [name, text] of files) {
    const nb = enc.encode(name), data = enc.encode(text), crc = CRC(data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true);
    parts.push(new Uint8Array(h.buffer), nb, data);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
    cd.push(new Uint8Array(c.buffer), nb); off += 30 + nb.length + data.length;
  }
  const cdLen = cd.reduce((n, x) => n + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdLen, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cd, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function xlsx(rows, sheet) {
  const x = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const col = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const data = rows.map((r, i) => '<row r="' + (i + 1) + '">' + r.map((v, j) => { const ref = col(j) + (i + 1), t = String(v).trim();
    return i && /^-?\d+(\.\d+)?$/.test(t) && t.length < 16 ? '<c r="' + ref + '"><v>' + t + '</v></c>' : '<c r="' + ref + '" t="inlineStr"' + (i ? '' : ' s="1"') + '><is><t xml:space="preserve">' + x(v) + '</t></is></c>'; }).join('') + '</row>').join('');
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + x(String(sheet || 'Sheet1').slice(0, 31).replace(/[\\/?*\[\]:]/g, ' ')) + '" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
    ['xl/worksheets/sheet1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + data + '</sheetData></worksheet>']]);
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* older app windows: the old way below */ }
  try { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } catch (e) { return false; }
}
async function fileAct(act, id, btn) {
  const f = [...FILES.values()].find(x => x.id === id); if (!f) return;
  if (act === 'print') { const fr = btn.closest('.fcard').querySelector('iframe'); fr.contentWindow.postMessage('print', '*'); return; }
  if (act === 'dl') return save2(new Blob([f.body], { type: 'text/plain;charset=utf-8' }), f.name);   // code that is not a web page
  if (act === 'copy') return copyText(f.body).then(ok => { btn.textContent = ok ? 'Copied' : 'Could not copy'; setTimeout(() => { btn.textContent = 'Copy'; }, 1500); });
  if (act === 'open') {
    const shell = pageShell(f.body, f.name, 'tai_app_' + ((cur && cur.id) || 'chat') + '|' + (f.name || 'page')), D = window.trivediDesktop;
    if (D && D.previewHtml) { D.previewHtml(f.body, f.name).then(ok => { if (!ok) alert('The preview could not be opened. Press Download .html and open the file instead.'); }).catch(() => alert('The preview could not be opened. Press Download .html and open the file instead.')); return; }   // inside the desktop app: the browser pane on the right
    const u = URL.createObjectURL(new Blob([shell], { type: 'text/html;charset=utf-8' })), w = window.open(u, '_blank'); if (!w) alert('Your browser blocked the new tab. Allow pop-ups for this site, or press Download .html.'); setTimeout(() => URL.revokeObjectURL(u), 120000); return;
  }
  if (act === 'word') return save2(new Blob(['<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"></head><body>' + f.body.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/^[\s\S]*?<body[^>]*>|<\/body>[\s\S]*$/gi, '') + '</body></html>'], { type: 'application/msword' }), fname2(f.name, '.doc'));
  if (act === 'csv') return save2(new Blob(['\ufeff' + f.body], { type: 'text/csv;charset=utf-8' }), fname2(f.name, '.csv'));
  if (act === 'xlsx') return save2(xlsx(csv(f.body), fname2(f.name, '')), fname2(f.name, '.xlsx'));
  if (act === 'pdfedit') {
    let bytes = PDFS[f.name] || (Object.keys(PDFS).length === 1 ? Object.values(PDFS)[0] : null);
    if (!bytes) { const pick = await new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/pdf,.pdf'; i.onchange = () => res(i.files[0]); i.click(); }); if (!pick) return; bytes = PDFS[pick.name] = await pick.arrayBuffer(); }
    btn.disabled = true; btn.textContent = 'Making…';
    try { const r = await pdfReplace(bytes, JSON.parse(f.body)); save2(new Blob([r.out], { type: 'application/pdf' }), fname2(f.name, '') + ' - new.pdf');
      f.out = r.notes.join(' '); } catch (e) { f.out = 'Could not change the PDF: ' + (e.message || e); }
    btn.disabled = false; btn.textContent = 'Make the new PDF'; drawThread(true);
  }
}
let pdfLibP = null;
const pdfLib = () => pdfLibP || (pdfLibP = new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/ai/vendor/pdf-lib/pdf-lib.min.js'; s.onload = () => ok(window.PDFLib); s.onerror = () => no(new Error('the PDF tool did not load')); document.head.appendChild(s); }));
async function pdfReplace(buf, edits) {
  const pdfjs = await import('/ai/vendor/pdfjs/pdf.min.js'); pdfjs.GlobalWorkerOptions.workerSrc = '/ai/vendor/pdfjs/pdf.worker.min.js';
  const PL = await pdfLib(), src = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise, doc = await PL.PDFDocument.load(buf.slice(0)), notes = [];
  const fonts = { sans: await doc.embedFont(PL.StandardFonts.Helvetica), serif: await doc.embedFont(PL.StandardFonts.TimesRoman) }, count = edits.map(() => 0);
  for (let p = 1; p <= src.numPages; p++) {
    const tc = await (await src.getPage(p)).getTextContent(), page = doc.getPage(p - 1), lines = new Map();
    for (const it of tc.items) { if (!it.str) continue; const y = Math.round(it.transform[5]); if (!lines.has(y)) lines.set(y, []); lines.get(y).push(it); }
    for (const items of lines.values()) {
      items.sort((a, b) => a.transform[4] - b.transform[4]); let text = ''; const map = [];
      for (const it of items) { for (let i = 0; i < it.str.length; i++) map.push([it, i]); text += it.str; }
      // apply every change to this line; the line is then redrawn from the first change to its end, so longer words push the rest along
      let line = text, first = -1;
      edits.forEach((ed, k) => {
        const find = String(ed.find || ''), rep = String(ed.replace || ''); if (!find) return;
        let at = line.indexOf(find), ci = false; if (at < 0) { at = line.toLowerCase().indexOf(find.toLowerCase()); ci = at >= 0; }
        while (at >= 0) { count[k]++; if (first < 0 || at < first) first = at; line = line.slice(0, at) + rep + line.slice(at + find.length); const nx = at + rep.length; at = ci ? line.toLowerCase().indexOf(find.toLowerCase(), nx) : line.indexOf(find, nx); }
      });
      if (first < 0 || first >= map.length) continue;
      const [a, ai] = map[first], last = items[items.length - 1], size = Math.hypot(a.transform[2], a.transform[3]) || a.height || 11, y = a.transform[5];
      const fam = ((tc.styles[a.fontName] || {}).fontFamily || '').toLowerCase(), font = /serif/.test(fam) && !/sans/.test(fam) ? fonts.serif : fonts.sans;
      const wAll = font.widthOfTextAtSize(a.str, size) || 1, x0 = a.transform[4] + a.width * (font.widthOfTextAtSize(a.str.slice(0, ai), size) / wAll);
      const x1 = last.transform[4] + last.width, tail = line.slice(first);
      page.drawRectangle({ x: x0 - 0.5, y: y - size * 0.3, width: x1 - x0 + 1.5, height: size * 1.25, color: PL.rgb(1, 1, 1) });
      const scale = a.width / wAll;   // the PDF's own font is a little wider or narrower than ours: keep the same overall size
      page.drawText(tail, { x: x0, y, size: size * Math.min(1.08, Math.max(0.92, scale)), font, color: PL.rgb(0, 0, 0) });
    }
  }
  edits.forEach((ed, k) => notes.push(count[k] ? '"' + ed.find + '" changed ' + count[k] + (count[k] > 1 ? ' times.' : ' time.') : '"' + ed.find + '" was not found in the PDF.'));
  return { out: await doc.save(), notes };
}
/* ----- Voice: speak instead of typing (the browser's own speech recognition), and Listen to an answer ----- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, pcOn = false, pcRec = null;
// Record for the AI PC: press to start, press again to stop; the words are added to the message box (nothing is sent by itself).
async function pcMic() {
  const b = $('#mic'), q = $('#q'), sec = $('#micSec'), ml = $('#micLang'), lang = ml ? ml.value.slice(0, 2) : 'en';
  const idle = () => { b.classList.remove('on'); b.disabled = false; b.setAttribute('aria-label', 'Speak instead of typing'); if (sec) sec.hidden = true; };
  if (pcRec) {
    const r = pcRec; pcRec = null; b.classList.remove('on'); b.disabled = true; b.setAttribute('aria-label', 'Turning your voice into text'); if (sec) { sec.hidden = false; sec.textContent = 'Working…'; }
    try { const w = await r.stop(), t = (await PCSpeech.send('/api/tai/transcribe', w.b64, '', lang)).trim(); if (t) { q.value = (q.value ? q.value.replace(/\s*$/, ' ') : '') + t; q.dispatchEvent(new Event('input')); } else alert('Nothing was heard. Try again, closer to the microphone.'); }
    catch (e) { if (e.message !== 'cancelled') alert(e.message); }
    idle(); q.focus(); return;
  }
  try {
    pcRec = await PCSpeech.record({ onTick: s => { if (sec) { sec.hidden = false; sec.textContent = '● ' + PCSpeech.clock(s); } }, onAuto: () => { alert('That is the 3-minute limit. Turning it into text now.'); } });
    b.classList.add('on'); b.setAttribute('aria-label', 'Stop recording'); if (sec) { sec.hidden = false; sec.textContent = '● 0:00'; }
  } catch (e) { pcRec = null; alert(e.message); }
}
function mic() {
  const b = $('#mic'), q = $('#q');
  if (rec) { rec.stop(); return; }
  rec = new SR(); rec.lang = $('#micLang').value; rec.continuous = true; rec.interimResults = true;
  const base = q.value ? q.value.replace(/\s*$/, ' ') : ''; let done = '';
  rec.onresult = e => { let live = ''; for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) done += e.results[i][0].transcript; else live += e.results[i][0].transcript; } q.value = base + done + live; q.dispatchEvent(new Event('input')); };
  rec.onerror = e => { if (e.error === 'not-allowed') alert('Allow the microphone for trivedipos.com in your browser to speak to TrivediAI.'); else if (e.error !== 'no-speech' && e.error !== 'aborted') alert('The microphone stopped: ' + e.error); };
  rec.onend = () => { rec = null; b.classList.remove('on'); b.setAttribute('aria-label', 'Speak instead of typing'); q.focus(); };
  rec.start(); b.classList.add('on'); b.setAttribute('aria-label', 'Stop listening');
}
const SPEAK = { at: null, on: false };
function speak(btn) {
  const at = Number(btn.dataset.speak), was = SPEAK.on && SPEAK.at === at; speechSynthesis.cancel(); SPEAK.on = false; SPEAK.at = null;
  if (!was) {
    const m = cur && cur.msgs.find(x => x.at === at); if (!m) return;
    const t = m.content.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/[*#`>_]/g, '').replace(/\s+/g, ' ').trim(), u = new SpeechSynthesisUtterance(t);
    u.lang = /[\u0A80-\u0AFF]/.test(t) ? 'gu-IN' : /[\u0900-\u097F]/.test(t) ? 'hi-IN' : 'en-US';
    const v = speechSynthesis.getVoices().find(x => x.lang && x.lang.toLowerCase().startsWith(u.lang.slice(0, 2))); if (v) u.voice = v;
    u.onend = u.onerror = () => { SPEAK.on = false; SPEAK.at = null; drawThread(true); };
    SPEAK.at = at; SPEAK.on = true; speechSynthesis.speak(u);
  }
  drawThread(true);
}

/* ----- Code mode (site owner): the Mac AI changes one of his projects on its own branch; live only when he says ----- */
function codeBub(m) {
  const id = esc(m.job || m.key), act = [];
  let body = '';
  const steps = (m.steps || []).slice(-5).map(t => '<li>' + esc(t) + '</li>').join('');
  if (m.state === 'review') {
    const tests = m.testsOk === true ? '<span class="ok">Safety tests passed</span>' : m.testsOk === false ? '<span class="bad">Safety tests failed</span>' : '<span class="na">Tests not run here (GitHub runs them before publishing)</span>';
    body = '<div class="code-out"><p class="sum">' + esc(m.summary || 'The change is ready.') + '</p>' + (m.projectNote ? '<p class="hint">' + esc(m.projectNote) + '</p>' : '') +
      '<div class="cfiles"><b>Files changed</b><ul>' + (m.changes || []).slice(0, -1).map(f => '<li><code>' + esc(f.split('|')[0].trim()) + '</code><span>' + esc((f.split('|')[1] || '').trim()) + '</span></li>').join('') + '</ul></div>' +
      '<p class="tests">' + tests + '</p>' + (m.testsOk === false && m.tests ? '<pre class="tlog">' + esc(m.tests) + '</pre>' : '') +
      '<details class="diff"' + (m.diffOpen ? ' open' : '') + '><summary data-cdiff="' + id + '">Show the exact changes</summary><pre>' + (m.diff ? diffHtml(m.diff) : 'Loading…') + '</pre></details>' +
      (m.error ? '<p class="err">' + esc(m.error) + '</p>' : '') +
      '<label class="more">Ask for more changes <textarea rows="2" id="more-' + id + '" placeholder="For example: also make the text bigger"></textarea></label></div>';
    if (m.live === 'working') body += '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(m.note || 'Working') + '…</b></div>';
    else act.push('<button type="button" class="btn sun sm" data-cact="live" data-k="' + id + '"' + (m.testsOk === false ? ' title="The tests failed: GitHub will not publish it"' : '') + '>Make it live</button>',
      '<button type="button" class="btn line sm" data-cact="more" data-k="' + id + '">Send more changes</button>',
      '<button type="button" class="btn line sm" data-cact="discard" data-k="' + id + '">Throw it away</button>');
  } else if (m.state === 'done' && m.live === 'pushed') {
    body = '<p class="sum"><b>Sent to GitHub.</b> ' + esc(m.summary || '') + '</p><p class="hint">GitHub runs the safety tests and puts it live in about 2 minutes. If a test fails, the website stays as it was.</p>';
  } else if (m.state === 'cancelled') {
    body = '<p class="hint">' + esc(m.live === 'discarded' ? 'Thrown away. Nothing was changed on the website.' : 'Cancelled. Nothing was changed on the website.') + '</p>';
  } else if (m.state === 'failed' || m.error && m.state !== 'waiting' && m.state !== 'working') {
    body = '<p class="err">' + esc(m.error || 'It stopped with a problem.') + '</p>' + (steps ? '<ul class="steps">' + steps + '</ul>' : '');
  } else {
    const el = m.started ? Date.now() - m.started : 0;
    const t = m.state === 'waiting' ? (m.ahead ? 'Waiting for ' + m.ahead + ' job' + (m.ahead > 1 ? 's' : '') + ' ahead of it' : 'Starting…') : 'Working on ' + (m.projectName || 'your project') + '…';
    body = '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(t) + '</b>' + (m.state === 'working' && el ? '<span class="tm">' + mmss(el) + ' · usually 3 to 15 min</span>' : '') + '</div>' +
      (steps ? '<ul class="steps">' + steps + '</ul>' : '') + '<p class="hint">You can close this page. The change waits on the Mac for you to check it.</p>';
    if (m.job) act.push('<button type="button" class="btn line sm" data-cancel="' + id + '">Cancel</button>');
  }
  return '<div class="msg ai"><div class="bub media codebub">' + body + (act.length ? '<div class="acts">' + act.join('') + '</div>' : '') + '</div>' + (m.model ? '<div class="meta">' + esc(m.model.replace(/:latest$/, '')) + ' on the Mac</div>' : '') + '</div>';
}
function diffHtml(d) {
  return esc(d.length > 120000 ? d.slice(0, 120000) + '\n…' : d).split('\n').map(l => /^\+(?!\+\+)/.test(l) ? '<ins>' + l + '</ins>' : /^-(?!--)/.test(l) ? '<del>' + l + '</del>' : /^@@/.test(l) ? '<i>' + l + '</i>' : l).join('\n');
}
async function showDiff(m, el) {
  setTimeout(() => { m.diffOpen = el.closest('details').open; }, 0);
  if (m.diff) return;
  try { const r = await api('GET', 'code/job?diff=1&job=' + encodeURIComponent(m.job)); m.diff = r.job.diff || '(no changes)'; } catch (e) { m.diff = 'Could not load the changes: ' + e.message; }
  m.diffOpen = true; drawThread(true);
}
async function codeAct(m, act, btn) {
  let more = '';
  if (act === 'more') { const t = $('#more-' + (m.job || m.key)); more = t ? t.value.trim() : ''; if (more.length < 4) { if (t) t.focus(); return; } }
  if (act === 'discard' && !confirm('Throw this change away? Nothing on the website changes.')) return;
  if (act === 'live' && !confirm(m.testsOk === false ? 'The safety tests failed, so GitHub will not publish it. Send it anyway?' : 'Put this change live on trivedipos.com?')) return;
  btn.disabled = true;
  try {
    const r = await api('POST', 'code/act', { job: m.job, act, ask: more });
    if (act === 'more') { cur.msgs.splice(cur.msgs.findIndex(x => x.media === m), 0, { role: 'user', content: more, ask: 'code' }); m.diff = ''; m.diffOpen = false; }
    applyJob(m, r.job);
  } catch (e) { alert(e.message); }
  save(); drawThread(true); watch();
}
async function sendCode(text) {
  const proj = $('#codeProj').value;
  if (!proj) { $('#codeProj').focus(); $('#fine').textContent = 'Pick which project to change first.'; $('#fine').classList.add('warn'); return; }
  if (text.length < 8) { $('#q').focus(); return; }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; }
  const md = { key: 'k' + Date.now().toString(36), mode: 'code', state: 'waiting', ask: { prompt: text, project: proj } };
  cur.msgs.push({ role: 'user', content: text, ask: 'code' }); cur.msgs.push({ role: 'assistant', content: '', media: md });
  $('#q').value = ''; $('#q').style.height = 'auto';
  drawChats(); drawThread(); save();
  try { const r = await api('POST', 'code', { ask: text, project: proj }); md.job = r.job.id; md.model = r.job.model; applyJob(md, r.job); }
  catch (e) { md.state = 'failed'; md.error = e.message; }
  save(); drawThread(true); watch();
}

/* ----- Ad Maker (site owner): plan -> check -> make, on the Mac ----- */
async function upload(url, file, onPct) {
  for (let off = 0; off < file.size;) {
    const piece = file.slice(off, off + PIECE), r = await fetch(url + '&offset=' + off + '&total=' + file.size + '&name=' + encodeURIComponent(file.name), { method: 'POST', credentials: 'same-origin', headers: { 'x-ld': '1', 'content-type': 'application/octet-stream' }, body: piece });
    if (!r.ok) { let d = {}; try { d = await r.json(); } catch (e) { /* none */ } throw new Error(d.error || 'The upload stopped (' + r.status + ').'); }
    off += piece.size; if (onPct) onPct(Math.round(off / file.size * 100));
  }
}
/* "Make it cinematic" in the chat (Jan 2 2027): right after an ad, the same ad again in the Cinematic style; "make a cinematic ad / video about ...": a new one. */
const CINE = /\bcinematic\b/i, CINENEW = /\b(make|create|do|build|produce|want|need)\b[^.?!]{0,80}\b(ad|advert|advertisement|commercial|promo|trailer|film|movie|video|reel)\b/i;
function cineAsk(text) {
  if (!cineOn() || !adOn() || !ST.ad.ready || mode !== 'chat' || attach || docs.length || pics.length || !CINE.test(text)) return null;
  const e = editable(); if (e && e.mode === 'ad' && e.ask && text.length < 80 && !(e.picNames || []).length && e.ask.voice !== 'upload') return { ...e.ask, style: 'cinema' };
  return CINENEW.test(text) ? { prompt: text, shape: 'tall', length: 30, voice: ST.ad.voice ? 'woman' : 'none', photos: 'move', style: 'cinema' } : null;
}
async function sendAd(text, again) {
  if (text.length < 10) { $('#q').focus(); return; }
  const voice = again ? again.voice : $('#adVoice').value, a = attach;
  if (voice === 'upload' && !(a && a.audio && a.file)) { drawModes(); $('#clip').focus(); return; }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; }
  const ask = again || { prompt: text, shape: $('#adShape').value, length: Number($('#adLen').value), voice, photos: $('#adPhotos').value, ...(cineOn() ? { style: $('#adStyle').value === 'cinema' || CINE.test(text) ? 'cinema' : 'normal' } : {}) };
  const pics = more.slice();
  const md = { key: 'k' + Date.now().toString(36), mode: 'ad', phase: 'plan', state: voice === 'upload' || pics.length ? 'uploading' : 'waiting', ask, picNames: pics.map(p => p.name) };
  cur.msgs.push({ role: 'user', content: text, ask: 'ad', pics: pics.length || undefined }); cur.msgs.push({ role: 'assistant', content: '', media: md });
  attach = null; more = []; $('#q').value = ''; $('#q').style.height = 'auto'; drawAtt();
  drawChats(); drawThread(); save();
  try {
    const r = await api('POST', 'ad', { script: ask.prompt, style: ask.style, shape: ask.shape, length: ask.length, voice, pics: pics.length, photos: ask.photos });
    md.job = r.job.id; save();
    if (voice === 'upload') await upload('/api/tai/ad/upload?job=' + md.job, a.file, p => { md.pct = p; drawThread(true); });
    for (const [i, f] of pics.entries()) await upload('/api/tai/ad/upload?job=' + md.job + '&kind=pic' + (i + 1), f.file, p => { md.pct = p; drawThread(true); });
    if (voice === 'upload' || pics.length) { await api('POST', 'ad/start', { job: md.job }); md.state = 'waiting'; }
    applyJob(md, r.job);
  } catch (e) { md.state = 'failed'; md.error = e.message; }
  save(); drawThread(true); watch();
}
async function makeAd(md, btn) {
  btn.disabled = true;
  const phs = document.querySelector('[data-adph="' + (md.job || md.key) + '"]'); if (phs) { md.ask = md.ask || {}; md.ask.photos = phs.value; }
  try { const r = await api('POST', 'ad/go', { job: md.job, scenes: md.plan, photos: (md.ask && md.ask.photos) || 'move' }); md.plan = r.job.scenes; md.state = 'waiting'; md.phase = 'make'; applyJob(md, r.job); }
  catch (e) { alert(e.message); btn.disabled = false; return; }
  save(); drawThread(true); watch();
}
/* brand kit dialog: logo, ending card, music; saved on the Mac */
const KIT = [['logo', 'Logo', 'In the top corner of every scene. A PNG with a see-through background looks best.', 'image/*'], ['end', 'Ending card', 'Shown at the end (4 seconds), like your route list, address and phone. A picture or a short video.', 'image/*,video/*'], ['music', 'Music', 'Plays quietly under the voice. Use music you have the right to use.', 'audio/*,.mp3,.m4a,.wav']];
async function openKit() {
  const d = $('#kit'); $('#kitRows').innerHTML = '<p class="hint">Loading…</p>'; if (!d.open) d.showModal();
  try { drawKit(await api('GET', 'brand')); } catch (e) { $('#kitRows').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}
let KITINFO = null, sitePoll = null;
const LINKN = { website: 'Website', maps: 'Google Maps', facebook: 'Facebook', instagram: 'Instagram' }, PHN = { website: 'Website photo', maps: 'Google Maps photo', facebook: 'Facebook picture', instagram: 'Instagram picture' };
function drawSite(si) {   // Dec 18 2026: one box for the business; each link it found, "Is this yours?", and the photos with a Use tick
  const el = $('#siteOut'); if (!el) return; si = si || {};
  if ((si.typed || si.url) && !$('#siteUrl').value) $('#siteUrl').value = si.typed || si.url;
  if (si.state === 'working') { el.innerHTML = '<p class="hint"><span class="wait"><i></i><i></i><i></i></span> Looking up your business… website, Google Maps, Facebook and Instagram. This takes a minute or two.</p>'; return; }
  const links = si.links || (si.url ? [{ kind: 'website', url: si.url, how: 'typed', state: 'ok', note: '', use: true }] : []);
  const how = { typed: '', website: 'found on your website', google: 'found by Google', search: 'found by a web search' };
  const row = l => { const ic = l.use === false ? '–' : l.state === 'ok' ? '✓' : l.state === 'waiting' ? '…' : '⚠';
    const ask = l.use === null && l.state === 'ok' ? '<span class="yn">Is this yours? <button type="button" class="btn line sm" data-ans="' + l.kind + '" data-use="1">Yes</button><button type="button" class="btn line sm" data-ans="' + l.kind + '" data-use="0">No</button></span>' : '';
    return '<li class="lk ' + (l.state === 'ok' && l.use !== false ? 'ok' : l.use === false ? 'no' : 'warn') + '"><i>' + ic + '</i><div><b>' + LINKN[l.kind] + '</b>' + (how[l.how] ? ' <em>' + how[l.how] + '</em>' : '') +
      (l.url ? ' <a href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)) + '</a>' : '') + '<span>' + esc(l.note || '') + '</span>' + ask + '</div></li>'; };
  const facts = [['Name', si.name], ['Phone', si.phone], ['E-mail', si.email], ['Address', si.address]].filter(x => x[1]);
  const ph = si.photos || [];
  el.innerHTML = (si.error ? '<p class="err">' + esc(si.error) + '</p>' : '') + (links.length && si.state !== 'failed' ?
    '<ul class="links">' + links.map(row).join('') + '</ul>' + (!si.key && links.some(l => l.state === 'nokey') ? '<p class="hint">Google Maps reviews and photos need the Google key on the Mac (the owner sets it up once).</p>' : '') +
    (facts.length ? '<div class="sfacts">' + facts.map(([k, v]) => '<span><b>' + k + '</b> ' + esc(v) + '</span>').join('') + '</div>' : '') +
    (ph.length ? '<p class="hint">Photos: ticked ones can be used in ads. Photos by customers are not ticked; tick one only if you may use it.</p><div class="sphotos">' + ph.slice(0, 48).map(p => '<label class="sph' + (p.use ? '' : ' off') + '" title="' + esc(PHN[p.src] + (p.by ? ' by ' + p.by : '')) + '"><img src="/api/tai/brand/file?kind=photo:' + p.id + '" alt="" loading="lazy"><span>' + (p.src === 'website' ? 'Website' : p.src === 'maps' ? (p.own ? 'Maps' : 'Customer') : LINKN[p.src]) + '</span><input type="checkbox" data-ph="' + p.id + '"' + (p.on ? ' checked' : '') + ' aria-label="Use this photo"></label>').join('') + '</div>' : '') +
    '<button type="button" class="btn line sm" data-sitedel>Forget all of it</button>' : '');
}
async function getSite() {
  const u = $('#siteUrl').value.trim(); if (!u) { $('#siteUrl').focus(); return; }
  try { drawKit(await api('POST', 'brand/site', { url: u })); } catch (e) { $('#siteOut').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; return; }   // u: the website, a name and city, or several links
  clearInterval(sitePoll); sitePoll = setInterval(async () => { try { const k = await api('GET', 'brand'); if (!k.site || k.site.state !== 'working') { clearInterval(sitePoll); sitePoll = null; } drawKit(k); } catch (e) { clearInterval(sitePoll); } }, 2500);
}
function drawKit(info) {
  KITINFO = info; drawSite(info.site);
  const t = Date.now();
  $('#kitRows').innerHTML = KIT.map(([k, name, help, acc]) => { const f = info[k];
    const prev = !f ? '<span class="ic">None</span>' : k === 'music' ? '<audio controls preload="none" src="/api/tai/brand/file?kind=music&t=' + t + '"></audio>' : /^video\//.test(f.type) ? '<video src="/api/tai/brand/file?kind=' + k + '&t=' + t + '" muted playsinline preload="metadata"></video>' : '<img src="/api/tai/brand/file?kind=' + k + '&t=' + t + '" alt="">';
    if (k === 'end' && !f && info.site && (info.site.name || info.site.phone)) help = 'None uploaded: one is made from your website (logo, name, address, phone).';
    return '<div class="krow"><div class="kprev">' + prev + '</div><div class="kt"><b>' + name + '</b><span>' + (f ? esc(f.name) : help) + '</span><i id="kp-' + k + '"></i></div><label class="btn line sm">' + (f ? 'Replace' : 'Upload') + '<input type="file" data-kit="' + k + '" accept="' + acc + '" hidden></label>' + (f ? '<button type="button" class="btn line sm" data-kdel="' + k + '">Remove</button>' : '') + '</div>'; }).join('');
}
async function kitPick(e) {
  const inp = e.target.closest('[data-kit]'); if (!inp || !inp.files[0]) return; const k = inp.dataset.kit, f = inp.files[0];
  try { await upload('/api/tai/brand/upload?kind=' + k, f, p => { const el = $('#kp-' + k); if (el) el.textContent = 'Uploading… ' + p + '%'; }); drawKit(await api('GET', 'brand')); }
  catch (err) { const el = $('#kp-' + k); if (el) el.textContent = err.message; }
}
async function kitClick(e) { const b = e.target.closest('[data-kdel]'); if (!b) return; if (!confirm('Remove this from the brand kit?')) return; try { drawKit(await api('POST', 'brand/delete', { kind: b.dataset.kdel })); } catch (err) { alert(err.message); } }

function stop() { if (busy && busy.id && !busy.stopped) { busy.stopped = true; api('POST', 'stop', { id: busy.id }).catch(() => {}); } }


/* ----- Scheduled tasks (Dec 19 2026): TrivediAI does a chat question by itself at a time (once, daily, weekdays, weekly, monthly) and puts the answer into a chat ----- */
const TZ = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } };
const DAYN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const taskById = id => tasks.find(t => t.id === id);
const whenTxt = (ms, tz) => { try { return new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz || undefined }); } catch (e) { return new Date(ms).toLocaleString(); } };
async function loadSched() { try { const r = await api('GET', 'sched'); tasks = r.tasks || []; unreadIds = new Set(r.unread || []); schedMax = r.max || 10; } catch (e) { /* the panel says so when opened */ } }
function mergeSrv(c, srvMsgs) {   // messages a scheduled task wrote (they carry "srv") that this copy of the chat does not have yet
  const have = new Set((c.msgs || []).map(m => m.srv).filter(Boolean)); let n = 0;
  for (const m of srvMsgs) if (m.srv && !have.has(m.srv)) { c.msgs.push(m); n++; }
  return n;
}
async function pollSched() {
  if (busy) return;
  await loadSched();
  const known = new Set(chats.map(c => c.id));
  if ([...unreadIds].some(id => !known.has(id))) { try { const r = await api('GET', 'chats'); for (const c of r.chats || []) if (!known.has(c.id)) chats.unshift({ id: c.id, title: c.title, upd: c.upd, proj: c.proj || '', msgs: null }); } catch (e) { /* next time */ } }
  if (cur && unreadIds.has(cur.id)) { try { const r = await api('GET', 'chats/one?id=' + encodeURIComponent(cur.id)); if (mergeSrv(cur, fixMsgs(r.msgs || []))) { save(); if (mediaOn() || docOn()) watch(); } unreadIds.delete(cur.id); } catch (e) { /* next time */ } }
  drawChats(); drawThread(true); if ($('#sdlg') && $('#sdlg').open && !schedEdit) drawSched();
}
function drawSchedBtn() {
  const b = $('#schCnt'); if (!b) return;
  const n = tasks.filter(t => !t.paused && !t.finished).length; b.textContent = n ? String(n) : '';
  $('#schDot').hidden = !unreadIds.size;
}
function taskStatus(t) {
  if (t.running) return 'Running now…';
  if (t.paused) return 'Paused';
  if (t.finished) return 'Done' + (t.last ? ' · ' + whenTxt(t.last, t.tz) : '');
  return t.next ? 'Next: ' + whenTxt(t.next, t.tz) : '';
}
function schedCardBub(m) {
  const t = taskById(m.schedCard);
  if (!t) return '<div class="msg ai"><div class="bub"><div class="schcard"><div class="sct">' + I.clock + '<b>This scheduled task was deleted.</b></div></div></div></div>';
  const id = esc(t.id);
  return '<div class="msg ai"><div class="bub"><div class="schcard"><div class="sct">' + I.clock + '<b>Scheduled: ' + esc(t.when) + '</b></div><p class="sp">' + esc(t.prompt) + '</p><p class="hint">' + esc(taskStatus(t)) + ' · the answer comes into this chat</p>' +
    '<div class="acts"><button type="button" class="btn line sm" data-sact="edit" data-sid="' + id + '">Edit</button><button type="button" class="btn line sm" data-sact="' + (t.paused ? 'resume' : 'pause') + '" data-sid="' + id + '">' + (t.paused ? 'Resume' : 'Pause') + '</button>' +
    '<button type="button" class="btn line sm danger" data-sact="delete" data-sid="' + id + '">Delete</button></div></div></div></div>';
}
async function addSchedCard(s) {
  const chat = cur;
  try {
    await flush();
    const r = await api('POST', 'sched', { prompt: s.prompt, repeat: s.repeat, time: s.time, day: s.day, date: s.date, tz: TZ(), chat: chat.id, proj: chat.proj || '', model: $('#model').value });
    tasks.push(r.task); chat.msgs.push({ role: 'assistant', content: '', schedCard: r.task.id });
  } catch (e) { chat.msgs.push({ role: 'assistant', content: '', error: 'I could not schedule that: ' + e.message }); }
  setBusy(null); save(); drawChats(); drawThread(); focusQ();
}
async function schedAct(act, id) {
  const t = taskById(id); if (!t) return;
  try {
    if (act === 'edit') { schedEdit = t; drawSched(); const d = $('#sdlg'); if (!d.open) d.showModal(); return; }
    if (act === 'delete') { if (!confirm('Delete this scheduled task? Chats it already wrote into are kept.')) return; await api('POST', 'sched/delete', { id }); tasks = tasks.filter(x => x.id !== id); }
    else if (act === 'pause' || act === 'resume') { const r = await api('POST', 'sched/pause', { id, paused: act === 'pause' }); Object.assign(t, r.task); }
    else if (act === 'run') { const r = await api('POST', 'sched/run', { id }); Object.assign(t, r.task); setTimeout(pollSched, 8000); }
  } catch (e) { alert(e.message); }
  drawSchedBtn(); drawThread(true); if ($('#sdlg').open) drawSched();
}
function drawSched() {
  const b = $('#sbody'); if (!b) return;
  if (schedEdit !== null) { b.innerHTML = schedForm(schedEdit); schedShow(); return; }
  b.innerHTML = '<h2 id="sdT">Scheduled</h2><p class="hint">TrivediAI does these by itself at the time you choose and puts the answer in a chat. Times use your time zone (' + esc(TZ()) + ').</p>' +
    (tasks.length ? tasks.map(t => '<div class="schcard"><div class="sct">' + I.clock + '<b>' + esc(t.when) + '</b></div><p class="sp">' + esc(t.prompt) + '</p><p class="hint">' + esc(taskStatus(t)) + (t.note && !t.running && !t.finished ? ' · ' + esc(t.note) : t.running && t.note ? ' · ' + esc(t.note) : '') + '</p>' +
      '<div class="acts"><button type="button" class="btn line sm" data-sact="run" data-sid="' + esc(t.id) + '"' + (t.running ? ' disabled' : '') + '>Run now</button><button type="button" class="btn line sm" data-sact="edit" data-sid="' + esc(t.id) + '">Edit</button>' +
      '<button type="button" class="btn line sm" data-sact="' + (t.paused ? 'resume' : 'pause') + '" data-sid="' + esc(t.id) + '">' + (t.paused ? 'Resume' : 'Pause') + '</button><button type="button" class="btn line sm danger" data-sact="delete" data-sid="' + esc(t.id) + '">Delete</button></div></div>').join('')
      : '<p class="pempty">Nothing is scheduled yet. Press the button, or say it in a chat: "every weekday at 7am give me the weather for Evansville".</p>') +
    '<div class="acts"><button type="button" class="btn sun" data-snew="1"' + (tasks.length >= schedMax ? ' disabled' : '') + '>New scheduled task</button><button type="button" class="btn line" data-sclose="1">Close</button><span class="tsp"></span><span class="hint">' + tasks.length + ' of ' + schedMax + '</span></div>';
}
function schedForm(t) {
  const isNew = !t.id, where = t.chat && chats.some(c => c.id === t.chat) ? 'chat:' + t.chat : t.proj && projects.some(p => p.id === t.proj) ? 'proj:' + t.proj : 'new';
  const opt = (v, l, sel) => '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(l) + '</option>';
  const tomorrow = new Date(Date.now() + 86400000), pad = n => String(n).padStart(2, '0');
  return '<h2 id="sdT">' + (isNew ? 'New scheduled task' : 'Edit scheduled task') + '</h2><form id="sform" class="sform">' +
    '<label class="pf">What should TrivediAI do?<textarea id="sPrompt" rows="4" maxlength="2000" required placeholder="For example: Give me the weather for Evansville and today\'s news headlines.">' + esc(t.prompt || '') + '</textarea></label>' +
    '<div class="srow"><label class="pf">How often<select id="sRep">' + [['daily', 'Every day'], ['weekdays', 'Every weekday (Mon to Fri)'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['once', 'Only once']].map(([v, l]) => opt(v, l, (t.repeat || 'weekdays') === v)).join('') + '</select></label>' +
    '<label class="pf" id="sDayL">On<select id="sDay">' + DAYN.map((n, i) => opt(String(i), n, String(t.day || '1') === String(i))).join('') + '</select></label>' +
    '<label class="pf" id="sDomL">Day of the month<select id="sDom">' + Array.from({ length: 31 }, (_, i) => opt(String(i + 1), String(i + 1), String(t.day || '1') === String(i + 1))).join('') + '</select></label>' +
    '<label class="pf" id="sDateL">Date<input type="date" id="sDate" value="' + esc(t.date || (tomorrow.getFullYear() + '-' + pad(tomorrow.getMonth() + 1) + '-' + pad(tomorrow.getDate()))) + '"></label>' +
    '<label class="pf">At<input type="time" id="sTime" required value="' + esc(t.time || '07:00') + '"></label></div>' +
    '<label class="pf">Put the answers in<select id="sWhere">' + opt('new', 'A new chat (made for this task)', where === 'new') + projects.map(p => opt('proj:' + p.id, 'A new chat in project: ' + p.name, where === 'proj:' + p.id)).join('') + chats.slice(0, 40).map(c => opt('chat:' + c.id, 'This chat: ' + title(c).slice(0, 50), where === 'chat:' + c.id)).join('') + '</select></label>' +
    (ST.schedMail ? '<label class="chk"><input type="checkbox" id="sMail"' + (t.email ? ' checked' : '') + '> E-mail me the answer too</label>' : '') +
    '<p class="hint">Uses your time zone (' + esc(TZ()) + '). If the AI computer is off at that time, TrivediAI keeps trying for 2 hours.</p><p class="err" id="sErr" role="alert"></p>' +
    '<div class="acts"><button type="submit" class="btn sun" id="sSave">Save</button><button type="button" class="btn line" data-scancel="1">Cancel</button></div></form>';
}
function schedShow() { const r = $('#sRep'); if (!r) return; $('#sDayL').hidden = r.value !== 'weekly'; $('#sDomL').hidden = r.value !== 'monthly'; $('#sDateL').hidden = r.value !== 'once'; }
function schedClick(e) {
  const a = e.target.closest('[data-sact]'); if (a) { schedAct(a.dataset.sact, a.dataset.sid); return; }
  if (e.target.closest('[data-snew]')) { schedEdit = {}; drawSched(); $('#sPrompt').focus(); return; }
  if (e.target.closest('[data-scancel]')) { schedEdit = null; drawSched(); return; }
  if (e.target.closest('[data-sclose]')) $('#sdlg').close();
}
async function schedSave(e) {
  if (e.target.id !== 'sform') return; e.preventDefault();
  const rep = $('#sRep').value, w = $('#sWhere').value, body = { prompt: $('#sPrompt').value, repeat: rep, time: $('#sTime').value, tz: TZ(), day: rep === 'weekly' ? $('#sDay').value : rep === 'monthly' ? $('#sDom').value : '', date: rep === 'once' ? $('#sDate').value : '',
    chat: w.startsWith('chat:') ? w.slice(5) : '', proj: w.startsWith('proj:') ? w.slice(5) : '', email: !!($('#sMail') && $('#sMail').checked), model: $('#model').value };
  $('#sSave').disabled = true; $('#sErr').textContent = '';
  try {
    if (schedEdit && schedEdit.id) await api('POST', 'sched/update', { id: schedEdit.id, ...body }); else await api('POST', 'sched', body);
    schedEdit = null; await loadSched(); drawSched(); drawSchedBtn(); drawThread(true);
  } catch (err) { $('#sErr').textContent = err.message; $('#sSave').disabled = false; }
}
async function boot() {
  try { ST = await api('GET', 'status'); } catch (e) { if (e.status === 401) { location.replace('/signin?next=' + encodeURIComponent('/ai/')); return; } app.innerHTML = '<p class="boot">' + esc(e.message) + '</p>'; return; }
  if (!ST.can) return noAccess();
  KEY = 'tai.chats.' + (ST.name || ''); await load(); await loadSched(); shell(); if (mediaOn() || docOn()) watch(); setInterval(pollSched, 30000);
  setInterval(async () => { if (busy) return; try { const s = await api('GET', 'status'); if (s.can) { const ch = s.online !== ST.online || s.models.length !== ST.models.length || s.ready !== ST.ready || JSON.stringify(s.media) !== JSON.stringify(ST.media) || JSON.stringify(s.ad) !== JSON.stringify(ST.ad); ST = s; if (ch) drawModes(); if (ch) { drawStatus(); drawThread(true); } } } catch (e) { /* next time */ } }, 30000);
}
boot();

/* ----- Browser mode (TrivediAI Desktop for Windows only): the app works the browser on the right and tells this page each step ----- */
let AGENT_ACTIVE = '';   // the task that is running right now (older cards in a saved chat are shown as stopped)
function findAgent(id) { for (const c of chats) for (const m of c.msgs || []) if (m.agent && m.agent.taskId === id) return { chat: c, m }; return null; }
function agentBub(m) {
  const g = m.agent, bld = g.kind === 'build', cmp = g.kind === 'computer', fil = g.kind === 'files', live = g.taskId && g.taskId === AGENT_ACTIVE && ['running', 'asking', 'confirm'].includes(g.state), state = !live && ['running', 'asking', 'confirm'].includes(g.state) ? 'stopped' : g.state, id = esc(g.taskId || '');
  let body = (g.steps && g.steps.length ? '<ol class="steps agsteps">' + g.steps.map(x => '<li>' + esc(x) + '</li>').join('') + '</ol>' : '');
  if (bld && g.files && g.files.length && (live || state === 'done')) body += '<details class="bfiles"><summary>' + g.files.length + ' file' + (g.files.length === 1 ? '' : 's') + ' in the project</summary><div>' + g.files.slice(0, 80).map(f => '<code>' + esc(f) + '</code>').join(' ') + '</div></details>';
  if (live && g.state === 'running') body += '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + (fil ? 'Working with your files…' : bld ? 'Building in the folder on this PC…' : cmp ? 'Using your computer… (Ctrl+Shift+F12 stops)' : 'Working in the browser on the right…') + '</b></div><div class="acts"><button type="button" class="btn line sm" data-agstop="' + id + '">Stop</button></div>';
  else if (live && g.state === 'confirm' && fil) body += '<p class="sum"><b>' + (g.kind2 === 'plan' ? 'The AI wants to ' + esc(g.title || 'change your files') + ':' : g.kind2 === 'move' ? 'Move this?' : g.kind2 === 'rename' ? 'Rename this?' : g.kind2 === 'delete' ? 'Delete this? It goes to the Recycle Bin.' : 'Is this OK?') + '</b> ' + esc(g.say || '') + '</p>'
    + (g.kind2 === 'plan' ? '<div class="planbox" tabindex="0" aria-label="Everything the AI wants to do"><ol>' + (g.lines || []).slice(0, 500).map(x => '<li>' + esc(x) + '</li>').join('') + '</ol></div>' : '<pre class="cmdbox"><code>' + esc(g.label || '') + '</code></pre>')
    + '<div class="acts"><button type="button" class="btn sun sm" data-agyes="' + id + '">' + (g.kind2 === 'plan' ? 'Yes, do all ' + (g.count || '') : 'Yes, do it') + '</button><button type="button" class="btn line sm" data-agno="' + id + '">No</button><button type="button" class="btn line sm" data-agstop="' + id + '">Stop</button></div>';
  else if (live && g.state === 'confirm') body += '<p class="sum"><b>' + (bld && g.kind2 === 'run' ? 'Run this command on your PC?' : bld && g.kind2 === 'delete' ? 'Delete this from the project?' : 'Is this OK?') + '</b> ' + esc(g.say || '') + (g.label && !(bld && g.cmd) ? ' <span class="hint">(' + esc(g.label) + ')</span>' : '') + '</p>' + (bld && g.cmd ? '<pre class="cmdbox"><code>' + esc(g.cmd) + '</code></pre>' : '') + '<div class="acts"><button type="button" class="btn sun sm" data-agyes="' + id + '">Yes, do it</button>' + (bld && g.cmd && g.remember ? '<button type="button" class="btn line sm" data-agalways="' + id + '">Yes, and don\'t ask again for this</button>' : '') + '<button type="button" class="btn line sm" data-agno="' + id + '">No</button><button type="button" class="btn line sm" data-agstop="' + id + '">Stop</button></div>';
  else if (live && g.state === 'asking') body += '<p class="sum">' + esc(g.question || '') + '</p>' + (g.takeover || g.sensitive ? '' : '<label class="more"><textarea rows="2" id="agt-' + id + '" placeholder="Type here, then press Continue"></textarea></label>') + '<div class="acts"><button type="button" class="btn sun sm" data-agcont="' + id + '">Continue</button>' + (g.takeover ? '' : '<button type="button" class="btn line sm" data-agdone="' + id + '">Done</button>') + '<button type="button" class="btn line sm" data-agstop="' + id + '">Stop</button></div>';
  else if (state === 'done') body += '<p class="sum">' + esc(g.answer || 'Finished.') + '</p>' + (fil ? undoBlock(g, id) : '') + (bld ? '<div class="acts"><button type="button" class="btn line sm" data-agfolder="' + id + '">Open folder</button><button type="button" class="btn line sm" data-agprev="' + id + '">Show preview</button></div>' : '');
  else if (state === 'failed') body += '<p class="err">' + esc(g.error || 'Something went wrong.') + '</p>' + (fil ? undoBlock(g, id) : '');
  else body += '<p class="hint">Stopped.</p>' + (fil ? undoBlock(g, id) : '');
  return '<div class="msg ai"><div class="bub media">' + body + '</div><div class="meta">' + (fil ? 'Files task' : bld ? 'Code task' : cmp ? 'Computer task' : 'Browser task') + (state === 'done' ? ' · finished' : '') + '</div></div>';
}
function undoBlock(g, id) {   // Files mode: "Put everything back" (moves, renames, copies and new files of that task)
  if (g.undoMsg) return '<p class="sum hint">' + esc(g.undoMsg) + '</p>';
  return g.changes > 0 ? '<div class="acts"><button type="button" class="btn line sm" data-agundo="' + id + '">Put everything back</button></div>' : '';
}
function agentClick(e) {
  const D = window.trivediDesktop; if (!D) return false;
  const t = e.target.closest('[data-agstop],[data-agyes],[data-agalways],[data-agno],[data-agcont],[data-agdone],[data-agfolder],[data-agprev],[data-agundo]'); if (!t) return false;
  const id = t.dataset.agstop || t.dataset.agyes || t.dataset.agalways || t.dataset.agno || t.dataset.agcont || t.dataset.agdone || t.dataset.agfolder || t.dataset.agprev || t.dataset.agundo, f = findAgent(id); if (!f) return true;
  const g = f.m.agent;
  if (t.dataset.agstop) { D.stop(); return true; }
  if (t.dataset.agundo !== undefined) {
    if (!D.files) return true; t.disabled = true;
    D.files.undo(id).then(r => { g.undoMsg = r && r.error ? r.error : ('Put back ' + (r.restored || 0) + ' item' + (r.restored === 1 ? '' : 's') + '.' + (r.skipped && r.skipped.length ? ' Could not put back: ' + r.skipped.join('; ') + '.' : '') + (r.deleted ? ' ' + r.deleted + ' deleted file' + (r.deleted === 1 ? ' is' : 's are') + ' in the Recycle Bin: restore ' + (r.deleted === 1 ? 'it' : 'them') + ' from there.' : '')); drawThread(true); save(); })
      .catch(() => { g.undoMsg = 'That could not be put back.'; drawThread(true); save(); });
    return true;
  }
  if (t.dataset.agfolder !== undefined) { if (D.code) D.code.openFolder(f.chat.id); return true; }
  if (t.dataset.agprev !== undefined) { if (D.code) D.code.preview(f.chat.id).then(ok => { if (!ok) alert('There is no web page (index.html) in this project to show yet.'); }); return true; }
  if (t.dataset.agyes !== undefined || t.dataset.agalways !== undefined || t.dataset.agno !== undefined) { g.state = 'running'; D.reply({ taskId: id, yes: t.dataset.agno === undefined, always: t.dataset.agalways !== undefined }); }
  else if (t.dataset.agcont !== undefined) { const box = document.getElementById('agt-' + id); g.state = 'running'; D.reply({ taskId: id, text: box ? box.value : '' }); }
  else { g.state = 'running'; D.reply({ taskId: id, done: true, text: '' }); }
  drawThread(true); save(); return true;
}
function agentEvent(ev) {
  if (!ev) return; if (AGENT_PENDING && !AGENT_PENDING.taskId) { AGENT_PENDING.taskId = ev.taskId; AGENT_ACTIVE = ev.taskId; }   // events can arrive before start() has answered
  const f = findAgent(ev.taskId); if (!f) return;
  const g = f.m.agent;
  if (ev.files) g.files = ev.files;
  if (ev.changes !== undefined) g.changes = ev.changes;
  if (ev.type === 'step') { g.state = 'running'; if (ev.say) g.steps.push(ev.say); }
  else if (ev.type === 'ask') { g.state = 'asking'; g.question = ev.say || ev.answer || 'Please help with this step.'; g.takeover = !!ev.takeover; g.sensitive = !!ev.sensitive; }
  else if (ev.type === 'confirm') { g.state = 'confirm'; g.say = ev.say || ''; g.label = ev.label || ''; g.cmd = ev.cmd || ''; g.kind2 = ev.kind || ''; g.remember = !!ev.remember; g.title = ev.title || ''; g.lines = ev.lines || []; g.count = ev.count || 0; }
  else if (ev.type === 'done') { g.state = 'done'; g.answer = ev.answer || ev.say || 'Finished.'; }
  else if (ev.type === 'error') { g.state = 'failed'; g.error = ev.say || ev.answer || 'Something went wrong.'; }
  else if (ev.type === 'stopped') { g.state = 'stopped'; }
  if (['done', 'failed', 'stopped'].includes(g.state) && AGENT_ACTIVE === ev.taskId) AGENT_ACTIVE = '';
  drawThread(true); save();
}
let agentWired = false, AGENT_PENDING = null;
async function sendBrowser(text, o) {   // o.fromChat: the AI started it from a plain chat answer (his own message is already there)
  if (!text || AGENT_ACTIVE) { if (AGENT_ACTIVE) alert('A browser task is still running. Stop it first, or wait until it finishes.'); return; }
  const D = window.trivediDesktop;
  if (!agentWired) { agentWired = true; D.onEvent(agentEvent); }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; }
  const g = AGENT_PENDING = { taskId: '', task: text, steps: [], state: 'running', answer: '' };
  if (!(o && o.fromChat)) cur.msgs.push({ role: 'user', content: text, ask: 'browser' }); cur.msgs.push({ role: 'assistant', content: '', agent: g });
  if (!(o && o.fromChat)) { $('#q').value = ''; $('#q').style.height = 'auto'; } picked = false; mode = 'chat'; drawModes();
  drawChats(); drawThread(); save();
  try { const id = await D.start(text); g.taskId = id; AGENT_ACTIVE = id; D.showBrowser && D.showBrowser(); }
  catch (err) { g.state = 'failed'; g.error = err && err.message ? err.message : 'The browser task could not start.'; }
  AGENT_PENDING = null; drawThread(true); save();
}

/* ----- Code mode (TrivediAI Desktop for Windows only): the AI builds a website or small app in a folder on this PC; one chat = one project ----- */
async function sendBuild(text) {
  if (!text || AGENT_ACTIVE) { if (AGENT_ACTIVE) alert('A task is still running. Stop it first, or wait until it finishes.'); return; }
  const D = window.trivediDesktop;
  if (!agentWired) { agentWired = true; D.onEvent(agentEvent); }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; }
  const g = AGENT_PENDING = { kind: 'build', taskId: '', task: text, steps: [], state: 'running', answer: '', files: [] };
  cur.msgs.push({ role: 'user', content: text, ask: 'build' }); cur.msgs.push({ role: 'assistant', content: '', agent: g });
  $('#q').value = ''; $('#q').style.height = 'auto'; picked = true; drawModes();
  drawChats(); drawThread(); save();
  try { const id = await D.code.start(text, cur.id); g.taskId = id; AGENT_ACTIVE = id; D.showBrowser && D.showBrowser(); }
  catch (err) { g.state = 'failed'; g.error = err && err.message ? err.message : 'The task could not start.'; }
  AGENT_PENDING = null; drawThread(true); save();
}

/* ----- Files mode (TrivediAI Desktop for Windows only): the AI works with files and folders on this PC, only inside the folders the person chose ----- */
let FOLD = [], FKEY = '', pendId = '';
const chatKey = () => (cur ? cur.id : (pendId || (pendId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6))));   // a new chat has no id yet: the folders are kept under this one
function drawFolders() {
  const el = document.getElementById('fchip'); if (!el) return; el.hidden = !(mode === 'files' && filesOn()); if (el.hidden) return;
  el.innerHTML = FOLD.map(n => '<span class="chipx"><span class="ic">Folder</span><span class="nm">' + esc(n) + '</span><button type="button" data-fdel="' + esc(n) + '" aria-label="Stop using ' + esc(n) + '">×</button></span>').join('')
    + '<button type="button" class="btn line sm" data-fpick="1">' + (FOLD.length ? 'Add another folder' : 'Choose folder') + '</button>' + (FOLD.length ? '' : '<span class="hint">Pick the folder the AI may work in.</span>');
}
function syncFolders() {
  const el = document.getElementById('fchip'); if (!el) return;
  if (!(mode === 'files' && filesOn())) { el.hidden = true; return; }
  const k = chatKey();
  if (k !== FKEY) { FKEY = k; FOLD = []; window.trivediDesktop.files.folders(k).then(l => { if (FKEY === k) { FOLD = l || []; drawFolders(); } }).catch(() => {}); }
  drawFolders();
}
async function foldersClick(e) {
  const pick = e.target.closest('[data-fpick]'), del = e.target.closest('[data-fdel]'); if (!pick && !del) return false;
  const D = window.trivediDesktop, k = chatKey();
  if (pick) { const r = await D.files.chooseFolder(k); FOLD = (r && r.folders) || []; if (r && r.problem) alert(r.problem); }
  else FOLD = await D.files.forget(k, del.dataset.fdel);
  drawFolders(); return true;
}
async function sendFiles(text) {
  if (!text || AGENT_ACTIVE) { if (AGENT_ACTIVE) alert('A task is still running. Stop it first, or wait until it finishes.'); return; }
  const D = window.trivediDesktop, key = chatKey();
  if (!(await D.files.folders(key)).length) { FOLD = []; drawFolders(); alert('Choose a folder for the AI first (press "Choose folder" above the box).'); return; }
  if (!agentWired) { agentWired = true; D.onEvent(agentEvent); }
  if (!cur) { cur = { id: key, msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; pendId = ''; }
  const g = AGENT_PENDING = { kind: 'files', taskId: '', task: text, steps: [], state: 'running', answer: '', changes: 0 };
  cur.msgs.push({ role: 'user', content: text, ask: 'files' }); cur.msgs.push({ role: 'assistant', content: '', agent: g });
  $('#q').value = ''; $('#q').style.height = 'auto'; picked = true; drawModes();
  drawChats(); drawThread(); save();
  try { const id = await D.files.start(text, cur.id); g.taskId = id; AGENT_ACTIVE = id; }
  catch (err) { g.state = 'failed'; g.error = err && err.message ? err.message : 'The task could not start.'; }
  AGENT_PENDING = null; drawThread(true); save();
}

/* ----- Computer mode (TrivediAI Desktop for Windows only): the AI sees the whole screen and uses the mouse and keyboard in any program ----- */
async function sendComputer(text, o) {
  if (!text || AGENT_ACTIVE) { if (AGENT_ACTIVE) alert('A task is still running. Stop it first, or wait until it finishes.'); return; }
  const D = window.trivediDesktop;
  if (!agentWired) { agentWired = true; D.onEvent(agentEvent); }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [], proj: newProj }; chats.unshift(cur); newProj = ''; }
  const g = AGENT_PENDING = { kind: 'computer', taskId: '', task: text, steps: [], state: 'running', answer: '' };
  if (!(o && o.fromChat)) cur.msgs.push({ role: 'user', content: text, ask: 'computer' }); cur.msgs.push({ role: 'assistant', content: '', agent: g });
  if (!(o && o.fromChat)) { $('#q').value = ''; $('#q').style.height = 'auto'; } picked = false; mode = 'chat'; drawModes();
  drawChats(); drawThread(); save();
  try { const id = await D.computer.start(text, cur.id); g.taskId = id; AGENT_ACTIVE = id; }
  catch (err) { g.state = 'failed'; g.error = err && err.message ? err.message : 'The computer task could not start.'; }
  AGENT_PENDING = null; drawThread(true); save();
}
})();   // (Dec 19 2026: this used to close above the Browser, Code and Computer mode code, which then could not see esc, chats or cur)
