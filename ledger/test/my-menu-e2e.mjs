// Browser check of "My menu": each person arranges the left-hand menu his own way. All people and companies are made up.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/my-menu-e2e.mjs [screenshot-folder]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
for (const [username, name, admin] of [['pat@example.com', 'Test Baker', true], ['sam@example.com', 'Sam Sample', false]]) {
  const nv = await V.newVault(PW), u = { username, email: username, name, admin, apps: { books: true }, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(u, await V.authFor(username, PW)); ledger.setRec(u, await V.recAuthFor(username, nv.recovery)); ledger.saveUser(u);
}
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
async function device(opts) {
  const context = await browser.newContext(opts), page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  return page;
}
const ready = page => page.waitForFunction(() => window.ledgerDeskApp && window.ledgerDesk && window.ledgerDesk.ready && document.querySelector('.mm-open'), null, { timeout: 30000 });
async function signIn(page, who) {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill(who); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready(page);
}
const reload = async page => { await page.reload(); await ready(page); };
// the menu as it is seen: headings (in capitals) and pages
const seen = page => page.evaluate(() => [...document.querySelectorAll('#nav > .nav-group > span, #nav > button, #nav > .nav-group > button')]
  .filter(e => !e.closest('.mm-off') && !e.closest('[hidden]')).map(e => e.matches('span') ? '# ' + e.textContent.trim() : e.childNodes[0].textContent.trim() || e.textContent.trim()));
const pages = async page => (await seen(page)).filter(x => !x.startsWith('# '));
const editor = page => page.locator('.mm-edit');
const row = (page, id) => page.locator(`.mm-scroll li[data-id="${id}"]`);
const rowNames = page => page.locator('.mm-scroll [data-group] li[data-id] .mm-name').allInnerTexts();
const focused = page => page.evaluate(() => { const e = document.activeElement; return { label: e.getAttribute('aria-label') || e.textContent.trim(), id: e.closest('li') && e.closest('li').dataset.id }; });
const said = page => page.waitForTimeout(80).then(() => page.locator('.mm-live').textContent());
const press = (page, label) => editor(page).getByRole('button', { name: label, exact: true }).click();
const savedOnServer = who => ledger.usettings(who).menu || null;
const settle = page => page.waitForTimeout(350);
const sideways = page => page.evaluate(() => {
  const s = document.querySelector('.mm-scroll');
  return document.documentElement.scrollWidth > innerWidth || (s && s.scrollWidth > s.clientWidth);
});
const shot = async (page, file) => { if (OUT) { await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await page.waitForTimeout(250); await page.screenshot({ path: path.join(OUT, file) }); } };
// drag with real pointer events: mouse, or a finger through the browser's own touch input
async function drag(page, from, to, touch) {
  const a = await from.boundingBox(), x = a.x + a.width / 2, y = a.y + a.height / 2;
  const t = await to(), tx = t.x, ty = t.y;
  if (!touch) { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, (y + ty) / 2, { steps: 5 }); await page.mouse.move(tx, ty, { steps: 8 }); await page.mouse.up(); return; }
  const cdp = await page.context().newCDPSession(page), at = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await at('touchStart', { x, y });
  for (let i = 1; i <= 10; i++) await at('touchMove', { x: x + (tx - x) * i / 10, y: y + (ty - y) * i / 10 });
  await page.waitForTimeout(60); await at('touchEnd'); await cdp.detach();
}
const above = loc => async () => { const b = await loc.boundingBox(); return { x: b.x + 20, y: b.y + 4 }; };

try {
  const page = await device({ viewport: { width: 1280, height: 860 }, colorScheme: 'dark' });
  await signIn(page, 'pat@example.com');
  await page.evaluate(async () => {
    const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
    L.S.company = 'Sample Bakery LLC';
    for (let i = 0; i < 3; i++) L.S.txns.push({ id: 'x' + i, date: new Date().toISOString().slice(0, 10), payee: 'CITY GAS SERVICE', amount: -30 - i, accountId: id('Business Checking'), categoryId: id('Uncategorized Expense'), source: 'qbo' });
    L.save(); L.updateBadge(); L.render(); await window.ledgerServer.flushed();
  });
  const USUAL = await seen(page);
  ok(USUAL[1] === 'Dashboard' && USUAL.includes('Logins') && savedOnServer('pat@example.com') === null, 'the usual menu, nothing saved');

  // ---------- edit mode: Chart of Accounts second from the top, by keyboard ----------
  await page.locator('.mm-open').focus(); await page.keyboard.press('Enter');
  await editor(page).waitFor();
  ok(/Editing the menu/.test(await said(page)), 'edit mode is announced');
  ok(await page.evaluate(() => document.querySelector('.workspace').inert && document.querySelector('#mobileNav').inert), 'the page behind cannot be used while editing');
  ok((await rowNames(page)).length === USUAL.filter(x => !x.startsWith('# ')).length, 'every page is listed to edit');
  await row(page, 'accounts').getByRole('button', { name: 'Move Chart of Accounts up' }).focus();
  const inOverview = p => p.locator('.mm-scroll [data-group="overview"] li[data-id="accounts"]').count();
  for (let i = 0; i < 40 && !(await inOverview(page)); i++) await page.keyboard.press('Enter');
  ok((await rowNames(page)).slice(0, 2).join('|') === 'Dashboard|Chart of Accounts', 'Up buttons take Chart of Accounts to second from the top');
  ok((await focused(page)).label === 'Move Chart of Accounts up' && (await focused(page)).id === 'accounts', 'focus stays on the moved item');
  { const t = await said(page); ok(/Chart of Accounts moved to Overview, 2 of 2/.test(t), 'the move is announced [' + t + ']'); }
  await page.keyboard.press('Control+k'); await page.keyboard.press('Control+n');
  ok(await page.evaluate(() => !document.querySelector('#quickSearch').open && document.querySelector('#modal').hidden && window.ledgerDeskApp.view === 'accounts'), 'nothing opens or navigates while editing');
  ok(!(await sideways(page)), 'no sideways scroll in edit mode (computer)');
  await page.locator('.mm-scroll').evaluate(e => { e.scrollTop = 0; });
  await shot(page, 'menu-real-1-edit.png');
  await press(page, 'Done'); await settle(page);
  ok((await pages(page)).slice(0, 2).join('|') === 'Dashboard|Chart of Accounts' && await editor(page).count() === 0, 'Done: the menu has Chart of Accounts second');
  ok(savedOnServer('pat@example.com').groups[0].items.join() === 'dashboard,accounts' && await page.evaluate(() => document.activeElement.className === 'mm-open'), 'saved to the login; focus back on Edit menu');
  const active = () => page.evaluate(() => [...document.querySelectorAll('#nav [aria-current="page"]')].map(b => b.dataset.view).join());
  ok(await active() === 'accounts', 'the active mark moved with the button');
  await page.locator('#nav [data-view="register"]').click();
  ok(await active() === 'register' && await page.locator('#uncatBadge').innerText() === '3', 'moved menu still navigates; the badge shows 3');
  await page.locator('#nav [data-view="accounts"]').click();
  if (OUT) {   // reloaded so the company list shows the made-up name; tall enough to show the Edit menu button
    await page.setViewportSize({ width: 1280, height: 1220 }); await reload(page); await settle(page);
    await shot(page, 'menu-real-2-done.png'); await page.setViewportSize({ width: 1280, height: 860 });
  }

  // ---------- reload, another company, another device ----------
  const MINE = await seen(page);
  await reload(page); await settle(page);
  ok((await seen(page)).join() === MINE.join() && await page.evaluate(() => document.querySelector('#nav').style.visibility === ''), 'after a reload the order is the same');
  const first = await page.evaluate(() => window.ledgerServer.current().file);
  const reloaded = page.waitForEvent('load');
  await page.evaluate(() => { const L = window.ledgerDeskApp; const f = window.ledgerFile.companies.create('Second Sample Co', JSON.stringify(Object.assign({}, L.S, { company: 'Second Sample Co', txns: [] }))); return window.ledgerFile.companies.switchTo(f); });
  await reloaded; await ready(page);
  ok(await page.evaluate(f => window.ledgerServer.current().file !== f, first), 'switched to another company');
  ok((await seen(page)).join() === MINE.join(), 'another company has the same order');
  const other = await device({ viewport: { width: 1280, height: 860 } });
  await signIn(other, 'pat@example.com'); await settle(other);
  ok((await seen(other)).join() === MINE.join(), 'a second device gets the order from the website');
  const sam = await device({ viewport: { width: 1280, height: 860 } });
  await signIn(sam, 'sam@example.com'); await settle(sam);
  ok((await seen(sam)).join() === USUAL.filter(x => x !== 'Logins' && x !== '# Other').join(), 'a second person keeps the usual order');
  await sam.locator('.mm-open').click();
  ok(await sam.locator('.mm-scroll [data-id="users"]').count() === 0, 'a page a person has no right to is not listed for him');
  await press(sam, 'Cancel');

  // ---------- hide and show, groups, cancel, drag ----------
  await page.locator('.mm-open').click();
  ok(await row(page, 'settings').getByRole('button', { name: /^Hide/ }).count() === 0, 'Company & Backup cannot be hidden');
  await press(page, 'Hide Quotes');
  ok((await focused(page)).label === 'Show Quotes' && /Quotes is hidden/.test(await said(page)), 'hidden: listed under Hidden, focus follows');
  for (const n of ['Invoices', 'Bills', 'Payments', 'Customers & suppliers', 'Items', 'Store POS']) await press(page, 'Hide ' + n);
  await press(page, 'Move the whole Company group up');
  ok((await focused(page)).label === 'Move the whole Company group up', 'focus stays on the moved group');
  await press(page, 'Done'); await settle(page);
  let now = await seen(page);
  ok(!now.includes('Quotes') && !now.includes('# Sales & purchases'), 'hidden pages leave the menu; an empty group shows no heading');
  ok(now.indexOf('# Company') < now.indexOf('# Accounting'), 'a whole group moved up');
  await page.locator('#workspaceSearch').click(); await page.locator('#quickQuery').fill('Quotes');
  await page.locator('#quickResults button').filter({ hasText: 'Page' }).first().click();
  ok(await page.evaluate(() => window.ledgerDeskApp.view === 'salesQuotes'), 'a hidden page is still reached by Quick search');
  await page.locator('.mm-open').click(); await press(page, 'Show Quotes');
  ok((await focused(page)).label === 'Hide Quotes', 'shown again, focus follows');
  await press(page, 'Done'); await settle(page);
  now = await seen(page);
  ok(now.includes('Quotes') && now.includes('# Sales & purchases'), 'Quotes and its heading are back');

  const before = await seen(page), kept = JSON.stringify(savedOnServer('pat@example.com'));
  await page.locator('.mm-open').click(); await press(page, 'Hide Reports'); await press(page, 'Move Dashboard down'); await press(page, 'Cancel');
  ok((await seen(page)).join() === before.join() && JSON.stringify(savedOnServer('pat@example.com')) === kept, 'Cancel changes nothing');
  await page.locator('.mm-open').click(); await press(page, 'Hide Reports'); await page.keyboard.press('Escape');
  ok((await seen(page)).join() === before.join() && await editor(page).count() === 0, 'Escape cancels too');

  await page.locator('.mm-open').click();
  await drag(page, row(page, 'rules').locator('.mm-grip').first(), above(row(page, 'dashboard')));
  ok((await rowNames(page))[0] === 'Bank Rules' && (await focused(page)).id === 'rules', 'mouse drag: Bank Rules to the very top, focus on it');
  await drag(page, page.locator('.mm-scroll [data-group="books"] .mm-title .mm-grip').first(), above(page.locator('.mm-scroll [data-group="overview"]')));
  ok(await page.locator('.mm-scroll [data-group]').first().getAttribute('data-group') === 'books', 'mouse drag: a whole group to the top');
  // from the bottom of a long menu: holding near the top edge scrolls the list
  {
    await page.locator('.mm-scroll').evaluate(e => { e.scrollTop = e.scrollHeight; });
    const a = await row(page, 'users').locator('.mm-grip').first().boundingBox(), r = await page.locator('.mm-scroll').boundingBox();
    await page.mouse.move(a.x + 10, a.y + 10); await page.mouse.down(); await page.mouse.move(r.x + 60, r.y + 40, { steps: 8 });
    await page.waitForFunction(() => document.querySelector('.mm-scroll').scrollTop === 0, null, { timeout: 15000 });
    await page.mouse.move(r.x + 60, r.y + 30); await page.mouse.up();
    ok((await rowNames(page))[0] === 'Logins', 'dragging to the edge scrolls the list, all the way to the top');
  }
  await press(page, 'Done'); await settle(page);
  ok((await seen(page))[0] === '# Books' && (await pages(page))[0] === 'Logins', 'dragged order applied');

  // ---------- failed save ----------
  const good = await seen(page);
  await page.route('**/api/me/menu', r => r.request().method() === 'POST' ? r.abort() : r.continue());
  await page.locator('.mm-open').click(); await press(page, 'Hide Journals'); await press(page, 'Done');
  await page.waitForFunction(() => /not saved/.test(document.querySelector('#toast').textContent));
  ok((await seen(page)).join() === good.join(), 'a failed save says so and keeps the old order');
  await page.unroute('**/api/me/menu'); await reload(page); await settle(page);
  ok((await seen(page)).join() === good.join(), 'and the old order is what comes back after a reload');

  // ---------- a feature added later, and ids that no longer exist ----------
  ledger.setUsettings({ username: 'pat@example.com' }, { menu: { v: 1, groups: [{ id: 'overview', items: ['dashboard', 'accounts', 'gone-page'] }, { id: 'books', items: ['register', 'ai', 'import'] }, { id: 'old-group', items: ['reports'] }], hidden: ['gone-page'] } });
  await reload(page);
  await page.waitForFunction(() => document.querySelector('#nav .nav-group button').dataset.view === 'dashboard');
  const all = await pages(page);
  ok(all.length === USUAL.filter(x => !x.startsWith('# ')).length, 'every page is still there: new ones are never lost');
  ok(all.indexOf('Scan a bill or receipt') > all.indexOf('AI Assistant') && all.indexOf('Get statements') === all.indexOf('Import .QBO / CSV / PDF') + 1 && all.includes('Reports'), 'items not in the saved menu appear in their usual group');

  // ---------- put back the usual order ----------
  await page.locator('.mm-open').click(); await press(page, 'Put back the usual order'); await press(page, 'Done'); await settle(page);
  ok((await seen(page)).join() === USUAL.join() && savedOnServer('pat@example.com') === null, 'Put back the usual order');
  await reload(page); await settle(page);
  ok((await seen(page)).join() === USUAL.join(), 'usual after a reload too');

  // ---------- phone ----------
  const phone = await device({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await signIn(phone, 'pat@example.com'); await settle(phone);
  await phone.locator('#navToggle').click(); await phone.locator('.mm-open').click();
  ok(await editor(phone).isVisible() && !(await sideways(phone)), 'phone: edit mode in the menu drawer, no sideways scroll');
  const tiny = await phone.evaluate(() => [...document.querySelectorAll('.mm-edit button, .mm-edit span.mm-grip:not(:empty)')].map(e => e.getBoundingClientRect()).filter(r => r.width < 43.5 || r.height < 43.5).length);
  ok(tiny === 0, 'phone: every button and handle is at least 44px');
  await drag(phone, row(phone, 'register').locator('.mm-grip').first(), above(row(phone, 'dashboard')), true);
  ok((await rowNames(phone))[0] === 'Transactions', 'phone: a finger drag on the handle moves a page');
  await press(phone, 'Cancel');
  await phone.locator('.mm-open').click();
  await row(phone, 'accounts').getByRole('button', { name: 'Move Chart of Accounts up' }).scrollIntoViewIfNeeded();
  for (let i = 0; i < 40 && !(await phone.locator('.mm-scroll [data-group="overview"] li[data-id="accounts"]').count()); i++) await press(phone, 'Move Chart of Accounts up');
  await phone.evaluate(() => { document.querySelector('.mm-scroll').scrollTop = 0; });
  await shot(phone, 'menu-real-3-phone.png');
  await press(phone, 'Done'); await settle(phone);
  ok((await pages(phone)).slice(0, 2).join('|') === 'Dashboard|Chart of Accounts', 'phone: saved');
  await phone.locator('.mm-open').click();
  await phone.locator('#phMoreClose').click();
  ok(await editor(phone).count() === 0 && !(await phone.evaluate(() => document.querySelector('#mobileNav').inert || document.querySelector('.workspace').inert)), 'phone: closing the menu leaves edit mode');
  // the page you are on is hidden: opening the menu still puts the focus in it
  await phone.locator('#navToggle').click(); await phone.locator('.mm-open').click(); await press(phone, 'Hide Chart of Accounts'); await press(phone, 'Done');
  await phone.locator('#phMoreClose').click(); await phone.locator('#navToggle').click();
  ok(await phone.evaluate(() => document.querySelector('#nav').contains(document.activeElement) && document.activeElement.getClientRects().length > 0), 'phone: focus lands on a shown page');
  ok(!(await sideways(phone)), 'phone: no sideways scroll');

  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
} catch (e) { fails++; console.log('FAIL ' + (e.stack || e)); }
await browser.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
