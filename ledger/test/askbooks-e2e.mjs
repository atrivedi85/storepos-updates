// Browser check of the exact answers in the AI chat ("how much did we pay...", "what do I owe on Amex", "undo") at 1280 and 390 wide.
// The AI computer is pretend; every company, name, date and amount is invented.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/askbooks-e2e.mjs [picture-folder]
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
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Test Innkeeper', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(u, await V.authFor(u.username, PW)); ledger.setRec(u, await V.recAuthFor(u.username, nv.recovery)); ledger.saveUser(u); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = ledger.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); ledger.setCfg(C); }
let jobs = [];
const ai = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
await new Promise(r => ai.on('open', () => { ai.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(r, 200); }));
ai.on('message', raw => {
  const m = JSON.parse(raw); if (m.t !== 'job') return;
  const body = m.body || m.data || {};
  let result = { answer: 'STAND-IN ANSWER' };
  if (/categorize/.test(m.path)) { jobs.push('CATEGORIZE'); result = { results: (body.txns || []).map(t => ({ id: t.id, category: 'Office Supplies', confidence: 'low', reason: 'x' })) }; }
  else if (/Give ONLY a JSON object/.test(body.question || '')) { jobs.push('AI-FILTER'); result = { answer: '{}' }; }
  else jobs.push('AI-ASK');
  ai.send(JSON.stringify({ t: 'done', id: m.id, result }));
});
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, colorScheme: 'dark' });
await context.clock.setFixedTime(new Date('2026-12-23T12:00:00'));
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto(h.url + '/books/login?next=/books/');
await page.locator('#user').fill('pat@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
await page.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI && window.LedgerChatRules && window.ledgerDesk && window.ledgerDesk.ready && document.querySelector('#main').children.length);
await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'ask'; L.go('ai'); window.LedgerAI.ready(); });
await page.locator('dialog.aic [data-v="yes"]').click();
await page.evaluate(async () => {
  const L = window.ledgerDeskApp, S = L.S;
  S.company = 'Sample Motor Inn LLC'; S.txns = []; S.rules = []; S.auto = { by: { 'pat@example.com': false } };
  const acct = (id, name, type, detail) => S.accounts.push({ id, name, type, detail: detail || 'other', sys: '' });
  const cat = (name, type) => { let a = S.accounts.find(x => x.name === name); if (!a) { a = { id: 'c' + name.replace(/\W/g, ''), name, type: type || 'expense', detail: '', sys: '' }; S.accounts.push(a); } return a.id; };
  acct('bank2', 'Maple Payroll Checking 2222', 'asset', 'bank'); acct('amex', 'Amex Gold 1001', 'liability', 'credit'); acct('citi', 'Citi Card 3003', 'liability', 'credit');
  const chk = S.accounts.find(a => a.name === 'Business Checking').id, unOut = S.accounts.find(a => a.sys === 'uncatOut').id, unIn = S.accounts.find(a => a.sys === 'uncatIn').id, dep = S.accounts.find(a => a.sys === 'deposits').id, obe = S.accounts.find(a => a.sys === 'obe').id;
  let n = 0; const t = (date, payee, amount, a, c, more) => S.txns.push(Object.assign({ id: 't' + (n++), date, payee, amount, accountId: a, categoryId: c, source: 'qbo', memo: '' }, more || {}));
  t('2026-01-01', 'Opening balance', 50000, chk, obe, { source: 'opening' });
  t('2026-01-01', 'Opening balance', -14250.75, 'amex', obe, { source: 'opening' }); t('2026-01-01', 'Opening balance', -11830.4, 'citi', obe, { source: 'opening' });
  for (let m = 1; m <= 11; m++) { const mm = String(m).padStart(2, '0'); t('2026-' + mm + '-08', 'RIVER GAS SERVICE', -20, chk, cat('Utilities')); t('2026-' + mm + '-09', 'SHELL GAS', -30, chk, cat('Travel')); }
  for (let m = 1; m <= 11; m++) { const mm = String(m).padStart(2, '0');
    t('2026-' + mm + '-05', 'DUKE ENERGY', -(400 + m), chk, cat('Utilities'));
    t('2026-' + mm + '-06', 'SPECTRUM', -120, chk, cat('Utilities'));
    t('2026-' + mm + '-10', 'CITI CARD ONLINE PAYMENT', -(1000 + m), chk, 'citi');
    t('2026-' + mm + '-12', 'AMEX EPAYMENT ACH', -(700 + m), chk, 'amex');
    t('2026-' + mm + '-15', 'GUSTO PAYROLL', -5000, 'bank2', cat('Payroll'));
    t('2026-' + mm + '-18', 'WALMART #5521', -(80 + m), 'amex', m < 9 ? cat('Office Supplies') : unOut);
    t('2026-' + mm + '-20', 'DELTA AIR', -350, 'citi', cat('Travel'));
    t('2026-' + mm + '-22', 'HOME DEPOT 0412', -(150 + m), 'amex', cat('Repairs & Maintenance'));
    t('2026-' + mm + '-25', 'Room sales', 30000 + m, dep, cat('Room Sales', 'income'), { source: 'income' });
    t('2026-' + mm + '-25', 'MOBILE DEPOSIT', 30000 + m, chk, dep);
  }
  t('2026-11-28', 'MOBILE DEPOSIT', 2350, chk, dep);
  t('2026-10-02', 'BEST BUY', -899, 'amex', cat('Travel'));
  t('2026-09-14', 'CHECK #1042', -80000, chk, unOut, { checkNum: '1042' });
  t('2026-11-14', 'CHECK #1043', -275, chk, unOut, { checkNum: '1043' });
  t('2026-11-15', 'CHECK #1044', -640, chk, unOut, { checkNum: '1044' });
  t('2026-11-20', 'BLUE HERON LLC', -450, chk, unOut);
  t('2026-11-21', 'BLUE HERON LLC', -450, chk, unOut);
  t('2026-12-02', 'MOBILE PAYMENT - THANK YOU', 500, 'amex', unIn);
  t('2026-12-09', 'MOBILE PAYMENT - THANK YOU', 250, 'amex', unIn);
  L.save(); await window.ledgerServer.flushed();
  window.SEED = JSON.stringify(S);
});
const setup = async state => {
  await page.evaluate(async () => {
    const L = window.ledgerDeskApp, ST = L.viewState.ai, m = document.getElementById('modal'); m.hidden = true;
    Object.keys(L.S).forEach(k => delete L.S[k]); Object.assign(L.S, JSON.parse(window.SEED)); L.save();
    ST.asking = false; ST.bk.busy = ''; ST.bk.checkUndo = null; ST.bk.auto = []; L.acts.aiClearAll(); ST.bk.q = []; ST.bk.cur = null; ST.draft = ''; ST.tab = 'ask'; L.go('ai');
  });
  if (state === 'check') await page.evaluate(() => { window.LedgerCheckPics.noPics = true; window.ledgerDeskApp.acts.ckStart(); });   // no picture: the person chose "ask me without pictures"
  if (state === 'payee' || state === 'card') await page.evaluate(state => {
    const L = window.ledgerDeskApp, ST = L.viewState.ai, BK = ST.bk, S = L.S;
    const x = state === 'card' ? { type: 'cardpay', acct: 'amex', ids: S.txns.filter(t => /THANK YOU/.test(t.payee)).map(t => t.id), total: 750, dates: ['2026-12-02', '2026-12-09'] }
      : { type: 'group', key: 'BLUE HERON|o', ids: S.txns.filter(t => /BLUE HERON/.test(t.payee)).map(t => t.id), payee: 'BLUE HERON LLC', sign: 'o', total: -900, dates: ['2026-11-20', '2026-11-21'], accts: ['Business Checking'], votes: {}, ai: '', cat: '', reason: '', conf: '' };
    BK.cur = x; BK.curN = ST.stamp(); BK.started = true; L.render();
  }, state);
  await page.locator('#askQ').waitFor();
};
const say = async text => { jobs = []; await page.locator('#askQ').fill(text); await page.locator('.ac-box [data-act="aiAsk"]').click(); await page.waitForTimeout(150); };
const chat = () => page.evaluate(() => Array.from(document.querySelectorAll('#chat > .msg.a')).map(e => e.innerText));
// what the chat added for the last question, without the open question card
const answer = () => page.evaluate(() => { const all = Array.from(document.querySelectorAll('#chat > .msg')); let i = all.length - 1; while (i >= 0 && !all[i].classList.contains('q')) i--; return all.slice(i + 1).filter(e => !e.classList.contains('bk-card')).map(e => e.innerText).join('\n'); });
const books = () => page.evaluate(() => JSON.stringify(window.ledgerDeskApp.S.txns));
const card = () => page.evaluate(() => { const b = window.ledgerDeskApp.viewState.ai.bk.cur; return b ? b.type : ''; });
// a figure as Reports > Profit & Loss shows it for the dates
const report = (label, from, to) => page.evaluate(([label, from, to]) => {
  const L = window.ledgerDeskApp; Object.assign(L.viewState.reports, { tab: 'pl', range: 'custom', from, to }); L.go('reports');
  const tr = Array.from(document.querySelectorAll('.qb-table tbody tr')).find(r => r.cells[0].innerText.trim() === label);
  const v = tr ? tr.cells[1].innerText.trim() : ''; L.go('ai'); return v;
}, [label, from, to]);
const owedOnRegister = id => page.evaluate(id => { const L = window.ledgerDeskApp; Object.assign(L.viewState.register, { acct: id, range: 'all', from: '', to: '', q: '', only: null }); L.go('register');
  const v = (/balance (-?\$[\d,]+\.\d\d)/.exec(document.querySelector('#main .sub').innerText) || [])[1]; L.go('ai'); return v; }, id);
const num = s => String(s).replace(/[$,]/g, '');
const asks = async (q, re, m) => { await say(q); const a = await answer(); ok(re.test(a) && !jobs.length, (m || q) + ' -> ' + a.split('\n')[0].slice(0, 150) + (jobs.length ? ' [asked the AI]' : '')); return a; };

await setup('none');
const before = await books();
for (const [q, label, from, to] of [['how much did i pay duke energy and spectrum', null], ['how much is utilities', 'Utilities', '2026-01-01', '2026-12-31'], ['how much was utilities in march', 'Utilities', '2026-03-01', '2026-03-31'],
  ['how much we spend on payroll this year', 'Payroll', '2026-01-01', '2026-12-31'], ['total sales this year', 'Total Income', '2026-01-01', '2026-12-31'], ['whats my profit this month', 'Net Income', '2026-12-01', '2026-12-31'],
  ['whats my profit this year', 'Net Income', '2026-01-01', '2026-12-31'], ['how much were my expenses in november', 'Total Expense', '2026-11-01', '2026-11-30']]) {
  if (!label) continue;
  await setup('none'); await say(q); const a = await answer(), r = await report(label, from, to);
  const found = (a.split('\n')[0].match(/-?\$[\d,]+\.\d\d/g) || []).map(num);
  ok(r !== '' && !jobs.length && (found.includes(num(r)) || found.includes(num(r).replace('-', ''))), q + ': the chat says what the Profit & Loss says, ' + r + ' -> ' + a.split('\n')[0]);
}
for (const [q, id] of [['how much i owe on amex', 'amex'], ['balance of citi card', 'citi']]) {
  await setup('none'); await say(q); const a = await answer(), r = await owedOnRegister(id);
  ok(r && a.includes(r) && !jobs.length, q + ': the account\'s own balance, ' + r + ' -> ' + a.split('\n')[0]);
}
await setup('none');
await asks('how much i paid to citi this year', /You paid \$11,066\.00 to Citi Card 3003/);
ok(await page.locator('#chat .cl tbody tr').count() === 11, 'the eleven payments are listed under it');
await asks('how much did i pay duke energy', /You paid \$4,466\.00 to DUKE ENERGY/);
await asks('home depot how much', /You paid \$1,716\.00 to HOME DEPOT/);
await asks('add up all the travel', /Travel came to \$5,079\.00/);
await asks('how much deposit in november', /\$32,361\.00 was deposited/);
await asks('what did we buy from walmart in march', /\$83\.00 to WALMART/);
await asks('when did we last pay spectrum', /last payment to SPECTRUM was \$120\.00 on 11\/06\/2026/);
await asks('did spectrum get paid this month', /found no payment to SPECTRUM .*last payment to SPECTRUM was \$120\.00 on 11\/06\/2026/);
await asks('how many times we paid delta', /You paid DELTA AIR 11 times.*\$3,850\.00 in all/);
await asks('did we pay rent', /found no payment under Rent/);
await asks('what is in my bank now', /You have \$[\d,]+\.\d\d in 2 bank accounts/);
await asks('which bank paid the amex', /Amex Gold 1001 was paid from Business Checking \(11 payments/);
await asks('any double charges', /I found 1 possible double charge/);
await asks('what was the 899 for', /\$899\.00 on 10\/02\/2026 went to BEST BUY/);
await asks('why best buy is travel', /BEST BUY/);
await asks('why is this in travel', /./);
await asks('skip', /no question waiting/);
for (const q of ['undo what you did', 'undo that', 'go back']) { await setup('none'); await asks(q, /haven.t undone anything/); }
ok(await books() === before, 'none of those questions changed anything');

await asks('all home depot is repairs', /I found 11 transactions/, 'all X is Y offers to move');
ok(await page.locator('#chat [data-act="taskGo"]').count() === 1 && await books() === before, 'with a button, and nothing moved until it is pressed');
await say('delete the best buy one'); ok(/I found 1 transaction/.test(await answer()) && await books() === before, '"delete the best buy one" finds the Best Buy line');

// a name that fits more than one thing
await setup('none');
await asks('how much did we spend on gas', /fits more than one thing/);
ok((await page.locator('#chat [data-act="abPick"]').allInnerTexts()).join('|') === 'RIVER GAS SERVICE|SHELL GAS|All of them', 'the choices are offered');
await page.locator('#chat [data-act="abPick"]', { hasText: 'All of them' }).click(); await page.waitForTimeout(150);
ok(/You paid \$550\.00/.test(await answer()), 'the pressed choice is answered');
// still for the AI
for (const q of ['how much is a new roof', 'how should i handle a new truck', 'how much did we spend on things we could cut back on']) { await setup('none'); await say(q); await page.waitForTimeout(400); ok(jobs.length >= 1, 'the AI is asked: ' + q); }

// a question is open: none of these is its answer
for (const state of ['payee', 'check', 'card']) {
  for (const q of ['undo what you did', 'whats my profit', 'balance of citi card', 'go back', 'yes', 'no', 'how much did we pay duke energy', 'any double charges']) {
    await setup(state); const was = await books(), t = await card();
    await say(q); await page.waitForTimeout(150);
    ok(!jobs.includes('CATEGORIZE') && await card() === t && await books() === was, state + ' question open, "' + q + '" is not its answer');
  }
  await setup(state); await say('skip'); ok(await card() !== { payee: 'group', check: 'xx', card: 'cardpay' }[state], state + ' question open, "skip" skips it');
}
await setup('payee'); await say('yes'); ok(/Tell me what it was for first/.test((await chat()).join('\n')), '"yes" with no guess asks what it was');
await setup('payee'); await say('best buy is not travel'); ok(await card() === 'group' && !jobs.includes('CATEGORIZE') && /question above is still open/.test(await answer()), '"best buy is not travel" is not taken as the answer');
await setup('payee'); await say('office supplies'); await page.waitForTimeout(300); ok(await page.evaluate(() => window.ledgerDeskApp.viewState.ai.bk.cur.cat !== ''), 'a category name still answers the payee question');
await setup('card'); await say('it was from business checking'); await page.waitForTimeout(300);
ok(await page.evaluate(() => window.ledgerDeskApp.S.txns.filter(t => /THANK YOU/.test(t.payee)).every(t => (window.ledgerDeskApp.S.accounts.find(a => a.id === t.categoryId) || {}).name === 'Business Checking')) && !jobs.length, '"it was from business checking" answers the card question');
// after a check is filed, undo offers that check
await setup('check'); await say('utilities'); await say('yes'); await asks('undo what you did', /Undo the last check/);

// pictures: a few real questions in one chat, on the computer and on the phone
const talk = async list => { await setup('none'); for (const q of list) await say(q); };
const scrollTop = () => page.evaluate(() => { const c = document.querySelector('#chat'), q = c.querySelector(':scope > .msg.q'); if (q) c.scrollTop += q.getBoundingClientRect().top - c.getBoundingClientRect().top - 6; });
const shot = async name => { if (OUT) { await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(OUT, name + '.png') }); } };
await page.setViewportSize({ width: 1280, height: 1900 });
await talk(['how much did we pay duke energy this year', 'whats my profit in november', 'did spectrum get paid this month', 'how much do we owe on all credit cards', 'how much did we spend on gas']);
ok(/bank deposits \(all dates\) is not recorded/.test((await chat()).join('\n')), 'profit says that unrecorded deposits make it too low');
await scrollTop(); await shot('ask-1-chat');
await page.setViewportSize({ width: 390, height: 1620 });
await talk(['how much do we owe on all credit cards', 'did spectrum get paid this month', 'what was the 899 for', 'how much did we spend on gas']); await page.waitForTimeout(300);
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side at 390 wide');
await scrollTop(); await shot('ask-2-phone');

ok(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
console.log(fails ? fails + ' FAILED, ' + passes + ' passed' : 'ALL ' + passes + ' CHECKS PASSED');
await browser.close(); ai.close(); await h.stop?.();
process.exit(fails ? 1 : 0);
