// Browser check: government payees as banks write them ("INDORITS DOR ITS PAYMENTS CCD"), filing them by what was done before, and
// "what is <payee>" in the chat, with the REAL website routes and Mac program against a pretend search site and model. No internet, no AI.
// All companies, people, payees and numbers are made up.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/payee-tax-e2e.mjs [screenshot-folder]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
import { startPayeeMac } from '../../cloud/test/payee-fake.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Zed Sampleperson', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(u, await V.authFor(u.username, PW)); ledger.setRec(u, await V.recAuthFor(u.username, nv.recovery)); ledger.saveUser(u); }
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, colorScheme: 'dark' });
const page = await context.newPage();
const errors = [], posts = []; page.on('pageerror', e => errors.push(e.message));
page.on('request', r => { const u = new URL(r.url()); if (r.method() === 'POST' && u.pathname === '/api/ai/lookup-payees') posts.push(JSON.parse(r.postData())); });
const ready = () => page.waitForFunction(() => window.ledgerDesk && window.ledgerDesk.ready && window.LedgerPayeeAbout && window.LedgerAutoBooks, null, { timeout: 30000 });
const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const cats = (S, start_) => S.txns.filter(t => t.payee.startsWith(start_) && t.id.startsWith('new')).map(t => S.accounts.find(a => a.id === t.categoryId).name);
const shot = async file => { if (!OUT) return; await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await page.waitForTimeout(350); await page.screenshot({ path: path.join(OUT, file) }); };
const db = () => page.locator('#db');
let mac;

try {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill('pat@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready();
  const key = await page.evaluate(async () => (await window.ledgerServer.post('/api/studio/key', {})).key);
  mac = await startPayeeMac(h, key, { fallback: null, answers: { 'ALLBRIDGE': { category: 'Utilities', what: 'Makes hotel phone systems.', confidence: 'high' } } });
  await page.evaluate(async () => {
    await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: true, lookup: true });
    const L = window.ledgerDeskApp, S = L.S;
    S.company = 'Sample Inn LLC';
    S.accounts.push({ id: 'stax', name: 'Sales Tax Paid', type: 'expense', sys: '' }, { id: 'ptax', name: 'Payroll Taxes', type: 'expense', sys: '' });
    const id = n => S.accounts.find(a => a.name === n).id, bank = id('Business Checking');
    let n = 0;
    const add = (tag, date, payee, amount, cat) => S.txns.push({ id: tag + (n++), date, payee, amount, accountId: bank, categoryId: cat, source: 'qbo' });
    add('o', '2024-01-01', 'Opening balance', 90000, id('Opening Balance Equity')); S.txns[S.txns.length - 1].source = 'opening';
    const month = i => '2025-' + String(1 + (i % 12)).padStart(2, '0');
    // Indiana: 16 times under Sales Tax Paid, twice under Payroll Taxes, the numbers behind the name different every time
    for (let i = 0; i < 16; i++) add('h', month(i) + '-20', 'INDORITS DOR ITS PAYMENTS CCD ' + (1000000 + i * 7919), -(900 + i), 'stax');
    for (let i = 0; i < 2; i++) add('h', month(i) + '-22', 'INDORITS DOR ITS PAYMENTS CCD ' + (2000000 + i * 7919), -(400 + i), 'ptax');
    // Tennessee: two different usual amounts every month, always Sales Tax Paid
    for (let i = 0; i < 6; i++) { add('h', month(i) + '-19', 'TN STATE REVENUE TN TAP ' + (3000000 + i * 7919), -310, 'stax'); add('h', month(i) + '-19', 'TN STATE REVENUE TN TAP ' + (4000000 + i * 7919), -2450, 'stax'); }
    for (let i = 0; i < 4; i++) add('h', month(i) + '-03', 'ALLBRIDGE', -55, id('Utilities'));
    const un = id('Uncategorized Expense');
    add('new', '2026-12-19', 'TN STATE REVENUE TN TAP 5550001', -310, un);
    add('new', '2026-12-19', 'TN STATE REVENUE TN TAP 5550002', -2450, un);
    add('new', '2026-12-20', 'INDORITS DOR ITS PAYMENTS CCD 6660001', -1234.56, un);
    add('new', '2026-12-21', 'TN STATE UNIVERSITY', -75, un);
    add('new', '2026-12-18', 'QUIET RIVER TOOLS', -20, un);
    add('new', '2026-12-18', 'ZELLE TO ROWAN FAKEMAN', -25, un);
    S.tax = { form: '', map: {}, state: 'IN' }; S.aiLog = [];
    S.auto = { by: { 'pat@example.com': true } };
    L.save(); await window.ledgerServer.flushed();
  });
  await page.reload(); await ready();

  // ---------- filed by itself from the past ----------
  await page.waitForFunction(() => !window.LedgerAutoBooks.running && window.ledgerDeskApp.S.auto.last && window.ledgerDeskApp.S.auto.last.filed.length >= 2, null, { timeout: 60000 });
  let S = await books();
  ok(cats(S, 'TN STATE REVENUE').join() === 'Sales Tax Paid,Sales Tax Paid', 'paid the same way before: both amounts filed by themselves (' + cats(S, 'TN STATE REVENUE').join() + ')');
  ok(cats(S, 'INDORITS')[0] === 'Uncategorized Expense', 'used two ways before: asked, not guessed');
  ok(cats(S, 'TN STATE UNIVERSITY')[0] === 'Uncategorized Expense', '"TN STATE ..." that is not the tax office gets nothing from it');
  ok(!mac.searched.some(q => /INDORITS|TN STATE REV|TN TAP|FAKEMAN/i.test(q)), 'no tax office or person was searched: ' + mac.searched.join(' | '));

  // ---------- the card ----------
  await page.evaluate(() => window.ledgerDeskApp.go('register'));
  await page.locator('.db-open').first().click();
  await db().getByRole('heading', { name: 'Which tax was this?' }).waitFor();
  const card = await db().innerText();
  ok(/Indiana Department of Revenue\. State tax payment\./.test(card), 'the card says who it is');
  ok(!/sales tax payment/i.test(card), 'and does not claim which tax');
  const first = await db().locator('.db-b.cat').first().innerText();
  ok(/Sales Tax Paid\s*16 times before/.test(first), 'the past choice is first with its count: ' + first.replace(/\n/g, ' '));
  await shot('payee-real-tax.png');
  await db().locator('[data-top]').click();

  // ---------- "What was done" ----------
  await page.evaluate(() => window.ledgerDeskApp.go('register'));
  await page.locator('.db-did').first().click();
  await db().getByText('What was done').first().waitFor();
  ok(/Tennessee Department of Revenue\. State tax payment\./.test(await db().innerText()), '"What was done" says who it is');
  await db().locator('[data-top]').click();

  // ---------- "Needs you" ----------
  await page.evaluate(() => window.ledgerDeskApp.viewState.ai.lookup && window.ledgerDeskApp.go('lookup'));
  const need = page.locator('.pl-row').filter({ has: page.locator('.pl-who b', { hasText: 'INDORITS' }) });
  await need.waitFor();
  ok(/Indiana Department of Revenue\. State tax payment\. Which tax was this\?/.test(await need.innerText()), '"Needs you" says the same');
  ok(/Sales Tax Paid\s*16 times before/.test(await need.locator('.pl-chip').first().innerText()), 'with the past choice first and its count');

  // ---------- LedgerPayeeAbout and the chat ----------
  if (await page.locator('#autoBar [data-a="x"]').isVisible()) await page.locator('#autoBar [data-a="x"]').click();   // the "sorted by itself" line lies over the chat box on a phone until closed
  const searched = () => mac.searched.length;
  let before = searched();
  const local = await page.evaluate(() => window.LedgerPayeeAbout(['CA DEPT TAX FEE CDTFA EPMT', 'ZELLE TO ROWAN FAKEMAN', 'ROWAN FAKEMAN']));
  ok(local[0].from === 'list' && local[0].agency === 'California Department of Tax and Fee Administration' && local[1].from === 'none' && local[2].from === 'none' && searched() === before && !posts.length,
    'the list answers a tax office; a person is not searched: ' + local.map(x => x.from).join());
  await page.evaluate(() => { window.ledgerDeskApp.viewState.ai.tab = 'chat'; window.ledgerDeskApp.go('ai'); });
  const say = async (text, want) => { await page.locator('#askQ').fill(text); await page.locator('.ac-box [data-act="aiAsk"]').click(); await page.waitForFunction(w => new RegExp(w).test(document.querySelector('#chat').innerText), want, { timeout: 40000 }); };
  await say('what is ALLBRIDGE?', 'Makes hotel phone systems');
  ok(await page.locator('#chat a[href="https://allbridge.example/"]').count() === 1, 'a payee that already has a category is looked up, with the link');
  ok(posts.length === 1 && posts[0].items.length === 1 && posts[0].items[0].name === 'ALLBRIDGE' && !/\d{4}|55|Checking|Zed|Sampleperson/.test(JSON.stringify(posts[0].items)), 'only the cleaned name was sent');
  S = await books();
  ok(S.payeeInfo && S.payeeInfo.allbridge && /phone systems/.test(S.payeeInfo.allbridge.what), 'the answer is kept in the books');
  before = searched();
  await say('who is this?', 'Looked up before');
  ok(searched() === before && posts.length === 1, '"who is this" answers from what was kept, without searching again');
  await say('what is quiet river tools', 'found nothing|nothing clear');
  ok(true, 'says plainly when nothing was found');
  await say('what is INDORITS DOR ITS PAYMENTS', 'Indiana Department of Revenue');
  ok(true, '"what is INDORITS..." is answered from the list');
  const asked = await page.evaluate(() => ['what is my profit this month', 'what is Utilities', 'who is our biggest vendor', 'look up payees'].map(q => window.ledgerDeskApp.viewState.ai.payeeAbout.asked(q)));
  ok(asked.every(x => !x), 'other questions still go to the AI');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  ok(!errors.length, 'no page errors: ' + errors.join(' | '));
} catch (e) { ok(false, e.stack); if (OUT) await page.screenshot({ path: path.join(OUT, 'payee-fail.png') }).catch(() => {}); }
await browser.close(); if (mac) mac.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK');
process.exit(fails ? 1 : 0);
