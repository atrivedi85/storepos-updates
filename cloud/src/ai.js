// TrivediAI (trivedipos.com/ai): chat with an AI model that runs on the owner's own Mac (Dec 15 2026).
//
// The Mac is the one Studio already talks to (studio.js): it runs home/agent/trivedi_home.py, which calls OUT to this server, and
// Ollama, which runs the model. A question goes  page -> here -> the Mac -> Ollama;  the answer comes back in pieces that the
// page fetches every moment. Asking keeps nothing here (no table, no file, nothing in the log but "who asked, when").
// Saved chats (owner, Dec 16 2026: "make sure that chat keep the history in my account"): the page saves each chat to the person's
// own account (table tai_chat, one row per chat, keyed by login), so the history follows them to any computer or phone.
// Nobody else can list, read, change or delete another person's chats, not even the site owner through these routes.
//
// Who may use it: the site owner, and every login with the "TrivediAI" box ticked in People and logins (app switch "ai").
// Pictures, video and ads (Dec 16 2026): the site owner and every login with "TrivediAI pictures, video & ads" (app switch
// "aimedia") ticked. The Mac is told who asks ("who"); each person sees only their own creations and has their own brand kit. They are jobs on the Mac (made by Draw Things there); the
// files stay on the Mac and are passed along piece by piece when the page shows, plays or downloads them.
import * as SPEECH from './speech.js';
import { studioRpc, studioOnline, studioInfo, sendFile } from './studio.js';
import { appOn } from './accounts.js';
import { schedUser, cleanSchedule, schedInit, validTz } from './ai-sched.js';
import { loadFor } from './ai-load.js';   // Dec 19 2026: the "how busy is the AI computer" gauge
import { appsList, allowedFor, runLookup, MAX_LOOKUPS } from './ai-apps.js';   // Dec 20 2026: look things up in the person's own apps (read only)
import { pendingFor } from './account-delete.js';
import { connectRoutes, connInit, draftAsked, addressesIn, CONNECT_APPS, CONNECT_TOOLS, MAX_DRAFTS } from './ai-connect.js';
import { playAsked, OAUTH_APPS } from './ai-oauth.js';   // Sonos / Spotify: music is only changed when the person's own message asks (Dec 30 2026)   // Gmail (read + drafts) and Calendar, per person
import { BOOKS_TOOL, BOOKS_APP, BOOKS_PLACE, booksOffer, booksAsked, booksPending, booksTool } from './ai-books.js';   // Dec 30 2026: Ledger Desk answers in the person's own browser; this server never reads books
import { privInit, markPriv, isGone, usedPrivate } from './ai-private.js';   // chats that used e-mail / calendar: marked, erased by a reset
import { keysInit, keyRoutes } from './ai-keys.js';   // Dec 22 2026: Restaurant Desk AI keys (My account)
import { posIntent } from './pos-intent.js';   // Dec 21 2026: "Ask Store POS" (docs/ask-store-pos.md)
import { SAFETY_RULES, checkPrompt, safetyInit, wantsUncensored, setUncensored, safeLists, modelFor, uncensored } from './ai-safety.js';   // Dec 21 2026: safety for a 13+ app
import { skillInit, skillsFor, skillNote, skillRoutes } from './ai-skills.js';   // Dec 24 2026: the person's own saved instructions (Plugins > Skills)
import { memInit, memoryOn, memoryNote, memoryRoutes, applyOps } from './ai-memory.js';   // Dec 19 2026: private memory

const MAX_MSGS = 80, MAX_CHARS = 400000, MAX_ONE = 250000;   // Dec 16 2026: room for files read into a question (PDF, Word, Excel ...)
const MAX_UP = 4 * 1024 * 1024, MAX_SRC = 2 * 1024 * 1024 * 1024;   // pictures / video: upload pieces of 4 MB, at most 2 GB per file
const jobId = s => (/^[a-z0-9]{6,32}$/.test(String(s || '')) ? String(s) : '');
// Two computers (Dec 18 2026): the Mac, and the owner's Windows PC (RTX 5080) for pictures and a smaller chat model. Jobs and answers
// made on the PC get "pc" in front of their id (the Mac's ids are hex, so they never start with "p"); the id says where to ask again.
export const W = id => (/^pc[a-z0-9]+$/.test(String(id || '')) ? 'pc' : 'mac');
export const bare = id => (W(id) === 'pc' ? String(id).slice(2) : String(id || ''));
export const tag = (w, id) => (w === 'pc' ? 'pc' : '') + id;
export const tagJob = (w, d) => { if (d && d.job && d.job.id) d.job.id = tag(w, d.job.id); return d; };
const rpcOn = (L, w, op, args, body) => studioRpc(L, op, args, body, w);
export async function models(L) {   // each connected computer's chat models (and how busy it is)
  const out = {};
  await Promise.all(['mac', 'pc'].map(async w => { if (studioOnline(L, w)) { try { out[w] = (await studioRpc(L, 'ai_models', {}, null, w)).data; } catch (e) { /* treated as not there */ } } }));
  return out;
}
export function mediaInfo(L) {   // what the Mac and the PC can make: pictures / video (null when neither has told us)
  const pinfo = studioInfo(L, 'pc'), pm = (pinfo && pinfo.media) || null, mi0 = (L.studio && studioOnline(L) && L.studio.info && L.studio.info.media) || null;
  return mi0 && pm ? { ...mi0, ready: !!(mi0.ready || pm.ready), image: !!(mi0.image || pm.image), video: !!(mi0.video || pm.video) } : (mi0 || pm);
}
// The chat AI may ask for a picture or a video (Dec 19 2026: no Picture / Video buttons any more, the AI decides from the message). The Mac sends what it
// wants made; this makes sure it is only ever something the page can start as a normal picture / video job.
const SECS = [3, 5, 8, 10, 15, 20, 30, 45, 60];
export function cleanMake(m) {
  if (!m || typeof m !== 'object' || (m.mode !== 'image' && m.mode !== 'video')) return null;
  const prompt = String(m.prompt || '').trim().slice(0, 6000); if (!prompt) return null;
  const o = { mode: m.mode, prompt, shape: ['wide', 'square', 'tall'].includes(m.shape) ? m.shape : 'auto' };
  if (m.mode === 'video') { const n = Math.max(1, Math.min(60, Number(m.seconds) || 5)); o.seconds = SECS.reduce((b, x) => (Math.abs(x - n) < Math.abs(b - n) ? x : b), 5); }
  return o;
}
export function cleanUse(m, allow) {   // the chat AI chose to take over the browser or the PC: what the desktop app hands to Browser / Computer mode (nothing else)
  if (!m || typeof m !== 'object' || !allow) return null;
  const kind = m.kind === 'browser' || m.kind === 'computer' ? m.kind : '', task = String(m.task || '').trim().slice(0, 2000);
  return kind && task && allow[kind] ? { kind, task } : null;
}
export function cleanBuild(m) {   // the chat AI chose to build a website: what the page hands to Code mode (nothing else)
  if (!m || typeof m !== 'object') return null;
  const request = String(m.request || '').trim().slice(0, 4000); return request ? { request } : null;
}
// Dec 19 2026: the page the person is looking at (TrivediAI Desktop: in the browser on the right). The chat page sends its latest ```webpage block with each question so
// "make the header blue" changes THAT page. Pages up to PAGE_MAX letters; a bigger one is not sent and the AI says so.
const PAGE_MAX = 60000;
function pageNote(pg, desktop, android) {
  if (!pg || typeof pg !== 'object') return '';
  const name = fname(pg.name).slice(0, 80) || 'website.html', where = desktop ? 'in the browser on the right' : android ? 'open in the app' : 'in a preview tab';
  if (pg.tooBig === true) return '\n\nThe person is looking at a web page called "' + name + '" ' + where + ', but it is too big to send here (over 60,000 letters). If they ask you to change it, say plainly that this page is too big to change by asking, and offer to make a smaller one. Do not guess its content.';
  const html = typeof pg.html === 'string' ? pg.html : '';
  if (!html || html.length > PAGE_MAX) return '';
  return '\n\nThe person is looking at this page ' + where + ' (' + name + '). To change it, reply with the complete updated page in a ```webpage ' + name + ' block (the whole page, named the same), then one short line. ' +
    (desktop ? 'In the TrivediAI Desktop app the browser reloads with your new version by itself; never tell the person to save, copy or open a file. If they only ask you to open or show it, say it is open in the browser on the right. ' : android ? 'They press Open page on your new page to see it; never tell them to save or open a file. ' : 'They press Open preview on your new page to see it. ') +
    'Here is the current page:\n```html\n' + html + '\n```';
}
export const NO_MEDIA = '\n\nYou cannot make pictures or videos for this person right now. If they ask for one, say so plainly and do not pretend to have made it.';
export const MEDIA_OFF = 'Pictures and video are not turned on for your login. Ask the account owner.';   // the 'aimedia' switch is off
export const NO_MEDIA_OFF = '\n\nPictures, video and ads are turned off for this person\'s login. If they ask for one, answer: "' + MEDIA_OFF + '" Do not pretend to have made it.';
export function trimHistory(msgs) {   // keeps the newest messages that fit MAX_MSGS / MAX_CHARS; a too-long older message is cut short with a note
  for (const m of msgs.slice(0, -1)) if (m.content.length > MAX_ONE) m.content = m.content.slice(0, 2000) + '\n[... the rest of this earlier message was left out because it was very long ...]';
  while (msgs.length > MAX_MSGS || (msgs.length > 1 && msgs.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS)) msgs.splice(0, 1);
  while (msgs.length > 1 && msgs[0].role !== 'user') msgs.splice(0, 1);   // the history starts with a question
  return msgs;
}
const fname = s => String(s || '').replace(/[\u0000-\u001f\\/:*?"<>|]/g, ' ').trim().slice(0, 120);
export const SYSTEM = 'You are TrivediAI, an AI assistant on trivedipos.com. You run on Trivedi POS\'s own computer, not on another company\'s servers. Answer clearly and get to the point. When you write code, put it in a code block. If you are not sure of something, say so plainly instead of guessing. Files the person attaches are given to you as text inside their message.\n\n' +
  'FILES (Dec 16 2026): this chat turns special code blocks into files the person can download. Use them whenever the person asks for a file, a document to print, or a spreadsheet:\n' +
  '1. A document (letter, label sheet, flyer, form, invoice, notice, report): write the whole document as ONE HTML page inside a code block whose first line is ```document File name.pdf . Use plain HTML with inline CSS only (no scripts, no outside links or pictures). Set the paper with @page, for example @page { size: A4; margin: 0 } or @page { size: letter; margin: 18mm }, and use real sizes (mm) for things like labels so they line up when printed. The person gets Print / Save as PDF and Download Word buttons.\n' +
  '2. A spreadsheet (Excel): write the data as CSV inside a code block whose first line is ```sheet File name.xlsx . First row = column names. Plain numbers without currency signs or commas. The person gets Download Excel and Download CSV buttons.\n' +
  '3. Changing words in a PDF the person attached (a name, a date, a room number) while the PDF keeps its exact look: reply with a code block whose first line is ```pdfedit The attached file name.pdf containing a JSON list like [{"find": "exact text as it appears in the file", "replace": "new text"}]. Copy each find exactly from the attached file text. The page makes the new PDF.\n' +
  '4. A website, web page or landing page (Dec 19 2026): write ONE complete, self-contained HTML page inside a code block whose first line is ```webpage name.html . The page gets Open preview and Download .html buttons, so afterwards say only one short line: on the plain website "Press Open preview to see it."; inside the TrivediAI Desktop app the page opens by itself in the browser on the right, so say "It is open in the browser on the right." Never tell the person to save the code, save a file or open a file themselves, never say you cannot open a browser, never tell the person to upload it to Netlify or anywhere else, and never use a ```document block for a website (that is only for paper documents). When the person asks to change the page later ("make the header blue", "add a tax column"), reply with the COMPLETE updated page in a new ```webpage block with the same name, never only the changed lines. Page rules: all CSS inside one <style> (no frameworks, no outside links); plain JavaScript inside one <script> is fine when the page must calculate, add up or remember things (a calculator, a schedule, a form): keep what it must remember in localStorage; mobile first with <meta name="viewport" content="width=device-width, initial-scale=1"> and CSS grid / flex; sticky top bar, a hero with one clear headline, one sentence and one button, then sections for services, about, contact, and a footer; system font, body 16-18px, line-height 1.6, big headline with clamp(); ONE main colour that suits the business plus one accent, set as CSS variables, with strong text contrast; buttons with padding, rounded corners, hover and :focus-visible styles; cards with soft shadows; no pictures you do not have (use gradients or shapes, no emoji); real specific words about the business the person named, no lorem ipsum; NEVER invent prices, reviews, phone numbers or addresses: write placeholders such as [phone number] and [address].\n' +
  '5. A chart (Dec 19 2026): when your answer has numbers worth seeing as a picture (sales by month, a comparison, shares of a total), when the person says "chart this" / "graph this", or when they attach a spreadsheet or CSV and ask about it, write ONE code block whose first line is ```chart and whose content is JSON only: {"type":"bar","title":"Sales by month","labels":["Jan","Feb"],"series":[{"name":"Sales","values":[1200,1500]}]}. type is bar, line or pie (pie: one series). Use real numbers (no $ signs or commas) and the same number of values as labels, at most 30 labels and 6 series. Never invent numbers: use only numbers the person gave you or that you can read in their files. Then add one or two short lines saying what the chart shows. The page draws the chart with Download PNG and Download CSV buttons.\n' +
  'Never say you cannot make files: use these blocks. Keep the words around a block short.\n\n' + SAFETY_RULES;

// Is this message asking the chat to build an app (or to change the one it just built)? Then the Mac's coding model answers that one message: the chat model writes
// games that end at once. Real test Dec 28 2026: about 30 seconds, about 12 more when the Mac has to change models.
const APP_WORD = '(?:apps?|application|games?|calculators?|trackers?|programs?|web ?apps?|tools?|timer|planner|quiz|emulators?)', BUILD_WORD = '(?:build|make|create|code|develop|program|write|design)';
const APP_RE = new RegExp('\\b' + BUILD_WORD + '\\b[^.?!\\n]{0,80}\\b' + APP_WORD + '\\b', 'i'), NEED_RE = new RegExp('\\b(?:i|we) (?:want|need|would like)\\b[^.?!\\n]{0,40}\\b' + APP_WORD + '\\b', 'i');
const GO_RE = /^\s*(?:(?:ok(?:ay)?|yes|yeah|sure|please|great)[,.! ]*\s*)*(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:go ahead|do it|(?:build|make|create)\s+(?:it|that|one|this)\b|let'?s do it|yes|yeah|sure)/i;
const ASKING_RE = /^\s*(?:how|what|which|why|when|where|who|is|are|does|did|should|explain|tell me)\b/i, CHANGE_RE = /\b(?:add|change|make|fix|remove|move|put|use|bigger|smaller|faster|slower|does ?n[o']?t work|not working|broken)\b/i;
// Too big for one page: the chat model answers these. It says so honestly; the coding model wrote a page and called it a working emulator (real test Dec 28 2026).
const BIG_RE = /\bemulators?\b|\b(?:play|app) ?store\b|\bgoogle play\b|\b(?:android|iphone|ios|native)\s+(?:app|game)|\bapk\b|\b(?:take|takes|accept|accepts|process|and|online|card)\s+pay(?:ments?)?\b/i;
export function asksApp(msgs, page) {
  const users = msgs.filter(m => m.role === 'user'), last = String((users[users.length - 1] || {}).content || '').slice(0, 2000); if (!last || ASKING_RE.test(last)) return false;
  const i = msgs.length - 2, said = i >= 0 && msgs[i].role === 'assistant' ? String(msgs[i].content || '').slice(-700) : '', before = String((users[users.length - 2] || {}).content || '').slice(0, 2000), go = last.length < 200 && GO_RE.test(last);
  if (BIG_RE.test(last) || (go && BIG_RE.test(before) && !/\b(?:instead|smaller|simple|basic|demo|mini)\b/i.test(said))) return false;   // "yes" to the smaller thing that was offered is fine
  if (APP_RE.test(last) || NEED_RE.test(last)) return true;
  if (page && last.length < 600 && CHANGE_RE.test(last)) return true;
  return go && (APP_RE.test(before) || NEED_RE.test(before) || APP_RE.test(said));
}
// Dec 28 2026 (owner: "build that app for me\" on the phone got "I'm sorry, but I can't build a full-scale app"): what to do when someone asks for an app and this
// chat has no builder (the phone, the website, or a login without Code mode). `pc` = this login may also build in TrivediAI Desktop; others are not sent there.
export const appNote = pc => '\n\nAPPS: when the person asks you to build, make or create an app, a game, a tool, a calculator, a tracker or a program, you CAN do it here: write it yourself as a small web app, ONE complete ```webpage name.html block with everything inside it. It opens and works on their phone or computer. ' +
  'This also counts when they say "build it", "go ahead" or "do it" about an app you just talked about, and even if you said earlier in this chat that you could not. Never answer only "I can\'t build an app", never answer with only a plan or a list of tools, and never send them to a developer.\n' +
  'App rules (these replace the hero, services, about and contact sections of a business website): the app itself fills the screen at once; every button must really work, no "coming soon" and no parts left for later; big buttons for a thumb (at least 44px), fits a 360px wide phone without scrolling sideways; a game also needs touch buttons on the screen laid out like a game pad (a 3 column grid: empty, up, empty, then left, down, right), a Start button before it begins and a Play again button when it ends; a game starts slowly enough for a beginner (a snake makes about 6 steps a second, one timer only, and stands still until the first arrow is pressed), and standing still is never a crash; numbers and results update as the person types; NEVER use alert(), confirm() or prompt(), show messages on the page itself; keep what it must remember in localStorage inside try/catch; no outside libraries or links. On a canvas use real colours such as #4caf50, never var(--name): that draws nothing. Check the script in your head from top to bottom: nothing may be used before it is declared. ' +
  'If something small is unclear, choose a sensible default and build it now. Afterwards say in one or two short lines what it does and how to open it, and that it is a web app, not an app from an app store.\n' +
  'Too big for one page (a console or computer emulator, an online shop with payments, accounts for many people, chat between people, a real Android or iPhone app for a store): do NOT write a pretend or half version. Start with what you CAN do, not with "I\'m sorry". Say in one plain sentence why the full one is too big for this chat. ' +
  (pc ? 'Always add this sentence too: "For a bigger app with several files, use TrivediAI Desktop on your Windows PC." For an emulator add that even that one would struggle with it. ' : '') +
  'Then offer ONE smaller thing you can build right now that is close to what they want, and ask if you should. Never offer or link to copyrighted games or ROM files.';

export const CHAT_MAX = 1500000;
const CHAT_KEEP = 300, PROJ_MAX = 100, NOTES_MAX = 8000;
const IMG_ONE = 2600000, IMG_ALL = 6000000, IMG_N = 4;   // pictures in a question (base64 JPEG, made small in the browser): at most 4, about 4.5 MB in all   // one saved chat at most ~1.5 MB; the newest 300 chats per person are kept
export function taiInit(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS tai_chat(user TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL, upd INTEGER NOT NULL, PRIMARY KEY(user, id)); CREATE INDEX IF NOT EXISTS tai_chat_u ON tai_chat(user, upd)');
  // Projects (Dec 17 2026, like the Claude app): each person's own folders of chats, with notes the AI reads in every chat of the project
  sql.exec('CREATE TABLE IF NOT EXISTS tai_proj(user TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, notes TEXT NOT NULL DEFAULT \'\', made INTEGER NOT NULL, PRIMARY KEY(user, id))');
  safetyInit(sql);
  keysInit(sql);   // Restaurant Desk AI keys (ai-keys.js)
  memInit(sql);   // memory facts (cloud/src/ai-memory.js)
  try { sql.exec("ALTER TABLE tai_chat ADD COLUMN proj TEXT NOT NULL DEFAULT ''"); } catch (e) { /* already there */ }
  try { sql.exec('ALTER TABLE tai_chat ADD COLUMN unread INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* already there */ }   // Dec 19 2026: a scheduled task wrote into this chat and it was not opened yet
  schedInit(sql);
  skillInit(sql);
  connInit(sql);   // connected mailboxes and calendars (ai-connect.js)
  privInit(sql);   // which chats used them (ai-private.js); after memInit and schedInit, it adds columns to their tables
  // "Report this answer" (Dec 21 2026): what people flag, for the owner of this TrivediAI to read. Only the owner can list or remove them.
  sql.exec('CREATE TABLE IF NOT EXISTS tai_report(id TEXT PRIMARY KEY, user TEXT NOT NULL, name TEXT NOT NULL, chat TEXT NOT NULL, msg TEXT NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL DEFAULT \'\', answer TEXT NOT NULL DEFAULT \'\', at INTEGER NOT NULL)');
}
export const REPORT_REASONS = ['wrong', 'offensive', 'other'];
const REPORT_HOUR = 10, REPORT_KEEP = 500;   // at most 10 reports an hour from one person; the newest 500 are kept
async function reports(L, req, p, me, H, can) {
  const sql = L.sql;
  if (p === '/api/tai/report' && req.method === 'POST') {
    if (!can) return H.json(403, { error: 'TrivediAI is not turned on for your login.' });
    const b = await H.jbody(40000), text = (v, n) => (typeof v === 'string' ? v : '').slice(0, n);
    const chat = chatId(b.chat), msg = /^[\w.-]{1,60}$/.test(String(b.msg || '')) ? String(b.msg) : '';
    if (!chat || !msg || !REPORT_REASONS.includes(b.reason)) return H.json(400, { error: 'Pick a reason and try again.' });
    const note = text(b.note, 1000).trim(), answer = text(b.answer, 4000);
    const old = sql.exec('SELECT id FROM tai_report WHERE user=? AND chat=? AND msg=?', me.username, chat, msg).toArray()[0];   // the same answer twice: one report, updated
    if (!old && sql.exec('SELECT COUNT(*) n FROM tai_report WHERE user=? AND at>?', me.username, Date.now() - 36e5).one().n >= REPORT_HOUR) return H.json(429, { error: 'That is a lot of reports in one hour. Try again later.' });
    if (old) sql.exec('UPDATE tai_report SET reason=?, note=?, answer=?, at=? WHERE id=?', b.reason, note, answer, Date.now(), old.id);
    else {
      sql.exec('INSERT INTO tai_report(id,user,name,chat,msg,reason,note,answer,at) VALUES(?,?,?,?,?,?,?,?,?)', 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), me.username, String(me.name || me.username).slice(0, 80), chat, msg, b.reason, note, answer, Date.now());
      sql.exec('DELETE FROM tai_report WHERE id NOT IN (SELECT id FROM tai_report ORDER BY at DESC LIMIT ?)', REPORT_KEEP);
      if (L.log) L.log(me.username, 'reported a TrivediAI answer', b.reason);
    }
    return H.json(200, { ok: true });
  }
  if (!me.admin) return H.json(403, { error: 'Only the owner can do this.' });
  if (p === '/api/tai/reports' && req.method === 'GET') return H.json(200, { reports: sql.exec('SELECT id, user, name, chat, msg, reason, note, answer, at FROM tai_report ORDER BY at DESC LIMIT ?', REPORT_KEEP).toArray() });
  if (p === '/api/tai/reports/done' && req.method === 'POST') { const b = await H.jbody(); sql.exec('DELETE FROM tai_report WHERE id=?', String(b.id || '')); return H.json(200, { ok: true }); }
  return H.json(404, { error: 'Not found' });
}
const chatId = s => (/^[a-z0-9]{4,40}$/.test(String(s || '')) ? String(s) : '');

function mem(L) { if (!L.tai) L.tai = { ans: new Map(), run: new Map(), agent: new Map(), build: new Map(), files: new Map() }; if (!L.tai.build) L.tai.build = new Map(); if (!L.tai.files) L.tai.files = new Map(); if (!L.tai.memN) L.tai.memN = new Map(); if (!L.tai.appsOn) { L.tai.appsOn = new Map(); L.tai.asked = new Map(); } if (!L.tai.chatOf) L.tai.chatOf = new Map(); if (!L.tai.tz) { L.tai.tz = new Map(); L.tai.draft = new Map(); L.tai.drafted = new Map(); L.tai.lastDraft = new Map(); } if (!L.tai.act) L.tai.act = new Map(); return L.tai; }   // answer id -> user; user -> answer id being written. In memory only.
function refused(L, me, H, no, what) {   // the words themselves are never logged
  if (L.log) L.log(me.username, 'TrivediAI: a ' + what + ' request was refused by the safety check (' + no.kind + ')');
  return H.json(400, { error: no.message, refused: true });
}
const fail = (H, e) => H.json(typeof e.code === 'number' ? e.code : 502, { error: e.message || 'Something went wrong.' });

// My code jobs (Dec 30 2026): the same file-name rule and the same caps as the page (cloud/site/ai/mycode/logic.js safeRel) and the Mac (mb_safe_rel).
// cloud/test/ai-mycode-job.test.mjs checks that the three agree.
const JOB_ENDINGS = ['html', 'htm', 'css', 'js', 'mjs', 'json', 'txt', 'md', 'svg', 'csv', 'xml', 'webmanifest'], JOB_FILE = 400000, JOB_PROJECT = 1500000, JOB_FILES = 200, JOB_STATES = ['working', 'waiting', 'asking', 'done', 'failed', 'stopped'];
export function jobPath(p) {
  if (typeof p !== 'string') return null;
  const s = p.trim().replace(/\\/g, '/');
  if (!s || s.length > 200 || /[\u0000-\u001f\u007f]/.test(s) || s.startsWith('/') || /^[a-zA-Z]:/.test(s)) return null;
  const parts = s.split('/');
  if (parts.length > 9) return null;
  for (const x of parts) if (!x || x === '.' || x === '..' || x.startsWith('.') || /[<>:"|?*]/.test(x)) return null;
  const m = /\.([a-z0-9]+)$/i.exec(parts[parts.length - 1]);
  return m && JOB_ENDINGS.includes(m[1].toLowerCase()) ? parts.join('/') : null;
}

export async function aiUser(L, req, p, me, H) {
  if (!p.startsWith('/api/tai/')) return null;
  if (p === '/api/tai/keys' || p.startsWith('/api/tai/keys/')) return keyRoutes(L, req, p, me, H);   // Dec 22 2026: Restaurant Desk AI keys (ai-keys.js)
  if (p === '/api/tai/pos-load') return posIntent(L, req, me, H, 'load');   // Dec 26 2026: the AI busy chip in Ask Store POS (four numbers, nobody's jobs)
  if (p === '/api/tai/pos-intent') return posIntent(L, req, me, H);   // Dec 21 2026: needs Store POS on the login, not the TrivediAI box
  if (p === '/api/tai/pos-invoice') return posIntent(L, req, me, H, 'invoice');   // Dec 22 2026: the web back office reads an invoice picture, same rule
  if (p === '/api/tai/pos-voice') return posIntent(L, req, me, H, 'voice');   // Dec 23 2026: speaking to Ask Store POS, same rule
  const media = !!me.admin || appOn(me, 'aimedia'), can = !!me.admin || appOn(me, 'ai') || media;
  const WHO = { who: me.username, admin: !!me.admin }, codeOk = !!me.admin || appOn(me, 'aicode'), deskOk = !!me.admin || appOn(me, 'aidesk');
  // The busy gauge (Dec 19 2026): anyone who can use TrivediAI sees how busy the Mac is; other people's jobs show only as "another person".
  if (p === '/api/tai/load' && req.method === 'GET') {
    if (!can) return H.json(403, { error: 'TrivediAI is not turned on for your login.' });
    const M = mem(L);   // makes sure L.tai is set up before the gauge keeps its answer there
    return H.json(200, await loadFor(L, me, { online: l => studioOnline(l), rpc: l => studioRpc(l, 'ai_load', {}), owner: id => M.ans.get(id) }));
  }
  // Voice to text for the chat box (Dec 20 2026): the recording goes to the AI PC (Whisper), not the Mac. The words come back; nothing is kept (speech.js).
  if (p === '/api/tai/transcribe' && (req.method === 'POST' || req.method === 'GET')) {
    if (!can) return H.json(403, { error: 'TrivediAI is not turned on for your login.' });
    if (req.method === 'GET') return H.json(200, { can: SPEECH.speechReady(L) });
    const b = await H.jbody(SPEECH.BODY_LIMIT);
    try { return H.json(200, await SPEECH.transcribe(L, me.username, b)); }
    catch (e) { return H.json(typeof e.code === 'number' ? e.code : 502, { error: e.message, ...(e.off ? { off: true } : {}), ...(e.update ? { update: true } : {}) }); }
  }
  if (p === '/api/tai/safety' && req.method === 'POST') {   // the owner's own switch for uncensored models; nobody else has it
    if (!me.admin) return H.json(403, { error: 'Only the owner can do this.' });
    const b = await H.jbody(); setUncensored(L.sql, me, b.uncensored === true);
    if (L.log) L.log(me.username, 'turned uncensored TrivediAI models ' + (b.uncensored === true ? 'on' : 'off') + ' for themselves');
    return H.json(200, { ok: true, on: wantsUncensored(L.sql, me) });
  }
  if (p === '/api/tai/report' || p === '/api/tai/reports' || p === '/api/tai/reports/done') return reports(L, req, p, me, H, can);
  if (p === '/api/tai/status' && req.method === 'GET') {
    if (!can) return H.json(200, { can: false, mediaAllowed: media, name: me.name, build: { allowed: codeOk }, desk: { allowed: deskOk } });
    if (!studioOnline(L) && !studioOnline(L, 'pc')) return H.json(200, { can: true, mediaAllowed: media, name: me.name, admin: !!me.admin, online: false, models: [], build: { allowed: codeOk }, desk: { allowed: deskOk } });
    try {
      const every = await models(L), showAll = wantsUncensored(L.sql, me), ms = safeLists(every, showAll), mac = ms.mac, pc = ms.pc;
      const hidden = new Set(Object.values(every).flatMap(c => (c.models || []).filter(uncensored).map(m => m.name))).size;
      if (!mac && !pc) throw new Error('Your Mac did not answer. Try again.');
      const names = new Set(((mac && mac.models) || []).map(m => m.name));   // the Mac's models, then the PC's that the Mac does not have
      const r = { ready: !!((mac && mac.ready) || (pc && pc.ready)), busy: ((mac && mac.busy) || 0) + ((pc && pc.busy) || 0), max: ((mac && mac.max) || 0) + ((pc && pc.max) || 0),
        models: [...((mac && mac.models) || []), ...((pc && pc.models) || []).filter(m => m && !names.has(m.name)).map(m => ({ ...m, where: 'pc' }))] };
      const mi = mediaInfo(L);
      const mediaSt = media ? (mi ? { ready: !!mi.ready, image: !!mi.image, video: !!mi.video, why: String(mi.why || '').slice(0, 200) } : { ready: false, image: false, video: false, why: 'Update Trivedi Home on the Mac to make pictures and video.' }) : null;
      const ai2 = (studioInfo(L) || {}).ad || null;   // ads and Code mode: the Mac only
      const ad = media ? (ai2 ? { ready: !!ai2.ready, voice: !!ai2.voice, captions: !!ai2.captions, ...(ai2.cinema ? { cinema: true } : {}), why: String(ai2.why || '').slice(0, 200) } : { ready: false, voice: false, captions: false, why: 'Update Trivedi Home on the Mac to make ads.' }) : null;
      const di = (studioInfo(L) || {}).doc || null;   // Document mode (Dec 19 2026): everyone with TrivediAI chat; made on the Mac
      const doc = di ? { ready: !!di.ready, why: String(di.why || '').slice(0, 200) } : { ready: false, why: 'Update Trivedi Home on the Mac to make documents.' };
      const ci = (studioInfo(L) || {}).code || null;   // Code mode: the site owner only
      const code = me.admin ? (ci ? { ready: !!ci.ready, why: String(ci.why || '').slice(0, 200), model: String(ci.model || ''), tests: !!ci.tests, vision: String(ci.vision || ''), projects: (ci.projects || []).slice(0, 30).map(x => ({ id: String(x.id), name: String(x.name) })) } : { ready: false, why: 'Update Trivedi Home on the Mac to use Code mode.', projects: [] }) : null;
      const schedMail = !!((L.cfg().mail || {}).user && /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[A-Za-z]{2,}$/.test(String(me.email || '').trim()));
      return H.json(200, { can: true, mediaAllowed: media, name: me.name, admin: !!me.admin, schedMail, online: true, ready: !!r.ready, models: (r.models || []).slice(0, 30), busy: r.busy || 0, max: r.max || 0, media: mediaSt, ...(media && studioOnline(L) && ((studioInfo(L) || {}).media || {}).videoEdit ? { videoEdit: true } : {}), ad, doc, code, build: { allowed: codeOk }, desk: { allowed: deskOk },
        computers: me.admin ? { mac: !!mac, pc: !!pc } : undefined, uncensored: me.admin ? { on: showAll, count: hidden } : undefined });
    }
    catch (e) { return H.json(200, { can: true, mediaAllowed: media, name: me.name, admin: !!me.admin, online: false, models: [], why: e.message, build: { allowed: codeOk }, desk: { allowed: deskOk } }); }
  }
  // Code mode for the family (Dec 19 2026): the TrivediAI Desktop app builds websites and small apps in a folder on the person's own PC. The app sends the
  // task, the project's files and the last command's output; the Mac's coding model answers ONE next action. Own switch 'aicode' (not the chat switch).
  if (p === '/api/tai/build/step' || p === '/api/tai/build/read') {
    if (!codeOk) return H.json(403, { error: 'Building apps is not turned on for your login. Ask the owner to turn it on.' });
    try {
    const MB = mem(L).build, s = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
    const safePath = x => typeof x === 'string' && x.length > 0 && x.length <= 300 && !/[\x00-\x1f]/.test(x) && !/^[\\/]/.test(x) && !/^[a-zA-Z]:/.test(x) && !x.split(/[\\/]/).includes('..');
    if (p === '/api/tai/build/step' && req.method === 'POST') {
      const b = await H.jbody(2000000), task = typeof b.task === 'string' ? b.task.trim() : '';
      if (!task) return H.json(400, { error: 'Say what you want built.' });
      if (task.length > 4000) return H.json(400, { error: 'The task is too long. Keep it under 4,000 letters.' });
      if (b.history !== undefined && !Array.isArray(b.history)) return H.json(400, { error: 'The history must be a list.' });
      const pr = b.project;
      if (!pr || typeof pr !== 'object' || Array.isArray(pr)) return H.json(400, { error: 'The project information is missing.' });
      if (typeof pr.name !== 'string' || pr.name.length > 60) return H.json(400, { error: 'The project name must be text of 60 letters or less.' });
      if (!Array.isArray(pr.files) || pr.files.length > 400) return H.json(400, { error: 'The file list must be a list of at most 400 files.' });
      if (pr.files.some(f => !f || typeof f !== 'object' || !safePath(f.path))) return H.json(400, { error: 'A file path is not allowed. Use paths inside the project folder only.' });
      const open = pr.open === undefined || pr.open === null ? {} : pr.open;
      if (typeof open !== 'object' || Array.isArray(open)) return H.json(400, { error: 'The open files must be a list of path and text.' });
      const keys = Object.keys(open);
      if (keys.length > 40 || keys.some(k => !safePath(k) || typeof open[k] !== 'string') || keys.reduce((n, k) => n + open[k].length, 0) > 300000) return H.json(400, { error: 'The open files are not valid or are too big (40 files, 300,000 letters).' });
      const lr = b.lastRun === undefined || b.lastRun === null ? null : b.lastRun;
      if (lr !== null && (typeof lr !== 'object' || Array.isArray(lr) || !Number.isInteger(lr.exit) || typeof lr.out !== 'string' || lr.out.length > 8000)) return H.json(400, { error: 'The last command result is not valid (exit number and output up to 8,000 letters).' });
      const tl = b.tools && typeof b.tools === 'object' && !Array.isArray(b.tools) ? b.tools : {};
      const history = (b.history || []).filter(h => h && typeof h === 'object').slice(-30).map(h => ({ do: s(h.do, 20), path: s(h.path, 300), cmd: s(h.cmd, 2000), say: s(h.say, 2000), result: s(h.result, 4000) }));
      // Dec 19 2026: pictures of the page the app just previewed (computer and phone), for the picture reader on the Mac to check. Up to 4, JPEG as base64.
      const shotsIn = b.shots === undefined || b.shots === null ? [] : b.shots;
      if (!Array.isArray(shotsIn) || shotsIn.length > 4 || shotsIn.some(x => !x || typeof x !== 'object' || !['desktop', 'phone'].includes(x.view) || !['top', 'lower'].includes(x.at === undefined ? 'top' : x.at)
        || typeof x.shot !== 'string' || x.shot.length < 1 || x.shot.length > 300000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(x.shot))) return H.json(400, { error: 'The page pictures are not valid or are too big.' });
      const rnd = b.check && typeof b.check === 'object' && !Array.isArray(b.check) && Number.isInteger(b.check.round) ? Math.max(1, Math.min(9, b.check.round)) : 1;
      const out = { task, history, project: { name: pr.name, files: pr.files.map(f => ({ path: f.path, size: Number.isFinite(f.size) ? Math.max(0, Math.floor(f.size)) : 0 })), open: Object.fromEntries(keys.map(k => [k, open[k]])) },
        lastRun: lr ? { cmd: s(lr.cmd, 2000), exit: lr.exit, out: lr.out } : null, tools: { node: tl.node === true, npm: tl.npm === true, python: tl.python === true, git: tl.git === true } };
      if (me.admin && typeof b.model === 'string' && b.model.trim()) out.model = s(b.model.trim(), 100);   // owner only: a test harness can compare coding models (the Mac also checks admin)
      if (shotsIn.length) { out.shots = shotsIn.map(x => ({ view: x.view, at: x.at || 'top', shot: x.shot })); out.check = { round: rnd }; }
      const r = (await studioRpc(L, 'build_start', WHO, new TextEncoder().encode(JSON.stringify(out)))).data;
      if (MB.size > 500) MB.clear();
      MB.set(String(r.id), me.username);
      return H.json(200, { id: r.id });
    }
    if (p === '/api/tai/build/read' && req.method === 'GET') {
      const id = String(new URL(req.url).searchParams.get('id') || '');
      if (MB.get(id) !== me.username) return H.json(404, { error: 'That step is no longer available. Try again.' });
      const r = (await studioRpc(L, 'build_read', { ...WHO, id })).data, o = { done: !!r.done };
      if (r.action) o.action = r.action;
      if (r.error) o.error = String(r.error);
      return H.json(200, o);
    }
    return H.json(404, { error: 'Not found' });
    } catch (e) { return fail(H, e); }
  }
  // My code keeps building on the Mac (Dec 30 2026). Owner: his son builds on a phone and leaves the browser; the page drove every step, so nothing moved
  // while it was closed. Here the page hands the whole small project to the Mac once ("job"), the Mac runs the steps by itself (trivedi_home.py, the
  // "mybuild" block) and the page only asks what is new. Whose job it is: the Mac's id for a job is made HERE from the signed-in person's name and the
  // page's own secret id, so no login (the owner's too) can even name another person's job, and the Mac checks the name again. Nothing is kept here.
  // A Mac program older than this does not know the request: start then answers { available: false } and the page builds the old way, step by step.
  if (p === '/api/tai/build/job' || p === '/api/tai/build/job/stop' || p === '/api/tai/build/job/have') {
    if (!codeOk) return H.json(403, { error: 'Building apps is not turned on for your login. Ask the owner to turn it on.' });
    try {
      const ME = { who: me.username }, GONE = 'This build is no longer on the AI computer.';   // never the admin flag: the owner gets no extra right here
      const macId = v => (/^[a-f0-9]{32}$/.test(String(v || '')) ? H.sha('mybuild|' + (me.aiName || me.username) + '|' + v).slice(0, 32) : '');
      const oldMac = e => /^Unknown request/.test((e && e.message) || ''), gone = e => /no longer on the Mac/.test((e && e.message) || '');
      const s = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
      if (p === '/api/tai/build/job' && req.method === 'POST') {
        const b = await H.jbody(6000000), id = macId(b.id), task = typeof b.task === 'string' ? b.task.trim() : '';
        if (!id) return H.json(400, { error: 'The build has no id. Open the page again and try once more.' });
        if (!task) return H.json(400, { error: 'Say what you want built.' });
        if (task.length > 4000) return H.json(400, { error: 'The task is too long. Keep it under 4,000 letters.' });
        if (b.history !== undefined && !Array.isArray(b.history)) return H.json(400, { error: 'The history must be a list.' });
        const pr = b.project;
        if (!pr || typeof pr !== 'object' || Array.isArray(pr)) return H.json(400, { error: 'The project information is missing.' });
        if (typeof pr.name !== 'string' || pr.name.length > 60) return H.json(400, { error: 'The project name must be text of 60 letters or less.' });
        const files = pr.files, names = files && typeof files === 'object' && !Array.isArray(files) ? Object.keys(files) : null;
        if (!names) return H.json(400, { error: 'The project files are missing.' });
        if (names.length > JOB_FILES) return H.json(400, { error: 'This project has too many files (the most is ' + JOB_FILES + '). Delete some, then ask again.' });
        if (names.some(k => jobPath(k) !== k)) return H.json(400, { error: 'A file name is not allowed. Use simple names like index.html, style.css or js/app.js (web page files only).' });
        if (names.some(k => typeof files[k] !== 'string' || files[k].length > JOB_FILE)) return H.json(400, { error: 'A file in this project is too big (over 400,000 letters). Make it smaller, then ask again.' });
        if (names.reduce((n, k) => n + files[k].length, 0) > JOB_PROJECT) return H.json(400, { error: 'This project is too big (over 1,500,000 letters). Make the files smaller, then ask again.' });
        const st = b.state && typeof b.state === 'object' && !Array.isArray(b.state) ? b.state : {};
        const out = { task, project: { name: pr.name, files: Object.fromEntries(names.map(k => [k, files[k]])) },
          history: (b.history || []).filter(h => h && typeof h === 'object').slice(-30).map(h => ({ do: s(h.do, 20), say: s(h.say, 200), result: s(h.result, 300), ...(h.path ? { path: s(h.path, 300) } : {}), ...(h.cmd ? { cmd: s(h.cmd, 400) } : {}) })),
          state: { reads: (Array.isArray(st.reads) ? st.reads : []).filter(x => typeof x === 'string' && jobPath(x) === x).slice(0, 40), preview: typeof st.preview === 'string' && jobPath(st.preview) === st.preview ? st.preview : null } };
        try { await studioRpc(L, 'mybuild_start', { ...ME, id }, new TextEncoder().encode(JSON.stringify(out))); }
        catch (e) { if (oldMac(e)) return H.json(200, { available: false }); throw e; }
        return H.json(200, { id: String(b.id) });
      }
      if (p === '/api/tai/build/job' && req.method === 'GET') {
        const q = new URL(req.url).searchParams, id = macId(q.get('id')), from = /^(\d{1,6})\.(\d{1,9})$/.exec(q.get('from') || '0.0');
        if (!id || !from) return H.json(404, { error: GONE });
        let r; try { r = (await studioRpc(L, 'mybuild_read', { ...ME, id, n: Number(from[1]), f: Number(from[2]) })).data; } catch (e) { if (gone(e) || oldMac(e)) return H.json(404, { error: GONE }); throw e; }
        const fl = r.files && typeof r.files === 'object' && !Array.isArray(r.files) ? r.files : {}, st = r.st && typeof r.st === 'object' ? r.st : {}, int = v => (Number.isInteger(v) && v >= 0 ? v : 0);
        return H.json(200, { state: JOB_STATES.includes(r.state) ? r.state : 'failed', step: int(r.step), status: s(r.status, 80), secs: int(r.secs),
          steps: (Array.isArray(r.steps) ? r.steps : []).filter(x => x && typeof x === 'object').slice(0, 200).map(x => ({ kind: ['did', 'ai', 'ask', 'error'].includes(x.kind) ? x.kind : 'ai', text: s(x.text, 4000) })), n: int(r.n),
          files: Object.fromEntries(Object.keys(fl).filter(k => jobPath(k) === k && typeof fl[k] === 'string').map(k => [k, fl[k]])), gone: (Array.isArray(r.gone) ? r.gone : []).filter(k => jobPath(k) === k), f: int(r.f), more: !!r.more,
          history: (Array.isArray(r.history) ? r.history : []).filter(h => h && typeof h === 'object').slice(-30),
          st: { reads: (Array.isArray(st.reads) ? st.reads : []).filter(x => jobPath(x) === x), preview: jobPath(st.preview) === st.preview ? st.preview : null } });
      }
      if ((p === '/api/tai/build/job/stop' || p === '/api/tai/build/job/have') && req.method === 'POST') {
        const b = await H.jbody(), id = macId(b.id), have = p.endsWith('/have');
        if (!id) return H.json(404, { error: GONE });
        try { const r = (await studioRpc(L, have ? 'mybuild_done' : 'mybuild_stop', { ...ME, id })).data; return H.json(200, have ? { ok: !!r.ok } : { state: JOB_STATES.includes(r.state) ? r.state : 'stopped' }); }
        catch (e) { if (gone(e) || oldMac(e)) return have ? H.json(200, { ok: true }) : H.json(404, { error: GONE }); throw e; }
      }
      return H.json(404, { error: 'Not found' });
    } catch (e) { return fail(H, e); }
  }
  // Files mode (Dec 19 2026): the TrivediAI Desktop app works with files and folders on the person's PC, only inside the folders they chose. The app sends the task,
  // a listing of those folders, the text of files it opened and the last result; the Mac's model (gpt-oss) answers ONE next action. Same switch as Browser and
  // Computer mode: the owner and logins with 'aidesk'. Nothing from the PC is kept here.
  if (p === '/api/tai/files/step' || p === '/api/tai/files/read') {
    if (!deskOk) return H.json(403, { error: 'The desktop helpers are not turned on for your login. Ask the owner to turn it on.' });
    try {
    const MF = mem(L).files, s = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
    const safePath = x => typeof x === 'string' && x.length > 0 && x.length <= 300 && !/[\x00-\x1f]/.test(x) && !/^[\\/]/.test(x) && !/^[a-zA-Z]:/.test(x) && !x.split(/[\\/]/).includes('..');
    if (p === '/api/tai/files/step' && req.method === 'POST') {
      const b = await H.jbody(1200000), task = typeof b.task === 'string' ? b.task.trim() : '';
      if (!task) return H.json(400, { error: 'Say what you want done with your files.' });
      if (task.length > 4000) return H.json(400, { error: 'The task is too long. Keep it under 4,000 letters.' });
      if (b.history !== undefined && !Array.isArray(b.history)) return H.json(400, { error: 'The history must be a list.' });
      if (!Array.isArray(b.roots) || b.roots.length < 1 || b.roots.length > 5) return H.json(400, { error: 'Choose 1 to 5 folders first.' });
      if (b.roots.some(r => !r || typeof r !== 'object' || typeof r.name !== 'string' || !r.name || r.name.length > 60 || /[\\/:]/.test(r.name) || (r.path !== undefined && (typeof r.path !== 'string' || r.path.length > 300)))) return H.json(400, { error: 'A folder name is not valid (text of 60 letters or less, no slashes).' });
      const names = new Set(b.roots.map(r => r.name)), underRoot = x => safePath(x) && names.has(String(x).split(/[\\/]/)[0]);
      if (!Array.isArray(b.listing) || b.listing.length > 1500) return H.json(400, { error: 'The file list must be a list of at most 1,500 entries.' });
      if (b.listing.some(f => !f || typeof f !== 'object' || !underRoot(f.path))) return H.json(400, { error: 'A file path is not allowed. Use paths inside the chosen folders only.' });
      const open = b.open === undefined || b.open === null ? {} : b.open;
      if (typeof open !== 'object' || Array.isArray(open)) return H.json(400, { error: 'The open files must be a list of path and text.' });
      const keys = Object.keys(open);
      if (keys.length > 200 || keys.some(k => !underRoot(k) || typeof open[k] !== 'string') || keys.reduce((n, k) => n + open[k].length, 0) > 200000) return H.json(400, { error: 'The open files are not valid or are too big (200,000 letters).' });
      const lr = b.lastResult === undefined || b.lastResult === null ? '' : b.lastResult;
      if (typeof lr !== 'string' || lr.length > 8000) return H.json(400, { error: 'The last result must be text of 8,000 letters or less.' });
      const history = (b.history || []).filter(h => h && typeof h === 'object').slice(-30).map(h => ({ do: s(h.do, 20), path: s(h.path, 300), from: s(h.from, 300), to: s(h.to, 300), say: s(h.say, 2000), result: s(h.result, 4000) }));
      const out = { task, history, roots: b.roots.map(r => ({ name: r.name, path: s(r.path, 300) })), more: b.more === true,
        listing: b.listing.map(f => ({ path: f.path, size: Number.isFinite(f.size) ? Math.max(0, Math.floor(f.size)) : 0, modified: s(f.modified, 40), kind: s(f.kind, 20) })),
        open: Object.fromEntries(keys.map(k => [k, open[k]])), lastResult: lr };
      const r = (await studioRpc(L, 'files_start', WHO, new TextEncoder().encode(JSON.stringify(out)))).data;
      if (MF.size > 500) MF.clear();
      MF.set(String(r.id), me.username);
      return H.json(200, { id: r.id });
    }
    if (p === '/api/tai/files/read' && req.method === 'GET') {
      const id = String(new URL(req.url).searchParams.get('id') || '');
      if (MF.get(id) !== me.username) return H.json(404, { error: 'That step is no longer available. Try again.' });
      const r = (await studioRpc(L, 'files_read', { ...WHO, id })).data, o = { done: !!r.done };
      if (r.action) o.action = r.action;
      if (r.error) o.error = String(r.error);
      return H.json(200, o);
    }
    return H.json(404, { error: 'Not found' });
    } catch (e) { return fail(H, e); }
  }
  if (!can) return H.json(403, { error: 'TrivediAI is not turned on for your login. Ask the owner to turn it on.' });
  { const r = await schedUser(L, req, p, me, H, true); if (r) return r; }   // scheduled tasks (ai-sched.js)
  if (p.startsWith('/api/tai/skills')) { if (!can) return H.json(403, { error: 'TrivediAI is not turned on for your login.' }); return skillRoutes(L.sql, req, p, me, H); }
  if (p.startsWith('/api/tai/connect')) return connectRoutes(L, req, p, me, H, can);
  if (p.startsWith('/api/tai/memory')) { if (!can) return H.json(403, { error: 'TrivediAI is not turned on for your login.' }); return memoryRoutes(L.sql, req, p, me, H); }   // the Memory panel (own facts only)
  if (p.startsWith('/api/tai/chats')) {   // saved chats: always only the person's own
    const sql = L.sql, u = me.username;
    if (p === '/api/tai/chats' && req.method === 'GET') return H.json(200, { chats: sql.exec('SELECT id, title, upd, proj, unread FROM tai_chat WHERE user=? ORDER BY upd DESC LIMIT ?', u, CHAT_KEEP).toArray(),
      projects: sql.exec('SELECT id, name, notes, made FROM tai_proj WHERE user=? ORDER BY name COLLATE NOCASE', u).toArray() });
    if (p === '/api/tai/chats/project' && req.method === 'POST') {   // make or rename a project (name and notes)
      const b = await H.jbody(NOTES_MAX * 4 + 2000), name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 80), notes = String(b.notes || '').slice(0, NOTES_MAX);
      if (!name) return H.json(400, { error: 'Give the project a name.' });
      let id = chatId(b.id);
      if (id && !sql.exec('SELECT 1 FROM tai_proj WHERE user=? AND id=?', u, id).toArray().length) return H.json(404, { error: 'That project is gone.' });
      if (!id) {
        if (sql.exec('SELECT COUNT(*) n FROM tai_proj WHERE user=?', u).one().n >= PROJ_MAX) return H.json(400, { error: 'That is a lot of projects. Delete one first.' });
        id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        sql.exec('INSERT INTO tai_proj(user,id,name,notes,made) VALUES(?,?,?,?,?)', u, id, name, notes, Date.now());
      } else sql.exec('UPDATE tai_proj SET name=?, notes=? WHERE user=? AND id=?', name, notes, u, id);
      return H.json(200, { project: sql.exec('SELECT id, name, notes, made FROM tai_proj WHERE user=? AND id=?', u, id).one() });
    }
    if (p === '/api/tai/chats/project/delete' && req.method === 'POST') {   // its chats are kept, outside any project
      const b = await H.jbody(), id = chatId(b.id);
      sql.exec('DELETE FROM tai_proj WHERE user=? AND id=?', u, id); sql.exec("UPDATE tai_chat SET proj='' WHERE user=? AND proj=?", u, id);
      return H.json(200, { ok: true });
    }
    if (p === '/api/tai/chats/move' && req.method === 'POST') {   // put a chat in a project ('' = none)
      const b = await H.jbody(), id = chatId(b.id), to = b.project ? chatId(b.project) : '';
      if (to && !sql.exec('SELECT 1 FROM tai_proj WHERE user=? AND id=?', u, to).toArray().length) return H.json(404, { error: 'That project is gone.' });
      sql.exec('UPDATE tai_chat SET proj=? WHERE user=? AND id=?', to, u, id); return H.json(200, { ok: true });
    }
    if (p === '/api/tai/chats/one' && req.method === 'GET') {
      const r = sql.exec('SELECT id, title, upd, data, proj, unread FROM tai_chat WHERE user=? AND id=?', u, chatId(new URL(req.url).searchParams.get('id'))).toArray()[0];
      if (!r) return H.json(404, { error: 'That chat is not saved in your account.' });
      let msgs = []; try { msgs = JSON.parse(r.data); } catch (e) { /* damaged: shown empty */ }
      if (r.unread) sql.exec('UPDATE tai_chat SET unread=0 WHERE user=? AND id=?', u, r.id);
      return H.json(200, { id: r.id, title: r.title, upd: r.upd, proj: r.proj || '', msgs });
    }
    if (p === '/api/tai/chats/save' && req.method === 'POST') {
      const b = await H.jbody(CHAT_MAX + 20000), id = chatId(b.id);
      if (!id || !Array.isArray(b.msgs)) return H.json(400, { error: 'Bad request' });
      if (isGone(L, u, id)) return H.json(200, { ok: true, erased: true });   // erased by a reset: a page that was still open cannot bring it back
      let list = b.msgs.slice(0, 2000), added = 0;
      const old = sql.exec('SELECT data FROM tai_chat WHERE user=? AND id=?', u, id).toArray()[0];
      if (old) { try { const have = new Set(list.map(m => m && m.srv).filter(Boolean)); for (const m of JSON.parse(old.data)) if (m && m.srv && !have.has(m.srv)) { list.push(m); added++; } } catch (e) { /* old copy damaged: nothing to keep */ } }   // messages a scheduled task wrote (they carry "srv") are never lost to an older copy of the chat
      const data = JSON.stringify(list);
      if (data.length > CHAT_MAX) return H.json(413, { error: 'This chat is too long to save. Start a new chat.' });
      const title = String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Chat', now = Date.now();
      const proj = b.project && sql.exec('SELECT 1 FROM tai_proj WHERE user=? AND id=?', u, chatId(b.project)).toArray().length ? chatId(b.project) : '';
      if (usedPrivate(list)) markPriv(L, u, id);
      sql.exec('INSERT INTO tai_chat(user,id,title,data,upd,proj) VALUES(?,?,?,?,?,?) ON CONFLICT(user,id) DO UPDATE SET title=excluded.title, data=excluded.data, upd=excluded.upd' + (b.project === undefined ? '' : ', proj=excluded.proj'), u, id, title, data, now, proj);
      sql.exec('DELETE FROM tai_chat WHERE user=? AND id NOT IN (SELECT id FROM tai_chat WHERE user=? ORDER BY upd DESC LIMIT ?)', u, u, CHAT_KEEP);
      return H.json(200, { ok: true, upd: now, added });
    }
    if (p === '/api/tai/chats/delete' && req.method === 'POST') { const b = await H.jbody(); sql.exec('DELETE FROM tai_chat WHERE user=? AND id=?', u, chatId(b.id)); return H.json(200, { ok: true }); }
    return H.json(404, { error: 'Not found' });
  }
  const M = mem(L), url = new URL(req.url);
  try {
    if (p === '/api/tai/apps' && req.method === 'GET') return H.json(200, { apps: await appsList(L, me, H), books: { on: appOn(me, 'books'), user: me.username } });   // "Your apps": which apps TrivediAI may look at for this login (names only)
    if (p === '/api/tai/ask' && req.method === 'POST') {
      const b = await H.jbody(MAX_CHARS * 4 + IMG_ALL + 8000), list = Array.isArray(b.messages) ? b.messages : [];
      const msgs = list.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && (m.content.trim() || (m.role === 'user' && Array.isArray(m.images) && m.images.length)))
        .map(m => { const o = { role: m.role, content: m.content || 'What is in this picture?' }; if (m.role === 'user' && Array.isArray(m.images) && m.images.length) o.images = m.images.slice(0, IMG_N).map(x => String(x || '')); return o; });
      // pictures (Dec 17 2026: "take a picture of a math problem and ask solve this"): JPEG/PNG as base64, read by the picture reader on the Mac
      const imgs = msgs.flatMap(m => m.images || []);
      if (imgs.length > IMG_N || list.some(m => m && Array.isArray(m.images) && m.images.length > IMG_N)) return H.json(400, { error: 'Up to ' + IMG_N + ' pictures in one chat question. Start a new chat for more.' });
      if (imgs.some(x => x.length > IMG_ONE || !/^[A-Za-z0-9+/]+={0,2}$/.test(x)) || imgs.reduce((n, x) => n + x.length, 0) > IMG_ALL) return H.json(400, { error: 'That picture is too big. Try a smaller one.' });
      const memOn = memoryOn(L.sql, me.username);
      let notes = memoryNote(L.sql, me.username);   // what the AI knows about this person (their Memory panel; off = nothing sent and no remember tool); the project's notes come after it and stay last
      if (b.project && chatId(b.project)) { const pr = L.sql.exec('SELECT name, notes FROM tai_proj WHERE user=? AND id=?', me.username, chatId(b.project)).toArray()[0]; if (pr && pr.notes.trim()) notes += '\n\nThis chat is in the person\'s project "' + pr.name + '". Their notes for the project (follow them):\n' + pr.notes; }
      if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return H.json(400, { error: 'Type a question first.' });
      const skills = b.auto === true ? skillsFor(L.sql, me.username, msgs[msgs.length - 1].content) : [];   // Dec 24 2026: the person's own skills that fit this message (Plugins > Skills)
      notes += skillNote(skills);
      // Dec 19 2026: a long chat no longer stops with "too much text": the newest messages go, the oldest are left out (the question itself must still fit)
      if (msgs[msgs.length - 1].content.length > MAX_ONE) return H.json(400, { error: 'That is too much text for one chat. Shorten it or start a new chat.' });
      trimHistory(msgs);
      const prev = M.run.get(me.username);
      if (prev) { try { const r = (await rpcOn(L, W(prev), 'ai_read', { id: bare(prev), from: 1e9 })).data; if (!r.done) return H.json(429, { error: 'Your last question is still being answered. Wait for it or press Stop.' }); } catch (e) { /* that answer is gone */ } M.run.delete(me.username); }
      // Which computer answers: the one that has the model asked for; if both have it, the less busy one; pictures in a question go to the
      // Mac's picture reader. If that computer cannot answer now (making a video, not connected), the other answers with its own model.
      const asked = typeof b.model === 'string' ? b.model.slice(0, 120) : '', every = await models(L), showAll = wantsUncensored(L.sql, me), ms = safeLists(every, showAll), has = (w, m) => !!(ms[w] && (ms[w].models || []).some(x => x.name === m));
      let want = ms.mac || ms.pc ? (has('mac', asked) || has('pc', asked) ? asked : '') : asked;   // a hidden model that is asked for is not used
      const coder = !imgs.length && !(b.build === true && codeOk) && ms.mac && asksApp(msgs, b.page && typeof b.page === 'object' && !!b.page.html) ? ((ms.mac.models || []).find(x => /coder/i.test(x.name)) || {}).name : '';
      if (coder) want = coder;   // an app to build: the coding model, for this one answer
      const load = w => (ms[w] ? (ms[w].busy || 0) / Math.max(1, ms[w].max || 1) : 9);
      let order = imgs.length ? ['mac', 'pc'] : want && has('pc', want) && !has('mac', want) ? ['pc', 'mac'] : want && has('pc', want) && load('pc') < load('mac') ? ['pc', 'mac'] : !want && load('pc') < load('mac') ? ['pc', 'mac'] : ['mac', 'pc'];
      order = order.filter(w => ms[w] || (w === 'mac' && studioOnline(L)));
      if (!order.length) order = ['mac'];
      let r = null, w = order[0], last = null;
      const wants = b.auto === true, mi = media && wants ? mediaInfo(L) : null,   // only the website page (sends auto:true) can start what the AI makes; the Android app and old pages get plain chat
         canMake = { image: !!(mi && mi.ready && mi.image), video: !!(mi && mi.ready && mi.video) };   // which of make_picture / make_video the AI is given
      if (!media) notes += NO_MEDIA_OFF; else if (wants && !canMake.image && !canMake.video) notes += NO_MEDIA;
      notes += pageNote(b.page, b.desktop === true, b.surface === 'android');
      const canDesk = b.desktop === true && deskOk && b.desk === true, canComp = b.desktop === true && deskOk && b.comp === true;   // Dec 19 2026: plain Chat takes over the browser / the PC in TrivediAI Desktop (only for logins with the desktop helpers)
      const apps = wants ? await allowedFor(L, me, H, b.apps) : { apps: [], places: {} };   // Dec 20 2026: only apps this login has AND the person left switched on
      if (wants && booksOffer(me, b.apps)) { apps.apps.push(BOOKS_APP); apps.places[BOOKS_APP] = BOOKS_PLACE; }   // Dec 30 2026: the tool books_ask, answered by the page after the person presses Send (ai-books.js)
      const said = msgs.filter(m => m.role === 'user').map(m => m.content), draftOk = apps.apps.includes('mail') && draftAsked(said);   // e-mail drafts only when the person asks in chat
      const playOk = apps.apps.some(x => x === 'sonos' || x === 'spotify') && playAsked(said);   // the same rule again on the AI computer
      const prevD = draftOk && M.lastDraft.get(me.username);   // "make it shorter": the AI is told what its draft said (the page's history only holds the answer line)
      if (prevD && said.length > 1 && Date.now() - prevD.at < 3600e3) notes += '\n\nThe e-mail draft you saved last (call mail_draft again to change it): To: ' + (prevD.d.to || '(none)') + ' | Subject: ' + prevD.d.subject + '\n' + prevD.d.body.slice(0, 3000);
      const canBuild = b.build === true && codeOk;   // Dec 19 2026: only TrivediAI Desktop (it sends build:true when its Code mode is there) and only for logins that may build

      for (const x of order) {
        const use = modelFor(every, ms, x, want);
        if (use === null) { last = last || Object.assign(new Error('No AI model is available right now.'), { code: 503 }); continue; }
        const body = new TextEncoder().encode(JSON.stringify({ model: use, uncensored: showAll || undefined, media: canMake, build: canBuild, memory: memOn, schedule: wants && b.sched === true, tz: validTz(b.tz) ? b.tz : undefined, surface: ['desktop', 'web', 'android'].includes(b.surface) ? b.surface : undefined, desk: canDesk, comp: canComp, apps: apps.apps.length ? apps.places : undefined, play: playOk || undefined, messages: [{ role: 'system', content: SYSTEM + (canBuild ? '' : appNote(codeOk)) + notes }, ...msgs] }));
        try { r = (await rpcOn(L, x, 'ai_start', {}, body)).data; w = x; break; } catch (e) { last = e; if (![400, 503].includes(e.code)) throw e; }
      }
      if (!r) throw last;
      const id = tag(w, r.id);
      if (M.ans.size > 500) M.ans.clear();
      M.ans.set(id, me.username); M.run.set(me.username, id);
      const chat = chatId(b.chat);
      if (M.chatOf.size > 500) M.chatOf.clear(); if (chat) M.chatOf.set(id, chat);
      if (prevD && said.length > 1 && Date.now() - prevD.at < 3600e3) markPriv(L, me.username, chat);   // the last draft went into this question
      if (M.appsOn.size > 500) { M.appsOn.clear(); M.asked.clear(); } M.appsOn.set(id, apps.apps); if (M.tz.size > 500) M.tz.clear(); if (validTz(b.tz)) M.tz.set(id, b.tz);
      if (M.draft.size > 500) { M.draft.clear(); M.drafted.clear(); } if (draftOk) M.draft.set(id, { ok: true, typed: addressesIn(said.join(' ')) });
      if (M.act.size > 500) M.act.clear(); if (playOk) M.act.set(id, true);   // this question may change the music (never set by a scheduled task: those do not come through here)
      return H.json(200, { id, model: r.model, where: w, ...(skills.length ? { skills: skills.map(s => s.name) } : {}) });
    }
    // Desktop helpers (Dec 18 2026, widened Dec 19 2026): the TrivediAI Desktop app sends what it is looking at; the Mac's picture reader picks the one next
    // action. Browser mode sends the page (text, numbered elements, a screenshot). Computer mode (mode 'screen') sends a screenshot of the whole PC screen and
    // the open window titles; the answer is a click, typing or key press at 0-1000 coordinates. For the site owner and logins with the "aidesk" switch.
    // Two calls, because one request to the Mac may only wait 30 seconds and the model can take longer.
    if (p === '/api/tai/agent/step' && req.method === 'POST') {
      if (!deskOk) return H.json(403, { error: 'The desktop helpers are not turned on for your login. Ask the owner to turn it on.' });
      const b = await H.jbody(1700000), pg = b.page, task = typeof b.task === 'string' ? b.task.trim() : '';
      const mode = b.mode === undefined || b.mode === null || b.mode === 'browser' ? 'browser' : b.mode === 'screen' ? 'screen' : '';
      if (!mode) return H.json(400, { error: 'The mode must be browser or screen.' });
      if (!task) return H.json(400, { error: 'Say what you want done.' });
      if (task.length > 2000) return H.json(400, { error: 'The task is too long. Keep it under 2,000 letters.' });
      if (b.history !== undefined && !Array.isArray(b.history)) return H.json(400, { error: 'The history must be a list.' });
      const shot = b.shot === undefined || b.shot === null ? '' : b.shot;
      if (typeof shot !== 'string' || shot.length > 900000 || (shot && !/^[A-Za-z0-9+/]+={0,2}$/.test(shot))) return H.json(400, { error: 'The screenshot is not valid or is too big.' });
      const s = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
      let out;
      if (mode === 'screen') {
        const sc = b.screen;
        if (!sc || typeof sc !== 'object' || Array.isArray(sc)) return H.json(400, { error: 'The screen information is missing.' });
        if (!Number.isInteger(sc.width) || !Number.isInteger(sc.height) || sc.width < 100 || sc.height < 100 || sc.width > 20000 || sc.height > 20000) return H.json(400, { error: 'The screen size is not valid.' });
        if (sc.apps !== undefined && (!Array.isArray(sc.apps) || sc.apps.some(x => typeof x !== 'string'))) return H.json(400, { error: 'The open windows must be a list of titles.' });
        if (sc.focused !== undefined && sc.focused !== null && typeof sc.focused !== 'string') return H.json(400, { error: 'The window in front must be text.' });
        if (!shot) return H.json(400, { error: 'A screenshot of the screen is needed.' });
        const history = (b.history || []).filter(h => h && typeof h === 'object').slice(-30).map(h => ({ do: s(h.do, 20), x: Number.isInteger(h.x) ? h.x : null, y: Number.isInteger(h.y) ? h.y : null, text: s(h.text, 300), keys: s(h.keys, 40), name: s(h.name, 100), direction: s(h.direction, 5), say: s(h.say, 300), result: s(h.result, 300) }));
        out = { mode, task, history, shot, screen: { width: sc.width, height: sc.height, apps: (sc.apps || []).slice(0, 40).map(x => x.slice(0, 120)), focused: s(sc.focused, 200) } };
      } else {
        if (!pg || typeof pg !== 'object' || Array.isArray(pg) || typeof pg.url !== 'string') return H.json(400, { error: 'The page information is missing.' });
        if (pg.elements !== undefined && (!Array.isArray(pg.elements) || pg.elements.some(x => typeof x !== 'string'))) return H.json(400, { error: 'The page elements must be a list of lines.' });
        if (pg.title !== undefined && typeof pg.title !== 'string') return H.json(400, { error: 'The page title must be text.' });
        if (pg.text !== undefined && typeof pg.text !== 'string') return H.json(400, { error: 'The page text must be text.' });
        const history = (b.history || []).filter(h => h && typeof h === 'object').slice(-30).map(h => ({ do: s(h.do, 20), ref: Number.isInteger(h.ref) ? h.ref : null, text: s(h.text, 300), url: s(h.url, 500), key: s(h.key, 20), say: s(h.say, 300), result: s(h.result, 300) }));
        const page = { url: s(pg.url, 1000), title: s(pg.title, 300), text: s(pg.text, 6000), tooltip: s(pg.tooltip, 300), elements: (pg.elements || []).slice(0, 300).map(x => x.slice(0, 300)) };
        out = { mode, task, history, page, shot };
      }
      const r = (await studioRpc(L, 'agent_start', WHO, new TextEncoder().encode(JSON.stringify(out)))).data;
      if (M.agent.size > 500) M.agent.clear();
      M.agent.set(String(r.id), me.username);
      return H.json(200, { id: r.id });
    }
    if (p === '/api/tai/agent/read' && req.method === 'GET') {
      if (!deskOk) return H.json(403, { error: 'The desktop helpers are not turned on for your login. Ask the owner to turn it on.' });
      const id = String(url.searchParams.get('id') || '');
      if (M.agent.get(id) !== me.username) return H.json(404, { error: 'That step is no longer available. Try again.' });
      const r = (await studioRpc(L, 'agent_read', { ...WHO, id })).data;
      const out = { done: !!r.done };
      if (r.action) out.action = r.action;
      if (r.error) out.error = String(r.error);
      return H.json(200, out);
    }
    if (p === '/api/tai/part' && req.method === 'GET') {
      const id = String(url.searchParams.get('id') || '');
      if (M.ans.get(id) !== me.username) return H.json(404, { error: 'That answer is no longer available. Ask again.' });
      const r = (await rpcOn(L, W(id), 'ai_read', { id: bare(id), from: Math.max(0, Number(url.searchParams.get('from')) || 0), memFrom: M.memN.get(id) || 0 })).data;
      const memChips = Array.isArray(r.mem) && r.mem.length ? applyOps(L.sql, me.username, r.mem, M.chatOf.get(id)) : [];   // remember / forget calls of the AI: saved in the person's own memory
      if (memChips.length || r.memNext) { if (M.memN.size > 500) M.memN.clear(); M.memN.set(id, Number(r.memNext) || (M.memN.get(id) || 0) + (r.mem || []).length); }
      if (r.done) { if (M.run.get(me.username) === id) M.run.delete(me.username); }
      const make = media ? cleanMake(r.make) : null;   // the AI chose to make a picture or video: the page starts that job (only when this login may make them)
      const offNote = !media && r.done && cleanMake(r.make) && !String(r.text || '').includes(MEDIA_OFF) ? MEDIA_OFF : '';   // it tried anyway: say why nothing was made
      const schedule = cleanSchedule(r.schedule);   // the AI chose to schedule a task: the page keeps it (it knows the person's time zone and chat)
      const use = cleanUse(r.use, { browser: deskOk, computer: deskOk });   // the AI chose to take over the browser or the PC: the desktop app starts that task (only when this login may use the helpers)
      const build = codeOk ? cleanBuild(r.build) : null;   // the AI chose to build a website: the desktop app starts Code mode (only when this login may build)
      let src = null;   // Dec 20 2026: the AI asked to look something up in one of the person's apps: run it as them (read only), hand the short text back to the Mac, show a source chip
      if (r.ask && typeof r.ask === 'object' && Number.isInteger(r.ask.n) && !r.done) {
        const key = id + ':' + r.ask.n;
        if (!M.asked.has(key)) {
          const tool = String(r.ask.tool || ''), isDraft = tool === 'mail_draft';
          M.asked.set(key, isDraft ? 2 : 1); const done = [...M.asked].filter(([k, v]) => k.startsWith(id + ':') && v === 1).length;   // drafts are counted on their own
          if (CONNECT_TOOLS[tool]) markPriv(L, me.username, M.chatOf.get(id));
          const on = M.appsOn.get(id) || [], max = on.some(x => CONNECT_APPS[x]) ? MAX_LOOKUPS + 2 : MAX_LOOKUPS;   // "how's my day" needs the calendar, the unread list and then a message or two
          let res;
          if (tool === BOOKS_TOOL) res = booksAsked(M, me, id, r.ask, on, done > max);   // Dec 30 2026: null = the person's page answers it (POST /api/tai/tool), not this server
          else if (isDraft && (M.drafted.get(id) || 0) >= MAX_DRAFTS) res = { ok: false, text: 'No more drafts are allowed for this answer.' };
          else if (!isDraft && done > max) res = { ok: false, text: 'No more lookups are allowed for this answer. Answer now with what you have.' };
          else { if (isDraft) M.drafted.set(id, (M.drafted.get(id) || 0) + 1); res = await runLookup(L, me, H, on, tool, r.ask.args, M.tz.get(id), M.draft.get(id), M.act.get(id) === true); }
          if (res) {   // (Dec 30 2026: a books question has no result yet)
          if (res.draft) M.lastDraft.set(me.username, { at: Date.now(), d: res.draft });
          try { await rpcOn(L, W(id), 'ai_tool', { id: bare(id), n: r.ask.n, result: res.text.slice(0, 6000) }); } catch (e) { /* the Mac stopped waiting */ }
          if (res.ok && res.src) src = res.src;
          }
        }
      }
      const bk = r.done ? null : booksPending(M, id, me);   // Dec 30 2026: a books question waits for the person's page
      return H.json(200, { ...(src ? { src } : {}), ...(bk ? { ask: bk } : {}), text: (r.text || '') + offNote, next: r.next || 0, done: !!r.done, ...(r.error ? { error: r.error } : {}), ...(make ? { make } : {}), ...(build ? { build } : {}), ...(use ? { use } : {}), ...(schedule ? { schedule } : {}), ...(memChips.length ? { mem: memChips } : {}), stats: r.stats || {}, thinking: !!r.thinking, ...(r.status ? { status: String(r.status).slice(0, 200) } : {}) });   // no empty "error": the Android app treats any "error" key as a failure ("Error 200", Dec 19 2026)
    }
    if (p === '/api/tai/tool' && req.method === 'POST') {   // Dec 30 2026: the page's answer to a waiting books question (only that tool; ai-books.js)
      const b = await H.jbody(20000), id = String(b.id || '');
      return booksTool(M, me, H, b, () => markPriv(L, me.username, M.chatOf.get(id)), result => rpcOn(L, W(id), 'ai_tool', { id: bare(id), n: b.n, result }));
    }
    if (p.startsWith('/api/tai/code')) {   // Code mode (Dec 16 2026): the site owner asks the Mac AI to change one of his projects; live only when he presses Make it live
      if (!me.admin) return H.json(403, { error: 'Code mode is only for the site owner.' });
      if (p === '/api/tai/code' && req.method === 'POST') {
        const b = await H.jbody(20000), ask = String(b.ask || '').trim();
        if (ask.length < 8) return H.json(400, { error: 'Say what you want changed.' });
        if (ask.length > 4000) return H.json(400, { error: 'That is too long. Keep it under 4,000 letters.' });
        return H.json(200, (await studioRpc(L, 'code_new', WHO, new TextEncoder().encode(JSON.stringify({ ask, project: String(b.project || '').slice(0, 20), shots: Math.max(0, Math.min(6, Number(b.shots) || 0)), docs: Math.max(0, Math.min(6, Number(b.docs) || 0)) })))).data);
      }
      if (p === '/api/tai/code/upload' && req.method === 'POST') {   // a screenshot for the change (up to 6), in 4 MB pieces
        const job = jobId(url.searchParams.get('job')), kind = /^(shot|doc)\d{1,2}$/.test(url.searchParams.get('kind') || '') ? url.searchParams.get('kind') : '';
        if (!kind) return H.json(400, { error: 'Bad request' });
        const offset = Number(url.searchParams.get('offset')) || 0, total = Number(url.searchParams.get('total')) || 0, bytes = new Uint8Array(await req.arrayBuffer());
        if (bytes.length > 4 * 1024 * 1024 + 1024) return H.json(413, { error: 'Too big a piece.' });
        return H.json(200, (await studioRpc(L, 'write', { ...WHO, job, kind, name: fname(url.searchParams.get('name')), offset, total }, bytes)).data);
      }
      if (p === '/api/tai/code/start' && req.method === 'POST') { const b = await H.jbody(); return H.json(200, (await studioRpc(L, 'start', { ...WHO, job: jobId(b.job) })).data); }
      if (p === '/api/tai/code/view' && req.method === 'GET') {   // before / after picture of a page the change touched (taken on the Mac with sample data)
        const k = url.searchParams.get('kind') || '';
        return /^(r\d{1,2})?((before|after)[1-6]|(shot|doc)\d{1,2})$|^p\d{1,3}(before|after)[1-6]$/.test(k) ? await sendFile(L, req, jobId(url.searchParams.get('job')), k, false, 'read', WHO) : H.json(400, { error: 'Bad request' });
      }
      if (p === '/api/tai/code/list' && req.method === 'GET') return H.json(200, (await studioRpc(L, 'code_list', WHO)).data);
      if (p === '/api/tai/code/job' && req.method === 'GET') return H.json(200, (await studioRpc(L, 'code_job', { ...WHO, job: jobId(url.searchParams.get('job')), diff: url.searchParams.get('diff') === '1' })).data);
      if (p === '/api/tai/code/act' && req.method === 'POST') {
        const b = await H.jbody(20000), act = String(b.act || '');
        if (!['live', 'discard', 'more', 'delete'].includes(act)) return H.json(400, { error: 'Bad request' });
        return H.json(200, (await studioRpc(L, 'code_act', { ...WHO, job: jobId(b.job) }, new TextEncoder().encode(JSON.stringify({ act, ask: String(b.ask || '').slice(0, 2000), shots: Math.max(0, Math.min(6, Number(b.shots) || 0)), docs: Math.max(0, Math.min(6, Number(b.docs) || 0)) })))).data);
      }
      if (p === '/api/tai/code/cancel' && req.method === 'POST') { const b = await H.jbody(); return H.json(200, (await studioRpc(L, 'cancel', { ...WHO, job: jobId(b.job) })).data); }
      return H.json(404, { error: 'Not found' });
    }
    if (p.startsWith('/api/tai/ad') || p.startsWith('/api/tai/brand')) {   // Ad Maker and its brand kit: the site owner only, for now
      if (!media) return H.json(403, { error: MEDIA_OFF });
      // a new login under the name of a deleted one must not see the old brand kit before the Mac has removed it (account-delete.js)
      if (!me.admin && (pendingFor(L, me.username, 'mac') || pendingFor(L, me.aiName || me.username, 'mac'))) return H.json(503, { error: 'Old files under this name are still being removed from the AI computer. Try again later.' });
      const piece = async () => { const bytes = new Uint8Array(await req.arrayBuffer()); return bytes; };
      if (p === '/api/tai/ad' && req.method === 'POST') {
        const b = await H.jbody(40000), script = String(b.script || '').trim();
        if (script.length < 10) return H.json(400, { error: 'Paste the script of the ad (what it should say or show).' });
        if (script.length > 6000) return H.json(400, { error: 'That script is too long. Keep it under 6,000 letters.' });
        const no = checkPrompt(script); if (no) return refused(L, me, H, no, 'ad');
        const body = new TextEncoder().encode(JSON.stringify({ script, shape: ['tall', 'wide', 'square'].includes(b.shape) ? b.shape : 'tall', length: Math.max(8, Math.min(180, Number(b.length) || 30)), voice: ['man', 'woman', 'upload', 'none'].includes(b.voice) ? b.voice : 'woman', pics: Math.max(0, Math.min(8, Number(b.pics) || 0)), photos: b.photos === 'still' ? 'still' : 'move', ...(b.style === 'cinema' || b.style === 'normal' ? { style: b.style } : {}) }));   // style: Cinematic (home/agent/cinema.py); none = the Mac looks for the word in the request (the Android app)
        const r = (await studioRpc(L, 'ad_new', WHO, body)).data;
        L.log(me.username, 'TrivediAI: asked the Mac to plan an ad');
        return H.json(200, r);
      }
      if (p === '/api/tai/ad/upload' && req.method === 'POST') {
        const job = jobId(url.searchParams.get('job')), offset = Number(url.searchParams.get('offset')), total = Number(url.searchParams.get('total'));
        if (!job || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(total) || total < 1 || total > MAX_SRC) return H.json(400, { error: 'That file is too big or the upload went wrong.' });
        const bytes = await piece(); if (!bytes.length || bytes.length > MAX_UP || offset + bytes.length > total) return H.json(400, { error: 'Bad upload piece' });
        const kind = /^pic[1-8]$/.test(url.searchParams.get('kind') || '') ? url.searchParams.get('kind') : 'voice';   // the recording, or one of up to 8 scene pictures
        return H.json(200, (await studioRpc(L, 'write', { ...WHO, job, kind, name: fname(url.searchParams.get('name')), offset, total }, bytes)).data);
      }
      if (p === '/api/tai/ad/start' && req.method === 'POST') { const b = await H.jbody(); return H.json(200, (await studioRpc(L, 'start', { ...WHO, job: jobId(b.job) })).data); }
      if (p === '/api/tai/ad/job' && req.method === 'GET') return H.json(200, (await studioRpc(L, 'ad_job', { ...WHO, job: jobId(url.searchParams.get('job')) })).data);
      if (p === '/api/tai/ad/go' && req.method === 'POST') {
        const b = await H.jbody(120000), scenes = Array.isArray(b.scenes) ? b.scenes.slice(0, 40).map(x => ({ say: String((x && x.say) || '').slice(0, 600), show: String((x && x.show) || '').slice(0, 600), caption: String((x && x.caption) || '').slice(0, 60), seconds: Number(x && x.seconds) || 4, photo: /^[pugfi]\d{1,3}$/.test(String((x && x.photo) || '')) ? String(x.photo) : '', ...(['wide', 'medium', 'close'].includes(x && x.size) ? { size: x.size } : {}), ...(['in', 'out', 'side', 'still'].includes(x && x.move) ? { move: x.move } : {}), ...(x && x.turn === true ? { turn: true } : {}) })) : [];
        if (!scenes.length) return H.json(400, { error: 'Keep at least one scene.' });
        const no = checkPrompt(...scenes.flatMap(x => [x.say, x.show, x.caption])); if (no) return refused(L, me, H, no, 'ad');
        return H.json(200, (await studioRpc(L, 'ad_go', WHO, new TextEncoder().encode(JSON.stringify({ job: jobId(b.job), scenes, photos: ['move', 'still'].includes(b.photos) ? b.photos : undefined })))).data);
      }
      if (p === '/api/tai/ad/cancel' && req.method === 'POST') { const b = await H.jbody(); return H.json(200, (await studioRpc(L, 'cancel', { ...WHO, job: jobId(b.job) })).data); }
      const kq = url.searchParams.get('kind') || '', kind = ['logo', 'end', 'music'].includes(kq) || /^photo:[pgfi]\d{1,3}$/.test(kq) ? kq : '';
      if (p === '/api/tai/brand/site' && req.method === 'POST') {   // read the business's links into the brand kit (done on the Mac): website, or name and city, or any links (Dec 18 2026)
        const b = await H.jbody(), site = String(b.url || '').trim();
        if (site.length < 3 || site.length > 2000) return H.json(400, { error: 'Type your website (like yourbusiness.com), or your business name and city.' });
        L.log(me.username, 'TrivediAI: brand kit from business links');
        return H.json(200, (await studioRpc(L, 'brand_site', { ...WHO, url: site })).data);
      }
      if (p === '/api/tai/brand/answer' && req.method === 'POST') {   // "Is this yours?" Yes/No for a found link, or a photo on/off
        const b = await H.jbody(), kindA = ['website', 'maps', 'facebook', 'instagram'].includes(b.kind) ? b.kind : '', photo = /^[pgfi]\d{1,3}$/.test(String(b.photo || '')) ? String(b.photo) : '';
        if (!kindA && !photo) return H.json(400, { error: 'Bad request' });
        return H.json(200, (await studioRpc(L, 'brand_answer', photo ? { ...WHO, photo, on: !!b.on } : { ...WHO, kind: kindA, use: !!b.use })).data);
      }
      if (p === '/api/tai/brand' && req.method === 'GET') return H.json(200, (await studioRpc(L, 'brand_info', WHO)).data);
      if (p === '/api/tai/brand/upload' && req.method === 'POST') {
        if (!['logo', 'end', 'music'].includes(kind)) return H.json(400, { error: 'Bad upload' });
        const offset = Number(url.searchParams.get('offset')), total = Number(url.searchParams.get('total'));
        if (!kind || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(total) || total < 1 || total > 512 * 1024 * 1024) return H.json(400, { error: 'That file is too big (512 MB at most) or the upload went wrong.' });
        const bytes = await piece(); if (!bytes.length || bytes.length > MAX_UP || offset + bytes.length > total) return H.json(400, { error: 'Bad upload piece' });
        return H.json(200, (await studioRpc(L, 'brand_write', { ...WHO, kind, name: fname(url.searchParams.get('name')), offset, total }, bytes)).data);
      }
      if (p === '/api/tai/brand/file' && req.method === 'GET') return kind ? await sendFile(L, req, '', kind, false, 'brand_read', WHO) : H.json(400, { error: 'Bad request' });
      if (p === '/api/tai/brand/delete' && req.method === 'POST') { const b = await H.jbody(); return H.json(200, (await studioRpc(L, 'brand_delete', { ...WHO, kind: ['logo', 'end', 'music', 'site'].includes(b.kind) ? b.kind : '' })).data); }
      return H.json(404, { error: 'Not found' });
    }
    if (p.startsWith('/api/tai/media') || p === '/api/tai/file' || p === '/api/tai/doc') {   // pictures and video: only logins with the box ticked; documents (Word, Excel, PowerPoint, PDF): everyone with TrivediAI
      // A person without the pictures box can still see, cancel and download their own documents (the Mac only answers for the asker's own jobs).
      if (!media && !['/api/tai/doc', '/api/tai/media/job', '/api/tai/media/cancel', '/api/tai/file'].includes(p)) return H.json(403, { error: MEDIA_OFF });
      if (p === '/api/tai/doc' && req.method === 'POST') {
        const b = await H.jbody(120000), prompt = String(b.prompt || '').trim(), kind = ['auto', 'word', 'excel', 'powerpoint', 'pdf'].includes(b.kind) ? b.kind : 'auto';
        if (!prompt) return H.json(400, { error: 'Say what document to make.' });
        if (prompt.length > 6000) return H.json(400, { error: 'That is too long. Keep it under 6,000 letters.' });
        const context = String(b.context || '').slice(0, 60000);   // the words of files he attached (read in his browser)
        const r = (await rpcOn(L, 'mac', 'doc_new', { ...WHO, prompt, kind, context })).data;
        L.log(me.username, 'TrivediAI: asked the Mac for a document (' + kind + ')');
        return H.json(200, r);
      }
      if (p === '/api/tai/media' && req.method === 'POST') {
        const b = await H.jbody(60000), mode = b.mode === 'video' ? 'video' : b.mode === 'image' ? 'image' : '', prompt = String(b.prompt || '').trim();
        if (!mode) return H.json(400, { error: 'Choose picture or video.' });
        if (!prompt) return H.json(400, { error: 'Say what to make.' });
        const no = checkPrompt(prompt, b.change); if (no) return refused(L, me, H, no, mode);
        const editUp = mode === 'video' && !!b.editUp && !!b.source && !b.from;   // Dec 22 2026: the person's OWN video, uploaded next, is changed in place
        if (editUp && !(studioOnline(L) && ((studioInfo(L) || {}).media || {}).videoEdit)) return H.json(503, { error: 'The Mac cannot change your own videos right now. Try again later.' });
        if (prompt.length > 6000) return H.json(400, { error: 'That is too long. Keep it under 6,000 letters.' });   // was 2,000 (owner, Dec 16 2026: a 6-scene video script did not fit)
        // Which computer makes it (Dec 18 2026): a new picture (no photo of his) on the PC when it is connected and has a picture model;
        // pictures from his photo (the "same person" model), videos and "Change this" of a Mac result on the Mac. If the right one is off, the other.
        const from = jobId(b.from), pm = (studioInfo(L, 'pc') || {}).media || {}, mm = (studioInfo(L) || {}).media || {};
        const can = (w, m) => (w === 'pc' ? (m === 'image' ? !!pm.image : !!pm.video) : studioOnline(L) && (m === 'image' ? mm.image !== false : mm.video !== false));
        // PC_PICTURES = "off" in wrangler.toml [vars] (Dec 18 2026 7:55 pm: the PC's first pictures got stuck, 32 GB of memory is too tight for
        // the picture model as it loads now): new pictures go to the Mac; the PC still answers chat. Remove the var when PC pictures are fast.
        const pcPics = !(L.env && L.env.PC_PICTURES === 'off');
        const w = from ? W(from) : editUp ? 'mac' : pcPics && mode === 'image' && !b.source && can('pc', 'image') ? 'pc' : can('mac', mode) || !can('pc', mode) ? 'mac' : 'pc';
        const r = tagJob(w, (await rpcOn(L, w, 'media_new', { ...WHO, mode, prompt, shape: ['wide', 'square', 'tall'].includes(b.shape) ? b.shape : 'auto', seconds: Math.max(1, Math.min(60, Number(b.seconds) || 5)), source: !!b.source, from: bare(from), change: from || editUp ? String(b.change || '').slice(0, 1000) : '', ...(editUp ? { editUp: true } : {}) })).data);
        L.log(me.username, 'TrivediAI: asked the ' + (w === 'pc' ? 'PC' : 'Mac') + ' for a ' + (mode === 'video' ? 'video' : 'picture'));
        return H.json(200, r);
      }
      if (p === '/api/tai/media/upload' && req.method === 'POST') {
        const job = jobId(url.searchParams.get('job')), offset = Number(url.searchParams.get('offset')), total = Number(url.searchParams.get('total'));
        if (!job || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(total) || total < 1 || total > MAX_SRC) return H.json(400, { error: 'That file is too big (2 GB at most) or the upload went wrong.' });
        const bytes = new Uint8Array(await req.arrayBuffer());
        if (!bytes.length || bytes.length > MAX_UP || offset + bytes.length > total) return H.json(400, { error: 'Bad upload piece' });
        const kind = /^source[2-8]$/.test(url.searchParams.get('kind') || '') ? url.searchParams.get('kind') : 'source';   // up to 8 pictures; each starts a part of the video
        return H.json(200, (await rpcOn(L, W(job), 'write', { ...WHO, job: bare(job), kind, name: fname(url.searchParams.get('name')), offset, total }, bytes)).data);
      }
      if (p === '/api/tai/media/start' && req.method === 'POST') { const b = await H.jbody(), job = jobId(b.job); return H.json(200, tagJob(W(job), (await rpcOn(L, W(job), 'start', { ...WHO, job: bare(job) })).data)); }
      if (p === '/api/tai/media/job' && req.method === 'GET') { const job = jobId(url.searchParams.get('job')); return H.json(200, tagJob(W(job), (await rpcOn(L, W(job), 'media_job', { ...WHO, job: bare(job) })).data)); }
      if (p === '/api/tai/media/cancel' && req.method === 'POST') { const b = await H.jbody(), job = jobId(b.job); return H.json(200, tagJob(W(job), (await rpcOn(L, W(job), 'cancel', { ...WHO, job: bare(job) })).data)); }
      if (p === '/api/tai/file' && req.method === 'GET') {
        const k = url.searchParams.get('kind'), job = jobId(url.searchParams.get('job'));
        await rpcOn(L, W(job), 'media_job', { ...WHO, job: bare(job) });   // only TrivediAI's own pictures and videos (never a Studio face swap), and only the asker's
        return await sendFile(L, req, bare(job), ['source', 'pdf', 'preview', 'previewHtml'].includes(k) ? k : 'result', url.searchParams.get('dl') === '1', 'read', WHO, W(job));
      }
      return H.json(404, { error: 'Not found' });
    }
    if (p === '/api/tai/stop' && req.method === 'POST') {
      const b = await H.jbody(), id = String(b.id || '');
      if (M.ans.get(id) !== me.username) return H.json(200, { ok: true });
      await rpcOn(L, W(id), 'ai_stop', { id: bare(id) }); return H.json(200, { ok: true });
    }
  } catch (e) {
    if (!media && ['/api/tai/media/job', '/api/tai/media/cancel', '/api/tai/file'].includes(p)) return H.json(403, { error: MEDIA_OFF });   // a login without the pictures box only reaches its own documents
    return fail(H, e);
  }
  return H.json(404, { error: 'Not found' });
}
