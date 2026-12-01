// Run after node build.mjs with Chrome, Electron, and playwright-core.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium, _electron } = require('playwright-core');
const { PDFDocument, PDFDict, PDFName } = require('pdf-lib');

const root = path.resolve(__dirname, '..');
const web = path.join(root, 'dist-web/app');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'clipboard-test' } }));
    return;
  }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  const file = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname);
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});

// Keep tests isolated from the user's actual clipboard.
function fakeClipboard() {
  let text = '';
  let items = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async value => { text = value; items = []; },
    readText: async () => text,
    write: async value => { items = value; text = ''; },
    read: async () => items,
  } });
}

async function openPdf(page, pdf) {
  await page.waitForFunction(() => window.app?.openBytes);
  await page.evaluate(bytes => window.app.openBytes(Uint8Array.from(bytes), 'Clipboard fixture.pdf'), [...pdf]);
  await page.locator('.page[data-page="0"] .textLayer span').first().waitFor({ state: 'attached' });
}

const canvasImage = page => page.evaluate(() => {
  const c = document.createElement('canvas');
  c.width = 80;
  c.height = 50;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'navy';
  ctx.fillRect(0, 0, c.width, c.height);
  return c.toDataURL('image/png').split(',')[1];
});

async function placeImage(page, png) {
  await page.evaluate(async base64 => {
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const app = window.app;
    app.startPlacing(await app.makeAsset(bytes), 120);
  }, png);
  await page.locator('.page[data-page="0"] .capLayer').click({ position: { x: 175, y: 175 } });
  return page.locator('.page[data-page="0"] .obj.image').last();
}

async function desktopChecks(page, pdf) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openPdf(page, pdf);
  const menu = page.locator('#menu-root .menu');
  const item = name => menu.getByRole('button', { name: new RegExp('^' + name) });
  const text = page.locator('.page[data-page="0"] .textLayer span').filter({ hasText: 'Selectable PDF text' }).first();
  await text.evaluate(node => {
    const selection = window.getSelection(), range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await text.click({ button: 'right' });
  await item('Copy text').click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Selectable PDF text');

  await page.evaluate(() => window.app.editor.setTool('textbox'));
  await page.locator('.page[data-page="0"] .capLayer').click({ position: { x: 135, y: 120 } });
  const field = page.locator('.obj[contenteditable=true]');
  await field.pressSequentially('Draft text');
  await page.keyboard.press('Control+a');
  await field.click({ button: 'right' });
  await item('Copy').click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Draft text');
  await page.evaluate(() => navigator.clipboard.writeText('Pasted text'));
  await field.click({ button: 'right' });
  await item('Select all').click();
  await field.click({ button: 'right' });
  await item('Paste').click();
  await field.getByText('Pasted text', { exact: true }).waitFor();
  await page.keyboard.press('Escape');

  const png = await canvasImage(page);
  const image = await placeImage(page, png);
  await image.click({ button: 'right' });
  await item('Copy image').click();
  await page.getByRole('button', { name: 'Paste image', exact: true }).click();
  assert.equal(await page.locator('.page[data-page="0"] .obj.image').count(), 2);
  await image.click({ button: 'right' });
  await item('Cut image').click();
  assert.equal(await page.locator('.page[data-page="0"] .obj.image').count(), 1);
  await page.keyboard.press('Control+Shift+ArrowDown');
  await page.getByRole('button', { name: 'Paste image', exact: true }).click();
  const moved = page.locator('.page[data-page="1"] .obj.image');
  await moved.waitFor();
  const coords = await moved.boundingBox();
  await page.mouse.move(coords.x + 12, coords.y + 12);
  await page.mouse.down();
  await page.mouse.move(coords.x + 55, coords.y + 40, { steps: 6 });
  await page.mouse.up();
  const after = await moved.boundingBox();
  assert.ok(after.x > coords.x + 20 && after.y > coords.y + 15, 'Pasted image can be dragged');
  await page.keyboard.press('Control+z');
  assert.ok(Math.abs((await moved.boundingBox()).x - coords.x) < 2, 'image move can be undone');
  await page.keyboard.press('Control+Shift+z');
  assert.ok((await moved.boundingBox()).x > coords.x + 20, 'image move can be redone');

  await page.evaluate(png => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(png), c => c.charCodeAt(0))], 'Clipboard.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true, bubbles: true }));
  }, png);
  await page.waitForFunction(() => window.app.active.objects[1].filter(o => o.type === 'image').length === 2);
  const saved = await page.evaluate(async () => Array.from((await window.__dbg.buildPdf(window.app.active)).bytes));
  const doc = await PDFDocument.load(Uint8Array.from(saved));
  const resources = doc.getPage(1).node.Resources();
  assert.ok(resources.lookup(PDFName.of('XObject'), PDFDict).keys().length >= 2);
  assert.deepEqual(errors, []);
}

async function phoneChecks(browser, url, pdf) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await context.addInitScript(fakeClipboard);
    const page = await context.newPage();
    await page.goto(url);
    await openPdf(page, pdf);
    const image = await placeImage(page, await canvasImage(page));
    const rect = await image.boundingBox();
    const old = await image.evaluate(node => parseFloat(node.style.left));
    const cdp = await context.newCDPSession(page);
    const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ id: 0, x, y }] });
    await send('touchStart', rect.x + 12, rect.y + 12);
    await send('touchMove', rect.x + 33, rect.y + 19);
    await send('touchMove', rect.x + 55, rect.y + 31);
    await send('touchEnd');
    assert.ok(await image.evaluate(node => parseFloat(node.style.left)) > old + 25);
    console.log('PASS one-finger image drag on a phone');
  } finally { await context.close(); }
}

async function windowsChecks(pdf) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pdfstudio-clipboard-'));
  let electron;
  try {
    const preload = path.join(dir, 'preload.cjs');
    const start = path.join(dir, 'main.cjs');
    await fs.writeFile(preload, `
      const { contextBridge } = require('electron');
      const noop = () => {};
      contextBridge.exposeInMainWorld('api', {
        version: async () => 'test', authStatus: async () => ({ signedIn: true, username: 'clipboard-test' }),
        initFiles: async () => [], getRecent: async () => [], onAuthChanged: noop, onUpdate: noop,
        onOpenFiles: noop, onCloudEvent: noop, onCloseRequest: noop, setTitle: noop,
      });
    `);
    await fs.writeFile(start, `
      const { app, BrowserWindow } = require('electron');
      app.setPath('userData', ${JSON.stringify(path.join(dir, 'profile'))});
      app.whenReady().then(() => {
        const win = new BrowserWindow({ show: false, width: 1280, height: 840, webPreferences: {
          preload: ${JSON.stringify(preload)}, contextIsolation: true, sandbox: true,
        } });
        win.loadFile(${JSON.stringify(path.join(root, 'dist/renderer/index.html'))});
      });
    `);
    electron = await _electron.launch({ executablePath: require('electron'), args: [start] });
    const page = await electron.firstWindow();
    await page.waitForFunction(() => window.app);
    await page.evaluate(fakeClipboard);
    await desktopChecks(page, pdf);
    console.log('PASS Windows right-click text and image clipboard tools');
  } finally {
    await electron?.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    const fixture = await PDFDocument.create();
    for (let i = 0; i < 2; i++) fixture.addPage([612, 792]).drawText('Selectable PDF text', { x: 60, y: 730 });
    const bytes = await fixture.save();
    browser = await chromium.launch({ channel: 'chrome' });
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
    await page.addInitScript(fakeClipboard);
    await page.goto(url);
    await desktopChecks(page, bytes);
    console.log('PASS web right-click text and image clipboard tools');
    await phoneChecks(browser, url, bytes);
    await windowsChecks(bytes);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
