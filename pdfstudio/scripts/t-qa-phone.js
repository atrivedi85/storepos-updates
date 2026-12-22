// Phone QA fixes (Dec 21 2026): Escape, the space the app bar takes, violet button contrast.
//   node build.mjs && node scripts/t-qa-phone.js
// Serves dist-web/app, fakes the PdfStudio server answers (sign-in) and the site account button.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const shots = process.argv[2] || path.join(os.tmpdir(), 'pdfm');
fs.mkdirSync(shots, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(root, 'dist-web/app', p);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
});
let fails = 0;
const check = (name, ok, info = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!ok) fails++; };
const SAMPLE = path.join(root, 'samples/sample.pdf');
const FAKE_ACCT = `(function(){var s=document.getElementById('acctSlot');if(!s)return;var b=document.createElement('button');b.id='fakeAvatar';b.textContent='M';b.style.cssText='width:36px;height:36px;border-radius:50%;border:0;background:#1f6fd1;color:#fff;font-weight:700';s.appendChild(b);})();`;

async function newPage(browser, url, opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: !opts.desktop, hasTouch: !opts.desktop, permissions: opts.noCamera ? [] : ['camera'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log('pageerror', e.message); fails++; });
  await page.route('**/pdfstudio/api/**', (r) => {
    const u = r.request().url();
    if (u.endsWith('/api/me')) { (page.__auth = page.__auth || []).push(r.request().headers()['authorization'] || ''); }
    if (u.endsWith('/api/me')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { username: 'milan', role: 'admin' } }) });
    if (/\/api\/files(\?|$)/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: [{ id: 'a'.repeat(16), name: 'Cloud lease.pdf', size: 20480, rev: 1, updatedAt: Date.now() - 86400000 * 3 }], used: 20480, quota: 1e9 }) });
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.route('**/account-bar.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_ACCT }));
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; });
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(url);
  await page.waitForFunction(() => window.app && document.querySelector('#mhome'));
  await page.waitForTimeout(400);
  return page;
}
(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const page = await newPage(browser, url, { viewport: { width: 360, height: 740 } });
  await page.evaluate(() => document.documentElement.style.setProperty('--host-bottom-inset', '64px'));

  check('Scan button: white on violet is readable', (await page.locator('.mh-scan').evaluate((e) => getComputedStyle(e).backgroundColor)) === 'rgb(114, 80, 238)');
  await page.locator('.mh-scan').click(); await page.waitForSelector('.scn');
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  check('Escape closes the camera', (await page.locator('.scn').count()) === 0);

  const gap = await page.evaluate(() => { const d = document.createElement('div'); d.className = 'scn-save'; document.body.append(d); const v = getComputedStyle(d).paddingBottom; d.remove(); return v; });
  check('scan review: the app bar space is added once', gap === '12px', gap);
  const bar = await page.evaluate(() => { let o = document.getElementById('organize'); const made = !o; if (made) { o = document.createElement('div'); o.id = 'organize'; document.body.append(o); } const d = document.createElement('div'); d.className = 'org-bar'; o.append(d); const v = getComputedStyle(d).paddingBottom; d.remove(); if (made) o.remove(); return v; });
  check('Organize pages buttons stay above the app bar', bar === '64px', bar);

  await page.evaluate(() => { const m = document.createElement('div'); m.className = 'menu'; document.getElementById('menu-root').append(m); });
  await page.keyboard.press('Escape');
  check('Escape closes an open menu', (await page.locator('#menu-root .menu').count()) === 0);

  // a phone turned sideways keeps the phone layout; a tablet and a narrow-but-tall computer window do not change
  for (const [name, viewport, desktop, want] of [['phone sideways', { width: 844, height: 390 }, false, true], ['big phone sideways', { width: 932, height: 430 }, false, true], ['tablet sideways', { width: 1180, height: 820 }, false, false], ['short computer window', { width: 900, height: 450 }, true, false]]) {
    const p = await newPage(browser, url, { viewport, desktop });
    check(`${name}: ${want ? 'phone' : 'computer'} layout`, (await p.evaluate(() => document.documentElement.classList.contains('mob'))) === want);
    if (name === 'phone sideways') {
      await p.screenshot({ path: path.join(shots, 'land-home.png') });
      const chooser = p.waitForEvent('filechooser');
      await p.locator('.mh-actions button[data-id=open]').click();
      await (await chooser).setFiles(SAMPLE); await p.waitForSelector('.page canvas'); await p.waitForTimeout(800);
      check('phone sideways: a document opens in the phone layout', await p.evaluate(() => document.documentElement.classList.contains('mob') && !!document.querySelector('#mdocBar')?.offsetHeight));
      await p.screenshot({ path: path.join(shots, 'land-doc.png') });
    }
    await p.context().close();
  }

  const q = await newPage(browser, url);
  const fit = await q.evaluate(() => {
    document.documentElement.classList.add('inapp'); document.documentElement.style.setProperty('--host-bottom-inset', '64px');
    const bg = document.createElement('div'); bg.className = 'msheet-bg'; bg.innerHTML = '<div class="msheet" style="height:2000px;animation:none"></div>'; document.body.append(bg);
    const sheetGap = innerHeight - bg.firstChild.getBoundingClientRect().bottom; bg.remove();
    const root = document.getElementById('modal-root'); root.innerHTML = '<div class="modal"></div>';
    const t = document.getElementById('toasts'); t.innerHTML = '<div>Saved</div>'; const toastTop = t.getBoundingClientRect().top; root.innerHTML = ''; t.innerHTML = '';
    return { sheetGap: Math.round(sheetGap), toastTop: Math.round(toastTop) };
  });
  check('inside the app: a tools sheet ends above the app bar', fit.sheetGap >= 64, String(fit.sheetGap));
  check('with a question open, the Saved message is at the top, not on it', fit.toastTop < 100, String(fit.toastTop));
  await q.context().close();

  await browser.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
