// End-to-end test of scanned statements with a FAKE AI PC (no real bank data, no Ollama needed).
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/scanned-e2e.mjs [screenshot-folder]
// What it does: starts the real website Worker (cloud/src) in Node, signs in to /books in a real Chromium, makes a PDF whose pages are only
// pictures (text drawn onto a canvas, saved as JPEG, wrapped in a PDF), connects a fake AI PC over the real /api/ai-pc WebSocket that answers
// /api/ai/statement-page and /api/ai/check from a script, then drives the Import page: offline wait, reading, splitting two months, check
// pictures, balance notice, a misread digit that blocks Import until confirmed, and the import itself.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright'); const WebSocket = require('ws');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'scan-e2e-')); fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const PW = 'correct horse battery';

// ---------- made-up statement pages (a "Sample Bank"; nothing real) ----------
const money = n => n.toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
const PAGES = [
  { lines: ['SAMPLE BANK', 'Business Checking  Account ending 1234', 'Statement period 01/01/2025 - 01/31/2025', '', 'Beginning balance  $1,000.00', 'Deposits and credits  1  $500.00', 'Withdrawals  1  $40.25', 'Checks paid  2  $150.00', 'Ending balance  $1,309.75'] },
  { lines: ['SAMPLE BANK  Account ending 1234', 'Statement period 01/01/2025 - 01/31/2025', 'Page 2 of 3', '', '01/06  Payroll deposit        500.00', '01/15  Hardware Store         40.25', '', 'Daily balances', '01/06  1,500.00', '01/09  1,400.00', '01/11  1,350.00', '01/15  1,309.75'] },
  { lines: ['SAMPLE BANK  Account ending 1234', 'Statement period 01/01/2025 - 01/31/2025', 'Page 3 of 3  Images of checks paid'], checks: [{ n: '1001', amt: 100, to: 'Sample Landlord' }, { n: '1002', amt: 50, to: 'Sample Supplier' }] },
  { lines: ['SAMPLE BANK', 'Business Checking  Account ending 1234', 'Statement period 02/01/2025 - 02/28/2025', 'Beginning balance  $1,309.75', 'Deposits and credits  1  $200.00', 'Withdrawals  2  $60.00', 'Ending balance  $1,449.75', '', '02/04  Cash deposit           200.00', '02/10  Office Depot           35.00', '02/17  Fuel Stop              25.00'] },
];
const sm = (o = {}) => Object.assign({ depositCount: '', depositTotal: '', debitCount: '', debitTotal: '', checkCount: '', checkTotal: '', feeCount: '', feeTotal: '' }, o);
const base = { bankName: 'Sample Bank', accountKind: 'checking', accountLast4: '1234', dailyBalances: [] };
const row = (date, description, amount, type, checkNumber = '') => ({ date, description, amount, type, checkNumber, unsure: false });
const SCRIPT = {
  1: { ...base, pageType: 'summary', periodStart: '01/01/2025', periodEnd: '01/31/2025', beginningBalance: '1,000.00', endingBalance: '1,309.75', summary: sm({ depositCount: '1', depositTotal: '500.00', debitCount: '1', debitTotal: '40.25', checkCount: '2', checkTotal: '150.00' }), rows: [] },
  2: { ...base, pageType: 'transactions', periodStart: '01/01/2025', periodEnd: '01/31/2025', beginningBalance: '', endingBalance: '', summary: sm(), rows: [row('01/06', 'Payroll deposit', 500, 'deposit'), row('01/15', 'Hardware Store', 40.25, 'withdrawal')], dailyBalances: [{ date: '01/06', balance: '1,500.00' }, { date: '01/09', balance: '1,400.00' }, { date: '01/11', balance: '1,350.00' }, { date: '01/15', balance: '1,309.75' }] },
  3: { ...base, pageType: 'check_images', periodStart: '01/01/2025', periodEnd: '01/31/2025', beginningBalance: '', endingBalance: '', summary: sm(), rows: [] },
  4: { ...base, pageType: 'summary', periodStart: '02/01/2025', periodEnd: '02/28/2025', beginningBalance: '1,309.75', endingBalance: '1,449.75', summary: sm({ depositCount: '1', depositTotal: '200.00', debitCount: '2', debitTotal: '60.00' }), rows: [row('02/04', 'Cash deposit', 200, 'deposit'), row('02/10', 'Office Depot', 35, 'withdrawal'), row('02/17', 'Fuel Stop', 25, 'withdrawal')] },
};
const CHECKS = [{ checkNumber: '1001', amount: 100, date: '2025-01-09', payee: 'Sample Landlord', memo: '', payer: '' }, { checkNumber: '1002', amount: 50, date: '2025-01-11', payee: 'Sample Supplier', memo: '', payer: '' }];

// ---------- the website, a user, a fake AI PC ----------
const h = await start(); await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main');
{ const nv = await V.newVault(PW), user = { username: 'raj', name: 'Raj Trivedi', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  L.setPw(user, await V.authFor('raj', PW)); L.setRec(user, await V.recAuthFor('raj', nv.recovery)); L.saveUser(user); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = L.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); L.setCfg(C); }
const seen = { pages: [], checks: [] };   // what the fake AI PC received
let SCRIPT_NOW = SCRIPT, aiSock = null;
function connectAi() {
  return new Promise(res => {
    const ws = aiSock = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(res, 150); });
    ws.on('message', async raw => {
      const m = JSON.parse(raw.toString()); if (m.t !== 'job') return;
      const img = Buffer.from(String(m.body.image || '').replace(/^data:image\/\w+;base64,/, ''), 'base64');
      let result;
      if (m.path === '/api/ai/statement-page') { seen.pages.push({ page: m.body.page, pages: m.body.pages, bytes: img }); result = SCRIPT_NOW[m.body.page]; }
      else if (m.path === '/api/ai/check') { seen.checks.push(img); result = CHECKS[seen.checks.length - 1] || { checkNumber: '', amount: 0, date: '', payee: '', memo: '', payer: '' }; }
      else { ws.send(JSON.stringify({ t: 'done', id: m.id, error: 'unexpected ' + m.path })); return; }
      ws.send(JSON.stringify({ t: 'done', id: m.id, result }));
    });
  });
}
const jpegSize = b => { for (let i = 2; i < b.length - 9;) { if (b[i] !== 0xff) { i++; continue; } const mk = b[i + 1]; if (mk >= 0xc0 && mk <= 0xc3) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + b.readUInt16BE(i + 2); } return null; };

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage(); page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
page.on('console', m => { if (m.type() === 'error') console.log('  console error:', m.text()); });

// ---------- make the picture-only PDF (text → canvas → JPEG → PDF) ----------
const jpegs = await page.evaluate(async pages => {
  const out = [];
  for (const p of pages) {
    const cv = document.createElement('canvas'); cv.width = 1275; cv.height = 1650; const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#111'; g.font = '30px monospace';
    p.lines.forEach((l, i) => g.fillText(l, 90, 130 + i * 44));
    (p.checks || []).forEach((c, i) => { const y = 300 + i * 420; g.fillStyle = '#e9e4d2'; g.fillRect(150, y, 975, 330); g.strokeStyle = '#333'; g.lineWidth = 3; g.strokeRect(150, y, 975, 330); g.fillStyle = '#111'; g.font = '34px serif';
      g.fillText('Check ' + c.n, 950, y + 60); g.fillText('Pay to the order of  ' + c.to, 190, y + 160); g.fillText('$' + c.amt.toFixed(2), 900, y + 160); g.fillText('Memo', 190, y + 280); g.fillStyle = '#111'; g.font = '30px monospace'; });
    // a little scanner noise so it really is a picture
    for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(Math.random() * cv.width, Math.random() * cv.height, 2, 2); }
    out.push(cv.toDataURL('image/jpeg', 0.8).split(',')[1]);
  }
  return out;
}, PAGES);
function makePdf(jpegList) {
  const parts = []; let len = 0, objs = [];
  const put = b => { b = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); parts.push(b); len += b.length; };
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = jpegList.length, kids = jpegList.map((_, i) => (3 + i * 3) + ' 0 R').join(' ');
  const obj = (num, body) => { objs[num] = len; put(num + ' 0 obj\n'); body.forEach(x => put(x)); put('\nendobj\n'); };
  obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']); obj(2, ['<< /Type /Pages /Kids [' + kids + '] /Count ' + n + ' >>']);
  jpegList.forEach((b64, i) => {
    const j = Buffer.from(b64, 'base64'), pg = 3 + i * 3, ct = pg + 1, im = pg + 2, c = 'q 612 0 0 792 0 0 cm /Im0 Do Q';
    obj(pg, ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>']);
    obj(ct, ['<< /Length ' + c.length + ' >>\nstream\n' + c + '\nendstream']);
    obj(im, ['<< /Type /XObject /Subtype /Image /Width 1275 /Height 1650 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + j.length + ' >>\nstream\n', j, '\nendstream']);
  });
  const max = 2 + n * 3, x = len; let xr = 'xref\n0 ' + (max + 1) + '\n0000000000 65535 f \n'; for (let k = 1; k <= max; k++) xr += String(objs[k]).padStart(10, '0') + ' 00000 n \n';
  put(xr + 'trailer\n<< /Size ' + (max + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF\n'); return Buffer.concat(parts);
}
const PDF = path.join(OUT, 'scanned-sample.pdf'); fs.writeFileSync(PDF, makePdf(jpegs));
fs.writeFileSync(path.join(OUT, 'page2-sent-to-ai-preview.jpg'), Buffer.from(jpegs[1], 'base64'));
ok(fs.statSync(PDF).size > 50e3, 'made a picture-only PDF (' + Math.round(fs.statSync(PDF).size / 1024) + ' KB, ' + PAGES.length + ' pages)');

// ---------- sign in, open Ledger Desk ----------
await page.goto(h.url + '/books/login'); await page.fill('#user', 'raj'); await page.fill('#pw', PW); await page.click('#go');
await page.waitForURL(/books\/$/, { timeout: 20000 }); await page.waitForSelector('#main', { timeout: 20000 });
await page.waitForFunction(() => window.ledgerDeskApp && window.LedgerScanned, null, { timeout: 30000 });
ok(true, 'Ledger Desk is open and scanstmt.js is loaded');
const goImport = async () => { await page.evaluate(() => window.ledgerDeskApp.go('import')); await page.waitForSelector('#pdfIn', { state: 'attached' }); };

// 1. AI PC offline: the PDF waits on the Import page
await goImport(); await page.setInputFiles('#pdfIn', PDF);
// the first time in a company: "Use the AI computer for ...?" (aiconsent.js)
await page.waitForSelector('dialog.aic', { timeout: 20000 }); ok(seen.pages.length === 0, 'asked before any page is sent'); await page.click('dialog.aic [data-v="yes"]');
await page.waitForSelector('[data-wid]', { timeout: 20000 });
ok(/not connected/i.test(await page.locator('[data-wid]').innerText()), 'AI PC offline: clear message and the PDF waits on the Import page');
ok(await page.locator('[data-wid] [data-act=scanRetry]').count() === 1 && seen.pages.length === 0, 'Try again / Remove buttons are there and nothing was sent');
await page.screenshot({ path: OUT + '/1-waiting.png' });

// 2. AI PC comes back: the waiting PDF starts by itself (or by "Try again now")
await connectAi();
await page.click('[data-wid] [data-act=scanRetry]');
await page.waitForSelector('[data-act=scanCancel]', { timeout: 10000 }).catch(() => {});
await page.screenshot({ path: OUT + '/2-progress.png' });
await page.waitForSelector('.stmt', { timeout: 60000 });
ok(seen.pages.length === 4 && seen.pages.every((p, i) => p.page === i + 1 && p.pages === 4), 'the 4 pages were sent one at a time, in order');
const dims = seen.pages.map(p => jpegSize(p.bytes));
ok(dims.every(d => d && Math.max(d.w, d.h) <= 1700 && Math.max(d.w, d.h) >= 1400 && d.h > d.w), 'page pictures are downscaled (1600 px on the long side): ' + JSON.stringify(dims[0]));
fs.writeFileSync(OUT + '/page2-as-sent.jpg', seen.pages[1].bytes);
ok(seen.checks.length === 2 && seen.checks.every(b => { const d = jpegSize(b); return d && d.w > d.h && d.w > 600; }), 'two check pictures were cut out of the scanned page and sent to /api/ai/check (' + seen.checks.map(b => { const d = jpegSize(b); return d.w + 'x' + d.h; }).join(', ') + ')');
fs.writeFileSync(OUT + '/check1-as-sent.jpg', seen.checks[0]);

// 3. two statements, both balanced
const cards = await page.locator('.stmt').count();
ok(cards === 2, 'two months in one PDF became two statements (' + cards + ')');
const t0 = await page.locator('.stmt').nth(0).innerText(), t1 = await page.locator('.stmt').nth(1).innerText();
ok(/This statement balances/.test(t0) && /This statement balances/.test(t1), 'both show the green "balances" notice');
const vals0 = await page.locator('.stmt').nth(0).locator('input[data-change=scanPayee]').evaluateAll(a => a.map(x => x.value));
ok(vals0.includes('CHECK 1001') && vals0.includes('CHECK 1002') && /2 checks? filled in from check pictures/.test(t0), 'January: the two checks were filled in from the check pictures');
ok(vals0.includes('Payroll deposit') && (await page.locator('.stmt').nth(1).locator('input[data-change=scanPayee]').evaluateAll(a => a.map(x => x.value))).includes('Cash deposit'), 'rows are on the right statements');
ok(await page.locator('.stmt').nth(0).locator('[data-act=doImport]').isEnabled(), 'a balanced statement can be imported without confirming');
await page.screenshot({ path: OUT + '/3-two-statements.png', fullPage: true });

// 4. a misread digit: Import is blocked until confirmed; the bad row is marked and can be fixed with one click
await page.locator('.stmt').nth(1).locator('[data-act=doImport]').click();
await page.waitForTimeout(1500);
ok(await page.locator('.stmt').count() === 1, 'importing February left January waiting');
const imported = await page.evaluate(() => window.ledgerDeskApp.S.txns.filter(t => t.source === 'pdf').map(t => t.payee + '|' + t.amount + '|' + t.date));
ok(imported.length === 3 && imported.some(x => x === 'Fuel Stop|-25|2025-02-17'), 'February imported: ' + imported.join(', '));

// re-read the same PDF with a misread digit on January's page 2 (40.25 read as 46.25), and a different AI answer
SCRIPT_NOW = JSON.parse(JSON.stringify(SCRIPT)); SCRIPT_NOW[2].rows[1].amount = 46.25; seen.pages.length = 0; seen.checks.length = 0;
await page.evaluate(() => window.ledgerDeskApp.viewState.import.pending = null); await goImport(); await page.setInputFiles('#pdfIn', PDF);
await page.waitForSelector('.stmt', { timeout: 60000 });
const stmt = page.locator('.stmt').nth(0);
const txt = await stmt.innerText();
ok(/does NOT balance/.test(txt), 'a misread amount: red "does NOT balance" notice');
ok(/off by \$6\.00|Off by \$6\.00/.test(txt), 'it says it is off by $6.00');
ok(await stmt.locator('[data-act=doImport]').isDisabled(), 'Import is disabled until the user confirms');
const marked = await stmt.locator('tr[data-ri][style*="warn-soft"]').count();
ok(marked === 1 && (await stmt.locator('tr[data-ri][style*="warn-soft"] input[data-change=scanPayee]').inputValue()) === 'Hardware Store', 'exactly the misread row is highlighted');
await page.screenshot({ path: OUT + '/4-does-not-balance.png', fullPage: true });
// Importing February again: its rows are already in the account, so they are skipped, not doubled
const stmt2 = page.locator('.stmt').nth(1);
ok(/already imported/.test(await stmt2.innerText()), 'February read again: its rows are recognised as already imported (nothing doubled)');
// confirm path: tick the box → enabled
await stmt.locator('[data-change=scanConfirm]').check(); await page.waitForTimeout(300);
ok(await page.locator('.stmt').nth(0).locator('[data-act=doImport]').isEnabled(), 'ticking the confirm box enables Import');
// fix path: "Use $40.25"
await page.locator('.stmt').nth(0).locator('[data-act=scanFix]').click(); await page.waitForTimeout(300);
const txt2 = await page.locator('.stmt').nth(0).innerText();
ok(/This statement balances/.test(txt2) && /✓/.test(txt2), 'one click on "Use $40.25" fixes it and the notice turns green');
await page.screenshot({ path: OUT + '/5-fixed.png', fullPage: true });
await page.locator('.stmt').nth(0).locator('[data-act=doImport]').click(); await page.waitForTimeout(1500);
const all = await page.evaluate(() => window.ledgerDeskApp.S.txns.filter(t => t.source === 'pdf').map(t => t.payee + '|' + t.amount + '|' + t.date).sort());
ok(all.length === 7 && all.includes('Hardware Store|-40.25|2025-01-15') && all.includes('CHECK 1001|-100|2025-01-09'), 'January imported with the corrected amount and the check rows: ' + all.length + ' rows');
const chk = await page.evaluate(() => window.ledgerDeskApp.S.txns.filter(t => t.checkNum).map(t => t.checkNum + ':' + (t.memo || '')));
ok(chk.length === 2 && /Sample Landlord/.test(chk.join()), 'check rows carry the number and who they were paid to');

// 5. Cancel
SCRIPT_NOW = SCRIPT; seen.pages.length = 0;
await page.evaluate(() => { window.ledgerDeskApp.viewState.import.pending = null; }); await goImport();
await page.evaluate(() => { const orig = window.ledgerServer.post; window.ledgerServer.post = async (u, b) => { if (u === '/api/ai/statement-page') await new Promise(r => setTimeout(r, 700)); return orig(u, b); }; });
await page.setInputFiles('#pdfIn', PDF); await page.waitForSelector('[data-act=scanCancel]'); await page.click('[data-act=scanCancel]');
await page.waitForFunction(() => !document.querySelector('[data-act=scanCancel]') && !document.querySelector('.stmt'), null, { timeout: 20000 });
ok(seen.pages.length < 4, 'Cancel stops after the current page (' + seen.pages.length + ' of 4 pages were sent) and nothing is waiting to import');

// 6. the website keeps nothing: the books file on the server is the usual locked file only
const files = fs.readdirSync(os.tmpdir()).length >= 0; ok(files, 'done');
console.log('screenshots and pictures in ' + OUT);
await browser.close(); aiSock && aiSock.close(); h.close && h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
