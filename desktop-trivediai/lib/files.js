'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { safeProjectPath, inside } = require('./safety');
const { pdfText } = require('./pdftext');

const MAX_STEPS = 80, POLL_MS = 1000, POLL_MAX_MS = 10 * 60 * 1000;
const MAX_LIST = 1500, FIRST_LIST = 1000, MAX_OPEN_TOTAL = 200000, MAX_OPEN_ONE = 60000, MAX_WRITE = 1024 * 1024, MAX_PLAN = 500, SINGLE_LIMIT = 20, MAX_ROOTS = 5;
const TEXT_EXT = new Set(['.txt', '.csv', '.tsv', '.md', '.json', '.html', '.htm', '.xml', '.log', '.ini', '.yaml', '.yml', '.rtf']);
const WRITE_EXT = new Set(['.txt', '.csv', '.tsv', '.md', '.json', '.html', '.htm', '.xml', '.log']);
const KINDS = { image: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.bmp', '.tif', '.tiff', '.svg'], pdf: ['.pdf'], document: ['.doc', '.docx', '.odt', '.rtf', '.pages'], spreadsheet: ['.xls', '.xlsx', '.csv', '.tsv', '.ods', '.numbers'],
  slides: ['.ppt', '.pptx', '.odp', '.key'], text: ['.txt', '.md', '.json', '.xml', '.html', '.htm', '.log', '.yaml', '.yml'], audio: ['.mp3', '.wav', '.m4a', '.flac', '.ogg', '.aac'], video: ['.mp4', '.mov', '.avi', '.mkv', '.wmv', '.webm', '.m4v'],
  archive: ['.zip', '.rar', '.7z', '.tar', '.gz'], program: ['.exe', '.msi', '.bat', '.cmd', '.ps1', '.dll', '.apk'] };
const kindOf = ext => { ext = ext.toLowerCase(); for (const k of Object.keys(KINDS)) if (KINDS[k].includes(ext)) return k; return 'other'; };
const SKIP_NAMES = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);
const sleepReal = ms => new Promise(r => setTimeout(r, ms));
class Stopped extends Error {}
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const exists = p => { try { fs.lstatSync(p); return true; } catch (e) { return false; } };

// ---------- which folders the person may choose ----------
// Returns null when the folder is fine, or a plain sentence saying why not. o: { platform, home, env } so it can be tested for Windows anywhere.
function rootProblem(p, o) {
  o = o || {};
  const plat = o.platform || process.platform, P = plat === 'win32' ? path.win32 : path.posix, home = o.home || os.homedir(), env = o.env || process.env;
  const low = x => (plat === 'win32' ? String(x).toLowerCase() : String(x));
  const under = (base, x) => { const r = P.relative(low(P.resolve(base)), low(P.resolve(x))); return r === '' || (!r.startsWith('..') && !P.isAbsolute(r)); };
  const sorry = 'The AI may not work in that folder. Choose a normal folder such as Downloads, Documents, Pictures or Desktop (' + (plat === 'darwin' ? 'not Applications, Library, the system, a whole drive or your whole user folder).' : 'not Windows, Program Files, AppData, a whole drive or your whole user folder).');
  if (typeof p !== 'string' || !p.trim() || !P.isAbsolute(p)) return 'That is not a folder.';
  const abs = P.resolve(p);
  if (P.parse(abs).root === abs) return sorry;
  if (under(abs, home)) return sorry;                                   // the user folder itself, or anything above it
  if (abs.split(/[\\/]/).some(x => /^appdata$/i.test(x) || /^\.(ssh|gnupg|aws)$/i.test(x))) return sorry;
  if (plat === 'win32') {
    const sysRoot = env.SystemRoot || env.windir || 'C:\\Windows', drive = P.parse(abs).root;
    const bad = [sysRoot, env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', env.ProgramData || 'C:\\ProgramData', drive + '$Recycle.Bin', drive + 'System Volume Information', drive + 'Recovery', drive + 'Windows'];
    if (bad.some(b => under(b, abs))) return sorry;
  } else if (['/etc', '/usr', '/bin', '/sbin', '/lib', '/lib64', '/var', '/sys', '/proc', '/dev', '/boot', '/System', '/Library', '/Applications', '/private'].some(b => under(b, abs)) || (plat === 'darwin' && under(home + '/Library', abs))) return sorry;
  return null;
}

// ---------- a unique name: never overwrite ----------
function uniqueName(abs) {
  if (!exists(abs)) return abs;
  const dir = path.dirname(abs); let base = path.basename(abs), ext = '';
  try { if (!fs.lstatSync(abs).isDirectory()) { ext = path.extname(base); base = base.slice(0, base.length - ext.length); } } catch (e) { /* use the whole name */ }
  for (let n = 2; n < 10000; n++) { const c = path.join(dir, base + ' (' + n + ')' + ext); if (!exists(c)) return c; }
  throw new Error('Too many files with the same name.');
}
function moveSync(a, b) {
  try { fs.renameSync(a, b); }
  catch (e) { if (e && e.code === 'EXDEV') { fs.cpSync(a, b, { recursive: true, errorOnExist: true, force: false }); fs.rmSync(a, { recursive: true, force: true }); } else throw e; }
}

// The Files loop: send the chosen folders' listing to the server -> do what it says inside those folders -> repeat.
// Everything it touches is inside the chosen folders. Moving, renaming and deleting always asks first (one Yes for a whole plan).
// net: { step(body, signal) -> id, read(id, signal) -> {done, action, error} }   opts.trash(absPath) -> Promise (the Recycle Bin)
class Files {
  constructor({ task, taskId, roots, net, emit, maxSteps, sleep, trash }) {
    this.task = task; this.taskId = taskId; this.net = net; this.emit = ev => emit(Object.assign({ taskId }, ev));
    this.roots = []; const used = new Set();
    for (const r of (roots || []).slice(0, MAX_ROOTS)) {
      const abs = path.resolve(r); let name = path.basename(abs) || 'Folder', n = name, i = 2;
      while (used.has(n.toLowerCase())) n = name + ' (' + (i++) + ')';
      used.add(n.toLowerCase()); this.roots.push({ name: n, abs });
    }
    this.maxSteps = maxSteps || MAX_STEPS; this.sleep = sleep || sleepReal; this.trash = trash || (async () => { throw new Error('The Recycle Bin is not available here.'); });
    this.history = []; this.stopped = false; this.finished = false; this.waiter = null; this.abort = new AbortController();
    this.open = new Map(); this.focus = new Set(); this.lastResult = ''; this.undoLog = []; this.singles = 0; this.deleted = 0;
  }
  stop() { if (this.finished) return; this.stopped = true; try { this.abort.abort(); } catch (e) { /* ok */ } if (this.waiter) { const w = this.waiter; this.waiter = null; w({ stopped: true }); } }
  reply(r) { if (this.waiter) { const w = this.waiter; this.waiter = null; w(r || {}); } }
  wait() { return new Promise(res => { this.waiter = res; }); }
  check() { if (this.stopped) throw new Stopped(); }
  stopServer() { /* nothing runs in the background */ }
  rootNames() { return this.roots.map(r => r.name).join(', '); }

  // ----- paths: always "RootName/inside/path", always inside a chosen folder -----
  resolve(rel, o) {
    o = o || {};
    if (typeof rel !== 'string' || !rel.trim()) throw new Error('No path was given.');
    const parts = rel.replace(/\\/g, '/').split('/').filter(x => x !== '' && x !== '.');
    if (!parts.length) throw new Error('No path was given.');
    const root = this.roots.find(r => r.name === parts[0]) || this.roots.find(r => r.name.toLowerCase() === String(parts[0]).toLowerCase());
    if (!root) throw new Error('Every path must start with a chosen folder name (' + this.rootNames() + '), like "' + this.roots[0].name + '/file.txt".');
    if (parts.length === 1) {
      if (!o.allowRoot) throw new Error('"' + root.name + '" is a whole chosen folder. Name something inside it.');
      return { abs: root.abs, rel: root.name, root, isRoot: true };
    }
    const p = safeProjectPath(root.abs, parts.slice(1).join('/'));
    return { abs: p.abs, rel: root.name + '/' + p.rel, root, isRoot: false };
  }
  show(abs) {
    for (const r of this.roots) if (inside(r.abs, abs)) { const x = path.relative(r.abs, abs).replace(/\\/g, '/'); return x ? r.name + '/' + x : r.name; }
    return abs;
  }
  within(abs) { return this.roots.some(r => inside(r.abs, abs)); }

  // ----- what the server is shown -----
  buildListing() {
    const out = [], seen = new Set(); let more = false;
    const walk = (root, startAbs, startRel, maxDepth, cap) => {
      const q = [{ abs: startAbs, rel: startRel, depth: 0 }];
      while (q.length) {
        const d = q.shift(); let ents; try { ents = fs.readdirSync(d.abs, { withFileTypes: true }); } catch (e) { continue; }
        ents.sort((a, b) => a.name.localeCompare(b.name));
        for (const e of ents) {
          if (e.isSymbolicLink() || SKIP_NAMES.has(e.name.toLowerCase())) continue;
          const rel = d.rel + '/' + e.name, full = path.join(d.abs, e.name);
          if (seen.has(rel)) { if (e.isDirectory() && d.depth < maxDepth) q.push({ abs: full, rel, depth: d.depth + 1 }); continue; }
          if (out.length >= cap) { more = true; return; }
          let st; try { st = fs.statSync(full); } catch (x) { continue; }
          const dir = e.isDirectory();
          if (!dir && !e.isFile()) continue;
          seen.add(rel);
          out.push({ path: rel, size: dir ? 0 : st.size, modified: st.mtime.toISOString().slice(0, 10), kind: dir ? 'folder' : kindOf(path.extname(e.name)) });
          if (dir && d.depth < maxDepth) q.push({ abs: full, rel, depth: d.depth + 1 });
        }
      }
    };
    for (const r of this.roots) walk(r, r.abs, r.name, 2, FIRST_LIST);
    for (const f of this.focus) { try { const p = this.resolve(f, { allowRoot: true }); if (fs.statSync(p.abs).isDirectory()) walk(p.root, p.abs, p.rel, 10, MAX_LIST); } catch (e) { /* gone */ } }
    return { listing: out, more };
  }
  readText(abs) {   // the text of one file, or { why } when it cannot be read
    const ext = path.extname(abs).toLowerCase(); let st; try { st = fs.statSync(abs); } catch (e) { return { why: 'There is no such file.' }; }
    if (!st.isFile()) return { why: 'That is a folder, not a file.' };
    if (ext === '.pdf') {
      if (st.size > 30 * 1024 * 1024) return { why: 'That PDF is too big to read (over 30 MB).' };
      let t = ''; try { t = pdfText(fs.readFileSync(abs), MAX_OPEN_ONE); } catch (e) { t = ''; }
      return t.replace(/\s/g, '').length < 20 ? { why: 'No readable text was found in that PDF (it may be a scan or a picture).' } : { text: t };
    }
    if (!TEXT_EXT.has(ext)) return { why: 'Only text, CSV, JSON, HTML and PDF files can be read (not ' + (ext || 'this kind of file') + ').' };
    if (st.size > 20 * 1024 * 1024) return { why: 'That file is too big to read.' };
    const buf = fs.readFileSync(abs); if (buf.subarray(0, 1024).includes(0)) return { why: 'That file is not plain text.' };
    return { text: buf.toString('utf8').replace(/^\uFEFF/, '').slice(0, MAX_OPEN_ONE) };
  }
  openNow() {
    const o = {}; let total = 0; const keep = [];
    for (const [k, v] of [...this.open.entries()].reverse()) { if (total + v.length > MAX_OPEN_TOTAL) continue; total += v.length; keep.push(k); }
    for (const k of [...this.open.keys()]) if (!keep.includes(k)) this.open.delete(k);
    for (const k of keep.reverse()) o[k] = this.open.get(k);
    return o;
  }

  async run() {
    try {
      this.check();
      for (let step = 1; step <= this.maxSteps; step++) {
        this.check();
        const { listing, more } = this.buildListing();
        const body = { task: this.task, history: this.history.slice(-30), roots: this.roots.map(r => ({ name: r.name, path: r.name })), listing, more, open: this.openNow(), lastResult: this.lastResult };
        const id = await this.net.step(body, this.abort.signal);
        const action = await this.poll(id); this.check();
        const end = await this.doAction(action, step);
        if (end) { this.finished = true; return; }
      }
      this.finished = true;
      this.emit({ type: 'error', say: 'I stopped after ' + this.maxSteps + ' steps without finishing. You can ask me to carry on.', changes: this.changes() });
    } catch (e) {
      this.finished = true;
      if (e instanceof Stopped || this.stopped) this.emit({ type: 'stopped', changes: this.changes() });
      else this.emit({ type: 'error', say: e && e.message ? e.message : 'Something went wrong.', changes: this.changes() });
    }
  }
  async poll(id) {
    const t0 = Date.now(); let bad = 0;
    while (Date.now() - t0 < POLL_MAX_MS) {
      this.check();
      let r;
      try { r = await this.net.read(id, this.abort.signal); bad = 0; }
      catch (e) { if (this.stopped) throw new Stopped(); if (e && e.fatal) throw e; if (++bad >= 4) throw new Error('Lost the connection to TrivediAI. Check the internet and try again.'); r = null; }
      if (r && r.error) throw new Error(String(r.error));
      if (r && r.done) { if (!r.action || typeof r.action !== 'object') throw new Error('The AI sent an answer the app could not read.'); return r.action; }
      await this.sleep(POLL_MS);
    }
    throw new Error('The AI took too long to answer (over 10 minutes).');
  }
  note(a, result) {
    this.lastResult = clip(result, 2000);
    this.history.push({ do: a.do, path: a.path, from: a.from, to: a.to, say: clip(a.say, 200), result: clip(result, 300) }); if (this.history.length > 30) this.history.shift();
  }
  changes() { return this.undoLog.length; }

  async doAction(a, step) {
    const kind = String(a.do || ''), say = String(a.say || 'Working');
    if (kind === 'done') { this.emit({ type: 'done', answer: String(a.answer || a.say || 'Finished.'), step, changes: this.changes(), deleted: this.deleted }); return true; }
    if (kind === 'ask_user') {
      this.emit({ type: 'ask', say: String(a.answer || a.say || 'I need your help with this step.'), step });
      const r = await this.wait(); this.check();
      if (r.done) { this.emit({ type: 'done', answer: 'Stopped here, as you asked.', step, changes: this.changes(), deleted: this.deleted }); return true; }
      this.note(a, String(r.text || '') || 'The person pressed Continue'); return false;
    }
    if (!['list', 'read', 'mkdir', 'move', 'copy', 'rename', 'write', 'delete', 'plan'].includes(kind)) { this.note(a, 'Unknown action'); return false; }
    try {
      if (kind === 'list') return this.doList(a, say, step);
      if (kind === 'read') return this.doRead(a, say, step);
      if (kind === 'mkdir') return this.doMkdir(a, say, step);
      if (kind === 'copy') return this.doCopy(a, say, step);
      if (kind === 'write') return this.doWrite(a, say, step);
      if (kind === 'plan') return await this.doPlan(a, say, step);
      return await this.doSingle(kind, a, say, step);
    } catch (e) {
      if (e instanceof Stopped) throw e;
      this.note(a, 'That did not work: ' + (e && e.message ? e.message : 'unknown problem')); return false;
    }
  }
  stepEvent(say, step) { this.emit({ type: 'step', say, step }); }

  ensureDir(abs) {   // make a folder and the missing folders above it (inside a chosen folder), remembering what was made so it can be undone
    if (!this.within(abs)) throw new Error('That is outside the chosen folders.');
    if (exists(abs)) { if (!fs.statSync(abs).isDirectory()) throw new Error(this.show(abs) + ' is a file, not a folder.'); return false; }
    this.ensureDir(path.dirname(abs)); fs.mkdirSync(abs); this.undoLog.push({ t: 'mkdir', to: abs }); return true;
  }
  doList(a, say, step) {
    const p = this.resolve(a.path, { allowRoot: true });
    if (!fs.existsSync(p.abs) || !fs.statSync(p.abs).isDirectory()) throw new Error(p.rel + ' is not a folder.');
    if (this.focus.size >= 5) this.focus.delete(this.focus.values().next().value);
    this.focus.add(p.rel); this.stepEvent(say, step); this.note(a, 'The whole of ' + p.rel + ' is shown in the listing from now on'); return false;
  }
  doRead(a, say, step) {
    const p = this.resolve(a.path); const r = this.readText(p.abs);
    if (r.why) throw new Error(r.why);
    this.open.delete(p.rel); this.open.set(p.rel, r.text); this.stepEvent(say, step); this.note(a, 'Opened ' + p.rel + ' (' + r.text.length + ' letters); it is shown under OPEN FILES'); return false;
  }
  doMkdir(a, say, step) {
    const p = this.resolve(a.path); const made = this.ensureDir(p.abs);
    this.stepEvent(say, step); this.note(a, made ? 'Made the folder ' + p.rel : p.rel + ' was already there'); return false;
  }
  doWrite(a, say, step) {
    const p = this.resolve(a.path), ext = path.extname(p.abs).toLowerCase();
    if (!WRITE_EXT.has(ext)) throw new Error('Only new text files can be written (' + [...WRITE_EXT].join(' ') + ').');
    let content = typeof a.content === 'string' ? a.content : '';
    if (content.length > MAX_WRITE) throw new Error('That file is too big (over 1 MB).');
    if (ext === '.csv' && /[^\x00-\x7f]/.test(content)) content = '\uFEFF' + content;   // so Excel shows accents and other letters right
    this.ensureDir(path.dirname(p.abs));
    const dest = uniqueName(p.abs); fs.writeFileSync(dest, content, { encoding: 'utf8', flag: 'wx' });
    this.undoLog.push({ t: 'write', to: dest }); this.stepEvent(say, step); this.note(a, 'Wrote ' + this.show(dest) + (dest !== p.abs ? ' (the name was taken, so it got a new one)' : '')); return false;
  }
  // where a move / copy ends up: "to" is a full new path, or an existing folder (then the name is kept)
  target(from, toRaw) {
    const t = this.resolve(toRaw, { allowRoot: true }); let dest = t.abs;
    const asFolder = t.isRoot || /[\\/]\s*$/.test(String(toRaw)) || (exists(dest) && fs.statSync(dest).isDirectory());
    if (asFolder) dest = path.join(dest, path.basename(from.abs));
    if (!this.within(dest)) throw new Error('That is outside the chosen folders.');
    if (fs.existsSync(from.abs) && fs.statSync(from.abs).isDirectory() && inside(from.abs, dest)) throw new Error('A folder cannot be put inside itself.');
    return dest;
  }
  moveOne(fromRaw, toRaw) {
    const f = this.resolve(fromRaw); if (!exists(f.abs)) throw new Error('There is no ' + f.rel + '.');
    const dest0 = this.target(f, toRaw);
    if (path.resolve(dest0) === path.resolve(f.abs)) return { rel: f.rel, same: true };
    this.ensureDir(path.dirname(dest0)); const dest = uniqueName(dest0);
    moveSync(f.abs, dest); this.undoLog.push({ t: 'move', from: f.abs, to: dest }); return { rel: this.show(dest), from: f.rel };
  }
  copyOne(fromRaw, toRaw) {
    const f = this.resolve(fromRaw); if (!exists(f.abs)) throw new Error('There is no ' + f.rel + '.');
    const dest0 = this.target(f, toRaw); this.ensureDir(path.dirname(dest0)); const dest = uniqueName(dest0);
    fs.cpSync(f.abs, dest, { recursive: true, errorOnExist: true, force: false }); this.undoLog.push({ t: 'copy', to: dest }); return { rel: this.show(dest) };
  }
  renameOne(pathRaw, name) {
    const f = this.resolve(pathRaw); if (!exists(f.abs)) throw new Error('There is no ' + f.rel + '.');
    const n = String(name || '').trim();
    if (!n || n.length > 200 || /[\\/:<>"|?*\x00-\x1f]/.test(n) || /[. ]$/.test(n) || n === '.' || n === '..') throw new Error('That is not a good file name (no slashes or : < > " | ? *, and it may not end with a dot or space).');
    const dest0 = path.join(path.dirname(f.abs), n);
    if (dest0 === f.abs) return { rel: f.rel, same: true };
    const dest = uniqueName(dest0); fs.renameSync(f.abs, dest); this.undoLog.push({ t: 'move', from: f.abs, to: dest }); return { rel: this.show(dest), from: f.rel };
  }
  async trashOne(pathRaw) {
    const f = this.resolve(pathRaw); if (!exists(f.abs)) throw new Error('There is no ' + f.rel + '.');
    await this.trash(f.abs); this.deleted++; return { rel: f.rel };
  }
  copyAction(a, say, step) { const r = this.copyOne(a.from, a.to); this.stepEvent(say, step); this.note(a, 'Copied to ' + r.rel); return false; }
  doCopy(a, say, step) { return this.copyAction(a, say, step); }

  // one move, rename or delete: asks first
  async doSingle(kind, a, say, step) {
    if (this.singles >= SINGLE_LIMIT) { this.note(a, 'That did not work: ' + SINGLE_LIMIT + ' files were already changed one by one. Do the rest as ONE "plan" with all the steps.'); return false; }
    const label = kind === 'move' ? this.resolve(a.from).rel + '  →  ' + this.resolve(a.to, { allowRoot: true }).rel : kind === 'rename' ? this.resolve(a.path).rel + '  →  ' + String(a.name) : this.resolve(a.path).rel;
    if (kind === 'delete' && !exists(this.resolve(a.path).abs)) throw new Error('There is no ' + this.resolve(a.path).rel + '.');
    this.emit({ type: 'confirm', kind, say, label, step });
    const r = await this.wait(); this.check();
    if (!r.yes) { this.note(a, 'The person said no'); return false; }
    this.singles++;
    if (kind === 'move') { const x = this.moveOne(a.from, a.to); this.note(a, x.same ? 'It was already there' : 'Moved to ' + x.rel); }
    else if (kind === 'rename') { const x = this.renameOne(a.path, a.name); this.note(a, x.same ? 'It already has that name' : 'Renamed to ' + x.rel); }
    else { const x = await this.trashOne(a.path); this.note(a, 'Moved ' + x.rel + ' to the Recycle Bin'); }
    this.stepEvent(say, step); return false;
  }

  // a plan: many steps, one Yes
  describe(s) {
    const q = x => this.resolve(x, { allowRoot: true }).rel;
    if (s.do === 'move') return 'Move ' + q(s.from) + '  →  ' + q(s.to);
    if (s.do === 'copy') return 'Copy ' + q(s.from) + '  →  ' + q(s.to);
    if (s.do === 'rename') return 'Rename ' + q(s.path) + '  →  ' + String(s.name);
    if (s.do === 'delete') return 'Delete ' + q(s.path) + ' (goes to the Recycle Bin)';
    return 'Make the folder ' + q(s.path);
  }
  async doPlan(a, say, step) {
    const steps = Array.isArray(a.steps) ? a.steps.filter(s => s && typeof s === 'object') : [];
    if (!steps.length) throw new Error('The plan has no steps.');
    if (steps.length > MAX_PLAN) throw new Error('The plan is too long (over ' + MAX_PLAN + ' steps). Make two smaller plans.');
    const lines = []; const count = { move: 0, copy: 0, rename: 0, delete: 0, mkdir: 0 };
    for (const s of steps) {
      if (!Object.prototype.hasOwnProperty.call(count, s.do)) throw new Error('A plan step must be move, copy, rename, delete or mkdir.');
      lines.push(this.describe(s)); count[s.do]++;   // refuses a step outside the chosen folders before anything is shown
    }
    const f = (n, w, w2) => n + ' ' + (n === 1 ? w : w2 || w + 's');
    const parts = [];
    if (count.move) parts.push('move ' + f(count.move, 'file'));
    if (count.copy) parts.push('copy ' + f(count.copy, 'file'));
    if (count.rename) parts.push('rename ' + f(count.rename, 'file'));
    if (count.delete) parts.push('delete ' + f(count.delete, 'file') + ' (to the Recycle Bin)');
    if (count.mkdir) parts.push('make ' + f(count.mkdir, 'folder'));
    const title = parts.join(', ');
    this.emit({ type: 'confirm', kind: 'plan', say, label: title, title, lines, count: steps.length, step });
    const r = await this.wait(); this.check();
    if (!r.yes) { this.note(a, 'The person said no to the plan'); return false; }
    let ok = 0; const bad = [];
    for (const s of steps) {
      this.check();
      try {
        if (s.do === 'move') this.moveOne(s.from, s.to);
        else if (s.do === 'copy') this.copyOne(s.from, s.to);
        else if (s.do === 'rename') this.renameOne(s.path, s.name);
        else if (s.do === 'delete') await this.trashOne(s.path);
        else this.ensureDir(this.resolve(s.path).abs);
        ok++;
      } catch (e) { if (bad.length < 8) bad.push(this.describe(s) + ': ' + (e && e.message ? e.message : 'failed')); }
    }
    this.stepEvent(say, step);
    const failed = steps.length - ok;
    this.note(a, 'Plan done: ' + ok + ' of ' + steps.length + ' steps worked.' + (failed ? ' These did not work: ' + bad.join(' | ') : '')); return false;
  }

  // "Put everything back": undo what this task moved, renamed, copied, wrote or made (deleted files are in the Recycle Bin)
  undo() {
    const log = this.undoLog.splice(0).reverse(); let restored = 0; const skipped = [];
    for (const u of log) {
      try {
        if (u.t === 'move') {
          if (!this.within(u.from) || !this.within(u.to)) { skipped.push(this.show(u.to)); continue; }
          if (!exists(u.to)) { skipped.push(this.show(u.to) + ' is not there any more'); continue; }
          fs.mkdirSync(path.dirname(u.from), { recursive: true }); moveSync(u.to, uniqueName(u.from)); restored++;
        } else if (u.t === 'copy' || u.t === 'write') {
          if (!this.within(u.to)) continue;
          if (exists(u.to)) { fs.rmSync(u.to, { recursive: true, force: true }); restored++; }
        } else if (u.t === 'mkdir') { if (this.within(u.to) && exists(u.to)) fs.rmdirSync(u.to); }
      } catch (e) { skipped.push(this.show(u.to || u.from) + ': ' + (e && e.message ? e.message : 'failed')); }
    }
    return { restored, skipped: skipped.slice(0, 10), deleted: this.deleted };
  }
}
module.exports = { Files, rootProblem, uniqueName, kindOf, MAX_STEPS, SINGLE_LIMIT };
