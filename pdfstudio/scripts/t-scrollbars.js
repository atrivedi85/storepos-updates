// PdfStudio 1.2.9: the page area has visible scroll bars with arrow buttons, so a zoomed-in page can be moved
// up, down, left and right (asked for by Milan). Opens a wide page at 152%, checks both bars exist, are wide,
// and that the arrows and dragging the handles move the page. Saves a screenshot (SHOT=...).
// Run after `node build.mjs`:  NODE_PATH=$(npm root -g) xvfb-run -a node scripts/t-scrollbars.js
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
const { chromium } = pw;
const { PDFDocument, StandardFonts } = require('pdf-lib');

const web = path.resolve(__dirname, '../dist-web/app');
const SHOT = process.env.SHOT || path.join(os.tmpdir(), 'pdf-scrollbars.png');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok -', m); };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'scroll-test' } })); return; }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  try { const f = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname); const data = await fs.readFile(f); res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(data); }
  catch { res.writeHead(404).end(); }
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || chromium.executablePath(), args: ['--no-sandbox'], ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 860 } })).newPage();
    page.setDefaultTimeout(60000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.app?.openBytes);
    const src = await PDFDocument.create(); const font = await src.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < 2; i++) { const p = src.addPage([1224, 792]); p.drawText(`Left edge ${i + 1}`, { x: 20, y: 760, size: 16, font }); p.drawText('Right edge', { x: 1110, y: 760, size: 16, font }); }
    const bytes = await src.save();
    await page.evaluate(([b]) => window.app.openBytes(Uint8Array.from(b), 'Wide.pdf'), [[...bytes]]);
    await page.waitForFunction(() => window.app.active?.pages.length > 0 && window.app.view?.pages[0].rendered);
    await page.selectOption('#zoomSelect', { index: 0 }).catch(() => {});
    await page.evaluate(() => window.app.view.setZoom(1.52));
    await page.waitForTimeout(400);
    const dv = page.locator('.docview.active');
    const m = async () => { await page.waitForTimeout(500); return dv.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight, ow: el.offsetWidth, oh: el.offsetHeight, l: el.scrollLeft, t: el.scrollTop })); };
    let s = await m();
    ok(s.sw > s.cw, `page is wider than the window at 152% (${s.sw} > ${s.cw}), so it can scroll left/right`);
    ok(s.sh > s.ch, 'and taller, so it can scroll up/down');
    ok(s.ow - s.cw >= 16, `vertical bar is ${s.ow - s.cw}px wide (easy to see and grab)`);
    ok(s.oh - s.ch >= 16, `horizontal bar is ${s.oh - s.ch}px tall`);
    const box = await dv.boundingBox();
    // right arrow of the horizontal bar (bottom-right, left of the corner)
    for (let i = 0; i < 5; i++, await page.waitForTimeout(120)) await page.mouse.click(box.x + s.cw - 8, box.y + s.ch + 8);
    let s2 = await m(); ok(s2.l > s.l, `right arrow moves the page right (scrollLeft ${s.l} -> ${s2.l})`);
    await page.mouse.click(box.x + 8, box.y + s.ch + 8);
    let s3 = await m(); ok(s3.l < s2.l, `left arrow moves it back (${s2.l} -> ${s3.l})`);
    for (let i = 0; i < 5; i++, await page.waitForTimeout(120)) await page.mouse.click(box.x + s.cw + 8, box.y + s.ch - 8);
    let s4 = await m(); ok(s4.t > s.t, `down arrow scrolls down (${s.t} -> ${s4.t})`);
    await page.mouse.click(box.x + s.cw + 8, box.y + 8);
    let s5 = await m(); ok(s5.t < s4.t, `up arrow scrolls up (${s4.t} -> ${s5.t})`);
    // drag the horizontal handle all the way right: the right edge of the page comes into view
    const hx = box.x + 16 + (s5.l / s5.sw) * (s5.cw - 32) + 25;
    await page.mouse.move(hx, box.y + s.ch + 8); await page.mouse.down();
    await page.mouse.move(box.x + s.cw + 300, box.y + s.ch + 8, { steps: 8 }); await page.mouse.up();
    let s6 = await m(); ok(s6.l >= s6.sw - s6.cw - 2, `dragging the bottom handle reaches the right edge (scrollLeft ${s6.l} of ${s6.sw - s6.cw})`);
    await page.mouse.click(box.x + s.cw - 8, box.y + s.ch + 8);
    await page.screenshot({ path: SHOT });
    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join('; ') : ''));
    console.log(`\n${passed} checks passed. Screenshot: ${SHOT}`);
  } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
