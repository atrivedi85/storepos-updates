// Browser check of when "sort by myself" asks and when it files by itself (the owner's rule, Dec 23 2026): what can be looked up
// is filed, one answer files the rest of that payee, bounced payments cancel, and the AI alone still files nothing.
// The AI computer and the Mac that searches the internet are pretend; all companies, people and numbers are made up.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/autofile-e2e.mjs [screenshot-folder]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
import { startPayeeMac } from '../../cloud/test/payee-fake.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const WebSocket = require('ws');
globalThis.window = globalThis;
await import('../app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Test Innkeeper', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(u, await V.authFor(u.username, PW)); ledger.setRec(u, await V.recAuthFor(u.username, nv.recovery)); ledger.saveUser(u); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = ledger.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); ledger.setCfg(C); }

// the pretend AI computer: sure and wrong about the alarm company, sure about a name nobody can find
const SAID = { 'ADS SENTINEL SECURITY': ['Advertising', 'high'], 'ONLYAI VENTURES LLC': ['Utilities', 'high'] };
const ws = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
await new Promise(r => ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(r, 200); }));
ws.on('message', raw => {
  const m = JSON.parse(raw); if (m.t !== 'job') return;
  const results = (((m.body || m.data || {}).txns) || []).map(t => { const a = SAID[t.payee] || ['Office Supplies', 'low']; return { id: t.id, category: a[0], confidence: a[1], reason: 'a guess' }; });
  ws.send(JSON.stringify({ t: 'done', id: m.id, result: { results } }));
});

const found = (category, confidence = 'high', what) => ({ category, confidence, what: what });
const ANSWERS = {
  'ADS SENTINEL SECURITY': found('Security'), 'NIMBUS LANTERN LLC': found('Office Supplies', 'medium'),
  'PEBBLE WIDGETS LLC': found('Office Supplies', 'low'), 'BIGCO MACHINERY LLC': found('Office Supplies'),
};

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 860 } });
const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
const ready = () => page.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI && window.ledgerDesk && window.ledgerDesk.ready && window.LedgerAutoBooks, null, { timeout: 30000 });
const books = () => page.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const saved = () => page.evaluate(() => window.ledgerServer.flushed());
const shot = async name => { if (!OUT) return; await page.waitForTimeout(350); await page.screenshot({ path: path.join(OUT, name) }); };
const bar = () => page.locator('#autoBar');
const db = () => page.locator('#db');
const finished = (ms = 90000) => page.waitForFunction(() => !window.LedgerAutoBooks.running && /needs? you\.|Nothing needs you/.test((document.querySelector('#autoBar:not([hidden])') || {}).textContent || ''), null, { timeout: ms });
const catName = (S, t) => (S.accounts.find(a => a.id === t.categoryId) || {}).name;
const cats = (S, payee) => S.txns.filter(t => t.payee === payee && t.source !== 'qb').map(t => catName(S, t));
const byId = (S, id) => S.txns.find(t => t.id === id);
const money = S => Object.fromEntries(S.accounts.filter(a => a.detail === 'bank' || a.detail === 'credit').map(a => [a.name, Math.round(S.txns.filter(t => !t.ignored && !t.matchOf).reduce((n, t) => n + (t.accountId === a.id ? t.amount : t.categoryId === a.id ? -t.amount : 0), 0) * 100) / 100]));
const flat = v => (Array.isArray(v) ? v.map(flat) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, flat(v[k])])) : v);
const lines = (S, ids) => JSON.stringify(flat(ids.map(id => byId(S, id))));

const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
// [id, days ago, payee, amount]: added as waiting lines, as an import would leave them
const add = rows => page.evaluate(async rows => {
  const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
  rows.forEach(([tid, date, payee, amount]) => L.S.txns.push({ id: tid, date, payee, amount, accountId: id('Business Checking'), categoryId: id(amount < 0 ? 'Uncategorized Expense' : 'Uncategorized Money In') }));
  L.save(); await window.ledgerServer.flushed();
}, rows.map(r => [r[0], day(r[1]), r[2], r[3]]));
let SEED;
async function reset(web = true) {
  await page.evaluate(async ([seed, web]) => {
    const L = window.ledgerDeskApp, d = document.getElementById('db'); if (d.open) d.querySelector('[data-top]').click();
    Object.keys(L.S).forEach(k => delete L.S[k]); Object.assign(L.S, JSON.parse(seed));
    L.save(); await window.ledgerServer.flushed(); sessionStorage.removeItem('ld-tab'); localStorage.clear();
    await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: true, lookup: web });
  }, [SEED, web]);
  await page.reload(); await ready();
}
const yes = () => page.evaluate(async () => { window.ledgerDeskApp.S.auto = { by: { 'pat@example.com': true }, rule: 2 }; window.ledgerDeskApp.save(); });

let mac;
try {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill('pat@example.com'); await page.locator('#pw').fill(PW); await page.locator('#go').click();
  await ready();
  const studioKey = await page.evaluate(async () => (await window.ledgerServer.post('/api/studio/key', {})).key);
  mac = await startPayeeMac(h, studioKey, { fallback: null, answers: ANSWERS });
  SEED = await page.evaluate(async () => {
    const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id;
    S.company = 'Sample Inn LLC';
    for (const [aid, name] of [['sec', 'Security'], ['pr', 'Payroll'], ['util2', 'Water and Power']]) if (!S.accounts.some(a => a.name === name)) S.accounts.push({ id: aid, name, type: 'expense', detail: 'other', sys: '' });
    const bank = id('Business Checking'); let n = 0;
    const t = (date, payee, amount, c) => S.txns.push({ id: 'h' + (n++), date, payee, amount, accountId: bank, categoryId: id(c), source: 'qb' });
    S.txns.push({ id: 'o1', date: '2022-01-01', payee: 'Opening balance', amount: 90000, accountId: bank, categoryId: id('Opening Balance Equity'), source: 'opening' });
    for (let i = 0; i < 3; i++) { t('2025-0' + (i + 1) + '-03', 'OAKRIDGE CREW LLC', -1000 - i * 20, 'Payroll'); t('2025-0' + (i + 1) + '-04', 'OAKRIDGE CREW LLC', -5000 - i * 20, 'Office Supplies'); }
    for (let i = 0; i < 3; i++) t('2025-0' + (i + 1) + '-07', 'TAMARACK WATER COMPANY', -120, 'Water and Power');
    S.tax = { form: '', map: {}, state: 'IN' }; S.aiLog = [];
    L.save(); await window.ledgerServer.flushed();
    return JSON.stringify(S);
  });
  await page.reload(); await ready();

  // ---------- what is filed and what is asked ----------
  await reset();
  await add([['ads', 9, 'ADS SENTINEL SECURITY', -89], ['nim', 9, 'NIMBUS LANTERN LLC', -64], ['peb', 9, 'PEBBLE WIDGETS LLC', -31], ['only', 9, 'ONLYAI VENTURES LLC', -55],
    ['big', 9, 'BIGCO MACHINERY LLC', -3400], ['zel', 9, 'ZELLE PAYMENT TO RAMESH PATEL', -600], ['c1', 9, 'OAKRIDGE CREW LLC', -1010], ['c5', 8, 'OAKRIDGE CREW LLC', -5050], ['c2', 7, 'OAKRIDGE CREW LLC', -2400],
    ['wp', 6, 'TAMARACK WATER COMPANY', -120], ['wr', 4, 'REVERSAL TAMARACK WATER', 120]]);
  const start0 = await books();
  await yes(); await finished();
  let S = await books();
  const is = (id, name) => catName(S, byId(S, id)) === name;
  ok(is('ads', 'Security') && byId(S, 'ads').auto.src === 'web' && byId(S, 'ads').auto.conf === 'high', 'the alarm company goes to Security (the internet), not to Advertising (the AI): ' + catName(S, byId(S, 'ads')));
  ok(is('nim', 'Office Supplies') && byId(S, 'nim').auto.conf === 'medium' && byId(S, 'nim').auto.src === 'web' && byId(S, 'nim').auto.at > 0 && !!byId(S, 'nim').auto.run, 'a medium find is filed and marked: ' + JSON.stringify(byId(S, 'nim').auto));
  ok(is('peb', 'Uncategorized Expense') && is('only', 'Uncategorized Expense') && is('zel', 'Uncategorized Expense'), 'not sure, not found (the AI alone) and a person are asked');
  ok(is('big', 'Office Supplies') && byId(S, 'big').auto.big === true, 'a big purchase is filed and flagged');
  ok(is('c1', 'Payroll') && is('c5', 'Office Supplies') && is('c2', 'Uncategorized Expense'), 'two usual sizes: each by its size, the one in between is asked');
  ok(is('wr', 'Water and Power') && byId(S, 'wr').auto.src === 'bounce' && is('wp', 'Water and Power'), 'a returned payment cancels the payment: ' + catName(S, byId(S, 'wr')));
  ok(JSON.stringify(money(S)) === JSON.stringify(money(start0)), 'bank totals unchanged');
  await page.evaluate(() => window.ledgerDeskApp.go('register'));
  ok(await page.locator('.why', { hasText: 'Big purchase: check if it is something that lasts for years' }).count() >= 1, 'the big one says so on its line');

  // ---------- "See what was done" opens "Done by the AI": the lines, the reasons, change and put back ----------
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  await bar().getByRole('button', { name: 'See what was done' }).click();
  await page.locator('#ahTitle').waitFor();
  const row = name => page.locator('.ah-row', { has: page.locator('h3', { hasText: name }) });
  const why = async name => (await row(name).first().locator('.ah-why').innerText()).trim();
  const texts = [await why('NIMBUS LANTERN LLC'), await why('BIGCO MACHINERY LLC'), await why('REVERSAL TAMARACK WATER'), await why('OAKRIDGE CREW LLC')];
  ok(/^Looked up: NIMBUS LANTERN LLC sells things/.test(texts[0]) && !/Looked up: Looked up/.test(texts.join()) && /bounced/.test(texts[2]) && /^Same as you did before/.test(texts[3]), 'the right reasons: ' + texts.join(' / '));
  ok(/A big one: \$3,400\.00/.test(await page.locator('.ah-worth').innerText()) && /not completely sure/.test(await row('NIMBUS LANTERN LLC').innerText()), 'the big one and the medium one are worth a look');
  // a line of the same payee still waiting: a change here teaches it too
  await page.evaluate(async () => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
    L.S.auto.seen.nim2 = 1; L.S.auto.ask = Object.assign(L.S.auto.ask || {}, { [L.similarKey({ payee: 'NIMBUS LANTERN LLC', amount: -1, categoryId: '' })]: 1 });
    L.S.txns.push({ id: 'nim2', date: L.today(), payee: 'NIMBUS LANTERN LLC', amount: -12, accountId: id('Business Checking'), categoryId: id('Uncategorized Expense') }); L.save(); await window.ledgerServer.flushed(); });
  const whole = async () => { const x = await books(); return lines(x, x.txns.map(t => t.id)); };
  let kept = await whole();
  await row('NIMBUS LANTERN LLC').getByRole('button', { name: /^Change/ }).click();
  await page.locator('#ahCat').selectOption({ label: 'Payroll' });
  await page.locator('[data-act="ahApply"]').click(); await saved(); S = await books();
  ok(catName(S, byId(S, 'nim')) === 'Payroll' && catName(S, byId(S, 'nim2')) === 'Payroll', 'Change moves it, and the waiting line of that payee follows: ' + (await page.locator('#ahMsg').innerText()));
  await page.locator('[data-act="ahUndo"]').click(); await saved();
  ok(await whole() === kept, 'and its Undo puts both back exactly');
  await row('NIMBUS LANTERN LLC').getByRole('button', { name: /^Put back/ }).click(); await saved(); S = await books();
  ok(lines(S, ['nim']) === lines(start0, ['nim']), 'Put back makes it a question again, exactly as it was');
  await page.locator('[data-act="ahUndo"]').click(); await saved();
  ok(await whole() === kept, 'and Undo files it again, exactly');
  await page.evaluate(async () => { const L = window.ledgerDeskApp; L.S.txns = L.S.txns.filter(t => t.id !== 'nim2'); delete L.S.auto.ask; L.go('accounts'); L.save(); await window.ledgerServer.flushed(); });

  // ---------- looked at once more under the new rule, without searching again ----------
  const searched = mac.searched.length;
  await page.evaluate(async () => {
    const L = window.ledgerDeskApp, un = L.S.accounts.find(a => a.name === 'Uncategorized Expense').id;
    ['ads', 'nim'].forEach(id => { const t = L.S.txns.find(x => x.id === id); t.categoryId = un; delete t.auto; delete t.why; });
    delete L.S.auto.rule; L.S.txns.filter(t => !t.source).forEach(t => { (L.S.auto.seen || (L.S.auto.seen = {}))[t.id] = 1; });
    L.save(); await window.ledgerServer.flushed();
  });
  await page.reload(); await ready(); await finished(); S = await books();
  ok(is('ads', 'Security') && is('nim', 'Office Supplies') && S.auto.rule === 2, 'lines seen under the old rule are looked at once more when the books open');
  ok(mac.searched.length === searched, 'and nothing already found is searched again (' + (mac.searched.length - searched) + ' new searches)');
  const stamp = JSON.stringify(S.auto); await page.reload(); await ready(); await sleep(3000);
  ok(!(await page.evaluate(() => window.LedgerAutoBooks.running)) && JSON.stringify((await books()).auto) === stamp, 'only once');

  // ---------- the look-up off ----------
  await reset(false);
  await add([['ads', 9, 'ADS SENTINEL SECURITY', -89], ['nim', 9, 'NIMBUS LANTERN LLC', -64]]);
  const s0 = mac.searched.length; await yes(); await finished(); S = await books();
  ok(catName(S, byId(S, 'ads')) === 'Uncategorized Expense' && catName(S, byId(S, 'nim')) === 'Uncategorized Expense' && mac.searched.length === s0, 'look-up off: nothing is searched, and the AI alone files nothing');

  // ---------- one answer, the rest follow (Transactions) ----------
  await reset();
  const many = Array.from({ length: 38 }, (_, i) => ['b' + i, 20 + (i % 9), 'BRIARWOOD STAFFING LLC #' + (1001 + i), -(100 + i)]);
  await add(many.concat([['bbig', 5, 'BRIARWOOD STAFFING LLC', -4100], ['bfee', 5, 'RETURN ITEM FEE BRIARWOOD STAFFING', -35], ['bin', 5, 'BRIARWOOD STAFFING LLC', 75]]));
  await yes(); await finished(); S = await books();
  ok(many.every(r => catName(S, byId(S, r[0])) === 'Uncategorized Expense'), 'a payee nobody can find is asked');
  ok(catName(S, byId(S, 'bfee')) === 'Bank & Card Fees', 'its returned-item fee is a bank fee: ' + catName(S, byId(S, 'bfee')));
  const n0 = await page.evaluate(() => window.LedgerDoBooks.count());
  await bar().getByRole('button', { name: 'Close' }).click();
  const ids = many.map(r => r[0]).concat('bbig');
  const before = await books();
  await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.register.uncat = true; L.viewState.register.group = false; L.go('register'); });
  await page.locator('tr[data-id="b0"] select.cat').selectOption({ label: 'Payroll' });
  await page.waitForFunction(() => /more .* → Payroll/.test((document.getElementById('toast') || {}).textContent || ''));
  const toast = await page.locator('#toast').innerText();
  ok(/And 38 more BRIARWOOD STAFFING LLC payments → Payroll/.test(toast), 'one answer: ' + toast.replace(/\n/g, ' '));
  await shot('auto-2-rest-of-them.png');
  await saved(); S = await books();
  ok(ids.every(id => catName(S, byId(S, id)) === 'Payroll'), 'all 39 are under Payroll, the big one too');
  ok(byId(S, 'b1').auto.src === 'answer' && byId(S, 'bbig').auto.big === true && catName(S, byId(S, 'bin')) === 'Uncategorized Money In' && catName(S, byId(S, 'bfee')) === 'Bank & Card Fees', 'marked as following the answer; money in and the fee stay where they were');
  ok((await page.evaluate(() => window.LedgerDoBooks.count())) < n0, 'the count of questions goes down');
  await page.locator('#toast button').click(); await saved(); S = await books();
  ok(lines(S, ids.slice(1)) === lines(before, ids.slice(1)), 'one Undo puts all that followed back exactly');
  ok(catName(S, byId(S, 'b0')) === 'Payroll', 'and keeps the answer itself');

  // ---------- a later import follows without a question ----------
  await page.locator('tr[data-id="b1"] select.cat').selectOption({ label: 'Payroll' }); await saved();
  await add([['later', 1, 'BRIARWOOD STAFFING LLC #2044', -140]]);
  await page.waitForFunction(() => !window.LedgerAutoBooks.running && !!window.ledgerDeskApp.S.txns.find(t => t.id === 'later').auto, null, { timeout: 30000 });
  S = await books();
  ok(catName(S, byId(S, 'later')) === 'Payroll' && byId(S, 'later').auto.src === 'past', 'a later line goes the same way by itself');

  // ---------- one answer in Do my books, one Undo there ----------
  await reset();
  await add(many.slice(0, 12).concat([['bbig', 5, 'BRIARWOOD STAFFING LLC', -4100]])); await yes(); await finished();
  await bar().getByRole('button', { name: 'Close' }).click();
  const b4 = await books(), twelve = many.slice(0, 12).map(r => r[0]).concat('bbig');
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  await page.locator('.db-open').first().click();
  await page.waitForFunction(() => document.getElementById('db').dataset.screen === 'card');
  for (let i = 0; i < 6 && !/BRIARWOOD/.test(await page.locator('#dbTitle').innerText()); i++) await db().locator('.db-b', { hasText: 'Skip' }).click();
  S = await books();
  ok(twelve.every(id => catName(S, byId(S, id)) === 'Uncategorized Expense'), 'thirteen lines wait, the big one on a card of its own');
  await db().getByRole('button', { name: 'Decline' }).click();   // the AI's guess, then the right one
  const card = await db().innerText();
  if (await db().locator('.db-b', { hasText: 'Payroll' }).count()) { await db().locator('.db-b', { hasText: 'Payroll' }).first().click(); await saved(); }
  else if (await db().locator('select').count()) { await db().locator('select').first().selectOption({ label: 'Payroll' }); await saved(); }
  else console.log(card.replace(/\n/g, ' '));
  S = await books();
  ok(twelve.every(id => catName(S, byId(S, id)) === 'Payroll'), 'answering one card files the other card too');
  await db().getByRole('button', { name: /^Undo/ }).first().click(); await saved(); S = await books();
  ok(lines(S, twelve) === lines(b4, twelve), 'one Undo on Do my books puts the answer and what followed back exactly');
  await db().locator('[data-top]').click();

  // ---------- 2,000 lines, 400 waiting: the page keeps answering ----------
  await reset();
  await page.evaluate(async () => {
    const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id, bank = id('Business Checking'), util = id('Water and Power');
    for (let i = 0; i < 1600; i++) L.S.txns.push({ id: 'old' + i, date: '2025-0' + (1 + i % 9) + '-1' + (i % 9), payee: 'VENDOR ' + String.fromCharCode(65 + i % 20) + 'QX LLC', amount: -(20 + i % 50), accountId: bank, categoryId: util, source: 'qb' });
    L.save(); await window.ledgerServer.flushed();
  });
  await add(Array.from({ length: 400 }, (_, i) => ['w' + i, 3 + (i % 20), i % 2 ? 'VENDOR ' + String.fromCharCode(65 + i % 20) + 'QX LLC' : 'NOBODY ' + String.fromCharCode(65 + i % 25) + 'ZV LLC', -(20 + i % 50)]));
  await page.evaluate(() => { window.__gap = 0; let t = performance.now(); setInterval(() => { const n = performance.now(); window.__gap = Math.max(window.__gap, n - t); t = n; }, 20); });
  let at = Date.now(); await yes(); await finished(180000); const took = Date.now() - at;
  const gap = Math.round(await page.evaluate(() => window.__gap));
  S = await books();
  const filed = S.txns.filter(t => t.auto).length;
  ok(filed >= 200 && gap < 5000, '2,000 lines, 400 waiting: ' + filed + ' filed in ' + took + ' ms, longest pause ' + gap + ' ms');
  const end = (await bar().innerText()).replace(/\n/g, ' ');
  ok(/I sorted \d+ by myself\. \d+ needs? you\./.test(end) && /See what was done/.test(end), 'the quiet end message: ' + end);
  await shot('auto-1-done.png');
  ok(errors.length === 0, 'no errors on the page: ' + errors.join(' | '));
} catch (e) { console.log('FAIL ' + e.stack); fails++; if (OUT) await page.screenshot({ path: path.join(OUT, 'failed.png') }).catch(() => {}); }
await browser.close(); if (mac) mac.close(); ws.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
