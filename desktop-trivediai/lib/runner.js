'use strict';
// Runs one command in the project folder (Code mode). Nothing here decides WHETHER to run: builder.js asks the person first.
const { spawn, execFile } = require('child_process');
const TAIL = 8000;
const isWin = process.platform === 'win32';
// A Mac app started from the Dock does not know where Homebrew and friends keep node, npm and python: add the usual places.
if (process.platform === 'darwin') process.env.PATH = [...new Set([...String(process.env.PATH || '').split(':'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'])].filter(Boolean).join(':');

function killTree(child) {
  if (!child || child.killed || child.exitCode !== null) return;
  try {
    if (isWin) execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {});
    else process.kill(-child.pid, 'SIGKILL');
  } catch (e) { try { child.kill('SIGKILL'); } catch (e2) { /* gone */ } }
}

// Starts cmd. Returns { done: Promise<{exit, out, background, timedOut}>, kill() }.
// If it is still running after backgroundMs it is a server: it keeps running and we hand back the output so far.
function runCommand(cmd, cwd, opts) {
  opts = opts || {};
  const timeoutMs = opts.timeoutMs || 10 * 60 * 1000, backgroundMs = opts.backgroundMs == null ? 15000 : opts.backgroundMs;
  let out = ''; const add = d => { out += d.toString('utf8'); if (out.length > TAIL * 4) out = out.slice(-TAIL * 2); };
  const tail = () => out.length > TAIL ? '...' + out.slice(-TAIL) : out;
  const child = isWin
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"' + cmd + '"'], { cwd, windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn('/bin/sh', ['-c', cmd], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', add); child.stderr.on('data', add);
  let finished = false, background = false, timedOut = false, bgTimer = null, toTimer = null;
  const handle = { kill() { clearTimeout(bgTimer); clearTimeout(toTimer); killTree(child); }, get background() { return background; }, get running() { return !finished; } };
  handle.done = new Promise(resolve => {
    const end = (exit) => { if (finished) return; finished = true; clearTimeout(bgTimer); clearTimeout(toTimer); if (!background) resolve({ exit, out: tail(), background: false, timedOut }); };
    child.on('error', e => { out += '\n' + (e && e.message ? e.message : 'The command could not start.'); end(-1); });
    child.on('close', code => end(code == null ? -1 : code));
    bgTimer = setTimeout(() => { if (!finished) { background = true; clearTimeout(toTimer); resolve({ exit: null, out: tail(), background: true, timedOut: false }); } }, backgroundMs);
    toTimer = setTimeout(() => { if (!finished) { timedOut = true; out += '\n[Stopped: it ran for more than ' + Math.round(timeoutMs / 60000) + ' minutes.]'; killTree(child); } }, timeoutMs);
  });
  return handle;
}

// Quick, hidden version checks. Returns { node, npm, python, git } with a version string or null.
function ver(file, args) {
  return new Promise(res => { try { execFile(file, args, { windowsHide: true, timeout: 6000, shell: isWin }, (err, so, se) => { const t = String(so || se || '').trim().split(/\r?\n/)[0]; res(!err && t ? t.replace(/^(Python|git version)\s+/i, '').replace(/^v/, '') : null); }); } catch (e) { res(null); } });
}
async function detectTools() {
  const [node, npm, py1, git] = await Promise.all([ver('node', ['--version']), ver('npm', ['--version']), ver('python', ['--version']), ver('git', ['--version'])]);
  const python = py1 || await ver(isWin ? 'py' : 'python3', ['--version']);
  return { node, npm, python, git };
}
module.exports = { runCommand, detectTools, killTree, TAIL };
