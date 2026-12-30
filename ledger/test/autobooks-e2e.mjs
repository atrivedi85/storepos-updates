// Browser check of "sort new transactions by myself": it starts when a statement comes in, files only what it is sure of,
// learns from the past, can be undone, and never runs without a yes.
// The AI computer and the Mac that searches the internet are pretend; all companies, people and numbers are made up.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/autobooks-e2e.mjs [screenshot-folder]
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

// the pretend AI computer
const AI = { jobs: [], hold: false, held: [], ws: null };
const SAID = [[/fixes our AC/, 'Repairs & Maintenance']];
const ANSWER = { 'ZQX SERVICES LLC': ['Utilities', 'high', 'Monthly service bill'], 'MEGACORP LLC': ['Office Supplies', 'high', 'Looks like supplies'], 'QUARTZ RIDGE SUPPLY': null };
const startAI = async () => {
  const ws = AI.ws = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
  await new Promise(r => ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(r, 200); }));
  ws.on('message', async raw => {
    const m = JSON.parse(raw); if (m.t !== 'job') return; AI.jobs.push(m.path);
    if (AI.hold) await new Promise(r => AI.held.push(r));
    const body = m.body || m.data || {};
    const said = /owner says: (.*)$/.exec(((body.txns || [])[0] || {}).memo || '');
    if (said) { const hit = SAID.find(x => x[0].test(said[1])); return ws.send(JSON.stringify({ t: 'done', id: m.id, result: { results: [{ id: body.txns[0].id, category: hit ? hit[1] : 'no idea', confidence: 'high', reason: 'x' }] } })); }
    const results = (body.txns || []).filter(t => ANSWER[t.payee] !== null).map(t => { const a = ANSWER[t.payee] || ['Office Supplies', 'low', 'a guess']; return { id: t.id, category: a[0], confidence: a[1], reason: a[2] }; });
    ws.send(JSON.stringify({ t: 'done', id: m.id, result: { results } }));
  });
};
const stopAI = async () => { AI.ws.close(); await sleep(400); };
await startAI();

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = p => { p.on('pageerror', e => errors.push(e.message)); return p; };
const device = opts => browser.newContext(Object.assign({ colorScheme: 'dark', viewport: { width: 1280, height: 860 } }, opts));
let context = await device(), page = watch(await context.newPage()), mac, SEED;
const ready = (p = page) => p.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI && window.ledgerDesk && window.ledgerDesk.ready && window.LedgerAutoBooks, null, { timeout: 30000 });
async function signIn(p, q = '') {
  await p.goto(h.url + '/books/login?next=/books/');
  await p.locator('#user').fill('pat@example.com'); await p.locator('#pw').fill(PW); await p.locator('#go').click();
  await ready(p);
  if (q) { await p.goto(h.url + '/books/' + q); await ready(p); }
}
const books = (p = page) => p.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const saved = (p = page) => p.evaluate(() => window.ledgerServer.flushed());
const shot = async (name, p = page) => { if (!OUT) return; await p.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await p.waitForTimeout(350); await p.screenshot({ path: path.join(OUT, 'books-real-' + name + '.png') }); };
const bar = (p = page) => p.locator('#autoBar');
const pop = (p = page) => p.locator('#dbPop');
const db = (p = page) => p.locator('#db');
// "What was done" (the window with "Put back" and "Undo this whole run"): from the dashboard. The end message's button opens "Done by the AI".
const openDid = async (tap) => { await page.evaluate(() => { document.getElementById('autoBar').hidden = true; window.ledgerDeskApp.go('dashboard'); }); const b = page.locator('.db-did').first(); if (tap) await b.tap(); else await b.click(); };
const finished = (p = page, ms = 60000) => p.waitForFunction(() => !window.LedgerAutoBooks.running && /needs? you\.|Nothing needs you/.test((document.querySelector('#autoBar:not([hidden])') || {}).textContent || ''), null, { timeout: ms });
const cat = (S, payee) => S.txns.filter(t => t.payee === payee).map(t => (S.accounts.find(a => a.id === t.categoryId) || {}).name);
const money = S => Object.fromEntries(S.accounts.filter(a => a.detail === 'bank' || a.detail === 'credit').map(a => [a.name, Math.round(S.txns.filter(t => !t.ignored && !t.matchOf).reduce((n, t) => n + (t.accountId === a.id ? t.amount : t.categoryId === a.id ? -t.amount : 0), 0) * 100) / 100]));
const flat = v => (Array.isArray(v) ? v.map(flat) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, flat(v[k])])) : v);
// the books without the run's own notes
const data = S => JSON.stringify(flat(Object.assign({}, S, { auto: undefined })));
const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const qbo = rows => `OFXHEADER:100\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>55001111<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>${rows.map(r => `<STMTTRN><TRNTYPE>OTHER<DTPOSTED>${day(r[0]).replace(/-/g, '')}<TRNAMT>${r[2]}<FITID>${r[0]}-${r[1]}-${r[2]}<NAME>${r[1]}</STMTTRN>`).join('')}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
const MONTH = [[5, 'ZQX SERVICES LLC', '-61.00'], [6, 'ZQX SERVICES LLC', '-62.00'], [7, 'MEGACORP LLC', '-75.00'], [8, 'BLUE HERON LLC', '-450.00'], [9, 'QUARTZ RIDGE SUPPLY', '-333.00'], [10, 'ZELLE PAYMENT TO RAMESH PATEL', '-600.00'], [11, 'NORTHSTAR FURNISHINGS LLC', '-3400.00'], [12, 'NORTH BIG BOX STORE', '-44.00'], [13, 'SUNNY LINEN 4410', '-91.00'], [14, 'SHELL OIL 57441', '-40.00']];
async function bringIn(rows, p = page, name = 'sample.qbo') {
  await p.evaluate(() => window.ledgerDeskApp.go('import'));
  await p.locator('#fileIn').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(qbo(rows)) });
  await p.locator('.stmt [data-act=doImport]').waitFor(); await p.locator('.stmt [data-act=doImport]').click();
  await saved(p);
}
// puts the books back and opens the page afresh. mode: true = "do it by yourself", false = "show me first", undefined = not asked
async function reset(mode, p = page) {
  await p.evaluate(async ([seed, mode]) => {
    const L = window.ledgerDeskApp, d = document.getElementById('db'); if (d.open) d.querySelector('[data-top]').click();
    Object.keys(L.S).forEach(k => delete L.S[k]); Object.assign(L.S, JSON.parse(seed));
    if (mode !== undefined) L.S.auto = { by: { 'pat@example.com': mode } };
    L.save(); await window.ledgerServer.flushed(); sessionStorage.removeItem('ld-tab'); localStorage.clear();
  }, [SEED, mode === undefined ? null : mode].map(x => (x === null ? undefined : x)));
  await p.reload(); await ready(p);
}
const consent = (on, web) => page.evaluate(async ([on, web]) => { await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on, lookup: web }); }, [on, web]);
const aiJobs = () => AI.jobs.filter(p => /categorize/.test(p)).length;

try {
  await signIn(page);
  const studioKey = await page.evaluate(async () => (await window.ledgerServer.post('/api/studio/key', {})).key);
  // the AI alone files nothing: for a payee it is sure about, the internet says the same
  const AGREES = Object.fromEntries(Object.entries(ANSWER).filter(([, a]) => a && a[1] === 'high').map(([n, a]) => [n, { category: a[0], what: a[2], confidence: 'high' }]));
  mac = await startPayeeMac(h, studioKey, { fallback: null, answers: { ...AGREES, 'BLUE HERON LLC': { category: 'Legal & Accounting', what: 'An accounting firm.', confidence: 'high' } } });
  SEED = await page.evaluate(async () => {
    const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id;
    S.company = 'Sample Inn LLC';
    S.accounts.find(a => a.name === 'Business Checking').ofxId = '55001111';
    const bank = id('Business Checking'); let n = 0;
    const t = (date, payee, amount, c) => S.txns.push({ id: 'h' + (n++), date, payee, amount, accountId: bank, categoryId: id(c), source: 'qb' });
    S.txns.push({ id: 'o1', date: '2022-01-01', payee: 'Opening balance', amount: 20000, accountId: bank, categoryId: id('Opening Balance Equity'), source: 'opening' });
    for (let i = 0; i < 4; i++) t('2025-0' + (i + 1) + '-05', 'SUNNY LINEN 2201', -90, 'Office Supplies');
    for (let i = 0; i < 3; i++) t('2025-0' + (i + 1) + '-09', 'NORTH BIG BOX STORE', -40, 'Office Supplies');
    for (let i = 0; i < 2; i++) t('2025-0' + (i + 1) + '-11', 'NORTH BIG BOX STORE', -40, "Owner's Draw");
    S.tax = { form: '', map: {}, state: 'IN' }; S.aiLog = [];   // empty settings the app adds by itself
    L.save(); await window.ledgerServer.flushed();
    return JSON.stringify(S);
  });
  await page.reload(); await ready(); await sleep(2500);
  ok(await pop().count() === 0 && await bar().isHidden(), 'nothing is waiting: no question, nothing runs');

  // ---------- the first statement: asked once, then it does it by itself ----------
  await bringIn(MONTH);
  await pop().waitFor({ timeout: 15000 });
  ok(/From now on, sort new transactions by myself and only ask when I’m not sure\?/.test(await pop().innerText()), 'after the first import it asks one question');
  await shot('1-popup');
  const start = await books();
  ok(aiJobs() === 0 && mac.searched.length === 0 && !start.txns.some(t => t.auto), 'nothing has run or been sent yet');
  AI.hold = true;
  await pop().getByRole('button', { name: 'Yes, do it by yourself' }).click();
  await page.locator('dialog.aic [data-v="yes"]').click();   // the AI computer
  await page.locator('dialog.aic [data-v="yes"]').click();   // then the internet, asked once
  await page.waitForFunction(() => /Sorting your new transactions/.test(document.getElementById('autoBar').textContent));
  ok(/\d+ of \d+/.test(await bar().innerText()), 'a quiet line shows progress: ' + (await bar().innerText()).replace(/\n/g, ' '));
  await page.evaluate(() => window.ledgerDeskApp.go('register'));
  ok(await page.evaluate(() => !document.querySelector('dialog[open]') && !(document.activeElement && document.activeElement.closest('#autoBar'))), 'it blocks nothing and takes no focus');
  ok(await page.locator('.db-open').count() === 0, 'no "Do my books" while it is still sorting');
  await shot('auto-running');
  AI.hold = false; AI.held.splice(0).forEach(r => r());
  await finished();
  let S = await books();
  const msg = (await bar().innerText()).replace(/\n/g, ' ');
  ok(/I sorted \d+ by myself\. \d+ needs? you\./.test(msg) && /See what was done/.test(msg), 'the end: ' + msg);
  ok(cat(S, 'ZQX SERVICES LLC').every(c => c === 'Utilities') && cat(S, 'MEGACORP LLC')[0] === 'Office Supplies', 'sure AI answers are filed');
  ok(cat(S, 'SUNNY LINEN 4410')[0] === 'Office Supplies', 'the past files the same shop with another number');
  ok(cat(S, 'BLUE HERON LLC')[0] === 'Legal & Accounting' && S.accounts.filter(a => a.name === 'Legal & Accounting' && a.type === 'expense').length === 1, 'found on the internet: filed, the standard category is made');
  for (const p of ['QUARTZ RIDGE SUPPLY', 'ZELLE PAYMENT TO RAMESH PATEL', 'NORTHSTAR FURNISHINGS LLC', 'NORTH BIG BOX STORE']) ok(cat(S, p).pop() === 'Uncategorized Expense', 'always asked: ' + p);
  const marked = S.txns.filter(t => t.auto);
  ok(marked.length >= 3 && marked.every(t => t.auto.why && t.auto.cat === t.categoryId), 'every line it filed is marked with a reason (' + marked.length + ')');
  ok(JSON.stringify(money(S)) === JSON.stringify(money(start)), 'bank totals unchanged');
  await page.evaluate(() => window.ledgerDeskApp.go('register'));
  ok(await page.locator('.why', { hasText: 'AI · ' }).count() > 0, 'Transactions shows "AI" and the reason');
  await shot('auto-done');
  const done = data(S);

  // ---------- what the AI did ----------
  await bar().getByRole('button', { name: 'See what was done' }).click();
  await page.locator('#ahTitle').waitFor();
  ok(/Done by the AI[\s\S]*MEGACORP LLC/.test(await page.locator('#main').innerText()), 'the end message opens "Done by the AI"');
  await openDid(); await db().getByText('What was done').waitFor();
  ok(/MEGACORP[\s\S]*Office Supplies/.test(await db().innerText()), 'the list shows payee, category and reason');
  await shot('what-ai-did');
  await db().getByRole('button', { name: 'Put MEGACORP LLC back' }).click(); await saved();
  S = await books();
  const line = s => JSON.stringify(flat(s.txns.find(t => t.payee === 'MEGACORP LLC')));
  ok(line(S) === line(start), 'a wrong sure answer is put back exactly');
  await db().getByRole('button', { name: 'Undo this whole run' }).click(); await saved();
  ok(data(await books()) === data(start), 'undo of the run restores the whole data');
  if (data(await books()) !== data(start)) { const x = JSON.parse(data(await books())), y = JSON.parse(data(start)); new Set(Object.keys(x).concat(Object.keys(y))).forEach(k => { if (JSON.stringify(x[k]) === JSON.stringify(y[k])) return; if (Array.isArray(x[k])) console.log(k, x[k].length, (y[k] || []).length); if (Array.isArray(x[k])) x[k].forEach((v, i) => { if (JSON.stringify(v) !== JSON.stringify((y[k] || [])[i])) console.log(k, JSON.stringify(v), 'was', JSON.stringify((y[k] || [])[i])); }); else console.log(k, JSON.stringify(x[k]), 'was', JSON.stringify(y[k])); }); }
  await db().getByRole('button', { name: 'Done' }).click();
  await sleep(2500);
  ok(data(await books()) === data(start), 'and it does not file them again by itself');

  // ---------- everything was undone: the old line's button must not open an empty page ----------
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  ok(await page.locator('.db-did').count() === 0, 'after the undo there is no "See what was done"');

  // ---------- only the questions, straight to the first card ----------
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  await page.locator('.db-open').first().click();
  await page.waitForFunction(() => document.getElementById('db').dataset.screen === 'card');
  ok(true, '"Do my books" opens straight on a question');
  for (let i = 0; i < 12 && !/NORTH BIG BOX STORE/.test(await page.locator('#dbTitle').innerText()); i++) await db().locator('.db-b', { hasText: 'Skip' }).click();
  const split = await db().innerText();
  ok(/Office Supplies 3 times, Owner's Draw 2 times/.test(split) && /3 times before/.test(split), 'a split history asks, with the past choices and counts first' + (/3 times before/.test(split) ? '' : ' | ' + split));
  await db().locator('[data-top]').click();

  // ---------- a correction is remembered ----------
  await reset(true); await consent(true, true); await bringIn(MONTH); await finished();
  await openDid();
  await db().getByRole('button', { name: 'Change the category of MEGACORP LLC' }).click();
  await db().locator('.db-b', { hasText: 'Utilities' }).click(); await saved();
  ok(cat(await books(), 'MEGACORP LLC')[0] === 'Utilities', 'changed from the list');
  await db().getByRole('button', { name: 'Done' }).click(); await db().locator('[data-top]').click().catch(() => {});
  const n0 = aiJobs();
  await bringIn([[1, 'MEGACORP LLC', '-80.00']], page, 'next.qbo');
  await page.waitForFunction(() => !window.LedgerAutoBooks.running); await sleep(2500);
  S = await books();
  ok(cat(S, 'MEGACORP LLC').join() === 'Utilities,Utilities' && aiJobs() === n0, 'the next import uses the correction, not the AI: ' + cat(S, 'MEGACORP LLC').join());

  // ---------- the same file again ----------
  const lines = S.txns.length, was = data(S);
  await page.evaluate(() => window.ledgerDeskApp.go('import'));
  await page.locator('#fileIn').setInputFiles({ name: 'sample.qbo', mimeType: 'application/octet-stream', buffer: Buffer.from(qbo(MONTH)) });
  await page.locator('.stmt').waitFor();
  if (await page.locator('.stmt [data-act=doImport]:not([disabled])').count()) await page.locator('.stmt [data-act=doImport]').click();
  await saved(); await sleep(2500);
  ok((await books()).txns.length === lines && data(await books()) === was, 'a second import of the same file files nothing twice');

  // ---------- both parts on "What was done" ----------
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  await page.locator('.db-open').first().click();
  await page.waitForFunction(() => document.getElementById('db').dataset.screen === 'card');
  for (let i = 0; i < 12 && !/QUARTZ/.test(await page.locator('#dbTitle').innerText()); i++) await db().locator('.db-b', { hasText: 'Skip' }).click();
  await db().locator('.db-b', { hasText: 'It’s personal' }).click(); await saved();
  await db().locator('[data-top]').click();
  await page.locator('.db-did').first().click(); await db().getByText('What was done').waitFor();
  const both = await db().innerText();
  ok(/You answered[\s\S]*QUARTZ[\s\S]*The AI did by itself[\s\S]*MEGACORP/i.test(both) && both.match(/QUARTZ/g).length === 1, 'what was answered first, then what the AI did: ' + both.replace(/\n/g, ' '));
  await db().getByRole('button', { name: 'Show the transactions for MEGACORP LLC' }).click();
  const rows = await db().locator('.db-lines').innerText();
  ok(/MEGACORP LLC/.test(rows) && /\$\d+\.00/.test(rows), 'the AI rows open their lines too: ' + rows.replace(/\s+/g, ' '));
  await db().locator('[data-top]').click();

  // ---------- reload in the middle, and a second device ----------
  await reset(true); AI.hold = true; await bringIn(MONTH);
  await page.waitForFunction(() => window.LedgerAutoBooks.running && /Sorting/.test(document.getElementById('autoBar').textContent));
  await sleep(1500);
  const other = await device(), two = watch(await other.newPage()); await signIn(two);
  const n1 = aiJobs(); await sleep(3500);
  ok(!(await two.evaluate(() => window.LedgerAutoBooks.running)) && aiJobs() === n1, 'a second device does not run while this one is');
  await other.close();
  await page.reload(); await ready();
  AI.hold = false; AI.held.splice(0).forEach(r => r());
  await finished();
  S = await books();
  ok(data(S).length > 0 && S.txns.filter(t => t.payee === 'ZQX SERVICES LLC').length === 2 && cat(S, 'ZQX SERVICES LLC').every(c => c === 'Utilities') && new Set(S.auto.last.filed).size === S.auto.last.filed.length, 'reload in the middle: it carries on, nothing twice');

  // ---------- never under the person's hands ----------
  await reset(true);
  await page.evaluate(() => { document.getElementById('modal').hidden = false; });
  await page.evaluate(async () => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id; L.S.txns.push({ id: 'hand', date: L.today(), payee: 'ZQX SERVICES LLC', amount: -12, accountId: id('Business Checking'), categoryId: id('Uncategorized Expense') }); L.save(); });
  await sleep(2500);
  ok(cat(await books(), 'ZQX SERVICES LLC')[0] === 'Uncategorized Expense', 'while a window is open nothing is changed');
  await page.evaluate(() => { document.getElementById('modal').hidden = true; });
  await finished();
  ok(cat(await books(), 'ZQX SERVICES LLC')[0] === 'Utilities', 'a transaction added by hand is sorted once the window is closed');

  // ---------- Stop ----------
  await reset(true); AI.hold = true; await bringIn(MONTH);
  await page.waitForFunction(() => window.LedgerAutoBooks.running);
  await bar().getByRole('button', { name: 'Stop' }).click();
  AI.hold = false; AI.held.splice(0).forEach(r => r());
  await sleep(3000);
  ok(!(await page.evaluate(() => window.LedgerAutoBooks.running)) && cat(await books(), 'ZQX SERVICES LLC')[0] === 'Uncategorized Expense', 'Stop stops, and it stays stopped');

  // ---------- AI off, then the Mac off ----------
  await reset(true); await stopAI();
  await page.evaluate(() => { window.LedgerAutoBooks.retryEvery = 1500; window.LedgerAutoBooks.saidOff = false; });
  await bringIn(MONTH); await finished();
  ok(/AI computer is off right now\. I will finish by myself/.test(await bar().innerText()), 'AI off: it does what it can and says so');
  ok(cat(await books(), 'SUNNY LINEN 4410')[0] === 'Office Supplies', 'the past still works');
  await startAI();
  await page.waitForFunction(() => window.ledgerDeskApp.S.txns.some(t => t.payee === 'ZQX SERVICES LLC' && t.auto), null, { timeout: 30000 });
  ok(true, 'and finishes by itself when the AI is back');
  await reset(true); await mac.stop();
  await page.evaluate(() => { window.LedgerAutoBooks.retryEvery = 1500; window.LedgerAutoBooks.saidOff = false; });
  let sent = 0; page.on('request', r => { if (r.method() === 'POST' && /lookup-payees$/.test(r.url())) sent++; });
  await bringIn(MONTH); await finished();
  ok(/internet look-up is off right now/.test(await bar().innerText()), 'Mac off: said once');
  const s0 = sent; mac.start(); await mac.ready();
  for (let i = 0; i < 60 && sent === s0; i++) await sleep(500);
  ok(sent > s0, 'and it looks them up when the Mac is back');

  // ---------- no ----------
  await reset(); await consent(false, false);
  const j0 = aiJobs(), q0 = mac.searched.length;
  await reset(); await bringIn(MONTH);
  await pop().waitFor({ timeout: 15000 }); await pop().getByRole('button', { name: 'Yes, do it by yourself' }).click();
  await finished();
  ok(aiJobs() === j0 && mac.searched.length === q0, 'AI consent "no": nothing goes to the AI or the internet; the past and known businesses still work');
  await reset(); await consent(true, true); await bringIn(MONTH);
  await pop().waitFor({ timeout: 15000 }); await pop().getByRole('button', { name: 'No, show me first' }).click();
  await saved(); await sleep(3000);
  S = await books();
  ok(aiJobs() === j0 && !S.txns.some(t => t.auto) && cat(S, 'ZQX SERVICES LLC')[0] === 'Uncategorized Expense', '"No, show me first": nothing is filed by the AI');
  ok(await page.locator('.db-open').count() > 0 && await pop().count() === 0, 'the button is there, and it is not asked again');
  await page.evaluate(() => window.ledgerDeskApp.go('settings'));
  ok(!(await page.locator('#autoUse').isChecked()), 'Company & Backup has the switch, off');
  await page.locator('#autoUse').check(); await finished();
  ok(cat(await books(), 'ZQX SERVICES LLC')[0] === 'Utilities', 'switching it on sorts what is waiting');

  // ---------- view-only ----------
  await reset();
  await page.evaluate(() => { const sv = window.ledgerServer, was = sv.current; sv.current = () => Object.assign({}, was(), { role: 'view' }); });
  await page.evaluate(async () => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id; L.S.auto = { by: { 'pat@example.com': true } }; L.S.txns.push({ id: 'v1', date: L.today(), payee: 'ZQX SERVICES LLC', amount: -12, accountId: id('Business Checking'), categoryId: id('Uncategorized Expense') }); L.render(); });
  await sleep(3000);
  ok(!(await page.evaluate(() => window.LedgerAutoBooks.running)) && cat(await books(), 'ZQX SERVICES LLC')[0] === 'Uncategorized Expense' && await pop().count() === 0, 'view-only: never runs, never asks');

  // ---------- 1,000 lines ----------
  await reset(true); await consent(true, true);
  const many = Array.from({ length: 1000 }, (_, i) => [i % 28 + 1, ['ZQX SERVICES LLC', 'SUNNY LINEN 4410', 'SHELL OIL 57441', 'NORTH BIG BOX STORE'][i % 4].replace(/$/, i % 8 > 3 ? '' : ''), '-' + (10 + i) / 10]);
  for (let i = 0; i < 200; i++) many[i][1] = 'VENDOR ' + String.fromCharCode(65 + i % 26, 65 + (i / 26 | 0), 65 + i % 7) + ' LLC';
  let at = Date.now(); await bringIn(many, page, 'big.qbo'); const imported = Date.now() - at;
  at = Date.now(); await finished(page, 120000); const took = Date.now() - at;
  S = await books();
  ok(took < 60000 && S.txns.filter(t => t.auto).length >= 200, '1,000 lines: import ' + imported + ' ms, sorted in ' + took + ' ms, ' + S.txns.filter(t => t.auto).length + ' filed by the run');
  await context.close();

  // ---------- phone, in the app ----------
  context = await device({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }); page = watch(await context.newPage());
  await signIn(page, '?inapp=1'); await reset(true); await consent(true, true); AI.hold = true; await bringIn(MONTH);
  await page.waitForFunction(() => window.LedgerAutoBooks.running && /Sorting/.test(document.getElementById('autoBar').textContent));
  const clear = () => page.evaluate(() => { const nav = document.querySelector('#mobileNav').getBoundingClientRect(), b = document.getElementById('autoBar').getBoundingClientRect(); return document.documentElement.classList.contains('inapp') && b.bottom <= nav.top && document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#autoBar button')].every(x => { const r = x.getBoundingClientRect(); return r.height >= 43.5 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === x; }); });
  ok(await clear(), 'phone: the line sits above the bottom bar' + (await clear() ? '' : ' | ' + await page.evaluate(() => { const nav = document.querySelector('#mobileNav').getBoundingClientRect(), b = document.getElementById('autoBar').getBoundingClientRect(); return JSON.stringify([document.documentElement.className, b.top, b.bottom, nav.top, document.documentElement.scrollWidth, innerWidth, [...document.querySelectorAll('#autoBar button')].map(x => { const r = x.getBoundingClientRect(), h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [x.textContent, r.height, h === x, h && (h.id || h.className)]; })]); })));
  AI.hold = false; AI.held.splice(0).forEach(r => r());
  await finished();
  ok(await clear(), 'phone: the ending message and its buttons fit');
  await shot('auto-phone');
  await bar().getByRole('button', { name: 'See what was done' }).tap();
  await page.locator('#ahTitle').waitFor();
  ok(await page.evaluate(() => document.getElementById('main').scrollWidth <= document.getElementById('main').clientWidth), 'phone: "Done by the AI" does not scroll sideways');
  await openDid(true);
  await db().getByText('What was done').waitFor();
  ok(await page.evaluate(() => { const b = document.querySelector('#db .db-body'); return b.scrollWidth <= b.clientWidth; }), 'phone: the list does not scroll sideways');
  // pictures of "What was done" with both parts, computer and phone
  const picture = async (file, size) => {
    await page.setViewportSize(size);
    await db().locator('[data-top]').click().catch(() => {});
    await reset(true); await consent(true, true);
    await page.evaluate(async () => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
      L.S.accounts.push({ id: 'card1', name: 'Sample Card 1001', type: 'liability', detail: 'credit', sys: '' });
      [['cp1', 20, 500], ['cp2', 4, 250]].forEach(([i, d, amount]) => L.S.txns.push({ id: i, date: new Date(Date.now() - d * 864e5).toISOString().slice(0, 10), payee: 'MOBILE PAYMENT - THANK YOU', amount, accountId: 'card1', categoryId: id('Uncategorized Money In') }));
      L.save(); await window.ledgerServer.flushed(); });
    await bringIn(MONTH); await finished();
    await bar().getByRole('button', { name: 'Close' }).click();
    await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
    await page.locator('.db-open').first().click();
    await page.waitForFunction(() => document.getElementById('db').dataset.screen === 'card');
    await db().locator('.db-b', { hasText: 'Business Checking' }).click(); await saved();
    await db().locator('[data-top]').click();
    await page.locator('.db-did').first().click(); await db().getByText('What was done').waitFor();
    await db().getByRole('button', { name: /Show the transactions for .*PAYMENT/ }).click();
    ok(await page.evaluate(() => { const b = document.querySelector('#db .db-body'); return b.scrollWidth <= b.clientWidth; }), file + ': the page does not scroll sideways');
    if (OUT) { await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await page.waitForTimeout(350); await page.screenshot({ path: path.join(OUT, file) }); }
  };
  await picture('done-2-phone.png', { width: 390, height: 844 });
  await context.close();
  context = await device(); page = watch(await context.newPage()); await signIn(page);
  await picture('done-1-books.png', { width: 1280, height: 1000 });
  ok(errors.length === 0, 'no errors on the page: ' + errors.join(' | '));
} catch (e) { console.log('FAIL ' + e.stack); fails++; if (OUT && page) await page.screenshot({ path: path.join(OUT, 'failed.png') }).catch(() => {}); }
await browser.close(); if (mac) mac.close(); AI.ws.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
