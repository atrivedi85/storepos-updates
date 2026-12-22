// Comments list, attachments and the Find a tool box (Ctrl+K), on a desktop window and a phone-size window.
// Run after `node build.mjs`:  NODE_PATH=... node scripts/t-panels.js   (SHOTS=<folder> for screenshots)
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
const { chromium } = pw;
const { PDFDocument, StandardFonts, PDFName, PDFHexString, PDFString } = require('pdf-lib');

const web = path.resolve(__dirname, '../dist-web/app');
const SHOTS = process.env.SHOTS || '/tmp/pdf-panels-shots';
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log('  ok -', m); } else { failed++; console.log('  FAIL -', m); } };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'panel-test' } })); return; }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  try { const f = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname); const data = await fs.readFile(f); res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(data); }
  catch { res.writeHead(404).end(); }
});

async function makePdf() {
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 3; i++) { const p = doc.addPage([400, 500]); p.drawText(`Sample page ${i + 1} with some words`, { x: 40, y: 440, size: 14, font }); }
  const ctx = doc.context;
  const p0 = doc.getPage(0), p2 = doc.getPage(2);
  const note = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [300, 300, 320, 320], Contents: PDFHexString.fromText('Old note about the total'), T: PDFHexString.fromText('Dana Tester'), M: PDFString.of('D:20260301101500'), C: [1, 0.8, 0], F: 4 }));
  p0.node.addAnnot(note);
  const hl = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Highlight', Rect: [40, 436, 200, 454], QuadPoints: [40, 454, 200, 454, 40, 436, 200, 436], Contents: PDFHexString.fromText('Check this wording'), T: PDFHexString.fromText('Lee Reviewer'), M: PDFString.of('D:20260302090000'), C: [1, 1, 0], F: 4 }));
  p2.node.addAnnot(hl);
  await doc.attach(new TextEncoder().encode('hello from the attached file'), 'readme.txt', { mimeType: 'text/plain' });
  return await doc.save();
}

async function suite(browser, label, viewport, phone) {
  console.log(`\n== ${label} ==`);
  const page = await (await browser.newContext({ viewport, hasTouch: phone })).newPage();
  page.setDefaultTimeout(30000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.app?.openBytes);
  const bytes = [...(await makePdf())];
  const open = async (name = 'Panels.pdf', b = bytes) => {
    await page.evaluate(([b, n]) => window.app.openBytes(Uint8Array.from(b), n), [b, name]);
    await page.waitForFunction(() => window.app.active?.pages.length > 0 && window.app.view?.pages[0].rendered);
    await page.waitForTimeout(500);
  };
  await open();
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${phone ? 'phone' : 'desktop'}-${n}.png`) });
  const openPanel = async () => {
    if (await page.locator('#cpanel:not(.hidden)').count()) return;
    if (phone) {   // phones: Comment in the bottom bar, then All comments
      await page.locator('#mdocBar [data-doc=comment]').click();
      await page.locator('.msheet [data-id=comments]').click();
    } else await page.locator('[data-action=comments]').click();
    await page.waitForSelector('#cpanel:not(.hidden) .cp-body');
    await page.waitForTimeout(300);
  };

  // --- comments ---
  const badge = page.locator('[data-action=comments] .cbadge');
  await page.waitForFunction(() => document.querySelector('[data-action=comments] .cbadge')?.textContent === '2');
  ok((await badge.textContent()) === '2', 'badge counts the 2 comments already in the PDF');
  await openPanel();
  let items = page.locator('.cp-item');
  ok((await items.count()) === 2, 'panel lists the 2 existing comments');
  const txt = await page.locator('#cpanel').innerText();
  ok(/Dana Tester/.test(txt) && /Old note about the total/.test(txt) && /Mar 1, 2026/.test(txt), 'shows author, date and text of the Text comment');
  ok(/Lee Reviewer/.test(txt) && /Check this wording/.test(txt), 'shows the Highlight comment');
  ok(/PAGE 1/i.test(txt) && /PAGE 3/i.test(txt), 'grouped by page');
  await page.locator('.cp-filter [data-filter=marks]').click();
  ok((await page.locator('.cp-item').count()) === 1 && (await page.locator('.cp-item').getAttribute('data-kind')) === 'highlight', 'filter Highlights shows only the highlight');
  await page.locator('.cp-filter [data-filter=notes]').click();
  ok((await page.locator('.cp-item').count()) === 1 && (await page.locator('.cp-item').getAttribute('data-kind')) === 'note', 'filter Notes shows only the note');
  await page.locator('.cp-filter [data-filter=all]').click();
  // jump to page 3
  if (phone) await openPanel();
  await page.locator('.cp-item[data-kind=highlight]').click();
  await page.waitForTimeout(500);
  ok((await page.evaluate(() => window.app.active.currentPage)) === 2, 'clicking a comment jumps to its page');
  ok((await page.locator('.cflash').count()) >= 1, 'the spot flashes');
  await shot('1-comments');

  // new PdfStudio note
  await openPanel();
  await page.evaluate(() => {
    const t = window.app.active; t.push();
    t.objectsOn(1).push({ id: 'n1', type: 'note', x: 100, y: 100, w: 26, h: 26, text: 'My new note', color: '#ffd84d' });
    t.objectsOn(1).push({ id: 'm1', type: 'markup', kind: 'highlight', color: '#ffe14d', rects: [{ x: 40, y: 50, w: 150, h: 16 }] });
    window.app.editor.refresh(1);
  });
  await page.waitForTimeout(400);
  ok((await page.locator('.cp-item[data-src=ps]').count()) === 2, 'new note and highlight appear in the list');
  ok((await badge.textContent()) === '4', 'badge now shows 4');
  const ta = page.locator('.cp-item[data-src=ps][data-kind=note] textarea');
  await ta.fill('Edited from the panel'); await ta.blur();
  await page.waitForTimeout(300);
  ok((await page.evaluate(() => window.app.active.objects[1].find((o) => o.id === 'n1').text)) === 'Edited from the panel', 'editing the text changes the note');
  await page.locator('.cp-item[data-src=ps][data-kind=note] .cp-reply input').fill('Looks good');
  await page.locator('.cp-item[data-src=ps][data-kind=note] .cp-reply button').click();
  await page.waitForTimeout(300);
  const nt = await page.evaluate(() => window.app.active.objects[1].find((o) => o.id === 'n1').text);
  ok(/^Edited from the panel\n\nReply \(panel-test, [A-Z][a-z]{2} \d+, \d{4}\): Looks good$/.test(nt), 'reply is added to the note text: ' + JSON.stringify(nt));
  await shot('2-new-note');
  // undo works with the list
  await page.evaluate(() => window.app.undo(false)); await page.waitForTimeout(400);
  ok((await page.evaluate(() => window.app.active.objects[1].find((o) => o.id === 'n1').text)) === 'Edited from the panel', 'undo takes the reply back');
  await page.locator('.cp-item[data-src=ps][data-kind=highlight] .cp-del').click();
  await page.locator('.cp-item[data-src=ps][data-kind=note] .cp-del').click();
  await page.waitForTimeout(300);
  ok((await page.locator('.cp-item[data-src=ps]').count()) === 0 && (await page.locator('.cp-item').count()) === 2, 'delete removes the PdfStudio items only');

  // existing comments survive saving
  await page.evaluate(() => window.app.active.objects = {});
  const rebuilt = await page.evaluate(async () => {
    const t = window.app.active;
    t.objectsOn(1).push({ id: 'n9', type: 'note', x: 120, y: 120, w: 26, h: 26, text: 'Saved note', color: '#ffd84d' });
    const r = await window.__dbg.buildPdf(t); return [...r.bytes];
  });
  await page.evaluate(() => { window.app.active.objects = {}; window.app.editor.refresh(); });
  await open('Reopened.pdf', rebuilt);
  await openPanel();
  const t2 = await page.locator('#cpanel').innerText();
  ok(/Dana Tester/.test(t2) && /Lee Reviewer/.test(t2) && /Saved note/.test(t2), 'after save + reopen the old comments are still there, plus the saved note');
  ok((await page.locator('.cp-item').count()) === 3, 'exactly 3 comments after reopening');
  await page.evaluate(() => window.app.closeTab(window.app.active)); await page.waitForTimeout(300);

  // --- attachments ---
  await page.locator('.cp-tabs [data-mode=attachments]').click().catch(() => {});
  await page.evaluate(() => window.app.panels.show('attachments')); await page.waitForTimeout(400);
  ok((await page.locator('.cp-tabs [data-mode=attachments]').innerText()).includes('(1)'), 'Attachments (1) on the tab');
  ok(/readme\.txt/.test(await page.locator('#cpanel').innerText()), 'lists readme.txt');
  const dl = page.waitForEvent('download');
  await page.locator('.cp-att [data-do=save]').click();
  const d = await dl;
  const dpath = await d.path();
  ok(d.suggestedFilename() === 'readme.txt' && (await fs.readFile(dpath, 'utf8')) === 'hello from the attached file', 'Save gives back the same file');
  // attach a file
  await page.evaluate(async () => {
    await window.app.panels.attachFile([new File(['second file'], 'notes.csv', { type: 'text/csv' }), new File(['dup'], 'readme.txt', { type: 'text/plain' })]);
  });
  await page.waitForTimeout(600);
  let names = await page.locator('.cp-att').evaluateAll((n) => n.map((x) => x.dataset.name));
  ok(names.length === 3 && names.includes('notes.csv') && names.includes('readme (2).txt'), 'Attach a file adds files (duplicate gets a new name): ' + names.join(', '));
  await shot('3-attachments');
  // survive save + reopen
  const bytes2 = await page.evaluate(async () => [...(await window.__dbg.buildPdf(window.app.active)).bytes]);
  await open('WithFiles.pdf', bytes2);
  await page.evaluate(() => window.app.panels.show('attachments')); await page.waitForTimeout(400);
  names = await page.locator('.cp-att').evaluateAll((n) => n.map((x) => x.dataset.name));
  ok(names.length === 3, 'attachments survive save and reopen');
  // remove
  await page.locator('.cp-att[data-name="notes.csv"] [data-do=remove]').click();
  await page.locator('.modal .btn.danger').click();
  await page.waitForTimeout(600);
  const bytes3 = await page.evaluate(async () => [...(await window.__dbg.buildPdf(window.app.active)).bytes]);
  await open('Removed.pdf', bytes3);
  await page.evaluate(() => window.app.panels.show('attachments')); await page.waitForTimeout(400);
  names = await page.locator('.cp-att').evaluateAll((n) => n.map((x) => x.dataset.name));
  ok(names.length === 2 && !names.includes('notes.csv'), 'Remove takes the file out, also after save + reopen: ' + names.join(', '));
  ok(!Buffer.from(bytes3).includes(Buffer.from('second file')), 'the removed file data is really gone from the PDF');
  // PDF attachment opens in a new tab
  const inner = await makePdf();
  await page.evaluate(async (b) => { await window.app.panels.attachFile([new File([Uint8Array.from(b)], 'inner.pdf', { type: 'application/pdf' })]); }, [...inner]);
  await page.waitForTimeout(600);
  const tabsBefore = await page.evaluate(() => window.app.tabs.length);
  await page.locator('.cp-att[data-name="inner.pdf"] [data-do=open]').click();
  await page.waitForFunction((n) => window.app.tabs.length === n + 1, tabsBefore);
  ok((await page.evaluate(() => window.app.active.name)) === 'inner.pdf', 'Open on an attached PDF opens it in a new tab');
  // big file warning
  await page.evaluate(() => { window.__bigTry = window.app.panels.attachFile([{ name: 'big.bin', size: 30 * 1024 * 1024, type: '', arrayBuffer: async () => new ArrayBuffer(10) }]); });
  await page.waitForSelector('.modal');
  ok(/big/i.test(await page.locator('.modal h2').innerText()), 'a file over 25 MB shows a warning first');
  await page.locator('.modal .btn', { hasText: 'Cancel' }).click();
  await page.waitForTimeout(200);
  await page.evaluate(() => window.app.panels.hide());

  // --- Find a tool ---
  const ft = {
    open: async () => { if (phone) { await page.locator('#mdocBar [data-doc=more]').click(); await page.locator('.msheet [data-id=findTool]').click(); } else await page.keyboard.press('Control+k'); await page.waitForSelector('.ft-box input'); },
    type: async (t) => { await page.locator('.ft-box input').fill(t); await page.waitForTimeout(100); },
    labels: () => page.locator('.ft-item b').allInnerTexts(),
  };
  await ft.open();
  ok(await page.locator('.ft-box input').evaluate((e) => e === document.activeElement), 'box opens with the cursor in it');
  await shot('4-findtool-empty');
  await ft.type('compress'); let l = await ft.labels();
  ok(l[0] === 'Shrink', 'compress -> Shrink first: ' + l.slice(0, 3).join(' | '));
  await ft.type('turn'); l = await ft.labels();
  ok(l.some((x) => /^Rotate/.test(x)) && /^Rotate/.test(l[0]), 'turn -> Rotate: ' + l.slice(0, 3).join(' | '));
  await ft.type('signature'); l = await ft.labels();
  ok(l.slice(0, 3).some((x) => /^Sign/.test(x) || /signature/i.test(x)), 'signature -> Sign: ' + l.slice(0, 3).join(' | '));
  await ft.type('merge'); l = await ft.labels();
  ok(l.some((x) => /Merge|Combine/.test(x)), 'merge -> Merge/Combine: ' + l.slice(0, 3).join(' | '));
  const hasCombine = await page.evaluate(() => !!document.querySelector('[data-action=combine]') || !!window.app.actions.combine);
  ok(hasCombine ? l.includes('Combine PDFs') || l.some((x) => /Combine/.test(x)) : !l.some((x) => /Combine PDFs/.test(x)), 'Combine only shown if the app has it (has it: ' + hasCombine + ')');
  await ft.type('shrnk'); l = await ft.labels();
  ok(l[0] === 'Shrink', 'a typo (shrnk) still finds Shrink');
  await ft.type('pasword'); l = await ft.labels();
  const hasPw = await page.evaluate(() => !!window.app.actions.password);
  ok(hasPw ? l.some((x) => /assword/.test(x)) : !l.some((x) => /assword/.test(x)), 'password only when the app has it (has it: ' + hasPw + ')');
  await ft.type('rotate page right'); l = await ft.labels();
  ok(l[0] === 'Rotate this page right', 'rotate page right is first');
  ok((await page.locator('.ft-item.sel kbd').innerText()) === 'Ctrl+R', 'shows the shortcut');
  await shot('5-findtool-results');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp');
  const before = await page.evaluate(() => window.app.active.pages[0].rotation);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  ok(!(await page.locator('.ft-box').count()), 'box closes after Enter');
  ok((await page.evaluate(() => window.app.active.pages[0].rotation)) === (before + 90) % 360, 'Enter ran the command (page turned)');
  await ft.open(); await ft.type('zzzqq'); ok((await page.locator('.ft-empty').count()) === 1, 'no match shows a friendly message');
  await page.keyboard.press('Escape'); ok(!(await page.locator('.ft-box').count()), 'Esc closes');
  await ft.open(); await ft.type('comments'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  ok(await page.locator('#cpanel:not(.hidden)').count() === 1, 'running "Comments" opens the panel');
  await page.evaluate(() => window.app.panels.hide());
  // every toolbar button is findable
  const toolbar = await page.evaluate(() => window.app.findTool.commands().map((c) => c.key));
  ok(toolbar.includes('a:shrink') && toolbar.includes('a:sign') && toolbar.includes('t:highlight') && toolbar.includes('a:print'), 'list is built from the toolbar buttons');
  if (phone) {
    await page.locator('#mobBack').click(); await page.waitForTimeout(400);
    await page.evaluate(() => { for (const t of [...window.app.tabs]) t.dirty = false; });
    for (let i = 0; i < 6 && (await page.evaluate(() => window.app.tabs.length)); i++) { await page.evaluate(() => window.app.closeTab(window.app.active)); await page.waitForTimeout(200); }
    await page.evaluate(() => window.app.mobile.showHome('tools')); await page.waitForTimeout(300);
    ok(await page.locator('.mh-find').isVisible(), 'phone Tools screen has "Find a tool" at the top');
    await page.locator('.mh-find').evaluate((e) => e.click());
    ok(await page.locator('.ft-box').isVisible(), 'and it opens the box');
    await ft.type('sign'); ok((await ft.labels()).length > 0, 'works without a document open too');
    await page.screenshot({ path: path.join(SHOTS, 'phone-6-tools-find.png') });
    await page.keyboard.press('Escape');
  }
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join('; ') : ''));
  await page.close();
}

(async () => {
  await fs.mkdir(SHOTS, { recursive: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  try {
    await suite(browser, 'desktop window', { width: 1400, height: 850 }, false);
    await suite(browser, 'phone window', { width: 390, height: 800 }, true);
  } finally { await browser.close(); server.close(); }
  console.log(`\n${passed} passed, ${failed} failed. Screenshots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
