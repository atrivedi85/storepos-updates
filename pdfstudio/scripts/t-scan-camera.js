// Simulates a live camera through the desktop, web, and Android editor entry points.
// Run after node build.mjs with Chrome and playwright-core available.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright-core');

const root = path.join(__dirname, '..');
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ user: { username: 'camera-test', role: 'admin' } }));
    return;
  }
  if (url.pathname === '/account-bar.js') { res.end(); return; }

  const match = /^\/(desktop|web)\/(.*)$/.exec(url.pathname);
  if (!match) { res.writeHead(404).end(); return; }
  const file = path.join(root, match[1] === 'desktop' ? 'dist/renderer' : 'dist-web/app', match[2] || 'index.html');
  try {
    const bytes = await fs.readFile(file);
    res.writeHead(200, { 'content-type': contentTypes[path.extname(file)] || 'application/octet-stream' }).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});

async function exercise(browser, platform) {
  const context = await browser.newContext(platform === 'Android'
    ? { viewport: { width: 412, height: 820 }, isMobile: true, hasTouch: true }
    : { viewport: { width: 1280, height: 840 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript((platform) => {
      if (platform === 'Android') window.PdfAndroid = { takeOpenedFile: () => '' };
      if (platform === 'Windows') {
        const noop = () => {};
        window.api = {
          version: async () => 'test',
          authStatus: async () => ({ signedIn: true, username: 'camera-test' }),
          initFiles: async () => [],
          getRecent: async () => [],
          onAuthChanged: noop, onUpdate: noop, onOpenFiles: noop, onCloudEvent: noop, onCloseRequest: noop, setTitle: noop,
        };
      }

      let scene = 'blank', tick = 0;
      window.cameraScene = (next) => { scene = next; };
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          const camera = document.createElement('canvas');
          camera.width = 640;
          camera.height = 480;
          const ctx = camera.getContext('2d');
          const draw = () => {
            ctx.fillStyle = '#262626';
            ctx.fillRect(0, 0, 640, 480);
            if (scene !== 'blank') {
              const x = scene === 'clipped' ? -25 : scene === 'moving' ? 100 + (Math.floor(tick / 4) % 2) * 115 : 144;
              ctx.fillStyle = '#f3f0eb';
              ctx.fillRect(x, 48, 310, 380);
              ctx.fillStyle = '#333';
              for (let y = 85; y < 390; y += 23) ctx.fillRect(x + 25, y, 220, 4);
            }
            ctx.fillStyle = tick++ % 2 ? '#292929' : '#262626';
            ctx.fillRect(0, 0, 3, 3);
          };
          draw();
          const stream = camera.captureStream(30);
          const timer = setInterval(draw, 33);
          window.cameraTrack = stream.getVideoTracks()[0];
          const stop = window.cameraTrack.stop.bind(window.cameraTrack);
          window.cameraTrack.stop = () => { clearInterval(timer); stop(); };
          return stream;
        },
      });
    }, platform);

    const port = server.address().port;
    await page.goto(`http://127.0.0.1:${port}/${platform === 'Windows' ? 'desktop' : 'web'}/`);
    if (platform === 'Android') {
      await page.locator('.mh-actions [data-id="scan"]').click();
    } else {
      await page.locator('[data-action="scan"]').click();
      await page.getByText('Scan with the camera…', { exact: true }).click();
    }

    const crop = page.getByText('Adjust the corners', { exact: true });
    const outline = page.locator('.scn-live-outline.detected polygon');
    const hint = page.locator('.scn-hint');
    const scene = (next) => page.evaluate((value) => window.cameraScene(value), next);
    const waitForOutline = () => outline.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForFunction(() => document.querySelector('.scn-mid video')?.currentTime > 0);
    await scene('clipped');
    await page.waitForTimeout(1000);
    assert.equal(await crop.count(), 0, 'a clipped page must not auto-capture');
    assert.equal(await outline.count(), 0, 'a clipped page must not show the detected outline');
    assert.equal(await page.locator('.scn-live-outline polygon').getAttribute('points'), null, 'no fixed rectangle when the detector has no page');

    await scene('moving');
    await waitForOutline();
    const tracked = await page.evaluate(() => new Promise(resolve => {
      const xs = [];
      const polygon = document.querySelector('.scn-live-outline polygon');
      const observer = new MutationObserver(() => { if (polygon.points.length === 4) xs.push(polygon.points[0].x); });
      observer.observe(polygon, { attributes: true, attributeFilter: ['points'] });
      setTimeout(() => { observer.disconnect(); resolve(xs); }, 1100);
    }));
    assert.ok(tracked.length >= 7, 'tracking updates several times a second');
    assert.ok(Math.min(...tracked) < 116 && Math.max(...tracked) > 195, 'outline follows both positions of the moving paper');
    assert.equal(await crop.count(), 0, 'a moving page must not auto-capture');

    await scene('steady');
    await waitForOutline();
    assert.equal(await outline.evaluate((p) => getComputedStyle(p).stroke), 'rgb(77, 141, 255)');
    await crop.waitFor({ timeout: 5000 });
    const corners = await page.locator('.scn-poly polygon').evaluate((p) =>
      Array.from(p.points, ({ x, y }) => [x, y]));
    const expected = [[144, 48], [454, 48], [454, 428], [144, 428]];
    assert.ok(corners.every(([x, y], i) => Math.hypot(x - expected[i][0], y - expected[i][1]) < 10), 'capture keeps the preview corners');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Add page', exact: true }).click();
    await hint.filter({ hasText: 'Move the scanned page out of view' }).waitFor();
    await page.waitForTimeout(1000);
    assert.equal(await crop.count(), 0, 'keeping the captured page in view must not duplicate it');

    await scene('blank');
    await hint.filter({ hasText: 'Show all four corners' }).waitFor();
    await scene('steady');
    await crop.waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Retake', exact: true }).click();
    await scene('blank');
    await hint.filter({ hasText: 'Show all four corners' }).waitFor();
    await page.getByRole('button', { name: 'Take picture', exact: true }).click();
    await crop.waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    if (platform === 'Android') await page.getByRole('button', { name: 'Save PDF', exact: true }).click();   // phones look the pages over first
    await page.waitForFunction(() => window.app.active?.pdf.numPages === 2);
    assert.equal(await page.evaluate(() => window.cameraTrack.readyState), 'ended');
    assert.deepEqual(errors, []);
    console.log(`PASS ${platform}: live blue outline, hands-free capture, crop, duplicate prevention, shutter fallback, and two-page PDF`);
  } finally {
    await context.close();
  }
}

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      for (const platform of ['Windows', 'Web', 'Android']) await exercise(browser, platform);
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
