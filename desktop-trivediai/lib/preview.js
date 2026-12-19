'use strict';
// Pages the chat writes ("live page", Dec 19 2026): shown in the browser pane on the right as the raw page, so its scripts, forms and
// saved data (localStorage) work. The pane has its own session (paneSes): it never holds the TrivediAI sign-in.
const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');

const MAX_HTML = 3000000;
const FILE = 'preview.html';

// "Subway calculator.html" -> "Subway calculator" (what the toolbar shows after "Preview:")
function cleanName(name) {
  const n = String(name || '').replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ').replace(/\.(html?)\s*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return n || 'Web page';
}
function downloadName(name) { return cleanName(name) + '.html'; }

// Writes the page for the pane; returns { file, url } or null when the page is not acceptable.
function writePreview(dir, html) {
  if (typeof html !== 'string' || !html.trim() || html.length > MAX_HTML) return null;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, FILE);
  fs.writeFileSync(file, html, 'utf8');
  return { file, url: pathToFileURL(file).href };
}
// Is this address the preview page (so the toolbar shows "Preview: name")?
function isPreviewUrl(url, dir) {
  try { const u = new URL(String(url)); if (u.protocol !== 'file:') return false; return path.resolve(fileURLToPath(u)) === path.resolve(dir, FILE); } catch (e) { return false; }
}
module.exports = { cleanName, downloadName, writePreview, isPreviewUrl, MAX_HTML, FILE };
