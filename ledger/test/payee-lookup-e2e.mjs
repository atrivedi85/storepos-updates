// Browser check of "Look up payees": the real screens, the real website routes and the REAL Mac program, with a pretend search site and
// a pretend model (cloud/test/payee-fake.mjs). No internet, no AI. All people, companies, payees and numbers are made up.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/payee-lookup-e2e.mjs [screenshot-folder]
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
const browser = await chromium.launch({ args: ['--no-sandbox'] });

const ANSWERS = () => ({
  'BRIGHTWAY LINEN SUPPLY': { category: 'Office Supplies', what: 'Sells sheets and towels to hotels.', confidence: 'high' },
  'NORTHSTAR SOFTWARE INC': { category: 'Software & Subscriptions', what: 'Makes booking software.', confidence: 'high' },
  'METRO WATER WORKS': { category: 'Utilities', what: 'The local water company.', confidence: 'medium' },
  'CEDAR PEST CONTROL': { category: 'Repairs & Maintenance', what: '<img src=x onerror="window.__bad=1">Pest control <b>company</b>.', confidence: 'low' },
  'QUIET RIVER TOOLS': null, 'QUIET RIVER': null,   // nor with the tidier name the Mac tries next
});
const NOT_SENT = /4321|7777|2026-|\d{2}\/\d{2}|Business Checking|Sample Card|Maple|Lodge|Sampleperson|Zed|Fakeman|Rowan|99001234|812|0412|1001|ZELLE|\bIRS\b|AMEX/i;

// a server with the owner signed in once, his company filled with made-up lines, and the pretend Mac connected
async function setup(width, height, extra = {}, macOpts = {}) {
  const h = await start(); await fetch(h.url + '/api/setup-needed');
  const ledger = h.inst('ledger|main');
  const user = async (username, name, more) => { const nv = await V.newVault(PW), u = { username, email: username, name, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() }, ...more };
    ledger.setPw(u, await V.authFor(username, PW)); ledger.setRec(u, await V.recAuthFor(username, nv.recovery)); ledger.saveUser(u); };
  await user('pat@example.com', 'Zed Sampleperson', { admin: true });
  await user('viewer@example.com', 'Vi Looker', { apps: { books: true } });
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: 'dark', hasTouch: width < 600, ...extra });
  const w = { h, context, width, errors: [], posts: [], gets: [] };
  w.page = await newPage(w, context);
  await signIn(w.page, h, 'pat@example.com');
  w.key = await w.page.evaluate(async () => (await window.ledgerServer.post('/api/studio/key', {})).key);
  w.mac = await startPayeeMac(h, w.key, { answers: ANSWERS(), ...macOpts });
  await w.page.evaluate(async () => {
    const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
    L.S.company = 'Maple Test Lodge LLC';
    L.S.accounts.find(a => a.name === 'Business Checking').ofxId = '99001234';
    L.S.accounts.push({ id: 'card1', name: 'Sample Card', type: 'liability', detail: 'credit', sys: '' });
    let n = 0;
    const add = (payee, how, sign) => { for (let i = 0; i < how; i++) { n++; const amt = (sign || -1) * (4321 + n / 100);
      L.S.txns.push({ id: 'x' + n, seq: n, date: '2026-0' + (1 + n % 8) + '-1' + (n % 9), payee, amount: Math.round(amt * 100) / 100, accountId: id('Business Checking'),
        categoryId: id((sign || -1) < 0 ? 'Uncategorized Expense' : 'Uncategorized Money In'), source: 'qbo' }); } };
    add('POS PURCHASE 0412 BRIGHTWAY LINEN SUPPLY 812-555-0142', 9);
    add('NORTHSTAR SOFTWARE INC', 7); add('METRO WATER WORKS', 6); add('CEDAR PEST CONTROL', 5); add('QUIET RIVER TOOLS', 4);
    add('IRS USATAXPYMT 7777123456', 3); add('ZELLE TO ROWAN FAKEMAN', 2); add('CHECK 1001', 1); add('AMEX EPAYMENT ACH PMT', 2);
    L.save(); L.render(); await window.ledgerServer.flushed();
  });
  await w.page.reload(); await ready(w.page);
  return w;
}
async function newPage(w, context) {
  const page = await context.newPage();
  page.on('pageerror', e => w.errors.push(e.message));
  page.on('dialog', d => { w.errors.push('a dialog popped up: ' + d.message()); d.dismiss(); });
  page.on('request', r => { const u = new URL(r.url()); if (r.method() === 'POST' && u.pathname === '/api/ai/lookup-payees') w.posts.push(r.postData()); });
  page.on('response', async r => { const u = new URL(r.url()); if (r.request().method() === 'GET' && u.pathname === '/api/ai/lookup-payees' && u.searchParams.get('id')) { try { w.gets.push(await r.json()); } catch (e) { /* page gone */ } } });
  return page;
}
async function signIn(page, h, u) {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill(u); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready(page);
}
const ready = page => page.waitForFunction(() => window.ledgerDesk && window.ledgerDesk.ready && window.LedgerAI, null, { timeout: 30000 });
const close = async w => { await w.context.close(); w.mac.close(); w.h.close(); };
const goTx = page => page.evaluate(() => { const L = window.ledgerDeskApp; Object.assign(L.viewState.register, { uncat: true, group: true }); L.go('register'); });
const go = (page, v) => page.evaluate(v => window.ledgerDeskApp.go(v), v);
// what of the books a look-up may never change before "Accept"
const books = page => page.evaluate(() => { const S = window.ledgerDeskApp.S; return JSON.stringify({ t: S.txns, a: S.accounts, r: S.rules, log: S.aiLog || [] }); });
const catOf = (page, payee) => page.evaluate(p => { const L = window.ledgerDeskApp; return [...new Set(L.S.txns.filter(t => t.payee.includes(p)).map(t => L.acc(t.categoryId).name))].join('+'); }, payee);
const row = (page, payee) => page.locator('.pl-row').filter({ has: page.locator('.pl-who b', { hasText: payee }) });
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth);
const finished = page => page.waitForFunction(() => window.ledgerDeskApp.view === 'lookup' && !document.querySelector('#plBar') && !document.querySelector('.pl-wait'), null, { timeout: 40000 });
const shot = async (w, name, top) => { if (!OUT) return; await w.page.evaluate(t => { const e = document.getElementById('toast'); if (e) e.hidden = true; if (t) document.querySelector(t).scrollIntoView({ block: 'start' }); }, top || ''); await w.page.waitForTimeout(800);
  await w.page.screenshot({ path: path.join(OUT, 'lookup-real-' + name + '-' + (w.width < 600 ? 'phone' : 'computer') + '.png') }); };
const press = async (page) => { await page.locator('.pl-start').first().click(); };

async function main(width, height) {
  console.log('--- ' + width + ' wide ---');
  const w = await setup(width, height, {}, { delay: 500 });
  const { page, mac } = w;
  try {
    // ---------- the button ----------
    await goTx(page); await page.locator('.pl-start').waitFor();
    ok((await page.locator('.pl-start').innerText()) === 'Look up payees (8)', 'Transactions has "Look up payees (8)", one for each group (the check with no name is not counted)');
    ok((await page.locator('.pl-start').boundingBox()).height >= (width < 600 ? 40 : 30) && await noSideways(page), 'the button fits, no sideways scroll');
    await shot(w, 'button');
    await page.evaluate(() => { window.ledgerDeskApp.viewState.ai.tab = 'ask'; window.ledgerDeskApp.go('ai'); });
    ok(await page.locator('.ac-menu .pl-start').count() === 1, 'and More tools in the chat');
    await goTx(page);

    // ---------- the yes ----------
    const before = await books(page);
    await press(page);
    await page.locator('dialog.aic [data-v="yes"]').waitFor();
    ok(/Use the AI computer/.test(await page.locator('dialog.aic h2').innerText()), 'first the yes for the AI computer');
    await page.locator('dialog.aic [data-v="yes"]').click();
    await page.getByRole('heading', { name: /Look up payees on the internet/ }).waitFor();
    ok((await page.locator('dialog.aic').innerText()).includes('Payee names from these books, and the town the bank prints next to them, will be typed into an internet search. Amounts, dates and account numbers are never sent.'), 'then the separate internet yes, in the agreed words');
    await shot(w, 'internet-yes');
    ok(w.posts.length === 0 && mac.searched.length === 0, 'nothing is sent while it asks');
    await page.locator('dialog.aic [data-v="no"]').click(); await page.waitForTimeout(400);
    ok(w.posts.length === 0 && mac.searched.length === 0, '"Not now": nothing sent');
    mac.hold();
    await press(page);
    await page.locator('dialog.aic [data-v="yes"]').click();

    // ---------- what is sent ----------
    await page.locator('#plBar').waitFor();
    await go(page, 'dashboard');
    ok(await page.locator('.ac-card .pl-start').count() === 1, 'the AI card has the quick button too (once the AI computer is allowed)');
    await go(page, 'lookup');
    await page.waitForFunction(() => document.querySelector('#plPointer[data-step="think"]'), null, { timeout: 30000 });
    ok(w.posts.length === 1, 'one request for all of them');
    const sent = JSON.parse(w.posts[0]);
    const leak = NOT_SENT.exec(JSON.stringify({ ...sent, file: '', company: '' }));
    ok(!leak, 'no amounts, dates, account names or person names in the request, and the company\'s name only on its own' + (leak ? ': found ' + leak[0] : ''));
    ok(sent.company === 'Maple Test Lodge LLC' && !sent.items.some(i => /maple|lodge|\bllc\b/i.test(i.name)) && !mac.searched.some(q => /maple|lodge/i.test(q)), 'the company name is never in a payee name or a search');
    ok(Object.keys(sent).every(k => ['file', 'company', 'items', 'categories', 'notes'].includes(k)) && sent.items.every(i => Object.keys(i).join() === 'k,name,dir'), 'only the file, the company (to take its words out), the names, in or out, and category names');
    ok(sent.items.map(i => i.name).sort().join('|') === 'BRIGHTWAY LINEN SUPPLY|CEDAR PEST CONTROL|METRO WATER WORKS|NORTHSTAR SOFTWARE INC|QUIET RIVER TOOLS', 'only cleaned business names: ' + sent.items.map(i => i.name).join(', '));

    // ---------- progress and the pointer follow `now` ----------
    const nowK = w.gets.filter(g => g.now).pop().now.k;
    const atNow = () => page.evaluate(() => { const p = document.querySelector('#plPointer'), li = document.querySelector('.pl-row.now'); return p && li ? { p: p.dataset.k, li: li.dataset.k, text: p.textContent.trim(), n: document.querySelectorAll('.pl-row.now').length } : null; });
    let at = await atNow();
    ok(at && at.p === nowK && at.li === nowK && at.n === 1 && at.text.startsWith('Thinking about '), 'the pointer is on the row the website says is being worked on: ' + (at && at.text));
    ok(/^Looking up \d of 5$/.test(await page.locator('#plCount').innerText()), 'progress line: ' + await page.locator('#plCount').innerText());
    await page.waitForTimeout(800);
    ok(await page.evaluate(() => { const r = document.querySelector('.pl-row.now').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'the list scrolled to it');
    ok(await noSideways(page), 'no sideways scroll while it runs');
    ok(await books(page) === before, 'nothing in the books changed');
    await shot(w, 'looking-up');
    await page.locator('[data-pl="follow"]').uncheck();
    ok(await page.locator('#plPointer').count() === 0 && await page.locator('.pl-row.now').count() === 0, '"Follow along" off: no pointer');
    await page.locator('[data-pl="follow"]').check();
    ok(await page.locator('#plPointer').count() === 1, 'on again: it comes back');

    // ---------- leave the page and come back ----------
    await go(page, 'dashboard');
    ok(await page.locator('#plPointer').count() === 0, 'no pointer on other pages');
    const searched = mac.searched.length;
    mac.letGo();
    await page.waitForFunction(n => { const b = document.querySelector('.pl-start'); return b && /results/.test(b.textContent); }, null, { timeout: 40000 });
    ok(mac.searched.length > searched, 'it kept running on another page');
    await page.locator('.ac-card .pl-start').click();
    await finished(page);
    ok(w.posts.length === 1, 'coming back does not send it again');

    // ---------- the results ----------
    const ticked = () => page.evaluate(() => [...document.querySelectorAll('.pl-row')].filter(r => r.querySelector('[data-pl=tick]').checked).map(r => r.querySelector('.pl-who b').textContent.replace(/^POS PURCHASE 0412 | 812.*$/g, '')).sort().join('|'));
    ok(await ticked() === 'BRIGHTWAY LINEN SUPPLY|NORTHSTAR SOFTWARE INC', 'the sure ones come ticked, the others not: ' + await ticked());
    ok(await page.locator('#plFound .pl-row').count() === 4 && await page.locator('#plNeeds .pl-row').count() === 5, '4 results, 5 need you');
    const accept = page.locator('[data-act="plAccept"]');
    ok((await accept.innerText()).replace(/\s+/g, ' ') === 'Accept all ticked (2 payees, 16 transactions)', 'the accept button counts them: ' + await accept.innerText());
    ok(await row(page, 'CEDAR').locator('img').count() === 0 && !(await page.evaluate(() => window.__bad)), 'markup in an answer is not run');
    const link = row(page, 'NORTHSTAR').locator('a.pl-link');
    ok(await link.getAttribute('href') === 'https://northstarsoftwareinc.example/' && await link.getAttribute('target') === '_blank' && /noopener/.test(await link.getAttribute('rel')), 'the link opens in a new tab, noopener');
    ok(await noSideways(page), 'no sideways scroll on the results');
    ok(await page.evaluate(() => [...document.querySelectorAll('.pl .pl-btn, .pl select, .pl-bar .btn, .pl-tick')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).length) === 0, 'buttons, lists and tick boxes are at least 44px');
    ok(await page.evaluate(() => { const b = document.querySelector('#plAcceptBar').getBoundingClientRect(), n = document.querySelector('#mobileNav').getBoundingClientRect(); return b.bottom <= (n.height ? n.top : innerHeight) + 1 && b.top > 0; }), 'the accept bar stays on screen, above the bottom bar');
    await page.evaluate(() => { document.querySelector('#main').scrollTop = 0; });
    await shot(w, 'results');
    await shot(w, 'needs-you', '#plNeeds');
    ok(await books(page) === before, 'still nothing changed in the books');

    await page.locator('[data-pl="all"]').check();
    ok(await page.locator('#plFound [data-pl="tick"]:checked').count() === 4, '"Select all" ticks every result');
    await page.locator('[data-pl="all"]').uncheck();
    ok(await page.locator('#plFound [data-pl="tick"]:checked').count() === 0 && await accept.isDisabled(), 'and unticks them');
    await row(page, 'BRIGHTWAY').locator('[data-pl="tick"]').check(); await row(page, 'NORTHSTAR').locator('[data-pl="tick"]').check();
    await row(page, 'METRO').locator('select').selectOption({ label: 'Phone & Internet' });
    ok(await row(page, 'METRO').locator('[data-pl="tick"]').isChecked(), 'changing the category ticks the row');

    // ---------- accept, undo ----------
    await accept.click();
    ok(await catOf(page, 'BRIGHTWAY') === 'Office Supplies' && await catOf(page, 'NORTHSTAR') === 'Software & Subscriptions' && await catOf(page, 'METRO') === 'Phone & Internet', 'the ticked groups got their categories');
    ok(await catOf(page, 'CEDAR') === 'Uncategorized Expense' && await catOf(page, 'QUIET') === 'Uncategorized Expense' && await catOf(page, 'CHECK') === 'Uncategorized Expense', 'nothing else changed');
    const after = await page.evaluate(() => { const S = window.ledgerDeskApp.S; return { ok: S.aiLog.filter(e => e.ok).length, fixed: S.aiLog.filter(e => !e.ok).length, mem: window.ledgerDeskApp.memorized()['brightway linen'] === undefined ? Object.keys(window.ledgerDeskApp.memorized()).length : 1 }; });
    ok(after.ok === 16 && after.fixed === 6, 'the AI score counts them: 16 kept, 6 changed');
    ok(after.mem > 0, 'payee memory knows them now');
    ok(await page.locator('#plFound .pl-row').count() === 1, 'accepted rows leave the list');
    await page.locator('#toastAct').click();
    ok(await books(page) === before, 'one Undo puts every line, and the score, back');
    ok(await page.locator('#plFound .pl-row').count() === 4, 'and the rows come back');
    await accept.click(); await page.locator('[data-act="plUndo"]').click();
    ok(await books(page) === before, 'the "Undo the last accept" button does the same');

    // ---------- Needs you ----------
    const why = async p => (await row(page, p).locator('.pl-what').innerText()).trim();
    ok(/Which tax/.test(await why('IRS')) && /Zelle/.test(await why('ZELLE')) && /Checks/.test(await why('CHECK 1001')) && /Card payments|card payment/.test(await why('AMEX')) && /found nothing/i.test(await why('QUIET')), 'each says why it needs you');
    const mine = await row(page, 'QUIET').getByRole('link', { name: 'Search myself' }).getAttribute('href');
    ok(mine === 'https://www.google.com/search?q=QUIET%20RIVER%20TOOLS', '"Search myself" is a normal web search for the clean name');
    ok(!/7777/.test(await row(page, 'IRS').getByRole('link', { name: 'Search myself' }).getAttribute('href')), 'with no numbers in it');
    for (const p of ['QUIET', 'CHECK 1001', 'ZELLE']) await row(page, p).locator('[data-pl="tick"]').check();
    await page.locator('[data-pl="many"]').selectOption({ label: 'Contractors' });
    for (const p of ['QUIET', 'CHECK 1001', 'ZELLE']) ok(await row(page, p).locator('select option:checked').innerText() === 'Contractors', p + ' got the one category');
    await row(page, 'BRIGHTWAY').locator('[data-pl="tick"]').uncheck(); await row(page, 'NORTHSTAR').locator('[data-pl="tick"]').uncheck(); await row(page, 'METRO').locator('[data-pl="tick"]').uncheck();
    await accept.click();
    ok(await catOf(page, 'QUIET') === 'Contractors' && await catOf(page, 'CHECK 1001') === 'Contractors' && await catOf(page, 'ZELLE') === 'Contractors' && await catOf(page, 'IRS') === 'Uncategorized Expense', 'the same button accepts them');
    await row(page, 'IRS').getByRole('button', { name: 'Skip' }).click();
    ok(await row(page, 'IRS').count() === 0 && await catOf(page, 'IRS') === 'Uncategorized Expense', '"Skip" takes it off the list and changes nothing');
    await row(page, 'AMEX').getByRole('button', { name: 'Ignore all' }).click();
    ok(await row(page, 'AMEX').count() === 0 && await page.evaluate(() => window.ledgerDeskApp.S.txns.filter(t => /AMEX/.test(t.payee) && t.ignored).length) === 2, '"Ignore all" ignores the group');

    // ---------- not searched twice (after a reload too) ----------
    await page.evaluate(() => window.ledgerServer.flushed()); await page.reload(); await ready(page);
    const n = mac.searched.length, p0 = w.posts.length;
    await goTx(page); await page.locator('.pl-start').waitFor(); await press(page);
    await page.locator('.pl-row').first().waitFor();
    await page.waitForFunction(() => !document.querySelector('#plBar') && !document.querySelector('.pl-wait'), null, { timeout: 40000 });
    ok(await page.locator('dialog.aic').count() === 0, 'the yes is asked only once');
    const again = w.posts.slice(p0).flatMap(b => JSON.parse(b).items.map(i => i.name));
    ok(again.join() === 'QUIET RIVER TOOLS' || again.length === 0, 'payees already looked up are not sent again (sent: ' + (again.join() || 'nothing') + ')');
    ok(!mac.searched.slice(n).some(q => /BRIGHTWAY|NORTHSTAR|METRO|CEDAR/.test(q)), 'and not searched again');
    ok((await row(page, 'BRIGHTWAY').innerText()).includes('Looked up before') && await row(page, 'BRIGHTWAY').locator('[data-pl="tick"]').isChecked(), 'their results are still there');

    // ---------- Company & Backup ----------
    await go(page, 'settings'); await page.locator('#aicLookup').waitFor();
    ok(await page.locator('#aicLookup').isChecked(), 'Company & Backup shows the internet yes');
    await page.locator('#aicLookup').uncheck(); await page.waitForTimeout(600);
    await goTx(page); await page.locator('.pl-start').click();
    const p1 = w.posts.length; await page.locator('[data-act="plGo"], .pl-row').first().waitFor();
    if (await page.locator('[data-act="plGo"]').count()) { await page.locator('[data-act="plGo"]').click(); await page.getByRole('heading', { name: /Look up payees on the internet/ }).waitFor(); await page.locator('dialog.aic [data-v="no"]').click(); }
    ok(w.posts.length === p1, 'turned off there: nothing is sent without a new yes');
    ok(w.errors.length === 0, 'no errors on the page: ' + w.errors.join(' | '));
  } catch (e) { console.log('FAIL ' + e.message); fails++; if (OUT) await page.screenshot({ path: path.join(OUT, 'failed-' + width + '.png') }); }
  await close(w);
}

// say yes to both without the windows, then press the button
const yes = page => page.evaluate(async () => { const f = window.ledgerServer.current().file; await window.ledgerServer.post('/api/me/ai-use', { file: f, on: true }); await window.ledgerServer.post('/api/me/ai-use', { file: f, lookup: true }); }).then(async () => { await page.reload(); await ready(page); });
const startIt = async page => { await goTx(page); await page.locator('.pl-start').waitFor(); await press(page); await page.locator('.pl-row').first().waitFor(); };
const alert = async page => { const a = page.locator('.pl-error'); await a.waitFor({ timeout: 40000 }); return a.innerText(); };

async function troubles(width, height) {
  console.log('--- stop and troubles, ' + width + ' wide ---');
  // ---------- stop ----------
  let w = await setup(width, height, { reducedMotion: 'reduce' });
  try {
    const { page, mac } = w;
    await yes(page); mac.hold(); await startIt(page);
    await page.waitForFunction(() => document.querySelector('#plBar'));
    await page.waitForTimeout(2000);
    ok(!(await page.locator('[data-pl="follow"]').isChecked()) && await page.locator('#plPointer').count() === 0, 'reduced motion: "Follow along" starts off');
    await page.getByRole('button', { name: 'Stop' }).click();
    await page.getByText(/^Stopped\./).waitFor();
    const n = mac.searched.length; mac.letGo(); await page.waitForTimeout(1500);
    ok(mac.searched.length <= n + 0 && await page.locator('#plBar').count() === 0, '"Stop" stops the searching');
    ok(await page.getByRole('button', { name: /Look up the rest/ }).count() === 1, 'and offers the rest');
    await page.getByRole('button', { name: /Look up the rest/ }).click(); await finished(page);
    await page.waitForFunction(() => !document.querySelector('#plBar') && document.querySelectorAll('#plFound .pl-row').length === 4, null, { timeout: 40000 }).then(() => ok(true, '"Look up the rest" finishes them'), () => ok(false, '"Look up the rest" finishes them'));

    // ---------- the company's books are only shared to look at ----------
    const other = await browser.newContext({ viewport: { width, height }, colorScheme: 'dark' });
    let v = await newPage(w, other); await signIn(v, w.h, 'viewer@example.com');   // makes the viewer's keys
    await page.evaluate(async () => { await window.ledgerServer.share.add(window.ledgerServer.current().file, 'viewer@example.com', 'view'); });
    await v.evaluate(async () => { const c = await window.ledgerServer.api('/api/companies'); await window.ledgerFile.companies.switchTo(c.list.find(x => x.role === 'view').file); }).catch(() => { /* the page reloads */ });
    await v.waitForTimeout(1500); await ready(v);
    await v.waitForFunction(() => window.ledgerServer.current().role === 'view' && window.ledgerDeskApp.viewState.ai.status, null, { timeout: 30000 });
    await goTx(v);
    ok(await v.evaluate(() => window.ledgerDeskApp.S.company) === 'Maple Test Lodge LLC' && await v.locator('.pl-start').count() === 0, 'view only: no button on Transactions');
    await go(v, 'dashboard'); ok(await v.locator('.pl-start').count() === 0, 'nor on the Dashboard');
    await go(v, 'lookup'); ok(await v.locator('.pl-row, [data-act^="pl"]:not([data-act="plBack"])').count() === 0, 'and nothing in the look-up page');
    await other.close();
    ok(w.errors.length === 0, 'no errors on the page: ' + w.errors.join(' | '));
  } catch (e) { console.log('FAIL ' + e.message); fails++; }
  await close(w);

  // ---------- busy, search refused, hostile link and title, Mac off ----------
  w = await setup(width, height);
  try {
    const { page, mac } = w;
    await yes(page);
    mac.hold();
    const other = await page.evaluate(async () => (await window.ledgerServer.post('/api/ai/lookup-payees', { file: window.ledgerServer.current().file, items: [{ k: 'z', name: 'OTHER WINDOW TOOLS', dir: 'out' }], categories: ['Utilities'] })).id);
    await startIt(page);
    ok(/already running/.test(await alert(page)), 'busy: said in plain words');
    await page.evaluate(id => window.ledgerServer.post('/api/ai/lookup-payees/stop', { id }), other);
    mac.letGo();
    mac.answers['METRO WATER WORKS'] = 'refuse';
    await page.getByRole('button', { name: /Look up the rest/ }).click();
    await page.locator('.pl-error').filter({ hasText: /search site/i }).waitFor({ timeout: 40000 }).catch(() => {});
    const said = await alert(page);
    ok(/search site refused/i.test(said), 'search refused: said, not guessed' + (/search site refused/i.test(said) ? '' : ': ' + said));
    ok(await page.getByRole('button', { name: /Look up \d more/ }).count() === 1, 'the refused ones can be tried again');

    // a website answer that is not to be trusted
    await page.route('**/api/ai/lookup-payees?id=*', async route => {
      const res = await route.fetch(), d = await res.json();
      (d.items || []).forEach(it => { it.state = 'found'; it.category = 'Utilities'; it.conf = 'high'; it.what = '<script>window.__bad=2</script>';
        it.link = { title: '<img src=x onerror="window.__bad=3">', url: /METRO/.test(it.k) || it.k === 'p3' ? 'javascript:window.__bad=4' : 'https://ok.example/"><img src=y>' }; });
      await route.fulfill({ response: res, json: d });
    });
    mac.answers['METRO WATER WORKS'] = { category: 'Utilities' };
    await page.getByRole('button', { name: /Look up \d more/ }).click();
    await page.waitForFunction(() => !document.querySelector('#plBar') && !document.querySelector('[data-act="plGo"]'), null, { timeout: 40000 });
    const bad = await page.evaluate(() => ({ ran: window.__bad || 0, img: document.querySelectorAll('.pl img, .pl script').length, hrefs: [...document.querySelectorAll('.pl a')].map(a => a.getAttribute('href')) }));
    ok(!bad.ran && bad.img === 0, 'a hostile title is shown as plain text and runs nothing');
    ok(bad.hrefs.every(u => /^https?:\/\//i.test(u)), 'only http(s) links can be clicked');
    await page.unroute('**/api/ai/lookup-payees?id=*');

    await mac.stop();
    await page.evaluate(async () => { const S = window.ledgerDeskApp.S; delete S.payeeInfo; window.ledgerDeskApp.save(); await window.ledgerServer.flushed(); });
    await page.reload(); await ready(page);
    await goTx(page); await page.waitForTimeout(1500);
    ok(await page.locator('.pl-start').count() === 0, 'Mac off: the button is hidden');
    mac.start(); await mac.ready(); await page.reload(); await ready(page); await goTx(page); await page.locator('.pl-start').waitFor();
    await mac.stop(); await press(page);
    const off = await alert(page);
    ok(/your Mac/i.test(off), 'Mac goes off before the press: said in plain words: ' + off);
    ok(w.errors.length === 0, 'no errors on the page: ' + w.errors.join(' | '));
  } catch (e) { console.log('FAIL ' + e.message); fails++; if (OUT) await w.page.screenshot({ path: path.join(OUT, 'failed-troubles-' + width + '.png') }); }
  await close(w);
}

// the iPad both ways round, and the Trivedi app's web view on a phone (?inapp=1): touch only, pages put in the background and reloaded
async function devices(width, height, inapp) {
  console.log('--- touch ' + width + ' x ' + height + (inapp ? ' in the app' : '') + ' ---');
  const w = await setup(width, height, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, { delay: 300 });
  const { page, mac, context } = w;
  const hidden = v => page.evaluate(v => { Object.defineProperty(document, 'hidden', { get: () => v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
  try {
    if (inapp) { await page.evaluate(() => window.ledgerServer.flushed()); await page.waitForTimeout(500); await page.goto(w.h.url + '/books/?inapp=1'); await ready(page); await page.evaluate(() => document.documentElement.style.setProperty('--host-bottom-inset', '34px')); }
    ok(!inapp || await page.evaluate(() => document.documentElement.classList.contains('inapp')), 'the page is in its app form');
    await yes(page);
    if (inapp) await page.evaluate(() => document.documentElement.style.setProperty('--host-bottom-inset', '34px'));
    await goTx(page); await page.locator('.pl-start').waitFor();
    ok(await noSideways(page), 'the button, no sideways scroll');
    mac.hold();
    await page.locator('.pl-start').tap();
    await page.waitForFunction(() => document.querySelector('#plPointer'), null, { timeout: 30000 });
    ok(await noSideways(page), 'running: no sideways scroll');

    // ---------- the phone puts the page away and the network goes ----------
    await hidden(true); await context.setOffline(true);
    mac.letGo();
    await page.waitForFunction(() => /No connection/.test(document.querySelector('#plNote').textContent), null, { timeout: 30000 });
    await page.waitForTimeout(6000);
    ok(await page.locator('#plBar').count() === 1 && await page.locator('.pl-error').count() === 0, 'with no network it waits, it does not give up');
    await context.setOffline(false); await hidden(false);
    await finished(page);
    ok(w.posts.length === 1 && await page.locator('#plFound .pl-row').count() === 4, 'back again: the answers come from the same job, nothing is sent twice');

    // ---------- touch and layout ----------
    const small = await page.evaluate(() => [...document.querySelectorAll('.pl .pl-btn, .pl select, .pl-bar .btn, .pl-tick, .pl a, .pl-all, [data-act="plBack"]')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).map(e => e.outerHTML.slice(0, 60)));
    ok(small.length === 0, 'everything to press is at least 44px ' + small.join(' '));
    ok(await noSideways(page), 'results: no sideways scroll');
    const clear = () => page.evaluate(inset => { const b = document.querySelector('#plAcceptBar .btn').getBoundingClientRect(), n = document.querySelector('#mobileNav').getBoundingClientRect(), floor = n.height ? n.top : innerHeight - inset;
      return b.top > 0 && b.bottom <= floor + 1 && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === document.querySelector('#plAcceptBar .btn'); }, inapp ? 34 : 0);
    ok(await clear(), 'the accept bar is on screen and clear of the bottom bar');
    await page.evaluate(() => { document.querySelector('#main').scrollTop = 1e6; });
    ok(await clear(), 'also scrolled to the end');
    await page.evaluate(() => { document.querySelector('#main').scrollTop = 0; });
    if (OUT && width === 820) await page.screenshot({ path: path.join(OUT, 'lookup-real-ipad.png') });
    if (OUT && inapp) await page.screenshot({ path: path.join(OUT, 'lookup-real-app-phone.png') });

    // ---------- a link opens outside; the results stay ----------
    await context.route(/northstarsoftwareinc\.example|google\.com/, r => r.fulfill({ contentType: 'text/html', body: 'made-up page' }));
    for (const link of [row(page, 'NORTHSTAR').locator('a.pl-link'), row(page, 'QUIET').getByRole('link', { name: 'Search myself' })]) {
      const [other] = await Promise.all([context.waitForEvent('page'), link.tap()]);
      ok(await other.evaluate(() => window.opener === null), 'it opens in its own window, with no way back into the books');
      await other.close();
    }
    ok(await page.locator('#plFound .pl-row').count() === 4, 'the results are still there');

    // ---------- accept, then a full reload in the middle of a look-up ----------
    await page.locator('[data-act="plAccept"]').tap();
    ok(await catOf(page, 'BRIGHTWAY') === 'Office Supplies', 'accepted by touch');
    await page.evaluate(async () => { const L = window.ledgerDeskApp; delete L.S.payeeInfo; const c = L.S.txns[0];
      L.S.txns.push({ ...c, id: 'new1', payee: 'HARBOR GLASS COMPANY', categoryId: L.sysAcc('uncatOut').id }); L.save(); await window.ledgerServer.flushed(); });
    mac.hold();
    await go(page, 'lookup'); await page.locator('[data-act="plGo"]').tap(); await page.locator('#plBar').waitFor(); await page.waitForTimeout(800);
    await page.reload(); await ready(page);
    ok(/reloaded/.test(await page.locator('#toast').innerText()), 'after a reload it says what happened');
    await page.locator('#toastAct').tap();
    ok(/reloaded while payees were being looked up/.test(await page.locator('.pl-reload').innerText()), 'and says it on the look-up page');
    ok(await catOf(page, 'BRIGHTWAY') === 'Office Supplies' && await catOf(page, 'NORTHSTAR') === 'Software & Subscriptions', 'what was accepted is still there');
    mac.letGo();
    await page.locator('[data-act="plGo"]').tap();
    await page.waitForFunction(() => !document.querySelector('#plBar') && !document.querySelector('[data-act="plGo"]') && !document.querySelector('.pl-reload'), null, { timeout: 40000 });
    ok(await page.locator('.pl-error').count() === 0 && await row(page, 'HARBOR').count() === 1, 'and the look-up goes on');
    ok(w.errors.length === 0, 'no errors on the page: ' + w.errors.join(' | '));
  } catch (e) { console.log('FAIL ' + e.message); fails++; if (OUT) await page.screenshot({ path: path.join(OUT, 'failed-touch-' + width + '.png') }); }
  await close(w);
}

await devices(820, 1180);
await devices(1180, 820);
await devices(390, 844, true);
await main(1280, 860);
await main(390, 844);
await troubles(1280, 860);
await troubles(390, 844);
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
