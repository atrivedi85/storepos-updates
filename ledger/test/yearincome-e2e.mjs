// Browser check of "record the income for the whole year" in the AI chat, at 1280 and 390 wide.
// The AI computer is pretend; every company, name, date and amount is invented.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/yearincome-e2e.mjs [picture-folder]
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
const sleep = ms => new Promise(r => setTimeout(r, ms));
const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Test Innkeeper', admin: true, created: new Date().toISOString(), vault: nv.vault };
  ledger.setPw(u, await V.authFor(u.username, PW)); ledger.setRec(u, await V.recAuthFor(u.username, nv.recovery)); ledger.saveUser(u); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = ledger.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); ledger.setCfg(C); }
let jobs = [];
const ai = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
await new Promise(r => ai.on('open', () => { ai.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(r, 200); }));
ai.on('message', raw => { const m = JSON.parse(raw); if (m.t !== 'job') return; jobs.push(m.path); ai.send(JSON.stringify({ t: 'done', id: m.id, result: { answer: 'STAND-IN ANSWER', results: [] } })); });
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, colorScheme: 'dark' });
await context.clock.setFixedTime(new Date('2026-12-23T12:00:00'));
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const ready = () => page.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI && window.LedgerYearIncome && window.ledgerDeskApp.viewState.ai.depositsWaiting && window.ledgerDesk && window.ledgerDesk.ready && document.querySelector('#main').children.length, null, { timeout: 30000 });
const openChat = async () => { await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'ask'; L.go('ai'); }); await page.locator('#askQ').waitFor(); };

try {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill('pat@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready();
  await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'ask'; L.go('ai'); window.LedgerAI.ready(); });
  await page.locator('dialog.aic [data-v="yes"]').click();
  await page.evaluate(async () => {
    const L = window.ledgerDeskApp, S = L.S;
    S.company = 'Sample Motor Inn LLC'; S.txns = []; S.rules = []; S.auto = { by: { 'pat@example.com': false } };
    const chk = S.accounts.find(a => a.name === 'Business Checking').id, dep = S.accounts.find(a => a.sys === 'deposits').id, obe = S.accounts.find(a => a.sys === 'obe').id;
    S.accounts.push({ id: 'pay', name: 'Maple Payroll Checking 2222', type: 'asset', detail: 'bank', sys: '' }, { id: 'amex', name: 'Amex Sample 1001', type: 'liability', detail: 'credit', sys: '' },
      { id: 'rooms', name: 'Room Sales', type: 'income', detail: '', sys: '' });
    const util = S.accounts.find(a => a.name === 'Utilities').id;
    let n = 0; const t = (date, payee, amount, more) => S.txns.push(Object.assign({ id: 't' + (n++), date, payee, amount, accountId: chk, categoryId: dep, source: 'qbo', memo: '' }, more || {}));
    t('2026-01-01', 'Opening balance', 50000, { categoryId: obe, source: 'opening' });
    for (let m = 1; m <= 11; m++) {
      const d = x => '2026-' + String(m).padStart(2, '0') + '-' + x;
      t(d('03'), 'STRIPE TRANSFER ST-' + (7000 + m), 4000 + m); t(d('17'), 'STRIPE TRANSFER ST-' + (7100 + m), 3000.25);
      t(d('05'), 'BOOKING.COM BV ' + (500 + m), 1800 + m); t(d('08'), 'ORIG CO NAME:RIVER TOURS CCD ID 99' + m, 650);
      t(d('12'), 'MOBILE DEPOSIT', 420); t(d('15'), 'SAMPLE POWER CO', -310, { categoryId: util });
    }
    t('2026-03-09', 'EFT Debit Reversal', 310); t('2026-04-02', 'RETURN CHECK', 125); t('2026-05-20', 'ONLINE TRANSFER FROM CHK 2222', 5000);
    t('2026-06-11', 'SUPPLY BARN REFUND', 89.5); t('2026-07-01', 'ACCTVERIFY', 0.41); t('2026-08-14', 'SBA LOAN ADVANCE', 15000);
    t('2026-09-22', 'DEPOSIT', 12500); t('2026-10-19', 'CHECK DEPOSIT 1180', 940); t('2026-10-02', 'BEST BUY', -899, { accountId: 'amex', categoryId: util });
    L.save(); await window.ledgerServer.flushed();
    window.SEED = JSON.stringify(S);
  });
  const SEED = await page.evaluate(() => window.SEED);
  const reset = async () => {
    await page.evaluate(seed => {
      const L = window.ledgerDeskApp, ST = L.viewState.ai; document.getElementById('modal').hidden = true;
      Object.keys(L.S).forEach(k => delete L.S[k]); Object.assign(L.S, JSON.parse(seed)); L.save();
      ST.asking = false; ST.bk.busy = ''; L.acts.aiClearAll(); ST.bk.q = []; ST.bk.cur = null; ST.bk.yearLast = null; ST.draft = '';
    }, SEED);
    await openChat();
  };
  const say = async text => { jobs = []; await page.locator('#askQ').fill(text); await page.locator('.ac-box [data-act="aiAsk"]').click(); await sleep(200); };
  const last = () => page.locator('#chat > .msg.a:not(.bk-card)').last();
  const text = async () => (await last().innerText()).replace(/\s+/g, ' ');
  const card = () => page.locator('#chat .yi').last();
  const go = () => card().locator('.yi-go');
  const goText = async () => (await go().count()) ? go().innerText() : '';
  const press = async () => { await go().click(); await sleep(250); };
  const state = () => page.evaluate(() => {
    const L = window.ledgerDeskApp, S = L.S, chk = S.accounts.find(a => a.name === 'Business Checking');
    const bank = S.txns.filter(t => t.accountId === chk.id);
    return { txns: JSON.stringify(S.txns), bankN: bank.length, bankBal: L.C.natural(chk, L.C.debits(L.live())[chk.id]).toFixed(2), bankLines: JSON.stringify(bank),
      entries: S.txns.filter(t => t.yearInc).map(t => ({ date: t.date, payee: t.payee, amount: t.amount, store: t.store || '', cat: S.accounts.find(a => a.id === t.categoryId).name, acct: t.accountId === L.sysAcc('deposits').id, source: t.source })) };
  });
  const total = list => Math.round(list.reduce((s, e) => s + e.amount * 100, 0));
  const usd = c => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const reportProfit = year => page.evaluate(year => {
    const L = window.ledgerDeskApp; Object.assign(L.viewState.reports, { tab: 'pl', range: 'custom', from: year + '-01-01', to: L.today(), store: 'all' }); L.go('reports');
    const tr = Array.from(document.querySelectorAll('.qb-table tbody tr')).find(r => r.cells[0].innerText.trim() === 'Net Income');
    return tr ? tr.cells[1].innerText.trim().replace(/[$,]/g, '') : '';
  }, year);
  const shot = async (name, el) => {
    if (!OUT) return;
    await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; });
    await sleep(200); await (el || page).screenshot({ path: path.join(OUT, name + '.png') });
  };

  // ---------- the table ----------
  await reset();
  const start0 = await state();
  const wholeSales = 11 * (400000 + 300025 + 180000 + 65000) + 100 * (66 + 66);
  await say('record the income for the whole year');
  let a = await text();
  ok(/Income for Jan – Dec 2026/.test(a) && /Looks like sales/.test(a) && /I’m not sure/.test(a) && /Not income/.test(a), 'the table: ' + a.slice(0, 80));
  ok(/after the processor’s fee.*sales or occupancy tax.*not gross sales.*accountant/.test(a), 'says it is what reached the bank');
  ok(await goText() === 'Record ' + usd(wholeSales) + ' as income (Jan – Dec 2026)', 'button: ' + await goText());
  const ticks = () => card().locator('.yi-row').evaluateAll(rows => rows.map(r => r.querySelector('.yi-name b').textContent + (r.querySelector('input[type=checkbox]').checked ? ' +' : ' -')).sort().join('|'));
  ok(await ticks() === ['RIVER TOURS +', 'Stripe +', 'Booking.com +', 'Mobile deposits -', 'Unnamed deposits -', 'Check deposits -', 'SBA LOAN ADVANCE -', 'ONLINE TRANSFER FROM CHK -', 'RETURN CHECK -', 'EFT Debit Reversal -', 'SUPPLY BARN REFUND -', 'ACCTVERIFY -'].sort().join('|')
    || (await card().locator('.yi-row input[type=checkbox]:checked').count()) === 3, 'only the three sales kinds are ticked: ' + await ticks());
  ok((await state()).txns === start0.txns && !jobs.length, 'nothing changed, and the AI was not asked');
  ok(!(await card().locator('details.yi-sec').getAttribute('open')), '"Not income" is folded');
  const stripe = card().locator('.yi-row', { hasText: 'Stripe' });
  await stripe.locator('summary', { hasText: 'Show the transactions' }).click();
  ok(/01\/03\/2026/.test(await stripe.innerText()) && /STRIPE TRANSFER ST-7001/.test(await stripe.innerText()) && /\$4,001\.00/.test(await stripe.innerText()), 'its transactions: date, the bank\'s words, amount');
  await stripe.locator('[data-tlmore]').click();
  ok(await stripe.locator('.tl-line:visible').count() === 22, 'Show all 22');
  await shot('income-1-table', page);
  await stripe.locator('summary').click();
  // ticks and categories change the button, and nothing else
  await card().locator('.yi-row', { hasText: 'Mobile deposits' }).locator('input[type=checkbox]').check();
  ok((await goText()).includes(usd(wholeSales + 11 * 42000)), 'ticking the mobile deposits adds them: ' + await goText());
  await card().locator('.yi-row', { hasText: 'Mobile deposits' }).locator('input[type=checkbox]').uncheck();
  await card().locator('[data-yi="all"]').selectOption({ label: 'Room Sales' });
  await card().locator('.yi-row', { hasText: 'RIVER TOURS' }).locator('[data-yi="cat"]').selectOption({ label: 'Sales' });
  ok((await state()).txns === start0.txns, 'still nothing changed');

  // ---------- record ----------
  await press();
  let s = await state();
  a = await text();
  ok(s.entries.length === 33 && total(s.entries) === wholeSales && s.entries.every(e => e.acct && e.source === 'income'), '33 income lines on the deposits account, ' + usd(total(s.entries)));
  const oct = s.entries.find(e => e.payee === 'Stripe deposits, October 2026');
  ok(oct && oct.date === '2026-10-31' && oct.amount === 7010.25 && oct.cat === 'Room Sales' && s.entries.find(e => /RIVER TOURS deposits, October/.test(e.payee)).cat === 'Sales', 'one line per kind per month, last day of the month, the categories chosen');
  ok(s.bankN === start0.bankN && s.bankBal === start0.bankBal && s.bankLines === start0.bankLines, 'the bank account: same lines, same balance ' + s.bankBal);
  const said = (/Recorded (\$[\d,.]+)\. Your profit for 2026 is now (-?\$[\d,]+\.\d\d)\./.exec(a) || []);
  ok(said[1] === usd(wholeSales) && said[2] && said[2].replace(/[$,]/g, '') === await reportProfit('2026'), 'says ' + said[1] + ' and the profit of the Profit & Loss, ' + said[2]);
  await openChat();
  await last().locator('summary').click();
  await shot('income-2-recorded', page);
  await last().locator('[data-act="yiPL"]').click();
  ok(await page.evaluate(() => window.ledgerDeskApp.view === 'reports'), 'the link opens the report');
  await openChat();

  // what is left and the profit note agree
  const waiting = 11 * 42000 + 1250000 + 94000;
  await say('is everything done?'); a = await text();
  ok(a.includes(usd(waiting) + ' of bank deposits not recorded as income') && /13 deposits/.test(a), '"what is left": ' + usd(waiting) + ', 13 deposits');
  await say('whats my profit this year'); ok((await page.locator('#chat').innerText()).includes(usd(waiting) + ' of bank deposits (all dates) is not recorded'), 'the profit note says the same');
  await say('is october done?'); a = await text(); ok(/2 bank deposits \(\$1,360\.00\)/.test(a), 'October lists only the two unrecorded ones: ' + a.slice(0, 160));

  // ---------- twice ----------
  await say('record income for 2026'); a = await text();
  ok(/already recorded as income and left out/.test(a) && !(await ticks()).includes('Stripe') && await goText() === '', 'a second time there is nothing ticked and no button');
  ok((await state()).entries.length === 33, 'still 33');

  // ---------- a later statement ----------
  await page.evaluate(() => { const L = window.ledgerDeskApp, t = L.S.txns.find(x => x.payee.startsWith('STRIPE')); L.S.txns.push(Object.assign({}, t, { id: 'late', date: '2026-11-28', payee: 'STRIPE TRANSFER ST-LATE', amount: 77.77 })); L.save(); });
  await say('record income for november');
  ok(await goText() === 'Record $77.77 as income (November 2026)', 'only the new line is offered: ' + await goText());

  // ---------- undo, later, by typing; then right after ----------
  await say('undo the income for 2026'); a = await text(); s = await state();
  ok(s.entries.length === 0 && /removed 33 income lines/.test(a), 'undo the income for 2026: ' + a.slice(0, 90));
  ok(s.txns === await page.evaluate(() => JSON.stringify(window.ledgerDeskApp.S.txns)) && s.bankN === start0.bankN + 1, 'the bank lines stay');
  await reset();
  await say('record income through november'); await press();
  await say('undo'); ok((await state()).txns === start0.txns, '"undo" right after puts the books back exactly');
  await say('record income through november'); await press();
  await last().locator('[data-act="yiUndo"]').click(); await sleep(200);
  ok((await state()).txns === start0.txns, 'the Undo button right after, too');
  await say('record income for october'); await press();
  ok((await state()).entries.length === 3 && (await state()).entries.every(e => e.date === '2026-10-31'), 'one month only');
  await page.evaluate(() => window.ledgerServer.flushed());
  await page.reload(); await ready(); await openChat();
  ok((await state()).entries.length === 3, 'kept after a reload');
  await say('undo the income for october');
  ok((await state()).txns === start0.txns, 'and undone exactly after the reload');

  // ---------- through a month; asking which months ----------
  await reset();
  await say('record income'); a = await text();
  ok(/For which months/.test(a) && (await last().locator('button').allInnerTexts()).join('|') === 'Whole year so far (Jan – Dec 2026)|Through last month (Jan – Nov 2026)|Last month only (November 2026)', 'asks which months');
  await last().locator('button', { hasText: 'Through last month' }).click(); await sleep(200);
  ok((await goText()).endsWith('(Jan – Nov 2026)'), 'through last month');
  await say('record income through september'); await press();
  s = await state();
  ok(s.entries.length === 27 && s.entries.every(e => e.date <= '2026-09-30'), 'through September: 27 lines');
  // deleting one by hand frees its lines
  await page.evaluate(() => { const L = window.ledgerDeskApp; L.deleteTxns([L.S.txns.find(t => t.payee === 'Stripe deposits, March 2026').id]); });
  await openChat(); await say('record income for march');
  ok(await goText() === 'Record ' + usd(700325) + ' as income (March 2026)', 'a deleted entry frees its lines: ' + await goText());
  await say('how much income this year'); ok(!(await page.locator('#chat > .msg.a').last().locator('.yi').count()), 'a question about income does not open the table');

  // ---------- typed by hand, and recorded line by line ----------
  await reset();
  await page.evaluate(() => { const L = window.ledgerDeskApp, dep = L.sysAcc('deposits').id, line = L.S.txns.find(t => t.payee === 'ORIG CO NAME:RIVER TOURS CCD ID 992');
    L.S.txns.push({ id: 'hand', date: '2026-01-31', payee: 'January room money', amount: 2000, accountId: dep, categoryId: 'rooms', source: 'income' },
      { id: 'sales1', date: line.date, payee: line.payee, amount: line.amount, accountId: dep, categoryId: 'rooms', source: 'income' }); L.save(); });
  await say('record income through november'); a = await text();
  ok(/You already recorded \$2,000\.00 by hand in these dates/.test(a) && /January room money/.test(a), 'the hand-typed entry is shown');
  const eleven = 11 * (400000 + 300025 + 180000 + 65000) + 100 * (66 + 66);
  ok((await goText()).includes(usd(eleven - 65000 - 200000)), 'taken off, and the line recorded by Do my books left out: ' + await goText());
  await card().locator('[data-yi="hand"]').uncheck();
  ok((await goText()).includes(usd(eleven - 65000)), 'unticked: not taken off');
  await card().locator('[data-yi="hand"]').check(); await press();
  s = await state();
  ok(total(s.entries) === eleven - 265000, 'recorded ' + usd(total(s.entries)));
  await say('record income through november'); ok(await goText() === '', 'and nothing again');

  // ---------- stores ----------
  await reset();
  await page.evaluate(() => { const L = window.ledgerDeskApp; L.S.stores = [{ id: 'east', name: 'East <Inn>' }, { id: 'west', name: 'West Inn' }];
    L.S.txns.forEach(t => { if (/STRIPE/.test(t.payee)) t.store = 'east'; if (/BOOKING/.test(t.payee)) t.store = 'west'; }); L.save(); });
  await say('record income for october');
  ok((await text()).includes('East <Inn>') && !(await page.locator('#chat inn').count()), 'the store is named, and escaped');
  await press(); s = await state();
  ok(s.entries.find(e => /Stripe/.test(e.payee)).store === 'east' && s.entries.find(e => /Booking/.test(e.payee)).store === 'west', 'each line keeps its store');

  // ---------- the buttons on "what is left" and on the deposits account ----------
  await reset();
  await say('what is left to do'); await last().locator('button', { hasText: 'Record as income' }).click(); await sleep(200);
  ok(/For which months/.test(await text()), '"Record as income" on the deposits row asks which months');
  await page.evaluate(() => { const L = window.ledgerDeskApp; Object.assign(L.viewState.register, { acct: L.sysAcc('deposits').id, range: 'all', from: '', to: '', q: '', only: null, uncat: false }); L.go('register'); });
  await page.locator('.yi-reg [data-act="yiStart"]').click(); await sleep(200);
  ok(/For which months/.test(await text()), 'and on the deposits account');

  // ---------- big books ----------
  await reset();
  await page.evaluate(() => { const L = window.ledgerDeskApp, t = L.S.txns.find(x => x.payee.startsWith('STRIPE'));
    for (let i = 0; i < 2000; i++) L.S.txns.push(Object.assign({}, t, { id: 'big' + i, date: '2026-' + String(1 + i % 11).padStart(2, '0') + '-' + String(1 + i % 27).padStart(2, '0'), payee: ['STRIPE TRANSFER', 'EXPEDIA', 'MOBILE DEPOSIT', 'RIVER TOURS'][i % 4], amount: 10 + i % 90 })); });
  let t0 = Date.now(); await page.locator('#askQ').fill('record income for 2026'); await page.locator('.ac-box [data-act="aiAsk"]').click(); await go().waitFor();
  ok(Date.now() - t0 < 4000, '2,000 more lines: the table in ' + (Date.now() - t0) + ' ms');
  t0 = Date.now(); await card().locator('.yi-row input[type=checkbox]').first().click(); await go().waitFor(); ok(Date.now() - t0 < 2000, 'a tick in ' + (Date.now() - t0) + ' ms');

  // ---------- phone ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await reset(); await say('record income through november'); await sleep(300);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && Array.from(document.querySelectorAll('#chat, #chat .yi, #chat .yi-row')).every(e => e.scrollWidth <= e.clientWidth + 1)), 'nothing runs off the side at 390 wide');
  ok(await go().evaluate(b => b.getBoundingClientRect().height >= 40), 'the button is big enough to tap');
  await page.setViewportSize({ width: 390, height: 2150 }); await sleep(300);
  await page.evaluate(() => { const c = document.querySelector('#chat'), q = c.querySelector(':scope > .msg.q'); if (q) c.scrollTop += q.getBoundingClientRect().top - c.getBoundingClientRect().top - 6; });
  await shot('income-3-phone');
  await page.setViewportSize({ width: 1280, height: 1000 });

  // ---------- the button that starts it, and the Profit & Loss for the dates that were asked ----------
  const shot = async n => { if (OUT) await page.screenshot({ path: path.join(OUT, n + '.png') }); };
  await reset();
  const chip = page.locator('.ac-foot [data-act="yiStart"]');
  ok(await chip.count() === 1 && /Record my income/.test(await chip.innerText()), 'the chat has a "Record my income" button'); await shot('income-button');
  await chip.click(); await sleep(200); ok(/For which months/.test(await text()), 'it asks for which months');
  const report = () => page.evaluate(() => { const L = window.ledgerDeskApp; return { view: L.view, range: L.reportRange().join(' '), text: document.querySelector('#main').innerText.replace(/\s+/g, ' ') }; });
  await openChat(); await say('Show me the P&L for the first 6 months'); let rep = await report();
  ok(rep.view === 'reports' && rep.range === '2026-01-01 2026-06-30' && /January (?:1 )?(?:through|-|–|to) June (?:30, )?2026/.test(rep.text), 'P&L for the first 6 months: ' + rep.range); await shot('report-6-months');
  ok(/not recorded as income yet/.test(rep.text) && await page.locator('.yi-pl [data-act="yiStart"]').count() === 1, 'the P&L says income is still to be recorded, with the button');
  await openChat(); ok(/from 01\/01\/2026 to 06\/30\/2026/.test(await text()), 'the chat says which dates it opened');
  await say('no, just january to march'); rep = await report(); ok(rep.view === 'reports' && rep.range === '2026-01-01 2026-03-31', 'only new dates: the same report again, ' + rep.range);
  await openChat(); await say('show me the p&l for 6 months'); rep = await report(); ok(rep.view === 'ai' && /Which dates/.test(await text()), 'dates it does not understand: asked, nothing else is shown');
  await say('first half'); rep = await report(); ok(rep.range === '2026-01-01 2026-06-30', 'and the answer opens it');
  await openChat(); await say('show me the balance sheet as of june 30'); rep = await report(); ok(rep.range.endsWith('2026-06-30') && /Balance Sheet/.test(rep.text), 'balance sheet as of June 30');
  await openChat(); await say('show me the p&l'); rep = await report(); ok(rep.range === '2026-01-01 2026-12-23', 'no dates: this year so far'); ok(!jobs.length, 'no AI is needed');
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(200); await shot('report-phone'); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'nothing sticks out on a phone'); await page.setViewportSize({ width: 1280, height: 1000 });
  await openChat(); await say('record income through november'); await press();

  // ---------- AI off, and view only ----------
  await reset();
  await page.evaluate(async () => { await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: false }); await window.ledgerServer.flushed(); });
  ai.close(); await page.reload(); await ready(); await openChat();
  await say('record income through november'); await press();
  ok((await state()).entries.length === 33, 'AI off: it works');
  await say('undo'); ok((await state()).entries.length === 0, 'and undo too');
  await page.evaluate(() => { const SV = window.ledgerServer, c = SV.current; SV.current = () => Object.assign({}, c(), { role: 'view' }); });
  const before = await state();
  await say('record income through november'); a = await text();
  ok(/Looks like sales/.test(a) && await go().count() === 0 && /only view/.test(a), 'view only: the table without the button');
  await say('undo the income for 2026'); ok((await state()).txns === before.txns, 'view only: nothing changes');
  ok(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) { console.log('FAIL ' + e.stack); fails++; if (OUT) await page.screenshot({ path: path.join(OUT, 'failed.png') }).catch(() => {}); }
console.log(fails ? fails + ' FAILED, ' + passes + ' passed' : 'ALL ' + passes + ' CHECKS PASSED');
await browser.close(); ai.close(); h.close();
process.exit(fails ? 1 : 0);
