// Snip tool (Dec 11 2026). Run after node build.mjs with Chrome and playwright(-core):  node scripts/t-snip.js
// Drag a box on a page -> preview -> "Make a PDF" opens a new one-page PDF with only that part; "Copy as picture" + Paste image; phone.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
let chromium; try { ({ chromium } = require('playwright-core')); } catch { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); }
const { PDFDocument, rgb } = require('pdf-lib');

const web = path.join(path.resolve(__dirname, '..'), 'dist-web/app');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'snip-test' } })); return; }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  const file = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname);
  try { const body = await fs.readFile(file); res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }).end(body); }
  catch { res.writeHead(404).end(); }
});

async function fixture() {
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([600, 450]);
  p.drawText('Keep this line out of the snip', { x: 40, y: 410, size: 14 });
  p.drawRectangle({ x: 200, y: 150, width: 200, height: 100, color: rgb(0, 0, 0.5) });   // shows at left 200, top 200, 200 x 100
  p.drawText('Inside the box', { x: 215, y: 195, size: 16, color: rgb(1, 1, 1) });
  return pdf.save();
}

// drag a box on page 0 from (x0,y0) to (x1,y1) in page points
async function dragBox(page, x0, y0, x1, y1, touch) {
  const { r, zoom } = await page.evaluate(() => { const pv = window.app.view.pages[0], b = pv.el.getBoundingClientRect(); return { r: { x: b.left, y: b.top }, zoom: pv.zoom }; });
  const at = (x, y) => [r.x + x * zoom, r.y + y * zoom];
  const [ax, ay] = at(x0, y0), [bx, by] = at(x1, y1);
  if (touch) { await touch('touchStart', ax, ay); await touch('touchMove', (ax + bx) / 2, (ay + by) / 2); await touch('touchMove', bx, by); await touch('touchEnd'); return; }
  await page.mouse.move(ax, ay); await page.mouse.down(); await page.mouse.move(bx, by, { steps: 6 }); await page.mouse.up();
}

const snipInfo = page => page.evaluate(async () => {
  const t = window.app.active, pg = await t.getPage(0), vp = pg.getViewport({ scale: 1 });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
  await pg.render({ canvas: c, viewport: vp }).promise;
  const px = (x, y) => [...c.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3);
  return { name: t.name, pages: t.pageCount ?? t.pdf?.numPages, w: vp.width, h: vp.height, corner: px(5, 5), edge: px(Math.round(vp.width) - 5, Math.round(vp.height) - 5), text: (await pg.getTextContent()).items.length, tabs: window.app.tabs.length };
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  try {
    const bytes = [...await fixture()];
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => window.app?.openBytes);
    await page.evaluate(b => window.app.openBytes(Uint8Array.from(b), 'Gift card.pdf'), bytes);
    await page.locator('.page[data-page="0"] .textLayer span').first().waitFor({ state: 'attached' });

    // ---- 1. Snip -> Make a PDF
    await page.locator('#toolbar [data-tool=snip]').click();
    await page.locator('#optionsbar').getByText('Drag a box over any part of the page').waitFor();
    await dragBox(page, 200, 200, 400, 300);
    await page.getByRole('heading', { name: 'Snip', exact: true }).waitFor();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await page.getByRole('button', { name: 'Make a PDF' }).click();
    await page.waitForFunction(() => window.app.tabs.length === 2 && /^Snip of Gift card/.test(window.app.active.name));
    await page.waitForTimeout(500);
    const s = await snipInfo(page);
    assert.equal(s.name, 'Snip of Gift card.pdf');
    assert.ok(Math.abs(s.w - 200) < 1.5 && Math.abs(s.h - 100) < 1.5, 'the new page is the size of the box: ' + s.w + ' x ' + s.h);
    assert.ok(s.corner[2] > 100 && s.corner[0] < 40 && s.edge[2] > 100 && s.edge[0] < 40, 'the box content fills the page: ' + s.corner + ' / ' + s.edge);
    assert.equal(s.text, 0, 'a picture only: nothing from outside the box (or hidden text) comes along');
    assert.equal(await page.evaluate(() => window.app.active.dirty), true, 'the new PDF counts as not saved yet');
    const made = await PDFDocument.load(Uint8Array.from(await page.evaluate(() => Array.from(window.app.active.bytes))));
    assert.equal(made.getPageCount(), 1);
    assert.ok(!Buffer.from(await made.save({ useObjectStreams: false })).includes('Keep this line'), 'the text outside the box is not in the file');
    assert.equal(await page.evaluate(() => window.app.editor.tool), 'select');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-made.png') });
    console.log('PASS snip a part of a page into a new PDF');

    // ---- 2. back on the first PDF: what the person added is in the snip; Copy as picture + Paste image
    await page.evaluate(() => window.app.activate(window.app.tabs[0]));
    await page.waitForFunction(() => window.app.active.name === 'Gift card.pdf');
    assert.equal(await page.evaluate(() => (window.app.active.objects[0] || []).length), 0, 'snipping changed nothing in the first PDF');
    await page.locator('#toolbar [data-tool=snip]').click();
    await dragBox(page, 30, 20, 300, 60);
    await page.getByRole('heading', { name: 'Snip', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Copy as picture' }).click();
    await page.waitForFunction(() => !document.querySelector('.modal-bg'));
    assert.equal(await page.evaluate(() => window.app.tabs.length), 2, 'copy does not open a new PDF');
    await page.getByRole('button', { name: 'Paste image', exact: true }).click();
    await page.waitForFunction(() => (window.app.active.objects[window.app.active.currentPage] || []).some(o => o.type === 'image'));
    const pasted = await page.evaluate(() => { const t = window.app.active, o = t.objects[t.currentPage].find(x => x.type === 'image'); return { w: o.w, h: o.h }; });
    assert.ok(Math.abs(pasted.w - 270) < 1.5 && Math.abs(pasted.h - 40) < 1.5, 'pasted at the size it was snipped: ' + JSON.stringify(pasted));
    // a tiny drag is not a snip
    await page.locator('#toolbar [data-tool=snip]').click();
    await dragBox(page, 100, 100, 102, 102);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.modal-bg').count(), 0);
    console.log('PASS copy a snip as a picture and paste it');
    assert.deepEqual(errors, []);

    // ---- 3. phone, one finger
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const p2 = await phone.newPage(); const errs2 = []; p2.on('pageerror', e => errs2.push(e.message));
      await p2.goto('http://127.0.0.1:' + server.address().port + '/');
      await p2.waitForFunction(() => window.app?.openBytes);
      await p2.evaluate(b => window.app.openBytes(Uint8Array.from(b), 'Phone.pdf'), bytes);
      await p2.locator('.page[data-page="0"] .textLayer span').first().waitFor({ state: 'attached' });
      await p2.evaluate(() => window.app.editor.setTool('snip'));
      const cdp = await phone.newCDPSession(p2);
      const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ id: 0, x, y }] });
      await dragBox(p2, 200, 200, 400, 300, touch);
      await p2.getByRole('heading', { name: 'Snip', exact: true }).waitFor();
      if (process.env.SHOT) await p2.screenshot({ path: process.env.SHOT.replace('.png', '-phone.png') });
      await p2.waitForTimeout(500);   // a person never taps in the same instant the dialog appears
      await p2.getByRole('button', { name: 'Make a PDF' }).tap();
      await p2.waitForFunction(() => /^Snip of Phone/.test(window.app.active?.name || ''), null, { timeout: 8000 }).catch(async e => { console.log('STATE', await p2.evaluate(() => JSON.stringify({ tabs: window.app.tabs.map(t => t.name), active: window.app.active?.name, modal: !!document.querySelector('.modal-bg'), toasts: document.getElementById('toasts').innerText }))); await p2.screenshot({ path: '/tmp/chs/snip-phone-fail.png' }); throw e; });
      assert.deepEqual(errs2, []);
      console.log('PASS snip on a phone with one finger');
    } finally { await phone.close(); }
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
