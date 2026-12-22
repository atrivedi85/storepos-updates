// End-to-end test of the recovery-code step (made-up people). The website keeps no copy of anybody's books key.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/keys-e2e.mjs [screenshot-folder]
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
const PW = 'correct horse battery', NEW = 'a brand new password';
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('PASS ' + m); };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main');
async function person(username, name, admin) {
  const nv = await V.newVault(PW), u = { username, email: username, name, admin, apps: { books: true }, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: 'fixture' } };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u); return nv;
}
const keys = {};
for (const [u, n, a] of [['owner@example.com', 'Sam Owner', true], ['maria@example.com', 'Maria Baker', false], ['lee@example.com', 'Lee Painter', false], ['dev@example.com', 'Dev Florist', false]]) keys[u] = await person(u, n, a);
// put someone back to how they are today: no saved code, the website holds the old copy of their key
async function asToday(username) {
  const c = L.cfg(); c.escrowKey = c.escrowKey || crypto.randomBytes(32).toString('hex'); L.setCfg(c);
  const iv = crypto.randomBytes(12), k = await crypto.webcrypto.subtle.importKey('raw', Buffer.from(c.escrowKey, 'hex'), 'AES-GCM', false, ['encrypt']);
  const raw = await crypto.webcrypto.subtle.exportKey('raw', keys[username].dek);
  const u = L.findUser(username); delete u.noCopy; u.escrow = { iv: iv.toString('base64'), ct: Buffer.from(await crypto.webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, raw)).toString('base64') }; L.saveUser(u);
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
async function device(phone) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] } : { viewport: { width: 1280, height: 860 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  return { ctx, page };
}
const shot = async (page, name) => { if (!OUT) return; await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await page.waitForTimeout(200); await page.screenshot({ path: path.join(OUT, 'keys-' + name + '.png'), fullPage: true }); };
const signIn = async (page, u, pw, next = '/books/') => { await page.goto(h.url + '/signin?next=' + encodeURIComponent(next)); await page.locator('#user').fill(u); await page.locator('#pw').fill(pw); await page.locator('#go').click(); };
const opened = page => page.waitForFunction(() => window.ledgerDeskApp && window.ledgerDeskApp.views.scan && document.getElementById('coSwitch'));
const step = (page, name) => page.locator('.ldk[data-step="' + name + '"]').waitFor();
const codeOn = async page => (await page.locator('#ldkCode').innerText()).replace(/[^A-Z2-9]/g, '').match(/.{5}/g).join('-');
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function typeBack(page, code, wrong) {
  const groups = code.split('-');
  for (let n = 0; n < 2; n++) {
    const label = await page.locator('.ldk-two label').nth(n).innerText(), g = Number(/\d/.exec(label)[0]) - 1;
    await page.locator('[data-g="' + n + '"]').fill(wrong ? 'ZZZZZ' : groups[g].toLowerCase());
  }
}
const booksText = page => page.evaluate(() => JSON.stringify(window.ledgerDeskApp.S));

try {
  // ---------- everyone has books ----------
  for (const [u, co] of [['maria@example.com', 'Maria Sample Bakery'], ['lee@example.com', 'Lee Sample Painting'], ['dev@example.com', 'Dev Sample Flowers']]) {
    const { ctx, page } = await device(false);
    await signIn(page, u, PW); await opened(page);
    await page.evaluate(name => { const a = window.ledgerDeskApp; a.S.company = name; a.save(); a.render(); }, co);
    await page.evaluate(() => window.ledgerServer.flushed()); await ctx.close();
    await asToday(u);
  }
  await asToday('owner@example.com');

  // ---------- next sign-in on a phone ----------
  for (const [u, phone, tag] of [['maria@example.com', true, 'phone'], ['lee@example.com', false, 'desktop']]) {
    const { ctx, page } = await device(phone);
    await signIn(page, u, PW); await step(page, 'show');
    ok(await page.locator('[data-k="next"]').isDisabled(), tag + ': cannot continue before saving the code');
    ok((await page.locator('.ldk').innerText()).includes('If you forget your password and lose your recovery code, nobody can recover your books, not even us.') && await noSideways(page), tag + ': the plain warning is on the screen, nothing sideways');
    ok(!!L.findUser(u).escrow, tag + ': nothing erased yet');
    const code = await codeOn(page);
    await shot(page, '1-code-' + tag);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-k="save"]').click()]);
    const file = fs.readFileSync(await download.path(), 'utf8');
    ok(file.includes(code) && file.includes(u) && file.includes('nobody can recover your books'), tag + ': the downloaded file has the code, the sign-in name and the warning');
    await page.locator('[data-k="copy"]').click();
    ok(await page.evaluate(() => navigator.clipboard.readText()) === code, tag + ': Copy copies the code');
    await page.evaluate(() => { window.printed = 0; window.print = () => { window.printed++; }; });
    await page.locator('[data-k="print"]').click();
    ok(await page.evaluate(() => window.printed === 1) && (await page.locator('#ldPrint').textContent()).includes(code), tag + ': Print prints a sheet with the code');
    await page.emulateMedia({ media: 'print' });
    ok(await page.locator('#ldPrint').isVisible() && !(await page.locator('.ldk').isVisible()), tag + ': the printed page shows only the sheet');
    if (phone) await shot(page, '1b-printed-sheet');
    await page.emulateMedia({ media: 'screen' });
    await page.locator('[data-k="next"]').click(); await step(page, 'confirm');
    ok(!(await page.locator('body').innerText()).includes(code.split('-')[0]) && !(await page.locator('#ldPrint').count()), tag + ': the code is not on the typing screen');
    await typeBack(page, code, true); await page.locator('[data-k="finish"]').click();
    await page.getByRole('alert').getByText(/doesn't match/).waitFor();
    ok(!!L.findUser(u).escrow, tag + ': a wrong answer erases nothing');
    await typeBack(page, code); await shot(page, '2-type-back-' + tag);
    await page.locator('[data-k="finish"]').click(); await step(page, 'done');
    ok(!L.findUser(u).escrow && L.findUser(u).noCopy, tag + ': the website copy is erased');
    ok((await page.locator('.ldk').innerText()).includes('Only you can open your books.'), tag + ': says only you can open your books');
    await shot(page, '3-done-' + tag);
    await page.locator('[data-k="ok"]').click(); await opened(page);
    ok((await booksText(page)).includes('Sample'), tag + ': the books open');
    keys[u].code = code; await ctx.close();
  }

  // ---------- a second device ----------
  { const { ctx, page } = await device(false);
    await signIn(page, 'maria@example.com', PW); await opened(page);
    ok((await booksText(page)).includes('Maria Sample Bakery') && !(await page.locator('.ldk').count()), 'second device: opens with just the password, not asked again'); await ctx.close(); }

  // ---------- already signed in (never sees the sign-in page again): asked when Ledger Desk opens ----------
  { const { ctx, page } = await device(true);
    const u = 'dev@example.com', row = L.findUser(u); delete row.escrow; row.noCopy = { at: 'fixture' }; L.saveUser(row);
    await signIn(page, u, PW); await opened(page); await asToday(u);
    await page.reload(); await step(page, 'show');
    ok(await noSideways(page), 'signed-in phone: asked when Ledger Desk opens');
    await shot(page, '1c-code-already-signed-in-phone');
    await page.locator('[data-k="out"]').click(); await page.waitForURL(/signin/);
    ok(!!L.findUser(u).escrow, 'signing out instead keeps everything as it was'); await ctx.close(); }

  // ---------- the owner sees only a count ----------
  { const { ctx, page } = await device(false);
    const owner = L.findUser('owner@example.com'); delete owner.escrow; owner.noCopy = { at: 'fixture' }; L.saveUser(owner);
    await signIn(page, 'owner@example.com', PW, '/account'); await page.locator('#codeCount').waitFor();
    ok((await page.locator('#codeCount').innerText()).startsWith('1 person has not saved a recovery code yet.'), 'owner, My account: a count only');
    ok((await page.locator('#whoOpens').innerText()).includes('Only you can open your books.'), 'My account says who can open the books');
    await page.locator('#codeCount').scrollIntoViewIfNeeded(); await page.locator('#peopleCard').screenshot(OUT ? { path: path.join(OUT, 'keys-4-owner-count-desktop.png') } : {});
    await page.setViewportSize({ width: 390, height: 844 }); await page.locator('#codeCount').scrollIntoViewIfNeeded(); if (OUT) await page.screenshot({ path: path.join(OUT, 'keys-4-owner-count-phone.png') });
    await ctx.close(); }

  // ---------- forgot the password, has the code (e-mail link) ----------
  const link = username => { const t = crypto.randomBytes(32).toString('hex'); L.sql.exec('INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)', crypto.createHash('sha256').update(t).digest('hex'), username, 'reset', Date.now() + 6e5); return h.url + '/signin?reset=' + t + '&next=%2Fbooks%2F'; };
  for (const [u, phone, tag] of [['maria@example.com', true, 'phone'], ['lee@example.com', false, 'desktop']]) {
    const { ctx, page } = await device(phone);
    await page.goto(link(u)); await page.locator('#rPw').fill(NEW); await page.locator('#rPw2').fill(NEW);
    ok((await page.locator('#f').innerText()).includes('recovery code, which comes next'), tag + ': the reset page says the code is needed');
    await page.locator('#go').click(); await page.locator('#rCode').waitFor();
    ok(!(await page.locator('#rPw').isVisible()), tag + ': not asked to choose a password twice');
    await page.locator('#rCode').fill('AAAAA-BBBBB-CCCCC-DDDDD-EEEEE'); await page.locator('#go').click();
    await page.getByRole('alert').getByText(/isn't right/).waitFor();
    await page.locator('#rCode').fill(keys[u].code); await shot(page, '5-forgot-with-code-' + tag);
    await page.locator('#go').click(); await opened(page);
    ok((await booksText(page)).includes('Sample'), tag + ': the code opens the books after a reset'); await ctx.close();
  }

  // ---------- forgot the password and lost the code ----------
  for (const [u, phone, tag] of [['maria@example.com', true, 'phone'], ['lee@example.com', false, 'desktop']]) {
    const { ctx, page } = await device(phone), before = L.one('SELECT file, owner FROM companies WHERE owner=?', u), text = L.getBlob('books:' + before.file);
    await page.goto(link(u)); await page.locator('#rPw').fill(NEW + '2'); await page.locator('#rPw2').fill(NEW + '2'); await page.locator('#go').click(); await page.locator('#lost').waitFor();
    await shot(page, '6-locked-without-code-' + tag);
    await page.locator('#lost').click(); await page.locator('#lostGo').waitFor();
    ok((await page.locator('#f').innerText()).includes('They were not deleted'), tag + ': says the old books are locked, not deleted');
    ok(L.getBlob('books:' + before.file) === text && L.one('SELECT owner FROM companies WHERE file=?', before.file).owner.startsWith('#locked:'), tag + ': the old books are still there');
    await shot(page, '7-old-books-set-aside-' + tag);
    await page.locator('#lostGo').click(); await step(page, 'show');
    const code = await codeOn(page); await page.locator('[data-k="copy"]').click(); await page.locator('[data-k="next"]').click(); await typeBack(page, code);
    await page.locator('[data-k="finish"]').click(); await step(page, 'done'); await page.locator('[data-k="ok"]').click(); await opened(page);
    ok(!(await booksText(page)).includes('Sample Bakery') && L.findUser(u).noCopy, tag + ': the account works again with empty books and a new code');
    // ---------- a new code later, from Ledger Desk ----------
    if (!phone) {
      await page.locator('#wRec').click(); await step(page, 'show');
      const next = await codeOn(page); await page.locator('[data-k="copy"]').click(); await page.locator('[data-k="next"]').click(); await typeBack(page, next);
      await page.locator('[data-k="pw"]').fill(NEW + '2'); await page.locator('[data-k="finish"]').click(); await step(page, 'done'); await page.locator('[data-k="ok"]').click();
      await V.unlockWithRecovery(L.findUser(u).vault, next);
      await assert.rejects(V.unlockWithRecovery(L.findUser(u).vault, code));
      ok(true, 'New recovery code in Ledger Desk: the new one opens, the old one no longer does');
    }
    await ctx.close();
  }
  ok(!errors.length, 'no errors on any page: ' + errors.join(' | '));
  console.log('\nALL ' + passed + ' CHECKS PASSED');
} catch (e) {
  console.log('FAIL ' + e.message); process.exitCode = 1;
} finally {
  await browser.close(); h.close(); setTimeout(() => process.exit(), 100);
}
