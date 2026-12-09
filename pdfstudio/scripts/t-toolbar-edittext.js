// PdfStudio 1.3.2 (Dec 9, owner): (1) the toolbar stays one row on a PC, extra buttons go to "More";
// (2) Edit text on "12/09/2026      1434" written as ONE piece edits only 1434 and the cover doesn't hide the table line.
// Run after `node build.mjs`:  NODE_PATH=$(npm root -g) node scripts/t-toolbar-edittext.js
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
const { chromium } = pw;
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const web = path.resolve(__dirname, '../dist-web/app');
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok -', m); };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'atrivedi85@gmail.com' } }));
  if (url.pathname.startsWith('/pdfstudio/api/')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  try { const f = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname); const data = await fs.readFile(f); res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(data); }
  catch { res.writeHead(404).end(); }
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || chromium.executablePath(), args: ['--no-sandbox'] });
  try {
    // a proposal-like box: "Date" and "Estimate #" cells, values written as ONE text piece with spaces, a line between
    const doc = await PDFDocument.create(), pg = doc.addPage([612, 792]), font = await doc.embedFont(StandardFonts.Helvetica);
    const valueLine = '12/09/2026' + ' '.repeat(14) + '1434';
    const x0 = 400, y = 700, size = 11;
    pg.drawText(valueLine, { x: x0, y, size, font });
    const lineX = x0 + font.widthOfTextAtSize('12/09/2026' + ' '.repeat(7), size);
    pg.drawLine({ start: { x: lineX, y: y - 12 }, end: { x: lineX, y: y + 30 }, thickness: 1, color: rgb(0, 0, 0) });
    pg.drawRectangle({ x: x0 - 8, y: y - 12, width: font.widthOfTextAtSize(valueLine, size) + 16, height: 42, borderColor: rgb(0, 0, 0), borderWidth: 1 });
    const bytes = await doc.save();

    for (const [w, h] of [[1536, 864], [1280, 720], [1920, 1080]]) {
      const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
      page.setDefaultTimeout(30000);
      const errors = []; page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.waitForFunction(() => window.app?.openBytes);
      await page.waitForSelector('#inviteBtn:not(.hidden)');
      await page.evaluate(([b]) => window.app.openBytes(Uint8Array.from(b), 'Proposal.pdf'), [[...bytes]]);
      await page.waitForFunction(() => window.app.active?.pages.length > 0);
      await page.waitForTimeout(400);
      const tb = await page.locator('#topbar').boundingBox();
      ok(tb.height < 80, `${w}px wide: the top bar is one row (${Math.round(tb.height)}px tall)`);
      const st = await page.locator('#stage').boundingBox();
      ok(st.height > h * 0.7, `${w}px wide: the page area has ${Math.round(st.height / h * 100)}% of the window height`);
      const moreShown = await page.isVisible('#tbMore');
      if (w < 1900) {
        ok(moreShown, `${w}px wide: "More" is shown`);
        await page.click('#tbMore'); await page.waitForSelector('.menu button');
        const labels = await page.$$eval('.menu button', (bs) => bs.map((b) => b.textContent.trim()));
        ok(labels.length > 0, 'More lists the hidden buttons: ' + labels.join(', '));
        if (labels.some((l) => l.startsWith('Strike'))) {
          await page.click('.menu button:has-text("Strike")');
          ok(await page.evaluate(() => window.app.editor.tool === 'strike'), 'a tool picked from More turns on');
          ok(await page.evaluate(() => document.querySelector('#tbMore').classList.contains('has-active')), 'More shows that a tool inside it is on');
        } else await page.keyboard.press('Escape');
        if (w === 1536) await page.screenshot({ path: path.join(os.tmpdir(), 'pdf-toolbar-1536.png') });
      }
      if (w === 1280) {
        // Edit text: click on 1434
        await page.evaluate(() => { window.app.editor.setTool('edittext'); window.app.setZoomMode('1'); });
        await page.waitForTimeout(600);
        const box = await page.evaluate(([x0, y, size, valueLine]) => {
          const pv = window.app.view.pages[0]; const r = pv.canvas.getBoundingClientRect(); const k = r.width / pv.info.w;
          return { left: r.left, top: r.top, k };
        }, [x0, y, size, valueLine]);
        const xNum = x0 + font.widthOfTextAtSize('12/09/2026' + ' '.repeat(14), size) + 8, yNum = 792 - y - 4;
        await page.mouse.click(box.left + xNum * box.k, box.top + yNum * box.k);
        await page.waitForTimeout(500);
        const obj = await page.evaluate(() => (window.app.active.objects[0] || []).find((o) => o.type === 'text'));
        ok(obj && obj.text === '1434', 'clicking 1434 edits only "1434" (got "' + (obj && obj.text) + '")');
        ok(obj.cover.x > lineX + 0.5, `the cover starts after the table line (cover ${obj.cover.x.toFixed(1)} > line ${lineX.toFixed(1)})`);
        ok(await page.evaluate(() => document.querySelector('#toolbar').scrollLeft === 0 && document.querySelector('[data-action="open"]').getBoundingClientRect().left > 150), 'Open is still on the toolbar after picking a tool (no sideways slide)');
        await page.screenshot({ path: path.join(os.tmpdir(), 'pdf-edit-1434.png') });
      }
      ok(!errors.length, 'no page errors ' + errors.join(' | '));
      await page.close();
    }
    console.log(`${passed} passed`);
  } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
