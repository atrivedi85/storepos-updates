// ☰ menu, payment buttons, Bank Manager, Back, the Inventory menu, the Items List (search, Modify All, history), Count and the account link, in headless Chrome with the pretend store (never real data).
//   PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers NODE_PATH=/opt/npm-tools/node_modules node source/test/regmenu.test.mjs "$PWD" [picture folder]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
import { phoneHtml } from './phone/page.mjs';
const repo = process.argv[2] || process.cwd(), out = process.argv[3] || ''; if (out) fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire((process.env.NODE_PATH || '/opt/npm-tools/node_modules').split(':')[0] + '/')('playwright');
const tmp = path.join(os.tmpdir(), 'regmenu-test.html'); fs.writeFileSync(tmp, phoneHtml(repo, { role: 'owner', web: false }));
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1024, height: 768 } }); const errs = [];
p.on('pageerror', e => errs.push(e.message));
await p.goto('file://' + tmp); await p.waitForFunction('typeof S!=="undefined"&&S.settings'); await p.waitForTimeout(500);
let n = 0; const ok = (name, v) => { assert.ok(v, name); n++; }, eq = (name, a, c) => { assert.deepEqual(a, c, name); n++; };
const ev = (f, a) => p.evaluate(f, a), txt = s => p.locator(s).innerText(), tap = t => p.locator('#modal').getByRole('button', { name: t, exact: true }).first().click(), tap0 = t => p.locator('.iside').getByRole('button', { name: t, exact: true }).click();
const shot = async name => { if (out) { await p.evaluate(() => { const x = document.getElementById('toast'); if (x) x.style.visibility = 'hidden'; }); await p.waitForTimeout(150); await p.screenshot({ path: path.join(out, name + '.png') }); } };
await ev(() => {
  const cats = [...new Set(S.products.map(x => x.cat))], col = ['#1d4ed8', '#0f766e', '#b45309', '#7c3aed', '#be123c', '#15803d', '#0369a1', '#a16207'];
  S.settings = { ...defaultSettings(), storeName: 'Sample Smoke Shop', categories: cats.map((name, i) => ({ name, color: col[i % 8] })) };
  const V = ['Sample Distributing', 'Midwest Supply', 'Lakeside Wholesale'];
  S.products.forEach((x, i) => { x.vendor = V[i % 3]; x.sub = i % 4 ? '' : 'Top shelf'; });
  for (let i = 0; i < 700; i++) S.products.push(ensureItem({ sku: String(400000000000 + i * 137), name: 'Sample item ' + String(i).padStart(3, '0'), label: 'Item ' + i, cat: cats[i % cats.length], price: 2 + (i % 40), cost: 1 + (i % 40) * .5, stock: i % 30, vendor: V[i % 3], show: false }));
  reindex(); S.users = [{ id: 'u1', name: 'Olivia', role: 'admin', pin: '4821' }, { id: 'u2', name: 'Carl', role: 'cashier', pin: '7392' }]; S.user = S.users[0]; S.setupMode = false; S.cart = newCart(); S.screen = 'register'; S.payouts = []; S.banks = []; render();
});
const add = () => ev(() => { addItem(S.products[4]); addItem(S.products[9]); });

// standard buttons are the same as before
eq('register buttons', await p.locator('.tenders3 button').allInnerTexts(), ['Cash', 'Credit', 'Debit', 'EBT', 'Split']);
await add(); await shot('1-register');
await p.locator('.tenders3 button', { hasText: 'Cash' }).click(); eq('Cash opens Pay', await ev(() => S.screen), 'pay');
eq('pay buttons', await p.locator('.tend .tg button').allInnerTexts(), ['Cash', 'Credit', 'Debit', 'EBT Food', 'Check', 'Gift Card', 'Other', 'Discounts', 'Pay Out', 'Split Cash + Card', 'Split Evenly']);
await ev(() => { S.screen = 'register'; render(); });

// ☰ menu
await p.locator('.rmbtn').click(); eq('menu', await p.locator('.rmenu button').allInnerTexts(), ['Reprint Receipt', 'Refund', '10% Off', 'Bank Swap', 'Bank Manager', 'Open Drawer', 'Pay Out']); await shot('2-menu');
await p.mouse.click(200, 200); eq('tap outside closes', await p.locator('.rmenu').count(), 0);
await p.locator('.rmbtn').click(); await p.locator('.rmenu button', { hasText: '10% Off' }).click(); ok('10% off', await ev(() => calc(S.cart).discount > 0));
await p.locator('.rmbtn').click(); await p.locator('.rmenu button', { hasText: 'Reprint' }).click(); await p.waitForSelector('.rpl.first'); ok('last sale first', (await txt('.rpl.first')).includes('Last sale:')); await shot('3-reprint');
eq('newest sale is on top', await ev(() => document.querySelector('.rpl.first b').textContent), await ev(async () => 'Last sale: #' + (await posAPI.ordersQuery({ a: 0, b: Date.now(), q: '', status: null })).rows[0].num)); await tap('Close');
await p.locator('.rmbtn').click(); await p.locator('.rmenu button', { hasText: 'Refund' }).click(); eq('refund', await ev(() => [S.screen, S.ordTab]), ['orders', 'sales']); eq('no ☰ away from the register', await p.locator('.rmbtn').count(), 0);
await ev(() => { S.screen = 'register'; render(); });

// a cashier needs a manager's PIN
await ev(() => { S.user = S.users[1]; render(); }); await p.locator('.rmbtn').click(); await p.locator('.rmenu button', { hasText: 'Bank Manager' }).click(); ok('cashier is asked for a PIN', (await txt('#modal')).includes('Manager approval needed')); await ev(() => { closeModal(); S.user = S.users[0]; render(); });

// payment buttons in Settings
await ev(() => { S.screen = 'settings'; S.setTab = 'paybtns'; render(); }); await shot('4-payment-buttons');
await p.locator('.pbg.pb-reg .pbadd').click(); await shot('5-add-button'); await tap('+ New payment type'); await p.fill('#ptxt', 'Cash App'); await tap('OK');
eq('own type is on the register', await ev(() => pbShown('reg').map(pbName)), ['Cash', 'Credit', 'Debit', 'EBT', 'Split', 'Cash App']);
await p.locator('.pbg.pb-reg .pbadd').click(); await tap('+ New payment type'); await p.fill('#ptxt', 'cash'); await tap('OK'); eq('no second Cash', await ev(() => S.settings.payTypes), ['Cash App']);
await p.locator('.pbg.pb-reg button', { hasText: 'Cash App' }).click(); await tap('← Move back'); await tap('Rename'); await p.fill('#ptxt', '<b>App</b>'); await tap('OK'); await p.locator('.pbcol button.blue').click();  await tap('Done');
eq('moved, renamed, colored, shown as plain text', await ev(() => { const x = pbList('reg')[4]; return [x.k, x.l, x.c, document.querySelectorAll('.pbg.pb-reg button b').length]; }), ['t:Cash App', '<b>App</b>', 'blue', 0]);
await ev(() => { const l = pbList('reg').map(b => ({ ...b })); l[4].l = 'Cash App'; pbSave('reg', l); }); await p.locator('.pbg.pb-reg button', { hasText: 'Cash App' }).click(); await shot('6-edit-button'); await tap('Done');
await ev(() => { pbSave('pay', [{ k: 't:Cash' }, { k: 'a:exact' }]); A.pbEdit({ w: 'pay', i: 0 }); }); await tap('Remove'); eq('Pay keeps one payment button', await ev(() => pbList('pay').length), 2); await ev(() => { closeModal(); });
await ev(() => { pbSave('pay', [{ k: 'a:disc' }]); }); ok('Pay can never be left without Cash', await ev(() => pbShown('pay')[0].k === 't:Cash'));
await p.locator('.pbh', { hasText: 'Pay screen' }).getByRole('button').click(); await tap('Put back'); eq('back to standard', await ev(() => pbList('pay').length), 11);

// a sale paid with the store's own payment type
const before = await ev(() => S.orders.length); await ev(() => { S.screen = 'register'; S.cart = newCart(); render(); }); await add();
await p.locator('.tenders3 button.blue').click(); await tap('Pay'); await p.waitForTimeout(100);
const sale = await ev(() => S.orders[S.orders.length - 1]); eq('sold', await ev(() => S.orders.length), before + 1); eq('paid as Cash App', sale.payments.map(x => x.type), ['Cash App']); eq('no change is given', sale.change, 0); await ev(() => closeModal());

// Bank Manager: start 100, sell cash, pay out 15, drop 20, count
await ev(() => { window.__T0 = Date.now(); posAPI.report = async (a, z) => report(a, z); posAPI.openDrawer = async () => ({ ok: true }); S.orders = []; });
await p.locator('.rmbtn').click(); await p.locator('.rmenu button', { hasText: 'Bank Manager' }).click(); await tap('Start a Drawer'); await p.fill('#bk20', '4'); await p.fill('#bk5', '3'); await p.fill('#bkc', '5.00'); eq('adds up while typing', await txt('#bkT'), '$100.00'); await shot('7-count-drawer'); await tap('Start the drawer');
await p.waitForTimeout(20); await add(); const total = await ev(() => calc(S.cart).total); await ev(() => tender('Cash', 100)); await ev(() => closeModal());
await ev(() => { S.payouts.push({ id: 'x1', time: Date.now(), amount: 15, type: 'Other', user: 'Olivia' }, { id: 'x2', time: Date.now(), amount: 9, void: true }); bankOpen().drops = [{ time: Date.now(), amount: 20, by: 'Olivia' }]; bankManager(); }); await shot('8-bank-manager');
await tap('Count & Close'); await p.fill('#bk100', '1'); await tap('Close the drawer'); await p.waitForTimeout(100);
const bank = await ev(() => S.banks[0]), want = Math.round((100 + total - 15 - 20) * 100) / 100; eq('should be in the drawer', bank.expected, want); eq('over or short', bank.over, Math.round((100 - want) * 100) / 100); await shot('9-drawer-closed'); await tap('Done');
await p.locator('.rmbtn').click(); await p.locator('.rmenu button', { hasText: 'Bank Swap' }).click(); await tap('Carl'); await p.fill('#bk50', '1'); await tap('Start the drawer'); eq('swapped to Carl', await ev(() => [bankOpen().by, bankOpen().start]), ['Carl', 50]);

// Back button and the Inventory menu
await ev(() => { S.cart = newCart(); S.nav = []; S.navLast = null; S.screen = 'register'; render(); });
ok('Back is off when there is nowhere to go', await p.locator('footer [data-a=back]').isDisabled());
await p.locator('footer .nav button', { hasText: 'Home' }).click(); await p.locator('.htile', { hasText: 'Inventory' }).click(); eq('Inventory opens the menu', await ev(() => S.screen), 'inv'); await shot('10-inventory-menu');
eq('tiles', (await p.locator('.invg button').allInnerTexts()).map(x => x.replace(/\s+/g, ' ').replace(/^\S+ /, '')), ['Count', 'Reactivate', 'Labels', 'Categories', 'Item List', 'Item Details', 'Purchase Orders', 'Receive Invoice', 'Vendors', 'Promos']);
await p.locator('.invg button', { hasText: 'Categories' }).click(); eq('tile opens its screen', await ev(() => S.screen), 'cats');
await p.locator('footer [data-a=back]').click(); eq('Back: menu', await ev(() => S.screen), 'inv'); await p.locator('footer [data-a=back]').click(); eq('Back: home', await ev(() => S.screen), 'home'); await p.locator('footer [data-a=back]').click(); eq('Back: register', await ev(() => S.screen), 'register');
await ev(() => { A.go({ v: 'home' }); A.go({ v: 'inv' }); }); await p.locator('.invg [data-v=list]').click();

// Items table
await shot('11-items-table');
eq('columns', (await p.locator('.ittab th:visible').allInnerTexts()).map(x => x.trim()), ['Item ▲', 'SKU', 'Category', 'Vendor', 'Price $', 'Qty.']);
eq('bottom buttons', (await p.locator('.itbar button').allInnerTexts()).map(x => x.replace(/\s+/g, ' ')), ['Advanced Item Search', 'Clear Search Results', 'Modify All List Items', 'Print List', 'Report']);
ok('fits the screen', await ev(() => { const w = document.getElementById('itWrap'); return w.scrollWidth <= w.clientWidth; })); eq('300 rows first', await p.locator('.ittab tbody tr').count(), 300);
await ev(() => { document.getElementById('itWrap').scrollTop = 99999; }); await p.waitForTimeout(200); eq('more rows while scrolling', await p.locator('.ittab tbody tr').count(), 600);
await ev(() => { document.getElementById('itWrap').scrollTop = 9000; }); const top = await ev(() => document.getElementById('itWrap').scrollTop);
await p.locator('.ittab tbody tr').nth(210).click(); eq('row opens the item', await ev(() => S.itemView), 'edit'); await shot('12-item');
eq('side buttons', await p.locator('.iside button').allInnerTexts(), ['Details', 'Pricing & Tax', 'Promo', 'Inventory', 'Purchasing', 'Historical Pricing', 'Historical Cost', 'Delete', 'Duplicate', 'Adjust Stock', 'Print Labels', 'OK — Save', 'Close']);
await p.locator('.iside').getByRole('button', { name: 'Close', exact: true }).click(); ok('Close goes back to the same place', Math.abs(await ev(() => document.getElementById('itWrap').scrollTop) - top) < 60);
await p.locator('.ittab th', { hasText: 'Price' }).click(); await p.locator('.ittab th', { hasText: 'Price' }).click(); ok('dearest first', await ev(() => { const v = [...document.querySelectorAll('.ittab tbody tr')].slice(0, 30).map(r => +r.children[6].textContent); return v.every((x, i) => !i || v[i - 1] >= x); }));
await p.fill('#itemQ', 'grinder'); ok('search', (await txt('.ittab tbody')).includes('Grinder')); await p.locator('[data-a=itemClear]').click(); eq('clear', await ev(() => [S.itemQ, itemFiltered()]), ['', false]);

// Advanced Item Search
await p.locator('[data-a=advOpen]').click(); await shot('13-advanced-search'); await p.selectOption('#avCat', 'Papers'); await p.fill('#avVend', 'midwest'); await tap('Search');
const adv = await ev(() => itemRows().map(x => [x.cat, x.vendor])); ok('category and vendor', adv.length > 0 && adv.every(x => x[0] === 'Papers' && x[1] === 'Midwest Supply')); eq('the table shows the same items', await p.locator('.ittab tbody tr').count(), Math.min(300, adv.length)); await shot('14-search-results');
await p.locator('[data-a=advOpen]').click(); eq('the search is remembered', await ev(() => [document.getElementById('avCat').value, document.getElementById('avVend').value]), ['Papers', 'midwest']); await p.check('#avRe'); await tap('Search'); ok('need to reorder', await ev(() => itemRows().every(needOrder)));
await p.locator('[data-a=itemReport]').click(); ok('report', (await txt('#modal')).includes('Value at cost')); await tap('Close');
await p.locator('[data-a=itemClear]').click(); await p.locator('[data-a=advOpen]').click(); await p.selectOption('#avCat', 'Papers'); await tap('Search');

// Modify All List Items
const was = await ev(() => itemRows().map(x => ({ sku: x.sku, price: x.price, taxes: [...x.taxes], show: x.show }))), others = await ev(() => S.products.filter(x => x.cat !== 'Papers').map(x => x.price + '|' + x.taxes.join()).join());
await p.locator('[data-a=bulkOpen]').click(); ok('says how many', (await txt('.ehead')).includes(was.length + ' items')); await tap0('OK'); ok('nothing filled in: nothing happens', await p.locator('#modal .mbox').count() === 0);
await p.fill('[data-k=price]', '10'); await p.locator('[data-k=priceOp][data-v="+"]').click(); await p.locator('[data-k=priceU][data-v="%"]').click();
const tg = await ev(() => S.settings.taxGroups[0]); await p.locator(`[data-k="tax_${tg.id}"][data-v=n]`).click(); await p.locator('[data-k=t_show][data-v=n]').click(); await shot('15-modify-all');
await tap0('OK'); ok('the changes are listed first', (await txt('#modal')).includes('Price up 10%') && (await txt('#modal')).includes('→ off')); await shot('16-modify-confirm'); await tap(`Change ${was.length} items`); await p.waitForTimeout(150); ok('says it is done', (await txt('#modal')).includes(was.length + ' items changed')); await tap('Done');
const now = await ev(l => l.map(sku => { const x = findSku(sku); return { price: x.price, tax: x.taxes, show: x.show, h: (x.hist || []).length }; }), was.map(x => x.sku));
ok('price up 10%', now.every((x, i) => Math.abs(x.price - Math.round(was[i].price * 110) / 100) < 0.006)); ok('tax off, hidden, history kept', now.every(x => !x.tax.includes(tg.id) && x.show === false && x.h === 1));
eq('no other item was touched', await ev(() => S.products.filter(x => x.cat !== 'Papers').map(x => x.price + '|' + x.taxes.join()).join()), others);
await p.locator('.ittab tbody tr').first().click(); await p.locator('.iside button', { hasText: 'Historical Pricing' }).click(); ok('Historical Pricing', (await txt('.ebody')).includes('Modify All List Items')); await shot('17-historical-pricing'); await p.locator('.iside button', { hasText: 'Historical Cost' }).click(); ok('Historical Cost', (await txt('.ebody')).includes('Cost now'));
await p.locator('footer [data-a=back]').click(); eq('Back from an item is the list', await ev(() => [S.screen, S.itemView]), ['items', 'list']);
await p.locator('[data-a=bulkOpen]').click(); await p.fill('[data-k=price]', '1'); await p.locator('[data-k=priceOp][data-v="-"]').click(); await tap0('OK'); await tap(`Change ${was.length} items`); await p.waitForTimeout(150); await tap('Undo'); await p.waitForTimeout(150);
ok('Undo puts the prices back', (await ev(l => l.map(sku => findSku(sku).price), was.map(x => x.sku))).every((x, i) => Math.abs(x - now[i].price) < 0.006));
await p.locator('[data-a=bulkOpen]').click(); await tap0('Delete'); await p.fill('#ptxt', 'delete'); await tap('OK'); eq('Delete needs the word DELETE', await ev(l => l.filter(findSku).length, was.map(x => x.sku)), was.length);
await ev(() => { A.itemClose(); A.itemClear(); });

// one item: unsaved changes, save, delete
await p.locator('.ittab tbody tr').first().click(); await ev(() => { S.edit.name = 'Changed'; S.edit.price = S.edit.price + 1; S.dirty = true; }); await tap0('Close'); ok('unsaved changes are asked about', (await txt('#modal')).includes('Discard unsaved changes')); await tap('Cancel');
await tap0('OK — Save'); eq('saved, with history', await ev(() => { const x = findSku(S.editOrig); return [x.name, x.hist[x.hist.length - 1].why]; }), ['Changed', 'Item screen']);
await tap0('Delete'); await tap('Delete'); ok('after Delete the list is back', await p.locator('.ittab').isVisible());

// Reactivate and Count
await ev(() => { S.products[3].discontinued = true; A.go({ v: 'inv' }); }); await p.locator('.invg button', { hasText: 'Reactivate' }).click(); eq('only discontinued items', await p.locator('.ittab tbody tr').count(), 1); await p.locator('[data-a=reactAll]').click(); await tap('Reactivate'); eq('reactivated', await ev(() => S.products[3].discontinued), false);
await ev(() => A.go({ v: 'inv' })); await p.locator('.invg button', { hasText: 'Count' }).click(); const c0 = await ev(() => countRows().slice(0, 2).map(x => [x.sku, x.stock]));
await p.locator('.cnti').nth(0).fill(String(c0[0][1] + 3)); await p.locator('.cnti').nth(1).fill(String(c0[1][1])); eq('difference shows', await p.locator('.cntd').nth(0).innerText(), '+3'); await shot('18-count');
await p.locator('[data-a=cntSave]').click(); ok('says what will change', (await txt('#modal')).includes('1 will change')); await tap('Save Count'); await p.waitForTimeout(100);
eq('stock set and logged', await ev(c => { const l = S.invlog[S.invlog.length - 1]; return [findSku(c[0][0]).stock, l.sku, l.change, l.reason, S.invlog.length]; }, c0), [c0[0][1] + 3, c0[0][0], 3, 'Count correction', 1]);

// Trivedi account link: the boxes are read before the screen is redrawn
await ev(() => { window.__got = null; posAPI.acctSignIn = async o => { window.__got = o; return { ok: false, error: 'Wrong password' }; }; posAPI.lanState = async () => ({ acct: {} }); S.lan = { acct: {} }; S.screen = 'settings'; S.setTab = 'tablets'; render(); });
if (await p.locator('#acUser').count()) { await p.fill('#acUser', 'sample.owner'); await p.fill('#acPw', 'not-a-real-password'); await p.locator('[data-a=acctLink]').click(); await p.waitForTimeout(100);
  eq('user name and password reach the sign-in', await ev(() => window.__got), { username: 'sample.owner', password: 'not-a-real-password' }); eq('user name stays, password is not kept', await ev(() => [document.getElementById('acUser').value, document.getElementById('acPw').value, S.acctErr]), ['sample.owner', '', 'Wrong password']); }
else ok('account box', false);
// the column on the right of the register: the store arranges it too
await ev(() => { S.user = S.users[0]; S.cart = newCart(); S.screen = 'register'; render(); });
const sideNames = () => p.locator('.reg > .side button').allInnerTexts();
eq('standard right side, as it always was', await sideNames(), ['Pay', 'Find Items', 'Misc. Sale', 'Card Fee', 'Discounts', 'Hold Sale', 'Get Held', 'Refund', 'Cash Payout', 'Clear All']);
eq('same actions as before', await ev(() => [...document.querySelectorAll('.reg > .side button')].map(x => x.dataset.a)), ['goPay', 'find', 'misc', 'fee', 'disc', 'save', 'get', 'goRefund', 'payout', 'clear']);
await ev(() => { S.screen = 'settings'; S.setTab = 'paybtns'; render(); }); await p.locator('.pbg.pb-side').scrollIntoViewIfNeeded(); await shot('19-right-side-buttons');
await p.locator('.pbg.pb-side button', { hasText: 'Hold Sale' }).click(); await tap('Remove');
await p.locator('.pbg.pb-side button', { hasText: 'Get Held' }).click(); await tap('Remove');
await p.locator('.pbg.pb-side .pbadd').click(); ok('no payment types offered for the side', !(await txt('#modal')).includes('Payment types')); await shot('20-right-side-add'); await tap('Reprint Receipt');
await p.locator('.pbg.pb-side button', { hasText: 'Refund' }).click(); await tap('Rename'); await p.fill('#ptxt', 'Returns'); await tap('OK'); await p.locator('.pbcol button.red').click(); await tap('Done');
await p.locator('.pbg.pb-side button', { hasText: 'Pay' }).first().click(); await tap('Remove'); ok('Pay cannot be removed', (await ev(() => document.getElementById('toast').textContent)).includes('Pay always stays')); await tap('Done');
await ev(() => { S.screen = 'register'; render(); });
eq('right side after the changes', await sideNames(), ['Pay', 'Find Items', 'Misc. Sale', 'Card Fee', 'Discounts', 'Returns', 'Cash Payout', 'Clear All', 'Reprint Receipt']);
ok('Returns is red and still opens the refund', await ev(() => { const x = [...document.querySelectorAll('.reg > .side button')].find(b => b.textContent === 'Returns'); return x.classList.contains('red') && x.dataset.a === 'goRefund'; }));
await shot('21-register-own-right-side');
await p.locator('.reg > .side button', { hasText: 'Reprint Receipt' }).click(); await p.waitForSelector('.rpl.first'); ok('an added button works from the side', true); await tap('Close');
await ev(() => { S.settings.btns = { ...S.settings.btns, side: [{ k: 'a:find' }] }; S.screen = 'register'; render(); }); eq('a saved list with no Pay still shows Pay', (await sideNames())[0], 'Pay');
await add(); await p.locator('.reg > .side button', { hasText: 'Pay' }).click(); eq('Pay opens the Pay screen', await ev(() => S.screen), 'pay'); eq('on the Pay screen it is Register', (await p.locator('.pay > .side button').allInnerTexts())[0], 'Register');
await ev(() => { S.screen = 'settings'; S.setTab = 'paybtns'; render(); }); await p.locator('[data-a=pbReset][data-w=side]').click(); await tap('Put back'); eq('Back to standard', await ev(() => pbList('side').length), 10);

eq('no page errors', errs, []); await b.close(); console.log(n + ' checks passed');
