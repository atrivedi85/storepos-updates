// Browser check with the REAL Ledger Desk, the REAL TrivediAI page and the real server (no AI computer at all): a plain money question in TrivediAI is
// answered by the unlocked Ledger Desk tab of the same browser, and no figure reaches the server.
// Run:  bash cloud/build-public.sh; PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/taibooks-e2e.mjs   (made-up data; SHOTS=folder to keep pictures)
import { start } from '../../cloud/test/harness.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright');
globalThis.window = globalThis;
await import('../app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', OUT = process.env.SHOTS || '';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Pat Sample', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  L.setPw(u, await V.authFor(u.username, PW)); L.setRec(u, await V.recAuthFor(u.username, nv.recovery)); L.saveUser(u); }

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });
const errors = [], posts = [];
ctx.on('request', r => { if (r.method() === 'POST') posts.push({ path: new URL(r.url()).pathname, body: r.postData() || '', from: r.frame().url() }); });
const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + '.png') }); };
const figure = /96\.00|\$96|"96"|9600/;
const aiPosts = () => posts.filter(p => /\/ai\//.test(p.from));

try {
  const ld = await ctx.newPage(); ld.on('pageerror', e => errors.push('books: ' + e.message));
  await ld.goto(h.url + '/books/login?next=/books/');
  await ld.fill('#user', 'pat@example.com'); await ld.fill('#pw', PW); await ld.click('#go');
  await ld.waitForFunction(() => window.ledgerDeskApp && window.LedgerTaiBooksUI, null, { timeout: 30000 });
  ok(true, 'the real Ledger Desk loads the new file (allowed by its own safety rule for scripts)');
  await ld.evaluate(async () => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id; L.S.company = 'Sample Bakery LLC';
    L.S.txns.push({ id: 't1', date: L.today(), payee: 'SAMPLE FLOUR CO', amount: -96, accountId: id('Business Checking'), categoryId: id('Uncategorized Expense'), source: 'qbo' }); L.save(); await window.ledgerServer.flushed(); });

  const ai = await ctx.newPage(); ai.on('pageerror', e => errors.push('ai: ' + e.message));
  await ai.goto(h.url + '/ai/'); await ai.waitForSelector('#q'); await ai.waitForFunction(() => window.TaiBooks && window.TaiBooks.has(), null, { timeout: 15000 });
  ok(await ai.evaluate(() => !window.TaiBooks.isOn() && !window.TaiBooks.wanted()), 'Ledger Desk is off in TrivediAI until it is switched on');
  await ai.evaluate(() => document.querySelector('#appsBtn').click()); await ai.locator('#appsdlg [data-own="books"] input[data-books]').check();
  await ai.waitForFunction(() => /Open in this browser/.test(document.querySelector('#appsdlg [data-own="books"]').textContent));
  ok(/Sample Bakery LLC/.test(await ai.locator('#appsdlg [data-own="books"]').innerText()), 'Plugins: "Open in this browser" with the company that is open');
  await ai.evaluate(() => document.querySelector('#appsClose').click());

  const ask = async text => { await ai.fill('#q', text); await ai.press('#q', 'Enter'); };
  await ask('how much did we pay sample flour');
  await ai.waitForFunction(() => /Ledger Desk needs your OK first/.test(document.querySelector('#col').textContent));
  await ld.locator('dialog#taiAsk').waitFor();
  ok(/^Let TrivediAI ask questions about Sample Bakery LLC\?$/.test(await ld.locator('#taiAsk h2').innerText()), 'the first time, Ledger Desk asks once: "Let TrivediAI ask questions about {company}?"');
  ok(!aiPosts().some(p => p.path === '/api/tai/ask'), 'nothing went to the AI while Ledger Desk was asking');
  await ld.bringToFront(); await shot(ld, '4-yes-inside-real-ledger-desk-computer');
  await ld.setViewportSize({ width: 390, height: 844 }); await ld.waitForTimeout(300); await shot(ld, '4-yes-inside-real-ledger-desk-phone'); await ld.setViewportSize({ width: 1280, height: 800 });
  await ld.click('#taiAsk [data-v="yes"]'); await ld.waitForFunction(() => window.LedgerTaiBooksUI.state() === true);
  ok((L.usettings({ username: 'pat@example.com' }).tai || {})[await ld.evaluate(() => window.ledgerServer.current().file)] === true && L.usettings({ username: 'pat@example.com' }).ai === undefined, 'the yes is kept per company under its own flag; the AI computer yes is untouched');

  await ai.bringToFront(); await ask('how much did we pay sample flour');
  await ai.waitForSelector('.tbk[data-tbk="local"]');
  ok(/You paid \$96\.00 to SAMPLE FLOUR CO/.test(await ai.locator('.tbk[data-tbk="local"]').innerText()), 'the card shows the answer from the real books: ' + (await ai.locator('.tbk-say').innerText()));
  await ai.waitForTimeout(1500);
  ok(!aiPosts().some(p => p.path === '/api/tai/ask' || p.path === '/api/tai/tool'), 'the AI was never asked');
  ok(aiPosts().some(p => p.path === '/api/tai/chats/save') && !aiPosts().some(p => figure.test(p.body)), 'the chat was saved and no request from the TrivediAI page holds the figure');
  const saved = L.rows('SELECT data FROM tai_chat WHERE user=?', 'pat@example.com').map(r => r.data).join('\n');
  ok(/Answered from Ledger Desk on this device\. The numbers are not saved in this chat\./.test(saved) && /how much did we pay sample flour/.test(saved) && !figure.test(saved), 'on the server the chat holds the question and the plain line, no figure');
  ok(L.rows('SELECT 1 x FROM tai_priv WHERE user=?', 'pat@example.com').length === 0, 'such a chat is not marked as private: there is nothing private in it');
  await shot(ai, '1-device-only-card-real-pages');

  // turned off again inside Ledger Desk (Company & Backup)
  await ld.bringToFront(); await ld.evaluate(() => window.ledgerDeskApp.go('settings')); await ld.locator('#taiUse').waitFor();
  ok(await ld.isChecked('#taiUse') && /On for Sample Bakery LLC/.test(await ld.locator('#taiBox').innerText()), 'Company & Backup shows the switch, on');
  await ld.locator('#taiBox').scrollIntoViewIfNeeded(); await shot(ld, '6-turn-off-in-company-and-backup');
  await ld.uncheck('#taiUse'); await ld.waitForFunction(() => window.LedgerTaiBooksUI.state() === false);
  await ai.bringToFront(); await ai.evaluate(() => window.TaiBooks.ping());
  await ai.waitForFunction(() => /turned off for this company in Ledger Desk/.test(window.TaiBooks.status()));
  const before = aiPosts().length; await ask('how much did we pay sample flour');
  await ai.waitForFunction(n => document.querySelectorAll('.msg.user').length >= n, 3); await ai.waitForTimeout(800);
  ok(await ai.locator('.tbk[data-tbk="local"]').count() === 1 && aiPosts().slice(before).some(p => p.path === '/api/tai/ask'), 'turned off in Ledger Desk: no card, the question goes to the AI as usual');
  ok(!ld.isClosed() && await ld.locator('dialog#taiAsk').count() === 0, 'and Ledger Desk does not ask again');

  // a Ledger Desk tab that is still locked answers nothing
  await ld.close();
  const locked = await ctx.newPage(); await locked.goto(h.url + '/books/'); await locked.locator('#ulPw').waitFor({ timeout: 20000 });
  await ai.evaluate(() => window.TaiBooks.ping()); await ai.waitForTimeout(900);
  ok(await ai.evaluate(() => !window.TaiBooks.wanted() && /Open Ledger Desk and unlock your books in this browser to use it/.test(window.TaiBooks.status())), 'a locked Ledger Desk tab does not answer: "Open Ledger Desk and unlock your books in this browser to use it"');
  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
} catch (e) { ok(false, 'the check stopped: ' + e.message); }
await browser.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
