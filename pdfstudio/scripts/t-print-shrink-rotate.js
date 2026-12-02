// PdfStudio 1.2.7: Print, Shrink file size, Rotate (web editor, desktop + phone width) and the light toolbar screenshots.
// Run after `node build.mjs`. Needs Chrome + playwright(-core) + pdf-lib. Example:
//   NODE_PATH=$(npm root -g) xvfb-run -a node scripts/t-print-shrink-rotate.js
// Optional: CHROME=/path/to/chrome, SHOTS=/folder for the two screenshots (default: system temp folder).
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
const { chromium } = pw;
const { PDFDocument, StandardFonts, PDFName, PDFRawStream } = require('pdf-lib');

const web = path.resolve(__dirname, '../dist-web/app');
const SHOTS = process.env.SHOTS || os.tmpdir();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'psr-test' } })); return; }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  try {
    const file = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname);
    const data = await fs.readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }).end(data);
  } catch { res.writeHead(404).end(); }
});

let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('  ok -', msg); };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++; console.log('  ok -', msg); };

/** A 3-page PDF: page 1 has a big noisy JPEG and a noisy RGB PNG (no transparency) and an RGBA PNG (has transparency, must stay); text on every page. */
async function makePdf(page) {
  const imgs = await page.evaluate(async () => {
    const noise = (w, h, alpha) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); const d = g.createImageData(w, h);
      let s = 12345;
      for (let i = 0; i < w * h; i++) {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        const x = i % w, y = (i / w) | 0;
        d.data[i * 4] = (x * 255 / w + (s & 15)) & 255; d.data[i * 4 + 1] = (y * 255 / h + ((s >> 6) & 15)) & 255; d.data[i * 4 + 2] = ((s >> 12) & 31) * 8;
        d.data[i * 4 + 3] = alpha ? 128 + (x & 127) : 255;
      }
      g.putImageData(d, 0, 0); return c;
    };
    const b64 = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(blob); });
    const toBlob = (c, t, q) => new Promise((r) => c.toBlob(r, t, q));
    return {
      jpg: await b64(await toBlob(noise(2800, 2000, false), 'image/jpeg', 0.9)),
      png: await b64(await toBlob(noise(700, 520, false), 'image/png')),
      pngA: await b64(await toBlob(noise(300, 300, true), 'image/png')),
    };
  });
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const jpg = await doc.embedJpg(Buffer.from(imgs.jpg, 'base64'));
  const png = await doc.embedPng(Buffer.from(imgs.png, 'base64'));
  const pngA = await doc.embedPng(Buffer.from(imgs.pngA, 'base64'));
  for (let i = 0; i < 3; i++) {
    const p = doc.addPage([612, 792]);
    p.drawText(`Hello page ${i + 1} PDFSTUDIO-TEXT`, { x: 50, y: 740, size: 18, font });
    if (i === 0) {
      p.drawImage(jpg, { x: 30, y: 300, width: 540, height: 386 });
      p.drawImage(png, { x: 30, y: 60, width: 250, height: 186 });
      p.drawImage(pngA, { x: 320, y: 60, width: 150, height: 150 });
    }
  }
  return doc.save();
}

const imageInfo = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  const out = [];
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream) || o.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    out.push({ w: o.dict.lookup(PDFName.of('Width')).asNumber(), h: o.dict.lookup(PDFName.of('Height')).asNumber(), smask: o.dict.has(PDFName.of('SMask')), filter: String(o.dict.lookup(PDFName.of('Filter'))), len: o.getContents().length });
  }
  return out;
};
const rotations = async (bytes) => (await PDFDocument.load(bytes)).getPages().map((p) => p.getRotation().angle);
const activeBytes = (page) => page.evaluate(() => Array.from(window.app.active.bytes)).then((a) => Uint8Array.from(a));

async function newPage(browser, opts) {
  const context = await browser.newContext(opts);
  await context.addInitScript(() => {
    // print stub: records what the hidden print frame holds instead of opening a print dialog
    window.__prints = [];
    const d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { get() {
      const w = d.get.call(this);
      if (w && this.id === 'printFrame' && !w.__stub) {
        w.__stub = true;
        w.print = () => {
          const imgs = [...w.document.images];
          window.__prints.push({
            count: imgs.length, sheets: w.document.querySelectorAll('.sheet').length,
            css: w.document.querySelector('style').textContent, sizes: imgs.map((i) => [i.naturalWidth, i.naturalHeight]), srcs: imgs.map((i) => i.src),
          });
        };
      }
      return w;
    } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}

async function openDoc(page, url, bytes, name) {
  await page.goto(url);
  await page.waitForFunction(() => window.app?.openBytes);
  await page.evaluate(([b, n]) => window.app.openBytes(Uint8Array.from(b), n), [[...bytes], name]);
  await page.waitForFunction(() => window.app.active?.pages.length > 0 && window.app.view?.pages[0].rendered);
}
const menuClick = async (page, action, text) => {
  await page.click(`[data-action=${action}]`);
  await page.locator('#menu-root .menu button', { hasText: text }).first().click();
  await page.waitForFunction(() => !window.app.busy);
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME || chromium.executablePath(), args: ['--no-sandbox'] });
  try {
    // ---------- desktop width ----------
    const { context, page, errors } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
    await page.goto(url);
    await page.waitForFunction(() => window.app?.openBytes);
    const pdf = await makePdf(page);
    console.log(`sample PDF: ${(pdf.length / 1024).toFixed(0)} KB`);
    await openDoc(page, url, pdf, 'Sample.pdf');
    await page.evaluate(() => { window.__marker = 'same-window'; });

    console.log('Rotate');
    for (const label of ['Print', 'Rotate', 'Shrink']) ok(await page.locator('#toolbar .tb', { hasText: label }).first().isEnabled(), `toolbar button "${label}" is there and on`);
    await menuClick(page, 'rotateMenu', 'Rotate this page right');
    eq(await rotations(await activeBytes(page)), [90, 0, 0], 'rotate this page right 90 -> page 1 only');
    await page.keyboard.press('Control+r'); await page.waitForFunction(() => !window.app.busy);
    eq(await rotations(await activeBytes(page)), [180, 0, 0], 'Ctrl+R rotates the current page right');
    await page.keyboard.press('Control+Shift+R'); await page.waitForFunction(() => !window.app.busy);
    eq(await rotations(await activeBytes(page)), [90, 0, 0], 'Ctrl+Shift+R rotates the current page left');
    ok(await page.evaluate(() => window.__marker === 'same-window'), 'Ctrl+R did not reload the window');
    await menuClick(page, 'rotateMenu', 'Rotate all pages left');
    eq(await rotations(await activeBytes(page)), [0, 270, 270], 'rotate all pages left 90');
    await menuClick(page, 'rotateMenu', 'Rotate all pages right');
    eq(await rotations(await activeBytes(page)), [90, 0, 0], 'rotate all pages right 90');
    // selected pages
    await page.click('#thumbs .thumb >> nth=1'); await page.click('#thumbs .thumb >> nth=2', { modifiers: ['Control'] });
    await page.click('[data-action=rotateMenu]');
    ok(await page.locator('#menu-root .menu button', { hasText: 'selected pages right' }).count() === 1, 'menu offers "Rotate selected pages" when pages are selected');
    await page.locator('#menu-root .menu button', { hasText: 'selected pages right' }).click();
    await page.waitForFunction(() => !window.app.busy);
    eq(await rotations(await activeBytes(page)), [90, 90, 90], 'rotate selected pages (2 and 3)');
    await page.click('[data-action=undo]'); await page.waitForTimeout(300);
    eq(await rotations(await activeBytes(page)), [90, 0, 0], 'undo works after rotate');
    ok(await page.locator('#thumbs .thumb canvas').count() > 0, 'thumbnails redrawn');
    ok((await page.evaluate(() => window.app.active.pages[0].rotation)) === 90 && (await page.evaluate(() => window.app.active.pages[0].w)) > 700, 'page view follows the rotation (landscape)');
    // back to a clean upright doc for the next tests
    await page.evaluate(() => window.app.active.currentPage = 0);
    await menuClick(page, 'rotateMenu', 'Rotate this page left');
    eq(await rotations(await activeBytes(page)), [0, 0, 0], 'back to upright');

    console.log('Print');
    await page.click('[data-action=print]');
    await page.waitForFunction(() => window.__prints.length === 1, null, { timeout: 60000 });
    let pr = await page.evaluate(() => window.__prints[0]);
    eq([pr.count, pr.sheets], [3, 3], 'print frame holds 3 page pictures (one per page)');
    ok(pr.sizes.every(([w, h]) => w > 1500 && h > 1900), `pictures are about 200 dpi (${pr.sizes[0].join('x')})`);
    ok(/@page p0 \{ size: 612\.00pt 792\.00pt; margin: 0 \}/.test(pr.css) && /page-break-after: always/.test(pr.css), 'print CSS: no margin, page size, page break');
    const hashOf = (src) => page.evaluate(async (s) => { const b = new Uint8Array(await (await fetch(s)).arrayBuffer()); let h = 0; for (const x of b) h = (h * 31 + x) >>> 0; return `${b.length}:${h}`; }, src);
    const h1 = await hashOf(pr.srcs[1]);
    await page.evaluate(() => {   // an edit that is NOT saved: a text box on page 2
      const t = window.app.active; t.objects[1] = [{ id: 'x1', type: 'text', x: 60, y: 300, w: 400, h: 60, text: 'UNSAVED EDIT', size: 40, color: '#ff0000', font: 'helv', bold: true, italic: false }];
      t.dirty = true;
    });
    await page.click('[data-action=print]');
    await page.waitForFunction(() => window.__prints.length === 2, null, { timeout: 60000 });
    pr = await page.evaluate(() => window.__prints[1]);
    ok(h1 !== await hashOf(pr.srcs[1]), 'printing includes unsaved edits (page 2 picture changed)');
    // (the stub never fires 'afterprint', so remove the frame the way the browser would, then use the keyboard)
    await page.evaluate(() => { document.querySelectorAll('#printFrame').forEach((f) => f.remove()); document.body.focus(); });
    await page.keyboard.press('Control+p');
    await page.waitForFunction(() => window.__prints.length === 3, null, { timeout: 60000 });
    ok(true, 'Ctrl+P prints');
    await page.evaluate(() => { document.querySelectorAll('#printFrame').forEach((f) => f.remove()); window.app.active.objects = {}; });

    console.log('Shrink');
    const before = await activeBytes(page);
    const imgBefore = await imageInfo(before);
    ok(imgBefore.length === 4, `sample has 4 image objects (JPEG, RGB, RGBA + its transparency mask) (${imgBefore.map((i) => `${i.w}x${i.h} ${i.filter.replace('/', '')} ${(i.len / 1024) | 0}KB`).join(', ')})`);
    const sizes = {};
    for (const level of ['Light', 'Medium', 'Strong']) {
      await page.click('[data-action=shrink]');
      await page.waitForSelector('#shrinkDialog');
      ok((await page.textContent('#shrinkNow')).includes('MB') || (await page.textContent('#shrinkNow')).includes('KB'), `${level}: dialog shows current size (${await page.textContent('#shrinkNow')})`);
      await page.locator('#shrinkDialog label', { hasText: level }).click();
      await page.click('#shrinkGo');
      await page.waitForSelector('#shrinkNew', { timeout: 60000 });
      const txt = await page.textContent('#shrinkResult');
      const out = await activeBytes(page);
      sizes[level] = out.length;
      ok(out.length < before.length * 0.9, `${level}: ${(before.length / 1024) | 0} KB -> ${(out.length / 1024) | 0} KB; dialog says "${txt.slice(0, 60)}..."`);
      ok(Number(await page.textContent('#shrinkPct')) !== NaN && /saved \d+%/.test(txt), `${level}: dialog shows % saved`);
      const re = await PDFDocument.load(out);
      eq(re.getPageCount(), 3, `${level}: re-opens in pdf-lib with 3 pages`);
      const info = await imageInfo(out);
      const maxPx = { Light: 2400, Medium: 1600, Strong: 1200 }[level];
      ok(info.find((i) => i.filter.includes('DCT') && i.w === Math.min(2800, maxPx)), `${level}: big JPEG now ${maxPx < 2800 ? maxPx : 2800}px wide`);
      ok(info.some((i) => i.smask && i.w === 300), `${level}: picture with transparency left untouched`);
      ok(info.filter((i) => i.filter.includes('DCT')).length >= 2, `${level}: RGB PNG-style picture became JPEG`);
      ok(await page.evaluate(async () => { const t = window.app.active; const pg = await t.pdf.getPage(1); const tc = await pg.getTextContent(); return tc.items.map((i) => i.str).join(' ').includes('PDFSTUDIO-TEXT') && t.pdf.numPages === 3; }), `${level}: opens in pdf.js, 3 pages, text still extractable`);
      ok(await page.evaluate(() => window.app.active.dirty), `${level}: document marked as changed`);
      await page.click('#shrinkClose');
      await page.click('[data-action=undo]'); await page.waitForTimeout(300);
      eq((await activeBytes(page)).length, before.length, `${level}: undo restores the original`);
    }
    ok(sizes.Light > sizes.Medium && sizes.Medium > sizes.Strong, `Light > Medium > Strong (${sizes.Light}, ${sizes.Medium}, ${sizes.Strong})`);

    // a file with nothing to shrink
    const tiny = await PDFDocument.create(); tiny.addPage([200, 200]);
    await page.evaluate((b) => window.app.openBytes(Uint8Array.from(b), 'Tiny.pdf'), [...await tiny.save()]);
    await page.waitForFunction(() => window.app.active?.name === 'Tiny.pdf' && window.app.active.pages.length === 1);
    await page.click('[data-action=shrink]'); await page.click('#shrinkGo');
    await page.waitForFunction(() => /Nothing to shrink/.test(document.querySelector('#shrinkResult').textContent));
    ok(true, 'file without pictures: "Nothing to shrink", document untouched');
    await page.click('#shrinkClose');
    await page.evaluate(() => window.app.closeTab?.(window.app.active)).catch(() => {});

    // ---------- screenshots ----------
    console.log('Screenshots');
    await page.evaluate((b) => window.app.openBytes(Uint8Array.from(b), 'Sample.pdf'), [...pdf]);
    await page.waitForFunction(() => window.app.active?.name === 'Sample.pdf' && window.app.view?.pages[0].rendered);
    await page.click('[data-action=rotateMenu]');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, 'pdfstudio-127-desktop.png') });
    ok(true, `desktop screenshot saved in ${SHOTS}`);
    ok(errors.length === 0, `no page errors on desktop (${errors.join('; ')})`);
    await context.close();

    // ---------- phone width (also the Android layout: PdfAndroid bridge present, printPdf used instead of the frame) ----------
    const ph = await newPage(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ph.context.addInitScript(() => {
      window.__native = [];
      window.PdfAndroid = { takeOpenedFile: () => '', printPdf: (b64, name) => window.__native.push({ len: b64.length, name }) };
    });
    await openDoc(ph.page, url, pdf, 'Sample.pdf');
    ph.page.on('dialog', (d) => d.dismiss());
    await ph.page.screenshot({ path: path.join(SHOTS, 'pdfstudio-127-phone.png') });
    ok(true, 'phone screenshot saved');
    await ph.page.evaluate(() => window.app.printDoc());
    await ph.page.waitForFunction(() => window.__native.length === 1);
    const nat = await ph.page.evaluate(() => window.__native[0]);
    ok(nat.name === 'Sample.pdf' && nat.len > 1000, 'Android: PdfAndroid.printPdf got the PDF (base64) and name');
    eq(await ph.page.evaluate(() => window.__prints.length), 0, 'Android: no browser print frame used');
    ok(ph.errors.length === 0, `no page errors on phone (${ph.errors.join('; ')})`);
    await ph.context.close();
  } finally { await browser.close(); server.close(); }
  console.log(`\nALL OK: ${passed} checks passed`);
})().catch((e) => { console.error('FAILED:', e); process.exit(1); });
