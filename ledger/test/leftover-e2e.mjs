// Ledger Desk browser test: "is everything done?" counted from the books (ledger/app/leftchat.js). Starts the real website Worker in Node, signs in,
// a pretend AI computer reads the pictures and the words. Everything is made up. Run (from the repo folder):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/leftover-e2e.mjs [picture-folder]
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
const sleep = ms => new Promise(r => setTimeout(r, ms));

const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Test Innkeeper', admin: true, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(u, await V.authFor(u.username, PW)); ledger.setRec(u, await V.recAuthFor(u.username, nv.recovery)); ledger.saveUser(u); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = ledger.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); ledger.setCfg(C); }

// the pretend AI computer
const AI = { jobs: [], hold: false, held: [], ws: null, pics: [], sent: [] };
const SAID = [[/fixed the AC/, 'Repairs & Maintenance'], [/towels/, 'Office Supplies'], [/sofa/, 'Furniture & Equipment']];
const CHECKS = {};   // what the pretend AI reads on a picture, by turn
const ANSWER = { 'ZQX SERVICES LLC': ['Utilities', 'high', 'Monthly service bill'], 'QUARTZ RIDGE SUPPLY': null };
const startAI = async () => {
  const ws = AI.ws = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
  await new Promise(r => ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true } })); setTimeout(r, 200); }));
  ws.on('message', async raw => {
    const m = JSON.parse(raw); if (m.t !== 'job') return; AI.jobs.push(m.path);
    if (AI.hold) await new Promise(r => AI.held.push(r));
    const body = m.body || m.data || {};
    if (m.path === '/api/ai/check') { AI.pics.push(1); return ws.send(JSON.stringify({ t: 'done', id: m.id, result: Object.assign({ payee: '', amount: 0, date: '', checkNumber: '', memo: '', payer: '' }, CHECKS.next.shift()) })); }
    if (m.path === '/api/ai/categorize') AI.sent.push(body);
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
async function device(opts) { return browser.newContext(Object.assign({ colorScheme: 'dark', viewport: { width: 1280, height: 860 } }, opts)); }
let context, page, SEED;
const watch = p => { p.on('pageerror', e => errors.push(e.message)); return p; };
const ready = (p = page) => p.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI && window.ledgerDesk && window.ledgerDesk.ready && window.ledgerDeskApp.viewState.ai.doBooksButton, null, { timeout: 30000 });
async function signIn(p, q = '') {
  await p.goto(h.url + '/books/login?next=/books/');
  await p.locator('#user').fill('pat@example.com'); await p.locator('#pw').fill(PW); await p.locator('#go').click();
  await ready(p);
  if (q) { await p.goto(h.url + '/books/' + q); await ready(p); }
}
const books = (p = page) => p.evaluate(() => JSON.parse(JSON.stringify(window.ledgerDeskApp.S)));
// puts the made-up books back as they were and opens the page afresh
async function reset(p = page) {
  await p.evaluate(async seed => {
    const L = window.ledgerDeskApp;
    Object.keys(L.S).forEach(k => delete L.S[k]); Object.assign(L.S, JSON.parse(seed));
    L.save(); await window.ledgerServer.flushed(); localStorage.clear();
  }, SEED);
  await p.reload(); await ready(p);
}
try {
  context = await device(); page = watch(await context.newPage());
  await signIn(page);

  const box = () => page.locator('#askQ');
  const idle = () => page.waitForFunction(() => { const S = window.ledgerDeskApp.viewState.ai; return !S.bk.busy && !S.asking; }, null, { timeout: 40000 });
  const type = async words => { await box().fill(words); await box().press('Enter'); await sleep(200); await idle(); };
  const openChat = async () => { await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'chat'; L.go('ai'); }); await box().waitFor(); };
  const answer = () => page.locator('#chat .lf').last();
  const answers = () => page.locator('#chat .lf').count();
  const text = async () => (await answer().innerText()).replace(/\n+/g, ' / ');
  const buttons = () => answer().locator('button').allInnerTexts();
  const press = async name => { await answer().locator('button', { hasText: name }).first().click(); await sleep(300); await idle(); };
  const now = () => books().then(S => JSON.stringify([S.txns, S.accounts]));
  const pic = async name => { if (!OUT) return; await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await sleep(350); await page.screenshot({ path: path.join(OUT, name + '.png') }); };
  await page.evaluate(async () => { await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: true }); });

  // made-up books: every line has a category; the statements stop about three months ago; 487 deposits; 9 loan payments not split
  await page.evaluate(() => {
    const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id;
    S.company = 'Sample Inn LLC';
    S.accounts.push({ id: 'amex', name: 'Amex 1001', type: 'liability', detail: 'credit', sys: '' });
    S.accounts.push({ id: 'loan', name: 'Sample Loan (interest not split yet)', type: 'liability', detail: 'loan', sys: '' });
    S.aiLog = []; S.tax = { form: '', map: {}, state: 'IN' }; S.auto = { by: { 'pat@example.com': false } };
  });
  // kind: what the books hold
  async function make(kind) {
    await reset(page, null);
    await page.evaluate(async kind => {
      const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id, bank = id('Business Checking'), dep = L.sysAcc('deposits').id, unc = L.sysAcc('uncatOut').id;
      const d = new Date(), day = n => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - n)).toISOString().slice(0, 10);
      let n = 0; const t = (date, payee, amount, o = {}) => S.txns.push(Object.assign({ id: 'x' + (n++), date, payee, amount, accountId: bank, categoryId: id('Utilities'), source: 'qbo' }, o));
      if (kind === 'his') {
        for (let i = 0; i < 487; i++) t(day(85 + (i % 300)), 'MOBILE DEPOSIT ' + i, 100 + (i % 7) * 10, { categoryId: dep });
        for (let i = 0; i < 9; i++) t(day(90 + i * 30), 'SAMPLE LOAN PAYMENT', -1500, { categoryId: 'loan' });
        t(day(82), 'CITY WATER DEPT', -85);
        t(day(95), 'QUARTZ RIDGE SUPPLY', -40, { accountId: 'amex' });
      }
      if (kind === 'done') { t(day(1), 'CITY WATER DEPT', -85); t(day(2), 'QUARTZ RIDGE SUPPLY', -40, { accountId: 'amex' }); }
      if (kind === 'wait') { t(day(1), 'CITY WATER DEPT', -85); t(day(3), 'SAMPLE LOAN PAYMENT', -1500, { categoryId: 'loan' }); }
      if (kind === 'many') {
        for (let i = 0; i < 2; i++) t(day(3 + i), 'On-Us Check', -(200 + i), { memo: 'On-Us Check CK # ' + (2001 + i), categoryId: unc });
        for (let i = 0; i < 3; i++) t(day(5 + i * 9), 'SHELL OIL 57441', -(40 + i), { categoryId: unc });
        t(day(6), 'MOBILE PAYMENT - THANK YOU', 500, { accountId: 'amex', categoryId: L.sysAcc('uncatIn').id });
        t(day(8), 'NORTHSTAR <b>FURNISHINGS</b>', -340); t(day(7), 'NORTHSTAR <b>FURNISHINGS</b>', -340);
        t(day(1), 'MOBILE DEPOSIT', 812, { categoryId: dep });
        S.accounts.push({ id: 'old', name: 'Old <img src=x onerror=window.__bad=1> Bank', type: 'asset', detail: 'bank', sys: '' }); t(day(120), 'OLD FEE', -5, { accountId: 'old' });
      }
      if (kind === 'month') {
        t('2026-09-05', 'CITY WATER DEPT', -85); t('2026-09-30', 'CITY WATER DEPT', -86);
        t('2026-10-05', 'SHELL OIL 57441', -41, { categoryId: unc }); t('2026-10-29', 'CITY WATER DEPT', -87);
        t('2026-10-12', 'OWNER PAID CARD PAYMENT - THANK YOU', 100, { accountId: 'amex', categoryId: (S.accounts.find(a => a.type === 'equity' && !a.sys) || {}).id }); t('2026-10-30', 'QUARTZ RIDGE SUPPLY', -40, { accountId: 'amex' });
      }
      L.save(); await window.ledgerServer.flushed();
    }, kind);
    await openChat();
  }
  SEED = await page.evaluate(() => JSON.stringify(window.ledgerDeskApp.S));

  // ---------- his two questions ----------
  await make('his');
  let before = await now(); const jobs = AI.jobs.length;
  await type('is everything done for this company'); const first = await text();
  ok(/^Not yet\. 3 things are left for Sample Inn LLC:/.test(first), 'first question: ' + first);
  ok(/Newer statements for Business Checking/.test(first) && /Newer statements for Amex 1001/.test(first), 'both old statements are named');
  ok(/of bank deposits not recorded as income \/ 487 deposits,/.test(first), '487 deposits');
  ok(/Can wait.*Interest to split on 9 loan payments \(\$13,500\.00\)/i.test(first), '9 loan payments can wait');
  ok((await buttons()).join('|') === 'Add statements|Show them|Record as income', 'buttons: ' + (await buttons()).join('|'));
  await type('what is still needs to be done'); const second = await text();
  ok(await answers() === 2 && second === first, 'second question, the same answer');
  ok(AI.jobs.length === jobs, 'the AI was not asked');
  ok(await now() === before, 'nothing in the books changed');
  await page.evaluate(() => { const c = document.querySelector('#chat'); c.scrollTop = 0; });
  await page.setViewportSize({ width: 1280, height: 1150 }); await sleep(300); await page.evaluate(() => { const c = document.querySelector('#chat'); c.scrollTop = 0; }); await pic('left-1-chat');
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(300);
  await type('whats left to do'); await page.setViewportSize({ width: 390, height: 920 }); await sleep(200);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && Array.from(document.querySelectorAll('.lf')).every(e => e.scrollWidth <= e.clientWidth + 1)), 'phone: nothing hangs over the edge');
  ok(await page.evaluate(() => Array.from(document.querySelectorAll('.lf button')).every(b => b.getBoundingClientRect().height >= 36)), 'phone: buttons are big enough to tap');
  await pic('left-2-phone');
  await page.setViewportSize({ width: 1280, height: 860 }); await sleep(300);

  // ---------- show me those ----------
  await type('show me the deposits');
  let sum = await page.locator('#chat .cl-sum').last().innerText(); ok(/487 transactions/.test(sum), '"show me the deposits": ' + sum.replace(/\n/g, ' '));
  await type('is everything done?'); await type('show me those');
  sum = await page.locator('#chat .cl-sum').last().innerText(); ok(/487 transactions/.test(sum), '"show me those": ' + sum.replace(/\n/g, ' '));
  await type('is everything done?'); await press('Show them');
  ok(await page.evaluate(() => { const L = window.ledgerDeskApp; return L.view === 'register' && L.viewState.register.acct === L.sysAcc('deposits').id; }), 'Show them opens the deposits');
  await openChat(); const chooser = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null); await press('Add statements'); ok(!!(await chooser), 'Add statements opens the file window');

  // ---------- part of the deposits recorded as income ----------
  await page.evaluate(() => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id; L.S.txns.push({ id: 'inc', date: '2026-09-30', payee: 'Room income', amount: 1000, accountId: L.sysAcc('deposits').id, categoryId: L.S.accounts.find(a => a.type === 'income').id, source: 'income' }); });
  const bal = await page.evaluate(() => { const L = window.ledgerDeskApp; return L.money(L.C.natural(L.sysAcc('deposits'), L.C.debits(L.live())[L.sysAcc('deposits').id])); });
  await openChat(); await type('is everything done?'); ok((await text()).includes(bal + ' of bank deposits') && /Part of what 487 deposits/.test(await text()), 'income recorded from deposits lowers the money: ' + bal);

  // ---------- everything done, and only things that can wait ----------
  await make('done'); await type('is everything done for this company'); await type('what is still needs to be done');
  const all = await page.locator('#chat .lf').allInnerTexts();
  ok(all.length === 2 && all[0] === all[1] && /^Yes, everything is done for Sample Inn LLC, through \d\d\/\d\d\/\d{4}\.$/.test(all[0].trim()), 'all done: ' + all[0]);
  ok((await buttons()).length === 0, 'and no buttons');
  await make('wait'); await type('are we done');
  ok(/^Yes, except one thing that can wait\./.test(await text()) && /1 loan payment \(\$1,500\.00\)/.test(await text()), 'only the interest: ' + await text());

  // ---------- every kind of thing, and the buttons ----------
  await make('many'); await type('what is left');
  let t = await text(); ok(/^Not yet\. 6 things are left/.test(t) && /3 transactions without a category/.test(t) && /1 credit card payment to match/.test(t) && /2 checks without a category/.test(t) && /Newer statements for Old <img/.test(t) && /\$812\.00 of bank deposits/.test(t) && /1 possible double charge/.test(t), 'many: ' + t);
  ok(!(await page.evaluate(() => window.__bad)) && await answer().locator('img').count() === 0, 'a name with code in it is only shown');
  ok((await buttons()).join('|') === 'Sort them|Match them|Go through the checks|Add statements|Show them|Record as income|Look at them', 'buttons: ' + (await buttons()).join('|'));
  before = await now();
  await press('Look at them'); ok(await page.evaluate(() => window.ledgerDeskApp.viewState.ai.tab) === 'problems' && /Possible double charge/.test(await page.locator('#main').innerText()), 'Look at them: the Problems tab');
  ok(await now() === before, 'looking changes nothing');
  await openChat(); await type('what is left'); await press('Go through the checks');
  await page.locator('#bkCard button', { hasText: 'I know them: ask me without pictures' }).click();   // the upload card comes first (checkpics-e2e.mjs)
  const card = () => page.locator('#bkCard').innerText().catch(() => '(no card)');
  ok(/Check #200\d/.test(await card()), 'Go through the checks: a check is asked');
  // ---------- with a question open ----------
  const asked = await card(); const sent = AI.jobs.length;
  await type('is everything done for this company'); ok(/^Not yet\./.test(await text()) && await card() === asked && AI.jobs.length === sent, 'asked while a check question is open: answered, and the question stays');
  await type('what still needs to be done'); ok(await card() === asked, 'twice');
  await press('Sort them'); for (let i = 0; i < 40 && !(await page.locator('#bkCard').count()); i++) await sleep(250);
  ok((await page.evaluate(() => { const B = window.ledgerDeskApp.viewState.ai.bk; return B.q.concat(B.cur || []).filter(x => x.type === 'check').length; })) === 2, 'Sort them while a check is open: both checks are still to be asked');

  // ---------- a month ----------
  await make('month'); await type('is October done?'); t = await text();
  ok(/^Not yet\. 1 thing is left for Sample Inn LLC in October 2026:/.test(t) && /1 transaction still needs/.test(t), 'October: ' + t);
  await press('Show them'); ok(await page.evaluate(() => { const r = window.ledgerDeskApp.viewState.register; return r.uncat && r.from === '2026-10-01' && r.to === '2026-10-31'; }), 'the button opens October');
  await openChat(); await type('is september done'); ok(/^Yes, everything is done for Sample Inn LLC in September 2026\./.test(await text()), 'September: ' + await text());
  await type('is march 2025 done'); ok(/nothing in the books of Sample Inn LLC for March 2025/.test(await text()), 'a month with nothing: ' + await text());

  // ---------- other words stay with the AI ----------
  let n = await answers(); await type('how much is left on the loan'); ok(await answers() === n, 'a question about something else is not taken');

  // ---------- AI off, and view only ----------
  await make('many'); await stopAI(); await page.evaluate(() => window.ledgerDeskApp.viewState.ai.h.status()); await sleep(300);
  await type('is everything done?'); ok(/^Not yet\. 6 things/.test(await text()), 'AI computer off: answered all the same');
  ok((await buttons()).slice(0, 2).join('|') === 'Show them|Show them', 'and what needs the AI is shown instead: ' + (await buttons()).join('|'));
  await press('Show them'); ok(await page.evaluate(() => window.ledgerDeskApp.view === 'register' && window.ledgerDeskApp.viewState.register.only.ids.size === 3), 'the 3 lines');
  await page.evaluate(async () => { await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: false }); });
  await page.reload(); await ready(); await openChat(); await type('is everything done?'); ok(/^Not yet\. 6 things/.test(await text()), 'no permission for AI: answered all the same');
  await page.evaluate(() => { const SV = window.ledgerServer, c = SV.current; SV.current = () => Object.assign({}, c(), { role: 'view' }); });
  before = await now(); await type('what is left to do'); ok(/^Not yet\. 6 things/.test(await text()) && (await buttons()).length === 0, 'view only: the list, without buttons');
  ok(await now() === before, 'nothing changed');
  ok(errors.length === 0, 'no errors on the page: ' + errors.join(' | '));
} catch (e) { console.log('FAIL ' + e.stack); fails++; if (OUT && page) await page.screenshot({ path: path.join(OUT, 'failed.png') }).catch(() => {}); }
await browser.close(); AI.ws.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
