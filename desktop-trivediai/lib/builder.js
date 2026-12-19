'use strict';
const fs = require('fs');
const path = require('path');
const { safeProjectPath, safeLocalUrl } = require('./safety');
const { runCommand, detectTools, TAIL } = require('./runner');

const MAX_CHECKS = 2;   // how many times the AI looks at the page it built (Dec 19 2026)
const MAX_STEPS = 60, POLL_MS = 1000, POLL_MAX_MS = 10 * 60 * 1000;
const MAX_FILE = 200 * 1024, OPEN_TOTAL = 300000, MAX_LIST = 600, MAX_WRITE = 1024 * 1024, RUN_MS = 10 * 60 * 1000;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.cache', '.parcel-cache', 'coverage', '__pycache__', '.venv', 'venv', 'target', '.gradle']);
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.svgz', '.pdf', '.zip', '.gz', '.tar', '.7z', '.rar', '.mp3', '.mp4', '.mov', '.avi', '.wav', '.ogg', '.woff', '.woff2', '.ttf', '.otf', '.eot', '.exe', '.dll', '.so', '.bin', '.db', '.sqlite', '.class', '.jar', '.pyc', '.psd', '.docx', '.xlsx', '.pptx']);
const KEY_FILES = ['index.html', 'package.json', 'README.md', 'main.js', 'index.js', 'app.js', 'server.js', 'main.py', 'app.py', 'src/main.js', 'src/index.js', 'src/main.jsx', 'src/index.jsx', 'src/main.ts', 'src/main.tsx', 'src/index.tsx', 'src/App.jsx', 'src/App.tsx', 'src/App.js', 'src/app.js', 'style.css', 'styles.css'];
const sleepReal = ms => new Promise(r => setTimeout(r, ms));
class Stopped extends Error {}
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);

// The Code loop: send the project to the server -> do what it says in the project folder -> repeat.
// Everything it touches is inside `root` (one folder per chat). Running a command or deleting always asks first.
// net: { step(body, signal) -> id, read(id, signal) -> {done, action, error} }
// opts.run(cmd, cwd) -> handle {done, kill}   opts.detect() -> tools   opts.preview({file}|{url}) -> void
class Builder {
  constructor({ task, taskId, root, net, emit, maxSteps, sleep, run, detect, preview, approved, backgroundMs, capture }) {
    this.task = task; this.taskId = taskId; this.root = path.resolve(root); this.net = net; this.emit = ev => emit(Object.assign({ taskId }, ev));
    this.maxSteps = maxSteps || MAX_STEPS; this.sleep = sleep || sleepReal; this.runFn = run || ((c, d) => runCommand(c, d, { timeoutMs: RUN_MS, backgroundMs })); this.detect = detect || detectTools; this.previewFn = preview || (() => {});
    this.approved = approved || new Set();   // commands the person said "don't ask again" for in this project
    this.history = []; this.stopped = false; this.finished = false; this.waiter = null; this.abort = new AbortController();
    this.reads = new Set(); this.lastRun = null; this.current = null; this.server = null; this.previewed = false;
    this.capture = capture || null;   // async () -> [{view, at, shot}]: pictures of the page in the browser pane (Dec 19 2026: the AI looks at what it built)
    this.checkRounds = 0; this.dirty = false; this.pendingShots = null; this.captureBroken = false;
  }
  get name() { return path.basename(this.root); }
  stop() {
    if (this.finished) return; this.stopped = true; try { this.abort.abort(); } catch (e) { /* ok */ }
    this.killRunning(true);
    if (this.waiter) { const w = this.waiter; this.waiter = null; w({ stopped: true }); }
  }
  reply(r) { if (this.waiter) { const w = this.waiter; this.waiter = null; w(r || {}); } }
  wait() { return new Promise(res => { this.waiter = res; }); }
  check() { if (this.stopped) throw new Stopped(); }
  killRunning(withServer) { if (this.current) { try { this.current.kill(); } catch (e) { /* gone */ } this.current = null; } if (withServer) this.stopServer(); }
  stopServer() { if (this.server) { try { this.server.kill(); } catch (e) { /* gone */ } this.server = null; } }

  // ----- what the server is shown -----
  listFiles() {
    const out = [];
    const walk = (dir, rel) => {
      let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      ents.sort((a, b) => a.name.localeCompare(b.name));
      for (const e of ents) {
        if (out.length >= MAX_LIST) return;
        const r = rel ? rel + '/' + e.name : e.name, full = path.join(dir, e.name);
        if (e.isSymbolicLink()) continue;
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(full, r); continue; }
        if (!e.isFile() || BINARY_EXT.has(path.extname(e.name).toLowerCase())) continue;
        let st; try { st = fs.statSync(full); } catch (x) { continue; }
        if (st.size > MAX_FILE) continue;
        out.push({ path: r, size: st.size });
      }
    };
    walk(this.root, ''); return out;
  }
  readText(rel) {   // the text of one project file, or null if it is too big / binary / missing
    let p; try { p = safeProjectPath(this.root, rel); } catch (e) { return null; }
    try {
      const st = fs.statSync(p.abs); if (!st.isFile() || st.size > MAX_FILE || BINARY_EXT.has(path.extname(p.abs).toLowerCase())) return null;
      const buf = fs.readFileSync(p.abs); if (buf.subarray(0, 1024).includes(0)) return null;
      return buf.toString('utf8');
    } catch (e) { return null; }
  }
  openFiles(files) {
    const have = new Set(files.map(f => f.path)), want = [...this.reads].filter(x => have.has(x)), key = KEY_FILES.filter(k => have.has(k) && !want.includes(k));
    const open = {}; let total = 0;
    for (const rel of want.concat(key)) {
      const t = this.readText(rel); if (t == null) continue;
      if (total + t.length > OPEN_TOTAL) { if (want.includes(rel)) continue; break; }
      open[rel] = t; total += t.length;
    }
    this.reads = new Set(); return open;
  }

  async run() {
    try {
      fs.mkdirSync(this.root, { recursive: true });
      const tools = await this.detect(); this.check();
      for (let step = 1; step <= this.maxSteps; step++) {
        this.check();
        const files = this.listFiles();
        const body = { task: this.task, history: this.history.slice(-30), project: { name: this.name, files, open: this.openFiles(files) }, lastRun: this.lastRun, tools };
        if (this.pendingShots && this.pendingShots.length) { body.shots = this.pendingShots; body.check = { round: this.checkRounds }; }
        this.pendingShots = null;
        const id = await this.net.step(body, this.abort.signal);
        const action = await this.poll(id); this.check();
        const end = await this.doAction(action, step);
        if (end) { this.finished = true; return; }
      }
      this.finished = true; this.stopServer();
      this.emit({ type: 'error', say: 'I stopped after ' + this.maxSteps + ' steps without finishing. You can ask me to carry on.', files: this.listFiles().map(f => f.path) });
    } catch (e) {
      this.finished = true; this.killRunning(true);
      if (e instanceof Stopped || this.stopped) this.emit({ type: 'stopped' });
      else this.emit({ type: 'error', say: e && e.message ? e.message : 'Something went wrong.' });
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
  note(a, result) { this.history.push({ do: a.do, path: a.path, cmd: a.cmd, say: clip(a.say, 200), result: clip(result, 300) }); if (this.history.length > 30) this.history.shift(); }
  fileNames() { return this.listFiles().map(f => f.path); }

  async doAction(a, step) {
    const kind = String(a.do || ''), say = String(a.say || defaultSay(kind, a));
    if (kind === 'done' && await this.checkBeforeDone(a, say, step)) return false;
    if (kind === 'done') { if (!(this.previewed && this.server)) this.stopServer(); this.emit({ type: 'done', answer: String(a.answer || a.say || 'Finished.'), step, files: this.fileNames() }); return true; }
    if (kind === 'ask_user') {
      this.emit({ type: 'ask', say: String(a.answer || a.say || 'I need your help with this step.'), step });
      const r = await this.wait(); this.check();
      if (r.done) { this.stopServer(); this.emit({ type: 'done', answer: 'Stopped here, as you asked.', step, files: this.fileNames() }); return true; }
      this.note(a, String(r.text || '') || 'The person pressed Continue'); return false;
    }
    if (!['write', 'edit', 'read', 'delete', 'run', 'preview'].includes(kind)) { this.note(a, 'Unknown action'); return false; }
    try {
      if (kind === 'write') return this.doWrite(a, say, step);
      if (kind === 'edit') return this.doEdit(a, say, step);
      if (kind === 'read') return this.doRead(a, say, step);
      if (kind === 'delete') return await this.doDelete(a, say, step);
      if (kind === 'run') return await this.doRun(a, say, step);
      return await this.doPreview(a, say, step);
    } catch (e) {
      if (e instanceof Stopped) throw e;
      this.note(a, 'That did not work: ' + (e && e.message ? e.message : 'unknown problem')); return false;
    }
  }
  stepEvent(say, step) { this.emit({ type: 'step', say, step, files: this.fileNames() }); }
  doWrite(a, say, step) {
    const p = safeProjectPath(this.root, a.path, { write: true });
    const content = typeof a.content === 'string' ? a.content : '';
    if (content.length > MAX_WRITE) throw new Error('That file is too big (over 1 MB). Split it into smaller files.');
    fs.mkdirSync(path.dirname(p.abs), { recursive: true });
    if (fs.existsSync(p.abs) && fs.statSync(p.abs).isDirectory()) throw new Error(p.rel + ' is a folder.');
    fs.writeFileSync(p.abs, content, 'utf8');
    this.stepEvent(say, step); this.dirty = true; this.note(a, 'Wrote ' + p.rel + ' (' + Buffer.byteLength(content) + ' bytes)'); return false;
  }
  doEdit(a, say, step) {
    const p = safeProjectPath(this.root, a.path, { write: true });
    let text; try { text = fs.readFileSync(p.abs, 'utf8'); } catch (e) { throw new Error('There is no file ' + p.rel + ' to edit. Use write to create it.'); }
    const find = typeof a.find === 'string' ? a.find : '';
    if (!find) throw new Error('"find" was empty.');
    const first = text.indexOf(find); if (first < 0) throw new Error('The text to replace was not found in ' + p.rel + '. Read the file and copy the text exactly.');
    if (text.indexOf(find, first + find.length) >= 0) throw new Error('That text appears more than once in ' + p.rel + '. Include more around it so it is unique.');
    const repl = typeof a.replace === 'string' ? a.replace : '';
    fs.writeFileSync(p.abs, text.slice(0, first) + repl + text.slice(first + find.length), 'utf8');
    this.dirty = true; this.stepEvent(say, step); this.note(a, 'Edited ' + p.rel); return false;
  }
  doRead(a, say, step) {
    const p = safeProjectPath(this.root, a.path);
    if (!fs.existsSync(p.abs)) throw new Error('There is no file ' + p.rel + '.');
    if (this.readText(p.rel) == null) throw new Error(p.rel + ' is too big or is not a text file, so it cannot be read.');
    this.reads.add(p.rel); this.stepEvent(say, step); this.note(a, 'Will be shown in project.open next step'); return false;
  }
  async doDelete(a, say, step) {
    const p = safeProjectPath(this.root, a.path);
    if (!fs.existsSync(p.abs)) throw new Error('There is no ' + p.rel + '.');
    this.emit({ type: 'confirm', kind: 'delete', say, label: p.rel, step });
    const r = await this.wait(); this.check();
    if (!r.yes) { this.note(a, 'The person said no'); return false; }
    fs.rmSync(p.abs, { recursive: true, force: true });
    this.stepEvent(say, step); this.note(a, 'Deleted ' + p.rel); return false;
  }
  async doRun(a, say, step) {
    const cmd = String(a.cmd || '').trim();
    if (!cmd) throw new Error('No command was given.');
    if (cmd.length > 2000) throw new Error('That command is too long.');
    if (!this.approved.has(cmd)) {
      this.emit({ type: 'confirm', kind: 'run', say, cmd, label: cmd, remember: true, step });
      const r = await this.wait(); this.check();
      if (!r.yes) { this.note(a, 'The person said no'); return false; }
      if (r.always) this.approved.add(cmd);
    }
    this.stopServer();   // a new run replaces an earlier background server
    this.stepEvent(say, step);
    const h = this.current = this.runFn(cmd, this.root);
    const res = await h.done; this.current = null; this.check();
    if (res.background) { this.server = h; }
    const out = String(res.out || '').slice(-TAIL);
    this.lastRun = { cmd, exit: res.exit, out: res.background ? out + '\n[It is still running in the background (a server). The app keeps it running.]' : out };
    this.note(a, res.background ? 'Still running in the background' : 'Exit code ' + res.exit + (out ? ': ' + out.slice(-200) : ''));
    return false;
  }
  async doPreview(a, say, step) {
    if (a.url) {
      const u = safeLocalUrl(a.url); if (!u) throw new Error('Only pages on this PC (localhost) can be previewed.');
      this.previewFn({ url: u }); this.previewed = true; this.stepEvent(say, step); this.note(a, 'Showing ' + u + ' in the browser on the right'); return false;
    }
    const p = safeProjectPath(this.root, a.path);
    if (!/\.html?$/i.test(p.rel)) throw new Error('Only .html files can be previewed.');
    if (!fs.existsSync(p.abs)) throw new Error('There is no file ' + p.rel + '.');
    await this.show({ file: p.abs }); this.previewed = true; this.stepEvent(say, step);
    const seen = await this.lookAtPage(step);
    this.note(a, 'Showing ' + p.rel + ' in the browser on the right' + (seen === 'sent' ? '. Pictures of the page are being checked (see PAGE CHECK next step).' : seen === 'enough' ? '. The page was already checked twice: finish up.' : ''));
    return false;
  }
  async show(p) { try { const r = this.previewFn(p); if (r && typeof r.then === 'function') await r; } catch (e) { /* the page did not load: the pictures will show it */ } }
  // Takes pictures of the page in the pane for the next step (at most 2 check rounds). Anything that goes wrong: carry on as before.
  async lookAtPage(step) {
    if (!this.capture || this.captureBroken) return 'no';
    if (this.checkRounds >= MAX_CHECKS) return 'enough';
    this.emit({ type: 'step', say: 'Looking at how the page looks on a computer and on a phone', step, files: this.fileNames() });
    let shots = null;
    try { shots = await this.capture(); } catch (e) { shots = null; }
    this.check();
    if (!Array.isArray(shots) || !shots.length) { this.captureBroken = true; return 'no'; }
    this.checkRounds++; this.dirty = false; this.pendingShots = shots; return 'sent';
  }
  // "done" for a website that was changed since the last look: look first (preview + pictures), then let the AI fix what shows
  async checkBeforeDone(a, say, step) {
    if (!this.capture || this.captureBroken || this.checkRounds >= MAX_CHECKS || !this.dirty) return false;
    const html = this.listFiles().map(f => f.path).filter(f => /\.html?$/i.test(f)); if (!html.length) return false;
    const page = html.includes('index.html') ? 'index.html' : html[0];
    await this.show({ file: safeProjectPath(this.root, page).abs }); this.previewed = true;
    const seen = await this.lookAtPage(step);
    if (seen !== 'sent') return false;
    this.note(a, 'Held back: the page had not been checked yet, so ' + page + ' was shown and checked. See PAGE CHECK, fix what it lists, then say done.'); return true;
  }
}
function defaultSay(kind, a) {
  return kind === 'write' ? 'Write ' + (a.path || 'a file') : kind === 'edit' ? 'Change ' + (a.path || 'a file') : kind === 'read' ? 'Look at ' + (a.path || 'a file')
    : kind === 'delete' ? 'Delete ' + (a.path || 'a file') : kind === 'run' ? 'Run a command' : kind === 'preview' ? 'Show the result' : 'Working';
}
module.exports = { Builder, MAX_STEPS, SKIP_DIRS };
