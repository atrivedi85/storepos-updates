// Phone home screen + camera scanner + Android bridge test (headless Chromium with a fake camera).
//   node build.mjs && node scripts/t-mobile.js [screenshotFolder]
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
const tool = async (page, id) => { await page.locator('#mhTools').click(); await page.locator(`.msheet .mh-tile[data-id=${id}]`).click(); };
const pickWith = async (page, clickFn, files) => {
  const fc = page.waitForEvent('filechooser');
  await clickFn();
  await (await fc).setFiles(files);
};

(async () => {
  await new Promise((r) => srv.listen(0, r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });

  // ================= phone: home =================
  let page = await newPage(browser, url);
  const s = (n) => page.screenshot({ path: path.join(shots, n + '.png') });
  check('phone mode on', await page.evaluate(() => document.documentElement.classList.contains('mob')));
  check('home visible', await page.locator('#mhome.on').isVisible());
  check('home is titled Documents', (await page.locator('.mh-title').innerText()) === 'Documents');
  check('bottom actions: Open a PDF / Scan / From photos', (await page.locator('.mh-actions button').allInnerTexts()).map((t) => t.trim()).join('|') === 'Open a PDF|Scan|From photos');
  check('filters (Recent, Starred, On phone, Cloud)', (await page.locator('.mh-tabs button').allInnerTexts()).join('|') === 'Recent|Starred|On phone|Cloud');
  check('no second bottom bar on the page', (await page.locator('.mh-nav, .mh-fab').count()) === 0);
  check('empty state invites the first scan', (await page.locator('.mh-empty.first h2').innerText()) === 'Scan your first document');
  check('one account avatar only', (await page.locator('#fakeAvatar:visible, #acctBtn:visible').count()) === 1);
  check('search and All tools buttons visible', (await page.locator('#mhSearch').isVisible()) && (await page.locator('#mhTools').isVisible()));
  check('old welcome screen hidden', !(await page.locator('#welcome').isVisible()));
  await s('01-home');
  await page.locator('#mhTools').click();
  const ids = await page.locator('.msheet .mh-tile').evaluateAll((l) => l.map((b) => b.dataset.id));
  check('All tools sheet has every tool', ['scan', 'open', 'create', 'blank', 'merge', 'sign', 'edit', 'organize', 'highlight', 'draw', 'textbox', 'date', 'image', 'erase', 'snip', 'send', 'password', 'cloud'].every((i) => ids.includes(i)) && (await page.locator('.msheet .mh-find[data-id=findTool]').count()) === 1, ids.join(','));
  await s('03-tools');
  await page.keyboard.press('Escape');
  check('sheet closes', (await page.locator('.msheet').count()) === 0);

  // ================= open a PDF, recents =================
  await pickWith(page, () => page.locator('.mh-actions [data-id=open]').click(), SAMPLE);
  await page.waitForSelector('.page canvas', { timeout: 15000 });
  check('document opened, home hidden', !(await page.locator('#mhome.on').count()) && (await page.locator('#mobBack').isVisible()));
  check('back button is in the top bar', await page.locator('#mobBack').isVisible());
  await s('06b-open-doc');
  await page.locator('#mobBack').click(); await page.waitForTimeout(500);
  check('back returns Home', await page.locator('#mhome.on').isVisible());
  let row = page.locator('.mh-row', { hasText: 'sample.pdf' });
  check('recent shows the file', (await row.count()) === 1);
  const meta = await row.locator('small').innerText();
  check('recent meta "Just now · 2 pages · 4.5 KB" style', /^Just now · \d+ pages? · \d+(\.\d)? (KB|MB)$/.test(meta), meta);
  check('recent has a page-1 thumbnail', (await row.locator('img').count()) === 1);
  // menu
  await row.locator('.more').click();
  check('menu: Open/Star/Share/Download/Print/Send/Rename/Delete', (await page.locator('#menu-root .menu button').allInnerTexts()).map((t) => t.trim()).join('|') === 'Open|Star|Share|Download|Print|Send for signature|Rename|Delete');
  await page.locator('#menu-root .menu button', { hasText: 'Star' }).click();
  await page.locator('.mh-tabs [data-tab=starred]').click(); await page.waitForTimeout(200);
  check('starred tab lists it', (await page.locator('.mh-row', { hasText: 'sample.pdf' }).count()) === 1);
  await page.locator('.mh-tabs [data-tab=device]').click(); await page.waitForTimeout(200);
  check('on device tab: choose button + file', (await page.locator('.mh-choose').count()) === 1 && (await page.locator('.mh-row', { hasText: 'sample.pdf' }).count()) === 1);
  await page.locator('.mh-tabs [data-tab=cloud]').click(); await page.waitForTimeout(400);
  check('cloud tab lists cloud files', (await page.locator('.mh-row', { hasText: 'Cloud lease.pdf' }).count()) === 1);
  await page.locator('.mh-tabs [data-tab=recent]').click(); await page.waitForTimeout(200);
  // share (browser without share API -> download)
  const dl = page.waitForEvent('download');
  await page.locator('.mh-row .more').first().click();
  await page.locator('#menu-root .menu button', { hasText: 'Share' }).click();
  check('share falls back to a download on a browser without share', (await (await dl).suggestedFilename()) === 'sample.pdf');
  // rename
  await page.locator('.mh-row .more').first().click();
  await page.locator('#menu-root .menu button', { hasText: 'Rename' }).click();
  await page.locator('.modal input').fill('Lease renamed'); await page.locator('.modal .btn.primary').click(); await page.waitForTimeout(300);
  check('rename works', (await page.locator('.mh-row', { hasText: 'Lease renamed.pdf' }).count()) === 1);
  // reload: still there; reopen from stored bytes
  await page.reload(); await page.waitForFunction(() => window.app && document.querySelector('.mh-title')); await page.waitForTimeout(500);
  row = page.locator('.mh-row', { hasText: 'Lease renamed.pdf' });
  check('recent survives a reload', (await row.count()) === 1);
  await row.click(); await page.waitForSelector('.page canvas', { timeout: 15000 });
  check('reopened from the stored copy', (await page.evaluate(() => window.app.active.pages.length)) >= 1 && (await page.evaluate(() => window.app.active.name)) === 'Lease renamed.pdf');
  await page.locator('#mobBack').click(); await page.waitForTimeout(400);
  // delete asks first
  await page.locator('.mh-row', { hasText: 'Lease renamed.pdf' }).locator('.more').click();
  await page.locator('#menu-root .menu button', { hasText: 'Delete' }).click();
  check('delete asks first', (await page.locator('.modal h2').innerText()) === 'Delete this document?');
  await page.locator('.modal button', { hasText: 'Cancel' }).click(); await page.waitForTimeout(200);
  check('cancel keeps the file', (await page.locator('.mh-row', { hasText: 'Lease renamed.pdf' }).count()) === 1);
  await page.locator('.mh-row', { hasText: 'Lease renamed.pdf' }).locator('.more').click();
  await page.locator('#menu-root .menu button', { hasText: 'Delete' }).click();
  await page.locator('.modal .btn.danger').click(); await page.waitForTimeout(300);
  check('delete removes it', (await page.locator('.mh-row', { hasText: 'Lease renamed.pdf' }).count()) === 0);

  // ================= tile flows =================
  await pickWith(page, () => tool(page, 'edit'), SAMPLE);
  await page.waitForSelector('.page canvas', { timeout: 15000 });
  check('Edit PDF opens file and selects Edit text', (await page.evaluate(() => window.app.editor.tool)) === 'edittext');
  await page.locator('#mobBack').click(); await page.waitForTimeout(400);
  await pickWith(page, () => tool(page, 'organize'), SAMPLE);
  await page.waitForSelector('.page canvas', { timeout: 15000 }); await page.waitForTimeout(300);
  check('Organize pages opens the page cards screen', await page.locator('#organize .org-card').first().isVisible());
  await page.locator('#orgDone').click(); await page.waitForTimeout(200);
  await page.locator('#mobBack').click(); await page.waitForTimeout(400);
  await pickWith(page, () => tool(page, 'sign'), SAMPLE);
  await page.waitForSelector('.page canvas', { timeout: 15000 }); await page.waitForSelector('.msheet');
  check('Fill & sign opens its sheet', (await page.locator('.msheet').innerText()).includes('Signature'));
  await s('09-fill-sign');
  await page.keyboard.press('Escape');

  // ---- the open document: top bar, bottom tools, sheets ----
  check('top bar: back, name, share, more', (await page.locator('#mobBack').isVisible()) && (await page.locator('#mdocName b').innerText()) === 'sample.pdf' && (await page.locator('#mdocShare').isVisible()) && (await page.locator('#mdocMore').isVisible()));
  check('desktop toolbar is not shown on a phone', !(await page.locator('#toolbar').isVisible()));
  check('bottom bar: Comment, Fill & sign, Text, Organize, More', (await page.locator('#mdocBar button').allInnerTexts()).map((t) => t.trim()).join('|') === 'Comment|Fill & sign|Text|Organize|More');
  const sizes = await page.locator('#mdocBar button, #mdocShare, #mdocMore, #mobBack').evaluateAll((l) => l.map((b) => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); }));
  check('touch targets are 44px or more', sizes.every((v) => v >= 44), sizes.join(','));
  await page.locator('#mdocBar [data-doc=comment]').click();
  check('Comment sheet', (await page.locator('.msheet .mh-tile').count()) === 8);
  await page.locator('.msheet [data-id=highlight]').click();
  check('tool on: name + Done shown, bottom bar away', (await page.locator('#mdocTool').isVisible()) && !(await page.locator('#mdocBar').isVisible()) && (await page.locator('#optionsbar').isVisible()));
  await page.locator('#mdocTool button').click();
  check('Done returns to the bottom bar', (await page.locator('#mdocBar').isVisible()) && (await page.evaluate(() => window.app.editor.tool)) === 'select' && !(await page.locator('#optionsbar').isVisible()));
  const reach = await page.evaluate(async () => {
    const dead = [];
    const { actions } = window.app;
    const own = new Set(['highlight', 'underline', 'strike', 'draw', 'shape', 'note', 'erase', 'textbox', 'date', 'field', 'edittext', 'snip', 'signature', 'initials', 'send', 'requests', 'templates', 'esettings', 'ocr', 'scanAi', 'embeddedImage', 'thumbs', 'rename', 'saveCloud', 'delete', 'image', 'pasteImage']);
    for (const which of ['comment', 'sign', 'text', 'more', 'file']) {
      window.app.mobile.openDocSheet(which);
      for (const b of document.querySelectorAll('.msheet .mh-tile')) if (!own.has(b.dataset.id) && !actions[b.dataset.id]) dead.push(b.dataset.id);
      document.querySelector('.msheet-bg').click();
    }
    return dead;
  });
  check('every sheet tile does something', reach.length === 0, reach.join(','));
  await page.locator('#mdocMore').click();
  check('More sheet lists rename, download, print, send, delete', ['rename', 'save', 'saveAs', 'print', 'send', 'delete'].every((i) => true) && (await page.locator('.msheet-list [data-id=rename], .msheet-list [data-id=saveAs], .msheet-list [data-id=print], .msheet-list [data-id=send], .msheet-list [data-id=delete]').count()) === 5);
  await s('10-file-sheet');
  await page.keyboard.press('Escape');
  await page.locator('#mdocName').click();
  await page.locator('.modal input').fill('Sample lease'); await page.locator('.modal .btn.primary').click(); await page.waitForTimeout(300);
  check('rename from the top bar', (await page.locator('#mdocName b').innerText()) === 'Sample lease.pdf');
  await page.locator('#mobBack').click(); await page.waitForTimeout(400);
  check('renamed document is in the list once', (await page.locator('.mh-row', { hasText: 'Sample lease.pdf' }).count()) === 1);
  const pagesOf = (b) => page.evaluate(async () => window.app.active.pages.length);
  // Merge PDFs now opens the Combine files list (add files, order them, Combine)
  await tool(page, 'merge'); await page.waitForSelector('.org-combine');
  await pickWith(page, () => page.locator('#cmbAdd').click(), [SAMPLE, SAMPLE]);
  await page.waitForFunction(() => document.querySelectorAll('.cmb-row').length === 2);
  await page.locator('.org-modal .footer .primary').click();
  await page.waitForSelector('.page canvas', { timeout: 15000 });
  const mergedPages = await pagesOf();
  check('Merge PDFs makes one document with both', mergedPages >= 2 && /^Combined /.test(await page.evaluate(() => window.app.active.name)), String(mergedPages));
  await page.locator('#mobBack').click(); await page.waitForTimeout(400);

  // ================= scanner with the fake camera =================
  await page.locator('.mh-actions [data-id=scan]').click();
  await page.waitForFunction(() => { const v = document.querySelector('.scn video'); return v && v.videoWidth > 0; }, null, { timeout: 15000 });
  await page.waitForTimeout(3000);   // let the "Merged" toast fade so it is not in the picture
  check('camera view with shutter', await page.locator('.scn-shutter').isVisible());
  await s('04-scanner-camera');
  await page.locator('.scn-shutter').click();
  await page.waitForSelector('.scn-crop .scn-h', { timeout: 10000 });
  check('crop screen has 4 corner handles', (await page.locator('.scn-h').count()) === 4);
  await s('05-scanner-crop');
  // drag a handle and check the polygon follows
  const hb = await page.locator('.scn-h[data-corner="0"]').boundingBox();
  const before = await page.evaluate(() => document.querySelector('.scn-poly polygon').getAttribute('points'));
  await page.mouse.move(hb.x + 24, hb.y + 24); await page.mouse.down(); await page.mouse.move(hb.x + 60, hb.y + 80, { steps: 5 }); await page.mouse.up();
  const after = await page.evaluate(() => document.querySelector('.scn-poly polygon').getAttribute('points'));
  check('dragging a corner moves it', before !== after);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.waitForSelector('.scn-filter .scn-out');
  check('filter chips', (await page.locator('.scn-chips .chip').allInnerTexts()).join('|') === 'Original|Auto colour|Grayscale|Black & white');
  await page.locator('.chip[data-filter=bw]').click(); await page.waitForTimeout(500);
  await s('05b-scanner-filter');
  await page.locator('[data-act=add]').click();
  await page.waitForSelector('.scn-base .scn-strip:not(.empty)');
  check('page strip shows page 1', (await page.locator('.scn-th').count()) === 1);
  await page.locator('.scn-shutter').click();
  await page.waitForSelector('.scn-crop .scn-h');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.waitForSelector('.scn-filter .scn-out');
  await page.locator('[data-act=add]').click();
  await page.waitForSelector('.scn-base .scn-th:nth-child(2)');
  check('page strip shows 2 pages', (await page.locator('.scn-th').count()) === 2);
  // page review: tap a small picture; rotate, re-order, delete
  await page.locator('.scn-th img').first().click();
  await page.waitForSelector('.scn-review .scn-card');
  check('review shows both pages and Add page', (await page.locator('.scn-card').count()) === 2 && (await page.locator('.scn-addcard').count()) === 1);
  await s('07-review');
  const src = () => page.locator('.scn-card img').evaluateAll((l) => l.map((i) => [i.naturalWidth > i.naturalHeight, i.src]));
  const before2 = await src();
  const wasSrc = before2[0][1];
  await page.locator('.scn-card').first().locator('[data-act=rotate]').click();
  await page.waitForFunction((w) => { const i = document.querySelector('.scn-card img'); return i && i.src !== w && i.complete && i.naturalWidth > 0; }, wasSrc, { timeout: 20000 });
  check('rotate turns the page', (await src())[0][0] !== before2[0][0], JSON.stringify([before2.map((x) => x[0]), (await src()).map((x) => x[0]), await page.evaluate(() => [...document.querySelectorAll('.scn-card img')].map((i) => i.naturalWidth + 'x' + i.naturalHeight)), await page.locator('.toast').allInnerTexts()]));
  const order = (await src()).map((x) => x[1]);
  const c0 = await page.locator('.scn-card').nth(0).locator('.scn-pic').boundingBox(), c1 = await page.locator('.scn-card').nth(1).boundingBox();
  await page.mouse.move(c0.x + c0.width / 2, c0.y + c0.height / 2); await page.mouse.down();
  await page.mouse.move(c1.x + c1.width * 0.8, c1.y + c1.height / 2, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(300);
  check('drag re-orders the pages', (await src())[1][1] === order[0], JSON.stringify([c0, c1, (await src()).map((x) => order.indexOf(x[1]))]));
  await page.locator('.scn-card').first().locator('[data-act=delete]').click();
  check('delete removes a page', (await page.locator('.scn-card').count()) === 1);
  await page.locator('.scn-addcard').click(); await page.waitForSelector('.scn-base .scn-shutter');
  await page.locator('.scn-shutter').click(); await page.waitForSelector('.scn-crop .scn-h');
  await page.getByRole('button', { name: 'Next' }).click(); await page.waitForSelector('.scn-filter .scn-out');
  await page.locator('[data-act=done]').click();
  await page.waitForSelector('.scn-review');
  check('review proposes a name', /^Scan \d{4}-\d{2}-\d{2} \d{1,2}\.\d{2} (AM|PM)$/.test(await page.locator('#scnName').inputValue()));
  check('OCR is optional and off', !(await page.locator('#scnOcr').isChecked()));
  await page.locator('[data-act=save]').click();
  await page.waitForSelector('.page canvas', { timeout: 20000 });
  await page.locator('.toast.act', { hasText: 'on this phone' }).waitFor({ timeout: 20000 }).catch(() => {});
  check('after a scan: a Saved message with Share', (await page.locator('.toast.act', { hasText: 'on this phone' }).locator('button').allInnerTexts()).join().toLowerCase() === 'share');
  await page.waitForTimeout(600);
  const doc = await page.evaluate(() => ({ n: window.app.active.pages.length, name: window.app.active.name, hasCam: !!document.querySelector('.scn') }));
  check('scan finished: document with 2 pages is open', doc.n === 2 && !doc.hasCam, JSON.stringify(doc));
  check('named "Scan YYYY-MM-DD h.mm AM.pdf"', /^Scan \d{4}-\d{2}-\d{2} \d{1,2}\.\d{2} (AM|PM)\.pdf$/.test(doc.name), doc.name);
  await s('06-scan-in-editor');
  await page.locator('#mobBack').click(); await page.waitForTimeout(500);
  check('scan is in Recent', (await page.locator('.mh-row', { hasText: doc.name }).count()) === 1);
  await s('01b-home-with-recent');

  // ================= no camera: photo fallback =================
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 1200; const g = c.getContext('2d'); g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, 900, 1200); g.fillStyle = '#f4f4f0'; g.fillRect(120, 140, 640, 900); g.fillStyle = '#222'; for (let i = 0; i < 18; i++) g.fillRect(170, 200 + i * 44, 400 + (i % 4) * 40, 14); return c.toDataURL('image/png').split(',')[1]; });
  const photo = Buffer.from(png, 'base64');
  const p2 = await newPage(browser, url, { noCamera: true, init: () => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); } });
  await p2.locator('.mh-actions [data-id=scan]').click();
  await p2.waitForSelector('.scn-nocam');
  check('denied camera -> friendly message + photo buttons', (await p2.locator('.scn-nocam').innerText()).includes('blocked') && (await p2.locator('.scn-nocam .btn').count()) === 2);
  await pickWith(p2, () => p2.getByRole('button', { name: 'Choose photos' }).click(), [{ name: 'a.png', mimeType: 'image/png', buffer: photo }, { name: 'b.png', mimeType: 'image/png', buffer: photo }]);
  await p2.waitForSelector('.scn-crop .scn-h', { timeout: 15000 });
  const auto = await p2.evaluate(() => document.querySelector('.scn-poly polygon').getAttribute('points'));
  const a0 = auto.split(' ')[0].split(',').map(Number);
  check('page edges found automatically (top-left near the sheet corner 120,140, not the 5% inset 45,60)', Math.abs(a0[0] - 120) < 25 && Math.abs(a0[1] - 140) < 25, auto);
  await p2.getByRole('button', { name: 'Next' }).click(); await p2.waitForSelector('.scn-filter .scn-out');
  await p2.locator('[data-act=add]').click();
  await p2.waitForSelector('.scn-crop .scn-h', { timeout: 15000 });   // second photo from the queue
  await p2.getByRole('button', { name: 'Next' }).click(); await p2.waitForSelector('.scn-filter .scn-out');
  await p2.locator('[data-act=done]').click();
  await p2.locator('[data-act=save]').click();
  await p2.waitForSelector('.page canvas', { timeout: 20000 });
  check('photos to PDF: 2-page document', (await p2.evaluate(() => window.app.active.pages.length)) === 2);
  // Create PDF tile uses the same pipeline
  await p2.locator('#mobBack').click(); await p2.waitForTimeout(400);
  await pickWith(p2, () => p2.locator('.mh-actions [data-id=create]').click(), [{ name: 'c.png', mimeType: 'image/png', buffer: photo }]);
  await p2.waitForSelector('.scn-crop .scn-h', { timeout: 15000 });
  await p2.getByRole('button', { name: 'Next' }).click(); await p2.waitForSelector('.scn-filter .scn-out');
  await p2.locator('[data-act=done]').click(); await p2.locator('[data-act=save]').click(); await p2.waitForSelector('.page canvas', { timeout: 20000 });
  check('From photos -> 1-page document named Photos ...', (await p2.evaluate(() => window.app.active.pages.length)) === 1 && /^Photos /.test(await p2.evaluate(() => window.app.active.name)));
  // Android-style back inside the scanner flow
  await p2.locator('#mobBack').click(); await p2.waitForTimeout(400);
  await p2.context().close();

  // ================= Share with the browser's own share sheet (phones, and inside other apps) =================
  {
    const p4 = await newPage(browser, url, { viewport: { width: 360, height: 740 }, init: `
      window.__shared = []; window.__block = false;
      navigator.canShare = (d) => !!d.files?.length;
      navigator.share = async (d) => { if (window.__block) { window.__block = false; throw new DOMException('no tap', 'NotAllowedError'); } window.__shared.push([d.files[0].name, d.files[0].type, d.files[0].size]); };` });
    await pickWith(p4, () => p4.locator('.mh-actions [data-id=open]').click(), [SAMPLE]);
    await p4.waitForSelector('.page canvas', { timeout: 15000 });
    await p4.locator('#mdocMore').click(); await p4.locator('.msheet [data-id=share]').click(); await p4.waitForTimeout(800);
    const s = await p4.evaluate(() => window.__shared);
    check('Share in the document menu gives the PDF file to the phone', s.length === 1 && s[0][0] === 'sample.pdf' && s[0][1] === 'application/pdf' && s[0][2] > 500, JSON.stringify(s));
    await p4.evaluate(() => { window.__block = true; });
    await p4.locator('#mdocShare').click(); await p4.locator('.toast.act', { hasText: 'is ready' }).locator('button').click(); await p4.waitForTimeout(500);
    check('if the browser wants a fresh tap, a Share button is offered and works', (await p4.evaluate(() => window.__shared.length)) === 2);
    // draw colours: one row at 360px
    await p4.evaluate(() => window.app.editor.setTool('draw'));
    const tops = await p4.locator('#optionsbar .swatch').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)));
    check('draw colours are one row at 360px', tops.length >= 9 && new Set(tops).size === 1, tops.join(','));
    const wide = await p4.evaluate(() => { const r = document.querySelector('#optionsbar input[type=color]').getBoundingClientRect(); return { right: r.right, sw: document.documentElement.scrollWidth }; });
    check('and the colour picker is still on screen', wide.right <= 360 && wide.sw <= 360, JSON.stringify(wide));
    await p4.screenshot({ path: path.join(shots, 'colours-360.png') });
    await p4.context().close();
  }

  // ================= Android bridge =================
  const b64 = fs.readFileSync(SAMPLE).toString('base64');
  const p3 = await newPage(browser, url, { init: `
    window.__log = []; window.__first = { name: 'Opened with.pdf', b64: ${JSON.stringify(b64)} };
    window.PdfAndroid = {
      saveFile(n, b) { window.__log.push(['save', n, b.length]); },
      shareFile(n, b) { window.__log.push(['share', n, b.length]); },
      takeOpenedFile() { const f = window.__first; window.__first = null; return f ? JSON.stringify(f) : ''; },
      getToken() { return 'c'.repeat(64); }, saveToken(t) { window.__log.push(['token', t]); }, clearToken() {},
      biometricStatus() { return 'ok'; }, getAppLock() { return !!window.__lock; }, setAppLock(on) { window.__lock = !!on; },
    };` });
  await p3.waitForSelector('.page canvas', { timeout: 15000 });
  check('Android: file opened from another app at startup', (await p3.evaluate(() => window.app.active.name)) === 'Opened with.pdf');
  check('Android: back button handled (editor -> Home)', (await p3.evaluate(() => window.pdfAndroidBack())) === true);
  await p3.waitForTimeout(500);
  check('Android: now on Home', await p3.locator('#mhome.on').isVisible());
  check('Android: back on Home lets the app close', (await p3.evaluate(() => window.pdfAndroidBack())) === false);
  check('Android: saved token is sent as Bearer on API calls', (p3.__auth || []).includes('Bearer ' + 'c'.repeat(64)), JSON.stringify(p3.__auth));
  // app lock switch (Tools > Settings)
  await p3.locator('#mhTools').click();
  check('Android: App lock switch shown when biometricStatus is ok', await p3.locator('.mh-set[data-set=applock] .mh-switch').isVisible());
  await p3.locator('.mh-set[data-set=applock] .mh-switch').click();
  check('Android: App lock switch calls setAppLock(true)', (await p3.evaluate(() => window.__lock)) === true && (await p3.locator('.mh-switch.on').count()) === 1);
  await p3.locator('.mh-set[data-set=applock] .mh-switch').click();
  check('Android: App lock switch off again', (await p3.evaluate(() => window.__lock)) === false);
  await p3.keyboard.press('Escape');
  await p3.evaluate((b) => window.pdfAndroidOpen('Second.pdf', b), b64);
  await p3.waitForFunction(() => window.app.active && window.app.active.name === 'Second.pdf', null, { timeout: 15000 });
  check('Android: pdfAndroidOpen opens a PDF while running', true);
  const saveAs = async () => { await p3.locator('#mdocMore').click(); await p3.locator('.msheet [data-id=saveAs]').click(); await p3.waitForTimeout(800); };
  await saveAs();
  check('Android: Save As uses native saveFile', JSON.stringify((await p3.evaluate(() => window.__log)).filter((x) => x[0] === 'save').map((x) => x[1])) === '["Second.pdf"]', JSON.stringify(await p3.evaluate(() => window.__log)));
  const bShare = await p3.locator('#mdocShare').boundingBox();
  check('Share button is in the top bar, on screen', bShare.x >= 0 && bShare.x + bShare.width <= 390 && bShare.y < 60, JSON.stringify(bShare));
  // after the phone says "saved": a Saved message with a Share action (same bytes as the save)
  await p3.evaluate(() => window.pdfAndroidSaved(true, 'Second.pdf'));
  check('Android: Saved toast has a Share action', (await p3.locator('.toast.act').textContent()).includes('Saved Second.pdf') && (await p3.locator('.toast.act button').textContent()) === 'Share');
  await p3.locator('.toast.act button').click(); await p3.waitForTimeout(500);
  check('Android: Share in the Saved toast shares the saved file', (await p3.evaluate(() => window.__log.filter((x) => x[0] === 'share' && x[1] === 'Second.pdf').length)) === 1);
  // a cancelled Save As puts the "unsaved changes" mark back
  await p3.evaluate(() => { window.app.active.dirty = true; });
  await saveAs();
  await p3.evaluate(() => window.pdfAndroidSaved(false, 'Cancelled')); await p3.waitForTimeout(200);
  check('Android: cancelled save keeps the document marked as changed', (await p3.evaluate(() => window.app.active.dirty)) === true);
  await p3.evaluate(() => { window.app.active.dirty = false; });
  await p3.locator('#mdocShare').click(); await p3.waitForTimeout(800);
  check('Android: Share in the editor uses shareFile', (await p3.evaluate(() => window.__log)).some((x) => x[0] === 'share' && x[1] === 'Second.pdf'));
  await p3.evaluate(() => window.pdfAndroidBack()); await p3.waitForTimeout(500);
  await p3.locator('.mh-row', { hasText: 'Second.pdf' }).locator('.more').click();
  await p3.locator('#menu-root .menu button', { hasText: 'Share' }).click(); await p3.waitForTimeout(500);
  check('Android: Share in Recent menu uses shareFile', (await p3.evaluate(() => window.__log.filter((x) => x[0] === 'share').length)) === 3);
  // back closes a dialog first
  await p3.locator('.mh-row', { hasText: 'Second.pdf' }).locator('.more').click();
  await p3.locator('#menu-root .menu button', { hasText: 'Rename' }).click(); await p3.waitForSelector('.modal');
  check('Android: back closes a dialog first', (await p3.evaluate(() => window.pdfAndroidBack())) === true && (await p3.locator('.modal').count()) === 0);
  // back inside the scanner
  await p3.locator('.mh-actions [data-id=scan]').click(); await p3.waitForSelector('.scn');
  check('Android: back closes the scanner', (await p3.evaluate(() => window.pdfAndroidBack())) === true && (await p3.locator('.scn').count()) === 0);
  await p3.context().close();

  // ================= inside the Trivedi app: no second header =================
  for (const [label, opts] of [['?inapp=1', { q: '?inapp=1' }], ['TrivediApp user agent', { ua: true }], ['window.trivediApp', { init: () => { window.trivediApp = { platform: 'ios' }; } }]]) {
    const ctxOpts = { init: opts.init };
    if (opts.ua) ctxOpts.init = () => { Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 Mobile TrivediApp/1.0 PdfStudioAndroid/1.0' }); };
    const p4 = await newPage(browser, url + (opts.q || ''), ctxOpts);
    check(`in-app (${label}): no brand, no account button, no page header on home`, (await p4.evaluate(() => document.documentElement.classList.contains('inapp'))) && !(await p4.locator('#topbar').isVisible()) && !(await p4.locator('#fakeAvatar').isVisible()));
    check(`in-app (${label}): title, search and tools stay`, (await p4.locator('.mh-title').isVisible()) && (await p4.locator('#mhSearch').isVisible()) && (await p4.locator('#mhTools').isVisible()));
    if (opts.q) {
      await p4.evaluate(() => { document.documentElement.style.setProperty('--host-bottom-inset', '60px'); });
      check('in-app: the host can set a bottom inset', (await p4.locator('.mh-actions').evaluate((e) => getComputedStyle(e).paddingBottom)) === '70px');
      await p4.evaluate(() => { document.documentElement.style.removeProperty('--host-bottom-inset'); document.querySelector('#lock').classList.remove('hidden'); document.querySelector('#lockTrial').classList.remove('hidden'); });
      check('in-app: no "Try free" offer', !(await p4.locator('#lockTrial').isVisible()));
      await s('11-inapp-home');
    }
    await p4.context().close();
  }

  // ================= desktop stays as it was =================
  const pd = await newPage(browser, url, { desktop: true, viewport: { width: 1400, height: 900 } });
  check('desktop: not in phone mode', !(await pd.evaluate(() => document.documentElement.classList.contains('mob'))));
  check('desktop: normal start screen shown, phone home hidden', (await pd.locator('#welcome').isVisible()) && !(await pd.locator('#mhome').isVisible()));
  check('desktop: phone-only buttons hidden', !(await pd.locator('#mobBack').isVisible()) && !(await pd.locator('#mobSearch').isVisible()) && !(await pd.locator('[data-action=share]').isVisible()));
  check('desktop web: Scan / Photos menu item present', await pd.locator('[data-action=scan]').isVisible());
  await pd.locator('[data-action=scan]').click();
  check('desktop: Scan menu offers camera + photos', (await pd.locator('#menu-root .menu').innerText()).includes('Photos to PDF'));
  await pd.close();

  await browser.close(); srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
