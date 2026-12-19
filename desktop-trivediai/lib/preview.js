'use strict';
// Pages the chat writes ("live page", Dec 19 2026): shown in the browser pane on the right as the raw page, so its scripts, forms and
// saved data (localStorage) work. The pane has its own session (paneSes): it never holds the TrivediAI sign-in.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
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

// ---- own storage per page (0.5.2) ----
// Each page name gets its own address (taipage://<slug>/), so the browser keeps its saved data (localStorage, cookies) apart.
// Same name -> same address -> data kept when the page is changed and reloaded. Different names never share.
const SCHEME = 'taipage';
// "Subway calculator" -> "subway-calculator-1a2b3c" (letters/digits/dashes only, safe as a web address; the short code keeps
// names that look alike, or are written in other alphabets, apart)
function slugFor(name) {
  const clean = cleanName(name).toLowerCase();
  const base = clean.normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'page';
  return base + '-' + crypto.createHash('sha256').update(clean).digest('hex').slice(0, 6);
}
function pageUrl(name) { return SCHEME + '://' + slugFor(name) + '/'; }
function originFor(name) { return SCHEME + '://' + slugFor(name); }
// Is this address the page now shown (so the toolbar shows "Preview: name")?
function isPageUrl(url, name) {
  try { const u = new URL(String(url)); return u.protocol === SCHEME + ':' && u.hostname === slugFor(name); } catch (e) { return false; }
}
// Keeps the pages the chat wrote (newest few) and answers requests for taipage:// addresses. Serves only a page that was set here,
// only its front page, only by GET: nothing from the disk.
function makePages(limit) {
  const max = limit || 20, pages = new Map();
  function set(name, html) {
    if (typeof html !== 'string' || !html.trim() || html.length > MAX_HTML) return null;
    const slug = slugFor(name); pages.delete(slug); pages.set(slug, html);
    while (pages.size > max) pages.delete(pages.keys().next().value);
    return pageUrl(name);
  }
  function respond(url, method) {
    let u; try { u = new URL(String(url)); } catch (e) { return { status: 400, body: 'Bad address' }; }
    if (u.protocol !== SCHEME + ':') return { status: 400, body: 'Bad address' };
    if ((method || 'GET').toUpperCase() !== 'GET') return { status: 405, body: 'Not allowed' };
    const html = pages.get(u.hostname);
    if (html === undefined || (u.pathname !== '/' && u.pathname !== '/index.html')) return { status: 404, body: 'Not found' };
    return { status: 200, body: html, html: true };
  }
  return { set, respond, get: name => pages.get(slugFor(name)), has: name => pages.has(slugFor(name)), clear: name => pages.delete(slugFor(name)) };
}
module.exports = { SCHEME, slugFor, pageUrl, originFor, isPageUrl, makePages, cleanName, downloadName, writePreview, isPreviewUrl, MAX_HTML, FILE };
