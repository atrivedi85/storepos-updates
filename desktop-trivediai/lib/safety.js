'use strict';
// Safety rules. These run inside the app, so they hold even if the AI on the server makes a mistake.

// Fields the AI must never type into (passwords, one-time codes, card and bank numbers).
const tok = x => '(?:^|[^a-z])(?:' + x + ')(?:$|[^a-z])';
const SENSITIVE_SOURCE = [
  tok('pass(?:word|code|phrase|wd)?|pw|otp|pin|cvv|cvc|cvn|ssn|2fa'),
  'one[ _-]?time', 'verification[ _-]?code', 'security[ _-]?code', 'authenticat\\w*[ _-]?code', 'sms[ _-]?code',
  'two[ _-]?factor', 'card[ _-]?(?:number|num|no)\\b', 'credit[ _-]?card', 'cc[ _-]?(?:num|number|csc|cvc|exp)',
  'account[ _-]?(?:number|num|no)\\b', 'routing', 'social[ _-]?security',
].join('|');
const SENSITIVE_RE = new RegExp(SENSITIVE_SOURCE, 'i');

// Clicks that need a Yes from the person first (the owner's list).
const RISKY_RE = /\b(save|submit|send|delete|remove|publish|buy|pay|purchase|order|confirm|apply|restart|reboot|reset|block|disable|uninstall|sign out|log out|install|upgrade|update|create|add)\b/i;   // whole words: "Address" or "Download" do not ask
// A field where Enter only searches (Enter anywhere else may save or send a form, so it asks first).
const SEARCH_RE = /search|query|filter|find|^q$/i;
function isSearchField(meta) { return !!meta && (String(meta.type || '').toLowerCase() === 'search' || [meta.name, meta.id, meta.label, meta.placeholder, meta.role].some(v => v && SEARCH_RE.test(String(v)))); }

function isSensitiveField(meta) {
  if (!meta) return false;
  if (String(meta.type || '').toLowerCase() === 'password') return true;
  return [meta.name, meta.id, meta.label, meta.placeholder, meta.autocomplete].some(v => v && SENSITIVE_RE.test(String(v)));
}
function isRiskyClick(meta) {
  if (!meta) return false;
  if (String(meta.type || '').toLowerCase() === 'submit') return true;
  return !!(meta.label && RISKY_RE.test(String(meta.label)));
}
// Only web addresses are allowed (no file:, javascript:, data:).
function safeUrl(u) {
  try { const x = new URL(String(u)); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : null; } catch (e) { return null; }
}

// ---------- Code mode: files the AI may touch (only inside the project folder) ----------
const nodePath = require('path'), nodeFs = require('fs');
const BLOCKED_EXT = new Set(['.exe', '.bat', '.cmd', '.ps1', '.vbs', '.scr', '.dll']);
const inside = (root, p) => { const r = nodePath.relative(root, p); return r === '' || (!!r && !r.startsWith('..') && !nodePath.isAbsolute(r)); };
// Returns { abs, rel } for a path that lives inside the project folder, or throws an Error with a plain message the AI is told.
// opts.write: also refuse program files (.exe .bat .cmd .ps1 .vbs .scr .dll).
function safeProjectPath(root, rel, opts) {
  opts = opts || {};
  if (typeof rel !== 'string' || !rel.trim()) throw new Error('No file path was given.');
  if (rel.length > 300 || rel.indexOf('\0') >= 0) throw new Error('That file path is not allowed.');
  const r = rel.replace(/\\/g, '/');
  if (r.startsWith('/') || /^[a-zA-Z]:/.test(r) || nodePath.isAbsolute(rel)) throw new Error('Use a path inside the project folder, like "src/app.js", not a full path.');
  if (r.includes(':')) throw new Error('That file path is not allowed (no ":" in names).');
  const parts = r.split('/').filter(x => x !== '' && x !== '.');
  if (!parts.length) throw new Error('No file path was given.');
  if (parts.some(x => x === '..')) throw new Error('A path may not go up out of the project folder ("..").');
  if (parts.some(x => /[. ]$/.test(x))) throw new Error('File names may not end with a dot or a space.');
  if (parts.some(x => /[<>"|?*]/.test(x))) throw new Error('That file name has letters Windows does not allow.');
  const abs = nodePath.resolve(root, ...parts);
  if (!inside(nodePath.resolve(root), abs) || abs === nodePath.resolve(root)) throw new Error('That path is outside the project folder.');
  if (opts.write && BLOCKED_EXT.has(nodePath.extname(abs).toLowerCase())) throw new Error('For safety the AI may not create program files (' + [...BLOCKED_EXT].join(' ') + ') on your PC. Use a different approach, for example a .js, .py or .html file.');
  // a link (symlink / junction) inside the project must not lead outside it: check the deepest part that exists
  let rootReal; try { rootReal = nodeFs.realpathSync(root); } catch (e) { rootReal = nodePath.resolve(root); }
  let probe = abs;
  for (;;) {
    try { const real = nodeFs.realpathSync(probe); if (!inside(rootReal, real)) throw new Error('That path leads outside the project folder.'); break; }
    catch (e) { if (e && e.code === 'ENOENT') { const up = nodePath.dirname(probe); if (up === probe) break; probe = up; continue; } throw e; }
  }
  return { abs, rel: parts.join('/') };
}
// A web page the AI may preview on this PC: only localhost / 127.0.0.1.
function safeLocalUrl(u) {
  try { const x = new URL(String(u)); return (x.protocol === 'http:' || x.protocol === 'https:') && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname) ? x.href : null; } catch (e) { return null; }
}
// A folder name made from the first thing the person asked for.
function safeProjectName(text) {
  let n = String(text || '').replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).replace(/[. ]+$/, '').trim();
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = 'My project';
  return n;
}
module.exports = { safeProjectPath, safeLocalUrl, safeProjectName, BLOCKED_EXT, inside, SENSITIVE_SOURCE, SENSITIVE_RE, RISKY_RE, isSensitiveField, isRiskyClick, isSearchField, safeUrl };
