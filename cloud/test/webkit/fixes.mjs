// Checks for the fixes of the WebKit (iPhone engine) QA of Dec 22 2026. Made-up data only.
//   bash cloud/build-public.sh && (cd pdfstudio && npm ci && node build.mjs)
//   node --import ./cloud/test/hooks.mjs cloud/test/webkit/fixes.mjs        (ENGINE=webkit for the iPhone engine; default chromium)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { start } from '../harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const playwright = createRequire(path.join(process.env.PW_DIR || '/opt/npm-tools', 'node_modules') + '/')('playwright');
const { PDFDocument, rgb } = createRequire(path.join(root, 'pdfstudio/package.json'))('pdf-lib');
globalThis.window = globalThis;
await import('../../../ledger/app/vault.js'); const V = globalThis.LDVault;
const ENGINE = process.env.ENGINE || 'chromium';
if (ENGINE === 'webkit') process.env.QA_PLAIN_COOKIES = '1';
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('PASS ' + m); };

const browser = await playwright[ENGINE].launch(ENGINE === 'chromium' ? { args: ['--no-sandbox'] } : {});
const phone = () => browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', bypassCSP: !!process.env.QA_BYPASS_CSP, ...(process.env.QA_BYPASS_CSP ? { reducedMotion: 'reduce' } : {}) });   // old headless engines do not move sliding panels
const until = async (page, fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await page.evaluate(fn).catch(() => false)) return true; await page.waitForTimeout(150); } return false; };   // waitForFunction uses eval, which the pages forbid in older engines
const fontPx = (page, sel) => page.locator(sel).first().evaluate(e => parseFloat(getComputedStyle(e).fontSize));

// 1. PdfStudio on a phone that lacks the newest browser functions (any iPhone before iOS 26.2): a PDF still opens and draws.
const TAKE_AWAY = 'delete Map.prototype.getOrInsertComputed;delete Map.prototype.getOrInsert;delete WeakMap.prototype.getOrInsertComputed;delete WeakMap.prototype.getOrInsert;delete Math.sumPrecise;delete Promise.try;delete Uint8Array.prototype.toHex;delete Uint8Array.prototype.toBase64;delete Uint8Array.fromBase64;\n';
const web = path.join(root, 'pdfstudio/dist-web/app');
assert.ok(fs.existsSync(web), 'build PdfStudio first (cd pdfstudio && node build.mjs)');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]);
  if (p.startsWith('/pdfstudio/api/')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(p.endsWith('/me') ? '{"user":{"username":"sam","role":"admin"}}' : '{}'); }
  const f = path.join(web, p === '/' ? 'index.html' : p);
  if (!f.startsWith(web) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  r.end(p === '/pdf.worker.min.mjs' ? TAKE_AWAY + fs.readFileSync(f, 'utf8') : fs.readFileSync(f));   // the reading of the PDF happens in a second thread
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
{
  const d = await PDFDocument.create(); d.addPage([612, 792]).drawRectangle({ x: 100, y: 300, width: 400, height: 200, color: rgb(0.2, 0.3, 0.8) });
  const bytes = [...await d.save()];
  const c = await phone(); await c.addInitScript({ content: TAKE_AWAY }); const page = await c.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://localhost:' + srv.address().port + '/');
  ok(await until(page, () => !!(window.app && document.querySelector('#mhome'))), 'PdfStudio starts');
  await page.evaluate(b => { void window.app.openBytes(Uint8Array.from(b), 'Sample.pdf'); }, bytes);   // not waited for: on the unfixed build it never finishes
  await until(page, () => !!window.app.view?.pages[0]?.rendered, 15000);
  const px = await page.evaluate(() => { const cv = document.querySelector('.page canvas'); return cv && [...cv.getContext('2d').getImageData(cv.width >> 1, cv.height >> 1, 1, 1).data]; });
  ok(px && px[2] > 150 && px[0] < 100, 'PdfStudio: a PDF opens and draws on an older iPhone ' + JSON.stringify(px) + (errors.length ? ' ' + errors[0] : ''));
  await c.close();
  ok(/core-js/.test(fs.readFileSync(path.join(web, 'signer/signer.js'), 'utf8')), 'the signing page people are e-mailed is built the same way');
}

// 2. No typing box under 16px on a phone (an iPhone zooms the page for those).
const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
const PW = 'correct horse battery';
{ const u = 'owner@example.com', nv = await V.newVault(PW), user = { username: u, email: u, name: 'Test Owner', admin: true, created: new Date().toISOString(), vault: nv.vault };
  ledger.setPw(user, await V.authFor(u, PW)); ledger.setRec(user, await V.recAuthFor(u, nv.recovery)); ledger.saveUser(user); }
{
  const c = await phone(), page = await c.newPage();
  await page.goto(h.url + '/signin?next=/books/'); await page.locator('#user').waitFor();
  ok(await fontPx(page, '#user') >= 16 && await fontPx(page, '#pw') >= 16, 'sign-in boxes are 16px on a phone');
  await page.locator('#user').fill('owner@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  ok(await until(page, () => !!(window.ledgerDeskApp && window.ledgerDeskApp.views.scan)), 'Ledger Desk opens after sign-in');
  await page.evaluate(() => window.ledgerDeskApp.txnModal(null)); await page.locator('#mPayee').waitFor();
  const sizes = await page.evaluate(() => [...document.querySelectorAll('#modalCard input:not([type=checkbox]):not([type=radio]), #modalCard select, #modalCard textarea')].filter(e => e.offsetParent).map(e => parseFloat(getComputedStyle(e).fontSize)));
  ok(sizes.length >= 5 && sizes.every(s => s >= 16), 'Ledger Desk add / edit window: every box is 16px (' + sizes.join(' ') + ')');
  // TrivediAI with a smaller iPhone text size (the page's root size then drops to 14px)
  await page.route('**/api/tai/**', r => { const u = r.request().url(); r.fulfill({ contentType: 'application/json', body: JSON.stringify(u.includes('/status') ? { can: true, name: 'Test', online: true, ready: true, models: [{ name: 'x' }] } : { chats: [], projects: [], tasks: [], unread: [], apps: [] }) }); });
  await page.goto(h.url + '/ai/'); await page.locator('#q').waitFor();
  await page.evaluate(() => { document.documentElement.style.fontSize = '14px'; });
  ok(await fontPx(page, '#q') >= 16, 'TrivediAI: the message box stays 16px with small iPhone text');
  // a small phone turned sideways: a fresh window of that size (old headless engines cannot be resized)
  const side = await browser.newContext({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true, colorScheme: 'dark', bypassCSP: !!process.env.QA_BYPASS_CSP, reducedMotion: 'reduce', storageState: await c.storageState() });
  const sp = await side.newPage();
  await sp.route('**/api/tai/**', r => { const u = r.request().url(); r.fulfill({ contentType: 'application/json', body: JSON.stringify(u.includes('/status') ? { can: true, name: 'Test', online: true, ready: true, models: [{ name: 'x' }] } : { chats: [], projects: [], tasks: [], unread: [], apps: [] }) }); });
  await sp.goto(h.url + '/ai/');
  await sp.locator('#q').waitFor({ timeout: 20000 }).catch(async e => { await sp.screenshot({ path: 'qa-out/fail-ai.png' }).catch(() => {}); console.log(await sp.evaluate(() => document.body.innerText.slice(0, 500))); throw e; });
  const back = await sp.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  ok(back === 'rgb(38, 38, 36)' || back === 'rgb(15, 21, 34)', 'TrivediAI: the page behind the chat is dark (' + back + ')');
  const menu = sp.locator('#menu');
  if (await menu.isVisible()) await menu.click({ force: !!process.env.QA_BYPASS_CSP });
  await sp.waitForTimeout(500);
  await sp.locator('#setBtn').evaluate(e => e.scrollIntoView({ block: 'nearest' }));
  const bx = await sp.locator('#setBtn').boundingBox();
  if (!(bx && bx.y >= 0 && bx.y + bx.height <= 376)) { await sp.screenshot({ path: 'qa-out/fail-settings.png' }).catch(() => {}); console.log(JSON.stringify(bx), await sp.evaluate(() => [innerWidth, innerHeight, document.documentElement.className].join(' '))); }
  ok(bx && bx.y >= 0 && bx.y + bx.height <= 376, 'TrivediAI: Settings can be reached on a phone turned sideways');
  await side.close();
  await c.close();
}
// 3. TrivediAI where the browser has no speech recognition (the iPhone app): the mic records for the AI PC when it can.
{
  const c = await phone(); await c.addInitScript(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; if (!window.MediaRecorder) window.MediaRecorder = function () {}; if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} }); });
  const page = await c.newPage();
  await page.goto(h.url + '/signin?next=/account'); await page.locator('#user').fill('owner@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click(); await page.waitForURL(/\/account/);
  await page.route('**/api/tai/**', r => { const u = r.request().url(); r.fulfill({ contentType: 'application/json', body: JSON.stringify(u.includes('/status') ? { can: true, name: 'Test', online: true, ready: true, models: [{ name: 'x' }] } : u.includes('/transcribe') ? { can: true } : { chats: [], projects: [], tasks: [], unread: [], apps: [] }) }); });
  await page.goto(h.url + '/ai/'); await page.locator('#q').waitFor();
  await page.locator('#mic').waitFor({ state: 'visible', timeout: 5000 });
  ok(await page.locator('#micLang').isVisible(), 'TrivediAI: the microphone is offered when the AI PC can write down speech');
  await c.close();
}
// 4. PdfStudio's height follows the visible screen, not the screen without the browser bars.
ok(/#app \{[^}]*height: 100dvh/.test(fs.readFileSync(path.join(web, 'styles.css'), 'utf8')), 'PdfStudio uses the visible height (100dvh)');
await browser.close(); srv.close(); h.close();
console.log(passed + ' checks passed');
process.exit(0);
