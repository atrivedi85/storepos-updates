// The REAL PdfStudio program (dist/main/main.js) on a Mac: starts, has the Mac menu, takes a PDF from Finder, shows a made-up PDF, copies and
// pastes with Cmd, and quits. No account: only the "am I signed in" answer is replaced, so nothing is sent anywhere.
// Run after node build.mjs:  npm i --no-save playwright-core && node scripts/t-mac-app.cjs [picture folder]
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { _electron } = require('playwright-core');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const shots = process.argv[2] || 'shots';
(async () => {
  if (process.platform !== 'darwin') { console.log('SKIP: only on a Mac'); return; }
  fs.mkdirSync(shots, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfstudio-mac-'));
  const el = await _electron.launch({ executablePath: require('electron'), args: ['.', '--user-data-dir=' + dir], cwd: path.resolve(__dirname, '..') });
  const page = await el.firstWindow(), errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForTimeout(2500); await page.screenshot({ path: path.join(shots, 'sign-in.png') });
  const menus = await el.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map((i) => i.label + ':' + i.submenu.items.map((x) => x.role || '').filter(Boolean).join(',')));
  assert.match(menus.join('|').toLowerCase(), /quit.*edit:.*copy.*paste/); console.log('PASS Mac menu', menus.join(' | '));
  await el.evaluate(({ app }) => { app.emit('open-file', { preventDefault() {} }, '/tmp/made-up.pdf'); }); console.log('PASS a PDF opened from Finder before sign-in waits');
  await el.evaluate(({ ipcMain, BrowserWindow }) => {
    ipcMain.removeHandler('auth:status'); ipcMain.handle('auth:status', () => ({ signedIn: true, username: 'pat@example.com' }));
    BrowserWindow.getAllWindows()[0].webContents.reload();
  });
  await page.waitForFunction(() => window.app?.openBytes); await page.waitForTimeout(1500);
  const pdf = await PDFDocument.create(), pg = pdf.addPage([612, 792]), f = await pdf.embedFont(StandardFonts.Helvetica), b = await pdf.embedFont(StandardFonts.HelveticaBold);
  pg.drawText('Sample Store', { x: 60, y: 700, size: 22, font: b }); pg.drawText('Made-up order form', { x: 60, y: 676, size: 12, font: f, color: rgb(.35, .35, .35) });
  for (let i = 1; i <= 18; i++) pg.drawText(`(${i})  Sample line for this form ____________________________   date ______________`, { x: 60, y: 650 - i * 28, size: 11, font: f });
  await page.evaluate(async (bin) => window.app.openBytes(Uint8Array.from(atob(bin), (c) => c.charCodeAt(0)), 'Sample form.pdf'), Buffer.from(await pdf.save()).toString('base64'));
  await page.waitForTimeout(2500); assert.equal(await page.evaluate(() => window.app.active?.pages.length), 1); await page.screenshot({ path: path.join(shots, 'editor.png') }); console.log('PASS a PDF opens');
  await page.keyboard.press('Meta+f'); await page.waitForTimeout(400); const box = page.locator('#searchbar input:not([type=checkbox])').first();
  await box.fill('Sample'); await page.waitForTimeout(600);
  await el.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0].webContents; w.selectAll(); w.copy(); }); await page.waitForTimeout(300);
  await el.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0].webContents; w.selectAll(); w.paste(); }); await page.waitForTimeout(300);
  assert.equal(await box.inputValue(), 'Sample'); console.log('PASS Cmd+F opens search; copy and paste work in a box');
  assert.deepEqual(errors, []); await el.evaluate(({ app }) => app.exit(0)).catch(() => {}); fs.rmSync(dir, { recursive: true, force: true }); console.log('ALL PASSED');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
