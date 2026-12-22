// Looks at the owner's pages the way the "Trivedi" iPhone / iPad app (WKWebView) and Safari show them.
// Made-up users and data only, on a local copy of the website (cloud/test/harness.mjs). Nothing touches trivedipos.com.
//   bash cloud/build-public.sh && (cd pdfstudio && npm ci && node build.mjs)
//   node --import ./cloud/test/hooks.mjs cloud/test/webkit/qa-webkit.mjs <out-folder>
// ENGINE=webkit (default) | chromium. PW_DIR = folder holding node_modules/playwright (default /opt/npm-tools).
// DEVICES=ip15,se,max,ipad,ipadpro  ORIENT=p,l  MODES=web,app  PARTS=account,ledger,ai,pdf,private
// Playwright cannot show the iPhone's notch: env(safe-area-inset-*) is swapped for variables that this script sets.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { start } from '../harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const pwReq = createRequire(path.join(process.env.PW_DIR || '/opt/npm-tools', 'node_modules') + '/');
const playwright = pwReq('playwright');
const WebSocket = createRequire('/opt/npm-tools/node_modules/')('ws');
const psReq = createRequire(path.join(root, 'pdfstudio/package.json'));
const { PDFDocument, StandardFonts, rgb } = psReq('pdf-lib');
globalThis.window = globalThis;
await import('../../../ledger/app/vault.js'); const V = globalThis.LDVault;

const ENGINE = process.env.ENGINE || 'webkit';
if (ENGINE === 'webkit') process.env.QA_PLAIN_COOKIES = '1';
const OUT = path.resolve(process.argv[2] || '/tmp/qa-webkit'); fs.mkdirSync(OUT, { recursive: true });
const want = (name, all) => (process.env[name] ? process.env[name].split(',') : all);
const PW = 'correct horse battery';

const DEVICES = {
  ip15: { w: 390, h: 844, top: 59, bottom: 34, side: 59, phone: true },
  se: { w: 375, h: 667, top: 20, bottom: 0, side: 0, phone: true },
  max: { w: 430, h: 932, top: 62, bottom: 34, side: 62, phone: true },
  ipad: { w: 820, h: 1180, top: 24, bottom: 20, side: 0, phone: false },
  ipadpro: { w: 1024, h: 1366, top: 24, bottom: 20, side: 0, phone: false },
};
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const UA_IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const UA_APP = d => (d.phone ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)' : 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X)') + ' AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 TrivediApp/1.0';

// ---------------- servers ----------------
const safeArea = s => s.replace(/env\(\s*safe-area-inset-(top|bottom|left|right)\s*(,\s*0(px)?\s*)?\)/g, 'var(--qa-sa-$1,0px)');
const TEXT = /\.(css|html|js)$/;
function copyWithSafeArea(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyWithSafeArea(a, b);
    else if (TEXT.test(e.name) && !/vendor|\.min\./.test(a)) fs.writeFileSync(b, safeArea(fs.readFileSync(a, 'utf8')).replace("p.style.font = '-apple-system-body'", "p.style.font = (window.__qaBody || 17) + 'px sans-serif'"));
    else fs.copyFileSync(a, b);
  }
}
const siteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-site-'));
copyWithSafeArea(path.join(root, 'cloud/public'), siteDir);
const h = await start({ publicDir: siteDir });
await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
for (const [u, name, admin, extra] of [['owner@example.com', 'Test Owner', true], ['pat@example.com', 'Pat Sample', false], ['two@example.com', 'Terry Twostep', false, { tfa: { method: 'app', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', trusted: [] } }]]) {
  const nv = await V.newVault(PW), user = { username: u, email: u, name, admin, created: new Date().toISOString(), vault: nv.vault, ...extra };
  ledger.setPw(user, await V.authFor(u, PW)); ledger.setRec(user, await V.recAuthFor(u, nv.recovery)); ledger.saveUser(user);
}
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = ledger.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); ledger.setCfg(C); }
const today = new Date().toISOString().slice(0, 10);
const aiPc = await new Promise(res => {
  const ws = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
  ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(() => res(ws), 200); });
  ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.t !== 'job') return; ws.send(JSON.stringify({ t: 'done', id: m.id, result: { kind: 'receipt', vendor: 'Sample Flour Co', date: today, total: 158.09, tax: 10.34, number: 'R-10482', memo: '', payer: '', items: [{ description: 'Bread flour', amount: 96 }, { description: 'Cane sugar', amount: 37.5 }], category: 'Office Supplies' } })); });
});

// PdfStudio: the built web app, its real e-signature worker with pretend storage and mail, pretend sign-in.
const psWeb = path.join(root, 'pdfstudio/dist-web/app');
let psUrl = '';
if (fs.existsSync(psWeb)) {
  const { makeEnv } = await import('../../../pdfstudio/scripts/_esign-env.mjs');
  const { handleEsign } = await import('../../../pdfstudio/worker/esign.js');
  const { env } = makeEnv();
  const OWNER = { user: { id: 'u1', username: 'sam', role: 'admin' } };
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png' };
  const srv = http.createServer(async (q, r) => {
    const p = decodeURIComponent(q.url.split('?')[0]);
    try {
      if (p.startsWith('/pdfstudio/api/esign/')) {
        const chunks = []; for await (const c of q) chunks.push(c);
        const body = Buffer.concat(chunks);
        const req = new Request('http://127.0.0.1' + p, { method: q.method, headers: { 'cf-connecting-ip': '198.51.100.9', 'content-type': q.headers['content-type'] || 'application/json', origin: 'http://127.0.0.1' }, body: ['GET', 'HEAD'].includes(q.method) || !body.length ? undefined : body });
        const route = 'esign/' + p.slice('/pdfstudio/api/esign/'.length);
        const res = await handleEsign(req, env, new URL(req.url), route, async () => OWNER, { waitUntil: () => {} });
        r.writeHead(res.status, Object.fromEntries(res.headers)); return r.end(Buffer.from(await res.arrayBuffer()));
      }
      if (p.startsWith('/pdfstudio/api/')) {
        r.writeHead(200, { 'content-type': 'application/json' });
        if (p.endsWith('/me')) return r.end('{"user":{"username":"sam","role":"admin"}}');
        if (p.endsWith('/files')) return r.end(JSON.stringify({ files: [{ id: 'a'.repeat(16), name: 'Cloud lease.pdf', size: 20480, rev: 1, updatedAt: Date.now() - 864e5 }], used: 20480, quota: 1e9 }));
        return r.end('{}');
      }
      if (p === '/account-bar.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end("(function(){var s=document.getElementById('acctSlot');if(s){var b=document.createElement('button');b.textContent='S';b.style.cssText='width:36px;height:36px;border-radius:50%;border:0;background:#1f6fd1;color:#fff';s.appendChild(b);}})();"); }
      const f = path.join(psWeb, p === '/' ? 'index.html' : p);
      if (!f.startsWith(psWeb) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
      r.end(TEXT.test(f) && !/\.min\./.test(f) && !f.includes('ocr') && !f.includes('qpdf') ? safeArea(fs.readFileSync(f, 'utf8')) : fs.readFileSync(f));
    } catch (e) { console.error('ps server', e); r.writeHead(500); r.end(); }
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  psUrl = 'http://localhost:' + srv.address().port + '/';
} else console.log('NOTE: pdfstudio/dist-web is not built, PdfStudio is skipped');

// made-up PDFs: two ordinary pages, and a very large page (a site plan) that would pass the iPhone's canvas limit
async function makePdf(pages) {
  const d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica);
  pages.forEach(([w, h2], n) => { const p = d.addPage([w, h2]); p.drawRectangle({ x: w * 0.1, y: h2 * 0.4, width: w * 0.8, height: h2 * 0.2, color: rgb(0.2, 0.3, 0.8) }); p.drawText('Sample lease, page ' + (n + 1), { x: 40, y: h2 - 60, size: Math.round(w / 30), font }); });
  return [...await d.save()];
}
const pdfSmall = psUrl ? await makePdf([[612, 792], [612, 792]]) : null;
const pdfHuge = psUrl ? await makePdf([[5000, 7000]]) : null;

// ---------------- the looking-over that runs on every screen ----------------
const AUDIT = ({ inset }) => {
  const out = { issues: [] };
  const W = innerWidth, H = innerHeight;
  const vis = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 && r.bottom > 0 && r.right > 0 && r.top < H && r.left < W; };
  const name = e => (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + ' "' + (e.getAttribute('aria-label') || e.innerText || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 30) + '"');
  const add = (kind, what) => out.issues.push({ kind, what });
  const sw = document.documentElement.scrollWidth;
  if (sw > W + 1) add('sideways-scroll', 'page is ' + sw + 'px wide on a ' + W + 'px screen: ' + [...document.querySelectorAll('body *')].filter(e => vis(e) && e.getBoundingClientRect().right > W + 1).slice(0, 4).map(name).join(', '));
  const top = document.querySelector('dialog[open]:modal') || document.body;
  const iosText = el => { const t = (el.type || '').toLowerCase(); return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit', 'file', 'color', 'hidden', 'image', 'reset'].includes(t)) || el.isContentEditable; };
  if (W <= 1100) for (const e of top.querySelectorAll('input,textarea,select,[contenteditable=true]')) { if (!iosText(e) || !vis(e)) continue; const f = parseFloat(getComputedStyle(e).fontSize); if (f < 15.9) add('input-zoom', f.toFixed(1) + 'px ' + name(e)); }
  const acts = [...top.querySelectorAll('button,a[href],input,select,textarea,[role=button]')].filter(vis);
  for (const e of acts) {
    const r = e.getBoundingClientRect();
    const at = document.elementFromPoint(Math.min(W - 1, Math.max(0, r.left + r.width / 2)), Math.min(H - 1, Math.max(0, r.top + r.height / 2)));
    if (!at || !(at === e || e.contains(at) || at.contains(e))) continue;                       // covered or scrolled away
    let fixed = false; for (let n = e; n && n !== document.body; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') fixed = true; }
    const scrolls = (() => { for (let n = e.parentElement; n; n = n.parentElement) { if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 4) return true; } return document.documentElement.scrollHeight > H + 4 && getComputedStyle(document.body).overflow !== 'hidden'; })();
    if (inset.bottom && r.bottom > H - inset.bottom + 2 && r.top < H && (fixed || !scrolls)) add('under-bottom-bar', name(e) + ' ends ' + Math.round(H - r.bottom) + 'px from the bottom, ' + inset.bottom + 'px is taken');
    if (inset.top && r.top < inset.top - 2 && (fixed || !scrolls)) add('under-notch', name(e) + ' starts ' + Math.round(r.top) + 'px from the top, ' + inset.top + 'px is taken');
    if (inset.left && (r.left < inset.left - 4 || r.right > W - inset.left + 4) && r.width < W * 0.5) add('under-side-notch', name(e));
    if ((r.right > W + 1 || r.left < -1) && !scrolls) add('cut-off', name(e));
    if (W <= 1100 && (r.width < 30 || r.height < 30) && e.tagName === 'BUTTON') add('small-target', Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + name(e));
  }
  const rgbOf = c => { const n = (c.match(/[\d.]+/g) || []).map(Number); return n.length < 3 || (n.length > 3 && n[3] < 0.5) ? null : 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2]; };
  // what colour shows at the middle of the screen, and what shows when the page is pulled past its edge
  let mid = null; for (let n = document.elementFromPoint(W / 2, H / 2); n && mid === null; n = n.parentElement) mid = rgbOf(getComputedStyle(n).backgroundColor);
  const canvas = rgbOf(getComputedStyle(document.documentElement).backgroundColor) ?? rgbOf(getComputedStyle(document.body).backgroundColor) ?? (/dark/.test(getComputedStyle(document.documentElement).colorScheme) && matchMedia('(prefers-color-scheme: dark)').matches ? 20 : 255);
  if (mid !== null && mid < 80 && canvas > 180) add('white-bounce', 'dark screen on a white page background (shows white when pulled past the edge)');
  if (mid !== null && mid < 80) {
    const f = [...top.querySelectorAll('select,input[type=date],input[type=time],input[type=month],input[type=file],input[type=checkbox],input[type=radio]')].filter(e => vis(e) && !/dark/.test(getComputedStyle(e).colorScheme));
    if (f.length) add('light-controls', 'dark screen without color-scheme:dark, phone controls show light: ' + f.slice(0, 3).map(name).join(', '));
  }
  for (const c of document.querySelectorAll('canvas')) if (c.width * c.height > 16777216 || c.width > 16384 || c.height > 16384) add('canvas-too-big', c.width + 'x' + c.height + ' ' + name(c));
  return out;
};

const results = [];
let shotNo = 0;
async function look(page, cfg, screen) {
  await page.waitForTimeout(350);
  const file = `${cfg.id}--${screen}.jpg`;
  let issues = [];
  try { issues = (await page.evaluate(AUDIT, { inset: cfg.inset })).issues; } catch (e) { issues = [{ kind: 'audit-failed', what: e.message.slice(0, 200) }]; }
  try { await page.screenshot({ path: path.join(OUT, file), type: 'jpeg', quality: 55 }); shotNo++; } catch (e) { /* no picture */ }
  const seen = new Set();
  issues = issues.filter(i => !seen.has(i.kind + i.what) && seen.add(i.kind + i.what));
  results.push({ cfg: cfg.id, screen, file, issues });
}
async function step(cfg, label, fn) {
  try { await fn(); } catch (e) { results.push({ cfg: cfg.id, screen: label, issues: [{ kind: 'step-failed', what: String(e.message || e).replace(/\x1b\[[0-9;]*m/g, '').slice(0, 300) }] }); console.log(`STEP FAILED ${cfg.id} ${label}: ${String(e.message).split('\n')[0]}`); }
}

// ---------------- pages ----------------
// Old Playwright (for the older iPhone engines) waits with eval, which the pages forbid, and never sees a button "hold still".
const until = async (page, fn, arg, { timeout = 20000 } = {}) => { const end = Date.now() + timeout; for (;;) { if (await page.evaluate(fn, arg).catch(() => false)) return; if (Date.now() > end) throw new Error('timed out waiting on the page'); await page.waitForTimeout(150); } };
const oldEngine = page => { if (!process.env.QA_BYPASS_CSP) return; const P = Object.getPrototypeOf(page.locator('body')); if (P.__old) return; P.__old = true; for (const k of ['click', 'tap']) { const f = P[k]; P[k] = function (o) { return f.call(this, { force: true, ...o }); }; } };
let browser;
// The iOS app's own helper (ios-suite/Resources/shim.js) with its "only on trivedipos.com" check taken out.
const shimFile = path.join(root, 'ios-suite/Resources/shim.js');
const SHIM = fs.existsSync(shimFile) ? fs.readFileSync(shimFile, 'utf8').replace(/if \(location\.protocol !== 'https:'[^\n]*\) return;/, '') : '';
async function open(cfg, { init, initArg, tool } = {}) {
  const d = cfg.dev;
  const size = cfg.land ? { width: d.h, height: d.w } : { width: d.w, height: d.h };
  const ctx = await browser.newContext({ viewport: size, hasTouch: true, ...(ENGINE !== 'firefox' ? { isMobile: true } : {}), deviceScaleFactor: 1, colorScheme: 'dark', acceptDownloads: true, bypassCSP: !!process.env.QA_BYPASS_CSP, ...(process.env.QA_BYPASS_CSP ? { reducedMotion: 'reduce' } : {}),   // old Playwright's waiting uses eval
    userAgent: cfg.app ? UA_APP(d) + (tool === 'pdf' ? ' PdfStudioIOS/1.0' : '') : d.phone ? UA_IPHONE : UA_IPAD });
  await ctx.addInitScript(({ sa, app }) => {
    const set = () => { const r = document.documentElement; if (!r) return false; for (const [k, v] of Object.entries(sa)) r.style.setProperty('--qa-sa-' + k, v + 'px'); if (app) { r.style.setProperty('--app-bottom-inset', '40px'); r.style.setProperty('--host-bottom-inset', '40px'); } return true; };
    if (!set()) new MutationObserver((m, o) => { if (set()) o.disconnect(); }).observe(document, { childList: true });
    if (app) window.trivediApp = { platform: 'ios', version: '1.0' };
  }, { sa: cfg.sa, app: cfg.app });
  if (cfg.app && SHIM) await ctx.addInitScript({ content: `window.__app=[];if(!window.webkit)window.webkit={};if(!window.webkit.messageHandlers)window.webkit.messageHandlers={trivedi:{postMessage:m=>window.__app.push(m)}};window.__trivediTool=${JSON.stringify(tool || 'page')};window.__trivediVersion='1.0';` + SHIM });
  if (init) await ctx.addInitScript(init, initArg);
  const page = await ctx.newPage();
  oldEngine(page);
  page.setDefaultTimeout(9000);
  page.on('pageerror', e => results.push({ cfg: cfg.id, screen: 'errors', issues: [{ kind: 'page-error', what: (page.url().replace(/^https?:\/\/[^/]+/, '') + ' ' + e.message).slice(0, 300) }] }));
  page.on('console', m => { if (m.type() === 'error' && !/status of 40[0-9]|Failed to load resource/.test(m.text())) results.push({ cfg: cfg.id, screen: 'errors', issues: [{ kind: 'console-error', what: (page.url().replace(/^https?:\/\/[^/]+/, '') + ' ' + m.text()).slice(0, 300) }] }); });
  return { ctx, page };
}
const q = cfg => (cfg.app ? '?inapp=1' : '');
async function signIn(page, user, next = '/account') {
  await page.goto(h.url + '/signin?next=' + encodeURIComponent(next));
  await page.locator('#user').fill(user); await page.locator('#pw').fill(PW); await page.locator('#go').click();
}

async function accountPart(cfg) {
  const { ctx, page } = await open(cfg);
  await step(cfg, 'signin', async () => { await page.goto(h.url + '/signin' + q(cfg)); await page.locator('#user').waitFor(); await look(page, cfg, 'signin'); await page.locator('#user').focus(); await look(page, cfg, 'signin-typing'); });
  await step(cfg, 'signin-twostep', async () => { await signIn(page, 'two@example.com'); await page.waitForTimeout(1500); await look(page, cfg, 'signin-twostep'); });
  await step(cfg, 'account', async () => { await ctx.clearCookies(); await signIn(page, 'pat@example.com', '/account' + q(cfg)); await page.waitForURL(/\/account/); await page.waitForSelector('#myApps .appnm'); await page.waitForTimeout(600); await look(page, cfg, 'account'); await page.evaluate(() => scrollTo(0, 99999)); await look(page, cfg, 'account-bottom'); });
  await step(cfg, 'delete', async () => {
    await page.goto(h.url + '/delete-account' + q(cfg)); await page.getByRole('button', { name: 'Continue' }).waitFor(); await look(page, cfg, 'delete-account');
    await page.getByRole('button', { name: 'Continue' }).click(); await page.locator('#self input').first().waitFor(); await look(page, cfg, 'delete-confirm');
  });
  await ctx.close();
}

let booksMade = false;
async function ledgerPart(cfg) {
  const { ctx, page } = await open(cfg, { tool: 'ledger' });
  const ready = () => until(page, () => window.ledgerDeskApp && window.ledgerDeskApp.views.scan && document.getElementById('coSwitch'), null, { timeout: 20000 });
  await step(cfg, 'ledger-signin', async () => { await signIn(page, 'owner@example.com', '/books/' + q(cfg)); await page.waitForURL(/\/books\//); await ready(); });
  if (!booksMade) await step(cfg, 'ledger-data', async () => {
    await page.evaluate(async () => {
      const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
      const blank = JSON.stringify(L.S); L.S.company = 'Sample Bakery LLC';
      const d = new Date(), day = n => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - n)).toISOString().slice(0, 10);
      L.S.txns.push({ id: 'o1', date: day(80), payee: 'Opening balance', amount: 8420.5, accountId: id('Business Checking'), categoryId: id('Opening Balance Equity'), source: 'opening' });
      const sales = L.S.accounts.find(a => a.type === 'income').name, exp = L.S.accounts.filter(a => a.type === 'expense' && a.name !== 'Uncategorized Expense').map(a => a.name);
      const names = ['Sample Flour Mill', 'Corner Hardware', 'City Power and Light', 'Sample Dairy Cooperative of the Northern Valley', 'Paper Depot'];
      for (let i = 0; i < 24; i++) L.S.txns.push({ id: 'x' + i, date: day(i % 14), payee: i % 4 === 0 ? 'Card sales deposit' : names[i % names.length], amount: i % 4 === 0 ? 640 + i * 11.35 : -(24 + i * 9.4), accountId: id('Business Checking'), categoryId: id(i % 4 === 0 ? sales : i % 7 === 3 ? 'Uncategorized Expense' : exp[i % Math.min(6, exp.length)]), source: 'qbo' });
      L.save(); await window.ledgerServer.flushed();
      const second = JSON.parse(blank); second.company = 'Sample Motel LLC'; window.ledgerFile.companies.create(second.company, JSON.stringify(second));
      for (let i = 0; i < 100 && (await window.ledgerServer.api('/api/companies')).list.length < 2; i++) await new Promise(r => setTimeout(r, 100));
    });
    booksMade = true; await page.reload(); await ready();
  });
  const phone = () => page.locator('#mobileNav').isVisible();
  const go = async v => {
    if (await phone()) {
      const b = page.locator('#mobileNav [data-mobile-view="' + v + '"]');
      if (await b.count() && await b.isVisible()) return b.tap();
      await page.locator('#navToggle').tap();
    }
    await page.locator('#nav [data-view="' + v + '"]').click();
  };
  const closeAll = async () => { await page.keyboard.press('Escape'); await page.evaluate(() => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); const m = document.getElementById('modal'); if (m && !m.hidden) { const c = m.querySelector('[data-act*=close i],[data-close],#mCancel'); if (c) c.click(); else m.hidden = true; } }); };
  await step(cfg, 'ledger-home', async () => { await go('dashboard'); await look(page, cfg, 'ledger-home'); await page.evaluate(() => { scrollTo(0, 99999); const m = document.getElementById('main'); if (m) m.scrollTop = 99999; }); await look(page, cfg, 'ledger-home-bottom'); });
  await step(cfg, 'ledger-companies', async () => { await page.locator('#coSwitch').click(); await page.locator('#coSheet').waitFor(); await look(page, cfg, 'ledger-companies'); await closeAll(); });
  await step(cfg, 'ledger-transactions', async () => { await go('register'); await page.waitForTimeout(300); await look(page, cfg, 'ledger-transactions'); });
  await step(cfg, 'ledger-edit', async () => {
    await page.evaluate(() => { const L = window.ledgerDeskApp; L.txnModal(L.S.txns.find(t => t.id === 'x1')); });
    await page.locator('#modalCard').waitFor(); await look(page, cfg, 'ledger-edit'); await closeAll();
  });
  await step(cfg, 'ledger-add', async () => {
    if (await page.locator('#navAdd').isVisible()) { await page.locator('#navAdd').tap(); await look(page, cfg, 'ledger-add-sheet'); await page.locator('#phSheet [data-add="expense"]').tap(); }
    else await page.evaluate(() => window.ledgerDeskApp.txnModal(null));
    await page.locator('#modalCard').waitFor(); await look(page, cfg, 'ledger-add');
    const inp = page.locator('#modalCard input:visible').nth(1); if (await inp.count()) await inp.focus();
    // the keyboard takes the lower half: is the box being typed in, and the Save button, still reachable?
    const size = page.viewportSize(); await page.setViewportSize({ width: size.width, height: Math.round(size.height * 0.55) }); await look(page, cfg, 'ledger-add-keyboard'); await page.setViewportSize(size);
    await closeAll();
  });
  await step(cfg, 'ledger-scan', async () => {
    const jpg = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 1300; const g = c.getContext('2d'); g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, 900, 1300); g.fillStyle = '#111'; g.font = 'bold 56px monospace'; g.fillText('SAMPLE FLOUR CO', 180, 110); g.fillText('TOTAL 158.09', 200, 600); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; });
    await page.evaluate(() => window.ledgerDeskApp.go('scan')); await look(page, cfg, 'ledger-scan');
    await page.locator('#scanFile').setInputFiles({ name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg, 'base64') });
    await page.getByRole('button', { name: 'Read it' }).click(); await page.getByRole('heading', { name: 'Check and save' }).waitFor({ timeout: 20000 }); await look(page, cfg, 'ledger-scan-review');
    await page.getByRole('button', { name: 'Throw this one away' }).click();
  });
  await step(cfg, 'ledger-reports', async () => { await go('reports'); await look(page, cfg, 'ledger-reports'); });
  await step(cfg, 'ledger-more', async () => { if (await page.locator('#navToggle').isVisible()) { await page.locator('#navToggle').tap(); await look(page, cfg, 'ledger-more'); await page.locator('#phMoreClose').click({ timeout: 2000 }).catch(() => page.locator('#navToggle').tap()); } });
  await step(cfg, 'ledger-import', async () => { await go('import'); await look(page, cfg, 'ledger-import'); });
  await ctx.close();
}

// TrivediAI with a pretend AI computer. The answer arrives in pieces so it can be seen while streaming.
const CODE = 'def total(prices):\n    return sum(prices)  # a fairly long comment line that does not fit on a phone screen at all\n'.repeat(12);
async function aiRoutes(page) {
  let part = 0;
  await page.route('**/api/tai/**', async r => {
    const u = new URL(r.request().url()), p = u.pathname.replace('/api/tai/', ''), m = r.request().method();
    const reply = (o, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(o) });
    if (p.startsWith('status')) return reply({ can: true, name: 'Test Owner', admin: true, online: true, ready: true, models: [{ name: 'qwen:latest' }], media: true, mediaAllowed: true, ad: true, doc: true });
    if (p.startsWith('chats/save')) return reply({ ok: true });
    if (p.startsWith('chats')) return reply({ chats: [{ id: 'c1', title: 'Weekly special ideas', updated: Date.now() - 36e5 }, { id: 'c2', title: 'A very long chat title about the roof estimate for the north building', updated: Date.now() - 864e5 }], projects: [{ id: 'p1', name: 'Hotel marketing' }] });
    if (p.startsWith('apps')) return reply({ apps: [{ id: 'hotel', name: 'Hotel Desk', places: ['Sample Inn'] }] });
    if (p.startsWith('connect')) return reply({ gmail: null, imap: null, cal: null, ok: true });
    if (p.startsWith('ask')) { part = 0; return reply({ id: 'a1', model: 'qwen:latest' }); }
    if (p.startsWith('part')) {
      part++;
      if (part === 1) return reply({ text: 'Here is a short answer with a list.\n\n- First point\n- Second point\n\n| Item | Price | Notes |\n|---|---|---|\n| Flour | $96.00 | fifty pounds, delivered |\n\n', next: 1, done: false });
      if (part < 8) return reply({ text: '', next: 1, done: false });
      return reply({ text: '```python\n' + CODE + '```\nThat is all.', next: 2, done: true });
    }
    if (p.startsWith('report')) return reply({ ok: true, reports: [] });
    if (p.startsWith('sched')) return reply({ tasks: [], unread: [], max: 10 });
    if (p.startsWith('code')) return reply({ projects: [], tasks: [], jobs: [], online: true, can: true, macOnline: true });
    return reply({ ok: true });
  });
}
async function aiPart(cfg) {
  const { ctx, page } = await open(cfg, { tool: 'ai', init: () => { window.__shared = []; if (!navigator.share) navigator.share = async d => { window.__shared.push(d); }; } });
  await step(cfg, 'ai-signin', async () => { await signIn(page, 'owner@example.com', '/account'); await page.waitForURL(/\/account/); });
  await aiRoutes(page);
  await step(cfg, 'ai-home', async () => { await page.goto(h.url + '/ai/' + q(cfg)); await page.locator('#q').waitFor(); await look(page, cfg, 'ai-home'); });
  await step(cfg, 'ai-answer', async () => {
    await page.locator('#q').fill('What should the weekly special be?'); await page.locator('#send').click();
    await page.getByText('Second point').waitFor(); await look(page, cfg, 'ai-streaming');
    await until(page, () => !document.querySelector('#send').classList.contains('stop'), null, { timeout: 20000 }); await look(page, cfg, 'ai-answer');
  });
  await step(cfg, 'ai-keyboard', async () => { await page.locator('#q').focus(); const s = page.viewportSize(); await page.setViewportSize({ width: s.width, height: Math.round(s.height * 0.55) }); await look(page, cfg, 'ai-keyboard'); await page.setViewportSize(s); });
  await step(cfg, 'ai-report', async () => { await page.locator('[data-more]').last().click(); await page.locator('[data-report]').last().click(); await page.locator('#rdlg[open]').waitFor(); await look(page, cfg, 'ai-report'); await page.locator('[data-rclose]').click(); });
  const closeDialogs = () => page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
  await step(cfg, 'ai-drawer', async () => {
    const menu = page.locator('#menu, .top button[aria-label*=chats i], .top button[aria-label*=menu i], .top .burger').first();
    if (await menu.count() && await menu.isVisible()) { await menu.click(); await look(page, cfg, 'ai-drawer'); }
    await page.locator('#setBtn').click(); await page.locator('#setdlg[open]').waitFor(); await look(page, cfg, 'ai-settings'); await closeDialogs();
  });
  await step(cfg, 'ai-tools', async () => { await page.goto(h.url + '/ai/' + q(cfg)); await page.locator('#q').waitFor(); await page.locator('#clip').click(); await look(page, cfg, 'ai-tools'); await closeDialogs(); await page.keyboard.press('Escape'); });
  await step(cfg, 'ai-apps', async () => {
    await page.goto(h.url + '/ai/' + q(cfg)); await page.locator('#q').waitFor();
    const menu = page.locator('#menu, .top button[aria-label*=chats i], .top button[aria-label*=menu i], .top .burger').first();
    if (await menu.count() && await menu.isVisible()) await menu.click();
    await page.getByRole('button', { name: /Your apps/ }).first().click(); await page.waitForTimeout(500); await look(page, cfg, 'ai-apps');
  });
  await step(cfg, 'ai-code', async () => { await page.goto(h.url + '/ai/code/' + q(cfg)); await page.waitForTimeout(1500); await look(page, cfg, 'ai-code'); });
  await ctx.close();
}

// A stand-in camera: a drawn "paper" sent as video.
const FAKE_CAMERA = () => {
  const make = () => { const c = document.createElement('canvas'); c.width = 1080; c.height = 1440; const g = c.getContext('2d'); const draw = () => { g.fillStyle = '#333'; g.fillRect(0, 0, 1080, 1440); g.fillStyle = '#f4f2ea'; g.fillRect(140, 180, 800, 1080); g.fillStyle = '#111'; g.font = '60px sans-serif'; g.fillText('Made-up paper', 240, 360); }; draw(); setInterval(draw, 100); return c.captureStream(10); };
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
  navigator.mediaDevices.getUserMedia = async () => make();
  delete window.showOpenFilePicker; delete window.showSaveFilePicker;
};
async function pdfPart(cfg) {
  const { ctx, page } = await open(cfg, { tool: 'pdf', init: FAKE_CAMERA });
  const url = psUrl + q(cfg);
  const home = async () => { await page.goto(url); await until(page, () => window.app && document.querySelector('#mhome'), null, { timeout: 20000 }); await page.waitForTimeout(500); };
  const openPdf = async bytes => { await page.evaluate(b => window.app.openBytes(Uint8Array.from(b), 'Sample lease.pdf'), bytes); await until(page, () => window.app.view?.pages[0]?.rendered, null, { timeout: 20000 }); await page.waitForTimeout(500); };
  const mob = () => page.evaluate(() => document.documentElement.classList.contains('mob'));
  await step(cfg, 'pdf-home', async () => { await home(); await page.evaluate(() => { window.api.authStatus = async () => ({ signedIn: true, username: 'sam', email: 'sam@sample-mail.com', role: 'admin' }); }); await look(page, cfg, 'pdf-home'); });
  await step(cfg, 'pdf-scan', async () => {
    const b = page.locator('.mh-scan'); if (!(await b.count()) || !(await b.isVisible())) return;
    await b.click(); await page.waitForSelector('.scn'); await page.waitForTimeout(700); await look(page, cfg, 'pdf-scan-camera');
    const shut = page.locator('.scn-shutter'); if (await shut.isVisible()) await shut.click();
    await page.waitForTimeout(2000); await look(page, cfg, 'pdf-scan-shot');
  });
  await step(cfg, 'pdf-viewer', async () => { await home(); await openPdf(pdfSmall); await look(page, cfg, 'pdf-viewer'); });
  await step(cfg, 'pdf-tools', async () => {
    if (!(await mob())) return;
    await page.locator('#mdocBar [data-doc=more]').click(); await page.locator('.msheet').waitFor(); await look(page, cfg, 'pdf-tools'); await page.keyboard.press('Escape');
    await page.locator('#mdocBar [data-doc=sign]').click(); await page.locator('.msheet').waitFor(); await look(page, cfg, 'pdf-fill-sign');
    await page.locator('.msheet [data-id=sign], .msheet [data-id=signature]').first().click(); await page.waitForSelector('.sigpad', { timeout: 4000 }); await look(page, cfg, 'pdf-signature');
  });
  await step(cfg, 'pdf-organize', async () => {
    await home(); await openPdf(pdfSmall);
    await page.evaluate(() => { const b = document.querySelector('#mdocBar [data-doc=organize]'); if (b) b.click(); });
    if (!(await page.locator('#organize .org-card').count())) { await page.locator('#mdocBar [data-doc=more]').click(); await page.locator('.msheet [data-id=organize]').click(); }
    await page.locator('#organize .org-card').first().waitFor(); await look(page, cfg, 'pdf-organize');
  });
  await step(cfg, 'pdf-esign', async () => {
    if (!(await mob())) return;
    await home(); await page.evaluate(() => { window.api.authStatus = async () => ({ signedIn: true, username: 'sam', email: 'sam@sample-mail.com', role: 'admin' }); });
    await openPdf(pdfSmall);
    await page.locator('#mdocBar [data-doc=sign]').click(); await page.locator('.msheet [data-id=send]').click(); await page.waitForSelector('.esm'); await look(page, cfg, 'pdf-esign-who');
    await page.getByPlaceholder('Full name').fill('Jamie Rivera'); await page.getByPlaceholder('Email', { exact: true }).fill('jamie@sample-mail.com');
    await page.locator('.esm [data-act=next]').click(); await page.waitForSelector('.esm-dock'); await look(page, cfg, 'pdf-esign-boxes');
  });
  await step(cfg, 'pdf-share', async () => {
    await home(); await openPdf(pdfSmall); await page.locator('#mobBack').click(); await page.waitForTimeout(500);
    const more = page.locator('.mh-row .more').first(); if (!(await more.count())) return;
    await more.click(); await look(page, cfg, 'pdf-row-menu');
    await page.locator('#menu-root .menu button', { hasText: 'Share' }).click(); await page.waitForTimeout(800); await look(page, cfg, 'pdf-share');
  });
  await step(cfg, 'pdf-huge-page', async () => {
    await home(); await openPdf(pdfHuge); await page.waitForTimeout(1500); await look(page, cfg, 'pdf-huge-page');
    const blank = await page.evaluate(() => { const c = document.querySelector('.page canvas'); if (!c) return 'no canvas'; const g = c.getContext('2d'); const d = g.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data; return d[2] > 150 && d[0] < 100 ? '' : 'middle of a very large page is ' + [...d].join(',') + ' (' + c.width + 'x' + c.height + ')'; });
    if (blank) results.push({ cfg: cfg.id, screen: 'pdf-huge-page', issues: [{ kind: 'blank-page', what: blank }] });
  });
  await ctx.close();
}

// Private browsing / storage switched off: do the pages still come up?
async function privatePart(cfg) {
  const BLOCK = () => {
    const boom = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
    Storage.prototype.setItem = boom;
    if (window.indexedDB) IDBFactory.prototype.open = () => { throw new DOMException('A mutation operation was attempted on a database that did not allow mutations.', 'InvalidStateError'); };
  };
  const { ctx, page } = await open(cfg, { init: BLOCK });
  await step(cfg, 'private-ledger', async () => { await signIn(page, 'owner@example.com', '/books/'); await page.waitForTimeout(4000); await look(page, cfg, 'private-ledger'); });
  await aiRoutes(page);
  await step(cfg, 'private-ai', async () => { await page.goto(h.url + '/ai/'); await page.waitForTimeout(2000); await look(page, cfg, 'private-ai'); });
  if (psUrl) await step(cfg, 'private-pdf', async () => { await page.goto(psUrl); await page.waitForTimeout(3000); await look(page, cfg, 'private-pdf'); });
  await ctx.close();
}

// ---------------- run ----------------
browser = await playwright[ENGINE].launch(ENGINE === 'chromium' ? { args: ['--no-sandbox'] } : {});
console.log(ENGINE, browser.version(), 'playwright', pwReq('playwright/package.json').version);
const parts = want('PARTS', ['account', 'ledger', 'ai', 'pdf', 'private']);
for (const dk of want('DEVICES', Object.keys(DEVICES))) for (const o of want('ORIENT', ['p', 'l'])) for (const mode of want('MODES', ['web', 'app'])) {
  const dev = DEVICES[dk], land = o === 'l', app = mode === 'app';
  const sa = land ? { top: 0, bottom: dev.side ? 21 : dev.phone ? 0 : 20, left: dev.side, right: dev.side } : { top: 0, bottom: dev.bottom, left: 0, right: 0 };
    const cfg = { id: `${dk}-${o}-${mode}`, dev, land, app, sa, inset: { top: sa.top, left: sa.left, bottom: Math.max(sa.bottom, app ? 40 : 0) } };
  const t0 = Date.now();
  if (parts.includes('account')) await accountPart(cfg);
  if (parts.includes('ledger')) await ledgerPart(cfg);
  if (parts.includes('ai')) await aiPart(cfg);
  if (parts.includes('pdf') && psUrl) await pdfPart(cfg);
  if (parts.includes('private') && o === 'p' && mode === 'web') await privatePart(cfg);
  console.log(cfg.id, 'done in', Math.round((Date.now() - t0) / 1000), 's');
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ engine: ENGINE, version: browser.version(), results }, null, 1));
}
// summary in the log: each kind of problem once, with the screens and sizes that have it
const sum = new Map();
for (const r of results) for (const i of r.issues) {
  const key = i.kind + ' | ' + r.screen + ' | ' + i.what.replace(/\d+(\.\d+)?px( from)?/g, 'Npx').replace(/localhost:\d+/g, '');
  if (!sum.has(key)) sum.set(key, []);
  sum.get(key).push(r.cfg);
}
const lines = [...sum].sort().map(([k, c]) => k + '   [' + (c.length > 6 ? c.length + ' sizes, e.g. ' + c.slice(0, 4).join(' ') : c.join(' ')) + ']');
fs.writeFileSync(path.join(OUT, 'summary.txt'), lines.join('\n') + '\n');
console.log('\n===== FINDINGS =====\n' + lines.join('\n') + '\n\n' + shotNo + ' pictures');
await browser.close();
process.exit(0);
