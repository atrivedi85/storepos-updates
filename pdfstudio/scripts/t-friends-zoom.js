// PdfStudio Dec 8 (asked for by Milan): "Invite a friend" button + window, and a floating zoom (- 100% +) at the bottom right
// of the page. Fake server answers the invite calls. Run after `node build.mjs`:  NODE_PATH=$(npm root -g) node scripts/t-friends-zoom.js
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
const { chromium } = pw;
const { PDFDocument } = require('pdf-lib');
const web = path.resolve(__dirname, '../dist-web/app');
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok -', m); };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const invites = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost'), j = (o, s = 200) => res.writeHead(s, { 'content-type': 'application/json' }).end(JSON.stringify(o));
  if (url.pathname === '/pdfstudio/api/me') return j({ user: { username: 'dalsania.milan@gmail.com' } });
  if (url.pathname === '/pdfstudio/api/esign/friends') return j({ invites: invites.map((e) => ({ email: e, status: 'waiting' })) });
  if (url.pathname === '/pdfstudio/api/esign/friends/invite') {
    let b = ''; for await (const c of req) b += c; const d = JSON.parse(b);
    if (d.email === 'taken@example.com') return j({ error: 'This person already has an account. They can sign in to PdfStudio with it.' }, 409);
    invites.unshift(d.email); return j({ ok: true, email: d.email });
  }
  if (url.pathname === '/account-bar.js') return res.end();
  try { const f = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname); const data = await fs.readFile(f); res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(data); }
  catch { res.writeHead(404).end(); }
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || chromium.executablePath(), args: ['--no-sandbox'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 860 } })).newPage();
    page.setDefaultTimeout(30000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.app?.openBytes);
    // invite
    await page.waitForSelector('#inviteBtn:not(.hidden)');
    ok(await page.isVisible('#inviteBtn'), 'Invite a friend button is on the toolbar');
    await page.click('#inviteBtn'); await page.waitForSelector('#frEmail');
    await page.fill('#frEmail', 'bad'); await page.click('.modal .btn.primary');
    await page.waitForSelector('.friend-form .err:text("full email")'); ok(true, 'a wrong email is caught');
    await page.fill('#frEmail', 'taken@example.com'); await page.click('.modal .btn.primary');
    await page.waitForSelector('.friend-form .err:text("already has an account")'); ok(true, 'the server\'s answer is shown');
    await page.fill('#frEmail', 'pal@example.com'); await page.fill('#frNote', 'Try it'); await page.click('.modal .btn.primary');
    await page.waitForFunction(() => !document.querySelector('.modal'));
    ok(invites[0] === 'pal@example.com', 'the invite was sent');
    await page.click('#inviteBtn'); await page.waitForSelector('.friend-form .sent div');
    ok((await page.textContent('.friend-form .sent')).includes('pal@example.com'), 'sent invites are listed');
    await page.screenshot({ path: path.join(os.tmpdir(), 'pdf-invite.png') });
    await page.keyboard.press('Escape');
    // floating zoom
    ok(await page.isHidden('#zoomFloat'), 'no floating zoom without a document');
    const src = await PDFDocument.create(); src.addPage([612, 792]); src.addPage([612, 792]);
    const bytes = await src.save();
    await page.evaluate(([b]) => window.app.openBytes(Uint8Array.from(b), 'Test.pdf'), [[...bytes]]);
    await page.waitForFunction(() => window.app.active?.pages.length > 0);
    await page.waitForSelector('#zoomFloat:not(.hidden)');
    const box = await page.locator('#zoomFloat').boundingBox(), st = await page.locator('#stage').boundingBox();
    ok(box.x + box.width > st.x + st.width - 80 && box.y + box.height > st.y + st.height - 80, 'floating zoom sits at the bottom right of the page area');
    const z0 = await page.evaluate(() => window.app.active.zoom);
    await page.click('#zoomFloat [data-action="zoomIn"]'); await page.waitForTimeout(300);
    const z1 = await page.evaluate(() => window.app.active.zoom);
    ok(z1 > z0 * 1.1, 'zoom in works');
    ok((await page.textContent('#zfPct')).trim() === Math.round(z1 * 100) + '%', 'shows the zoom');
    ok((await page.inputValue('#zoomSelect')) !== '' && (await page.textContent('#stZoom')) === Math.round(z1 * 100) + '%', 'top zoom stays in step');
    await page.click('#zoomFloat [data-action="zoomOut"]'); await page.click('#zoomFloat [data-action="zoomOut"]'); await page.waitForTimeout(300);
    ok(await page.evaluate(() => window.app.active.zoom) < z1, 'zoom out works');
    await page.click('#zfPct'); await page.waitForTimeout(300);
    ok(await page.evaluate(() => window.app.active.zoomMode === 'fitwidth'), 'tapping the % fits the width');
    await page.screenshot({ path: path.join(os.tmpdir(), 'pdf-zoomfloat.png') });
    ok(!errors.length, 'no page errors ' + errors.join(' | '));
    console.log(`${passed} passed`);
  } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
