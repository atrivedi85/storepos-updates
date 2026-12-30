// Browser check of the direct AI chat: the card on the opening page and Dashboard, and the one chat that joins Chat and Bookkeeper.
// The AI computer is pretend; all companies and numbers are made up.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/direct-chat-e2e.mjs [screenshot-folder]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const WebSocket = require('ws');
globalThis.window = globalThis;
await import('../app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Test Baker', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(u, await V.authFor(u.username, PW)); ledger.setRec(u, await V.recAuthFor(u.username, nv.recovery)); ledger.saveUser(u); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = ledger.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); ledger.setCfg(C); }
const jobs = [];
const ai = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
await new Promise(r => ai.on('open', () => { ai.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true, transcribe: true } })); setTimeout(r, 200); }));
ai.on('message', raw => {
  const m = JSON.parse(raw); if (m.t !== 'job') return; jobs.push(m.path);
  const body = m.body || m.data || {};
  let result = { answer: 'You spent $412.60 on Utilities this month, in 3 payments to City Power and Light.' };
  if (/categorize/.test(m.path)) {
    const said = /THE OWNER JUST SAID/.test(JSON.stringify(m));
    result = { results: (body.txns || []).map(t => ({ id: t.id, category: said ? 'Office Supplies' : 'Office Supplies', confidence: 'low', reason: 'a made-up reason' })) };
  }
  ai.send(JSON.stringify({ t: 'done', id: m.id, result }));
});

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, colorScheme: 'dark' });
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const sentAi = []; page.on('request', r => { const u = new URL(r.url()); if (r.method() === 'POST' && /^\/api\/ai\//.test(u.pathname)) sentAi.push(u.pathname); });
const quiet = () => page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; });
const shot = async name => { if (OUT) { await quiet(); await page.waitForTimeout(250); await page.screenshot({ path: path.join(OUT, 'ledgerchat-real-' + name + '.png') }); } };
const ready = () => page.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI && window.ledgerDesk && window.ledgerDesk.ready && document.querySelector('.ac-card'), null, { timeout: 30000 });
const go = v => page.evaluate(v => window.ledgerDeskApp.go(v), v);
const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth);
// the typing box is whole, inside the window and above the bottom bar
const boxClear = () => page.evaluate(() => {
  const box = document.querySelector('.ac-box').getBoundingClientRect(), note = document.querySelector('.ac-note').getBoundingClientRect(), nav = document.querySelector('#mobileNav').getBoundingClientRect();
  const floor = nav.height ? nav.top : innerHeight;
  const send = document.querySelector('.ac-box .ac-send'), r = send.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return box.top >= 0 && box.bottom <= floor + 1 && note.bottom <= floor + 1 && (hit === send);
});
const small = () => page.evaluate(() => [...document.querySelectorAll('.ac-card button, .ac-card input, .ac-box button, .ac-box textarea, .ac-head summary, .ac-foot .ac-chip, .ac .msg .btn')]
  .filter(e => e.getClientRects().length).filter(e => { const r = e.getBoundingClientRect(); return r.height < 43.5; }).map(e => e.className + ' ' + e.textContent.trim()));
const say = async text => { await page.locator('#askQ').fill(text); await page.locator('.ac-box [data-act="aiAsk"]').click(); };

try {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill('pat@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready();
  await page.evaluate(async () => {
    const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
    L.S.company = 'Sample Bakery LLC';
    const d = new Date(), day = n => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - n)).toISOString().slice(0, 10);
    id('Business Checking'); L.S.accounts.find(a => a.name === 'Business Checking').ofxId = '55001111';
    const t = (n, payee, amount, cat) => L.S.txns.push({ id: 'x' + L.S.txns.length, date: day(n), payee, amount, accountId: id('Business Checking'), categoryId: id(cat), source: 'qbo' });
    L.S.txns.push({ id: 'o1', date: day(70), payee: 'Opening balance', amount: 9000, accountId: id('Business Checking'), categoryId: id('Opening Balance Equity'), source: 'opening' });
    for (let i = 0; i < 6; i++) t(i + 2, 'CITY GAS SERVICE', -(30 + i), 'Uncategorized Expense');
    for (let i = 0; i < 4; i++) t(i + 3, 'City Power and Light', -(120 + i), 'Utilities');
    L.save(); L.render(); await window.ledgerServer.flushed();
  });
  await page.reload(); await ready();

  // ---------- not asked yet: the card says so, nothing leaves ----------
  await go('dashboard');
  const card = page.locator('.ac-card');
  await page.waitForFunction(() => /not turned on/.test(document.querySelector('.ac-card').textContent));
  ok(await card.locator('#aiCardQ').count() === 0 && await card.getByRole('button', { name: 'Turn it on' }).count() === 1, 'before a yes, the card says so in one line with "Turn it on"');
  ok(sentAi.length === 0 && jobs.length === 0, 'nothing has gone to the AI computer before consent');
  await shot('not-consented');
  await card.getByRole('button', { name: 'Turn it on' }).click(); await page.locator('dialog.aic').waitFor();
  ok(sentAi.length === 0 && jobs.length === 0, 'the consent sheet is shown; still nothing sent');
  await page.locator('dialog.aic [data-v="no"]').click();
  await page.waitForFunction(() => /turned off/.test(document.querySelector('.ac-card').textContent));
  ok(sentAi.length === 0, '"Not now": the card says AI is off, nothing sent');
  await card.getByRole('button', { name: 'Turn it on' }).click(); await page.locator('dialog.aic [data-v="on"]').click();
  await page.locator('dialog.aic [data-v="yes"]').click();
  await page.locator('#aiCardQ').waitFor();
  await page.waitForFunction(() => /Ready/.test(document.querySelector('#aiCardState').textContent));
  ok(true, 'after Allow the card has the box and says Ready');

  // ---------- the card: phone home, opening page, computer ----------
  ok(await page.evaluate(() => document.querySelector('#main').firstElementChild.classList.contains('ac-card')) && await noSideways(), 'phone home: the card is at the very top, no sideways scroll');
  ok(await card.locator('.ac-chip').allInnerTexts().then(a => a.join('|') === 'Sort 6 waiting|Add a statement|Biggest expenses') && (await small()).length === 0, 'three quick buttons, everything at least 44px');
  await shot('dashboard-phone');
  await go('accounts');
  ok(await page.evaluate(() => document.querySelector('#main').firstElementChild.classList.contains('ac-card')), 'the opening page (Chart of Accounts) has the card too');
  await shot('opening-phone');
  await page.setViewportSize({ width: 1280, height: 860 }); await go('dashboard');
  ok(await page.evaluate(() => document.querySelector('#main').firstElementChild.classList.contains('ac-card')) && await noSideways(), 'computer Dashboard: the card is at the very top');
  await shot('dashboard-computer');
  await page.setViewportSize({ width: 390, height: 844 }); await go('dashboard');

  // ---------- typing on the card ----------
  await page.locator('#aiCardQ').fill('Our utilities this month?'); await page.locator('#aiCardQ').press('Enter');
  await page.getByText('You spent $412.60').waitFor();
  ok(await page.locator('.ac .msg.q').filter({ hasText: 'utilities this month' }).count() === 1 && sentAi.filter(p => p === '/api/ai/ask').length === 1, 'the chat opened with the message sent once and an answer shown');
  ok(await boxClear() && await noSideways(), 'the typing box is above the bottom bar');
  // opening the chat also runs the Bookkeeper's own card-payment check, as the old tab did; no card payments here
  // ---------- a command ----------
  const gas = async () => { const S = await books(), u = S.accounts.find(a => a.name === 'Utilities').id; return S.txns.filter(t => t.payee === 'CITY GAS SERVICE' && t.categoryId === u).length; };
  await say('Move all that say CITY GAS to Utilities');
  const move = page.locator('.ac [data-act="taskGo"]'); await move.waitFor();
  ok(await gas() === 0 && /nothing|Move them/i.test(await page.locator('.ac .msg.a').last().innerText()), 'a command shows its confirm button and changes nothing yet');
  const tiny = await small(); if (tiny.length) console.log('small:', tiny);
  ok(tiny.length === 0 && await noSideways() && await boxClear(), 'buttons in the thread are at least 44px; box still clear');
  await shot('chat-phone');
  await page.setViewportSize({ width: 1280, height: 860 });
  ok(await boxClear() && await noSideways(), 'computer: the typing box is on screen');
  await shot('chat-computer');
  await page.setViewportSize({ width: 390, height: 844 });
  await move.click();
  ok(await gas() === 6, 'pressing it moves all 6');

  // ---------- "+" takes a statement file ----------
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const qbo = `OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKACCTFROM><BANKID>1<ACCTID>55001111<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>` +
    [['Sample Towel Supply', '-64.00'], ['Sample Towel Supply', '-71.00']].map((x, i) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>${today}<TRNAMT>${x[1]}<FITID>Z${i}<NAME>${x[0]}</STMTTRN>`).join('') + `</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.ac-plus').click();
  await (await chooser).setFiles({ name: 'sample-bank.qbo', mimeType: 'application/octet-stream', buffer: Buffer.from(qbo) });
  await page.locator('#bkCard').waitFor({ timeout: 20000 });
  ok(await page.locator('.ac .msg.q').filter({ hasText: 'sample-bank.qbo' }).count() === 1 && await page.locator('.ac .msg.q').filter({ hasText: 'utilities this month' }).count() === 1, 'the file joins the same thread as the questions');
  ok((await books()).txns.filter(t => t.payee === 'Sample Towel Supply').length === 2, 'the statement was brought in');
  const before = jobs.filter(p => /categorize/.test(p)).length;
  ok(await page.locator('.ac textarea, .ac input[type=text]').count() === 1, 'one typing box only');
  await say('towels for the rooms');
  await page.getByText('Got it. That goes under').waitFor();
  ok(jobs.filter(p => /categorize/.test(p)).length === before + 1 && await page.locator('.ac .msg.q').filter({ hasText: 'towels for the rooms' }).count() === 1, 'the words typed in the box answered the Bookkeeper\'s question');
  ok(await boxClear() && await noSideways(), 'box still clear with a question open');
  await shot('question-phone');
  const asks = sentAi.filter(p => p === '/api/ai/ask').length;
  await say('What did we spend on utilities?'); await page.waitForFunction(n => document.querySelectorAll('.ac .msg.a').length && !document.querySelector('.ac .spin'), asks);
  await page.waitForTimeout(300);
  ok(sentAi.filter(p => p === '/api/ai/ask').length === asks + 1 && await page.locator('#bkCard').count() === 1, 'a question asked while the Bookkeeper waits is still asked; the question stays open');
  const openPayee = (await page.locator('#bkCard b').first().innerText()).trim();
  const under = async () => { const S = await books(); return S.txns.filter(t => t.payee === openPayee && t.categoryId === S.accounts.find(a => a.name === 'Office Supplies').id).length; };
  ok(await under() === 0, 'nothing filed before "Yes"');
  await page.locator('#bkCard [data-act="bkYes"]').click();
  ok(await under() > 0, '"Yes" files them, as before');

  // ---------- More tools ----------
  await page.locator('.ac-more summary').click();
  const menu = await page.locator('.ac-menu button').allInnerTexts();
  ok(['Sort', 'Month-end', 'Summary', 'Problems', 'Receipts', 'Notes for the AI', 'Teach my AI PC'].every(n => menu.some(m => m.startsWith(n))), 'More tools has the other tools: ' + menu.join(', '));
  ok(await noSideways(), 'More tools fits the phone');
  await shot('more-tools');
  await page.locator('.ac-menu [data-tab="sort"]').click();
  ok(await page.getByRole('heading', { name: 'Sort what\'s uncategorized' }).count() === 1, 'More tools reaches Sort');
  await page.locator('.ac-link[data-tab="ask"]').click();
  ok(await page.locator('.ac .msg.q').filter({ hasText: 'utilities this month' }).count() === 1, 'Back to chat keeps the thread');

  // ---------- microphone and drag-and-drop ----------
  await page.locator('.ac-box #askMic').waitFor({ timeout: 8000 }).then(() => ok(true, 'the microphone button is in the typing box'), () => ok(false, 'the microphone button is in the typing box'));
  await page.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(['made up'], 'notes.zip', { type: 'application/zip' })); document.querySelector('#chat').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); });
  await page.getByText("I can't read notes.zip").waitFor().then(() => ok(true, 'a file dropped on the chat is taken in'), () => ok(false, 'a file dropped on the chat is taken in'));

  // ---------- old ways in, the other quick buttons ----------
  await page.evaluate(() => { window.ledgerDeskApp.viewState.ai.tab = 'chat'; window.ledgerDeskApp.go('ai'); });
  ok(await page.locator('.ac #bkIn').count() === 1 && await page.locator('.ac #askQ').count() === 1, 'the old "chat" key lands on the joined chat');
  await go('dashboard');
  const chooser2 = page.waitForEvent('filechooser'); await page.getByRole('button', { name: 'Add a statement' }).click(); await chooser2;
  ok(await page.locator('.ac').count() === 1, '"Add a statement" opens the chat and its file picker');
  await go('dashboard'); const n0 = sentAi.length; await page.getByRole('button', { name: 'Biggest expenses' }).click();
  await page.waitForTimeout(800);
  ok(sentAi.length === n0 + 1 && await page.locator('.ac .msg.q').filter({ hasText: 'biggest expenses last month' }).count() === 1, '"Biggest expenses" asks it');

  // ---------- host app insets, very large text ----------
  await page.evaluate(() => { const s = document.documentElement.style; document.documentElement.classList.add('inapp'); s.setProperty('--host-bottom-inset', '48px'); s.setProperty('--app-bottom-inset', '48px'); });
  ok(await boxClear(), 'with the app\'s bottom inset the box stays above the bar');
  await page.locator('#askQ').focus();
  ok(await page.evaluate(() => document.querySelector('.ac-box').getBoundingClientRect().bottom <= innerHeight - 48), 'typing inside the app (bar hidden): the box stays clear of the app\'s button');
  await page.evaluate(() => { document.activeElement.blur(); document.documentElement.classList.remove('inapp'); document.documentElement.style.cssText = 'font-size:24px'; });
  ok(await noSideways() && await boxClear(), 'large text: no sideways scroll, box still clear');
  ok(errors.length === 0, 'no errors on the page: ' + errors.join(' | '));
} catch (e) { console.log('FAIL ' + e.message); fails++; if (OUT) await page.screenshot({ path: path.join(OUT, 'failed.png') }); }
await browser.close(); ai.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
