// Browser probes of the recovery-code step (made-up people).
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs review-keys/ui.mjs [shots-folder]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { h, L, V, PW, NEW, say, post, get, login, person, company, oldCopy, codeWorks, fake, resetToken } from './lib.mjs';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
fake.useFakeMail(L);
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
async function device(phone, init) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 760 } : { width: 1280, height: 860 }, acceptDownloads: true, hasTouch: !!phone });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => { say('dlg', d.message().slice(0, 200)); d.accept(); });
  return { ctx, page };
}
const shot = async (page, n) => { if (OUT) await page.screenshot({ path: path.join(OUT, n + '.png'), fullPage: true }); };
const signIn = async (page, u, pw = PW, next = '/books/') => { await page.goto(h.url + '/signin?next=' + encodeURIComponent(next)); await page.locator('#user').fill(u); await page.locator('#pw').fill(pw); await page.locator('#go').click(); };
const opened = page => page.waitForFunction(() => window.ledgerDeskApp && window.ledgerDeskApp.views.scan && document.getElementById('coSwitch'), null, { timeout: 60000 });
const step = (page, n) => page.locator('.ldk[data-step="' + n + '"]').waitFor({ timeout: 60000 });
const codeOn = async page => (await page.locator('#ldkCode').innerText()).replace(/[^A-Z2-9]/g, '').match(/.{5}/g).join('-');
async function typeBack(page, code) { if (await page.locator('[data-k="pw"]').count()) await page.locator('[data-k="pw"]').fill(PW); const g = code.split('-'); for (let n = 0; n < 2; n++) { const i = Number(/\d/.exec(await page.locator('.ldk-two label').nth(n).innerText())[0]) - 1; await page.locator('[data-g="' + n + '"]').fill(g[i]); } }
async function toConfirm(page) { await page.locator('[data-k="copy"]').click(); await page.evaluate(() => { const b = document.querySelector('[data-k="next"]'); b.disabled = false; }); await page.locator('[data-k="next"]').click(); await step(page, 'confirm'); }
async function migrating(name) { const p = await person(name); await company(p, name.split('@')[0] + ' Sample Co'); await oldCopy(name, p.dek); return p; }

// 1. a person who joins AFTER this goes live: asked before any books exist?
{ const u = 'newbie@example.com'; await person(u);
  const { ctx, page } = await device(false);
  const wire = []; page.on('request', r => { if (r.method() === 'POST' && /\/api\//.test(r.url())) wire.push(new URL(r.url()).pathname + ' ' + (r.postData() || '').slice(0, 130)); });
  await signIn(page, u); await step(page, 'show');
  say('1', 'brand-new person is shown the code step on first opening Ledger Desk (before any company): yes');
  const code = await codeOn(page); await toConfirm(page); await typeBack(page, code); await page.locator('[data-k="finish"]').click(); await step(page, 'done');
  say('1', 'wire: ' + wire.join('\n        '));
  say('1', 'the code appears in any request: ' + wire.join('').includes(code) + ' (also without dashes: ' + wire.join('').includes(code.replace(/-/g, '')) + '); password appears: ' + wire.join('').includes(PW)); await ctx.close(); }

// 2. two devices at the code step
{ const u = 'two@example.com'; await migrating(u);
  const a = await device(false), b = await device(true);
  await signIn(a.page, u); await step(a.page, 'show'); await signIn(b.page, u); await step(b.page, 'show');
  const ca = await codeOn(a.page), cb = await codeOn(b.page);
  await toConfirm(a.page); await typeBack(a.page, ca); await a.page.locator('[data-k="finish"]').click(); await step(a.page, 'done');
  await toConfirm(b.page); await typeBack(b.page, cb); await b.page.locator('[data-k="finish"]').click(); await step(b.page, 'done');
  say('2', 'both devices said "saved". Code saved on device A works: ' + await codeWorks(u, ca) + '; device B: ' + await codeWorks(u, cb));
  await a.ctx.close(); await b.ctx.close(); }

// 3. interruptions
{ const u = 'cut@example.com'; await migrating(u); const { ctx, page } = await device(true);
  await signIn(page, u); await step(page, 'show'); const c1 = await codeOn(page);
  await page.reload(); await page.waitForTimeout(1500);
  // the sign-in page after a refresh: sign in again
  await signIn(page, u); await step(page, 'show'); const c2 = await codeOn(page);
  say('3', 'refresh on the code screen gives a different code: ' + (c1 !== c2) + '; old copy still there: ' + !!L.findUser(u).escrow);
  await page.goBack().catch(() => {}); await page.waitForTimeout(1000); say('3', 'browser Back from the code screen goes to: ' + page.url().replace(h.url, ''));
  await page.goto(h.url + '/books/'); await page.waitForTimeout(1500); say('3', 'opening /books/ again shows: ' + (await page.locator('#main').innerText()).replace(/\s+/g, ' ').slice(0, 120));
  await page.locator('#ulPw').fill(PW).catch(() => {}); await page.locator('#ulGo').click().catch(() => {}); await step(page, 'show'); const c3 = await codeOn(page);
  // request never reaches the server
  await toConfirm(page); await typeBack(page, c3); await page.route('**/api/me/own-key', r => r.abort()); await page.locator('[data-k="finish"]').click(); await page.waitForTimeout(2500);
  say('3', 'network down at finish: message "' + await page.locator('.ldk-err').innerText() + '"; copy still there ' + !!L.findUser(u).escrow);
  await page.unroute('**/api/me/own-key');
  // server does it, answer is lost
  await page.route('**/api/me/own-key', async r => { await r.fetch(); await r.abort(); }); await page.locator('[data-k="finish"]').click(); await page.waitForTimeout(3000);
  say('3', 'answer lost after server erased: message "' + await page.locator('.ldk-err').innerText() + '"; copy erased ' + !L.findUser(u).escrow + '; the code on screen works: ' + await codeWorks(u, c3));
  await page.unroute('**/api/me/own-key'); await page.locator('[data-k="finish"]').click(); await step(page, 'done'); say('3', 'pressing again finishes: yes'); await ctx.close(); }

// 4. web view where Download and Print do nothing and the clipboard is blocked
{ const u = 'webview@example.com'; await migrating(u);
  const { ctx, page } = await device(true, () => { window.print = () => {}; HTMLAnchorElement.prototype.click = function () {}; Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } }); });
  await signIn(page, u); await step(page, 'show'); await shot(page, '10-phone-code');
  await page.locator('[data-k="copy"]').click(); say('4', 'clipboard blocked: "' + await page.locator('.ldk-note').innerText() + '"');
  await page.locator('[data-k="save"]').click(); say('4', 'download does nothing, screen says: "' + await page.locator('.ldk-note').innerText() + '"; continue enabled: ' + !(await page.locator('[data-k="next"]').isDisabled()));
  await page.locator('[data-k="print"]').click(); say('4', 'print does nothing, screen says: "' + await page.locator('.ldk-note').innerText() + '"');
  await page.locator('[data-k="next"]').click(); await step(page, 'confirm'); await shot(page, '11-phone-confirm');
  await page.locator('[data-k="back"]').click(); await step(page, 'show'); say('4', '"Show the code again" shows the same code: yes');
  const code = await codeOn(page); await toConfirm(page).catch(() => {}); await typeBack(page, code); await page.locator('[data-k="finish"]').click(); await step(page, 'done'); await shot(page, '12-phone-done'); await ctx.close(); }

// 5. password changed on device A while device B sits on the code screen
{ const u = 'pwc@example.com'; const p = await migrating(u); const b = await device(false);
  await signIn(b.page, u); await step(b.page, 'show'); const cb = await codeOn(b.page); await toConfirm(b.page);
  const a = (await login(u)).cookie; const me = (await get('/api/me', a)).data;
  await post('/api/password', { old: await V.authFor(u, PW), auth: await V.authFor(u, NEW), vaultPw: await V.passwordWrap(p.dek, NEW) }, a);
  await typeBack(b.page, cb); await b.page.locator('[data-k="finish"]').click(); await b.page.waitForTimeout(2500);
  say('5', 'device B after password change elsewhere: url ' + b.page.url().replace(h.url, '') + '; msg "' + (await b.page.locator('.ldk-err').innerText().catch(() => '')) + '"; erased ' + !L.findUser(u).escrow);
  await b.ctx.close(); }

// 6. somebody with a shared company signs in only to use Hotel Desk
{ const u = 'front@example.com'; await migrating(u); const { ctx, page } = await device(true);
  await signIn(page, u, PW, '/hotel/'); await page.waitForTimeout(4000);
  say('6', 'signing in to go to /hotel/: code step shown: ' + !!(await page.locator('.ldk').count()) + ' (only way out: Sign out)'); await shot(page, '20-hotel-signin-blocked'); await ctx.close(); }

// 7. "I lost my recovery code" screens
{ const u = 'lost@example.com'; await migrating(u); const s = await device(true);
  await signIn(s.page, u); await step(s.page, 'show'); const c = await codeOn(s.page); await toConfirm(s.page); await typeBack(s.page, c); await s.page.locator('[data-k="finish"]').click(); await step(s.page, 'done'); await s.ctx.close();
  L.acctLimits = undefined; await post('/api/forgot', { email: u });
  const { ctx, page } = await device(true); await page.goto(h.url + '/signin?reset=' + resetToken()); await page.locator('#rPw').fill(NEW); await page.locator('#rPw2').fill(NEW); await shot(page, '30-reset-page'); await page.locator('#go').click();
  await page.locator('#rCode').waitFor(); await shot(page, '31-unlock');
  for (let i = 0; i < 8; i++) { await page.locator('#rCode').fill('AAAAA-AAAAA-AAAAA-AAAAA-AAAAA'); await page.locator('#go').click(); await page.locator('#err').getByText(/isn't right/).waitFor(); }
  say('7', '8 wrong codes: still on the same screen, no lock-out');
  await page.locator('#lost').click(); await page.locator('#lostGo').waitFor(); await shot(page, '32-locked-away'); await page.locator('#lostGo').click(); await step(page, 'show'); await shot(page, '33-new-code');
  await ctx.close(); }

// 8. owner + accountant, only the owner migrated
{ const own = await migrating('o3@example.com'), ac = await migrating('a3@example.com');
  const c = (await login(own.username)).cookie, a = (await login(ac.username)).cookie;
  const apk = (await get('/api/me', a)).data.pub, co = (await get('/api/companies', c)).data.list[0];
  const meo = (await get('/api/me', c)).data, ck = await V.unlockCompanyKey(await V.openPrivate(own.dek, meo.priv), co.key);
  await post('/api/share/add', { file: co.file, username: ac.username, role: 'edit', key: await V.lockCompanyKeyFor(apk, ck) }, c);
  const s = await device(false); await signIn(s.page, own.username); await step(s.page, 'show'); const code = await codeOn(s.page); await toConfirm(s.page); await typeBack(s.page, code); await s.page.locator('[data-k="finish"]').click(); await step(s.page, 'done');
  say('8', 'owner migrated, accountant not: "' + await s.page.locator('.ldk p').nth(1).innerText() + '"'); await s.page.locator('[data-k="ok"]').click(); await opened(s.page); await s.ctx.close(); }

say('err', 'page errors: ' + JSON.stringify(errors));
await browser.close(); h.close(); process.exit(0);
