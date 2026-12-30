// Phone QA fixes, checked in a real browser (made-up company and numbers).
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/qa-phone-e2e.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
const PW = 'correct horse battery';
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('PASS ' + m); };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
for (const [u, name, admin] of [['tester@example.com', 'Test Owner', true], ['pat@example.com', 'Pat Sample', false]]) {
  const nv = await V.newVault(PW), user = { username: u, email: u, name, admin, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(user, await V.authFor(u, PW)); ledger.setRec(user, await V.recAuthFor(u, nv.recovery)); ledger.saveUser(user);
}
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const phone = async () => (await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, colorScheme: 'dark' }));
const signin = async (page, next, user) => {
  await page.goto(h.url + '/signin?next=' + encodeURIComponent(next));
  await page.locator('#user').fill(user); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await page.waitForURL(u => !/signin|books\/login/.test(u.href), { timeout: 20000 });
};

{ // sign-in card and My account
  const c = await phone(), page = await c.newPage();
  await page.goto(h.url + '/signin');
  ok((await page.locator('#user').boundingBox()).height >= 44, 'sign-in boxes are tall enough to tap');
  await signin(page, '/account', 'pat@example.com');
  await page.waitForSelector('#myApps .appnm');
  ok(await page.evaluate(() => [...document.querySelectorAll('#myApps .appnm')].every(e => e.getBoundingClientRect().width >= 150)), 'My account: app names have room');
  ok((await page.locator('#y').innerText()) === String(new Date().getFullYear()), 'My account: the year shows in the footer');
  await c.close();
}
{ // Ledger Desk
  const c = await phone(), page = await c.newPage();
  await signin(page, '/books/', 'tester@example.com');
  await page.waitForFunction(() => window.ledgerDeskApp);
  // a window with a very long choice in it, the way Edit transaction has one
  const fit = await page.evaluate(() => {
    const d = document.createElement('div'); d.className = 'modal-card'; d.style.cssText = 'position:fixed;left:16px;top:0;width:328px';
    d.innerHTML = '<div class="grid" style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><label class="field"><select><option>Business Checking with a very very long account name 1234567890</option></select></label><label class="field"><input></label></div>';
    document.querySelector('.workspace').append(d);
    const out = [d.scrollWidth <= d.clientWidth, getComputedStyle(d.querySelector('input')).backgroundColor]; d.remove(); return out;
  });
  ok(fit[0], 'a window with a long account name stays inside the phone screen');
  ok(fit[1] !== 'rgb(255, 255, 255)' && fit[1] !== 'rgba(0, 0, 0, 0)', 'a box with no type is styled like the others (' + fit[1] + ')');
  await c.close();
}
{ // the phone's Back button (S18) closes what is open, then goes back a screen; only then does it leave
  const c = await phone(), page = await c.newPage();
  await page.goto(h.url + '/signin');
  await signin(page, '/books/', 'tester@example.com');
  await page.waitForFunction(() => window.ledgerDeskApp && document.getElementById('navAdd'));
  await page.waitForTimeout(1200);
  const view = () => page.evaluate(() => window.ledgerDeskApp.view);
  const sheet = () => page.locator('#phSheet[open]').count();
  const back = async () => { await page.goBack().catch(() => {}); await page.waitForTimeout(500); };
  const home = await view();
  await page.locator('[data-mobile-view="register"]').tap(); await page.waitForTimeout(300);
  await page.locator('#navAdd').tap(); await page.waitForSelector('#phSheet[open]');
  await back();
  ok(await sheet() === 0 && await view() === 'register' && /\/books\//.test(page.url()), 'Back closes the Add sheet and stays on the screen');
  await page.locator('#navAdd').tap(); await page.locator('#phSheet [data-add="expense"]').tap(); await page.waitForSelector('#modal:not([hidden])'); await page.waitForTimeout(400);
  await back();
  ok(await page.locator('#modal:not([hidden])').count() === 0 && await view() === 'register', 'Back closes a window');
  await page.locator('#navToggle').tap(); await page.waitForTimeout(400);
  await back();
  ok(await page.locator('#navBackdrop:not([hidden])').count() === 0 && await view() === 'register', 'Back closes More');
  await page.locator('#navAdd').tap(); await page.locator('#phSheet [data-close]').tap(); await page.waitForTimeout(500);
  await back();
  ok(await view() === home, 'after closing with its own button, one Back goes to the screen before (' + home + ')');
  await page.locator('[data-mobile-view="reports"]').tap(); await page.waitForTimeout(300);
  await page.locator('[data-mobile-view="register"]').tap(); await page.waitForTimeout(300);
  await back(); ok(await view() === 'reports', 'Back walks back through the screens');
  await back(); ok(await view() === home, 'and ends at the first screen');
  await c.close();
}
{ // upright tablet (N5): every column of the invoice list is on the screen
  const c = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, colorScheme: 'dark' }), page = await c.newPage();
  await signin(page, '/books/', 'tester@example.com');
  await page.waitForFunction(() => window.ledgerDeskApp);
  await page.evaluate(() => window.ledgerDeskApp.go('salesInvoices'));
  const cut = await page.evaluate(() => {
    const body = document.querySelector('.biz-list tbody');
    body.innerHTML = '<tr><td><button class="btn sm">INV-000123</button></td><td>12/21/2026</td><td>Sunrise Sample Market</td><td>Partly paid</td><td class="num">$12,345.67</td><td class="num">$12,345.67</td></tr>';
    const w = document.querySelector('.biz-list'); return w.scrollWidth - w.clientWidth;
  });
  ok(cut <= 1, 'tablet: the invoice list is not cut off on the right (' + cut + 'px)');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await c.close();
}
await browser.close(); await h.close?.();
console.log(passed + ' checks passed');
process.exit(0);
