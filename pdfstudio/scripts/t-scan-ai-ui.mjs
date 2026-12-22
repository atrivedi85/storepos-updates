import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, rgb } from 'pdf-lib';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const web = fileURLToPath(new URL('../dist-web/app/', import.meta.url));
const sample = await PDFDocument.create();
sample.addPage([500, 600]).drawText('Sample invoice, total $42.50', { x: 30, y: 470, color: rgb(.1, .1, .1) });
const bytes = await sample.save();

const calls = [];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/pdfstudio/api/me') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ user: { username: 'ai-fixture', role: 'admin' } }));
    return;
  }
  if (pathname.startsWith('/pdfstudio/api/scan-ai')) {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET') { res.end('{"ok":true}'); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const b = JSON.parse(Buffer.concat(chunks));
    calls.push(b);
    res.end(JSON.stringify(b.task === 'extract'
      ? { title: 'Invoice fixture', summary: 'One sample invoice', fields: [{ label: 'Total', value: '$42.50' }], review: 'Date is unclear' }
      : { filter: 'gray', reason: 'Remove mild gray shading.' }));
    return;
  }
  if (pathname === '/account-bar.js') { res.end(); return; }
  const file = path.join(web, pathname === '/' ? 'index.html' : pathname);
  try { res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream'); res.end(await fs.readFile(file)); }
  catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  for (const mobile of [false, true]) {
    const page = await browser.newPage(mobile ? {
      viewport: { width: 412, height: 850 }, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/139 Mobile Safari/537.36 PdfStudioAndroid/1',
    } : { viewport: { width: 1280, height: 840 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const count = calls.length;
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => window.app?.openBytes);
    await page.evaluate(b => window.app.openBytes(Uint8Array.from(b), 'Sample invoice.pdf'), [...bytes]);
    // phones: More in the bottom bar, then the AI scan tools tile
    const tools = mobile ? { click: async () => { await page.locator('#mdocBar [data-doc=more]').click(); await page.locator('.msheet [data-id=scanAi]').click(); } }
      : page.getByRole('button', { name: 'AI scan tools' });
    await tools.click();
    await page.getByText('Extract information…', { exact: true }).click();
    await page.getByText('PdfStudio sends an image', { exact: false }).waitFor();
    assert.equal(calls.length, count);
    await page.getByRole('button', { name: 'Ask AI PC' }).click();
    const extracted = page.getByRole('textbox', { name: 'Extracted information' });
    await extracted.waitFor();
    assert.match(await extracted.inputValue(), /Total: \$42\.50/);
    assert.match(await extracted.inputValue(), /Check against the scan: Date is unclear/);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.waitForFunction(() => !window.app.busy);
    await tools.click();
    await page.getByText('Preview a cleaned page…', { exact: true }).click();
    await page.getByRole('button', { name: 'Ask AI PC' }).click();
    await page.getByText('Suggested look: Grayscale.', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Show original' }).click();
    await page.getByRole('button', { name: 'Show cleaned page' }).click();
    await page.getByRole('button', { name: 'Open cleaned PDF copy' }).click();
    await page.waitForFunction(() => window.app.active?.name === 'Sample invoice - cleaned page 1.pdf');
    const states = await page.evaluate(() => window.app.tabs.map(t => ({ name: t.name, bytes: Array.from(t.bytes), pages: t.pdf.numPages })));
    assert.equal(states.length, 2);
    assert.deepEqual(states[0].bytes, [...bytes], 'the source document stays intact');
    assert.equal(states[1].pages, 1);
    assert.equal(calls.length, count + 2);
    assert.ok(calls.slice(count).every(call => call.image.startsWith('/9j/')));
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS extraction and cleaned copy in ' + (mobile ? 'Android layout' : 'desktop web'));
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
