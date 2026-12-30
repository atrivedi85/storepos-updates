// Browser check of credit card payments being recognized by themselves, at a computer width (1280) and a phone width (390).
// All companies, names and amounts are made up. Nothing goes to any AI computer.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/cardpay-e2e.mjs [screenshot-folder]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Test Baker', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(u, await V.authFor(u.username, PW)); ledger.setRec(u, await V.recAuthFor(u.username, nv.recovery)); ledger.saveUser(u); }

const CARD = 'Amex Sample Business •1111';
const qbo = (kind, id, rows) => `OFXHEADER:100\n\n<OFX>${kind === 'credit' ? '<CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CCACCTFROM><ACCTID>' + id + '</CCACCTFROM>' : '<BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>' + id + '<ACCTTYPE>CHECKING</BANKACCTFROM>'}<BANKTRANLIST>${rows.map((r, i) => `<STMTTRN><TRNTYPE>OTHER<DTPOSTED>${r[0].replace(/-/g, '')}<TRNAMT>${r[2]}<FITID>${id}-${r[0]}-${i}<NAME>${r[1]}</STMTTRN>`).join('')}</BANKTRANLIST>${kind === 'credit' ? '</CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1>' : '</STMTRS></STMTTRNRS></BANKMSGSRSV1>'}</OFX>`;
const PAYS = [['2026-05-12', 100], ['2026-07-13', 200], ['2026-07-16', 300], ['2026-09-09', 400]];

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const sent = []; page.on('request', r => { const u = new URL(r.url()); if (/\/api\/ai\//.test(u.pathname) && r.method() === 'POST') sent.push(u.pathname); if (u.origin !== new URL(h.url).origin && !/^(data|blob):/.test(u.protocol)) sent.push(u.href); });
const ready = () => page.waitForFunction(() => window.ledgerDeskApp && window.LedgerCardPay && window.ledgerDesk && window.ledgerDesk.ready && document.querySelector('#main').children.length, null, { timeout: 30000 });
const go = (v, opts) => page.evaluate(([v, o]) => window.ledgerDeskApp.go(v, o), [v, opts]);
const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const quiet = () => page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; });
const text = sel => page.locator(sel).innerText();
const shot = async name => { if (OUT) { await quiet(); await page.waitForTimeout(250); await page.screenshot({ path: path.join(OUT, name + '.png') }); } };
// balances and Profit & Loss, straight from the books
const totals = () => page.evaluate(() => {
  const L = window.ledgerDeskApp, d = L.C.debits(L.live()), r = n => Math.round(n * 100) / 100;
  const bal = name => { const a = L.S.accounts.find(x => x.name === name); return a ? L.C.natural(a, d[a.id]) : 0; };
  const type = t => r(L.S.accounts.filter(a => a.type === t).reduce((n, a) => n + L.C.natural(a, d[a.id]), 0));
  return { chk: bal('Business Checking'), card: bal('Amex Sample Business •1111'), income: type('income'), expense: type('expense'), balanced: Math.abs(type('asset') - type('liability') - type('equity') - type('income') + type('expense')) < 0.005 };
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const openCard = (uncat = true) => page.evaluate(([name, uncat]) => { const L = window.ledgerDeskApp, id = L.S.accounts.find(a => a.name === name).id; L.viewState.register.sel = new Set(); L.go('register', { acct: id, uncat, q: '', range: 'all', from: '', to: '', full: false, dir: '' }); }, [CARD, uncat]);
const openBank = () => page.evaluate(() => { const L = window.ledgerDeskApp, id = L.S.accounts.find(a => a.name === 'Business Checking').id; L.go('register', { acct: id, uncat: false, q: '', range: 'all', from: '', to: '', full: false, dir: '' }); });
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth);
const importQbo = async (name, body, target) => {
  await go('import');
  await page.locator('#fileIn').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(body) });
  await page.locator('.stmt [data-act=doImport]').waitFor();
  if (target) await page.locator('.stmt select[data-change=impTarget]').selectOption({ label: target });
  await page.locator('.stmt [data-act=doImport]').click();
};
// a company with a bank account and a card, the card's purchases, and nothing about its payments yet
const fresh = async () => {
  await page.evaluate(async ([CARD]) => {
    const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id;
    S.company = 'Sample Travel Co'; S.txns = []; delete S.cardPayFrom; delete S.cardPayNo; delete S.cardPaySkip; delete S.cardPayLast; S.rules = [];
    S.accounts = S.accounts.filter(a => !['liability'].includes(a.type) || a.sys);
    S.accounts.push({ id: 'card1', name: CARD, type: 'liability', detail: 'credit', sys: '', ofxId: '9000111' });
    S.txns.push({ id: 'o1', date: '2026-01-01', payee: 'Opening balance', amount: 9000, accountId: id('Business Checking'), categoryId: id('Opening Balance Equity'), source: 'opening' });
    S.txns.push({ id: 'p1', date: '2026-04-20', payee: 'SAMPLE AIRWAYS', amount: -1500, accountId: 'card1', categoryId: id('Travel'), source: 'qbo' });
    L.save(); L.render(); await window.ledgerServer.flushed();
  }, [CARD]);
};

try {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill('pat@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready();

  for (const width of [1280, 390]) {
    const phone = width === 390, W = width + ': ';
    await page.setViewportSize({ width, height: phone ? 844 : 900 });

    // ---------- import the card statement: nothing to go on, so it asks, once ----------
    await fresh();
    await page.reload(); await ready();
    await importQbo('card.qbo', qbo('credit', '9000111', PAYS.map(([d, a]) => [d, 'MOBILE PAYMENT THANK YOU', a])));
    await openCard();
    const ask = page.locator('.cp-ask');
    await ask.waitFor();
    ok(await ask.count() === 1 && /4 payments to Amex Sample Business •1111, \$1,000\.00 total\. Which bank account did you pay from\?/.test(await ask.innerText()), W + 'one question for the four payments');
    ok(await ask.getByRole('button').allInnerTexts().then(a => same(a, ['Business Checking', 'A bank account in another company or my own money', 'Not sure yet'])), W + 'bank account buttons, own money, not sure');
    ok(await page.locator('#main tr[data-ids], #main .ph-txn').count() === 0, W + 'the four are not also listed one by one');
    ok(!/Uncategorized Money In/.test(await text('#main')) && await noSideways(), W + 'no "Uncategorized Money In", no sideways scroll');
    const before = await totals();
    ok(before.chk === 9000 && before.card === 500 && before.income === 0 && before.expense === 1500 && before.balanced, W + 'before: bank 9,000, card owes 500, expenses only the purchase ' + JSON.stringify(before));
    if (phone) {
      const short = await ask.locator('button').evaluateAll(bs => bs.filter(b => b.getBoundingClientRect().height < 43.5).length);
      ok(short === 0, W + 'buttons are at least 44px');
    }
    await shot(phone ? 'cardpay-real-1-ask-phone' : 'cardpay-real-1-ask');

    // Not sure yet: the question goes, the lines stay marked as card payments
    await ask.getByRole('button', { name: 'Not sure yet' }).click();
    await quiet();
    const listed = await text('#main');
    ok(await page.locator('.cp-ask').count() === 0 && /Card payment: which bank\?/.test(await page.evaluate(() => [...document.querySelectorAll('#main select.cat')].map(s => s.options[s.selectedIndex]?.textContent).join(' ') + document.querySelector('#main').innerText)) && !/Uncategorized Money In/.test(listed.replace(/\n/g, ' ').match(/MOBILE PAYMENT[\s\S]{0,0}/)?.[0] || ''), W + '"Not sure yet" leaves them labelled "Card payment: which bank?"');
    ok(await page.evaluate(() => [...document.querySelectorAll('#main select.cat')].every(s => s.options[s.selectedIndex]?.textContent !== 'Uncategorized Money In')), W + 'no line shows "Uncategorized Money In"');
    if (!phone) ok(await page.locator('#main tr[data-ids]').count() === 1 && /4 transactions/.test(await text('#main tr[data-ids]')), W + 'they are one group in the list');
    await page.evaluate(() => { delete window.ledgerDeskApp.S.cardPaySkip; window.ledgerDeskApp.render(); });

    // ---------- answer ----------
    await page.locator('.cp-ask').getByRole('button', { name: 'Business Checking' }).click();
    await page.locator('.cp-done').waitFor();
    ok(/Filed 4 card payments as paid from Business Checking/.test(await text('.cp-done')), W + 'one short message');
    let t = await totals();
    ok(t.chk === 8000 && t.card === 500 && t.income === 0 && t.expense === 1500 && t.balanced, W + 'after: bank down once, card as it was, Profit & Loss unchanged ' + JSON.stringify(t));
    await openCard(false);
    ok((await text('#main')).split('Paid from Business Checking').length >= 5 && !/Uncategorized Money In/.test(await page.evaluate(() => [...document.querySelectorAll('#main select.cat')].map(s => s.options[s.selectedIndex]?.textContent).join())), W + 'the register says "Paid from Business Checking"');
    ok(await noSideways(), W + 'no sideways scroll');
    await shot(phone ? 'cardpay-real-2-done-phone' : 'cardpay-real-2-done');

    // ---------- Undo, and it is not redone ----------
    const books0 = (await books()).txns.filter(x => x.accountId === 'card1');
    await page.locator('.cp-done').getByRole('button', { name: 'Undo' }).click();
    t = await totals();
    ok(same(t, before), W + 'Undo puts the totals back');
    await openCard();
    ok(await page.locator('.cp-ask').count() === 1 && (await books()).cardPayFrom.card1 === undefined && books0.length === 5, W + 'it asks again and has forgotten the answer');
    await page.locator('.cp-ask').getByRole('button', { name: 'Business Checking' }).click();

    // ---------- the bank statement arrives, dates a few days off: matched, never counted twice ----------
    await importQbo('bank.qbo', qbo('bank', '55001111', [['2026-05-01', 'SAMPLE FEE', -10], ...PAYS.map(([d, a], i) => [d.slice(0, 8) + String(+d.slice(8) + [0, 2, 3, 5][i]).padStart(2, '0'), 'AMEX EPAYMENT ACH PMT', -a]), ['2026-09-30', 'SAMPLE FEE', -10]]), 'Business Checking');
    t = await totals();
    ok(t.chk === 7980 && t.card === 500 && t.income === 0 && t.expense === 1520 && t.balanced, W + 'bank statement in: each payment counted once ' + JSON.stringify(t));
    let S = await books();
    ok(S.txns.filter(x => x.matchOf && x.accountId === 'card1').length === 4 && S.txns.filter(x => x.payee === 'AMEX EPAYMENT ACH PMT' && x.categoryId === 'card1' && x.transferWith).length === 4, W + 'all four matched to their bank line');
    await openBank();
    await page.locator('.cp-done').waitFor();
    ok(/Matched 4 card payments with Business Checking/.test(await text('.cp-done')), W + '"Matched 4 card payments with Business Checking"');
    ok(/Paid from Business Checking/.test(await text('#main')) && await noSideways(), W + 'the bank register says so too');
    if (!phone) ok(/your own money moving to your card/.test(await text('#main')), W + 'the why text explains it in plain words');
    await shot(phone ? 'cardpay-real-3-bank-phone' : 'cardpay-real-3-bank');
    await openCard(false);
    ok(/Paid from Business Checking/.test(await text('#main')), W + 'the card register says "Paid from Business Checking"');

    // reload: nothing changes, nothing is asked
    await page.evaluate(() => window.ledgerServer.flushed());
    const was = JSON.stringify((await books()).txns);
    await page.reload(); await ready(); await openCard(false);
    ok(JSON.stringify((await books()).txns) === was && await page.locator('.cp-ask').count() === 0, W + 'opening the books again changes nothing');

    // ---------- books that already hold the mistake are fixed when opened ----------
    await fresh();
    await page.evaluate(async () => {
      const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id;
      S.txns.push({ id: 'c1', date: '2026-06-10', payee: 'MOBILE PAYMENT THANK YOU', amount: 250, accountId: 'card1', categoryId: id('Uncategorized Money In'), source: 'qbo' },
        { id: 'b1', date: '2026-06-11', payee: 'AMEX EPAYMENT', amount: -250, accountId: id('Business Checking'), categoryId: id('Travel'), source: 'qbo' });
      L.save(); await window.ledgerServer.flushed();
    });
    const wrong = await totals();
    ok(wrong.expense === 1750, W + 'as entered by mistake, the payment counted as an expense a second time');
    await page.reload(); await ready();
    await page.locator('#toast:has-text("Matched 1 card payment with Business Checking")').waitFor({ timeout: 8000 }).then(() => ok(true, W + 'opening the books says it once, with Undo'), () => ok(false, W + 'opening the books says it once, with Undo'));
    t = await totals();
    ok(t.expense === 1500 && t.chk === 8750 && t.card === 1250 && t.income === 0 && t.balanced, W + 'fixed on opening ' + JSON.stringify(t));
    // Unmatch: stays unmatched
    await openBank();
    if (phone) await page.evaluate(() => { window.ledgerDeskApp.viewState.register.full = true; window.ledgerDeskApp.render(); });
    await page.locator('#main tr[data-id=b1] [data-act=unmatchOne]').first().click();
    await openCard(false); await openCard();
    S = await books();
    ok(!S.txns.find(x => x.id === 'b1').transferWith && !S.txns.find(x => x.id === 'c1').matchOf && S.cardPayNo.b1 === 1, W + 'an unmatched pair is not matched again');

    // ---------- from the bank side, two cards of that company: which card? ----------
    await fresh();
    await page.evaluate(() => { const S = window.ledgerDeskApp.S; S.accounts.push({ id: 'card2', name: 'Amex Sample Second •2222', type: 'liability', detail: 'credit', sys: '' }); window.ledgerDeskApp.save(); });
    await importQbo('bank.qbo', qbo('bank', '55001111', [['2026-06-03', 'AMEX EPAYMENT ACH PMT', -600]]), 'Business Checking');
    await openBank();
    const which = page.locator('.cp-ask[data-cp=card]');
    ok(await which.count() === 1 && /1 payment to Amex from Business Checking/.test(await which.innerText()) && /more than one card it could be/.test(await which.innerText()) && !/Uncategorized Expense/.test(await page.evaluate(() => [...document.querySelectorAll('#main select.cat')].map(s => s.options[s.selectedIndex]?.textContent).join())), W + 'two cards: it asks which card');
    await which.getByRole('button', { name: 'Amex Sample Second •2222' }).click();
    t = await totals();
    ok(t.chk === 8400 && t.expense === 1500 && t.income === 0 && t.balanced, W + 'answered: not an expense ' + JSON.stringify(t));

    // ---------- another company or own money, then changed and forgotten in the card's account window ----------
    await fresh();
    await importQbo('card.qbo', qbo('credit', '9000111', [['2026-06-05', 'MOBILE PAYMENT THANK YOU', 700]]));
    await openCard();
    await page.locator('.cp-ask').getByRole('button', { name: 'A bank account in another company or my own money' }).click();
    t = await totals();
    ok(t.chk === 9000 && t.card === 800 && t.income === 0 && t.expense === 1500 && t.balanced, W + "own money: recorded as money put in, not income " + JSON.stringify(t));
    S = await books();
    const own = S.accounts.find(a => a.name === "Owner's Equity").id;
    ok(S.cardPayFrom.card1 === own, W + 'remembered for this card');
    const account = async value => {
      await go('accounts');
      await page.locator('tr[data-acct=card1] [data-act=renameAcct]').click();
      const sel = page.locator('#aPayFrom'), now = await sel.inputValue();
      if (value !== undefined) { await sel.selectOption(value); await page.locator('#aSave').click(); } else await page.locator('#aCancel').click();
      return now;
    };
    const chk = S.accounts.find(a => a.name === 'Business Checking').id;
    ok(await account(chk) === own && (await books()).cardPayFrom.card1 === chk, W + "changed in the card's account window");
    ok(await account('') === chk && !(await books()).cardPayFrom.card1, W + 'and forgotten there');

    // ---------- shared to look at only: nothing is changed or asked ----------
    await fresh();
    const viewOnly = await page.evaluate(() => {
      const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id, real = window.ledgerServer.current;
      window.ledgerServer.current = () => Object.assign(real(), { role: 'view' });
      S.txns.push({ id: 'c1', date: '2026-06-10', payee: 'MOBILE PAYMENT THANK YOU', amount: 250, accountId: 'card1', categoryId: id('Uncategorized Money In'), source: 'qbo' },
        { id: 'b1', date: '2026-06-11', payee: 'AMEX EPAYMENT', amount: -250, accountId: id('Business Checking'), categoryId: id('Uncategorized Expense'), source: 'qbo' });
      const was = JSON.stringify(S.txns);
      L.go('register', { acct: 'card1', uncat: true, range: 'all', from: '', to: '', q: '' });
      const out = { same: JSON.stringify(L.S.txns) === was, asks: document.querySelectorAll('.cp-ask').length };
      window.ledgerServer.current = real; S.txns = S.txns.filter(t => t.id === 'o1' || t.id === 'p1');
      return out;
    });
    ok(viewOnly.same && viewOnly.asks === 0, W + 'view only: nothing changed, nothing asked');

    // ---------- the AI chat still asks, with the same answer ----------
    await fresh();
    await page.evaluate(() => {
      const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id;
      S.txns.push({ id: 'c1', date: '2026-06-10', payee: 'MOBILE PAYMENT THANK YOU', amount: 250, accountId: 'card1', categoryId: id('Uncategorized Money In'), source: 'qbo' });
      const ST = L.viewState.ai; ST.bk.started = true; ST.bk.cardChecked = false; ST.tab = 'chat'; L.go('ai');
    });
    const chat = page.locator('#bkCard');
    await chat.waitFor();
    ok(/1 payment to Amex Sample Business/.test(await chat.innerText()), W + 'the chat asks too');
    await chat.getByRole('button', { name: 'Business Checking' }).click();
    t = await totals();
    ok(t.chk === 8750 && t.expense === 1500 && t.income === 0 && (await books()).cardPayFrom.card1 !== undefined, W + 'answered in the chat');
  }

  // ---------- the question names the company, shows the transactions, and takes "another card" (Dec 23 2026) ----------
  const day = (m, d) => '2026-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const citiBooks = () => page.evaluate(async () => {
    const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id;
    const day = (m, d) => '2026-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    S.company = 'Sample Travel Co'; S.txns = []; S.rules = []; delete S.auto;
    ['cardPayFrom', 'cardPayNo', 'cardPaySkip', 'cardPayLast', 'cardPayOther', 'cardPayAsk'].forEach(k => delete S[k]);
    S.accounts = S.accounts.filter(a => a.type !== 'liability' && !a.otherCo || a.sys);
    S.accounts.push({ id: 'citi', name: 'Citi Sample Card •7070', type: 'liability', detail: 'credit', sys: '' }, { id: 'chase', name: 'Chase Sample Card •2222', type: 'liability', detail: 'credit', sys: '' });
    let n = 0; const add = (account, date, payee, amount, cat, more) => S.txns.push(Object.assign({ id: 'x' + (++n), date, payee, memo: '', amount, accountId: account, categoryId: cat, source: 'qbo' }, more));
    const chk = id('Business Checking'), out = id('Uncategorized Expense');
    add(chk, day(1, 1), 'Opening balance', 90000, id('Opening Balance Equity'), { source: 'opening' });
    for (let m = 1; m <= 10; m++) { add('citi', day(m, 2), 'SAMPLE AIRWAYS', -40, id('Travel')); add('citi', day(m, 17), 'SAMPLE HOTEL', -60, id('Travel')); }
    for (let i = 0; i < 25; i++) add(chk, day(1 + Math.floor(i / 3), 5 + (i % 3) * 8), i % 2 ? 'PAYMENT CITI CARD ONLINE WEB' : 'PAYMENT CITI AUTOPAY WEB', -(210 + i * 7), out, i === 1 ? { memo: 'ID 0000000000 SAMPLE TRAVEL CO' } : {});
    for (let i = 0; i < 4; i++) add(chk, day(2 + i, 9), 'ACH PMT AMEX EPAYMENT', -(120 + i), out);
    add(chk, day(3, 11), 'E-PAYMENT DISCOVER WEB', -88, out);
    L.save(); L.render(); await window.ledgerServer.flushed();
  });
  const PICS = { 1280: 'cardask-1-books', 390: 'cardask-3-phone' };
  const pic = async name => { if (OUT) { await quiet(); await page.waitForTimeout(250); await page.screenshot({ path: path.join(OUT, name + '.png') }); } };
  // nothing wider than the box it is in
  const fits = sel => page.evaluate(sel => [...document.querySelectorAll(sel + ', ' + sel + ' *')].every(e => { const r = e.getBoundingClientRect(); return !r.width || (r.right <= innerWidth + 0.5 && r.left >= -0.5); }), sel);
  for (const width of [1280, 390]) {
    const phone = width === 390, W = width + ': ';
    await page.setViewportSize({ width, height: phone ? 844 : 900 });
    await citiBooks(); await page.reload(); await ready();

    // Do my books
    await page.evaluate(() => window.ledgerDeskApp.go('register', { acct: 'all', uncat: true, q: '', range: 'all', from: '', to: '', full: false, dir: '' }));
    await page.locator('[data-act=dbOpen]').first().click();
    const db = page.locator('#db');
    await page.locator('#dbTitle:has-text("to Citi")').waitFor({ timeout: 30000 });
    ok(await text('#dbTitle') === '25 payments to Citi from Business Checking', W + 'the title names the company the bank wrote: ' + await text('#dbTitle'));
    ok(/The bank says Citi, but these are not on your Citi Sample Card •7070 statement\. Did you pay another Citi card\?/.test(await db.innerText()), W + 'it says why it asks');
    const names = await db.locator('.db-grid .db-b').allInnerTexts();
    ok(same(names, ['Another Citi card for this business (not in these books yet)', 'A personal card (owner’s draw)', 'Another company’s card', 'Citi Sample Card •7070 anyway']) && !/Chase/.test(await db.innerText()), W + 'buttons, most fitting first, no other company’s card: ' + names.join(' | '));
    const rows = db.locator('.tl-line');
    ok(await rows.count() === 25 && await rows.filter({ visible: true }).count() === 5 && /PAYMENT CITI CARD ONLINE WEB · ID 0000000000/.test(await db.innerText()), W + 'the first 5 are shown, with the bank’s words and memo');
    ok(await fits('#db') && await noSideways(), W + 'nothing hangs over the edge');
    ok(await db.evaluate(d => { const f = d.querySelector('.db-foot').getBoundingClientRect(), b = d.querySelector('.db-body'); return f.bottom <= innerHeight + 1 && b.scrollHeight >= b.clientHeight; }), W + 'the buttons at the bottom stay on screen');
    await pic(PICS[width]);
    await db.locator('[data-tlmore]').click();
    ok(await rows.filter({ visible: true }).count() === 25 && await db.locator('.tl-rows').evaluate(e => e.scrollHeight > e.clientHeight && e.clientHeight <= innerHeight * 0.4), W + '"Show all 25" opens them in a box that scrolls');
    await db.locator('[data-tlmore]').click();
    // one tick off
    await rows.first().locator('input').uncheck();
    ok(/24 of 25 ticked/.test(await db.locator('.tl-count').innerText()), W + 'the count follows the ticks');
    const before = await totals();
    await db.locator('.db-b', { hasText: 'Another Citi card' }).click();
    let S = await books(), t = await totals();
    const other = S.accounts.find(a => a.name === 'Citi card (statement not added yet)');
    ok(other && S.txns.filter(x => x.categoryId === other.id).length === 24 && t.chk === before.chk && t.expense - before.expense < 0.005 && t.income === before.income, W + '24 filed to the other Citi card: bank balance unchanged, not income or expense');
    ok(await text('#dbTitle') === '1 payment to Citi from Business Checking', W + 'the unticked one stays a question: ' + await text('#dbTitle'));
    await db.locator('.db-b', { hasText: 'Undo' }).last().click();
    S = await books();
    ok(!S.accounts.some(a => a.name === 'Citi card (statement not added yet)') && !S.cardPayOther?.[Object.keys(S.cardPayOther || {})[0]] && !Object.keys(S.cardPayAsk || {}).length && S.txns.filter(x => x.categoryId === 'citi').length === 0, W + 'Undo takes it all back, the made account too');
    await db.locator('[data-top]').click();

    // Transactions asks the same way
    await openBank();
    const citiAsk = page.locator('.cp-ask', { hasText: 'to Citi' });
    await citiAsk.waitFor();
    ok(await citiAsk.locator('.tl-line').count() === 25 && await page.locator('.cp-ask').count() === 3 && await fits('.cp-ask') && await noSideways(), W + 'Transactions: one question for each company, with its transactions');
    ok(await page.locator('.cp-ask', { hasText: 'to Amex' }).getByRole('button', { name: 'An Amex card for this business (not in these books yet)' }).count() === 1, W + 'no Amex card: it offers to add one');

    // the chat
    const toChat = () => page.evaluate(() => { const L = window.ledgerDeskApp, ST = L.viewState.ai; ST.bk.q = []; ST.bk.cur = null; ST.bk.msgs.length = 0; ST.bk.started = true; ST.bk.cardChecked = false; ST.tab = 'chat'; L.go('ai'); });
    await toChat();
    const chat = page.locator('#bkCard');
    await chat.waitFor();
    ok(/25 payments to Citi from Business Checking/.test(await chat.innerText()) && await chat.locator('.tl-line').filter({ visible: true }).count() === 5 && await fits('#bkCard') && await noSideways(), W + 'the chat asks the same, with the transactions');
    await chat.evaluate((e, phone) => e.scrollIntoView({ block: phone ? 'start' : 'end' }), phone); await pic(phone ? 'cardask-8-chat-phone' : 'cardask-2-chat');
    const say = async q => { await page.locator('#askQ').fill(q); await page.locator('#askQ').press('Enter'); };
    await say('another citi card');
    await page.locator('#bkCard:has-text("to Amex")').waitFor();
    S = await books();
    ok(S.accounts.some(a => a.name === 'Citi card (statement not added yet)') && Object.keys(S.cardPayOther).length === 1, W + 'typing "another citi card" answers it');
    await say('personal');
    await page.locator('#bkCard:has-text("to Discover")').waitFor();
    S = await books();
    ok(S.txns.filter(x => x.personalCard).length === 4, W + 'typing "personal" answers it');
    await chat.getByRole('button', { name: 'Another company’s card' }).click();
    S = await books(); t = await totals();
    ok(S.accounts.some(a => a.name === 'Paid for another company' && a.type === 'asset') && t.chk === before.chk && t.income === before.income && t.balanced, W + 'another company’s card: owed back, bank balance unchanged');

    // a later Citi payment follows by itself; the card's window can stop it
    await importQbo('later.qbo', qbo('bank', '55001111', [['2026-09-28', 'PAYMENT CITI AUTOPAY WEB', -75]]), 'Business Checking');
    S = await books();
    ok(S.txns.some(x => x.amount === -75 && S.accounts.find(a => a.id === x.categoryId).standIn === 'citi'), W + 'the next Citi payment goes there by itself');
    await go('accounts');
    await page.locator('tr[data-acct="' + S.accounts.find(a => a.standIn === 'citi').id + '"] [data-act=renameAcct]').click();
    await page.locator('.cp-goes input').uncheck(); await page.locator('#aSave').click();
    ok(Object.keys((await books()).cardPayOther).length === 0, W + 'stopped in the card’s window');

    // a card with no company in its name, and a plain payee question shows its transactions too
    await page.evaluate(async () => {
      const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id, chk = id('Business Checking');
      S.txns = S.txns.filter(t => t.source === 'opening'); delete S.cardPayLast; delete S.cardPayOther; delete S.auto;
      S.accounts = S.accounts.filter(a => !['citi', 'chase'].includes(a.id) && !a.standIn);
      S.accounts.push({ id: 'cc', name: 'Credit Card •5151', type: 'liability', detail: 'credit', sys: '' });
      [1200, 2600, 4100].forEach((n, i) => S.txns.push({ id: 'n' + i, date: '2026-0' + (6 + i) + '-09', payee: 'CITI CARD ONLINE PAYMENT', memo: '', amount: -n, accountId: chk, categoryId: id('Uncategorized Expense'), source: 'qbo' }));
      for (let i = 0; i < 7; i++) S.txns.push({ id: 'h' + i, date: '2026-05-1' + i, payee: 'ZQX SAMPLE HARDWARE', memo: 'order ' + (100 + i), amount: -(20 + i), accountId: chk, categoryId: id('Uncategorized Expense'), source: 'qbo' });
      L.save(); await window.ledgerServer.flushed();
    });
    await page.reload(); await ready();
    await page.evaluate(() => window.ledgerDeskApp.go('register', { acct: 'all', uncat: true, q: '', range: 'all', from: '', to: '', full: false, dir: '' }));
    await page.locator('[data-act=dbOpen]').first().click();
    // the hardware shop is known: it comes first, in the list of sure ones, its transactions folded away
    await page.locator('#dbTitle:has-text("sure about")').waitFor({ timeout: 30000 });
    ok(await db.locator('.tl-line').count() === 7 && await db.locator('.tl-line').filter({ visible: true }).count() === 0, W + 'sure list: the transactions are folded away');
    await db.locator('.tl summary').click();
    ok(await db.locator('.tl-line').filter({ visible: true }).count() === 5 && await db.locator('.db-b.tick').count() === 1 && await fits('#db'), W + '"Show the transactions" opens them');
    await db.locator('.db-b', { hasText: 'Look one by one' }).click();
    await page.locator('#dbTitle:has-text("to Citi")').waitFor({ timeout: 30000 });
    ok(/The bank says Citi\. Your card •5151 has no company in its name\./.test(await db.innerText()) && await db.locator('.db-grid .db-b', { hasText: 'Credit Card •5151' }).count() === 1, W + 'a card with no company in its name is said so, and still offered');
    await pic(phone ? 'cardask-5-noname-phone' : 'cardask-4-noname');
    await db.locator('.db-foot .db-b', { hasText: 'Skip' }).click();
    await page.locator('#dbTitle:has-text("ZQX")').waitFor();
    ok(await db.locator('.tl-line').count() === 7 && await db.locator('.tl-line').filter({ visible: true }).count() === 5 && await db.locator('.tl input').count() === 0 && /order 100/.test(await db.innerText()) && await fits('#db'), W + 'a payee question lists its transactions, without ticks');
    await pic(phone ? 'cardask-7-payee-phone' : 'cardask-6-payee');
    await db.locator('.db-b', { hasText: 'Decline' }).count() ? await db.locator('.db-b', { hasText: 'Decline' }).click() : await db.locator('.db-b', { hasText: 'More' }).click();
    ok(await db.locator('.tl-line').count() === 7, W + 'and so do the screens behind its buttons');
    await db.locator('[data-top]').click();
    await toChat(); await page.locator('#bkCard').waitFor();
  }
  ok(sent.filter(x => !/\/api\/ai\/(categorize|transcribe)/.test(x)).length === 0, 'nothing was sent to an AI computer or outside' + (sent.length ? ': ' + sent.join(' ') : ''));
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) { console.log('FAIL ' + e.stack); fails++; if (OUT) await page.screenshot({ path: path.join(OUT, 'cardpay-failure.png') }); }
finally { await browser.close(); await h.stop?.(); }
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
