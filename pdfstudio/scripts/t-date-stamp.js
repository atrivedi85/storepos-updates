// PdfStudio 1.2.8: the Date tool (a text box pre-filled with today's date).
// Part 1: the formatter (all six formats for Dec 2 2026, plus the st/nd/rd/th rules).
// Part 2: the web editor: pick a format, click the page, the box holds today's date, stays editable,
//         the choice is remembered, and the saved PDF contains the date text. Also saves a screenshot.
// Run after `node build.mjs`. Needs Chrome + playwright(-core), pdf-lib, esbuild, pdfjs-dist. Example:
//   NODE_PATH=$(npm root -g) xvfb-run -a node scripts/t-date-stamp.js
// Optional: CHROME=/path/to/chrome, SHOT=/path/to/screenshot.png
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
const { chromium } = pw;
const { PDFDocument, StandardFonts } = require('pdf-lib');

const web = path.resolve(__dirname, '../dist-web/app');
const SHOT = process.env.SHOT || path.join(os.tmpdir(), 'pdf-date.png');
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('  ok -', msg); };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++; console.log('  ok -', msg); };

async function loadFormatter() {
  const esbuild = require('esbuild');
  const out = path.join(os.tmpdir(), `datestamp-${process.pid}.cjs`);
  await esbuild.build({ entryPoints: [path.resolve(__dirname, '../src/renderer/datestamp.ts')], outfile: out, bundle: true, format: 'cjs', platform: 'node', logLevel: 'silent' });
  const m = require(out); await fs.rm(out, { force: true }); return m;
}
const pad = (n) => String(n).padStart(2, '0');
const todayIn = (fmt, d = new Date()) => ({
  mdy: `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`,
  iso: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
  mdyy: `${d.getMonth() + 1}/${d.getDate()}/${pad(d.getFullYear() % 100)}`,
}[fmt]);

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'date-test' } })); return; }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  try {
    const file = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname);
    const data = await fs.readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }).end(data);
  } catch { res.writeHead(404).end(); }
});

async function pdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: Uint8Array.from(bytes), useSystemFonts: true, isEvalSupported: false }).promise;
  let s = '';
  for (let i = 1; i <= doc.numPages; i++) s += (await (await doc.getPage(i)).getTextContent()).items.map((t) => t.str).join(' ') + '\n';
  return s;
}

(async () => {
  console.log('Formatter');
  const { formatDate, ordinal, DATE_FORMATS, DEFAULT_DATE_FORMAT } = await loadFormatter();
  const d = new Date(2026, 11, 2);
  eq(formatDate(d, 'mdy'), '12/02/2026', 'MM/DD/YYYY');
  eq(formatDate(d, 'mdyy'), '12/2/26', 'M/D/YY');
  eq(formatDate(d, 'long'), 'December 2nd, 2026', 'Month Dth, YYYY');
  eq(formatDate(d, 'iso'), '2026-12-02', 'YYYY-MM-DD');
  eq(formatDate(d, 'dmy'), '02/12/2026', 'DD/MM/YYYY');
  eq(formatDate(d, 'short'), 'Dec 2, 2026', 'Mon D, YYYY');
  eq(DATE_FORMATS.length, 6, 'six formats offered');
  eq(DEFAULT_DATE_FORMAT, 'mdy', 'default is MM/DD/YYYY');
  const ords = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 11: '11th', 12: '12th', 13: '13th', 21: '21st', 22: '22nd', 23: '23rd', 31: '31st', 10: '10th', 20: '20th', 30: '30th' };
  for (const [n, w] of Object.entries(ords)) eq(ordinal(+n), w, `ordinal ${n} -> ${w}`);
  eq(formatDate(new Date(2027, 0, 1), 'long'), 'January 1st, 2027', 'January 1st, 2027');
  eq(formatDate(new Date(2028, 1, 29), 'mdyy'), '2/29/28', 'leap day M/D/YY');
  eq(formatDate(new Date(2009, 8, 5), 'mdyy'), '9/5/09', 'two-digit year keeps its zero');

  console.log('Date tool in the web editor');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME || chromium.executablePath(), args: ['--no-sandbox'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => window.app?.openBytes);
    const src = await PDFDocument.create(); const font = await src.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < 2; i++) src.addPage([612, 792]).drawText(`Contract page ${i + 1}`, { x: 50, y: 740, size: 18, font });
    const bytes = await src.save();
    await page.evaluate(([b, n]) => window.app.openBytes(Uint8Array.from(b), n), [[...bytes], 'Contract.pdf']);
    await page.waitForFunction(() => window.app.active?.pages.length > 0 && window.app.view?.pages[0].rendered);

    const btn = page.locator('#toolbar .tb[data-tool=date]');
    ok(await btn.count() === 1 && (await btn.innerText()).trim() === 'Date', 'toolbar has a "Date" button');
    ok(await btn.locator('svg').count() === 1, 'the Date button has a calendar icon');
    await btn.click();
    ok(await page.evaluate(() => window.app.editor.tool) === 'date', 'clicking Date selects the Date tool');
    const sel = page.locator('#optionsbar select[aria-label="Date format"]');
    const labels = await sel.locator('option').allInnerTexts();
    eq(labels.length, 6, 'format picker lists six formats');
    eq(await sel.inputValue(), 'mdy', 'default format is MM/DD/YYYY');
    ok(labels[0] === todayIn('mdy'), `first choice previews today (${labels[0]})`);

    const place = async (fx, fy) => {
      const pg = page.locator('.page').first(); await pg.scrollIntoViewIfNeeded(); const bb = await pg.boundingBox();
      await page.mouse.click(bb.x + bb.width * fx, Math.max(bb.y, 200) + 60 + fy * 100); await page.waitForTimeout(250);
    };
    const texts = () => page.evaluate(() => Object.values(window.app.active.objects).flat().filter((o) => o && o.type === 'text').map((o) => o.text));
    await place(0.3, 0.1);
    eq(await texts(), [todayIn('mdy')], 'placing writes today\'s date as MM/DD/YYYY into a normal text box');
    ok(await page.evaluate(() => window.app.editor.tool) === 'select', 'tool returns to Select after placing (like Text box)');
    ok(await page.locator('.obj.sel').count() === 1, 'the new box is selected (move / resize / delete work)');

    // changing the format: remembered, and the next box uses it
    await btn.click();
    await page.locator('#optionsbar select[aria-label="Date format"]').selectOption('mdyy');
    await place(0.3, 0.6);
    eq((await texts()).pop(), todayIn('mdyy'), 'M/D/YY box uses the new choice');
    eq(await page.evaluate(() => localStorage.getItem('pdfstudio.dateFormat')), 'mdyy', 'choice is remembered in localStorage');
    await page.evaluate(() => { const t = window.app.active; });
    await page.reload(); await page.waitForFunction(() => window.app?.openBytes);
    await page.evaluate(([b, n]) => window.app.openBytes(Uint8Array.from(b), n), [[...bytes], 'Contract.pdf']);
    await page.waitForFunction(() => window.app.active?.pages.length > 0 && window.app.view?.pages[0].rendered);
    await page.locator('#toolbar .tb[data-tool=date]').click();
    eq(await page.locator('#optionsbar select[aria-label="Date format"]').inputValue(), 'mdyy', 'choice survives a reload');
    await page.locator('#optionsbar select[aria-label="Date format"]').selectOption('long');
    await place(0.3, 0.1);
    const longText = (await texts())[0];
    ok(/^[A-Z][a-z]+ \d{1,2}(st|nd|rd|th), \d{4}$/.test(longText), `long format looks right (${longText})`);

    // stays editable: double-click, retype, finish
    await page.locator('.obj.text, .obj[data-id]').filter({ hasText: longText }).first().dblclick();
    await page.keyboard.press('Control+A'); await page.keyboard.type('Signed 5 May 2027'); await page.keyboard.press('Escape'); await page.waitForTimeout(250);
    ok((await texts()).includes('Signed 5 May 2027'), 'the date box text can still be edited');

    // second box with the ISO format, then save and read the PDF back
    await page.locator('#toolbar .tb[data-tool=date]').click();
    await page.locator('#optionsbar select[aria-label="Date format"]').selectOption('iso');
    await place(0.5, 0.8);
    await page.screenshot({ path: SHOT });
    const saved = await page.evaluate(async () => Array.from((await window.__dbg.buildPdf(window.app.active)).bytes));
    const txt = await pdfText(saved);
    ok(txt.includes(todayIn('iso')), `saved PDF contains today's date as text (${todayIn('iso')})`);
    ok(txt.includes('Signed 5 May 2027'), 'saved PDF contains the edited box too');
    ok(txt.includes('Contract page 1'), 'original page text is still there');
    eq(errors, [], 'no page errors');
    await context.close();
  } finally { await browser.close(); server.close(); }
  console.log(`\n${passed} checks passed`);
})().catch((e) => { console.error('FAILED:', e); process.exit(1); });
