// Run after node build.mjs with Chrome, Electron, and playwright-core.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium, _electron } = require('playwright-core');
const { PDFDocument } = require('pdf-lib');

const web = path.resolve(__dirname, '../dist-web/app');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'pinch-test' } }));
    return;
  }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  const file = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname);
  try {
    const bytes = await fs.readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }).end(bytes);
  } catch { res.writeHead(404).end(); }
});

const closeTo = (actual, expected, tolerance) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${actual} within ${tolerance} of ${expected}`);
};

async function exercise(browser, url, pdf, android) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  try {
    await context.addInitScript((android) => {
      if (android) window.PdfAndroid = { takeOpenedFile: () => '' };
    }, android);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await page.waitForFunction(() => window.app?.openBytes && document.querySelector('#mhome.on'));
    await page.evaluate(bytes => window.app.openBytes(Uint8Array.from(bytes), 'Pinch test.pdf'), [...pdf]);
    await page.waitForFunction(() => window.app.view.pages[0].rendered);
    const touch = await context.newCDPSession(page);
    const send = (type, points = []) => touch.send('Input.dispatchTouchEvent', {
      type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })),
    });
    const state = () => page.evaluate(() => {
      const app = window.app;
      const doc = app.view.root;
      const bounds = app.view.pages[0].el.getBoundingClientRect();
      return {
        zoom: app.active.zoom, left: bounds.left, top: bounds.top,
        scrollX: doc.scrollLeft, scrollY: doc.scrollTop,
        viewport: visualViewport.scale, status: document.querySelector('#stZoom').textContent,
        objects: Object.values(app.active.objects).flat().map(o => ({ type: o.type, x: o.x, y: o.y })),
        undo: app.active.past.length, dirty: app.active.dirty,
      };
    });

    const before = await state();
    const center = { x: 195, y: Math.max(230, Math.round(before.top + 115)) };
    await send('touchStart', [[0, center.x - 45, center.y]]);
    await send('touchStart', [[0, center.x - 45, center.y], [1, center.x + 45, center.y]]);
    await send('touchMove', [[0, center.x - 90, center.y + 12], [1, center.x + 130, center.y + 12]]);
    await send('touchEnd', [[0, center.x - 90, center.y + 12]]);
    await send('touchEnd');
    await page.waitForFunction(zoom => window.app.active.zoom > zoom * 2, before.zoom);
    const after = await state();
    closeTo(after.zoom, before.zoom * 220 / 90, 0.02);
    closeTo((center.x + 20 - after.left) / after.zoom, (center.x - before.left) / before.zoom, 2);
    closeTo((center.y + 12 - after.top) / after.zoom, (center.y - before.top) / before.zoom, 2);
    assert.equal(after.viewport, before.viewport, 'the browser viewport should not zoom');
    assert.equal(after.status, Math.round(after.zoom * 100) + '%');
    assert.equal(after.dirty, false);
    assert.equal(after.undo, before.undo);

    await send('touchStart', [[0, center.x, center.y + 165]]);
    for (let moved = 20; moved <= 120; moved += 20) {
      await send('touchMove', [[0, center.x, center.y + 165 - moved]]);
    }
    await send('touchEnd');
    await page.waitForFunction(previous => window.app.view.root.scrollTop > previous + 35, after.scrollY);

    await page.evaluate(() => window.app.editor.setTool('draw'));
    await send('touchStart', [[0, center.x - 80, center.y]]);
    await send('touchMove', [[0, center.x - 65, center.y + 5]]);
    await page.locator('.draft').waitFor({ state: 'attached' });
    await send('touchStart', [[0, center.x - 65, center.y + 5], [1, center.x + 65, center.y + 5]]);
    await send('touchMove', [[0, center.x - 35, center.y + 5], [1, center.x + 35, center.y + 5]]);
    await send('touchEnd');
    const smaller = await state();
    assert.ok(smaller.zoom < after.zoom * 0.7, 'pinching inward should shrink the document');
    await page.locator('.draft').waitFor({ state: 'detached' });
    assert.deepEqual(smaller.objects, []);
    assert.equal(smaller.undo, before.undo);
    assert.equal(smaller.dirty, false);

    await page.evaluate(() => window.app.editor.setTool('note'));
    await send('touchStart', [[0, center.x - 45, center.y]]);
    await send('touchStart', [[0, center.x - 45, center.y], [1, center.x + 45, center.y]]);
    await send('touchMove', [[0, center.x - 70, center.y], [1, center.x + 70, center.y]]);
    await send('touchEnd');
    assert.deepEqual((await state()).objects, [], 'pinching should not place a note');
    await page.touchscreen.tap(center.x, center.y);
    await page.locator('.modal textarea').fill('A real tap opens the note editor.');
    await page.getByRole('button', { name: 'OK', exact: true }).click();
    await page.waitForFunction(() => Object.values(window.app.active.objects).flat().some(o => o.type === 'note'));
    assert.deepEqual(errors, []);
    console.log('PASS ' + (android ? 'Android shell' : 'mobile web') + ' pinch, anchor, scroll, toolbar, and editing');
  } finally {
    await context.close();
  }
}

async function desktopChecks(page, pdf) {
  await page.waitForFunction(() => window.app?.openBytes);
  await page.evaluate(bytes => window.app.openBytes(Uint8Array.from(bytes), 'Shortcuts test.pdf'), [...pdf]);
  await page.waitForFunction(() => window.app.view.pages[0].rendered);
  await page.evaluate(() => window.app.setZoomMode('fitwidth'));
  const zoom = () => page.evaluate(() => window.app.active.zoom);
  const objectCount = () => page.evaluate(() => Object.values(window.app.active.objects).flat().length);
  const position = () => page.evaluate(() => {
    const { x, y, width, height } = window.app.view.pages[0].el.getBoundingClientRect();
    return { x: x + width * 0.55, y: y + height * 0.35 };
  });
  const point = await position();
  const documentPoint = () => page.evaluate(({ x, y }) => {
    const p = window.app.view.pages[0];
    return p.toPage({ clientX: x, clientY: y });
  }, point);
  const before = await zoom();
  const anchor = await documentPoint();
  const scale = await page.evaluate(() => visualViewport.scale);
  await page.mouse.move(point.x, point.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await page.waitForFunction(previous => window.app.active.zoom > previous, before);
  const after = await zoom();
  const anchored = await documentPoint();
  closeTo(anchored.x, anchor.x, 2);
  closeTo(anchored.y, anchor.y, 2);
  assert.equal(await page.evaluate(() => visualViewport.scale), scale);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 100);
  await page.keyboard.up('Control');
  await page.waitForFunction(previous => window.app.active.zoom < previous, after);
  closeTo(await zoom(), before, 0.02);

  const initial = await zoom();
  await page.keyboard.press('Control+=');
  assert.ok(await zoom() > initial);
  await page.keyboard.press('Control+-');
  closeTo(await zoom(), initial, 0.02);
  await page.keyboard.press('Control+0');
  assert.equal(await page.locator('#zoomSelect').inputValue(), 'fitwidth');
  await page.keyboard.press('Control+Shift+ArrowDown');
  assert.equal(await page.locator('#pageInput').inputValue(), '3');
  await page.keyboard.press('Control+Shift+ArrowUp');
  assert.equal(await page.locator('#pageInput').inputValue(), '1');
  await page.keyboard.press('Control+f');
  await page.locator('#searchInput').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await page.locator('#searchInput').waitFor({ state: 'hidden' });

  await page.evaluate(() => window.app.editor.setTool('draw'));
  const draw = await position();
  await page.mouse.move(draw.x, draw.y);
  await page.mouse.down();
  await page.mouse.move(draw.x + 30, draw.y + 20, { steps: 4 });
  await page.mouse.up();
  assert.equal(await objectCount(), 1);
  await page.locator('#zoomSelect').focus();
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => Object.values(window.app.active.objects).flat().length === 0);
  await page.keyboard.press('Control+Shift+z');
  await page.waitForFunction(() => Object.values(window.app.active.objects).flat().length === 1);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => Object.values(window.app.active.objects).flat().length === 0);
  await page.keyboard.press('Control+y');
  await page.waitForFunction(() => Object.values(window.app.active.objects).flat().length === 1);

  await page.evaluate(() => window.app.editor.setTool('textbox'));
  await page.mouse.click(draw.x, draw.y + 50);
  const text = page.locator('.obj[contenteditable=true]');
  await text.waitFor();
  await page.keyboard.insertText('A draft');
  await page.keyboard.press('Control+z');
  assert.equal(await text.innerText(), '');
  assert.equal(await objectCount(), 2, 'typing undo should preserve the document history');
  await page.keyboard.press('Escape');
  assert.equal(await objectCount(), 1);
}

async function exerciseWindows(pdf) {
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'pdfstudio-pinches-'));
  let electron;
  try {
    const start = path.join(fixture, 'main.cjs');
    const preload = path.join(fixture, 'preload.cjs');
    await fs.writeFile(preload, `
      const { contextBridge } = require('electron');
      const noop = () => {};
      contextBridge.exposeInMainWorld('api', {
        version: async () => 'test', authStatus: async () => ({ signedIn: true, username: 'pinch-test' }),
        initFiles: async () => [], getRecent: async () => [], onAuthChanged: noop, onUpdate: noop,
        onOpenFiles: noop, onCloudEvent: noop, onCloseRequest: noop, setTitle: noop,
      });
    `);
    const index = path.resolve(__dirname, '../dist/renderer/index.html');
    await fs.writeFile(start, `
      const { app, BrowserWindow, Menu } = require('electron');
      app.setPath('userData', ${JSON.stringify(path.join(fixture, 'profile'))});
      app.whenReady().then(() => {
        Menu.setApplicationMenu(null);
        const win = new BrowserWindow({ width: 1280, height: 840, show: false, webPreferences: {
          preload: ${JSON.stringify(preload)}, contextIsolation: true, sandbox: true,
        } });
        win.loadFile(${JSON.stringify(index)});
      });
    `);
    electron = await _electron.launch({ executablePath: require('electron'), args: [start] });
    await desktopChecks(await electron.firstWindow(), pdf);
    console.log('PASS Windows Electron Ctrl+wheel, keyboard zoom, navigation, undo, and redo');
  } finally {
    await electron?.close();
    await fs.rm(fixture, { recursive: true, force: true });
  }
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    const pdf = await PDFDocument.create();
    for (let i = 1; i <= 3; i++) pdf.addPage([612, 792]).drawText('Pinch test page ' + i);
    const bytes = await pdf.save();
    browser = await chromium.launch({ channel: 'chrome' });
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    for (const android of [false, true]) await exercise(browser, url, bytes, android);
    const web = await browser.newPage({ viewport: { width: 1280, height: 840 } });
    await web.goto(url);
    await desktopChecks(web, bytes);
    console.log('PASS desktop web Ctrl+wheel, keyboard zoom, navigation, undo, and redo');
    await exerciseWindows(bytes);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
