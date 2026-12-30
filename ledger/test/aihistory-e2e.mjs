// Browser check of "Done by the AI": counts, what is worth a look, Looks right, Change (also in own words), Put back, Undo, filters,
// the typed ways in, view only, a phone and 2,000 lines. The AI computer is pretend; every company, name and amount is made up.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/aihistory-e2e.mjs [picture-folder]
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
  acct('amex', 'Amex Gold 1001', 'liability', 'credit');
  const chk = S.accounts.find(a => a.name === 'Business Checking').id, unOut = S.accounts.find(a => a.sys === 'uncatOut').id;
  ['Utilities', 'Supplies', 'Travel', 'Repairs & Maintenance', 'Office Supplies', 'Pool Care', 'Insurance'].forEach(n => cat(n));
  cat('Room Sales', 'income');
  const at = d => new Date(d + 'T09:00:00').getTime();
  let n = 0;
  const t = (date, payee, amount, c, more, auto) => S.txns.push(Object.assign({ id: 't' + (n++), date, payee, amount, accountId: chk, categoryId: c, source: 'qbo', memo: '' }, more || {},
    auto ? { why: auto.why, auto: Object.assign({ cat: c }, auto) } : {}));
  // filed by hand: never listed, but the past of a payee
  for (const m of ['04', '05', '06']) t('2026-' + m + '-05', 'RIVER POWER CO', -400, cat('Utilities'));
  for (const m of ['07', '08', '09', '10', '11']) t('2026-' + m + '-05', 'RIVER POWER CO', -410, cat('Utilities'), null, { why: 'You put this payee under Utilities 3 times before', src: 'past', at: at('2026-11-06') });
  t('2026-12-05', 'RIVER POWER CO', -2100, cat('Utilities'), null, { why: 'You put this payee under Utilities 8 times before', src: 'past', at: at('2026-12-22') });
  for (const [d, a] of [['2026-12-02', -86.4], ['2026-12-18', -132.15]]) t(d, 'HD SUPPLY 0042', a, cat('Supplies'), { memo: 'CARD PURCHASE' }, { why: 'sells maintenance supplies', src: 'web', run: 'r0', at: at('2026-12-22') });
  t('2026-12-11', 'NORTHSTAR FURNISHINGS <b>LLC</b>', -3400, cat('Supplies'), null, { why: 'Hotel furniture seller', src: 'web', run: 'r0', at: at('2026-12-22') });
  t('2026-11-02', 'SHELL OIL 57441', -40, cat('Travel'), null, { why: 'Recognized Shell: gas station' });                      // from before this change
  t('2026-12-14', 'SHELL OIL 57441', -44, cat('Travel'), null, { why: 'Recognized Shell: gas station' });
  t('2026-12-07', 'SPECTRUM', -120, cat('Utilities'), null, { why: 'Your rule: “SPECTRUM”', src: 'rule', at: at('2026-12-08') });
  t('2026-12-08', 'MAYBE HARDWARE', -75, cat('Repairs & Maintenance'), null, { why: 'Looks like a hardware store', src: 'web', conf: 'medium', at: at('2026-12-22') });
  // filed by the program, then moved by the person: not the AI's any more
  S.txns.push({ id: 'moved', date: '2026-12-09', payee: 'MOVED BY ME', amount: -15, accountId: chk, categoryId: cat('Travel'), source: 'qbo', memo: '', auto: { cat: cat('Supplies'), why: 'x' } });
  // a card payment the program filed, with its other side
  S.txns.push({ id: 'pay', date: '2026-12-12', payee: 'QUARTZ PAY ONLINE', amount: -500, accountId: chk, categoryId: 'amex', source: 'qbo', memo: '', transferWith: 'twin', why: 'Card payment', auto: { cat: 'amex', why: 'Card payment', src: 'past', at: at('2026-12-22') } });
  S.txns.push({ id: 'twin', date: '2026-12-12', payee: 'PAYMENT RECEIVED', amount: 500, accountId: 'amex', categoryId: S.accounts.find(a => a.sys === 'uncatIn').id, source: 'qbo', memo: '', matchOf: 'pay', ignored: true });
  t('2026-12-20', 'PLAIN UNSORTED', -5, unOut);
  S.payeeInfo = {}; S.payeeInfo[window.LedgerCore.normPayee('HD SUPPLY 0042')] = { what: 'HD Supply sells maintenance supplies', url: 'https://example.com/hdsupply', site: 'example.com', conf: 'high', catId: cat('Supplies'), name: 'HD SUPPLY' };
  L.save(); await window.ledgerServer.flushed();
  window.SEED = JSON.stringify(S);
});
const flat = v => (Array.isArray(v) ? v.map(flat) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, flat(v[k])])) : v);
const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const data = async () => JSON.stringify(flat(await books()));
const idOf = async name => (await books()).accounts.find(a => a.name === name).id;
const balances = () => page.evaluate(() => { const S = window.ledgerDeskApp.S; return JSON.stringify(S.accounts.filter(a => a.detail === 'bank' || a.detail === 'credit').map(a => [a.name, Math.round(S.txns.filter(t => !t.ignored && !t.matchOf).reduce((n, t) => n + (t.accountId === a.id ? t.amount : t.categoryId === a.id ? -t.amount : 0), 0) * 100)])); });
const reset = async () => { await page.evaluate(async () => {
  const L = window.ledgerDeskApp; document.getElementById('modal').hidden = true;
  Object.keys(L.S).forEach(k => delete L.S[k]); Object.assign(L.S, JSON.parse(window.SEED)); L.save();
  L.go('accounts'); L.acts.ahOpen();
}); };
const ah = () => page.locator('#main .ah');
const text = () => ah().innerText();
const row = name => page.locator('#main .ah-row', { has: page.locator('h3', { hasText: name }) }).first();
const press = async (name, button) => { await row(name).getByRole('button', { name: new RegExp('^' + button) }).first().click(); };
const undo = async () => { await page.locator('#main [data-act="ahUndo"]').click(); };
const of = async name => (await books()).txns.filter(t => t.payee === name);
const catOf = async name => { const S = await books(); return S.txns.filter(t => t.payee === name).map(t => (S.accounts.find(a => a.id === t.categoryId) || {}).name).join(); };
const shot = async (name, dir = OUT) => { if (!dir) return; await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(dir, name + '.png') }); };

// ---------- the page ----------
await reset();
const first = await data(), bal = await balances();
let s = await text();
ok(/The AI sorted 14 transactions by itself, \$8,\d{3}\.\d\d\./.test(s), 'the count and the money: ' + (s.match(/The AI sorted.*$/m) || [s])[0]);
ok(/14 not checked yet/.test(s), 'how many are not checked');
ok(!/MOVED BY ME|PLAIN UNSORTED/.test(s), 'lines moved by the person or never filed are not listed');
const worth = await page.locator('#main .ah-worth').innerText();
ok(/NORTHSTAR[\s\S]*A big one: \$3,400\.00[\s\S]*First time/.test(worth), 'a big one, first time');
ok(/RIVER POWER CO[\s\S]*\$2,100\.00 is much more than usual/.test(worth), 'much more than usual');
ok(/MAYBE HARDWARE[\s\S]*not completely sure/.test(worth), 'medium confidence');
ok(/HD SUPPLY[\s\S]*First time/.test(worth), 'a new business');
ok(!/SPECTRUM/.test(worth), 'a Bank Rule is not "first time"');
ok(await page.locator('#main .ah-worth h3').nth(1).innerText() === 'NORTHSTAR FURNISHINGS <b>LLC</b>', 'biggest first, and the name is shown as it is, not as markup');
ok(/Looked up: HD Supply sells maintenance supplies example\.com/.test(s), 'looked up, with the site');
ok(await row('HD SUPPLY').locator('a').getAttribute('href') === 'https://example.com/hdsupply', 'the link');
ok(/Your Bank Rule: “SPECTRUM”/.test(s), 'Bank Rule in plain words');
await row('HD SUPPLY').locator('summary').click();
const tl = await row('HD SUPPLY').locator('.tl').innerText();
ok(/HD SUPPLY 0042 · CARD PURCHASE/.test(tl) && /12\/18\/2026/.test(tl) && /\$132\.15/.test(tl), 'its transactions: date, the bank\'s words, amount');
ok(await row('HD SUPPLY').locator('summary').getAttribute('aria-label') === 'Show the transactions for HD SUPPLY 0042', 'named for a screen reader');
ok(await page.evaluate(() => Array.from(document.querySelectorAll('#main .ah button')).every(b => (b.getAttribute('aria-label') || b.textContent).trim())), 'every button has a name');
await page.setViewportSize({ width: 1280, height: 1500 });
await shot('history-1-page');
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await shot('aihist-light', '/tmp');
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });

// ---------- Looks right ----------
await press('NORTHSTAR', 'Looks right');
let S = await books();
const north = S.txns.find(t => /NORTHSTAR/.test(t.payee));
ok(north.auto.ok > 0 && north.categoryId === north.auto.cat && /13 not checked yet/.test(await text()), 'looks right: marked, category the same, counter down');
ok(!/NORTHSTAR/.test(await page.locator('#main .ah-worth').innerText()) && /Checked by you/.test(await row('NORTHSTAR').innerText()), 'it leaves "Worth a look" and says checked');
await undo(); ok(await data() === first, 'undo of Looks right is exact');
await page.locator('#main [data-act="ahRightAll"][aria-label*="Travel"]').click();
ok((await of('SHELL OIL 57441')).every(t => t.auto.ok) && await page.locator('#main [data-act="ahRightAll"][aria-label*="Travel"]').count() === 0, 'all of a category');
await undo(); ok(await data() === first, 'undo of "All of these look right" is exact');

// ---------- Change ----------
await press('HD SUPPLY', 'Change');
ok(await page.evaluate(() => document.activeElement.id) === 'ahCat', 'the picker has the keyboard');
await shot('history-2-change');
await page.locator('#ahCat').selectOption({ label: 'Office Supplies' });
await row('HD SUPPLY').locator('[data-act="ahApply"]').click();
ok(await catOf('HD SUPPLY 0042') === 'Office Supplies,Office Supplies', 'both lines moved');
ok(!/HD SUPPLY/.test((await page.locator('#ahList').innerText())), 'a line the person changed is not listed as the AI\'s');
ok((await books()).payeeInfo[Object.keys((await books()).payeeInfo)[0]].catId === await idOf('Office Supplies'), 'remembered with what was looked up');
ok(await page.evaluate(() => { const L = window.ledgerDeskApp, p = L.memorized().past.recall({ id: 'new', payee: 'HD SUPPLY 0099', amount: -60, date: '2026-12-23', accountId: L.S.txns[0].accountId }); return !!p && p.level === 'high' && p.catId === L.S.accounts.find(a => a.name === 'Office Supplies').id; }), 'and next time goes there by itself');
ok(await balances() === bal, 'balances unchanged');
await undo(); ok(await data() === first, 'undo of Change is exact');

// own words
await press('HD SUPPLY', 'Change'); await page.locator('#ahWords').fill('no, not supplies, it is repairs and maintenance'); await page.locator('#ahWords').press('Enter');
ok(await catOf('HD SUPPLY 0042') === 'Repairs & Maintenance,Repairs & Maintenance', 'own words: ' + await catOf('HD SUPPLY 0042'));
ok(!jobs.length, 'no AI needed');
await undo(); ok(await data() === first, 'undo of own words is exact');
await press('HD SUPPLY', 'Change'); await page.locator('#ahWords').fill('flying carpets'); await row('HD SUPPLY').locator('[data-act="ahType"]').click();
ok(/don’t have a category called that/.test(await row('HD SUPPLY').locator('.ah-err').innerText()) && await data() === first, 'an unknown name changes nothing');
await row('HD SUPPLY').locator('[data-act="ahCancel"]').click();

// a matched card payment lets go of its other side first
await press('QUARTZ PAY', 'Change'); await page.locator('#ahWords').fill('travel'); await page.locator('#ahWords').press('Enter');
S = await books();
const pay = S.txns.find(t => t.id === 'pay'), twin = S.txns.find(t => t.id === 'twin');
ok(pay.categoryId === await idOf('Travel') && !pay.transferWith && !twin.matchOf && !twin.ignored && await balances() === bal, 'matched payment: the other side is let go, balances the same');
await undo(); ok(await data() === first, 'and undo matches them again, exactly');

// ---------- Put back ----------
await press('HD SUPPLY', 'Put back');
S = await books();
const hd = S.txns.filter(t => t.payee === 'HD SUPPLY 0042');
ok(hd.every(t => !t.auto && !t.why && (S.accounts.find(a => a.id === t.categoryId) || {}).sys === 'uncatOut' && S.auto.no[t.id]) && Object.keys(S.auto.ask).length === 1, 'put back: a question again, never filed by the program again');
ok(await balances() === bal, 'balances unchanged');
await undo(); ok(await data() === first, 'undo of Put back is exact');

// ---------- filters ----------
const names = () => page.locator('#main .ah-row h3').allInnerTexts();
await page.locator('#main [data-p="week"]').click();
let shown = await names();
ok(shown.includes('MAYBE HARDWARE') && !shown.includes('SPECTRUM') && !shown.includes('SHELL OIL 57441'), 'this week: ' + shown.join(', '));
ok(await page.locator('#main [data-p="week"]').getAttribute('aria-pressed') === 'true' && /Showing \d+ of 14/.test(await text()), 'and says how many are showing');
await page.locator('#main [data-p="month"]').click(); shown = await names();
ok(shown.includes('SPECTRUM') && shown.includes('SHELL OIL 57441'), 'this month');
await page.locator('#main [data-p="all"]').click();
await page.locator('#ahFCat').selectOption({ label: 'Travel' }); ok((await names()).join() === 'SHELL OIL 57441', 'one category');
await page.locator('#ahFCat').selectOption('');
await page.locator('#ahQ').fill('river'); ok((await names()).every(x => x === 'RIVER POWER CO') && await page.evaluate(() => document.activeElement.id) === 'ahQ', 'search by name keeps the typing box');
await page.locator('#ahQ').fill('zzzz'); ok(/Nothing the AI did matches/.test(await text()), 'nothing found is said');
await page.locator('#ahQ').fill('');

// ---------- Transactions and the line's own window ----------
await page.evaluate(() => window.ledgerDeskApp.go('register'));
await page.locator('#fAI').check();
ok(await page.locator('#main tbody tr[data-id]').count() === 14, 'the filter "Done by the AI" on Transactions');
ok(await page.locator('#main .why', { hasText: 'AI · ' }).count() >= 13, 'the small mark');
await page.evaluate(() => { const L = window.ledgerDeskApp; L.S.txns.find(t => t.payee === 'SPECTRUM').auto.ok = 1; L.render(); });
ok(await page.locator('#main .why', { hasText: 'AI · checked by you' }).count() === 1, 'checked ones say so');
await page.locator('#main tr', { hasText: 'HD SUPPLY' }).first().locator('[data-act="edit"]').click();
ok(await page.locator('#mByAI').innerText() === 'Filed by the AI on 12/22/2026: sells maintenance supplies', 'the window: ' + await page.locator('#mByAI').innerText());
await page.locator('#mCancel').click();
await page.locator('#main tr', { hasText: 'SHELL' }).first().locator('[data-act="edit"]').click();
ok(await page.locator('#mByAI').innerText() === 'Filed by the AI: Recognized Shell: gas station', 'an older line has no date to give');
await page.locator('#mCancel').click();
await page.evaluate(() => { const L = window.ledgerDeskApp; L.go('accounts'); L.go('register'); });
ok(!(await page.locator('#fAI').isChecked()), 'the filter is off again on the next visit');

// ---------- the chat ----------
await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'ask'; L.go('ai'); });
for (const q of ['show me what the ai did', 'what did you do by yourself', 'show me the automatic ones']) {
  jobs = []; await page.locator('#askQ').fill(q); await page.locator('.ac-box [data-act="aiAsk"]').click();
  await page.locator('#ahTitle').waitFor();
  ok(!jobs.length, 'typed "' + q + '" opens the page, without the AI');
  await page.locator('#main [data-act="ahLeave"]').click(); await page.locator('#askQ').waitFor();
}
await page.locator('#askQ').fill('undo what you did'); await page.locator('.ac-box [data-act="aiAsk"]').click();
ok(await page.locator('#chat [data-act="ahOpen"]').count() >= 1, '"undo what you did" offers the page too');
await page.locator('.ac-more summary').click();
await page.locator('.ac-menu [data-act="ahOpen"]').click(); await page.locator('#ahTitle').waitFor(); ok(true, 'More tools opens it');

// ---------- view only ----------
await reset();
await page.evaluate(() => { const SV = window.ledgerServer; window.OWN = SV.current; SV.current = () => Object.assign(window.OWN(), { role: 'view' }); window.ledgerDeskApp.render(); });
ok(await page.locator('#main .ah-row').count() > 0 && await page.locator('#main [data-act="ahRight"], #main [data-act="ahRightAll"], #main [data-act="ahChange"], #main [data-act="ahBack"], #main [data-act="ahUndo"]').count() === 0, 'view only: can look, cannot change');
await page.evaluate(() => { window.ledgerServer.current = window.OWN; });

// ---------- a phone ----------
await reset();
await page.setViewportSize({ width: 390, height: 844 });
await page.evaluate(() => window.ledgerDeskApp.render());
const wide = () => page.evaluate(() => Array.from(document.querySelectorAll('#main *')).filter(e => e.getClientRects().length && (e.getBoundingClientRect().right > innerWidth + 0.5 || e.getBoundingClientRect().left < -0.5)).map(e => e.tagName + '.' + e.className).slice(0, 5));
ok(!(await wide()).length && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing over the edge at 390: ' + (await wide()).join(' '));
ok(await page.evaluate(() => Array.from(document.querySelectorAll('#main .ah button')).filter(b => b.getClientRects().length).every(b => b.getBoundingClientRect().height >= 40)), 'buttons tall enough for a finger');
await shot('history-3-phone');
await press('HD SUPPLY', 'Change'); ok(!(await wide()).length, 'the change box fits too'); await shot('aihist-phone-change', '/tmp');
await page.evaluate(() => { window.ledgerDeskApp.go('register'); });
await page.locator('.ph-filter', { hasText: 'Done by the AI' }).click();
ok(await page.locator('.ph-txn').count() === 14, 'the phone list has the filter');
await page.locator('[data-act="ahOpen"]').click(); await page.locator('#ahTitle').waitFor(); ok(true, 'and leads to the page');
await page.setViewportSize({ width: 1280, height: 1000 });

// ---------- "What was done", after a run that filed by itself ----------
await reset();
const run = await page.evaluate(async () => {
  const L = window.ledgerDeskApp, S = L.S, R = window.LedgerDoBooksRules, sup = S.accounts.find(a => a.name === 'Supplies').id, un = S.accounts.find(a => a.sys === 'uncatOut').id;
  S.txns.push({ id: 'fresh', date: '2026-12-21', payee: 'FRESH LINEN', amount: -60, accountId: S.txns[0].accountId, categoryId: un, source: 'qbo', memo: '' });
  const before = JSON.parse(JSON.stringify({ txns: S.txns })), t = S.txns[S.txns.length - 1];
  t.categoryId = sup; t.why = 'linen service'; t.auto = { cat: sup, why: 'linen service', src: 'web', run: 'r1', at: Date.now() };
  S.auto.last = { id: 'r1', at: Date.now(), filed: ['fresh'], changes: [R.pack(R.diff(before, JSON.parse(JSON.stringify({ txns: S.txns }))))], learned: 0 };
  L.save(); L.render(); return JSON.stringify(before.txns.find(x => x.id === 'fresh'));
});
const line = async () => JSON.stringify(flat((await books()).txns.find(t => t.id === 'fresh')));
const was = JSON.stringify(flat(JSON.parse(run))), filedRun = await data();
await press('FRESH LINEN', 'Put back');
ok(await line() === was, 'a line of the last run goes back exactly');
await undo(); ok(await data() === filedRun, 'and undo is exact');
await press('FRESH LINEN', 'Looks right');
await page.evaluate(() => window.ledgerDeskApp.acts.dbDid());
ok(/checked by you/.test(await page.locator('#db').innerText()), '"What was done" shows it is checked');
await page.locator('#db').getByRole('button', { name: 'Undo this whole run' }).click();
ok(await line() === was, 'undo of the whole run also takes back a checked line, exactly');
await page.locator('#db').getByRole('button', { name: 'See everything the AI did' }).click(); await page.locator('#ahTitle').waitFor();
ok(!(await page.locator('#db').isVisible()), '"See everything the AI did" leads to the page');

// ---------- 2,000 lines ----------
const took = await page.evaluate(() => {
  const L = window.ledgerDeskApp, S = L.S, chk = S.txns[0].accountId, cats = ['Supplies', 'Travel', 'Utilities', 'Office Supplies'].map(n => S.accounts.find(a => a.name === n).id);
  S.txns = [];
  for (let i = 0; i < 2000; i++) { const p = i % 400, c = cats[p % 4]; S.txns.push({ id: 'm' + i, date: '2026-' + String(1 + i % 12).padStart(2, '0') + '-10', payee: 'MADE UP SHOP ' + String.fromCharCode(65 + p % 26) + String.fromCharCode(65 + Math.floor(p / 26)), amount: -(10 + p), accountId: chk, categoryId: c, source: 'qbo', memo: '', auto: { cat: c, why: 'x', src: i % 2 ? 'past' : 'web' } }); }
  L.go('accounts'); const t0 = performance.now(); L.acts.ahOpen(); document.getElementById('main').offsetHeight; return Math.round(performance.now() - t0);
});
ok(took < 1500, '2,000 lines drawn in ' + took + ' ms');
ok(await page.locator('#main .ah-row').count() === 50 && /2,000 transactions/.test(await text()) && /Show more payees \(350 left\)/.test(await text()), '50 payees, then more');
await page.locator('#main [data-act="ahMore"]').click(); ok(await page.locator('#main .ah-row').count() === 150, 'more');

ok(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
console.log(fails ? fails + ' FAILED, ' + passes + ' passed' : 'ALL ' + passes + ' CHECKS PASSED');
await browser.close(); ai.close(); await h.stop?.();
process.exit(fails ? 1 : 0);
