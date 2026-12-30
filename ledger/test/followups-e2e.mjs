// End-to-end test of: photos in backup / restore / delete, the scan address and host hooks, large text on a small phone,
// swipe to categorise and the company list (made-up companies and receipts; no AI PC needed).
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/followups-e2e.mjs [screenshot-folder]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || '';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'followups-'));
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery';
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('PASS ' + m); };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), user = { username: 'tester@example.com', email: 'tester@example.com', name: 'Test Bookkeeper', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(user, await V.authFor('tester@example.com', PW)); ledger.setRec(user, await V.recAuthFor('tester@example.com', nv.recovery)); ledger.saveUser(user); }
const photoRows = () => ledger.rows("SELECT DISTINCT name FROM blobs WHERE substr(name,1,4)='att:'").map(r => r.name.split(':')[2]).sort();

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark', acceptDownloads: true });
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const shot = async name => { if (OUT) { await page.evaluate(() => { document.getElementById('toast').hidden = true; }); await page.waitForTimeout(250); await page.screenshot({ path: path.join(OUT, name + '.png') }); } };
const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const ready = () => page.waitForFunction(() => window.ledgerDesk && window.ledgerDesk.ready);
const view = () => page.evaluate(() => window.ledgerDeskApp.view);
const nav = v => page.locator('#mobileNav [data-mobile-view="' + v + '"]').tap();
const more = async v => { await page.locator('#navToggle').tap(); await page.locator('#nav [data-view="' + v + '"]').tap(); };
const until = async (test, what) => { for (let i = 0; i < 150; i++) { if (await test()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('Waited too long: ' + what); };
const desk = call => page.evaluate(c => window.ledgerDesk[c](), call);
const toast = () => page.locator('#toast').innerText();

try {
  // ---------- the "start scanning" address, through signing in ----------
  await page.goto(h.url + '/books/#scan');
  await page.locator('#user').fill('tester@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready();
  ok(await view() === 'scan' && await page.getByRole('button', { name: 'Take a photo' }).isVisible(), '/books/#scan opens the scan screen, also when signing in comes first');
  ok(!page.url().includes('#scan'), 'the address is tidied up afterwards');
  await nav('dashboard');
  await page.evaluate(() => { location.hash = 'scan'; });
  await until(async () => await view() === 'scan', 'hash scan');
  ok(true, 'setting #scan on the open page opens it too');

  // ---------- made-up books ----------
  await page.evaluate(async () => {
    const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
    const blank = JSON.stringify(L.S);
    L.S.company = 'Sample Bakery LLC';
    const d = new Date(), day = n => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - n)).toISOString().slice(0, 10);
    const t = (tid, n, payee, amount, cat) => L.S.txns.push({ id: tid, date: day(n), payee, amount, accountId: id('Business Checking'), categoryId: id(cat), source: 'qbo' });
    L.S.txns.push({ id: 'o1', date: day(80), payee: 'Opening balance', amount: 12845020.55, accountId: id('Business Checking'), categoryId: id('Opening Balance Equity'), source: 'opening' });
    for (let i = 0; i < 6; i++) t('u' + i, i % 3, 'Sample Supplier number ' + i + ' of the Northern Valley', -(1234567.89 + i), 'Uncategorized Expense');
    for (let i = 0; i < 4; i++) t('c' + i, 5 + i, 'Corner Hardware', -(40 + i), 'Office Supplies');
    t('g1', 4, 'City Power', -88, 'Utilities'); t('g2', 9, 'City Power', -91, 'Utilities');
    L.save(); await window.ledgerServer.flushed();
    const other = JSON.parse(blank); other.company = 'Sample Motel LLC';
    window.ledgerFile.companies.create(other.company, JSON.stringify(other));
    for (let i = 0; i < 100 && (await window.ledgerServer.api('/api/companies')).list.length < 2; i++) await new Promise(r => setTimeout(r, 100));
  });
  await page.goto(h.url + '/books/?do=scan'); await ready();
  ok(await view() === 'scan' && !page.url().includes('do=scan'), '/books/?do=scan opens the scan screen');

  // ---------- hooks ----------
  await nav('dashboard');
  ok(await desk('back') === false, 'back() is false when nothing is open');
  ok(await desk('openCompanyList') && await page.locator('#coSheet').isVisible(), 'openCompanyList() shows the companies');
  const listed = await page.locator('#coSheet .co-row[data-co]').allInnerTexts();
  ok(listed.some(x => /Sample Bakery LLC\s+Open now · last saved today/.test(x)) && listed.some(x => /Sample Motel LLC\s+Not opened on this device yet · last saved today/.test(x)), 'each company says when it was opened here and last saved');
  await shot('ledger2-companies');
  ok(await desk('back') === true && !(await page.locator('#coSheet').isVisible()) && await desk('back') === false, 'back() closes the company list, then has nothing left');
  ok(await desk('newExpense') && await page.locator('#modal').isVisible(), 'newExpense() opens the expense form');
  ok(await desk('back') === true && !(await page.locator('#modal').isVisible()), 'back() closes the form');
  await page.locator('#navAdd').tap();
  ok(await desk('back') === true && !(await page.locator('#phSheet').isVisible()), 'back() closes the + sheet');
  await page.locator('#navToggle').tap();
  ok(await desk('back') === true && await page.locator('#navToggle').getAttribute('aria-expanded') === 'false', 'back() closes More');
  const answer = page.evaluate(() => window.ledgerDeskApp.confirmBox('Sure?', 'x', 'Yes'));
  ok(await desk('back') === true && await answer === false, 'back() on a question answers no');
  await page.locator('#navAdd').tap();
  ok(await desk('scan') && await view() === 'scan' && !(await page.locator('#phSheet').isVisible()), 'scan() closes what is open and starts scanning');

  // ---------- large text on a 360px phone ----------
  // Android's "large text" multiplies every font size; the same is done here
  const enlarge = factor => page.evaluate(async f => {
    document.getElementById('toast').hidden = true;
    const all = [...document.querySelectorAll('#main, #main *')].filter(e => !e.dataset.big);
    const sizes = all.map(e => parseFloat(getComputedStyle(e).fontSize));
    all.forEach((e, i) => { e.style.setProperty('font-size', sizes[i] * f + 'px', 'important'); e.dataset.big = 1; });
    dispatchEvent(new Event('resize'));
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, factor);
  const figures = () => page.evaluate(() => {
    const out = { found: 0, broken: [], cut: [] };
    const walk = document.createTreeWalker(document.getElementById('main'), NodeFilter.SHOW_TEXT);
    for (let node; (node = walk.nextNode());) {
      for (const m of node.textContent.matchAll(/[-−+]?\$?\d{1,3}(,\d{3})+\.\d\d|[-−+]?\$\d+\.\d\d/g)) {
        const range = document.createRange(); range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
        const rects = [...range.getClientRects()].filter(r => r.width);
        if (!rects.length) continue;
        out.found++;
        if (new Set(rects.map(r => Math.round(r.top))).size > 1) out.broken.push(m[0]);
        const el = node.parentElement, scroller = el.closest('.table-wrap, .qb-report');
        if (!scroller && rects.some(r => r.right > innerWidth + 1 || r.left < -1)) out.cut.push(m[0]);
      }
    }
    return out;
  });
  for (const factor of [1.3, 2]) {
    for (const [name, go] of [['Dashboard', () => nav('dashboard')], ['Transactions', () => nav('register')], ['Reports', () => nav('reports')], ['Accounts', () => more('accounts')]]) {
      await go(); await enlarge(factor);
      const f = await figures();
      ok(f.found > 0 && !f.broken.length && !f.cut.length, name + ' with text x' + factor + ': ' + f.found + ' amounts, none broken or cut off' + JSON.stringify([f.broken, f.cut]));
      await page.evaluate(() => window.ledgerDeskApp.render());
    }
  }

  // ---------- swipe ----------
  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const drag = async (locator, dx, dy) => {
    const b = await locator.boundingBox(), x = b.x + b.width - 40, y = b.y + b.height / 2;
    await touch('touchStart', x, y);
    for (let i = 1; i <= 8; i++) { await touch('touchMove', x + dx * i / 8, y + dy * i / 8); await page.waitForTimeout(30); }   // a finger's speed; a faster flick makes the browser spend the next tap stopping it
    await touch('touchEnd');
    await page.waitForTimeout(300);
  };
  await nav('register');
  const row = () => page.locator('.ph-txn[data-id="u0"]');
  await drag(row(), 0, -150);
  ok(!(await page.locator('.ph-strip').count()) && await page.locator('#main').evaluate(e => e.scrollTop + scrollY > 0), 'an up and down drag scrolls and does not swipe');
  await row().scrollIntoViewIfNeeded();
  await drag(row(), -35, 0);
  ok(!(await page.locator('.ph-strip').count()) && !(await page.locator('#phSheet').isVisible()), 'a short nudge does nothing');
  await drag(row(), -150, 6);
  const chips = await page.locator('.ph-strip button').allInnerTexts();
  ok(chips.length === 5 && chips[0] === 'Office Supplies' && !(await page.locator('#phSheet').isVisible()), 'a swipe left shows three likely categories under the row: ' + chips.join(', '));
  await shot('ledger2-swipe');
  ok(await desk('back') === true && !(await page.locator('.ph-strip').count()), 'back() closes the swipe choices');
  await drag(row(), -150, 0);
  await page.locator('.ph-strip button', { hasText: 'Office Supplies' }).tap();
  const catOf = async () => { const S = await books(); return S.accounts.find(a => a.id === S.txns.find(t => t.id === 'u0').categoryId).name; };
  ok(await catOf() === 'Office Supplies', 'one tap categorises it');
  await page.locator('#toastAct').click();
  ok(await catOf() === 'Uncategorized Expense', 'Undo puts it back');
  await row().tap();
  ok(await page.locator('#phSheet').isVisible(), 'a tap still opens the full picker');
  await desk('back');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const box = await row().boundingBox();
  await touch('touchStart', box.x + box.width - 40, box.y + 20);
  for (const x of [20, 60, 120]) { await touch('touchMove', box.x + box.width - 40 - x, box.y + 20); await page.waitForTimeout(30); }
  const moved = await row().evaluate(e => [e.style.transform, getComputedStyle(e).transitionDuration]);
  await touch('touchEnd'); await page.waitForTimeout(1200);
  ok(!moved[0] && moved[1] === '0s' && await page.locator('.ph-strip').count() === 1, 'with reduced motion nothing slides, and the swipe still works');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // ---------- a real scan keeps a photo ----------
  const png = path.join(TMP, 'receipt.png');
  const picture = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 900); g.fillStyle = '#000'; g.font = '40px sans-serif'; g.fillText('SAMPLE RECEIPT 12.50', 60, 120); return c.toDataURL('image/png').split(',')[1]; });
  fs.writeFileSync(png, Buffer.from(picture, 'base64'));
  await desk('scan');
  await page.locator('#scanFile').setInputFiles(png);
  await page.getByRole('button', { name: 'Read it' }).tap();           // no AI PC: typed by hand, photo kept
  // the first time in a company the app asks before anything goes to the AI computer (aiconsent.js)
  if (await page.locator('dialog.aic').waitFor({ timeout: 8000 }).then(() => true, () => false)) await page.locator('dialog.aic [data-v="yes"]').click();
  await page.locator('[data-scan="vendor"]').fill('Sample Paper Shop');
  await page.locator('[data-scan="total"]').fill('12.50');
  await page.locator('[data-scan="category"]').selectOption({ label: 'Office Supplies' });
  await page.locator('[data-scan="from"]').selectOption({ label: 'Business Checking' });
  await page.getByRole('button', { name: 'Save expense' }).tap();
  await page.getByText('The photo is kept with it').waitFor();
  // and two more, put on existing lines the same way the scan screen does it
  await page.evaluate(async png => {
    const L = window.ledgerDeskApp, SV = window.ledgerServer, file = SV.current().file;
    const b64 = u => btoa(Array.from(new Uint8Array(u), c => String.fromCharCode(c)).join(''));
    for (const id of ['c0', 'c1']) {
      const raw = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Uint8Array.from(atob(png), c => c.charCodeAt(0)));
      const r = await SV.post('/api/attach?file=' + file, { iv: b64(iv), ct: b64(ct) });
      L.S.txns.find(t => t.id === id).att = [{ id: r.id, key: b64(raw), type: 'image/jpeg' }];
    }
    L.save(); await SV.flushed();
  }, picture);
  const all = photoRows();
  ok(all.length === 3, 'three photos on the server');

  // ---------- backup ----------
  await more('settings');
  ok((await page.locator('#main').innerText()).includes('includes your 3 receipt and bill photos'), 'Company & Backup says the photos are included');
  let release; const held = new Promise(r => { release = r; });
  let asked = 0;
  await page.route('**/api/attach?file=*&id=*', async route => { if (++asked === 2) await held; await route.continue(); });
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save backup file…' }).tap();
  await page.getByText('Photo 2 of 3…').waitFor();
  await shot('ledger2-backup-progress');
  release();
  const download = await saving;
  ok(download.suggestedFilename().endsWith('.ldbackup'), 'a company with photos saves a .ldbackup file');
  const backup = path.join(TMP, 'full.ldbackup'); await download.saveAs(backup);
  const lines = fs.readFileSync(backup, 'utf8').trim().split('\n');
  ok(lines[0] === 'LEDGERDESK-BACKUP-2' && lines.length === 6 && JSON.parse(lines[5]).photos === 3, 'it holds the books, all 3 photos and an end mark');
  const stored = JSON.parse(ledger.getBlob(ledger.rows("SELECT name FROM blobs WHERE substr(name,1,4)='att:' LIMIT 1")[0].name));
  ok(lines.some(l => l.includes(stored.ct)) && !fs.readFileSync(backup, 'utf8').includes(picture.slice(40, 100)), 'the photos in the file are the locked copies, not plain pictures');
  await page.unroute('**/api/attach?file=*&id=*');
  await page.locator('#modal').waitFor({ state: 'hidden' });
  // cancel saves nothing
  let hold; const stuck = new Promise(r => { hold = r; });
  await page.route('**/api/attach?file=*&id=*', async route => { await stuck; await route.continue(); });
  let extra = 0; const count = () => extra++; page.on('download', count);
  await page.getByRole('button', { name: 'Save backup file…' }).tap();
  await page.locator('#bkStop').tap(); hold(); await page.waitForTimeout(600);
  ok(!extra && (await toast()).includes('cancelled'), 'Cancel stops it and saves no file');
  page.off('download', count); await page.unroute('**/api/attach?file=*&id=*');

  // ---------- deleting an entry deletes its photo, after Undo is gone ----------
  await page.evaluate(() => { window.ledgerPhotoWait = 1500; });
  const attId = async id => (await books()).txns.find(t => t.id === id).att[0].id;
  const c0 = await attId('c0'), c1 = await attId('c1');
  await page.evaluate(() => window.ledgerDeskApp.deleteTxns(['c0']));
  await page.locator('#toastAct').click();                              // Undo
  await page.waitForTimeout(6000);
  ok(photoRows().includes(c0) && !(await books()).photoTrash, 'Undo keeps the photo');
  await page.evaluate(() => window.ledgerDeskApp.deleteTxns(['c0', 'c1']));
  ok(photoRows().length === 3, 'it is not removed while Undo is still offered');
  await until(() => photoRows().length === 1, 'photos removed');
  ok(!photoRows().includes(c0) && !photoRows().includes(c1), 'then exactly the deleted entries\' photos are removed');
  await until(async () => !(await books()).photoTrash, 'trash cleared');

  // ---------- restore ----------
  const restore = async file => { await more('settings'); await page.locator('#restoreIn').setInputFiles(file); await page.locator('#cYes').tap(); };
  const cutOff = path.join(TMP, 'cut.ldbackup'); fs.writeFileSync(cutOff, lines.slice(0, 4).join('\n') + '\n');
  await restore(cutOff);
  await until(async () => (await toast()).includes('cut off'), 'cut off message');
  ok(!(await books()).txns.some(t => t.id === 'c0') && photoRows().length === 1, 'a cut off file changes nothing and leaves no extra photos');
  await restore(backup);
  await until(async () => (await toast()).includes('Backup restored'), 'restored');
  ok((await books()).txns.some(t => t.id === 'c0') && JSON.stringify(photoRows()) === JSON.stringify(all), 'restoring brings back the entries and their photos under the same names');
  await page.evaluate(() => window.ledgerServer.flushed());
  await page.reload(); await ready();
  await page.evaluate(() => window.ledgerPhotos.view(window.ledgerDeskApp.S.txns.find(t => t.id === 'c0').att));
  await page.locator('#modalCard img.scan-full').waitFor();
  ok(true, 'a restored photo opens');
  await desk('back');
  // an old backup (books only) still restores
  const old = path.join(TMP, 'old.json');
  fs.writeFileSync(old, JSON.stringify({ ...JSON.parse(lines[1]), txns: JSON.parse(lines[1]).txns.filter(t => !t.att) }, null, 1));
  await restore(old);
  await until(async () => (await toast()).includes('Backup restored'), 'old restored');
  ok(!(await books()).txns.some(t => t.att), 'an old backup without photos restores as before');

  // ---------- erase all data removes the photos too ----------
  await restore(backup);
  await until(async () => (await books()).txns.some(t => t.att), 'full again');
  await page.evaluate(() => { window.ledgerPhotoWait = 500; });
  await more('settings');
  await page.getByRole('button', { name: 'Erase all data…' }).tap(); await page.locator('#cYes').tap();
  await until(() => photoRows().length === 0, 'all photos gone');
  ok(true, 'Erase all data removes the photos');

  ok(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log('ALL ' + passed + ' CHECKS PASSED');
} catch (e) {
  console.error('FAIL', e.message);
  if (OUT) await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
  process.exitCode = 1;
}
await browser.close(); h.close(); process.exit();
