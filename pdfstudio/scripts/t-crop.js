// Crop image (Dec 11 2026). Run after node build.mjs with Chrome and playwright(-core):  node scripts/t-crop.js
// Checks: crop a picture the person added (pixels really cut, stays in place, undo), and crop a picture already in the PDF
// through Edit images (hidden with a clip, still found and movable afterwards).
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
let chromium; try { ({ chromium } = require('playwright-core')); } catch { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); }
const { PDFDocument } = require('pdf-lib');

const root = path.resolve(__dirname, '..');
const web = path.join(root, 'dist-web/app');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'crop-test' } })); return; }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  const file = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname);
  try { const body = await fs.readFile(file); res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }).end(body); }
  catch { res.writeHead(404).end(); }
});

// left half navy, right half red, 80 x 50
const twoTone = page => page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 80; c.height = 50;
  const g = c.getContext('2d'); g.fillStyle = 'navy'; g.fillRect(0, 0, 40, 50); g.fillStyle = 'red'; g.fillRect(40, 0, 40, 50);
  return c.toDataURL('image/png').split(',')[1];
});

// in the crop dialog: start from the whole picture, pull the right-hand square to the middle, press Crop
async function keepLeftHalf(page, shot) {
  await page.getByRole('heading', { name: 'Crop image' }).waitFor();
  await page.getByRole('button', { name: 'Whole picture' }).click();
  const stage = await page.locator('.crop-stage').boundingBox();
  const east = await page.locator('.crop-h[data-h=e]').boundingBox();
  await page.mouse.move(east.x + east.width / 2, east.y + east.height / 2);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2, { steps: 5 });
  await page.mouse.up();
  if (shot) await page.screenshot({ path: shot });
  await page.getByRole('button', { name: 'Crop', exact: true }).click();
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => window.app?.openBytes);
    const png = await twoTone(page);

    // ---- a PDF with the two-tone picture already inside it, plus a blank second page
    const pdf = await PDFDocument.create();
    const first = pdf.addPage([600, 450]);
    first.drawText('Page with a picture', { x: 40, y: 410 });
    first.drawImage(await pdf.embedPng(Buffer.from(png, 'base64')), { x: 100, y: 200, width: 160, height: 100 });   // shows at left 100, top 150
    pdf.addPage([600, 450]).drawText('Second page', { x: 40, y: 410 });
    await page.evaluate(bytes => window.app.openBytes(Uint8Array.from(bytes), 'Crop fixture.pdf'), [...await pdf.save()]);
    await page.locator('.page[data-page="0"] .textLayer span').first().waitFor({ state: 'attached' });

    // ---- 1. a picture the person added
    await page.evaluate(async base64 => { const app = window.app; app.startPlacing(await app.makeAsset(Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))), 120); }, png);
    await page.locator('.page[data-page="0"] .capLayer').click({ position: { x: 380, y: 300 } });
    const obj = () => page.evaluate(() => { const o = window.app.active.objects[0].find(x => x.type === 'image'); return { x: o.x, y: o.y, w: o.w, h: o.h, asset: o.asset }; });
    const before = await obj();
    const placed = page.locator('.page[data-page="0"] .obj.image').last();
    await placed.click({ button: 'right' });
    await page.locator('#menu-root .menu').getByRole('button', { name: /^Crop image/ }).click();
    await keepLeftHalf(page, process.env.SHOT);
    await page.waitForFunction(a => window.app.active.objects[0].find(x => x.type === 'image').asset !== a, before.asset);
    const after = await obj();
    assert.ok(Math.abs(after.w - before.w / 2) < 1.5, 'half as wide: ' + after.w + ' of ' + before.w);
    assert.ok(Math.abs(after.x - before.x) < 0.01 && Math.abs(after.y - before.y) < 0.01 && Math.abs(after.h - before.h) < 0.01, 'the kept part stays where it was');
    const pixels = await page.evaluate(async id => {
      const a = window.app.active.assets.get(id), bmp = await createImageBitmap(new Blob([a.bytes], { type: a.mime }));
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
      return { w: bmp.width, h: bmp.height, right: [...g.getImageData(bmp.width - 2, 10, 1, 1).data] };
    }, after.asset);
    assert.equal(pixels.h, 50); assert.ok(Math.abs(pixels.w - 40) <= 1, 'the new picture is 40 wide: ' + pixels.w);
    assert.ok(pixels.right[2] > 100 && pixels.right[0] < 60, 'only the navy half is left: ' + pixels.right);
    const saved = await page.evaluate(async () => (await window.__dbg.buildPdf(window.app.active)).bytes.length);
    assert.ok(saved > 500, 'the PDF still saves');
    await page.keyboard.press('Control+z');
    assert.ok(Math.abs((await obj()).w - before.w) < 0.01, 'undo brings the whole picture back');
    await page.keyboard.press('Control+Shift+z');
    assert.ok(Math.abs((await obj()).w - before.w / 2) < 1.5, 'redo crops again');
    // the Crop image button in the options bar opens the same dialog; Cancel changes nothing
    await placed.click();
    await page.locator('#optionsbar').getByRole('button', { name: 'Crop image' }).click();
    await page.getByRole('heading', { name: 'Crop image' }).waitFor();
    await page.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await obj()).asset, after.asset);
    console.log('PASS crop a picture you added (right-click and the options bar), undo and redo');

    // ---- 2. a picture that was already in the PDF
    // an edit to the PDF itself reloads the tab: wait for the new bytes and the redrawn page
    const mark = () => page.evaluate(() => { window.__was = window.app.active.bytes; });
    const reloaded = async () => {
      await page.waitForFunction(() => window.app.active.bytes !== window.__was && !document.querySelector('.modal-bg'));
      await page.locator('.page[data-page="0"] .textLayer span').first().waitFor({ state: 'attached' });
      await page.waitForTimeout(300);
    };
    const openEdit = async () => { await page.locator('[data-action=embeddedImage]').click(); await page.getByRole('heading', { name: 'Edit embedded images' }).waitFor(); };
    await openEdit();
    assert.equal(Number(await page.locator('#embedded-width').inputValue()), 160);
    await mark();
    await page.getByRole('button', { name: /^Crop image/ }).click();
    await keepLeftHalf(page);
    await reloaded();
    const colour = (x, y) => page.evaluate(async ([x, y]) => {
      const pg = await window.app.active.getPage(0), vp = pg.getViewport({ scale: 1 });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await pg.render({ canvas: c, viewport: vp }).promise;
      return [...c.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3);
    }, [x, y]);
    if (process.env.DUMP) await fs.writeFile(process.env.DUMP, Buffer.from(await page.evaluate(() => Array.from(window.app.active.bytes))));
    let navy = await colour(140, 200), gone = await colour(220, 200);
    assert.ok(navy[2] > 100 && navy[0] < 60, 'the navy half still shows: ' + navy);
    assert.ok(gone[0] > 240 && gone[1] > 240 && gone[2] > 240, 'the red half is cut off: ' + gone);
    await openEdit();
    assert.ok(Math.abs(Number(await page.locator('#embedded-width').inputValue()) - 80) < 1.5, 'Edit images now shows the cropped width');
    assert.ok(Math.abs(Number(await page.locator('#embedded-x').inputValue()) - 100) < 0.5);
    // move it: the crop is kept
    await page.locator('#embedded-x').fill('300'); await page.locator('#embedded-y').fill('250');
    await mark();
    await page.getByRole('button', { name: 'Apply' }).click();
    await reloaded();
    navy = await colour(340, 300); gone = await colour(420, 300);
    assert.ok(navy[2] > 100 && navy[0] < 60, 'moved, navy half shows: ' + navy);
    assert.ok(gone[0] > 240 && gone[1] > 240, 'moved, red half still cut off: ' + gone);
    assert.ok((await colour(140, 200))[0] > 240, 'nothing left at the old place');
    await openEdit();
    assert.ok(Math.abs(Number(await page.locator('#embedded-width').inputValue()) - 80) < 1.5);
    await page.getByRole('button', { name: 'Cancel' }).click();
    // undo twice: the whole picture is back where it started
    await mark(); await page.keyboard.press('Control+z'); await reloaded();
    await mark(); await page.keyboard.press('Control+z'); await reloaded();
    const red = await colour(220, 200);
    assert.ok(red[0] > 200 && red[2] < 60, 'undo brings the red half back: ' + red);
    console.log('PASS crop a picture already in the PDF (Edit images), move it, undo');
    assert.deepEqual(errors, []);

    // ---- 3. on a phone: the Crop image button is in the options strip and the box follows a finger
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const p2 = await phone.newPage(); const errs2 = []; p2.on('pageerror', e => errs2.push(e.message));
      await p2.goto('http://127.0.0.1:' + server.address().port + '/');
      await p2.waitForFunction(() => window.app?.openBytes);
      const blank = await PDFDocument.create(); blank.addPage([612, 792]).drawText('Phone page', { x: 60, y: 730 });
      await p2.evaluate(bytes => window.app.openBytes(Uint8Array.from(bytes), 'Phone.pdf'), [...await blank.save()]);
      await p2.locator('.page[data-page="0"] .textLayer span').first().waitFor({ state: 'attached' });
      await p2.evaluate(async base64 => { const app = window.app; app.startPlacing(await app.makeAsset(Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))), 120); }, png);
      await p2.locator('.page[data-page="0"] .capLayer').tap({ position: { x: 150, y: 200 } });
      const w0 = await p2.evaluate(() => window.app.active.objects[0].find(x => x.type === 'image').w);
      await p2.locator('#optionsbar').getByRole('button', { name: 'Crop image' }).tap();
      await p2.getByRole('heading', { name: 'Crop image' }).waitFor();
      await p2.getByRole('button', { name: 'Whole picture' }).tap();
      const stage = await p2.locator('.crop-stage').boundingBox(), east = await p2.locator('.crop-h[data-h=e]').boundingBox();
      assert.ok(stage.x >= 0 && stage.x + stage.width <= 390, 'the picture fits the phone screen');
      const cdp = await phone.newCDPSession(p2);
      const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ id: 0, x, y }] });
      const cy = east.y + east.height / 2;
      await send('touchStart', east.x + east.width / 2, cy);
      await send('touchMove', stage.x + stage.width * 0.75, cy);
      await send('touchMove', stage.x + stage.width / 2, cy);
      await send('touchEnd');
      if (process.env.SHOT) await p2.screenshot({ path: process.env.SHOT.replace('.png', '-phone.png') });
      await p2.getByRole('button', { name: 'Crop', exact: true }).tap();
      await p2.waitForFunction(w => Math.abs(window.app.active.objects[0].find(x => x.type === 'image').w - w / 2) < 2, w0);
      assert.deepEqual(errs2, []);
      console.log('PASS crop on a phone with one finger');
    } finally { await phone.close(); }
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
