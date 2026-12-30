// End-to-end test of the phone layout of Ledger Desk (made-up company and numbers).
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/phone-e2e.mjs [screenshot-folder]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery';
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('PASS ' + m); };
// what the iPhone app adds to the page today (ios-suite/Resources/shim.js, SKIN.ledger, without the search icon)
const APP_SKIN = '@media (max-width:760px){.workspace-top{display:none!important}.shell{grid-template-rows:auto minmax(0,1fr)!important}'
  + '.mobile-nav{grid-row:1!important;grid-template-columns:repeat(4,auto) 44px!important;justify-content:space-between;padding:6px 8px!important;border-top:0!important;border-bottom:1px solid var(--workspace-edge)!important}'
  + '.workspace{grid-row:2!important}#ledgerSidebar{top:56px!important;bottom:0!important}.nav-backdrop{inset:56px 0 0!important}'
  + '.mobile-nav button{min-height:44px!important;border-radius:12px!important;padding:5px 8px!important}}';

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), user = { username: 'tester@example.com', email: 'tester@example.com', name: 'Test Bookkeeper', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(user, await V.authFor('tester@example.com', PW)); ledger.setRec(user, await V.recAuthFor('tester@example.com', nv.recovery)); ledger.saveUser(user); }

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, colorScheme: 'dark' });
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const shot = async name => { if (OUT) { await page.evaluate(() => { document.getElementById('toast').hidden = true; }); await page.waitForTimeout(250); await page.screenshot({ path: path.join(OUT, name + '.png') }); } };
const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const ready = () => page.waitForFunction(() => window.ledgerDeskApp && window.ledgerDeskApp.views.scan && document.getElementById('coSwitch'));
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth);
const height = async selector => (await page.locator(selector).first().boundingBox()).height;
const nav = v => page.locator('#mobileNav [data-mobile-view="' + v + '"]').tap();
const more = async v => { await page.locator('#navToggle').tap(); await page.locator('#nav [data-view="' + v + '"]').tap(); };
const close = () => page.locator('#phSheet [data-close]').tap();

try {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill('tester@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready();
  await page.evaluate(() => {
    const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
    L.S.company = 'Sample Bakery LLC';
    const d = new Date(), day = n => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - n)).toISOString().slice(0, 10);
    L.S.accounts.push({ id: 'card1', name: 'Sample Visa 1234', type: 'liability', detail: 'credit', sys: '' });
    const t = (n, payee, amount, cat, acct) => L.S.txns.push({ id: 'x' + L.S.txns.length, date: day(n), payee, amount, accountId: id(acct || 'Business Checking'), categoryId: id(cat), source: 'qbo' });
    L.S.txns.push({ id: 'o1', date: day(80), payee: 'Opening balance', amount: 8420.5, accountId: id('Business Checking'), categoryId: id('Opening Balance Equity'), source: 'opening' });
    const sales = L.S.accounts.find(a => a.type === 'income').name, exp = L.S.accounts.filter(a => a.type === 'expense' && a.name !== 'Uncategorized Expense').map(a => a.name);
    const names = ['Sample Flour Mill', 'Corner Hardware', 'City Power and Light', 'Sample Dairy Cooperative of the Northern Valley', 'Paper Depot', 'Bright Window Cleaning', 'Sample Internet'];
    for (let i = 0; i < 22; i++) t(i % 14, i % 4 === 0 ? 'Card sales deposit' : names[i % names.length], i % 4 === 0 ? 640 + i * 11.35 : -(24 + i * 9.4), i % 4 === 0 ? sales : exp[i % Math.min(6, exp.length)]);
    for (let i = 0; i < 12; i++) t(i % 6, i % 2 ? 'CITY GAS SERVICE 0042' : 'Fresh Fruit Market', -(18 + i * 6.25), 'Uncategorized Expense', i % 3 ? 'Business Checking' : 'Sample Visa 1234');
    const b = L.S.business ||= { contacts: [], items: [], documents: [] };
    const doc = (kind, nr, who, amt, due) => {
      b.contacts.push({ id: 'c' + kind + nr, name: who, kind: kind === 'bill' ? 'supplier' : 'customer', email: '', phone: '', address: '', archived: false });
      b.documents.push({ id: 'd' + kind + nr, kind, nr, number: (kind === 'bill' ? 'BILL-000' : 'INV-000') + nr, state: 'issued', date: day(20), due: day(due), contact: { id: 'c' + kind + nr, name: who, email: '', phone: '', address: '' }, lines: [{ name: 'Item', quantity: 1000, rate: amt, total: amt, itemId: '' }], discount: 0, discountRate: 0, notes: '', reference: '', quoteId: '', categoryId: '' });
    };
    doc('bill', 1, 'Sample Flour Mill', 18640, 3); doc('bill', 2, 'Sample Dairy Cooperative of the Northern Valley', 42200, -9);
    doc('invoice', 1, 'Sample Cafe on Main', 96000, -12); doc('invoice', 2, 'Sample School District', 1234550, 2);
    L.save(); L.render();
  });
  await page.evaluate(() => window.ledgerServer.flushed()); await page.reload(); await ready();

  // ---------- home ----------
  await nav('dashboard');
  const figures = await page.evaluate(() => { const d = window.ledgerDeskApp.dashboardData(), m = window.ledgerDeskApp.money; return { bank: m(d.bank), net: m(d.net), inc: m(d.inc), uncat: d.uncat }; });
  const home = await page.locator('.ph-home').innerText();
  ok(figures.uncat === 12 && home.includes(figures.bank) && home.includes(figures.net) && home.includes(figures.inc), 'home shows the same cash, profit and "to review" figures the app computes');
  ok(home.includes('Bills to pay') && home.includes('$608.40') && home.includes('$13,305.50'), 'home shows the open bills and unpaid invoices');
  ok(await page.locator('.ph-quick').count() === 4 && await height('.ph-quick') >= 44 && await noSideways(), 'four round quick actions, no sideways scroll');
  await shot('ledger-phone-1-home');
  await page.locator('#main').evaluate(e => { e.scrollTop = 560; }); await page.evaluate(() => scrollTo(0, 560)); await shot('ledger-phone-2-home-more');

  // ---------- bottom bar ----------
  ok(await page.locator('#mobileNav button:visible').count() === 5 && await height('#navAdd') >= 44, 'bottom bar: Dashboard, Transactions, +, Reports, More');
  ok(await page.evaluate(() => [...document.querySelectorAll('#mobileNav span:not(.nav-add-dot)')].every(s => s.scrollWidth <= s.clientWidth)), 'no label in the bottom bar is cut off');

  // ---------- transactions ----------
  await page.locator('.ph-review').tap();
  ok(await page.locator('.ph-txn').count() === 12 && await page.locator('.ph-chip.review').count() === 12, '"To review" opens a list of just the 12 that need a category');
  ok(await noSideways() && await height('.ph-txn') >= 44, 'the list has no sideways-scrolling table');
  await shot('ledger-phone-3-to-review');
  await page.locator('.ph-txn', { hasText: 'Fresh Fruit' }).first().tap();
  ok((await page.locator('#phSheet').innerText()).includes('Also the 5 similar'), 'tapping a row opens a category picker that offers the similar ones');
  await shot('ledger-phone-4-category');
  await page.locator('#phAlso').check(); await page.locator('#phRule').check();
  await page.locator('#phFind').fill('groc'); await page.locator('#phSheet .ph-option', { hasText: 'Groceries' }).tap();
  let S = await books(); const groceries = S.accounts.find(a => a.name === 'Groceries').id;
  ok(S.txns.filter(t => t.payee === 'Fresh Fruit Market').every(t => t.categoryId === groceries) && S.rules.some(r => r.categoryId === groceries && r.sign === 'out'), 'one pick categorises all 6 and makes the Bank Rule');
  ok(await page.locator('.ph-txn').count() === 6, 'the reviewed ones leave the list');
  await page.locator('.ph-filter[data-f="review"]').tap();                                       // off
  await page.locator('.ph-filter[data-f="in"]').tap();
  ok(await page.locator('.ph-txn .ph-amt:not(.pos)').count() === 0 && await page.locator('.ph-txn').count() > 0, 'the Money in chip shows only money in');
  await page.locator('.ph-filter[data-f="all"]').tap();
  await page.locator('#fQ').fill('flour'); await page.waitForTimeout(400);
  ok(await page.locator('.ph-txn').count() > 0 && (await page.locator('.ph-txn .ph-payee').allInnerTexts()).every(n => /flour/i.test(n)), 'search narrows the list');
  await page.locator('#fQ').fill(''); await page.waitForTimeout(400);
  await shot('ledger-phone-5-transactions');
  await page.getByRole('button', { name: 'Full table and bulk tools' }).tap();
  ok(await page.locator('#main table').count() > 0 && await page.getByRole('button', { name: 'Back to the simple list' }).isVisible(), 'the full table is still there');
  await page.getByRole('button', { name: 'Back to the simple list' }).tap();

  // ---------- + and More ----------
  await page.locator('#navAdd').tap();
  ok(await page.locator('#phSheet [data-add]').count() === 6, '+ offers scan, expense, income, invoice, bill and import');
  await shot('ledger-phone-6-add');
  await page.locator('#phSheet [data-add="expense"]').tap();
  ok(await page.locator('#modal').isVisible(), 'Add expense opens the usual form');
  await page.keyboard.press('Escape');
  await page.locator('#navToggle').tap();
  const box = await page.locator('#ledgerSidebar').boundingBox();
  ok(box.width === 390 && box.y === 0 && await page.locator('#nav [data-view="settings"]').count() === 1 && await height('#nav [data-view="rules"]') >= 44, 'More is a whole screen with the menu in groups');
  await shot('ledger-phone-7-more');
  await page.locator('#phMoreClose').tap();
  ok(await page.locator('#navToggle').getAttribute('aria-expanded') === 'false', 'Close puts More away');

  // ---------- bills, invoices, reports ----------
  await more('purchaseBills');
  ok(await page.locator('.biz-list tbody tr').count() === 2 && await noSideways(), 'bills are rows, not a wide table');
  await shot('ledger-phone-8-bills');
  await more('salesInvoices'); ok(await noSideways(), 'invoices fit the screen'); await shot('ledger-phone-9-invoices');
  await nav('reports'); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'reports do not push the page sideways'); await shot('ledger-phone-10-report');

  // ---------- a smaller phone ----------
  await page.setViewportSize({ width: 360, height: 740 });
  await nav('dashboard'); ok(await noSideways(), '360 wide: home fits'); await shot('ledger-phone-11-home-360');
  await nav('register'); ok(await noSideways(), '360 wide: transactions fit'); await shot('ledger-phone-12-transactions-360');
  await page.locator('#navToggle').tap(); await shot('ledger-phone-13-more-360'); await page.locator('#phMoreClose').tap();

  // ---------- inside the phone app ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(h.url + '/books/?inapp=1'); await ready();
  await page.addStyleTag({ content: APP_SKIN });
  await page.evaluate(() => document.documentElement.style.setProperty('--host-bottom-inset', '34px'));
  await nav('dashboard');
  const bar = await page.locator('#mobileNav').boundingBox();
  ok(await page.locator('#coSwitch').isVisible() && !(await page.locator('[data-account-bar]:visible').count()), 'in the app: the company button stays, the account button is left to the app');
  ok(bar.y + bar.height >= 843 && bar.height >= 96 && await page.locator('#mobileNav button:visible').count() === 5, 'in the app: one bar at the bottom, clear of the app\'s bottom inset');
  await page.locator('#navToggle').tap();
  ok((await page.locator('#ledgerSidebar').boundingBox()).y === 0 && !(await page.locator('#ledgerSidebar .brand').isVisible()), 'in the app: More starts at the top with no second Ledger Desk header');
  await page.locator('#phMoreClose').tap();
  await shot('ledger-phone-14-in-app');

  // ---------- a computer screen is as before ----------
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.locator('#nav [data-view="dashboard"]').click();
  ok(await page.locator('.ph-home').count() === 0 && await page.locator('.dashboard-heading').isVisible() && !(await page.locator('#mobileNav').isVisible()), 'desktop keeps the usual Dashboard');
  await shot('ledger-phone-desktop-after');
  await page.locator('#nav [data-view="register"]').click();
  ok(await page.locator('#main table').count() > 0 && !(await page.locator('.ph-list').count()), 'desktop keeps the transaction table');

  ok(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log('ALL ' + passed + ' CHECKS PASSED');
} catch (e) {
  console.error('FAIL', e.message);
  if (OUT) await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
  process.exitCode = 1;
}
await browser.close(); await h.stop?.(); process.exit();
