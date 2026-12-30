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
// PICS_DARK=1: the device is set to dark (the pictures); without it the device is light, to show the key windows stay dark anyway
const scheme = process.env.PICS_DARK ? { colorScheme: 'dark' } : {};
const DARK = 'rgb(19, 32, 51)', bg = (page, sel) => page.locator(sel).evaluate(e => getComputedStyle(e).backgroundColor);
async function device(phone) {
  const ctx = await browser.newContext({ ...scheme, ...(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] } : { viewport: { width: 1280, height: 860 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] }) });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  return { ctx, page };
}
const shot = async (page, name) => { if (!OUT) return; await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await page.waitForTimeout(200); await page.screenshot({ path: path.join(OUT, 'keys3-' + name + '.png'), fullPage: true }); };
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
const tick = page => page.locator('[data-k="wrote"]').check();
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
    ok(await page.locator('[data-k="next"]').isDisabled(), tag + ': downloading, copying or printing alone does not unlock the button');
    await tick(page); await page.locator('[data-k="next"]').click(); await step(page, 'confirm');
    ok(!(await page.locator('body').innerText()).includes(code.split('-')[0]) && !(await page.locator('#ldPrint').count()), tag + ': the code is not on the typing screen');
    await typeBack(page, code, true); await page.locator('[data-k="finish"]').click();
    await page.getByRole('alert').getByText(/doesn't match/).waitFor();
    ok(!!L.findUser(u).escrow, tag + ': a wrong answer erases nothing');
    await typeBack(page, code); await shot(page, '2-type-back-' + tag);
    await page.locator('[data-k="finish"]').click(); await step(page, 'done');
    ok(!L.findUser(u).escrow && L.findUser(u).noCopy, tag + ': the website copy is erased');
    const done = await page.locator('.ldk').innerText();
    ok(done.includes('The website no longer keeps a copy of your key. A copy existed until ') && !done.includes('Only you'), tag + ': says a copy existed until today, never "only you"');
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
    await page.locator('#codeCount').scrollIntoViewIfNeeded(); await page.locator('#peopleCard').screenshot(OUT ? { path: path.join(OUT, 'keys3-4-owner-count-desktop.png') } : {});
    await page.setViewportSize({ width: 390, height: 844 }); await page.locator('#codeCount').scrollIntoViewIfNeeded(); if (OUT) await page.screenshot({ path: path.join(OUT, 'keys3-4-owner-count-phone.png') });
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
    await page.locator('#lost').click(); await page.locator('#lostYes').waitFor();
    ok((await page.locator('#f').innerText()).includes('empty books'), tag + ': "I lost my code" first stops and explains');
    await page.locator('#lostYes').click(); await page.getByRole('alert').getByText(/Type the word EMPTY/).waitFor();
    ok(L.one('SELECT owner FROM companies WHERE file=?', before.file).owner === u, tag + ': one mistaken tap changes nothing');
    await page.locator('#lostBack').click(); await page.locator('#rCode').waitFor(); await page.locator('#lost').click();
    await shot(page, '6b-lost-are-you-sure-' + tag);
    await page.locator('#lostWord').fill('empty'); await page.locator('#lostYes').click(); await page.locator('#lostGo').waitFor();
    ok((await page.locator('#f').innerText()).includes('They were not deleted'), tag + ': says the old books are locked, not deleted');
    ok(L.getBlob('books:' + before.file) === text && L.one('SELECT owner FROM companies WHERE file=?', before.file).owner.startsWith('#locked:'), tag + ': the old books are still there');
    await shot(page, '7-old-books-set-aside-' + tag);
    await page.locator('#lostGo').click(); await step(page, 'show');
    const code = await codeOn(page); await page.locator('[data-k="copy"]').click(); await tick(page); await page.locator('[data-k="next"]').click(); await typeBack(page, code);
    await page.locator('[data-k="finish"]').click(); await step(page, 'done'); await page.locator('[data-k="ok"]').click(); await opened(page);
    ok(!(await booksText(page)).includes('Sample Bakery') && L.findUser(u).noCopy, tag + ': the account works again with empty books and a new code');
    // ---------- a new code later, from Ledger Desk ----------
    if (!phone) {
      await page.locator('#wRec').click(); await step(page, 'show');
      const next = await codeOn(page); await page.locator('[data-k="copy"]').click(); await tick(page); await page.locator('[data-k="next"]').click(); await typeBack(page, next);
      await page.locator('[data-k="pw"]').fill(NEW + '2'); await page.locator('[data-k="finish"]').click(); await step(page, 'done'); await page.locator('[data-k="ok"]').click();
      await V.unlockWithRecovery(L.findUser(u).vault, next);
      await assert.rejects(V.unlockWithRecovery(L.findUser(u).vault, code));
      ok(true, 'New recovery code in Ledger Desk: the new one opens, the old one no longer does');
    }
    // ---------- the old code turns up again: Company & Backup opens the set-aside books ----------
    const nowPw = NEW + '2', oldSecret = phone ? keys[u].code : NEW;   // the old code on the phone, the old password on the desktop
    await page.evaluate(() => window.ledgerServer.flushed());
    await page.goto(h.url + '/books/'); await opened(page);
    await page.evaluate(() => document.querySelector('[data-view="settings"]').click());
    await page.locator('#setAsidePanel').waitFor(); await page.locator('#setAsidePanel').scrollIntoViewIfNeeded();
    await shot(page, '8-set-aside-panel-' + tag);
    await page.locator('[data-act="saOpen"]').click();
    ok(await page.locator('#saCode').getAttribute('type') === 'password', tag + ': the old code or password is hidden while typing');
    ok(await bg(page, '#modalCard') === DARK && await bg(page, '#setAsidePanel') === DARK, tag + ': the set-aside panel and window are dark');
    await page.locator('#saCode').fill('visible check'); await page.locator('#saShow').click();
    ok(await page.locator('#saCode').getAttribute('type') === 'text' && await page.locator('#saShow').innerText() === 'Hide', tag + ': Show shows it');
    await page.locator('#saShow').click(); ok(await page.locator('#saCode').getAttribute('type') === 'password', tag + ': Hide hides it again');
    await page.locator('#saCode').fill('AAAAA-BBBBB-CCCCC-DDDDD-EEEEE'); await page.locator('#saPw').fill(nowPw); await page.locator('#saGo').click();
    await page.locator('#saErr').getByText(/does not open/).waitFor();
    await page.locator('#saCode').fill(oldSecret); await shot(page, '8b-set-aside-open-' + tag);
    await Promise.all([page.waitForEvent('load'), page.locator('#saGo').click()]); await opened(page);
    ok(L.one('SELECT owner FROM companies WHERE file=?', before.file).owner === u, tag + ': the old company is theirs again');
    const names = await page.evaluate(() => window.ledgerServer.companies().map(c => c.plainName || c.name));
    ok(names.some(n => /Sample/.test(n)), tag + ': and opens in the company list (' + names.join(', ') + ')');
    await ctx.close();
  }
  // ---------- still signed in, but the browser window was closed: the unlock screen ----------
  for (const [phone, tag] of [[true, 'phone'], [false, 'desktop']]) {
    const { ctx, page } = await device(phone);
    await signIn(page, 'owner@example.com', PW); await opened(page);
    await page.evaluate(() => sessionStorage.clear()); await page.reload(); await page.locator('#ulPw').waitFor();
    await shot(page, '12-unlock-' + tag);
    await page.locator('#ulPw').fill(PW); await page.locator('#ulGo').click(); await opened(page);
    ok(true, tag + ': the unlock screen opens the books with the password'); await ctx.close(); }

  // ---------- two devices at once: only one code, and the other screen says so ----------
  { keys['two@example.com'] = await person('two@example.com', 'Tess Twice');
    const first = await device(false), second = await device(true);
    await signIn(first.page, 'two@example.com', PW); await opened(first.page);
    await first.page.evaluate(() => { const a = window.ledgerDeskApp; a.S.company = 'Two Sample Co'; a.save(); a.render(); }); await first.page.evaluate(() => window.ledgerServer.flushed());
    await first.ctx.clearCookies(); await first.page.goto('about:blank');
    await asToday('two@example.com');
    await signIn(second.page, 'two@example.com', PW); await step(second.page, 'show'); const lost = await codeOn(second.page);
    await signIn(first.page, 'two@example.com', PW); await step(first.page, 'show'); const won = await codeOn(first.page);
    await tick(first.page); await first.page.locator('[data-k="next"]').click(); await typeBack(first.page, won); await first.page.locator('[data-k="finish"]').click(); await step(first.page, 'done');
    await step(second.page, 'taken');
    ok((await second.page.locator('.ldk').innerText()).includes('A recovery code was already saved on another device. Use that one.'), 'two devices: the second screen is told plainly');
    ok(!(await second.page.locator('body').innerText()).includes(lost.split('-')[0]) && !(await second.page.locator('#ldkCode').count()), 'two devices: its useless code is gone from the screen');
    await shot(second.page, '9-taken-phone'); await second.page.setViewportSize({ width: 1280, height: 860 }); await shot(second.page, '9-taken-desktop');
    await V.unlockWithRecovery(L.findUser('two@example.com').vault, won); await assert.rejects(V.unlockWithRecovery(L.findUser('two@example.com').vault, lost));
    ok(true, 'two devices: the first code is the one that works');
    await first.ctx.close(); await second.ctx.close(); }

  // ---------- inside another app's web view: no pretend Download or Print ----------
  { const ctx = await browser.newContext({ ...scheme, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 FBAN/FB' });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    await asToday('dev@example.com');
    await signIn(page, 'dev@example.com', PW); await step(page, 'show');
    ok(!(await page.locator('[data-k="save"]').count()) && !(await page.locator('[data-k="print"]').count()), 'inside another app: no Download or Print button that would do nothing');
    ok((await page.locator('.ldk-note').innerText()).includes('inside another app') && await page.locator('[data-k="next"]').isDisabled(), 'inside another app: says to write it down, and waits for that');
    await shot(page, '10-inside-another-app-phone'); await ctx.close(); }

  // ---------- someone you share with starts over: they get back in only if you say yes ----------
  { keys['pat@example.com'] = await person('pat@example.com', 'Pat Owner'); keys['kim@example.com'] = await person('kim@example.com', 'Kim Helper');
    const kim = await device(false); await signIn(kim.page, 'kim@example.com', PW); await opened(kim.page); await kim.ctx.close();
    const pat = await device(false); await signIn(pat.page, 'pat@example.com', PW); await opened(pat.page);
    await pat.page.evaluate(() => { const a = window.ledgerDeskApp; a.S.company = 'Pat Sample Garage'; a.save(); a.render(); });
    await pat.page.evaluate(() => window.ledgerServer.flushed());
    const file = L.one("SELECT file FROM companies WHERE owner='pat@example.com'").file;
    await pat.page.evaluate(f => window.ledgerServer.share.add(f, 'kim@example.com', 'edit'), file); await pat.ctx.close();
    // Kim resets by e-mail and has no code
    const k = await device(false);
    await k.page.goto(link('kim@example.com')); await k.page.locator('#rPw').fill(NEW); await k.page.locator('#rPw2').fill(NEW); await k.page.locator('#go').click();
    await k.page.locator('#lost').click(); await k.page.locator('#lostWord').fill('EMPTY'); await k.page.locator('#lostYes').click(); await k.page.locator('#lostGo').click();
    await step(k.page, 'show'); const code = await codeOn(k.page); await tick(k.page); await k.page.locator('[data-k="next"]').click(); await typeBack(k.page, code); await k.page.locator('[data-k="finish"]').click(); await step(k.page, 'done'); await k.page.locator('[data-k="ok"]').click(); await opened(k.page); await k.ctx.close();
    const member = () => JSON.parse(L.one('SELECT keys FROM companies WHERE file=?', file).keys).members['kim@example.com'];
    const waiting = () => { const m = member(); return !!(m && m.again && !m.key); };
    const o = await device(true); await signIn(o.page, 'pat@example.com', PW); await opened(o.page);
    await o.page.locator('#cYes').waitFor();
    ok((await o.page.locator('#modalCard').innerText()).includes('Kim Helper reset their password. Give them access again?') && waiting(), 'owner is asked; nothing is handed over before the answer');
    ok(await bg(o.page, '#modalCard') === DARK, 'the Give access again window is dark');
    await shot(o.page, '11-give-access-again-phone'); await o.page.setViewportSize({ width: 1280, height: 860 }); await shot(o.page, '11-give-access-again-desktop');
    await o.page.locator('#cNo').click(); await o.page.waitForTimeout(500);
    ok(waiting(), 'saying no (or closing) leaves them out');
    await o.page.reload(); await opened(o.page); await o.page.locator('#cYes').click();
    await o.page.waitForFunction(() => document.getElementById('modal').hidden);
    for (let i = 0; i < 50 && waiting(); i++) await o.page.waitForTimeout(100);
    ok(!waiting() && !!member().key, 'saying yes gives them access again'); await o.ctx.close(); }

  // ---------- inside our own Trivedi app: Copy, Download and Print go through the app's helper (the real shim.js) ----------
  { const shim = fs.readFileSync(new URL('../../android-suite/app/src/main/assets/shim.js', import.meta.url), 'utf8');
    for (const helper of [true, false]) {
      const ctx = await browser.newContext({ ...scheme, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 TrivediApp/1.0.0' });
      if (helper) { await ctx.addInitScript("window.__sent=[];window.TrivediNative={postMessage:m=>window.__sent.push(JSON.parse(m))};window.trivediApp={platform:'android',version:'1.0.0'};window.__trivediTool='ledger';"); await ctx.addInitScript(shim); }
      const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
      await asToday('dev@example.com');
      await signIn(page, 'dev@example.com', PW); await step(page, 'show');
      const has = async k => (await page.locator('[data-k="' + k + '"]').count()) === 1;
      if (!helper) { ok(!(await has('save')) && !(await has('print')), 'Trivedi app without its helper: no Download or Print that might do nothing'); await ctx.close(); continue; }
      ok(await has('save') && await has('print') && await has('copy'), 'Trivedi app: Download, Print and Copy are offered');
      const code = await codeOn(page), sent = t => page.evaluate(t => window.__sent.filter(m => m.t === t).pop(), t);
      await page.locator('[data-k="copy"]').click(); ok((await sent('copy')).text === code, 'Trivedi app: Copy goes to the app clipboard');
      await page.locator('[data-k="save"]').click(); await page.waitForFunction(() => window.__sent.some(m => m.t === 'save'));
      ok(Buffer.from((await sent('save')).data, 'base64').toString().includes(code), 'Trivedi app: Download hands the app a file with the code');
      await page.locator('[data-k="print"]').click(); ok(!!(await sent('print')), 'Trivedi app: Print asks the app to print');
      ok(await page.locator('[data-k="next"]').isDisabled(), 'Trivedi app: Continue still waits for the tick');
      await shot(page, '10b-inside-trivedi-app-phone');
      await tick(page); await page.locator('[data-k="next"]').click(); await step(page, 'confirm');
      await typeBack(page, code, true); await page.locator('[data-k="finish"]').click(); await page.getByRole('alert').getByText(/doesn't match/).waitFor();
      ok(!!L.findUser('dev@example.com').escrow, 'Trivedi app: and for the code typed back');
      await ctx.close();
    } }

  // ---------- signing in for another app is not stopped; a login with no copy at all still is ----------
  { await asToday('dev@example.com');
    const a = await device(true); await signIn(a.page, 'dev@example.com', PW, '/account'); await a.page.waitForURL(/\/account/); await a.page.locator('#whoOpens').waitFor();
    ok(!(await a.page.locator('.ldk').count()) && !!L.findUser('dev@example.com').escrow, 'sign-in for My account: not stopped, nothing erased');
    await a.page.locator('#pOld').fill(PW); await a.page.locator('#pNew').fill('password123'); await a.page.locator('#pNew2').fill('password123'); await a.page.locator('#pSave').click();
    await a.page.getByRole('status').getByText(V.newPasswordProblem('password123', 'dev@example.com')).waitFor();
    ok(L.checkPw(L.findUser('dev@example.com'), await V.authFor('dev@example.com', PW)), 'My account refuses a common new password');
    await a.page.goto(h.url + '/books/'); await step(a.page, 'show'); ok(true, 'and Ledger Desk asks when it opens'); await a.ctx.close();
    const u = L.findUser('dev@example.com'); delete u.escrow; L.saveUser(u);
    const b = await device(true); await signIn(b.page, 'dev@example.com', PW, '/account'); await step(b.page, 'show');
    ok(true, 'no copy and no code: asked at once, wherever they were going'); await b.ctx.close();
    await asToday('dev@example.com');
    const c = await device(true); await c.page.goto(link('dev@example.com')); await c.page.locator('#rPw').fill('password123'); await c.page.locator('#rPw2').fill('password123'); await c.page.locator('#go').click();
    await c.page.getByRole('alert').getByText(V.newPasswordProblem('password123', 'dev@example.com')).waitFor();
    ok(L.checkPw(L.findUser('dev@example.com'), await V.authFor('dev@example.com', PW)), 'the reset link refuses a common new password'); await c.ctx.close(); }

  ok(!errors.length, 'no errors on any page: ' + errors.join(' | '));
  console.log('\nALL ' + passed + ' CHECKS PASSED');
} catch (e) {
  console.log('FAIL ' + e.message); process.exitCode = 1;
} finally {
  await browser.close(); h.close(); setTimeout(() => process.exit(), 100);
}
