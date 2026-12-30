/* My code, the rules (Dec 30 2026). The same rules as the Android app's BuildLogic.kt, for the web page trivedipos.com/ai/mycode.
   A project is a plain object { path: text }. Nothing here touches the page or the network, so cloud/test/ai-mycode.test.mjs can test it.
   Web page apps only (HTML, CSS, JavaScript and a few text kinds). "run" is never run. */
(function (root) {
'use strict';
const ENDINGS = ['html', 'htm', 'css', 'js', 'mjs', 'json', 'txt', 'md', 'svg', 'csv', 'xml', 'webmanifest'];
const MAX_FILE = 400000, MAX_PROJECT = 1500000, MAX_FILES = 200, MAX_STEPS = 40, MAX_LIST = 400, MAX_OPEN = 40, OPEN_TOTAL = 280000, MAX_INLINE = 1500000;
const KEY_FILES = ['index.html', 'style.css', 'styles.css', 'script.js', 'app.js', 'main.js'];
const BAD_PATH = 'That file name is not allowed here. Use simple names like index.html, style.css or js/app.js (web page files only).';
const NO_RUN = 'Nothing can be run or installed here: this is a web page in a browser with no Node, npm, Python, server or build step. Build a plain web page app instead: HTML, CSS and JavaScript in files (index.html first), opened directly.';

function safeRel(p) {
  let s = String(p == null ? '' : p).trim().replace(/\\/g, '/');
  if (!s || s.length > 200 || /[\u0000-\u001f\u007f]/.test(s) || s.startsWith('/') || /^[a-zA-Z]:/.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > 9) return null;
  for (const x of parts) if (!x || x === '.' || x === '..' || x.startsWith('.') || /[<>:"|?*]/.test(x)) return null;
  const m = /\.([a-z0-9]+)$/i.exec(parts[parts.length - 1]);
  return m && ENDINGS.includes(m[1].toLowerCase()) ? parts.join('/') : null;
}
const has = (files, rel) => Object.prototype.hasOwnProperty.call(files, rel);
const listFiles = files => Object.keys(files).filter(p => safeRel(p) === p).sort().slice(0, MAX_LIST).map(p => ({ path: p, size: files[p].length }));
const total = (files, skip) => Object.keys(files).reduce((n, p) => n + (p === skip ? 0 : files[p].length), 0);

function openFiles(files, state) {   // the text that goes with the next step: what the AI asked to read, then the usual main files
  const want = (state.reads || []).filter(p => has(files, p)), key = KEY_FILES.filter(p => has(files, p) && !want.includes(p)), open = {};
  let n = 0, count = 0;
  for (const p of want.concat(key)) {
    if (count >= MAX_OPEN) break;
    if (n + files[p].length > OPEN_TOTAL) { if (want.includes(p)) continue; break; }
    open[p] = files[p]; n += files[p].length; count++;
  }
  state.reads = [];
  return open;
}
const ok = (text, reply) => ({ kind: 'did', text, reply, failed: false, end: false });
const fail = msg => ({ kind: 'error', text: msg, reply: 'That did not work: ' + msg, failed: true, end: false });
const isHtml = p => /\.html?$/i.test(p);

function apply(files, state, a) {
  const kind = String(a && a.do || ''), say = String(a && a.say || ''), answer = String(a && a.answer || '');
  if (kind === 'run') return { kind: 'error', text: 'The AI wanted to run a command. Nothing can be run here, so it was told to make a plain web page instead.', reply: NO_RUN, failed: true, end: false };
  if (kind === 'ask_user') return { kind: 'ask', text: answer || say || 'I need your help with this step.', reply: 'Asked the person and waiting for the answer', failed: false, end: true };
  if (kind === 'done') return { kind: 'ai', text: answer || say || 'Finished.', reply: 'Finished', failed: false, end: true };
  if (kind === 'preview' && a.url) return fail('Only a page inside the project can be shown, there is no server. Use preview with a path, like index.html.');
  if (!['write', 'edit', 'read', 'delete', 'preview'].includes(kind)) return { kind: 'error', text: 'The AI asked for something this page cannot do.', reply: 'Unknown action', failed: true, end: false };
  const rel = safeRel(a.path);
  if (!rel) return fail(BAD_PATH);
  if (kind === 'write') {
    if (typeof a.content !== 'string') return fail('No file text was given. Send the complete file in "content".');
    if (a.content.length > MAX_FILE) return fail('That file is too big (over 400,000 letters). Split it into smaller files.');
    if (!has(files, rel) && Object.keys(files).length >= MAX_FILES) return fail('This project already has ' + MAX_FILES + ' files, the most a project here can hold. Change or delete a file instead.');
    if (total(files, rel) + a.content.length > MAX_PROJECT) return fail('The project would be too big (over 1,500,000 letters). Make the files smaller.');
    files[rel] = a.content;
    return ok('Wrote ' + rel, 'Wrote ' + rel + ' (' + a.content.length + ' letters)');
  }
  if (!has(files, rel)) return fail(kind === 'edit' ? 'There is no file ' + rel + ' to edit. Use write to create it.' : 'There is no file ' + rel + '.');
  if (kind === 'edit') {
    const find = typeof a.find === 'string' ? a.find : '', put = typeof a.replace === 'string' ? a.replace : '', text = files[rel];
    if (!find) return fail('"find" was empty.');
    const i = text.indexOf(find);
    if (i < 0) return fail('The text to replace was not found in ' + rel + '. Read the file and copy the text exactly.');
    if (text.indexOf(find, i + find.length) >= 0) return fail('That text appears more than once in ' + rel + '. Include more around it so it is unique.');
    const next = text.slice(0, i) + put + text.slice(i + find.length);
    if (next.length > MAX_FILE || total(files, rel) + next.length > MAX_PROJECT) return fail('That would make the project too big.');
    files[rel] = next;
    return ok('Changed ' + rel, 'Edited ' + rel);
  }
  if (kind === 'read') { state.reads = (state.reads || []).filter(p => p !== rel).concat(rel); return ok('Looked at ' + rel, 'Will be shown in project.open next step'); }
  if (kind === 'delete') { delete files[rel]; state.reads = (state.reads || []).filter(p => p !== rel); if (state.preview === rel) state.preview = null; return ok('Deleted ' + rel, 'Deleted ' + rel); }
  if (!isHtml(rel)) return fail('Only .html files can be previewed.');
  state.preview = rel;
  return ok('Showing ' + rel, 'Showing ' + rel + ' in the preview');
}

function entry(files, preferred) {
  const p = preferred && safeRel(preferred);
  if (p && isHtml(p) && has(files, p)) return p;
  if (has(files, 'index.html')) return 'index.html';
  return listFiles(files).map(f => f.path).find(isHtml) || null;
}
function near(from, href) {   // a link inside the project, seen from the page's own folder; null for anything outside it
  const h = String(href || '').split('#')[0].split('?')[0];
  if (!h || /^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith('//')) return null;
  const base = h.startsWith('/') ? [] : from.split('/').slice(0, -1), out = base.slice();
  for (const x of h.replace(/^\/+/, '').split('/')) { if (x === '.' || x === '') continue; if (x === '..') { if (!out.length) return null; out.pop(); } else out.push(x); }
  return safeRel(out.join('/'));
}
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'>]+))', 'i').exec(tag); return m ? (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]) : null; };
/** One self-contained page: the project's own style sheets and scripts are put inside it. Links to the internet are left alone. */
function inline(files, start) {
  if (!start || !has(files, start)) return null;
  let h = files[start]; const late = [];
  h = h.replace(/<link\b[^>]*>/gi, tag => {
    if (!/stylesheet/i.test(attr(tag, 'rel') || '')) return tag;
    const p = near(start, attr(tag, 'href'));
    return p && has(files, p) ? '<style>\n' + files[p].replace(/<\/style/gi, '<\\/style') + '\n</style>' : tag;
  });
  h = h.replace(/<script\b([^>]*)>\s*<\/script>/gi, (tag, rest) => {
    const p = near(start, attr('<script' + rest + '>', 'src'));
    if (!p || !has(files, p)) return tag;
    const type = attr('<script' + rest + '>', 'type');
    const code = '<script' + (type ? ' type="' + type.replace(/"/g, '') + '"' : '') + '>\n' + files[p].replace(/<\/script/gi, '<\\/script') + '\n</script>';
    // Dec 30 2026: <script src defer> waits for the page; a script written INTO the page does not, so it ran before the page's parts existed and the
    // app did nothing. A deferred script goes to the end of the body instead, in the order the page names them.
    if (/\sdefer(\s|=|$)/i.test(rest) && !/^module$/i.test(type || '')) { late.push(code); return ''; }
    return code;
  });
  if (late.length) { const i = h.search(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i), all = late.join('\n'); h = i < 0 ? h + '\n' + all : h.slice(0, i) + all + '\n' + h.slice(i); }
  return h.length > MAX_INLINE ? null : h;
}
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
function stepBody(task, history, name, files, state, lastRun) {
  return { task: clip(task, 4000), history: (history || []).slice(-30), project: { name: clip(name, 60), files: listFiles(files), open: openFiles(files, state) }, lastRun: lastRun || null,
    tools: { node: false, npm: false, python: false, git: false } };   // nothing is installed here, nothing can be run
}
function note(a, reply) {   // one line of history for the server, as the Windows program sends it
  const h = { do: String(a.do || ''), say: clip(a.say, 200), result: clip(reply, 300) };
  if (a.path) h.path = clip(a.path, 300);
  if (a.cmd) h.cmd = clip(a.cmd, 400);
  return h;
}
// ----- two helpers at once (Dec 30 2026) -----
// The page is written and it links files that are not written yet (style.css, script.js): two helpers can write one each at the same moment.
// Only .css and .js inside the project, in the order the page names them. Fewer than two missing = nothing to share out.
function missing(files, state) {
  const start = entry(files, state && state.preview); if (!start) return [];
  const html = files[start], out = [], re = /<link\b[^>]*>|<script\b[^>]*>/gi; let m;
  while ((m = re.exec(html))) { const tag = m[0], p = near(start, attr(tag, /^<link/i.test(tag) ? 'href' : 'src')); if (p && /\.(css|js)$/i.test(p) && !has(files, p) && !out.includes(p)) out.push(p); }
  return out;
}
function helperTask(task, path, other) {
  return clip(clip(task, 3200) + '\n\nYOUR PART RIGHT NOW: write ONLY the file ' + path + ', complete, for the page shown in OPEN FILES. Use the ids and class names that page uses. ' +
    (other ? 'Another helper is writing ' + other + ' at this very moment: do NOT write ' + other + ' and do not change the page. ' : '') + 'Answer with do "write" and path "' + path + '".', 4000);
}
// May two helpers run? Only when the Mac is on, nobody else has anything running there and nobody is waiting.
function roomForHelpers(load) { return !!(load && load.online && !load.waiting && (load.max || 0) >= 2 && !(load.jobs || []).some(j => j && !j.mine)); }
const L = { missing, helperTask, roomForHelpers, ENDINGS, MAX_FILE, MAX_PROJECT, MAX_FILES, MAX_STEPS, NO_RUN, BAD_PATH, safeRel, listFiles, openFiles, apply, entry, inline, stepBody, note };
if (typeof module === 'object' && module && module.exports) module.exports = L; else root.MyCodeLogic = L;
})(typeof window !== 'undefined' ? window : globalThis);
