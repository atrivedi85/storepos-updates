// End-to-end test of the company button and "Scan a bill or receipt", with a FAKE AI PC (made-up companies and receipts; no Ollama needed).
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/scan-e2e.mjs [screenshot-folder]
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright'); const WebSocket = require('ws');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || '';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-e2e-'));
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery';
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('PASS ' + m); };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), user = { username: 'tester@example.com', email: 'tester@example.com', name: 'Test Bookkeeper', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(user, await V.authFor('tester@example.com', PW)); ledger.setRec(user, await V.recAuthFor('tester@example.com', nv.recovery)); ledger.saveUser(user); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = ledger.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); ledger.setCfg(C); }

const seen = [];                 // what the fake AI PC received
let answer = null;               // what it says next
const ai = () => new Promise(res => {
  const ws = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
  ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(() => res(ws), 200); });
  ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.t !== 'job') return; seen.push(m); ws.send(JSON.stringify({ t: 'done', id: m.id, result: answer })); });
});

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, colorScheme: 'dark' });
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
let socket = null;
const shot = async name => { if (OUT) { await page.evaluate(() => { document.getElementById('toast').hidden = true; }); await page.screenshot({ path: path.join(OUT, name + '.png') }); } };
const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const ready = async () => { await page.locator('#coSwitch').waitFor(); await page.waitForFunction(() => window.ledgerDeskApp && window.ledgerDeskApp.views.scan); };
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth);
const tall = async selector => (await page.locator(selector).first().boundingBox()).height >= 43.5;

try {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill('tester@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready();

  // ---------- made-up companies ----------
  const NAMES = ['Sample Motel LLC', 'Sample Lakeside Family Restaurant and Catering Services of North County LLC', 'Sample Car Wash LLC', 'Sample Laundry Inc', 'Sample Rentals LLC', 'Sample Farm Supply LLC', 'Sample Holdings LLC'];
  await page.evaluate(async names => {
    const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
    const blank = JSON.stringify(L.S);
    L.S.company = 'Sample Bakery LLC';
    const date = new Date(); const day = n => new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() - n)).toISOString().slice(0, 10);
    L.S.accounts.push({ id: 'card1', name: 'Sample Visa 1234', type: 'liability', detail: 'credit', sys: '' });
    L.S.accounts.push({ id: 'flour', name: 'Baking Supplies', type: 'expense', detail: 'other', sys: '' });
    L.S.rules.push({ id: 'r1', match: 'sample flour', sign: 'out', categoryId: 'flour' });
    L.S.txns.push({ id: 'o1', date: day(40), payee: 'Opening balance', amount: 5000, accountId: id('Business Checking'), categoryId: id('Opening Balance Equity'), source: 'opening' });
    L.S.txns.push({ id: 'p1', date: day(12), payee: 'Paper Depot #221', amount: -18.4, accountId: id('Business Checking'), categoryId: id('Office Supplies'), source: 'qbo' });
    L.S.txns.push({ id: 'g1', date: day(1), payee: 'CITY GAS SERVICE 0042', amount: -96.1, accountId: id('Business Checking'), categoryId: id('Uncategorized Expense'), source: 'qbo' });
    L.save(); await window.ledgerServer.flushed();
    for (const name of names) { const d = JSON.parse(blank); d.company = name; window.ledgerFile.companies.create(name, JSON.stringify(d)); }
    for (let i = 0; i < 100 && (await window.ledgerServer.api('/api/companies')).list.length < names.length + 1; i++) await new Promise(r => setTimeout(r, 100));
  }, NAMES);
  await page.reload(); await ready();

  // ---------- A. the company button ----------
  await page.locator('#mobileNav').getByRole('button', { name: 'Dashboard' }).tap();
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  ok((await page.locator('#coName').innerText()) === 'Sample Bakery LLC' && await page.locator('#coSwitch').isVisible(), 'the current company shows at the top of the Dashboard');
  ok(await noSideways() && await tall('#coSwitch') && await tall('#workspaceSearch'), 'phone header: no sideways scroll, buttons 44px or more');
  await shot('ledger-1-dashboard');
  await page.locator('#coSwitch').tap();                                   // tap 1
  ok(await page.locator('#coSheet .co-row[data-co]').count() === 8 && await page.locator('#coFind').isVisible() && await page.locator('#coAdd').isVisible(), 'one tap lists all 8 companies, with search and + Add a company');
  ok((await page.locator('#coSheet .co-row.on').innerText()).includes('Sample Bakery LLC'), 'the current company is ticked');
  await shot('ledger-2-company-list');
  await page.locator('#coFind').fill('motel');
  ok(await page.locator('#coSheet .co-row[data-co]').count() === 1, 'search narrows the list');
  await page.locator('#coFind').fill('');
  await Promise.all([page.waitForEvent('load'), page.locator('#coSheet .co-row', { hasText: 'Sample Motel LLC' }).tap()]);   // tap 2
  await ready(); await page.waitForFunction(() => window.ledgerDeskApp.S.company === 'Sample Motel LLC' && window.ledgerDeskApp.view === 'dashboard');
  ok((await page.locator('#coName').innerText()) === 'Sample Motel LLC', 'the second tap switches, and the Dashboard is still the screen');
  await page.reload(); await ready();
  ok((await page.locator('#coName').innerText()) === 'Sample Motel LLC', 'this device remembers the last company');
  await page.evaluate(async () => { const c = window.ledgerServer.companies().find(x => x.name.startsWith('Sample Car')); await window.ledgerServer.post('/api/companies/current', { file: c.file }); });
  await page.reload(); await ready();
  ok((await page.locator('#coName').innerText()) === 'Sample Motel LLC', 'a change on another device does not move this one');
  await page.locator('#coSwitch').tap();
  await Promise.all([page.waitForEvent('load'), page.locator('#coSheet .co-row', { hasText: 'Lakeside' }).tap()]); await ready();
  const long = await page.locator('#coName').evaluate(e => ({ lines: Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)) }));
  ok(long.lines === 2 && await noSideways(), 'a long name wraps to two lines');
  await page.locator('#navToggle').tap();
  await Promise.all([page.waitForEvent('load'), page.locator('#coSel').selectOption({ label: 'Sample Bakery LLC' })]); await ready();
  ok((await page.locator('#coName').innerText()) === 'Sample Bakery LLC', 'the drop-down in the side menu still works');

  // ---------- a made-up receipt ----------
  const picture = await page.evaluate(() => {
    const cv = document.createElement('canvas'); cv.width = 900; cv.height = 1300; const g = cv.getContext('2d');
    g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, 900, 1300); g.fillStyle = '#1c1c1c'; g.textAlign = 'center';
    g.font = 'bold 56px monospace'; g.fillText('SAMPLE FLOUR CO', 450, 110); g.font = '30px monospace'; g.fillText('100 Example Street - Anytown', 450, 165); g.fillText('(made-up receipt)', 450, 205);
    g.textAlign = 'left'; g.font = '34px monospace';
    [['Receipt', 'R-10482'], ['', ''], ['Bread flour 50 lb x4', '96.00'], ['Cane sugar 25 lb x2', '37.50'], ['Yeast 1 lb x3', '14.25'], ['', ''], ['SUBTOTAL', '147.75'], ['TAX', '10.34'], ['TOTAL', '158.09']].forEach((r, i) => { g.textAlign = 'left'; g.fillText(r[0], 80, 310 + i * 66); g.textAlign = 'right'; g.fillText(r[1], 820, 310 + i * 66); });
    g.textAlign = 'center'; g.fillText('THANK YOU', 450, 1060);
    return cv.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  const receipt = path.join(TMP, 'receipt.jpg'); fs.writeFileSync(receipt, Buffer.from(picture, 'base64'));
  const today = await page.evaluate(() => window.ledgerDeskApp.today());
  const doc = (more = {}) => Object.assign({ kind: 'receipt', vendor: 'Sample Flour Co', date: today, total: 158.09, tax: 10.34, number: 'R-10482', memo: '', payer: '',
    items: [{ description: 'Bread flour', amount: 96 }, { description: 'Cane sugar', amount: 37.5 }, { description: 'Yeast', amount: 14.25 }], category: 'Office Supplies' }, more);
  const openScan = async () => { await page.locator('#navAdd').tap(); await page.locator('#phSheet [data-add="scan"]').tap(); };
  let allowed = false;
  const scan = async () => {
    await openScan();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Take a photo' }).tap()]);
    await chooser.setFiles(receipt);
    await page.getByRole('button', { name: 'Read it' }).tap();
    // the first time in a company: "Use the AI computer for ...?" (aiconsent.js)
    if (!allowed) { await page.locator('dialog.aic').waitFor(); ok(seen.length === 0, 'asked before anything is sent to the AI computer'); await shot('ledger-consent'); await page.locator('dialog.aic [data-v="yes"]').tap(); allowed = true; }
    await page.getByRole('heading', { name: 'Check and save' }).waitFor();
  };
  const form = k => page.locator('[data-scan="' + k + '"]');

  // ---------- B. AI PC off ----------
  await page.locator('#mobileNav').getByRole('button', { name: 'Dashboard' }).tap();
  ok(await page.locator('#main .ph-quick', { hasText: 'Scan receipt' }).isVisible() && await tall('#main .ph-quick') && await tall('#navAdd'), 'a Scan button is on the Dashboard and behind + in the bottom bar');
  await openScan();
  ok(await page.locator('#scanCamera').getAttribute('capture') === 'environment' && (await page.locator('#scanFile').getAttribute('accept')).includes('pdf'), 'camera and photo/PDF pickers are there');
  await shot('ledger-3-scan-button');
  const before = (await books()).txns.length;
  await scan();
  ok((await page.locator('.scan-note').innerText()).includes('AI computer is not connected') && await page.locator('.scan-thumb img').count() === 1, 'AI PC off: a plain message, the photo kept, fields to type');
  ok(await noSideways(), 'review card has no sideways scroll');
  await shot('ledger-4-ai-pc-offline');
  await form('vendor').fill('Paper Depot'); await form('vendor').blur();
  ok(await form('category').evaluate(s => s.options[s.selectedIndex].text) === 'Office Supplies' && (await page.locator('.scan-how').innerText()).includes('before'), 'typed by hand: the category comes from last time');
  await page.getByRole('button', { name: 'Throw this one away' }).tap();

  // ---------- read by the AI, saved as an expense ----------
  socket = await ai();
  answer = doc();
  await scan();
  const sent = seen.at(-1);
  ok(sent.path === '/api/ai/document' && Object.keys(sent.body).sort().join() === 'categories,image' && sent.body.image.startsWith('data:image/jpeg;base64,'), 'only the picture and the category names go to the AI PC');
  ok(await form('vendor').inputValue() === 'Sample Flour Co' && await form('total').inputValue() === '158.09' && await form('number').inputValue() === 'R-10482' && await form('date').inputValue() === today, 'the review card is filled from the AI answer');
  ok(await form('category').inputValue() === 'flour' && (await page.locator('.scan-how').innerText()).includes('Bank Rule'), 'a matching Bank Rule wins over the AI’s guess, and says so');
  ok((await books()).txns.length === before, 'nothing is in the books before the tap');
  await page.getByRole('button', { name: 'Save expense' }).tap();
  ok((await page.locator('#main [role="alert"]').innerText()).includes('paid from') && (await books()).txns.length === before, 'it asks what it was paid from before saving');
  await form('from').selectOption('card1');
  await page.evaluate(() => document.getElementById('main').scrollTo(0, 0));
  await shot('ledger-5-review');
  if (OUT) { await page.setViewportSize({ width: 390, height: 1500 }); await shot('ledger-5b-review-whole'); await page.setViewportSize({ width: 390, height: 844 }); }
  await page.getByRole('button', { name: 'Save expense' }).tap();
  await page.getByText('The photo is kept with it').waitFor();
  await shot('ledger-6-saved');
  let now = await books(); let t = now.txns.at(-1);
  ok(now.txns.length === before + 1 && t.payee === 'Sample Flour Co' && t.amount === -158.09 && t.accountId === 'card1' && t.categoryId === 'flour' && t.att.length === 1 && t.doc.number === 'R-10482', 'Save makes one expense, right category and account, with the photo');
  const stored = ledger.rows("SELECT name, data FROM blobs WHERE substr(name,1,4)='att:'");
  ok(stored.length === 1 && !stored[0].data.includes('/9j/') && !stored[0].data.includes(t.att[0].key), 'the server has only the locked photo, not the key');
  await page.evaluate(() => window.ledgerPhotos.view(window.ledgerDeskApp.S.txns.at(-1).att));
  await page.locator('#modalCard img.scan-full').waitFor();
  ok((await page.locator('#modalCard img').getAttribute('src')).startsWith('data:image/jpeg;base64,/9j/'), 'the photo opens again');
  await page.locator('#phClose').tap();

  // ---------- the same receipt again ----------
  const [again] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Scan another' }).tap()]);
  await again.setFiles(receipt);
  await page.getByRole('button', { name: 'Read it' }).tap(); await page.getByRole('heading', { name: 'Check and save' }).waitFor();
  ok(await form('from').inputValue() === 'card1', 'Scan another remembers what was paid from');
  await page.getByRole('button', { name: 'Save expense' }).tap();
  ok((await page.locator('#scanDup').innerText()).includes('Same supplier and number') && (await books()).txns.length === before + 1, 'the same receipt gets a warning and is not saved');
  await page.locator('#scanDup').scrollIntoViewIfNeeded();
  await shot('ledger-7-duplicate');
  await page.getByRole('button', { name: 'Save anyway' }).tap(); await page.getByText('The photo is kept with it').waitFor();
  ok((await books()).txns.length === before + 2, '"Save anyway" saves it');

  // ---------- not paid yet: a bill ----------
  answer = doc({ kind: 'invoice', vendor: 'Sample Linen Service', number: 'INV-7', total: 62, tax: 0, items: [], category: 'Repairs & Maintenance', dueDate: today });
  await page.getByRole('button', { name: 'Done' }).tap(); await scan();
  ok((await page.locator('#flag-category').innerText()).includes('AI’s guess'), 'a category that is only a guess is marked "Check this"');
  await form('from').selectOption('__bill');
  ok(await form('due').inputValue() === today, 'the due date is filled in when the AI PC reads one');
  await page.getByRole('button', { name: 'Save bill' }).tap(); await page.getByText('The photo is kept with it').waitFor();
  now = await books(); const bill = now.business.documents.at(-1);
  ok(now.txns.length === before + 2 && bill.kind === 'bill' && bill.state === 'issued' && bill.lines[0].total === 6200 && bill.reference === 'INV-7' && bill.att.length === 1 && now.accounts.find(a => a.id === bill.categoryId).name === 'Repairs & Maintenance' && bill.contact.name === 'Sample Linen Service', 'Save makes a bill with supplier, category and photo, and no expense yet');
  await page.getByRole('button', { name: 'See the bill' }).tap();
  ok((await page.locator('#main').innerText()).includes('Category: Repairs & Maintenance') && await page.getByRole('button', { name: /See the photo/ }).isVisible(), 'the bill shows its category and photo');

  // ---------- already there from the bank ----------
  answer = doc({ vendor: 'City Gas Service', number: '', total: 96.1, tax: 0, items: [], category: 'Utilities' });
  const count = (await books()).txns.length;
  await openScan(); { const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Take a photo' }).tap()]); await c.setFiles(receipt); }
  await page.getByRole('button', { name: 'Read it' }).tap();   // Dec 29 2026: a sure match is filed by itself, no form
  await page.getByText('Matched to your bank charge').waitFor(); await page.getByText('The picture is attached').waitFor();
  ok(await page.locator('[data-rc-cat]').isVisible(), 'a category it is not sure of is asked right there');
  await page.getByRole('button', { name: /AI’s guess: Utilities/ }).tap(); await page.getByText('you picked it').waitFor();
  now = await books(); const gas = now.txns.find(x => x.id === 'g1');
  ok(now.txns.length === count && gas.att.length === 1 && now.accounts.find(a => a.id === gas.categoryId).name === 'Utilities', 'a charge already there from the bank gets the photo and category, not a second entry');

  // ---------- the bank file that comes later does not enter a scanned expense twice ----------
  const skipped = await page.evaluate(async () => {
    const L = window.ledgerDeskApp, t = L.S.txns.find(x => x.source === 'scan'), bank = L.S.accounts.find(a => a.id === t.accountId);
    const d = t.date.replace(/-/g, '');
    const qbo = `OFXHEADER:100\n<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>USD<CCACCTFROM><ACCTID>1234</CCACCTFROM><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>${d}<TRNAMT>-158.09<FITID>zz1<NAME>SAMPLEFLOUR 0042</STMTTRN></BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;
    bank.ofxId = '1234'; L.go('import'); await L.readFiles([new File([qbo], 'card.qbo')]);
    return document.querySelector('#main .stmt').innerText;
  });
  ok(skipped.includes('will be skipped'), 'importing the bank’s file skips the charge that was scanned');
  await page.evaluate(() => { window.ledgerDeskApp.viewState.import.pending = null; });

  // ---------- a PDF invoice ----------
  const maker = await context.newPage(); await maker.setContent('<h1>Sample Ice Co</h1><p>Invoice 55 - total $20.00</p>');
  const pdf = path.join(TMP, 'invoice.pdf'); await maker.pdf({ path: pdf }); await maker.close();
  answer = doc({ vendor: 'Sample Ice Co', total: 20, tax: 0, number: '55', items: [], category: '' });
  await openScan();
  await page.locator('#scanFile').setInputFiles(pdf);
  await page.getByRole('button', { name: 'Read it' }).tap(); await page.getByRole('heading', { name: 'Check and save' }).waitFor();
  ok(seen.at(-1).body.image.startsWith('data:image/jpeg') && (await page.locator('#flag-category').innerText()).includes('Pick a category'), 'a PDF is turned into a picture and read; no category is marked');
  await page.getByRole('button', { name: 'Throw this one away' }).tap();

  // ---------- deleting a company removes its photos; desktop ----------
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.locator('#nav [data-view="dashboard"]').click();
  ok(await page.locator('#coSwitch').isVisible() && !(await page.locator('#coSel').isVisible()) && await noSideways(), 'desktop: the company is picked in one place, the button at the top (owner, Dec 30)');
  await shot('ledger-8-desktop');
  await page.locator('#coSwitch').click(); await shot('ledger-9-desktop-list'); await page.keyboard.press('Escape');
  await page.evaluate(async () => { await window.ledgerServer.flushed(); const file = window.ledgerServer.current().file; const v = (await window.ledgerServer.api('/api/books/version?file=' + file)).version; await window.ledgerServer.post('/api/companies/delete', { file, version: v }); });
  ok(ledger.rows("SELECT name FROM blobs WHERE substr(name,1,4)='att:'").length === 0, 'deleting a company deletes its photos');
  ok(errors.length === 0, 'no errors on the page: ' + errors.join(' | '));
  console.log('\nALL ' + passed + ' CHECKS PASSED');
} catch (e) {
  console.log('FAIL', e.message, errors);
  if (OUT) await page.screenshot({ path: path.join(OUT, 'failure.png') });
  process.exitCode = 1;
} finally {
  socket?.close(); await browser.close(); await h.close?.();
  process.exit(process.exitCode || 0);
}
