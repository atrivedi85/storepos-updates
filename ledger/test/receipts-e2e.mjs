// End-to-end test of receipts that file themselves and "Snap receipt", with a FAKE AI PC (made-up companies and receipts; no Ollama needed).
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/receipts-e2e.mjs [screenshot-folder]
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
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'receipts-e2e-'));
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

  const day = n => page.evaluate(n => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - n)).toISOString().slice(0, 10); }, n);
  const doc = m => Object.assign({ kind: 'receipt', vendor: 'Sample Flour Co', date: '', total: 158.09, tax: 10.34, number: '', memo: '', items: [{ description: 'Bread flour 50 lb', amount: 96 }, { description: 'Yeast 1 lb', amount: 14.25 }], category: 'Office Supplies' }, m);
  await page.evaluate(async d => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id, u = id('Uncategorized Expense'); window.ledgerReceiptPoll = 50;
    L.S.txns.push({ id: 'b1', date: d[1], payee: 'POS SAMPLE FLOUR CO 8841', amount: -158.09, accountId: 'card1', categoryId: u, source: 'qbo' }, { id: 'w1', date: d[1], payee: 'TST* 00417 ANYTOWN', amount: -44.5, accountId: 'card1', categoryId: u, source: 'qbo' },
      { id: 'h1', date: d[3], payee: 'Paper Depot #221', amount: -12, accountId: id('Business Checking'), categoryId: id('Office Supplies'), source: 'qbo' });
    L.S.auto = { by: { [window.ledgerServer.me.username]: false } };
    L.save(); await window.ledgerServer.flushed(); await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: true }); }, [0, await day(1), 0, await day(20)]);
  const file = await page.evaluate(() => window.ledgerServer.current().file);
  await page.reload(); await ready(); socket = await ai();

  // ---------- snap without the password: another tab of the phone, where the books are locked ----------
  const phone = await context.newPage(); phone.on('pageerror', e => errors.push('snap: ' + e.message));
  const snap = async (co, again) => { if (!again) await phone.goto(h.url + '/books/snap'); await phone.locator('.cam, [data-a=cam]').first().waitFor(); await phone.setInputFiles('#cam', receipt); await phone.locator('#cos button', { hasText: co }).tap(); await phone.locator('.tick').waitFor(); };
  await page.goto('about:blank');   // the books are closed
  await phone.goto(h.url + '/books/'); await phone.locator('#ulPw').waitFor(); ok(await phone.getByRole('link', { name: /Snap a receipt/ }).isVisible(), 'the unlock screen offers Snap a receipt'); if (OUT) await phone.screenshot({ path: path.join(OUT, 'rc-0-unlock.png') });
  await phone.getByRole('link', { name: /Snap a receipt/ }).tap(); await phone.getByRole('button', { name: 'Take a picture' }).waitFor();
  await snap('Sample Bakery LLC'); ok((await phone.innerText('#snap')).includes('files itself'), 'picture, company, done: no password');
  for (let i = 0; i < 4; i++) await snap('Sample Bakery LLC');
  await snap('Sample Motel LLC');
  const rows = ledger.rows("SELECT data FROM blobs WHERE substr(name,1,5)='snap:'").map(x => x.data).join(''); ok(rows.length > 1000 && !rows.includes('/9j/') && !rows.includes('Bakery'), 'the server holds six locked photos it cannot read');
  await context.setOffline(true); await phone.setInputFiles('#cam', receipt); await phone.locator('#cos button', { hasText: 'Sample Motel' }).tap(); await phone.getByText('Kept on this phone').first().waitFor();
  const idb = await phone.evaluate(() => new Promise(r => { const q = indexedDB.open('ld-snap', 1); q.onsuccess = () => { const g = q.result.transaction('out').objectStore('out').getAll(); g.onsuccess = () => { q.result.close(); r(JSON.stringify(g.result)); }; }; })); ok(idb.length > 500 && !idb.includes('/9j/'), 'no connection: kept on the phone, locked');
  await context.setOffline(false); await phone.waitForFunction(() => !/not sent yet/.test(document.body.innerText)); ok(ledger.rows('SELECT 1 FROM ld_snaps').length === 7, 'sent by itself when the connection is back');

  // ---------- opening the books files them ----------
  const answers = [doc({ date: await day(1) }), doc({ vendor: 'Paper Depot', date: await day(0), total: 21.75, tax: 0, items: [] }), doc({ vendor: 'Sample Grill', date: await day(1), total: 44.5, tax: 0, items: [] }), doc({ vendor: 'Brand New Shop', date: await day(0), total: 9.99, tax: 0, items: [] }), doc({ date: await day(1) })];
  let k = 0; Object.defineProperty(globalThis, '__a', { get: () => answers[Math.min(k++, 4)] });
  socket.removeAllListeners('message'); socket.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.t !== 'job') return; seen.push(m); socket.send(JSON.stringify({ t: 'done', id: m.id, result: globalThis.__a })); });
  await page.evaluate(() => sessionStorage.clear()).catch(() => {}); await page.goto(h.url + '/books/'); await page.evaluate(() => sessionStorage.clear()); await page.reload(); await page.locator('#ulPw').fill(PW); await page.locator('#ulGo').click(); await ready();
  await page.waitForFunction(() => window.LedgerReceipts && window.LedgerReceipts.state.list.length && !window.LedgerReceipts.state.busy, null, { timeout: 60000 });
  if (process.env.DBG) console.log(await page.evaluate(() => JSON.stringify([window.LedgerReceipts.state, window.ledgerDeskApp.S.txns.filter(t => t.att), window.ledgerDeskApp.S.snapRead])).then(x => x.slice(0, 3500)), seen.length);
  let b = await books(); const by = id => b.txns.find(t => t.id === id), name = id => b.accounts.find(a => a.id === id).name;
  ok(by('b1').att.length === 1 && name(by('b1').categoryId) === 'Baking Supplies' && by('b1').doc.items.length === 2 && by('b1').why.includes('Bank Rule'), 'the bank charge has the picture, its lines and the category');
  const paper = b.txns.find(t => t.source === 'scan'); ok(paper && paper.payee === 'Paper Depot' && paper.amount === -21.75 && name(paper.accountId) === 'Business Checking' && name(paper.categoryId) === 'Office Supplies' && paper.att.length === 1, 'not at the bank yet, a vendor known before: saved as an expense, same account and category');
  ok(b.txns.filter(t => t.source === 'scan').length === 1 && !by('w1').att, 'the three it is not sure of are not in the books');
  const st = await page.evaluate(() => window.LedgerReceipts.state.list.map(x => [x.file === window.ledgerServer.current().file, x.plan && x.plan.why, x.plan && !!x.plan.wait]));
  ok(st.filter(x => x[0]).length === 3 && st.some(x => /Is it this charge/.test(x[1])) && st.some(x => x[2] && /not here yet/.test(x[1])) && st.some(x => /already in your books/.test(x[1])), 'asked: another name at the bank, not at the bank yet, the same receipt twice');
  ok(ledger.rows('SELECT file FROM ld_snaps').length === 5, 'the filed ones are gone from the waiting list');
  await page.waitForTimeout(400); const bar = await page.innerText('#rcBar'); ok(/2 receipts filed/.test(bar) && /2 receipts need you/.test(bar) && /1 receipt waiting/.test(bar), 'the bar says it: ' + bar.replace(/\s+/g, ' ')); ok(await noSideways(), 'no sideways scroll'); await shot('rc-1-opened');
  await page.locator('#rcBar').getByRole('button', { name: 'Look' }).tap(); await page.getByText('Is it this charge?').waitFor(); await shot('rc-2-ask');
  await page.getByRole('button', { name: 'Add the photo to this one' }).tap(); await page.getByText('The photo is kept with it').waitFor(); b = await books(); ok(by('w1').att.length === 1 && by('w1').snap, 'one tap puts it on the charge');
  await page.waitForFunction(async () => (await window.ledgerServer.api('/api/snap/list')).list.length === 4); ok(true, 'and it leaves the waiting list');

  // the bank charge comes in later: the waiting one joins it by itself
  await page.evaluate(async d => { const L = window.ledgerDeskApp; L.go('dashboard'); L.S.txns.push({ id: 'late', date: d, payee: 'BRAND NEW SHOP 77', amount: -9.99, accountId: 'card1', categoryId: L.S.accounts.find(a => a.name === 'Uncategorized Expense').id, source: 'qbo' }); L.save(); }, await day(0));
  await page.waitForFunction(() => { const t = window.ledgerDeskApp.S.txns.find(x => x.id === 'late'); return t.att && t.att.length; }, null, { timeout: 20000 }); ok(true, 'a receipt that waited joins the charge when the bank has it');

  // ---------- finding it again ----------
  await page.locator('#mobileNav').getByRole('button', { name: 'Transactions' }).tap(); await page.locator('#fQ').fill('yeast'); await page.waitForTimeout(600);
  ok((await page.innerText('#main')).includes('On the receipt: Yeast 1 lb') && await page.locator('img.rc-th.on').count() > 0, 'Search finds words on the receipt; the small picture shows'); await shot('rc-3-search');
  await page.locator('#fQ').fill(''); await page.waitForTimeout(500); await page.locator('[data-f=without]').tap(); ok(await page.locator('img.rc-th').count() === 0 && await page.locator('.ph-txn').count() > 0, 'No receipt shows spending without one'); await page.locator('[data-f=with]').tap(); ok(await page.locator('.ph-txn').count() === await page.locator('img.rc-th').count(), 'With receipt shows only those'); await page.locator('[data-f=all]').tap();
  await page.evaluate(() => window.ledgerDeskApp.txnModal(window.ledgerDeskApp.S.txns.find(t => t.id === 'b1'))); await page.locator('.rc-big img').waitFor(); await shot('rc-4-edit'); await page.locator('#mCancel').tap();
  await page.evaluate(() => window.ledgerDeskApp.txnModal(window.ledgerDeskApp.S.txns.find(t => t.id === 'p1'))); await page.setInputFiles('#rcAdd', receipt); await page.waitForFunction(() => { const t = window.ledgerDeskApp.S.txns.find(x => x.id === 'p1'); return t.att && t.att.length === 1 && t.doc; }); b = await books(); ok(by('p1').payee === 'Paper Depot #221' && by('p1').amount === -18.4, 'Add a receipt to an older transaction: attached and searchable, nothing else changed');

  // ---------- scan with the books open, then Undo ----------
  await page.evaluate(d => { const L = window.ledgerDeskApp; L.S.txns.push({ id: 'u1', date: d, payee: 'SAMPLE FLOUR CO 8841', amount: -77, accountId: 'card1', categoryId: L.S.accounts.find(a => a.name === 'Uncategorized Expense').id, source: 'qbo' }); L.save(); }, await day(0)); answers[4] = doc({ date: await day(0), total: 77, number: 'Z1' });
  await page.locator('#navAdd').tap(); await page.locator('#phSheet [data-add="scan"]').tap(); await shot('rc-5-scan-page'); await page.setInputFiles('#scanFile', receipt); await page.getByRole('button', { name: 'Read it' }).tap(); await page.getByText('The picture is attached').waitFor(); await shot('rc-6-done');
  b = await books(); ok(by('u1').att.length === 1 && name(by('u1').categoryId) === 'Baking Supplies', 'scan page: sure of it, filed with no form');
  await page.getByRole('button', { name: 'Undo' }).tap(); b = await books(); ok(!by('u1').att && !by('u1').doc && name(by('u1').categoryId) === 'Uncategorized Expense' && b.photoTrash.length >= 1, 'Undo puts everything back');

  // ---------- privacy ----------
  const other = await page.evaluate(async () => { const s = window.ledgerServer, l = (await s.api('/api/snap/list')).list; return l.length; }); ok(other >= 2, 'the ones for the other company still wait');
  const anon = await fetch(h.url + '/api/snap/list'); ok(anon.status === 401, 'signed out: nothing');
  await page.setViewportSize({ width: 1280, height: 860 }); await page.evaluate(() => { window.ledgerScanGo && window.ledgerScanGo(); window.ledgerDeskApp.go('register'); }); await page.waitForTimeout(900); await shot('rc-7-desktop');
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
