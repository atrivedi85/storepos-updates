// Browser check of the chat's tables and follow-ups ("show me those payments") at 1280, 820 and 390 wide.
// The AI computer is pretend; every company, name, date and amount is invented.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/chatlist-e2e.mjs [screenshot-folder]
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
let fails = 0, passes = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (c) passes++; else fails++; };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Test Baker', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(u, await V.authFor(u.username, PW)); ledger.setRec(u, await V.recAuthFor(u.username, nv.recovery)); ledger.saveUser(u); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = ledger.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); ledger.setCfg(C); }
const jobs = [];
const ai = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
await new Promise(r => ai.on('open', () => { ai.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(r, 200); }));
ai.on('message', raw => {
  const m = JSON.parse(raw); if (m.t !== 'job') return;
  const body = m.body || m.data || {}; jobs.push({ path: m.path, body });
  let result = { answer: 'The fees are **Permit Fees** paid to **CITY PERMIT OFFICE**.\n\n* **Checking**: paid on 2026-09-04\n* one a month <img src=x onerror=alert(1)>' };
  if (/categorize/.test(m.path)) result = { results: (body.txns || []).map(t => ({ id: t.id, category: 'Office Supplies', confidence: 'low', reason: 'a made-up reason' })) };
  else if (/Give ONLY a JSON object/.test(body.question || '')) result = { answer: '{"words":["hardware"],"min":100}' };
  ai.send(JSON.stringify({ t: 'done', id: m.id, result }));
});

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, colorScheme: 'dark' });
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const ready = () => page.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI && window.LedgerChatRules && window.ledgerDesk && window.ledgerDesk.ready && document.querySelector('#main').children.length, null, { timeout: 30000 });
const shot = async name => { if (OUT) { await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(OUT, name + '.png') }); } };
const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const askAi = () => jobs.filter(j => /\/ask$/.test(j.path));
const say = async text => { await page.locator('#askQ').fill(text); await page.locator('.ac-box [data-act="aiAsk"]').click(); await page.waitForTimeout(120); };
const last = () => page.locator('#chat > .msg.a').last();
const lastTable = () => page.locator('#chat .cl').last();
const rows = () => lastTable().locator('tbody tr');
const payees = () => lastTable().locator('tbody td.cl-p').allInnerTexts();
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth &&
  [...document.querySelectorAll('.cl-scroll')].every(e => e.scrollWidth <= e.clientWidth + 1));
const subject = () => page.evaluate(() => window.ledgerDeskApp.viewState.ai.subject().sort().join(','));

// invented books: a bank account with a long memo name, a card with two payments waiting, opening balances
const fresh = async () => {
  await page.evaluate(async () => {
    const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id;
    S.company = 'Sample Motor Inn LLC'; S.txns = []; S.rules = []; delete S.cardPayFrom; delete S.cardPaySkip; delete S.cardPayNo; delete S.payeeInfo;
    S.accounts = S.accounts.filter(a => !['card1', 'bank2'].includes(a.id));
    S.accounts.push({ id: 'card1', name: 'Amex Sample Blue •1111', type: 'liability', detail: 'credit', sys: '' }, { id: 'bank2', name: 'Maple Sample Checking •2222', type: 'asset', detail: 'bank', sys: '' });
    if (!S.accounts.some(a => a.name === 'Permit Fees')) S.accounts.push({ id: 'permit', name: 'Permit Fees', type: 'expense', detail: '', sys: '' });
    const t = (tid, date, payee, amount, acct, cat, more) => S.txns.push(Object.assign({ id: tid, date, payee, amount, accountId: acct, categoryId: cat, source: 'qbo', memo: '' }, more || {}));
    const chk = id('Business Checking'), unOut = S.accounts.find(a => a.sys === 'uncatOut').id, unIn = S.accounts.find(a => a.sys === 'uncatIn').id, obe = S.accounts.find(a => a.sys === 'obe').id;
    t('o1', '2026-01-01', 'Opening balance', 7000, chk, obe, { source: 'opening' });
    t('o2', '2026-01-01', 'Opening balance', -900, 'card1', obe, { source: 'opening' });
    t('p1', '2026-02-10', 'MOBILE PAYMENT THANK YOU', 410, 'card1', unIn);
    t('p2', '2026-05-14', 'MOBILE PAYMENT THANK YOU', 520, 'card1', unIn);
    for (let m = 1; m <= 9; m++) t('f' + m, '2026-0' + m + '-04', 'CITY PERMIT OFFICE', -(100 + m), chk, id('Permit Fees'), { memo: 'monthly permit ' + m });
    for (let i = 0; i < 30; i++) t('g' + i, '2026-08-' + String(i % 28 + 1).padStart(2, '0'), 'RIVER GAS SERVICE', -(20 + i), chk, unOut);
    t('h1', '2026-09-09', 'HARBOR HARDWARE #12', -240, 'card1', unOut);
    t('h2', '2026-03-09', 'HARBOR HARDWARE #12', -35, 'card1', unOut);
    t('b1', '2026-07-02', 'BLUE TABLET DINER', -12, 'card1', id('Travel'));
    t('b2', '2026-06-02', 'THE BOOKLET INN', -18, 'card1', id('Travel'));
    L.save(); L.viewState.ai.chat = []; L.viewState.ai.bk.msgs = []; L.render(); await window.ledgerServer.flushed();
  });
  await page.reload(); await ready();
  await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'ask'; L.go('ai'); });
  await page.locator('#askQ').waitFor();
};

try {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill('pat@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready();
  // say yes to the AI computer once
  await page.evaluate(() => { const L = window.ledgerDeskApp; L.S.company = 'Sample Motor Inn LLC'; L.viewState.ai.tab = 'ask'; L.go('ai'); window.LedgerAI.ready(); });
  await page.locator('dialog.aic [data-v="yes"]').click();

  for (const [width, height] of [[1280, 1000], [820, 1000], [390, 844]]) {
    const W = width + ': ';
    await page.setViewportSize({ width, height });
    await fresh();

    // ---------- photo 1: a question about a card is on screen, "Show me the transaction" ----------
    await page.locator('[data-act="bkStart"]').click();
    await page.locator('#bkCard').waitFor({ timeout: 20000 });
    ok(/2 payments to Amex Sample Blue/.test(await page.locator('#bkCard').innerText()), W + 'the card question is on screen');
    const asked = askAi().length;
    await say('Show me the transaction');
    await lastTable().waitFor();
    ok(await rows().count() === 2 && (await payees()).every(p => p === 'MOBILE PAYMENT THANK YOU'), W + 'the two payments of the question, nothing else');
    const text = await lastTable().innerText();
    ok(/05\/14\/2026/.test(text) && /02\/10\/2026/.test(text) && text.indexOf('05/14/2026') < text.indexOf('02/10/2026') && /2 transactions/.test(text) && /\$930\.00 in card payments/.test(text) && /Card payment: which bank\?/.test(text) && /Amex Sample Blue/.test(text), W + 'date, account, category, count and total, newest first');
    ok(!/Opening balance/.test(text) && askAi().length === asked, W + 'no opening balances, and the AI was not asked');
    ok(await page.locator('#bkCard').count() === 1 && await noSideways(), W + 'the question is still there; no sideways scroll');
    if (width === 1280) await shot('chat-real-1-those');
    if (width === 390) {
      ok(await page.evaluate(() => getComputedStyle(document.querySelector('.cl-t tr:last-child')).display === 'grid'), W + 'on a phone the rows are cards');
      ok(await page.evaluate(() => [...document.querySelectorAll('.cl-t tbody tr, .cl .bk-btns .btn')].every(e => e.getBoundingClientRect().height >= 43.5)), W + 'cards and buttons are at least 44px');
      await shot('chat-real-3-phone');
    } else ok(await page.evaluate(() => getComputedStyle(document.querySelector('.cl-t tr:last-child')).display === 'table-row'), W + 'a real table');

    // ---------- photo 3: "let me see ..." never matches inside other words ----------
    await say('let me see permit fees payments');
    ok(await rows().count() === 9 && (await payees()).every(p => p === 'CITY PERMIT OFFICE'), W + '"let" is not found inside TABLET or BOOKLET');
    await say('only September');
    ok(await rows().count() === 1 && /09\/04\/2026/.test(await lastTable().innerText()), W + '"only September" narrows the same list');
    await say('how much is that in total');
    ok(await rows().count() === 1 && /money out \$109\.00/.test(await lastTable().innerText()), W + 'the total is worked out by the app');
    await say('why is it there');
    ok(/Permit Fees/.test(await last().innerText()) && /8 other|No reason|same as|Rule/i.test(await last().innerText()), W + 'why: says where it is and why');
    await page.evaluate(() => { const real = window.LedgerPayeeAbout; window.askedAbout = []; window.LedgerPayeeAbout = n => { window.askedAbout.push(n); return n[0] === 'CITY PERMIT OFFICE' ? Promise.resolve([{ name: n[0], what: 'An invented permit desk.', from: 'books', why: '' }]) : real(n); }; });
    await say('what is this one');
    await page.getByText('An invented permit desk.').last().waitFor();
    ok(await page.evaluate(() => JSON.stringify(window.askedAbout) === '[["CITY PERMIT OFFICE"]]'), W + 'what is this one asks about the subject\'s payee');
    ok(/CITY PERMIT OFFICE/.test(await last().innerText()) && /monthly permit 9/.test(await last().innerText()), W + 'what is this one: its details');
    ok(askAi().length === asked, W + 'none of that asked the AI');

    // ---------- a change is proposed, never done directly ----------
    await say('show me harbor hardware');
    ok(await rows().count() === 2, W + 'naming something new changes what we are talking about');
    await say('put them under Office Supplies');
    const go = page.locator('.ac [data-act="taskGo"]').last(); await go.waitFor();
    const under = async () => { const S = await books(), c = S.accounts.find(a => a.name === 'Office Supplies').id; return S.txns.filter(t => /HARBOR/.test(t.payee) && t.categoryId === c).length; };
    ok(await under() === 0, W + 'nothing changes before the button');
    await go.click();
    ok(await under() === 2, W + 'the button moves both');

    // ---------- photo 2: the AI's answer, then "show me those payments" ----------
    await say('What did we pay the permit people?');
    await page.locator('.cl-md ul').last().waitFor();
    const answer = last();
    ok(await answer.locator('b').first().innerText() === 'Permit Fees' && !/\*/.test(await answer.innerText()) && await answer.locator('li').count() === 2, W + 'bold and lists are drawn, no stars');
    ok(await answer.locator('img').count() === 0 && /09\/04\/2026/.test(await answer.innerText()), W + 'no HTML from the AI; dates as MM/DD/YYYY');
    await say('show me those payments');
    ok(await rows().count() === 9 && /monthly permit 3/.test(await lastTable().innerText()) && /Business Checking/.test(await lastTable().innerText()), W + 'those payments: every line with its details');

    // ---------- over 25: Show all; Open in Transactions; a row opens the edit window ----------
    await say('show me river gas');
    ok(await rows().count() === 25 && /30 transactions/.test(await lastTable().innerText()) && /money out \$1,035\.00/.test(await lastTable().innerText()), W + '25 shown, count and total of all 30');
    if (width === 1280) { await page.evaluate(() => { const c = document.querySelector('#chat'), t = [...c.querySelectorAll('.cl')].pop(); c.scrollTop += t.getBoundingClientRect().top - c.getBoundingClientRect().top - 60; }); await shot('chat-real-2-table'); }
    await lastTable().getByRole('button', { name: 'Show all 30' }).click();
    ok(await rows().count() === 30, W + 'Show all');
    ok(await noSideways(), W + 'no sideways scroll');
    await rows().first().locator('.cl-open').click();
    await page.locator('#mMemo').waitFor();
    await page.locator('#mMemo').fill('edited from the chat'); await page.locator('#mSave').click();
    await page.locator('#askQ').waitFor();
    ok(/edited from the chat/.test(await lastTable().innerText()), W + 'a row opens the edit window, and the table shows the change');
    await lastTable().getByRole('button', { name: 'Open in Transactions' }).click();
    ok(/only the 30 transactions from the chat/.test(await page.locator('.cl-only').innerText()) && await page.evaluate(() => window.ledgerDeskApp.registerRows().length) === 30, W + 'Open in Transactions shows the same lines');
    await page.locator('.cl-only').getByRole('button', { name: 'Show all transactions' }).click();
    ok(await page.evaluate(() => window.ledgerDeskApp.registerRows().length) > 30, W + 'and all of them again');
    await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'ask'; L.go('ai'); });

    // ---------- the AI is given the lines being looked at ----------
    await say('is that a lot?');
    await page.waitForTimeout(400);
    const ctx = askAi().at(-1).body.context;
    ok(/WHAT THE PERSON IS LOOKING AT/.test(ctx) && /RIVER GAS SERVICE/.test(ctx.split('WHAT THE PERSON IS LOOKING AT')[1]), W + 'the AI gets the subject\'s lines');

    // ---------- a harder one: the AI gives only a filter ----------
    await say('show me the big ticket stuff from the toolshop guys');
    await page.getByText('This is how I understood it').last().waitFor();
    ok(await rows().count() === 1 && (await payees())[0] === 'HARBOR HARDWARE #12', W + 'the table is built by code from the AI\'s filter');

    // ---------- nothing to point at: one short question with buttons ----------
    await page.evaluate(() => { window.ledgerDeskApp.viewState.ai.bk.q = []; window.ledgerDeskApp.viewState.ai.bk.cur = null; });
    await page.locator('.ac-more summary').click(); await page.locator('.ac-menu [data-act="aiClearAll"]').click();
    const n = askAi().length;
    await say('show me those');
    ok(/Which transactions do you mean\?/.test(await last().innerText()) && await last().locator('button').count() === 4 && await page.locator('#chat .cl').count() === 0 && askAi().length === n, W + 'it asks, with buttons, and guesses nothing');
    await last().getByRole('button', { name: 'Card payments' }).click();
    ok(await rows().count() === 2 && await noSideways(), W + 'a button answers it');
  }

  // ---------- a change made from the list also closes the question it answered ----------
  await fresh();
  await page.locator('[data-act="bkStart"]').click();
  await page.locator('#bkCard').waitFor({ timeout: 20000 });
  // the card payment question and the payee question can come in either order: skip until the payee one is up
  await page.locator('#bkCard [data-act="bkSkip"]').click();
  await page.waitForTimeout(300);
  for (let i = 0; i < 3 && !(await page.locator('#bkCard [data-act="bkPick"]').count()); i++) { await page.locator('#bkCard [data-act="bkSkip"]').click(); await page.waitForTimeout(300); }
  await page.locator('#bkCard [data-act="bkPick"]').waitFor();
  const open = (await page.locator('#bkCard b').first().innerText()).trim();
  await say('put them under Office Supplies');
  await page.locator('.ac [data-act="taskGo"]').last().click();
  ok(await page.evaluate(p => { const L = window.ledgerDeskApp; return !L.S.txns.some(t => t.payee === p && L.isUncat(t)); }, open) &&
    !((await page.locator('#bkCard').count()) && (await page.locator('#bkCard').innerText()).includes(open)), 'the question about ' + open + ' is closed once its lines are filed');

  // ---------- the Do my books card ----------
  await fresh();
  const db = await page.evaluate(async () => {
    const D = window.LedgerDoBooks; D.open(); await new Promise(r => setTimeout(r, 1500));
    const ids = D.current(), sub = window.ledgerDeskApp.viewState.ai.subject(); D.dlg.close();
    return { ids: ids.sort().join(), sub: sub.sort().join() };
  });
  ok(db.ids && db.ids === db.sub, 'the Do my books card is what "those" means while it is open');

  // ---------- the column says what each side of a card payment is waiting for ----------
  await fresh();
  await page.evaluate(() => {
    const L = window.ledgerDeskApp, S = L.S, chk = S.accounts.find(a => a.name === 'Business Checking').id, unOut = S.accounts.find(a => a.sys === 'uncatOut').id;
    S.accounts.push({ id: 'card2', name: 'Amex Sample Gold •2222', type: 'liability', detail: 'credit', sys: '' });
    S.txns.push({ id: 'bk1', date: '2026-10-15', payee: 'AMEX EPAYMENT ACH PMT', amount: -333, accountId: chk, categoryId: unOut, source: 'qbo', memo: '' }); L.save();
  });
  const column = async q => { await say(q); await page.waitForTimeout(200); return (await lastTable().locator('tbody td.cl-c').allInnerTexts()).join('|'); };
  ok(await column('show me the 333 payment') === 'Card payment: which card?', 'the bank line to a card asks which card');
  ok(await column('show me the 520 payment') === 'Card payment: which bank?', 'the card\'s own line still asks which bank');
  ok(errors.length === 0, 'no errors on the page: ' + errors.join(' | '));
} catch (e) { console.log('FAIL ' + e.message); fails++; if (OUT) await page.screenshot({ path: path.join(OUT, 'failed.png') }); }
await browser.close(); ai.close(); h.close();
console.log(passes + ' passed, ' + (fails ? fails + ' FAILED' : 'ALL OK')); process.exit(fails ? 1 : 0);
