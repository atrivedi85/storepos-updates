// Run after node build.mjs with Chrome, Electron, and playwright-core.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { chromium, _electron } = require('playwright-core');
const { PDFDocument, degrees } = require('pdf-lib');

const root = path.resolve(__dirname, '..');
const web = path.join(root, 'dist-web/app');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'editing-test' } }));
    return;
  }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  const file = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname);
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});

async function fixture(page) {
  const raster = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 900;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.font = 'bold 70px Arial'; ctx.fillStyle = 'black';
    ctx.fillText('Invoice number 5832', 80, 185);
    ctx.fillText('Payment due Friday', 80, 320);
    const scan = c.toDataURL('image/png').split(',')[1];
    c.width = 80; c.height = 50;
    const tile = c.getContext('2d');
    tile.fillStyle = 'navy'; tile.fillRect(2, 2, 76, 46);
    return { scan, image: c.toDataURL('image/png').split(',')[1] };
  });
  const pdf = await PDFDocument.create();
  const image = await pdf.embedPng(Buffer.from(raster.image, 'base64'));
  const first = pdf.addPage([600, 450]);
  first.drawText('Area beneath image', { x: 48, y: 375 });
  first.drawImage(image, { x: 40, y: 350, width: 90, height: 59 });
  first.drawImage(image, { x: 330, y: 270, width: 90, height: 59 });
  first.drawText('Original selectable text', { x: 55, y: 230 });
  const scan = pdf.addPage([600, 450]);
  scan.drawImage(await pdf.embedPng(Buffer.from(raster.scan, 'base64')), { x: 0, y: 0, width: 600, height: 450 });
  const rotated = pdf.addPage([600, 450]);
  rotated.setCropBox(15, 20, 565, 400);
  rotated.setRotation(degrees(90));
  rotated.drawImage(image, { x: 40, y: 350, width: 90, height: 59 });
  return pdf.save();
}

async function openPdf(page, bytes) {
  await page.waitForFunction(() => window.app?.openBytes);
  await page.evaluate(async bin => {
    window.openDoc = await window.app.openBytes(Uint8Array.from(bin), 'Editing and OCR fixture.pdf');
  }, [...bytes]);
}
async function atPage(page, index) {
  await page.evaluate(i => { window.app.view.scrollToPage(i); }, index);
  await page.waitForFunction(i => window.app.active.currentPage === i, index);
}
async function pixels(page, index) {
  const data = await page.evaluate(async i => {
    const view = await window.app.active.getPage(i);
    const viewport = view.getViewport({ scale: 1 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    await view.render({ canvas, viewport }).promise;
    return Array.from(canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data);
  }, index);
  return require('node:crypto').createHash('sha256').update(Buffer.from(data)).digest('hex');
}

async function imageChecks(page, bytes) {
  await openPdf(page, bytes);
  const edit = page.locator('[data-action=embeddedImage]');
  const snapshot = await pixels(page, 0);
  await edit.click();
  await page.getByRole('heading', { name: 'Edit embedded images' }).waitFor();
  assert.equal(await page.locator('select[aria-label="Embedded image"] option').count(), 2);
  const marker = page.getByRole('button', { name: 'Select image 1' });
  const box = await marker.boundingBox();
  const xBefore = Number(await page.locator('#embedded-x').inputValue());
  await page.mouse.move(box.x + 9, box.y + 9);
  await page.mouse.down();
  await page.mouse.move(box.x + 35, box.y + 27, { steps: 4 });
  await page.mouse.up();
  assert.ok(Number(await page.locator('#embedded-x').inputValue()) > xBefore + 10);
  await page.locator('#embedded-x').fill('180');
  await page.locator('#embedded-y').fill('170');
  await page.locator('#embedded-width').fill('150');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByText('Image updated.').waitFor();
  assert.notEqual(await pixels(page, 0), snapshot);
  await edit.click();
  await page.getByRole('heading', { name: 'Edit embedded images' }).waitFor();
  for (const [id, expected] of [['embedded-x', 180], ['embedded-y', 170], ['embedded-width', 150]]) {
    assert.equal(Number(await page.locator('#' + id).inputValue()), expected);
  }
  await page.getByRole('combobox', { name: 'Embedded image' }).selectOption('1');
  assert.equal(Number(await page.locator('#embedded-x').inputValue()), 330);
  await page.getByRole('button', { name: 'Remove image' }).click();
  await page.getByText('Image removed.').waitFor();
  await edit.click();
  await page.getByRole('heading', { name: 'Edit embedded images' }).waitFor();
  assert.equal(await page.locator('select[aria-label="Embedded image"] option').count(), 1);
  await page.getByRole('button', { name: 'Cancel' }).click();
  const text = await page.evaluate(async () => (await window.app.active.getText(0)).text);
  assert.match(text, /Area beneath image.*Original selectable text/);
  await page.waitForFunction(() => !window.app.busy);
  assert.equal(await page.evaluate(() => window.app.active.past.length), 2);
  await page.evaluate(async () => { await window.app.undo(); await window.app.undo(); });
  assert.deepEqual(await page.evaluate(() => Array.from(window.app.active.bytes)), [...bytes]);
  // The history must restore the original PDF bytes, including both image placements.
  await atPage(page, 2);
  await edit.click();
  await page.getByRole('heading', { name: 'Edit embedded images' }).waitFor();
  await page.locator('#embedded-x').fill('125');
  await page.locator('#embedded-y').fill('160');
  await page.locator('#embedded-width').fill('100');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByText('Image updated.').first().waitFor();
  await page.waitForFunction(() => !window.app.busy);
  await edit.click();
  await page.getByRole('heading', { name: 'Edit embedded images' }).waitFor();
  for (const [id, expected] of [['embedded-x', 125], ['embedded-y', 160], ['embedded-width', 100]]) {
    assert.equal(Number(await page.locator('#' + id).inputValue()), expected);
  }
  await page.getByRole('button', { name: 'Cancel' }).click();
}

async function ocrChecks(page, bytes, rightClick = false) {
  await openPdf(page, bytes);
  await atPage(page, 1);
  const snapshot = await pixels(page, 1);
  if (await page.locator('#mdocBar').isVisible()) {   // phones: Text in the bottom bar, then Make searchable
    await page.locator('#mdocBar [data-doc=text]').click();
    await page.locator('.msheet [data-id=ocr]').click();
  } else await page.locator('[data-action=ocr]').click();
  await page.getByRole('button', { name: 'Recognize text', exact: true }).last().click();
  await page.getByText('Text is ready to select and copy on 1 page.').waitFor({ timeout: 30_000 });
  const text = await page.evaluate(async () => (await window.app.active.getText(1)).text);
  assert.match(text, /Invoice number 5832/);
  assert.match(text, /Payment due Friday/);
  assert.equal(await pixels(page, 1), snapshot);
  const layer = page.locator('.page[data-page="1"] .textLayer');
  await layer.locator('span').filter({ hasText: 'Invoice' }).first().waitFor();
  if (rightClick) {
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => { window.clipText = text; },
    }, configurable: true }); });
    const word = layer.locator('span').filter({ hasText: 'Invoice' }).first();
    await word.evaluate(span => {
      const range = document.createRange();
      range.selectNodeContents(span);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await word.click({ button: 'right' });
    await page.getByText('Copy text', { exact: true }).click();
    await page.waitForFunction(() => window.clipText?.includes('Invoice'));
  }
  let saved = await page.evaluate(() => Array.from(window.app.active.bytes));
  if (rightClick) {
    // Exercise the normal web Save action, then reopen the downloaded PDF.
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    const [download, savedOk] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.app.save())]);
    assert.equal(savedOk, true);
    saved = await fs.readFile(await download.path());
  }
  await page.evaluate(() => window.app.undo());
  assert.equal(await page.evaluate(async () => (await window.app.active.getText(1)).text.trim()), '');
  await openPdf(page, saved);
  assert.match(await page.evaluate(async () => (await window.app.active.getText(1)).text), /Invoice number 5832/);
  if (rightClick) {
    // Right-click quick actions on selected text (Milan, Dec 2026): four primary + two customizable.
    const menu = page.locator('.menu');
    const selWord = async () => {
      const w = layer.locator('span').filter({ hasText: 'Invoice' }).first();
      await w.evaluate((span) => { const r = document.createRange(); r.selectNodeContents(span); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
      await w.click({ button: 'right' });
      await menu.waitFor();
    };
    await selWord();
    for (const lbl of ['Copy text', 'Highlight', 'Comment', 'Paste image', 'Underline', 'Strikeout', 'Customize right-click\u2026']) {
      assert.ok(await menu.getByText(lbl, { exact: true }).count() === 1, 'right-click menu has "' + lbl + '"');
    }
    await menu.getByText('Highlight', { exact: true }).click();
    assert.ok(await page.evaluate(() => window.app.active.objectsOn(1).some((o) => o.type === 'markup' && o.kind === 'highlight')), 'right-click Highlight marks up the selected text');
    await page.evaluate(() => window.app.undo());
    await selWord();
    await menu.getByText('Comment', { exact: true }).click();
    await page.locator('.modal-bg textarea').fill('check this figure');
    await page.locator('.modal-bg button.primary').click();
    assert.ok(await page.evaluate(() => { const o = window.app.active.objectsOn(1); return o.some((x) => x.type === 'markup' && x.kind === 'highlight') && o.some((x) => x.type === 'note' && x.text === 'check this figure'); }), 'right-click Comment highlights the text and pins a note with the comment');
    await page.evaluate(() => { window.app.undo(); });
    // Customize: swap an extra shortcut and see it in the menu
    await selWord();
    await menu.getByText('Customize right-click\u2026', { exact: true }).click();
    await page.locator('.modal-bg select').first().selectOption('note');
    await page.locator('.modal-bg button.primary').click();
    await selWord();
    await menu.getByText('Sticky note', { exact: true }).waitFor();
    assert.ok(await menu.getByText('Underline', { exact: true }).count() === 0, 'a customized shortcut replaces the default one in the menu');
    await page.evaluate(() => { try { localStorage.removeItem('pdfstudio.quick1'); localStorage.removeItem('pdfstudio.quick2'); } catch { /* none */ } });
    await page.keyboard.press('Escape');
  }
  if (rightClick) {
    await atPage(page, 1);
    await page.locator('[data-action=embeddedImage]').click();
    await page.getByText('Image changes clear recognized text', { exact: false }).waitFor();
    await page.locator('#embedded-x').fill('25');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByText('Image updated.').last().waitFor();
    await page.waitForFunction(() => !window.app.busy);
    assert.equal(await page.evaluate(async () => (await window.app.active.getText(1)).text.trim()), '');
  }
}

async function electronChecks(bytes) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pdfstudio-editing-'));
  let electron;
  try {
    const preload = path.join(dir, 'preload.cjs');
    const start = path.join(dir, 'main.cjs');
    await fs.writeFile(preload, [
      "const { contextBridge } = require('electron');",
      "const noop = () => {};",
      "contextBridge.exposeInMainWorld('api', {",
      "version: async () => 'test', authStatus: async () => ({ signedIn: true, username: 'editing-test' }),",
      "initFiles: async () => [], getRecent: async () => [], onAuthChanged: noop, onUpdate: noop,",
      "onOpenFiles: noop, onCloudEvent: noop, onCloseRequest: noop, setTitle: noop,",
      "});",
    ].join('\n'));
    await fs.writeFile(start, [
      "const { app, BrowserWindow } = require('electron');",
      'app.setPath("userData", ' + JSON.stringify(path.join(dir, 'profile')) + ');',
      "app.whenReady().then(() => {",
      'const win = new BrowserWindow({ width: 1280, height: 840, webPreferences: { preload: ' +
        JSON.stringify(preload) + ', contextIsolation: true, sandbox: true } });',
      'win.loadFile(' + JSON.stringify(path.join(root, 'dist/renderer/index.html')) + ');',
      "});",
    ].join('\n'));
    electron = await _electron.launch({ executablePath: require('electron'), args: [start] });
    const page = await electron.firstWindow();
    page.on('console', m => { if (m.type() === 'error') console.error('Electron:', m.text()); });
    await imageChecks(page, bytes);
    await ocrChecks(page, bytes);
    console.log('PASS Windows Electron image editing and local OCR');
  } finally {
    await electron?.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome' });
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    const page = await browser.newPage({ viewport: { width: 2400, height: 840 } });   // 1.3.2: wide enough that no toolbar button is in "More"
    const external = [];
    await page.route('**/*', route => {
      if (!route.request().url().startsWith(url) && !route.request().url().startsWith('blob:')) {
        external.push(route.request().url());
        return route.abort();
      }
      return route.continue();
    });
    page.on('console', m => { if (m.type() === 'error') console.error('Web:', m.text()); });
    await page.goto(url);
    const bytes = await fixture(page);
    await imageChecks(page, bytes);
    await ocrChecks(page, bytes, true);
    assert.deepEqual(external, []);
    console.log('PASS web image editing, undo, and selectable OCR across save and reopen');
    const mobile = await browser.newContext({
      viewport: { width: 412, height: 850 }, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/139 Mobile Safari/537.36 PdfStudioAndroid/1',
    });
    const phone = await mobile.newPage();
    await phone.goto(url);
    await ocrChecks(phone, bytes);
    await mobile.close();
    console.log('PASS Android layout OCR');
    await electronChecks(bytes);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
