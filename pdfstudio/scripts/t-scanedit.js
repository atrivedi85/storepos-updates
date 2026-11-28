// Edit text on scanned pages: detect scan, drag-replace, patch colour, move/undo/delete, save + re-render, Erase colour, phone touch.
//   node build.mjs && node scripts/t-scanedit.js [screenshotFolder]
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { chromium } = require('playwright');
const { PDFDocument } = require('pdf-lib');
const root = path.join(__dirname, '..');
const shots = process.argv[2] || path.join(os.tmpdir(), 'pdfscan'); fs.mkdirSync(shots, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(root, 'dist-web/app', p);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
});
let fails = 0; const check = (n, ok, i = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i ? '  ' + i : '')); if (!ok) fails++; };
const near = (c, t, tol) => c && c.every((v, i) => Math.abs(v - t[i]) <= tol);

// A fake scan: the page is ONE picture (paper colour + big black words), no real text. Words sit at known page positions (points).
const WORDS = { x: 100, y: 150, w: 330, h: 40 };   // box in page points (top-left origin) that surrounds "OLD WORDS HERE"
async function makeScan(page, paper, pages = 1) {
  const png = await page.evaluate(({ paper, W }) => {
    const c = document.createElement('canvas'); c.width = 1224; c.height = 1584; const g = c.getContext('2d');
    g.fillStyle = paper; g.fillRect(0, 0, c.width, c.height);
    // paper grain + a darker scanner edge, like a real photo
    for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * c.width, Math.random() * c.height, 3, 3); }
    g.fillStyle = '#1a1a1a'; g.font = 'bold 56px Arial, Helvetica, sans-serif'; g.textBaseline = 'alphabetic';
    g.fillText('OLD WORDS HERE', W.x * 2 + 4, (W.y + W.h * 0.78) * 2);
    g.font = '34px Arial'; g.fillText('Some other line of the scanned letter stays as it is.', 200, 700);
    return c.toDataURL('image/png').split(',')[1];
  }, { paper, W: WORDS });
  const doc = await PDFDocument.create(); const img = await doc.embedPng(Buffer.from(png, 'base64'));
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]).drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
  return Buffer.from(await doc.save());
}
const open = async (page, buf, name) => {
  await page.evaluate(async ({ b64, name }) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); await window.app.openBytes(u, name, 'device'); }, { b64: buf.toString('base64'), name });
  await page.waitForFunction(() => document.querySelector('.page canvas.pcanvas') && window.app.active && window.app.view && window.app.view.pages[0] && window.app.view.pages[0].rendered, null, { timeout: 15000 });
  await page.waitForTimeout(500);
};
/** average colour + count of dark pixels in a page-points box of the first page canvas */
const readBox = (page, b) => page.evaluate((b) => {
  const pv = window.app.view.pages[0], c = pv.canvas, sc = c.width / pv.info.w, g = c.getContext('2d');
  const d = g.getImageData(Math.round(b.x * sc), Math.round(b.y * sc), Math.round(b.w * sc), Math.round(b.h * sc)).data;
  let r = 0, gg = 0, bb = 0, n = 0, dark = 0;
  for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; if (l < 110) dark++; else { r += d[i]; gg += d[i + 1]; bb += d[i + 2]; n++; } }
  return { avg: [r / n, gg / n, bb / n], dark, total: d.length / 4 };
}, b);
const scrollBox = async (page) => { const pg = page.locator('.page:visible').first(); await pg.scrollIntoViewIfNeeded(); return pg.boundingBox(); };

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch({ executablePath: fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined, args: ['--no-sandbox'] });
  const setup = async (ctxOpts) => {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
    await page.route('**/pdfstudio/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().endsWith('/api/me') ? JSON.stringify({ user: { username: 'milan', role: 'admin' } }) : '{}' }));
    await page.route('**/account-bar.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; });
    await page.goto(url); await page.waitForFunction(() => window.app);
    return page;
  };

  // ================= desktop =================
  const page = await setup({ viewport: { width: 1300, height: 1000 } });
  const grey = await makeScan(page, 'rgb(214,214,205)');
  await open(page, grey, 'scan.pdf');
  check('scan page is detected as a scan', await page.evaluate(() => window.app.active.isScan(0)) === true);
  const before = await readBox(page, { x: WORDS.x + 150, y: WORDS.y + 2, w: 170, h: WORDS.h - 4 });
  check('the old words are visible before (dark pixels in the right half)', before.dark > 150, String(before.dark));
  await page.evaluate(() => window.app.editor.setTool('edittext'));
  await page.waitForFunction(() => window.app.view.pages[0].el.classList.contains('scanedit'), null, { timeout: 5000 }).catch(() => {});
  check('Edit text on a scan switches the page to scan mode', await page.evaluate(() => { const c = window.app.view.pages[0].el.classList; return c.contains('scanedit') && c.contains('capture'); }));
  check('hint is shown', (await page.locator('.toast', { hasText: 'This page is a scan (a picture). Drag over the words you want to replace.' }).count()) >= 1);
  check('capture layer stops the browser scrolling (touch-action none)', await page.evaluate(() => getComputedStyle(window.app.view.pages[0].el.querySelector('.capLayer')).touchAction === 'none'));
  const z = await page.evaluate(() => window.app.active.zoom);
  const pb = await scrollBox(page);
  const P = (x, y) => [pb.x + x * z, pb.y + y * z];
  const drag = async (b) => { const [x0, y0] = P(b.x, b.y), [x1, y1] = P(b.x + b.w, b.y + b.h); await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300); };
  await drag(WORDS);
  const objs = () => page.evaluate(() => (window.app.active.objects[0] || []).map((o) => JSON.parse(JSON.stringify(o))));
  let o = (await objs())[0];
  check('one text item with a patch was made', o && o.type === 'text' && o.scan && o.cover, JSON.stringify(o));
  check('patch colour = grey paper (not white)', o && near((/(\d+),(\d+),(\d+)/.exec(o.cover.color) || []).slice(1).map(Number), [214, 214, 205], 12), o && o.cover.color);
  check('text colour is dark', o && (/(\d+),(\d+),(\d+)/.exec(o.color) || []).slice(1).map(Number).every((v) => v < 90), o && o.color);
  check('font size follows the box height', o && o.size > 28 && o.size < 42 && o.font === 'helv', String(o && o.size));
  check('patch covers the whole dragged box', o && o.cover.x <= WORDS.x && o.cover.y <= WORDS.y && o.cover.x + o.cover.w >= WORDS.x + WORDS.w && o.cover.y + o.cover.h >= WORDS.y + WORDS.h);
  check('text box is open for typing (only one item, not two)', (await objs()).length === 1 && await page.locator('.obj.text[contenteditable=true]').count() === 1);
  await page.keyboard.type('NEW'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  o = (await objs())[0];
  check('typed text kept', o && o.text === 'NEW', o && o.text);
  await page.screenshot({ path: path.join(shots, '1-scan-edit.png'), clip: { x: pb.x, y: Math.max(0, pb.y + 100 * z), width: 600, height: 200 } });
  // undo / redo
  await page.evaluate(() => window.app.undo && window.app.undo()); await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  const afterUndo = (await objs()).length;
  check('undo removes patch and text together', afterUndo === 0, String(afterUndo));
  await page.keyboard.press('Control+y'); await page.waitForTimeout(300);
  check('redo brings both back', (await objs()).length === 1 && (await objs())[0].cover);
  // move together
  await page.evaluate(() => window.app.editor.setTool('select'));
  o = (await objs())[0];
  const bb = await page.locator('.page:visible .obj.text').first().boundingBox();
  await page.mouse.move(bb.x + 8, bb.y + bb.height / 2); await page.mouse.down(); await page.mouse.move(bb.x + 8 + 60, bb.y + bb.height / 2 + 30, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300);
  const o2 = (await objs())[0];
  check('moving the text moves the patch with it', Math.abs((o2.x - o.x) - (o2.cover.x - o.cover.x)) < 0.01 && Math.abs((o2.y - o.y) - (o2.cover.y - o.cover.y)) < 0.01 && o2.x - o.x > 20, `${o2.x - o.x} / ${o2.cover.x - o.cover.x}`);
  // put it back with undo, then delete
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  check('undo of the move puts both back', Math.abs((await objs())[0].cover.x - o.cover.x) < 0.01);
  await page.locator('.page:visible .obj.text').first().click(); await page.keyboard.press('Delete'); await page.waitForTimeout(300);
  check('delete removes patch and text', (await objs()).length === 0 && await page.locator('.page:visible .cover').count() === 0);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  check('undo of delete brings them back', (await objs()).length === 1);

  // save + re-render the saved PDF
  const saved = await page.evaluate(async () => Array.from((await window.__dbg.buildPdf(window.app.active)).bytes));
  const savedBuf = Buffer.from(saved);
  const pdfDoc = await PDFDocument.load(savedBuf);
  check('saved PDF still has one page', pdfDoc.getPageCount() === 1);
  await open(page, savedBuf, 'saved.pdf');
  const left = await readBox(page, { x: WORDS.x + 2, y: WORDS.y + 4, w: 120, h: WORDS.h - 8 });
  const right = await readBox(page, { x: WORDS.x + 150, y: WORDS.y + 2, w: 170, h: WORDS.h - 4 });
  check('saved: old words are gone (right half is clean patch colour)', right.dark === 0 && near(right.avg, [214, 214, 205], 12), `dark=${right.dark} avg=${right.avg.map(Math.round)}`);
  check('saved: the new text "NEW" is drawn on the patch', left.dark > 80, String(left.dark));
  check('saved: other scanned text is untouched', (await readBox(page, { x: 100, y: 330, w: 400, h: 40 })).dark > 200);
  const s2 = await page.evaluate(() => window.app.active.isScan(0));
  check('saved page still reads as a scan (patch is a drawing, not text)', s2 === true);
  await page.screenshot({ path: path.join(shots, '2-saved.png'), clip: { x: pb.x, y: Math.max(0, pb.y + 100 * z), width: 600, height: 200 } });

  // tap (no drag) on a scan page makes a plain text box, not a patch
  const grey2 = await makeScan(page, 'rgb(214,214,205)'); await open(page, grey2, 'scan2.pdf');
  await page.evaluate(() => window.app.editor.setTool('edittext')); await page.waitForFunction(() => window.app.view.pages[0].el.classList.contains('scanedit'));
  const pb2 = await scrollBox(page); await page.mouse.click(pb2.x + 300 * z, pb2.y + 600 * z); await page.waitForTimeout(300);
  await page.keyboard.type('hi'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const o3 = (await objs());
  check('a tap on a scan adds plain text without a patch (one item)', o3.length === 1 && o3[0].text === 'hi' && !o3[0].cover, JSON.stringify(o3));

  // Erase on yellowish scan uses the paper colour
  const yellow = await makeScan(page, 'rgb(236,226,168)'); await open(page, yellow, 'yellow.pdf');
  await page.evaluate(() => window.app.editor.setTool('erase'));
  const pb3 = await scrollBox(page);
  await page.mouse.move(pb3.x + WORDS.x * z, pb3.y + WORDS.y * z); await page.mouse.down(); await page.mouse.move(pb3.x + (WORDS.x + WORDS.w) * z, pb3.y + (WORDS.y + WORDS.h) * z, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(500);
  const er = (await objs())[0];
  check('Erase on a yellow scan uses the yellow paper colour', er && er.type === 'erase' && near((/(\d+),(\d+),(\d+)/.exec(er.color) || []).slice(1).map(Number), [236, 226, 168], 12), er && er.color);

  // normal text PDF still uses normal Edit text
  await open(page, fs.readFileSync(path.join(root, 'samples/sample.pdf')), 'sample.pdf');
  check('a normal text PDF is not a scan', await page.evaluate(() => window.app.active.isScan(0)) === false);
  await page.evaluate(() => window.app.editor.setTool('edittext')); await page.waitForTimeout(800);
  check('normal page: no scan mode, no capture layer', await page.evaluate(() => { const c = window.app.view.pages[0].el.classList; return !c.contains('scanedit') && !c.contains('capture'); }));
  const run = await page.evaluate(async () => { const r = (await window.app.active.getText(0)).runs.find((x) => x.horizontal && x.str.trim().length > 3); return r && { x: r.x, y: r.y, w: r.w, h: r.h }; });
  const pbn = await scrollBox(page), zn = await page.evaluate(() => window.app.active.zoom);
  await page.mouse.click(pbn.x + (run.x + run.w / 2) * zn, pbn.y + (run.y + run.h / 2) * zn); await page.waitForTimeout(500);
  const no = (await objs())[0];
  check('normal page: clicking a word edits it the normal way (cover, not scan)', no && no.type === 'text' && no.cover && !no.scan, JSON.stringify(no && { t: no.text, scan: no.scan }));

  // ================= phone: finger drag must not scroll =================
  const ph = await setup({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await open(ph, await makeScan(ph, 'rgb(214,214,205)', 3), 'scan.pdf');
  await ph.evaluate(() => window.app.editor.setTool('edittext'));
  await ph.waitForFunction(() => window.app.view.pages[0].el.classList.contains('scanedit'), null, { timeout: 5000 }).catch(() => {});
  check('phone: scan mode on', await ph.evaluate(() => window.app.view.pages[0].el.classList.contains('scanedit')));
  check('phone: touch-action none on the capture layer', await ph.evaluate(() => getComputedStyle(window.app.view.pages[0].el.querySelector('.capLayer')).touchAction === 'none'));
  const scroller = await ph.evaluate(() => { const e = window.app.view.root; e.dataset.sc = '1'; return e.scrollTop; });
  const pbp = await scrollBox(ph), zp = await ph.evaluate(() => window.app.active.zoom);
  check('phone: the page area can scroll (so the no-scroll check means something)', scroller !== null && await ph.evaluate(() => { const e = document.querySelector('[data-sc]'); return e.scrollHeight > e.clientHeight + 50; }));
  const sTop = await ph.evaluate(() => { const e = document.querySelector('[data-sc]'); return e ? e.scrollTop : 0; });
  const cdp = await ph.context().newCDPSession(ph);
  const tx = (t, x, y) => cdp.send('Input.dispatchTouchEvent', { type: t, touchPoints: t === 'touchEnd' ? [] : [{ x, y }] });
  const x0 = pbp.x + WORDS.x * zp, y0 = pbp.y + WORDS.y * zp, x1 = pbp.x + (WORDS.x + WORDS.w) * zp, y1 = pbp.y + (WORDS.y + WORDS.h) * zp;
  await tx('touchStart', x0, y0); for (let i = 1; i <= 10; i++) { await tx('touchMove', x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10); await ph.waitForTimeout(16); } await tx('touchEnd'); await ph.waitForTimeout(500);
  const sAfter = await ph.evaluate(() => { const e = document.querySelector('[data-sc]'); return e ? e.scrollTop : 0; });
  const po = await ph.evaluate(() => (window.app.active.objects[0] || []).map((o) => ({ scan: o.scan, cover: !!o.cover })));
  check('phone: finger drag made a patch + text box', po.length === 1 && po[0].scan && po[0].cover, JSON.stringify(po));
  check('phone: the page did not scroll while dragging', Math.abs(sAfter - sTop) < 2, `${sTop} -> ${sAfter}`);
  await ph.screenshot({ path: path.join(shots, '3-phone.png') });

  await browser.close(); srv.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
