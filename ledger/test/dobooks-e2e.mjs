// Browser check of "Do my books": the whole run by clicks only, at computer, phone, iPad and in-app sizes.
// The AI computer and the Mac that searches the internet are pretend; all companies, people and numbers are made up.
// Run (from the repo root):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/dobooks-e2e.mjs [screenshot-folder]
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
const ANSWER = { 'ZQX SERVICES LLC': ['Utilities', 'high', 'Monthly service bill'], 'QUARTZ RIDGE SUPPLY': null };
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
const errors = [], typed = [];
// every change to the flow's own screens is looked at: there must never be anything to type in
// (one box exists only after the person presses "Answer in my own words")
const GUARD = () => {
  document.addEventListener('click', e => { if (e.target.closest && /Answer in my own words/.test((e.target.closest('button') || {}).textContent || '')) window.__asked = true; }, true);
  const look = () => document.querySelectorAll('#db, #dbPop, #autoBar, dialog.aic').forEach(box => {
    const bad = box.querySelector(window.__asked ? 'input:not([type=checkbox]), select, [contenteditable]:not([contenteditable="false"])' : 'input:not([type=checkbox]), textarea, select, [contenteditable]:not([contenteditable="false"])');
    if (bad || box.matches('[contenteditable]')) window.__typed(box.id || box.className, (bad || box).outerHTML.slice(0, 120));
  });
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true });
};
async function device(opts) {
  const context = await browser.newContext(Object.assign({ colorScheme: 'dark', viewport: { width: 1280, height: 860 } }, opts));
  await context.exposeFunction('__typed', (where, what) => typed.push(where + ' ' + what));
  await context.addInitScript(GUARD);
  await context.route('https://*.example/**', r => r.fulfill({ contentType: 'text/html', body: '<title>made up</title>' }));
  await context.route('https://reviews.example/**', r => r.fulfill({ contentType: 'text/html', body: 'x' }));
  return context;
}
let context, page, studioKey, mac, SEED;
const watch = p => { p.on('pageerror', e => errors.push(e.message)); return p; };
const ready = (p = page) => p.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI && window.ledgerDesk && window.ledgerDesk.ready && window.ledgerDeskApp.viewState.ai.doBooksButton, null, { timeout: 30000 });
async function signIn(p, q = '') {
  await p.goto(h.url + '/books/login?next=/books/');
  await p.locator('#user').fill('pat@example.com'); await p.locator('#pw').fill(PW); await p.locator('#go').click();
  await ready(p);
  if (q) { await p.goto(h.url + '/books/' + q); await ready(p); }
}
const books = (p = page) => p.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
const saved = (p = page) => p.evaluate(() => window.ledgerServer.flushed());
// puts the made-up books back as they were and opens the page afresh (the pop-up is then free to show)
async function reset(p = page, extra) {
  await p.evaluate(async ([seed, extra]) => {
    const L = window.ledgerDeskApp, d = document.getElementById('db'); if (d.open) d.querySelector('[data-top]').click();
    Object.keys(L.S).forEach(k => delete L.S[k]); Object.assign(L.S, JSON.parse(seed), extra || {});
    L.save(); await window.ledgerServer.flushed(); localStorage.clear();
  }, [SEED, extra || null]);
  await p.reload(); await ready(p);
}
const db = (p = page) => p.locator('#db');
const title = (p = page) => p.locator('#dbTitle').innerText();
const btn = (name, p = page) => db(p).locator('.db-b', { hasText: name }).first();
const press = async (name, p = page) => btn(name, p).click();
const screenIs = (s, p = page) => p.waitForFunction(s => { const d = document.getElementById('db'); return d.open && d.dataset.screen === s; }, s, { timeout: 40000 });
const notWorking = (p = page) => p.waitForFunction(() => { const d = document.getElementById('db'); return d.open && d.dataset.screen !== 'work'; }, null, { timeout: 40000 });
// opens the flow with the button and waits for the first screen
async function openFlow(p = page) { await p.evaluate(() => window.ledgerDeskApp.go('dashboard')); await p.locator('.db-open').first().click(); await notWorking(p); }
// skips cards until the one asked for
async function cardFor(re, p = page) {
  if (await db(p).getAttribute('data-screen') === 'sure') await press('Look one by one', p);
  for (let i = 0; i < 20; i++) { if (re.test(await title(p) + ' ' + await db(p).locator('.db-body').innerText())) return true; if (!(await btn('Skip', p).count())) break; await press('Skip', p); }
  return false;
}
const cat = (S, payee) => S.txns.filter(t => t.payee === payee).map(t => (S.accounts.find(a => a.id === t.categoryId) || {}).name);
const bal = S => Object.fromEntries(S.accounts.filter(a => a.detail === 'bank' || a.detail === 'credit').map(a => [a.name, Math.round(S.txns.filter(t => !t.ignored && !t.matchOf).reduce((n, t) => n + (t.accountId === a.id ? t.amount : t.categoryId === a.id ? -t.amount : 0), 0) * 100) / 100]));
// no sideways scroll; every button is big enough, on the screen and not under anything
const fits = (p = page) => p.evaluate(async () => {
  const bad = [], d = document.getElementById('db'), body = d.querySelector('.db-body');
  if (document.documentElement.scrollWidth > innerWidth) bad.push('page scrolls sideways');
  if (body.scrollWidth > body.clientWidth) bad.push('the screen scrolls sideways');
  const r = d.getBoundingClientRect(); if (r.left < 0 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight + 1) bad.push('window off screen');
  for (const b of d.querySelectorAll('.db-b')) {
    b.scrollIntoView({ block: 'nearest' });
    const x = b.getBoundingClientRect(), hit = document.elementFromPoint(x.x + x.width / 2, x.y + x.height / 2);
    if (x.height < (b.classList.contains('chip') ? 36 : 47.5)) bad.push('small: ' + b.textContent);
    if (!hit || hit.closest('.db-b') !== b) bad.push('covered: ' + b.textContent);
  }
  body.scrollTop = 0;
  return bad;
});
const shot = async (name, p = page) => { if (!OUT) return; await p.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await p.waitForTimeout(350); await p.screenshot({ path: path.join(OUT, 'books-real-' + name + '.png') }); };

try {
  context = await device(); page = watch(await context.newPage());
  await signIn(page);
  studioKey = await page.evaluate(async () => (await window.ledgerServer.post('/api/studio/key', {})).key);
  // the AI alone files nothing: for a payee it is sure about, the internet says the same
  const AGREES = Object.fromEntries(Object.entries(ANSWER).filter(([, a]) => a && a[1] === 'high').map(([n, a]) => [n, { category: a[0], what: a[2], confidence: 'high' }]));
  mac = await startPayeeMac(h, studioKey, { fallback: null, answers: { ...AGREES, 'BLUE HERON LLC': { category: 'Legal & Accounting', what: 'An accounting firm for small inns.', confidence: 'high' } } });
  SEED = await page.evaluate(async () => {
    const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id;
    S.company = 'Sample Inn LLC';
    S.accounts.push({ id: 'amex', name: 'Amex 1001', type: 'liability', detail: 'credit', sys: '' });
    const d = new Date(), day = n => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - n)).toISOString().slice(0, 10);
    const bank = id('Business Checking'); let n = 0;
    const t = (ago, payee, amount, o = {}) => S.txns.push(Object.assign({ id: 'x' + (n++), date: day(ago), payee, amount, accountId: bank, categoryId: id(amount < 0 ? 'Uncategorized Expense' : 'Uncategorized Money In'), source: 'qbo' }, o));
    t(70, 'Opening balance', 20000, { categoryId: id('Opening Balance Equity'), source: 'opening' });
    for (let i = 0; i < 3; i++) t(3 + i, 'SHELL OIL 57441', -(40 + i));
    for (let i = 0; i < 2; i++) t(4 + i * 30, 'COMCAST CABLE', -110);
    for (let i = 0; i < 2; i++) t(5 + i, 'ZQX SERVICES LLC', -(60 + i));
    t(6, 'BLUE HERON LLC', -450);
    t(7, 'QUARTZ RIDGE SUPPLY', -333);
    t(8, 'ZELLE PAYMENT TO RAMESH PATEL', -600);
    t(9, 'CHECK #1042', -275, { checkNum: '1042' });
    t(10, 'IRS USATAXPYMT', -990);
    t(11, 'NORTHSTAR FURNISHINGS LLC', -3400);
    t(12, 'MOBILE DEPOSIT', 812);
    t(13, 'ONLINE TRANSFER TO SAV 4410', -200);
    for (let i = 0; i < 2; i++) t(40 + i, 'CITY WATER DEPT', -(80 + i), { categoryId: id('Utilities') });
    t(2, 'CITY WATER DEPT', -85);
    t(14, 'MOBILE PAYMENT - THANK YOU', 500, { accountId: 'amex', categoryId: id('Uncategorized Money In') });
    // empty settings the app's own AI and tax pages add by themselves
    S.aiLog = []; S.tax = { form: '', map: {}, state: 'IN' };
    S.auto = { by: { 'pat@example.com': false } };   // said "No, show me first"
    L.save(); await window.ledgerServer.flushed();
    return JSON.stringify(S);
  });
  await page.reload(); await ready();

  // ---------- the button (this person said "show me first", so nothing runs by itself) ----------
  const pop = page.locator('#dbPop');
  await sleep(2500);
  ok(await pop.count() === 0 && await page.locator('#autoBar:visible').count() === 0, 'nothing pops up and nothing runs by itself');
  ok(/Do my books \(13\)/.test(await page.locator('.db-open').first().innerText()), 'the button says how many');
  for (const v of ['register', 'accounts', 'dashboard']) { await page.evaluate(v => window.ledgerDeskApp.go(v), v); ok(await page.locator('.db-open').count() >= 1, 'the button is on ' + v); }
  await reset();

  // ---------- consent No ----------
  const before = await books();
  await startFlow();
  await page.locator('dialog.aic [data-v="no"]').click();
  await notWorking();
  ok(AI.jobs.length === 0 && mac.searched.length === 0, 'consent "Not now": nothing was sent to the AI or searched');
  ok(/did not ask the AI/.test(await db().innerText()), 'and it says that step was skipped');
  await press('Stop');
  await reset();

  // ---------- consent Yes, the whole run by clicks ----------
  await page.evaluate(async () => { await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: true }); });
  await page.reload(); await ready();
  await startFlow();
  await page.locator('dialog.aic [data-v="yes"]').click();   // the internet, asked on its own
  await screenIs('sure');
  ok(/I’m sure about 3 payees/.test(await title()), 'the sure screen: ' + await title());
  const sure = await db().locator('.db-list').innerText();
  ok(/SHELL OIL[\s\S]*Auto & Fuel/.test(sure) && /COMCAST/.test(sure) && /ZQX/.test(sure) && !/BLUE HERON|RAMESH|QUARTZ|NORTHSTAR|CHECK|IRS|DEPOSIT/.test(sure), 'only the sure ones are on it');
  let S = await books();
  ok(cat(S, 'CITY WATER DEPT').every(c => c === 'Utilities'), 'the remembered payee was filed by itself, as always');
  ok(cat(S, 'SHELL OIL 57441').every(c => /Uncategorized/.test(c)) && cat(S, 'ZQX SERVICES LLC').every(c => /Uncategorized/.test(c)), 'nothing else is filed before a click');
  ok(mac.searched.every(q => !/RAMESH|1042|IRS|\$|\d{4}/.test(q)), 'no person, check, tax or number was searched: ' + mac.searched.join(' | '));
  ok((await fits()).length === 0, 'computer: everything fits and can be pressed ' + (await fits()).join('; '));
  await shot('2-sure');
  await db().getByRole('checkbox', { name: /COMCAST/ }).click();
  ok(await btn('Accept 2 ticked').count() === 1, 'a tick can be taken off');
  await press('Accept 2 ticked');
  await screenIs('card');
  S = await books();
  ok(cat(S, 'SHELL OIL 57441').every(c => c === 'Auto & Fuel') && cat(S, 'ZQX SERVICES LLC').every(c => c === 'Utilities') && cat(S, 'COMCAST CABLE').every(c => /Uncategorized/.test(c)), 'the ticked ones are filed, the other is not');

  // each kind of card
  const seen = [];
  for (let i = 0; i < 20 && await db().getAttribute('data-screen') === 'card'; i++) {
    const t = await title(), bad = await fits(); if (bad.length) { ok(false, t + ': ' + bad.join('; ')); }
    if (/Which bank account did you pay Amex 1001/.test(t)) { seen.push('card'); await press('Business Checking'); }
    else if (/big purchase/.test(t)) { seen.push('big'); await press('It lasts for years'); ok(/Make a new category “Furniture & Equipment”\?/.test(await title()), 'big purchase: a new category is asked about first'); await press('Yes'); }
    else if (/RAMESH/.test(t)) { seen.push('person'); for (const w of ['A worker', 'A contractor', 'To me', 'A loan', 'Something else']) if (!await btn(w).count()) ok(false, 'person card lacks ' + w); await press('A contractor'); }
    else if (/Which tax/.test(t)) { seen.push('tax'); await press('Payroll Taxes'); await press('Yes'); ok((await books()).accounts.find(a => a.name === 'Payroll Taxes').type === 'expense', 'a new tax category is a real expense, so it is on the profit and loss'); }
    // a check without a picture is asked for through the upload card (checkpics-e2e.mjs); this person knows it
    else if (/needs? a picture/.test(t)) await press('I know them: ask me without pictures');
    else if (/Check 1042/.test(t)) { seen.push('check'); await press('More…'); ok(await db().locator('h3').count() >= 3, 'More shows every category in groups'); await press('Repairs & Maintenance'); }
    else if (/Money came in/.test(t)) { seen.push('deposit'); ok(/Is this sales money\?/.test(await db().innerText()), 'deposit card asks if it is sales money'); await press('Just a deposit (not income)'); }
    else if (/Money moved/.test(t)) { seen.push('transfer'); await press('It was something else'); await press('Leave it out'); }
    else if (/BLUE HERON/.test(t)) {
      seen.push('web');
      const link = db().locator('.db-about a');
      ok(await link.getAttribute('target') === '_blank' && /noopener/.test(await link.getAttribute('rel')), 'the link opens outside, without a way back into the page');
      const other = context.waitForEvent('page'); await link.click(); await (await other).close();
      ok(await db().isVisible() && await title() === t, 'after opening the link the run is where it was');
      ok(/Make a new category “Legal & Accounting”/.test(await db().innerText()), 'a new standard category is proposed');
      await shot('3-card');
      await press('Yes, make it');
    } else if (/QUARTZ/.test(t)) {
      seen.push('unsure');
      ok(/I’m not sure what this is/.test(await db().innerText()), 'an unknown payee says it is not sure');
      const sent = [], hear = r => { if (r.method() === 'POST' && /lookup-payees$/.test(r.url())) sent.push(r.postDataJSON().items.map(i => i.name)); };
      page.on('request', hear); await press('Look up'); await sleep(500); await page.waitForFunction(() => !document.querySelector('#db .spin')); page.off('request', hear);
      ok(sent.length === 1 && sent[0].join() === 'QUARTZ RIDGE SUPPLY' && /QUARTZ/.test(await title()), '"Look up" searches that one payee and comes back to it: ' + JSON.stringify(sent));
      await press('It’s personal');
    } else if (/COMCAST/.test(t)) {
      seen.push('declined'); await press('Decline');
      ok(await db().locator('.db-grid').first().locator('.db-b').count() >= 3 && !(await db().locator('.db-grid').first().innerText()).split('\n').includes('Utilities'), 'Decline shows other likely categories');
      await shot('4-decline');
      await press('More…'); await press('Phone & Internet');
    } else { ok(false, 'unexpected card ' + t); await press('Skip'); }
  }
  ok(['card', 'big', 'person', 'tax', 'check', 'deposit', 'transfer', 'web', 'unsure', 'declined'].every(k => seen.includes(k)), 'every kind of card came: ' + seen.join(', '));
  await screenIs('done');
  ok(await title() === 'Done. 16 sorted, 0 skipped.', 'the end: ' + await title());
  await shot('5-done');
  S = await books();
  ok(cat(S, 'ZELLE PAYMENT TO RAMESH PATEL')[0] === 'Contract Labor' || cat(S, 'ZELLE PAYMENT TO RAMESH PATEL')[0] === 'Contractors', 'person filed as a contractor');
  ok(cat(S, 'QUARTZ RIDGE SUPPLY')[0] === "Owner's Draw" && cat(S, 'IRS USATAXPYMT')[0] === 'Payroll Taxes' && cat(S, 'NORTHSTAR FURNISHINGS LLC')[0] === 'Furniture & Equipment', 'personal, tax and big purchase filed as pressed');
  ok(S.accounts.filter(a => /legal|accounting/i.test(a.name)).length === 1 && !S.txns.some(t => t.source === 'income'), 'one new category, and the deposit was not made income');
  const bb = bal(before), ab = bal(S);
  // the card payment (-500 from checking, as pressed) and the left-out transfer (+200) are the only things that move a balance
  ok(Math.abs(ab['Business Checking'] - bb['Business Checking'] - (-300)) < 0.005 && ab['Amex 1001'] === bb['Amex 1001'], 'balances change only by what was accepted: ' + JSON.stringify([bb, ab]));
  await press('Undo everything from this run');
  await saved();
  await page.waitForTimeout(600);   // the check that runs after an accept must not take the person's own Undo for another device's change
  ok(/Everything from this run is undone/.test(await title()) && !/another device/.test(await db().innerText()), 'after undo it says so, and blames no other device');
  const back = await books();
  assert(back, before, 'undo everything restores the books exactly');
  await press('Close');
  await page.reload(); await ready();
  assert(await books(), before, 'and they are saved that way');

  // ---------- one by one, undo one, skip, stop and continue, keyboard only ----------
  await reset();
  await openFlow(); await press('Look one by one');
  const first = await title();
  await page.keyboard.press('s'); ok(await title() !== first, 'keyboard: S skips');
  await page.keyboard.press('u'); ok(await title() === first, 'keyboard: U undoes the skip');
  ok(await cardFor(/COMCAST/), 'the Comcast card');
  await page.keyboard.press('d'); ok(/Where should it go/.test(await title()), 'keyboard: D declines');
  await page.keyboard.press('Escape'); ok(/COMCAST/.test(await title()), 'keyboard: Escape goes back');
  await page.keyboard.press('Tab'); ok(await page.evaluate(() => !!document.activeElement.closest('#db')), 'keyboard focus stays inside');
  await db().locator('#dbTitle').focus(); await cardFor(/SHELL OIL/);
  const b1 = await books();
  await page.keyboard.press('Enter'); await saved();
  ok(cat(await books(), 'SHELL OIL 57441').every(c => c === 'Auto & Fuel'), 'keyboard: Enter accepts');
  await page.keyboard.press('u'); await saved();
  assert(await books(), b1, 'undo one restores exactly');
  await cardFor(/SHELL OIL/); await page.keyboard.press('a'); await saved();
  await page.keyboard.press('Escape'); ok(!(await db().isVisible()), 'keyboard: Escape stops');
  ok(cat(await books(), 'SHELL OIL 57441').every(c => c === 'Auto & Fuel'), 'what was accepted stays');
  const jobs = AI.jobs.length;
  await openFlow();
  ok(!/SHELL OIL/.test(await db().innerText()) && ['sure', 'card'].includes(await db().getAttribute('data-screen')), 'coming back continues with what is left');
  await press('Stop');

  // ---------- reload in the middle ----------
  await reset(); await openFlow();
  await press('Accept all'); await saved();
  const afterAccept = await books();
  await page.reload(); await ready();
  ok(await page.locator('.db-open').count() > 0, 'after a reload mid-run the button is there to carry on');
  await openFlow();
  assert(await books(), afterAccept, 'accepted work is there once, not done twice');
  await press('Stop');

  // ---------- the app is left, and comes back ----------
  await reset(); AI.hold = true;
  await openFlowNoWait();
  await page.waitForFunction(() => /Asking the AI/.test(document.getElementById('db').textContent));
  const n1 = AI.jobs.length;
  await page.evaluate(() => {
    const set = v => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); };
    set(true); const real = Date.now; Date.now = () => real() + 120000; set(false); Date.now = real;
  });
  await sleep(1500);
  AI.hold = false; AI.held.splice(0).forEach(r => r());
  await notWorking();
  ok(AI.jobs.length > n1 && await db().getAttribute('data-screen') === 'sure', 'left for a long time in the middle of the work: it starts the work again and finishes');
  await press('Stop');

  // ---------- the network goes away ----------
  await reset(); await openFlow(); await press('Look one by one'); await cardFor(/SHELL OIL/);
  await context.setOffline(true);
  await press('Accept');
  await page.waitForFunction(() => /No internet connection|Not saved yet/.test(document.getElementById('db').textContent), null, { timeout: 10000 });
  ok(true, 'offline: the screen says it is not saved yet');
  await context.setOffline(false);
  await saved();
  await page.waitForFunction(() => !/No internet connection|Not saved yet/.test(document.getElementById('db').textContent), null, { timeout: 40000 }).catch(async () => ok(false, 'the warning stays: ' + await page.evaluate(() => [navigator.onLine, window.ledgerServer.saveOk(), document.querySelector('#db .db-body').textContent.slice(0, 200)].join(' | '))));
  await press('Stop'); await page.reload(); await ready();
  ok(cat(await books(), 'SHELL OIL 57441').join() === 'Auto & Fuel,Auto & Fuel,Auto & Fuel', 'it was saved when the network came back, once');
  await reset();
  await page.route('**/api/ai/categorize', r => r.abort('internetdisconnected'));
  await openFlow();
  ok(/connection dropped/i.test(await db().innerText()) && await btn('Try again').count() === 1, 'the AI could not be reached: it says so, with "Try again"');
  await page.unroute('**/api/ai/categorize');
  await press('Try again'); await screenIs('sure');
  ok(/ZQX/.test(await db().innerText()), '"Try again" finishes the job');
  await press('Stop');

  // ---------- another device changed the line meanwhile ----------
  await reset(); await openFlow(); await press('Look one by one'); await cardFor(/SHELL OIL/);
  const other = await device(), two = watch(await other.newPage()); await signIn(two);
  await two.evaluate(async () => { const L = window.ledgerDeskApp, u = L.S.accounts.find(a => a.name === 'Travel').id; L.S.txns.filter(t => t.payee === 'SHELL OIL 57441').forEach(t => { t.categoryId = u; }); L.save(); await window.ledgerServer.flushed(); });
  await other.close(); await page.bringToFront();
  if (await btn('Accept').count() && /SHELL/.test(await title())) await press('Accept');
  await sleep(2500);
  S = await books();
  ok(cat(S, 'SHELL OIL 57441').every(c => c === 'Travel'), 'what the other device did stays');
  ok(!/SHELL OIL/.test(await title()), 'and the card moves on');
  await press('Stop');

  // ---------- stores ----------
  await reset(page, { stores: [{ id: 's1', name: 'North Inn' }, { id: 's2', name: 'South Inn' }] });
  await openFlow(); await press('Look one by one'); await cardFor(/SHELL OIL/);
  ok(await db().locator('.db-stores').count() === 1, 'with stores, an unknown store is asked with buttons');
  await press('South Inn'); await press('Accept'); await saved();
  ok((await books()).txns.filter(t => t.payee === 'SHELL OIL 57441').every(t => t.store === 's2'), 'the store pressed is the one kept');
  await press('Stop');

  // ---------- "Answer in my own words" ----------
  await reset(); await openFlow(); await press('Look one by one'); await cardFor(/QUARTZ/);
  ok(await db().locator('textarea').count() === 0 && await btn('Answer in my own words').count() === 1, 'the box is closed until it is asked for');
  await press('Answer in my own words');
  const words = db().locator('#dbWords');
  ok(await words.count() === 1 && await page.evaluate(() => document.activeElement.id !== 'dbWords'), 'one box opens, and is not focused by itself');
  // "payroll" is Payroll, also when the books only have Payroll Taxes, and without asking the AI
  await page.evaluate(() => { window.ledgerDeskApp.S.accounts.push({ id: 'ptax', name: 'Payroll Taxes', type: 'expense', detail: 'other', sys: '' }); });
  const jobs0 = AI.jobs.length; await words.fill('no its not taxes it is just a payroll'); await press('Send'); await sleep(400);
  ok(/Make a new category “Payroll” and put it under it\?/.test(await db().innerText()) && AI.jobs.length === jobs0, 'payroll is not payroll taxes: ' + (await db().locator('.db-q').innerText()));
  await shot('payroll'); await press('Accept'); await saved();
  ok((await books()).accounts.some(a => a.name === 'Payroll' && a.type === 'expense'), 'and it is made as an expense');
  await press('Undo'); await cardFor(/QUARTZ/); await press('Answer in my own words');
  const b0 = await books();
  await words.fill('this is the man who fixes our AC');
  await page.keyboard.press('s'); ok(/QUARTZ/.test(await title()), 'letters typed in the box are not shortcuts');
  await press('Send'); await db().getByText('Got it.').waitFor();
  ok(/Got it\. Put it under Repairs & Maintenance\?/.test(await db().innerText()), 'understood: a suggestion to Accept or Decline');
  assert(await books(), b0, 'typing and sending changes nothing before Accept');
  await shot('6-own-answer');
  await press('Decline'); ok(/Where should it go/.test(await title()), 'Decline shows the buttons');
  ok(await words.count() === 1, 'the box is still open after Decline');
  ok(await words.inputValue() === 'this is the man who fixes our ACs', 'the words are still there');
  await words.fill('<img src=x onerror=window.__bad=1> zzz'); await press('Send');
  await db().getByText('I didn’t understand').waitFor();
  ok(await db().locator('img').count() === 0 && await page.evaluate(() => !window.__bad) && await db().locator('.db-grid .db-b').count() > 3, 'not understood: it says so, the buttons are there, and HTML stays text');
  await words.fill('half is my personal, skip it'); await words.press('Enter');
  ok(/Got it\. Skip this one for now\?/.test(await db().innerText()), '"skip it" is understood, and still waits for Accept');
  await press('Accept'); ok(!/QUARTZ/.test(await title()), 'skipped');
  await press('Undo'); await cardFor(/QUARTZ/); await press('Answer in my own words');
  await words.fill('this is the man who fixes our AC'); await press('Send'); await db().getByText('Got it.').waitFor();
  await press('Accept'); await saved();
  ok(cat(await books(), 'QUARTZ RIDGE SUPPLY')[0] === 'Repairs & Maintenance' && await db().locator('textarea').count() === 0, 'Accept files it; the next card has no box');
  await press('Stop');
  await reset(); await stopAI(); await openFlow();
  if (await db().getAttribute('data-screen') === 'sure') await press('Look one by one');
  await cardFor(/QUARTZ/); await press('Answer in my own words'); await words.fill('towels'); await press('Send');
  await db().getByText('The AI computer is off.').waitFor();
  ok(await words.inputValue() === 'towels' && await db().locator('.db-grid .db-b').count() > 3, 'AI off: it says so, the words stay, the buttons work');
  await press('Stop'); await startAI();
  // a phone's keyboard must not cover Send
  await reset(); await page.setViewportSize({ width: 390, height: 844 }); await openFlow(); await press('Look one by one'); await cardFor(/QUARTZ/); await press('Answer in my own words');
  await words.click(); await words.fill('rent');
  const sendSeen = () => page.evaluate(() => { const b = document.querySelector('#db .db-b.send'), r = b.getBoundingClientRect(), top = window.visualViewport.height; return r.bottom <= top + 1 && r.top >= 0 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; });
  await page.evaluate(() => { const v = window.visualViewport; Object.defineProperty(v, 'height', { configurable: true, get: () => 460 }); v.dispatchEvent(new Event('resize')); });
  await sleep(500);
  ok(await sendSeen(), 'keyboard over the page (iPhone): Send stays above it');
  await page.evaluate(() => { delete window.visualViewport.height; window.visualViewport.dispatchEvent(new Event('resize')); });
  await page.setViewportSize({ width: 390, height: 460 }); await sleep(500);
  ok(await sendSeen(), 'window made shorter by the keyboard (Android): Send can be pressed');
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(300);
  await shot('phone-own-answer');
  await page.setViewportSize({ width: 1280, height: 860 }); await press('Stop');

  // ---------- AI and Mac off ----------
  await reset(); await stopAI(); await mac.stop();
  await openFlow();
  const off = await db().innerText();
  ok(/AI computer is off/.test(off) && /searches the internet is off/.test(off), 'AI and internet off: each is said in plain words');
  ok(await db().getAttribute('data-screen') === 'sure' && /SHELL OIL/.test(off), 'the built-in list still works');
  await press('Accept all'); await cardFor(/QUARTZ/);
  ok(await btn('Look up').count() === 0, 'no "Look up" button when nothing can search');
  await press('Stop');
  await startAI(); mac.start(); await mac.ready();

  // ---------- many nameless checks: last, and all left for later with one press ----------
  await reset(page, null);
  await page.evaluate(async () => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id;
    for (let i = 0; i < 40; i++) L.S.txns.push({ id: 'ou' + i, date: '2026-11-' + String(i % 28 + 1).padStart(2, '0'), payee: 'On-Us Check', memo: 'On-Us Check CK # ' + (2000 + i), amount: -100 - i, accountId: id('Business Checking'), categoryId: id('Uncategorized Expense') });
    L.save(); await window.ledgerServer.flushed(); });
  const kinds = await page.evaluate(() => window.LedgerDoBooks.queue().items.map(i => i.kind));
  ok(kinds.filter(k => k === 'check').length >= 40 && kinds.lastIndexOf('person') < kinds.indexOf('check') && kinds.slice(kinds.indexOf('check')).every(k => k === 'check'), 'nameless checks are checks, not people, and come last');
  const beforeChecks = (await books()).txns.filter(t => /^ou/.test(t.id));
  await openFlow(); await cardFor(/need a picture/); await press('I know them: ask me without pictures'); await cardFor(/what was it for/);
  await press('Skip all');
  ok(!/what was it for/.test(await title()), 'one press leaves all the checks for later: ' + await title());
  assert((await books()).txns.filter(t => /^ou/.test(t.id)), beforeChecks, 'and changes nothing about them in the books');
  await press('Close');

  // ---------- state unemployment tax goes to Payroll Taxes without a question, and by itself at the next import ----------
  await reset(page); await page.evaluate(async () => { const L = window.ledgerDeskApp, S = L.S, bank = S.accounts.find(a => a.name === 'Business Checking').id, u = S.accounts.find(a => a.name === 'Uncategorized Expense').id;
    S.accounts.push({ id: 'ptax2', name: 'Payroll Taxes', type: 'expense', detail: 'other', sys: '' });
    ['2026-02-02', '2026-05-01', '2026-07-24'].forEach((d, i) => S.txns.push({ id: 'ky' + i, date: d, payee: 'KYGOV KYEMPLOYMT', memo: '', amount: -700 - i, accountId: bank, categoryId: u, source: 'qbo' }));
    S.txns.push({ id: 'fee1', date: '2026-02-03', payee: 'RETURN ITEM FEE IRS USATAXPYMT', memo: '', amount: -36, accountId: bank, categoryId: u, source: 'qbo' });
    L.save(); await window.ledgerServer.flushed(); });
  await openFlow(); await screenIs('sure');
  const sureTxt = await db().locator('.db-list').innerText();
  ok(/KYGOV KYEMPLOYMT[\s\S]*Payroll Taxes[\s\S]*Kentucky Office of Unemployment Insurance/.test(sureTxt), 'unemployment tax is on the sure list: ' + sureTxt.replace(/\n+/g, ' | ').slice(0, 300));
  ok(/RETURN ITEM FEE IRS[\s\S]*Bank & Card Fees/.test(sureTxt), 'the bank fee is a bank fee');
  await shot('unemployment'); await db().locator('[data-top]').click();
  const auto1 = await page.evaluate(() => { const L = window.ledgerDeskApp, t = { payee: 'KYGOV KYEMPLOYMT', memo: '', amount: -750, accountId: L.S.accounts.find(a => a.name === 'Business Checking').id, categoryId: '' }; L.autoCategorize(t, L.memorized()); return (L.acc(t.categoryId) || {}).name; });
  ok(auto1 === 'Payroll Taxes', 'a new one goes there by itself: ' + auto1);

  // ---------- a business that looks like a person's name: one button looks it up (the owner's case: no Look up on the card) ----------
  await reset(page); await page.evaluate(async () => { const L = window.ledgerDeskApp, S = L.S, u = S.accounts.find(a => a.name === 'Uncategorized Expense').id;
    S.txns = S.txns.filter(t => t.categoryId !== u && !/^Uncat/.test((L.acc(t.categoryId) || {}).name || ''));
    S.txns.push({ id: 'bz1', date: '2026-02-22', payee: 'WALTER GOLDFINCH', memo: '', amount: -240, accountId: S.accounts.find(a => a.name === 'Business Checking').id, categoryId: u, source: 'qbo' },
      { id: 'bz2', date: '2026-02-23', payee: 'HAROLD PLUMFIELD', memo: '', amount: -90, accountId: 'amex', categoryId: u, source: 'qbo' });
    L.save(); await window.ledgerServer.flushed(); });
  const n0 = mac.searched.length; await openFlow();
  ok(mac.searched.slice(n0).some(q => /HAROLD PLUMFIELD/.test(q)) && !mac.searched.slice(n0).some(q => /WALTER/.test(q)), 'a purchase on a card is looked up, a person-like name from the bank is not: ' + mac.searched.slice(n0).join(' | '));
  await cardFor(/WALTER/); ok(await btn('Look up').count() === 0 && await btn('It’s a business: look it up').count() === 1, 'the card has the button');
  await shot('business-button'); await press('It’s a business: look it up'); await sleep(800); await page.waitForFunction(() => !document.querySelector('#db .spin'), null, { timeout: 20000 });
  ok(mac.searched.slice(n0).some(q => /WALTER GOLDFINCH/.test(q)) && !/what was it\?/.test(await title()), 'pressed: it is searched and no longer asked as a person');
  ok((await books()).notPerson && Object.keys((await books()).notPerson).length === 1, 'and remembered');
  await db().locator('[data-top]').click();

  // ---------- a category saved with a kind that does not exist is repaired when the books open ----------
  await reset(page); await page.evaluate(async () => { const L = window.ledgerDeskApp; L.S.accounts.push({ id: 'broken1', name: 'Payroll Taxes', type: 'propose', detail: 'other', sys: '' }, { id: 'broken2', name: "Owner's Equity", type: 'propose', detail: 'other', sys: '' }, { id: 'broken3', name: 'Furniture & Equipment', type: 'propose', detail: 'other', sys: '' }); L.S.txns.find(t => /IRS/.test(t.payee)).categoryId = 'broken1'; L.save(); await window.ledgerServer.flushed(); });
  await page.reload(); await ready();
  const kinds2 = await page.evaluate(() => Object.fromEntries(window.ledgerDeskApp.S.accounts.filter(a => /^broken/.test(a.id)).map(a => [a.id, a.type])));
  ok(kinds2.broken1 === 'expense' && kinds2.broken3 === 'asset' && kinds2.broken2 === 'equity', 'repaired: ' + JSON.stringify(kinds2));
  await page.evaluate(() => window.ledgerDeskApp.go('reports', { tab: 'pl' })); await sleep(400);
  ok(/Payroll Taxes/.test(await page.locator('#main').innerText()), 'and it is on the profit and loss');

  // ---------- "What was done": what the person answered is on it (the owner's case, Dec 23 2026) ----------
  const emptyRun = { by: { 'pat@example.com': true }, last: { id: 'r0', at: 0, changes: [], filed: [], learned: 384 } };
  // a run that filed nothing, two card payments to answer, and nothing else waiting
  const onlyCard = async () => {
    await reset();
    await page.evaluate(async auto => { const L = window.ledgerDeskApp;
      const two = Object.assign({}, L.S.txns.find(t => t.payee === 'MOBILE PAYMENT - THANK YOU'), { id: 'cp2', date: '2026-10-14', amount: 250 });
      L.S.txns = L.S.txns.filter(t => !/^Uncategorized/.test((L.S.accounts.find(a => a.id === t.categoryId) || {}).name) || t.payee === two.payee).concat(two);
      L.S.auto = auto; L.save(); await window.ledgerServer.flushed(); }, emptyRun);
  };
  const didB = () => db().locator('.db-b', { hasText: 'See what was done' });
  await onlyCard();
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  ok(await page.locator('.db-did').count() === 0, 'nothing done yet: no "See what was done" on the dashboard');
  await openFlow();
  ok(/Which bank account did you pay Amex 1001 from\?/.test(await title()) && /2 payments/.test(await db().innerText()), 'the question about 2 card payments');
  const card0 = await books();
  await press('Business Checking'); await screenIs('done');
  ok(await didB().count() === 1, 'the end screen offers "See what was done"');
  await didB().click(); await screenIs('did');
  let txt = await db().innerText();
  ok(await title() === 'What was done' && /You answered/i.test(txt) && /2 card payments, Amex 1001/.test(txt) && /paid from Business Checking/.test(txt) && /\$750\.00/.test(txt) && !/The AI did by itself|Nothing from the last run|past transactions/i.test(txt), 'it lists what was answered, and no empty AI part: ' + txt.replace(/\n/g, ' '));
  await db().getByRole('button', { name: /Show the transactions/ }).click();
  ok(await db().locator('.db-lines li').count() === 2 && /MOBILE PAYMENT - THANK YOU/.test(await db().locator('.db-lines').innerText()) && /\$500\.00/.test(await db().locator('.db-lines').innerText()), 'the lines open in place: date, the bank\'s words, amount');
  ok((await fits()).length === 0, 'computer: the page fits ' + (await fits()).join('; '));
  await db().getByRole('button', { name: /Hide the transactions/ }).click();
  ok(await db().locator('.db-lines').count() === 0, 'and close again');
  await db().locator('[data-top]').click();
  ok(await page.locator('.db-did').count() >= 1, 'the dashboard button is there now');
  await page.locator('.db-did').first().click(); await screenIs('did');
  ok(/paid from Business Checking/.test(await db().innerText()), 'and opens the same list, also in a later run of this sitting');
  await db().getByRole('button', { name: /Put back your answer/ }).click(); await saved();
  assert(await books(), card0, 'Put back restores the books exactly');
  ok(/Put back\. 2 card payments are waiting/.test(await db().innerText()) && /Nothing is left on this list/.test(await db().innerText()), 'and says so');
  await db().locator('[data-top]').click();
  ok(await page.locator('.db-did').count() === 0, 'with nothing left the button is gone');
  await page.evaluate(() => window.LedgerDoBooks.open(true));
  ok(!(await db().isVisible()), 'and no other way in opens an empty page');

  // "Another Citi card": listed under its new account, and Put back takes the account away again
  await reset(); await page.evaluate(async auto => { const L = window.ledgerDeskApp, bank = L.S.accounts.find(a => a.name === 'Business Checking').id, u = L.S.accounts.find(a => a.name === 'Uncategorized Expense').id;
    L.S.txns = L.S.txns.filter(t => !/^Uncategorized/.test((L.S.accounts.find(a => a.id === t.categoryId) || {}).name));
    for (let i = 0; i < 3; i++) L.S.txns.push({ id: 'ct' + i, date: '2026-10-1' + i, payee: 'CITI CARD ONLINE PAYMENT', memo: '', amount: -100 - i, accountId: bank, categoryId: u, source: 'qbo' });
    L.S.auto = auto; L.save(); await window.ledgerServer.flushed(); }, emptyRun);
  await openFlow(); const citi0 = await books(); await press('Citi card for this business'); await screenIs('done'); await saved();
  await didB().click(); await screenIs('did');
  ok(/3 card payments/.test(await db().innerText()) && /Citi card \(statement not added yet\)/.test(await db().innerText()), 'a new Citi card is listed by name: ' + (await db().innerText()).replace(/\n/g, ' '));
  await db().getByRole('button', { name: /Put back your answer/ }).click(); await saved();
  assert(await books(), citi0, 'and Put back takes it all back, the new card account too');
  await db().locator('[data-top]').click();

  // after a reload "You answered" is empty: no button rather than an empty page
  await onlyCard(); await openFlow(); await press('Business Checking'); await screenIs('done'); await press('Close'); await saved();
  await page.reload(); await ready(); await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  ok(await page.locator('.db-did').count() === 0, 'after a reload, with nothing filed by itself: no button');

  // skipping is not "done"
  await reset(page, { auto: emptyRun }); await openFlow(); await cardFor(/Which bank account/); await press('Skip');
  for (let i = 0; i < 30 && await btn('Skip').count(); i++) await press('Skip');
  if (await btn('Leave the checks for now').count()) await press('Leave the checks for now');
  await screenIs('done');
  ok(await didB().count() === 0, 'everything skipped: no "See what was done"');
  await press('Close');

  // accept all, a new category, sales money and left out: each listed once, newest first, each can be put back
  await reset(); await openFlow(); await screenIs('sure');
  const seed0 = await books();
  await press('Accept all'); await saved();
  const accepted = await books();
  await cardFor(/Money came in/); await press('Yes, record it as income'); if (/What kind of sales/.test(await title())) await db().locator('.db-grid .db-b').first().click();
  await cardFor(/BLUE HERON/); await press('Yes, make it');
  await cardFor(/Money moved:/); await press('It was something else'); await press('Leave it out'); await saved();
  for (let i = 0; i < 30 && await btn('Skip').count(); i++) await press('Skip');
  if (await btn('Leave the checks for now').count()) await press('Leave the checks for now');
  await screenIs('done'); await didB().click(); await screenIs('did');
  const heads = await db().locator('.db-row b').allInnerTexts();
  txt = await db().innerText();
  ok(/TRANSFER/.test(heads[0]) && /BLUE HERON/.test(heads[1]) && /DEPOSIT/.test(heads[2]) && new Set(heads).size === heads.length && heads.length === 6, 'one row each, newest first: ' + heads.join(' | '));
  ok(/Left out \(not counted\)/.test(txt) && /Income, /.test(txt) && /Legal & Accounting \(new category\)/.test(txt), 'where each went is said');
  for (const p of ['TRANSFER', 'DEPOSIT', 'BLUE HERON']) await db().getByRole('button', { name: new RegExp('Put back your answer for .*' + p) }).click();
  await saved();
  assert(await books(), accepted, 'left out, sales and the new category are put back exactly');
  await db().getByRole('button', { name: /Put back your answer for SHELL OIL/ }).click(); await saved();
  let now = await books();
  ok(cat(now, 'SHELL OIL 57441').every(c => /Uncategorized/.test(c)) && cat(now, 'ZQX SERVICES LLC').every(c => c === 'Utilities'), 'one payee of "Accept all" is put back alone');
  for (const p of ['COMCAST', 'ZQX']) await db().getByRole('button', { name: new RegExp('Put back your answer for ' + p) }).click();
  await saved();
  now = await books();
  assert(now.txns, seed0.txns, 'and all of them: every line is as before');
  await db().locator('[data-top]').click();

  // ---------- view-only ----------
  await reset();
  await page.evaluate(() => { const sv = window.ledgerServer, was = sv.current; sv.current = () => Object.assign({}, was(), { role: 'view' }); window.ledgerDeskApp.go('dashboard'); });
  await sleep(2500);
  ok(await page.locator('.db-open').count() === 0 && await pop.count() === 0, 'view-only: no button and no question');
  await context.close();

  // ---------- phone, iPad and inside the app ----------
  const touch = { hasTouch: true, deviceScaleFactor: 2 };
  for (const [name, w, hgt, q, phone] of [['phone 390', 390, 844, '', true], ['phone in the app', 390, 844, '?inapp=1', true], ['iPad upright', 820, 1180, '', false], ['iPad sideways', 1180, 820, '', false], ['iPad in the app', 820, 1180, '?inapp=1', false]]) {
    context = await device(Object.assign({ viewport: { width: w, height: hgt }, isMobile: phone }, touch)); page = watch(await context.newPage());
    await signIn(page, q); await reset();
    if (q) ok(await page.evaluate(() => document.documentElement.classList.contains('inapp')), name + ': the page knows it is in the app');
    await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
    await page.locator('.db-open').first().tap();
    await notWorking();
    await screenIs('sure');
    let bad = await fits(); ok(!bad.length, name + ': sure screen fits ' + bad.join('; '));
    await btn('Accept all').tap(); await screenIs('card');
    bad = await fits(); ok(!bad.length, name + ': card fits ' + bad.join('; '));
    if (name === 'phone 390') await shot('phone-card');
    if (name === 'iPad upright') await shot('ipad');
    for (let i = 0; i < 4 && !await btn('Decline').count(); i++) await btn('Skip').tap();
    await btn('Decline').tap(); bad = await fits(); ok(!bad.length, name + ': decline screen fits ' + bad.join('; '));
    await btn('More…').tap(); bad = await fits(); ok(!bad.length, name + ': all categories fit ' + bad.join('; '));
    await db().locator('.db-grid .db-b').first().tap(); await saved();
    for (let i = 0; i < 20 && await db().getAttribute('data-screen') === 'card'; i++) await btn(await btn('Skip').count() ? 'Skip' : 'Leave the checks for now').tap();
    await screenIs('done'); bad = await fits(); ok(!bad.length, name + ': the end fits ' + bad.join('; '));
    await btn('Undo everything from this run').tap(); await saved();
    await btn('Close').tap();
    if (q) ok(await page.evaluate(() => document.documentElement.classList.contains('inapp')), name + ': still in-app at the end');
    await context.close();
  }
  ok(typed.length === 0, 'there was never anything to type in: ' + typed.slice(0, 3).join(' | '));
  ok(errors.length === 0, 'no errors on the page: ' + errors.join(' | '));
} catch (e) { console.log('FAIL ' + e.stack); fails++; if (OUT && page) await page.screenshot({ path: path.join(OUT, 'failed.png') }).catch(() => {}); }
await browser.close(); if (mac) mac.close(); AI.ws.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);

// the whole of the books, key order aside
function assert(a, b, m) {
  const flat = v => (Array.isArray(v) ? v.map(flat) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, flat(v[k])])) : v);
  const x = flat(a), y = flat(b), same = JSON.stringify(x) === JSON.stringify(y);
  ok(same, m);
  if (!same) new Set(Object.keys(x).concat(Object.keys(y))).forEach(k => { if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) console.log('  differs: ' + k + ' ' + String(JSON.stringify(x[k])).slice(0, 900) + '\n  was: ' + String(JSON.stringify(y[k])).slice(0, 900)); });
}
async function startFlow() { await page.evaluate(() => window.ledgerDeskApp.go('dashboard')); await page.locator('.db-open').first().click(); }
async function openFlowNoWait() { await page.evaluate(() => window.ledgerDeskApp.go('dashboard')); await page.locator('.db-open').first().click(); }
