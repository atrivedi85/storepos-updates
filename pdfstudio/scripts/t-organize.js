// Organize pages (cards), Combine files and Split: made-up PDFs only. Desktop-size window and phone-size window.
// Run after `node build.mjs`:
//   flock /home/claude/locks/browser.lock env PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers NODE_PATH=/opt/npm-tools/node_modules node scripts/t-organize.js [screenshotFolder]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
const { chromium } = pw;
const { PDFDocument, StandardFonts } = require('pdf-lib');

const web = path.resolve(__dirname, '../dist-web/app');
const SHOTS = process.argv[2] || path.join(os.tmpdir(), 'pdf-organize');
fs.mkdirSync(SHOTS, { recursive: true });
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log('  ok -', m); } else { failed++; console.log('  FAIL -', m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}  ${JSON.stringify(a)}${JSON.stringify(a) === JSON.stringify(b) ? '' : ' expected ' + JSON.stringify(b)}`);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'org-test' } })); return; }
  if (url.pathname.startsWith('/pdfstudio/api/')) { res.writeHead(200, { 'content-type': 'application/json' }).end('{}'); return; }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  try { const f = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname); const data = await fsp.readFile(f); res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(data); }
  catch { res.writeHead(404).end(); }
});

async function makePdf(n, label = 'Page', size = [300, 400]) {
  const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= n; i++) { const p = d.addPage(size); p.drawText(`${label} ${i}`, { x: 30, y: size[1] / 2, size: 40, font: f }); }
  return Buffer.from(await d.save());
}
const pagesOf = async (buf) => (await PDFDocument.load(buf)).getPageCount();

async function newPage(browser, vp, mobile) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1, acceptDownloads: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; delete window.showDirectoryPicker; });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.app?.openBytes);
  await page.waitForTimeout(300);
  return page;
}
const openDoc = async (page, buf, name) => {
  await page.evaluate(([b, n]) => window.app.openBytes(Uint8Array.from(b), n), [[...buf], name]);
  await page.waitForFunction(() => window.app.active?.pages.length > 0 && window.app.view?.pages[0].rendered);
};
// the page numbers drawn on every page, in the order they are now (blank pages = 0, pictures = -1)
const order = (page) => page.evaluate(async () => {
  const t = window.app.active, out = [];
  for (let i = 0; i < t.pages.length; i++) { const tx = (await t.getText(i)).text; const m = tx.match(/(\d+)/); out.push(m ? Number(m[1]) : 0); }
  return out;
});
const settle = async (page) => { await page.waitForFunction(() => !window.app.busy); await page.waitForTimeout(350); await page.waitForFunction(() => !window.app.busy); };
// Two quick presses make two changes one after the other. For a moment between them nothing is busy, so settle() alone could
// look too early (the old "Move left twice" failure now and then). Count the changes and wait until both have finished.
const countOps = (page) => page.evaluate(() => {
  const app = window.app; window.__ops = 0;
  if (app.__counting) return;
  app.__counting = true;
  const run = app.runOp.bind(app);
  app.runOp = async (fn) => { const refused = app.busy; await run(fn); if (!refused) window.__ops++; };
});
const opsDone = async (page, n) => { await page.waitForFunction((k) => window.__ops >= k && !window.app.busy, n, { timeout: 15000 }).catch(() => {}); await settle(page); };
const card = (page, i) => page.locator(`#organize .org-card[data-i="${i}"]`);
const selected = (page) => page.evaluate(() => [...window.app.active.selectedPages].sort((a, b) => a - b));
const bar = (page, k) => page.locator(`#organize [data-org="${k}"]`);

async function desktop(browser) {
  console.log('\n== DESKTOP window (1400x900) ==');
  const page = await newPage(browser, { width: 1400, height: 900 }, false);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-00-start.png') });
  ok(await page.locator('#welcome [data-action=combine]').isVisible(), 'start screen has a "Combine files" button');
  ok(!(await page.locator('#organize').count()), 'organize is closed at first');
  await openDoc(page, await makePdf(12), 'Twelve.pdf');
  ok(await page.locator('#toolbar [data-action=organize]').isVisible(), 'toolbar has an "Organize" button');
  await page.locator('#toolbar [data-action=organize]').click();
  await page.waitForSelector('#organize .org-card');
  same(await page.locator('#organize .org-card').count(), 12, 'organize shows 12 cards');
  await page.waitForFunction(() => document.querySelectorAll('#organize canvas').length >= 12);
  same((await page.locator('#organize .org-num').allInnerTexts()).join(','), '1,2,3,4,5,6,7,8,9,10,11,12', 'page numbers under the cards');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-01-organize.png') });

  // choosing
  await card(page, 2).click();
  same(await selected(page), [2], 'click chooses one card');
  await card(page, 4).click({ modifiers: ['Control'] });
  same(await selected(page), [2, 4], 'Ctrl+click adds a card');
  await card(page, 7).click({ modifiers: ['Shift'] });
  same(await selected(page), [4, 5, 6, 7], 'Shift+click chooses a run (from the last clicked card)');
  await page.locator('#organize [data-org=select-all]').click();
  same((await selected(page)).length, 12, 'Select all');
  await page.locator('#organize [data-org=select-all]').click();
  same(await selected(page), [], 'Clear');
  await card(page, 3).locator('.org-chk').click(); await card(page, 5).locator('.org-chk').click();
  same(await selected(page), [3, 5], 'check boxes choose several cards');
  await page.keyboard.press('Control+a');
  same((await selected(page)).length, 12, 'Ctrl+A chooses all');

  // rotate several
  await card(page, 0).click(); await card(page, 1).click({ modifiers: ['Control'] });
  await bar(page, 'rotate-right').click(); await settle(page);
  same(await page.evaluate(() => window.app.active.pages.map((p) => p.rotation).slice(0, 3)), [90, 90, 0], 'Rotate right turns both chosen pages');
  same(await selected(page), [0, 1], 'they stay chosen');
  await bar(page, 'rotate-left').click(); await settle(page);
  same(await page.evaluate(() => window.app.active.pages.map((p) => p.rotation).slice(0, 3)), [0, 0, 0], 'Rotate left turns them back');

  // drag one card to after card 4  (page "1" goes between 4 and 5)
  const box = async (i) => (await card(page, i).boundingBox());
  await card(page, 0).click();
  let a = await box(0), b = await box(3);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 30, { steps: 4 });
  await page.mouse.move(b.x + b.width * 0.85, b.y + b.height / 2, { steps: 8 });
  ok(await page.locator('#organize .drop-marker').isVisible(), 'a drop marker shows while dragging');
  ok(await page.locator('.drag-ghost').count() === 1, 'a card follows the pointer');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-02-dragging.png') });
  await page.mouse.up(); await settle(page);
  same((await order(page)).join(','), '2,3,4,1,5,6,7,8,9,10,11,12', 'dragging card 1 after card 4 re-orders the pages');
  // drag two chosen cards (pages 5 and 6 -> indexes 4,5) to the very start
  await card(page, 4).click(); await card(page, 5).click({ modifiers: ['Shift'] });
  a = await box(4); b = await box(0);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(a.x + 30, a.y + 20, { steps: 4 });
  await page.mouse.move(b.x + 6, b.y + b.height / 2, { steps: 8 });
  await page.screenshot({ path: path.join(SHOTS, 'desktop-03-dragging-two.png') });
  await page.mouse.up(); await settle(page);
  same((await order(page)).join(','), '5,6,2,3,4,1,7,8,9,10,11,12', 'dragging two chosen cards moves them together');
  same(await selected(page), [0, 1], 'and they stay chosen at their new place');

  // undo / redo
  await bar(page, 'undo').click(); await settle(page);
  same((await order(page)).join(','), '2,3,4,1,5,6,7,8,9,10,11,12', 'Undo button puts the pages back');
  await page.keyboard.press('Control+z'); await settle(page);
  same((await order(page)).join(','), '1,2,3,4,5,6,7,8,9,10,11,12', 'Ctrl+Z undoes the first drag (the cards redraw)');
  same(await page.locator('#organize .org-card').count(), 12, 'still 12 cards');
  await bar(page, 'redo').click(); await settle(page);
  same((await order(page)).join(','), '2,3,4,1,5,6,7,8,9,10,11,12', 'Redo button');
  await bar(page, 'undo').click(); await settle(page);

  // move buttons
  await card(page, 2).click(); await bar(page, 'move-right').click(); await settle(page);
  same((await order(page)).slice(0, 5).join(','), '1,2,4,3,5', 'Move right swaps with the next page');
  same(await selected(page), [3], 'chosen card follows');
  await countOps(page);
  await bar(page, 'move-left').click(); await bar(page, 'move-left').click(); await opsDone(page, 2);
  same((await order(page)).slice(0, 5).join(','), '1,3,2,4,5', 'Move left twice');
  await page.keyboard.press('Alt+ArrowRight'); await settle(page);
  same((await order(page)).slice(0, 4).join(','), '1,2,3,4', 'Alt+Right arrow moves too');
  await card(page, 0).click(); 
  ok(await bar(page, 'move-left').isDisabled(), 'Move left is off for the first page');

  // duplicate several
  await card(page, 1).click(); await card(page, 3).click({ modifiers: ['Control'] });
  await bar(page, 'duplicate').click(); await settle(page);
  same((await order(page)).join(','), '1,2,2,3,4,4,5,6,7,8,9,10,11,12', 'Duplicate puts a copy after each chosen page');
  same(await selected(page), [2, 5], 'the copies are chosen');
  same(await page.locator('#organize .org-card').count(), 14, '14 cards');
  // delete
  await bar(page, 'delete').click(); await settle(page);
  same((await order(page)).join(','), '1,2,3,4,5,6,7,8,9,10,11,12', 'Delete removes the chosen copies');
  await bar(page, 'undo').click(); await settle(page);
  same(await page.locator('#organize .org-card').count(), 14, 'Undo brings the 2 pages back');
  await bar(page, 'undo').click(); await settle(page);
  same((await order(page)).length, 12, 'Undo the copy too');

  // blank
  await card(page, 5).click(); await bar(page, 'blank-page').click(); await settle(page);
  same((await order(page)).slice(4, 8).join(','), '5,6,0,7', 'Blank page goes after the chosen page');
  same(await selected(page), [6], 'the blank page is chosen');
  await bar(page, 'undo').click(); await settle(page);

  // keyboard
  await card(page, 8).click();
  await page.keyboard.press('ArrowRight'); same(await selected(page), [9], 'Right arrow moves the choice');
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); same(await selected(page), [7], 'Left arrow');
  await page.keyboard.press('ArrowDown'); const cols = await page.evaluate(() => { const c = [...document.querySelectorAll('#organize .org-card')]; let k = 0; while (c[k].offsetTop === c[0].offsetTop) k++; return k; });
  same(await selected(page), [Math.min(11, 7 + cols)], `Down arrow goes one row down (${cols} per row)`);
  await page.keyboard.press('Shift+ArrowLeft'); ok((await selected(page)).length === 2, 'Shift+arrow extends the choice');
  await card(page, 10).click(); await page.keyboard.press('Delete'); await settle(page);
  same((await order(page)).join(','), '1,2,3,4,5,6,7,8,9,10,12', 'Delete key removes the chosen page');
  await page.keyboard.press('Control+z'); await settle(page);
  same((await order(page)).length, 12, 'and Ctrl+Z gets it back');

  // insert from another PDF (3 pages) after page 2
  await card(page, 1).click();
  const fc = page.waitForEvent('filechooser');
  await bar(page, 'from-a-pdf').click();
  await (await fc).setFiles([{ name: 'Other.pdf', mimeType: 'application/pdf', buffer: await makePdf(3, 'Other') }]);
  await settle(page);
  same((await order(page)).slice(0, 7).join(','), '1,2,1,2,3,3,4', 'pages of another PDF go in after the chosen page (their own numbers 1-3)');
  same(await selected(page), [2, 3, 4], 'the new pages are chosen');
  await page.screenshot({ path: path.join(SHOTS, 'desktop-04-inserted.png') });
  await bar(page, 'undo').click(); await settle(page);

  // save chosen pages as a new PDF
  await card(page, 2).click(); await card(page, 4).click({ modifiers: ['Control'] });
  const dl = page.waitForEvent('download');
  await bar(page, 'save-as-new-pdf').click();
  const d = await dl; const tmp = path.join(os.tmpdir(), 'org-saved.pdf'); await d.saveAs(tmp);
  const saved = await fsp.readFile(tmp);
  same(await pagesOf(saved), 2, 'Save as new PDF saves just the 2 chosen pages');
  ok(/pages\.pdf$/.test(d.suggestedFilename()), 'file name ' + d.suggestedFilename());

  // size slider
  const w0 = (await card(page, 0).boundingBox()).width;
  await page.locator('#orgSize').fill('250');
  const w1 = (await card(page, 0).boundingBox()).width;
  ok(w1 > w0 + 50, `slider makes cards bigger (${Math.round(w0)} -> ${Math.round(w1)} px)`);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-05-big-cards.png') });
  await page.locator('#orgSize').fill('90'); await page.waitForTimeout(500);
  const per = await page.evaluate(() => { const c = [...document.querySelectorAll('#organize .org-card')]; let k = 0; while (c[k] && c[k].offsetTop === c[0].offsetTop) k++; return k; });
  ok(per >= 10, `small cards: ${per} per row`);
  await page.locator('#orgSize').fill('150');

  // done
  await card(page, 6).dblclick(); await page.waitForTimeout(300);
  ok(!(await page.locator('#organize').count()), 'double-click on a card closes organize and goes to that page');
  await page.locator('#toolbar [data-action=organize]').click();
  await page.keyboard.press('Escape');
  ok(!(await page.locator('#organize').count()), 'Esc closes organize');
  await page.locator('#toolbar [data-action=organize]').click();
  await page.locator('#orgDone').click();
  ok(!(await page.locator('#organize').count()), 'Done closes organize');
  // menu entries
  await page.locator('[data-action=pagesMenu]').click();
  const items = await page.locator('#menu-root .menu button').allInnerTexts();
  ok(items.some((t) => /Organize pages/.test(t)) && items.some((t) => /Combine files/.test(t)) && items.some((t) => /Split document/.test(t)), 'Pages menu lists Organize, Combine and Split: ' + items.map((s) => s.trim()).join(' | '));
  await page.keyboard.press('Escape'); await page.mouse.click(700, 500);

  // ---- split ----
  console.log('\n== Split (desktop) ==');
  await page.evaluate(() => { window.__split = null; window.api.folderDialog = async () => 'webdir://test'; window.api.writeMany = async (f, files) => { window.__split = files.map((x) => ({ name: x.name, b: [...x.data] })); return files.length; }; });
  const openSplit = async () => { await page.locator('[data-action=pagesMenu]').click(); await page.locator('#menu-root .menu button', { hasText: 'Split document' }).click(); await page.waitForSelector('.org-split'); };
  const runSplit = async () => {
    await page.locator('.org-modal .footer .primary').click(); await page.waitForFunction(() => window.__split); 
    const r = await page.evaluate(() => window.__split); await page.evaluate(() => { window.__split = null; });
    return Promise.all(r.map(async (f) => ({ name: f.name, pages: await pagesOf(Buffer.from(f.b)) })));
  };
  await openSplit();
  await page.screenshot({ path: path.join(SHOTS, 'desktop-06-split.png') });
  await page.locator('#spN').fill('5');
  ok(/3 files will be made/.test(await page.locator('#spPrev').innerText()), 'preview says 3 files for every 5 pages');
  ok(/part 1\.pdf/.test(await page.locator('#spPrev').innerText()) && /pages 11-12/.test(await page.locator('#spPrev').innerText()), 'preview lists names and page ranges');
  same(await runSplit(), [{ name: 'Twelve part 1.pdf', pages: 5 }, { name: 'Twelve part 2.pdf', pages: 5 }, { name: 'Twelve part 3.pdf', pages: 2 }], 'every 5 pages');
  await openSplit(); await page.locator('input[name=sm][value=single]').check();
  ok(/12 files/.test(await page.locator('#spPrev').innerText()), 'preview: 12 files');
  const single = await runSplit(); same([single.length, single.every((f) => f.pages === 1), single[11].name], [12, true, 'Twelve part 12.pdf'], 'each page on its own');
  await openSplit(); await page.locator('input[name=sm][value=before]').check();
  ok(await page.locator('#spPick').isVisible(), 'pick grid shows');
  ok(await page.locator('.org-modal .footer .primary').isDisabled(), 'Split is off until a page is picked');
  await page.waitForFunction(() => document.querySelectorAll('#spPick canvas').length >= 12);
  await page.locator('#spPick .spl-card[data-i="4"]').click(); await page.locator('#spPick .spl-card[data-i="8"]').click();
  await page.screenshot({ path: path.join(SHOTS, 'desktop-07-split-pick.png') });
  ok(/3 files/.test(await page.locator('#spPrev').innerText()), 'preview: 3 files');
  same((await runSplit()).map((f) => f.pages), [4, 4, 4], 'split before pages 5 and 9');
  await openSplit(); await page.locator('input[name=sm][value=ranges]').check(); await page.locator('#spR').fill('1-3, 4, 5-9');
  ok(/pages 5-9/.test(await page.locator('#spPrev').innerText()), 'preview for ranges');
  same((await runSplit()).map((f) => f.pages), [3, 1, 5], 'page ranges 1-3, 4, 5-9');
  await openSplit(); await page.locator('input[name=sm][value=ranges]').check(); await page.locator('#spR').fill('1-99');
  ok(await page.locator('.org-modal .footer .primary').isDisabled(), 'bad range turns the button off');
  await page.keyboard.press('Escape');

  // ---- combine ----
  console.log('\n== Combine (desktop) ==');
  await page.keyboard.press('Escape');
  const a2 = await makePdf(2, 'Alpha'), b3 = await makePdf(3, 'Beta');
  const jpg = Buffer.from((await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 400, 300); const b = await new Promise((r) => c.toBlob(r, 'image/jpeg')); return [...new Uint8Array(await b.arrayBuffer())]; })));
  const png = fs.readFileSync(path.join(__dirname, '_pixel.png'));
  // from the Pages menu
  await page.locator('[data-action=pagesMenu]').click();
  await page.locator('#menu-root .menu button', { hasText: 'Combine files' }).click();
  await page.waitForSelector('.org-combine');
  ok(await page.locator('.org-modal .footer .primary').isDisabled(), 'Combine is off while the list is empty');
  const fc2 = page.waitForEvent('filechooser'); await page.locator('#cmbAdd').click();
  await (await fc2).setFiles([
    { name: 'Alpha.pdf', mimeType: 'application/pdf', buffer: a2 }, { name: 'Beta.pdf', mimeType: 'application/pdf', buffer: b3 },
    { name: 'Photo.jpg', mimeType: 'image/jpeg', buffer: jpg }, { name: 'Dot.png', mimeType: 'image/png', buffer: png }]);
  await page.waitForFunction(() => document.querySelectorAll('.cmb-row').length === 4);
  same((await page.locator('.cmb-info b').allInnerTexts()), ['Alpha.pdf', 'Beta.pdf', 'Photo.jpg', 'Dot.png'], 'four files listed in the order added');
  ok(/2 pages/.test((await page.locator('.cmb-info span').nth(0).innerText())) && /3 pages/.test((await page.locator('.cmb-info span').nth(1).innerText())), 'page counts shown');
  ok(/4 files, 7 pages in all/.test(await page.locator('.cmb-sum').innerText()), 'summary: ' + await page.locator('.cmb-sum').innerText());
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOTS, 'desktop-08-combine.png') });
  // reorder: move Beta up (arrow), then drag Photo to the top, remove Dot
  await page.locator('.cmb-row').nth(1).locator('.cmb-btn').nth(0).click();
  same(await page.locator('.cmb-info b').allInnerTexts(), ['Beta.pdf', 'Alpha.pdf', 'Photo.jpg', 'Dot.png'], 'arrow moves Beta up');
  const r3 = await page.locator('.cmb-row').nth(2).boundingBox(), r0 = await page.locator('.cmb-row').nth(0).boundingBox();
  await page.mouse.move(r3.x + 120, r3.y + r3.height / 2); await page.mouse.down();
  await page.mouse.move(r3.x + 120, r3.y + 10, { steps: 4 }); await page.mouse.move(r0.x + 120, r0.y + 4, { steps: 8 });
  await page.screenshot({ path: path.join(SHOTS, 'desktop-09-combine-drag.png') });
  await page.mouse.up(); await page.waitForTimeout(80);
  same(await page.locator('.cmb-info b').allInnerTexts(), ['Photo.jpg', 'Beta.pdf', 'Alpha.pdf', 'Dot.png'], 'dragging Photo to the top');
  await page.locator('.cmb-row').nth(3).locator('.cmb-btn').nth(2).click();
  same(await page.locator('.cmb-row').count(), 3, 'remove one file');
  const tabsBefore = await page.evaluate(() => window.app.tabs.length);
  await page.locator('.org-modal .footer .primary').click(); await page.waitForFunction((n) => window.app.tabs.length === n + 1, tabsBefore);
  await page.waitForFunction(() => window.app.active.pages.length > 0 && window.app.view?.pages[0].rendered);
  const info = await page.evaluate(() => ({ n: window.app.active.pages.length, name: window.app.active.name, w: window.app.active.pages.map((p) => Math.round(p.w)) }));
  same(info.n, 6, 'combined file has 6 pages (1 picture + 3 + 2)');
  ok(/^Combined .*\.pdf$/.test(info.name), 'opened as a new tab: ' + info.name);
  same((await order(page)).slice(1).join(','), '1,2,3,1,2', 'page order: Beta (1-3) then Alpha (1-2) after the picture');
  ok(info.w[0] === 792, 'the wide picture became a wide page (' + info.w[0] + ' wide)');

  // ---- drop several files on the empty start screen ----
  console.log('\n== Drop on the start screen ==');
  const p2 = await newPage(browser, { width: 1400, height: 900 }, false);
  await p2.evaluate(([x, y]) => {
    const dt = new DataTransfer();
    const mk = (b, n, t) => new File([Uint8Array.from(b)], n, { type: t });
    dt.items.add(mk(x, 'One.pdf', 'application/pdf')); dt.items.add(mk(y, 'Two.pdf', 'application/pdf'));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, [[...a2], [...b3]]);
  await p2.waitForSelector('.org-combine .cmb-row');
  await p2.waitForFunction(() => document.querySelectorAll('.cmb-row').length === 2);
  same(await p2.locator('.cmb-info b').allInnerTexts(), ['One.pdf', 'Two.pdf'], 'dropping two PDFs on the start screen opens Combine with them');
  await p2.locator('.org-modal .footer .primary').click();
  await p2.waitForFunction(() => window.app.active?.pages.length === 5);
  ok(true, 'and Combine makes a 5-page document');
  ok(p2.errors.length === 0, 'no page errors (start screen test)');
  await p2.context().close();
  ok(page.errors.length === 0, 'no page errors' + (page.errors.length ? ': ' + page.errors.join('; ') : ''));
  await page.context().close();
}

async function phone(browser) {
  console.log('\n== PHONE window (390x844, touch) ==');
  const page = await newPage(browser, { width: 390, height: 844 }, true);
  ok(await page.evaluate(() => document.documentElement.classList.contains('mob')), 'phone layout is on');
  await openDoc(page, await makePdf(12), 'Phone twelve.pdf');
  await page.evaluate(() => window.app.openOrganize());
  await page.waitForSelector('#organize .org-card');
  await page.waitForFunction(() => document.querySelectorAll('#organize canvas').length >= 8);
  await page.screenshot({ path: path.join(SHOTS, 'phone-01-organize.png') });
  const fit = await page.evaluate(() => { const r = document.querySelector('#organize').getBoundingClientRect(); const bar = document.querySelector('#organize .org-bar').getBoundingClientRect(); return { w: r.width, h: r.height, barBottom: bar.bottom, barTop: bar.top, sw: document.documentElement.scrollWidth }; });
  ok(fit.w <= 390 && fit.sw <= 390, 'nothing wider than the phone screen');
  ok(fit.barBottom <= fit.h + 1 && fit.barTop > 400, 'action bar sits at the bottom of the screen');
  const cols = await page.evaluate(() => { const c = [...document.querySelectorAll('#organize .org-card')]; let k = 0; while (c[k].offsetTop === c[0].offsetTop) k++; return k; });
  // was "3 to 4 per row": the owner found them too small on a phone, so the default is now 2 per row (the slider still changes it)
  ok(cols === 2, `${cols} cards per row on the phone`);
  for (const [w, h] of [[360, 740], [430, 932]]) {
    const q = await newPage(browser, { width: w, height: h }, true);
    await openDoc(q, await makePdf(4), 'Small.pdf');
    await q.evaluate(() => window.app.openOrganize());
    await q.waitForSelector('#organize .org-card');
    const n = await q.evaluate(() => { const c = [...document.querySelectorAll('#organize .org-card')]; let k = 0; while (c[k] && c[k].offsetTop === c[0].offsetTop) k++; return k; });
    ok(n === 2, `2 cards per row at ${w}px (got ${n})`);
    if (w === 360) {
      await q.locator('#orgSize').fill('80');
      const m = await q.evaluate(() => { const c = [...document.querySelectorAll('#organize .org-card')]; let k = 0; while (c[k] && c[k].offsetTop === c[0].offsetTop) k++; return k; });
      ok(m > 2, `the slider still makes them smaller (${m} per row)`);
    }
    await q.context().close();
  }
  // tap = choose / un-choose
  await card(page, 2).tap(); await card(page, 3).tap();
  same(await selected(page), [2, 3], 'tapping cards chooses several');
  await card(page, 3).tap(); same(await selected(page), [2], 'tap again to un-choose');
  await bar(page, 'move-right').tap(); await settle(page);
  same((await order(page)).slice(0, 5).join(','), '1,2,4,3,5', 'Move right button works on the phone');
  await countOps(page);
  await bar(page, 'move-left').tap(); await bar(page, 'move-left').tap(); await opsDone(page, 2);
  same((await order(page)).slice(0, 5).join(','), '1,3,2,4,5', 'Move left button works on the phone');
  for (let k = 0; k < 3; k++) { await bar(page, 'undo').tap(); await settle(page); }
  same((await order(page)).slice(0, 5).join(','), '1,2,3,4,5', 'Undo x3');
  // rotate + duplicate + delete with taps
  await page.evaluate(() => { window.app.active.selectedPages = new Set(); });
  await card(page, 0).tap(); await card(page, 1).tap();
  same(await selected(page), [0, 1], 'two taps choose two cards');
  await bar(page, 'rotate-right').tap(); await settle(page);
  same(await page.evaluate(() => window.app.active.pages.map((p) => p.rotation).slice(0, 3)), [90, 90, 0], 'rotate on the phone');
  await bar(page, 'duplicate').tap(); await settle(page);
  same(await page.locator('#organize .org-card').count(), 14, 'duplicate on the phone');
  await bar(page, 'delete').tap(); await settle(page);
  same(await page.locator('#organize .org-card').count(), 12, 'delete on the phone');
  await page.screenshot({ path: path.join(SHOTS, 'phone-02-selected.png') });
  // long-press drag with a real finger (touch events)
  for (let k = 0; k < 3; k++) { await bar(page, 'undo').tap(); await settle(page); }
  await page.evaluate(() => { window.app.active.selectedPages = new Set(); });
  await card(page, 0).tap();   // choose card 1 only
  const cdp = await page.context().newCDPSession(page);
  const a = await card(page, 0).boundingBox(), b = await card(page, 3).boundingBox();
  const pt = (x, y) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(a.x + a.width / 2, a.y + a.height / 2) });
  await page.waitForTimeout(600);
  ok(await page.locator('.drag-ghost').count() === 1, 'press and hold picks the card up');
  for (let s = 1; s <= 8; s++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(a.x + a.width / 2 + ((b.x + b.width * 0.85) - (a.x + a.width / 2)) * s / 8, a.y + a.height / 2 + (b.y - a.y) * s / 8 + 10) });
  await page.screenshot({ path: path.join(SHOTS, 'phone-03-long-press-drag.png') });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await settle(page);
  const o = (await order(page)).join(',');
  ok(o !== '1,2,3,4,5,6,7,8,9,10,11,12' && o.startsWith('2'), 'long-press drag moved the page: ' + o);
  await page.evaluate(() => window.app.organize.close());

  // phone: combine + split dialogs
  const a2 = await makePdf(2, 'Alpha'), b3 = await makePdf(3, 'Beta');
  await page.evaluate(() => { void window.app.combineFiles(); });
  await page.waitForSelector('.org-combine');
  const fc = page.waitForEvent('filechooser'); await page.locator('#cmbAdd').tap();
  await (await fc).setFiles([{ name: 'Alpha.pdf', mimeType: 'application/pdf', buffer: a2 }, { name: 'Beta.pdf', mimeType: 'application/pdf', buffer: b3 }]);
  await page.waitForFunction(() => document.querySelectorAll('.cmb-row').length === 2);
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOTS, 'phone-04-combine.png') });
  const mw = await page.evaluate(() => document.querySelector('.org-modal').getBoundingClientRect().width);
  ok(mw <= 390, 'combine dialog fits the phone (' + Math.round(mw) + 'px)');
  await page.locator('.cmb-row').nth(1).locator('.cmb-btn').nth(0).tap();
  same(await page.locator('.cmb-info b').allInnerTexts(), ['Beta.pdf', 'Alpha.pdf'], 'up arrow reorders on the phone');
  await page.locator('.org-modal .footer .primary').tap();
  await page.waitForFunction(() => window.app.active?.pages.length === 5 && /^Combined/.test(window.app.active.name));
  same((await order(page)).join(','), '1,2,3,1,2', 'phone combine order');
  await page.evaluate(() => window.app.split());
  await page.waitForSelector('.org-split');
  await page.locator('input[name=sm][value=before]').check();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, 'phone-05-split.png') });
  const mw2 = await page.evaluate(() => document.querySelector('.org-modal').getBoundingClientRect().width);
  ok(mw2 <= 390, 'split dialog fits the phone (' + Math.round(mw2) + 'px)');
  await page.keyboard.press('Escape');
  // the home screen "Organize pages" tool opens the screen
  ok(page.errors.length === 0, 'no page errors' + (page.errors.length ? ': ' + page.errors.join('; ') : ''));
  await page.context().close();
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  try { if (process.env.ONLY !== 'phone') await desktop(browser); if (process.env.ONLY !== 'desktop') await phone(browser); }
  catch (e) { failed++; console.error('TEST STOPPED:', e); }
  finally { await browser.close(); server.close(); }
  console.log(`\n${passed} checks passed, ${failed} failed. Screenshots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
})();
