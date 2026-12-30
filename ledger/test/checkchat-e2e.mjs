// Ledger Desk browser test: going through the checks in the AI chat (ledger/app/checkchat.js). Starts the real website Worker in Node, signs in,
// a pretend AI computer reads the pictures and the words. Everything is made up. Run (from the repo folder):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/checkchat-e2e.mjs [screenshot-folder]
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
// every change to the flow's own screens is looked at: there must never be anything to type in
// (one box exists only after the person presses "Answer in my own words")
const GUARD = () => {
  document.addEventListener('click', e => { if (e.target.closest && /Answer in my own words/.test((e.target.closest('button') || {}).textContent || '')) window.__asked = true; }, true);
  const look = () => document.querySelectorAll('#db, #dbPop, #autoBar, dialog.aic').forEach(box => {
    const bad = box.querySelector(window.__asked ? 'input, select, [contenteditable]:not([contenteditable="false"])' : 'input, textarea, select, [contenteditable]:not([contenteditable="false"])');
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


  const reader = page;
  const chat = () => page.locator('#chat'), card = () => page.locator('#bkCard'), box = () => page.locator('#askQ');
  const type = async words => { await box().fill(words); await box().press('Enter'); await sleep(150); await idle(); };
  const idle = () => page.waitForFunction(() => { const S = window.ledgerDeskApp.viewState.ai; return !S.bk.busy && !S.asking; }, null, { timeout: 40000 });
  const cardSays = async re => { await page.waitForFunction(s => new RegExp(s[0], s[1]).test((document.querySelector('#bkCard') || {}).innerText || ''), [re.source, re.flags], { timeout: 15000 }).catch(() => {}); const t = await card().innerText().catch(() => '(no card)'); return re.test(t) || (console.log('   card says: ' + t.replace(/\n+/g, ' / ')), false); };
  const last = async () => (await chat().innerText()).split('\n').filter(Boolean);
  const line = async id => page.evaluate(id => { const L = window.ledgerDeskApp, t = L.S.txns.find(x => x.id === id); return Object.assign({ cat: (L.S.accounts.find(a => a.id === t.categoryId) || {}).name }, JSON.parse(JSON.stringify(t))); }, id);
  const openChat = async () => { await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'chat'; L.go('ai'); }); await box().waitFor(); };
  const add = () => page.evaluate(async () => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id, bank = id('Business Checking'), u = id('Uncategorized Expense');
    const t = (id_, n, amount, memo) => L.S.txns.push({ id: id_, date: '2026-12-1' + (n % 10), payee: 'On-Us Check', memo: memo || 'On-Us Check CK # ' + n, amount, accountId: bank, categoryId: u, source: 'qbo' });
    t('c1', 2001, -480); t('c2', 2002, -215); t('c3', 2003, -90); t('c4', 2004, -1300); t('c5', 2005, -60);
    L.save(); await window.ledgerServer.flushed(); });
  const books0 = async () => { const S = await books(); return { bal: JSON.stringify(bal(S)), n: S.txns.length }; };

  // pictures of checks, and a bank PDF that shows them with the bank's captions
  const jpeg = (n, who, amt) => page.evaluate(([n, who, amt]) => { const c = document.createElement('canvas'); c.width = 900; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#eef4ee'; g.fillRect(0, 0, 900, 400); g.strokeRect(10, 10, 880, 380); g.fillStyle = '#123'; g.font = '30px sans-serif'; g.fillText('SAMPLE INN LLC   -   SAMPLE, NOT REAL', 40, 60); g.fillText(n, 780, 60); g.fillText('Pay to  ' + who, 40, 170); g.fillText('$' + amt, 720, 170); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }, [n, who, amt]).then(b => Buffer.from(b, 'base64'));
  const pdf = list => { const out = []; let len = 0; const off = [], put = b => { b = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); out.push(b); len += b.length; }, obj = (i, f) => { off[i] = len; put(i + ' 0 obj\n'); f(); put('\nendobj\n'); };
    put('%PDF-1.4\n'); obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>')); obj(2, () => put('<</Type/Pages/Kids[3 0 R]/Count 1>>'));
    obj(3, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>/XObject<<${list.map((x, i) => `/I${i} ${6 + i} 0 R`).join('')}>>>>>>`));
    const c = list.map((x, i) => { const X = 40 + (i % 2) * 280, Y = 600 - Math.floor(i / 2) * 200; return `q 250 0 0 111 ${X} ${Y} cm /I${i} Do Q BT /F 9 Tf ${X} ${Y - 14} Td (Check ${x.n}  ${x.d}  $${x.a}) Tj ET`; }).join('\n');
    obj(4, () => put(`<</Length ${c.length}>>stream\n${c}\nendstream`)); obj(5, () => put('<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'));
    list.forEach((x, i) => obj(6 + i, () => { put(`<</Type/XObject/Subtype/Image/Width 900/Height 400/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${x.jpg.length}>>stream\n`); put(x.jpg); put('\nendstream'); }));
    const at = len; put(`xref\n0 ${off.length}\n0000000000 65535 f \n` + off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer<</Size ${off.length}/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`); return Buffer.concat(out); };

  await page.evaluate(async () => { await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: true }); });

  // ---------- asked for in words, with no picture ----------
  await reset(page, null); await add(); await openChat();
  ok(/Upload statements for the 6 checks/.test(await page.locator('.ac-chips').innerText()), 'a chip offers to upload statements for the 6 checks');
  const start0 = await books0();
  await type('go through the checks');
  // no pictures: one upload card (checkpics-e2e.mjs). This person knows the checks and asks to be asked without pictures
  const blind = async () => { await card().locator('button', { hasText: 'I know them: ask me without pictures' }).click(); await idle(); };
  await blind();
  ok(await cardSays(/Check #2004 for \$1,300\.00.*Who was it paid to, and what was it for/s), 'the biggest check comes first, asked who and what for');
  ok(/I don’t have a picture/.test(await card().innerText()) && await card().locator('select, input').count() === 0, 'it says there is no picture, and has no list or box to fill in');
  ok(/5 more checks after this/.test(await card().innerText()), 'and how many are left');
  await type('paid to mike johnson, he fixed the AC in room 12');
  ok(await cardSays(/Got it\. Check #2004 for \$1,300\.00.*paid to Mike Johnson.*goes under Repairs & Maintenance\. Right\?/s), 'the words become a name and a category, to confirm');
  ok((await line('c4')).cat === 'Uncategorized Expense', 'nothing is filed before Yes');
  const asked = AI.sent[AI.sent.length - 1]; ok(asked.txns.length === 1 && /owner says: he fixed the AC in room 12/.test(asked.txns[0].memo) && asked.txns[0].payee === 'Mike Johnson', 'the AI was given that one check and the words');
  await type('yes');
  let t = await line('c4'); ok(t.cat === 'Repairs & Maintenance' && t.payee === 'Mike Johnson' && t.origPayee === 'On-Us Check' && t.checkNum === '2004' && /he fixed the AC/.test(t.memo), 'typed yes files it, with the name and the words: ' + JSON.stringify([t.cat, t.payee, t.memo]));
  ok(await cardSays(/#2001 for \$480\.00/), 'the next check comes up by itself');

  // ---------- a category by its name, no, skip ----------
  const calls = AI.sent.length;
  await type('utilities'); ok(await cardSays(/goes under Utilities\. Right/) && AI.sent.length === calls, 'the name of a category is understood without the AI');
  await type('no'); ok(await cardSays(/what was it for/i) && (await line('c1')).cat === 'Uncategorized Expense', 'no: asked again, nothing filed');
  await type('towels for the rooms'); ok(await cardSays(/goes under Office Supplies/), 'other words, another answer');
  await type('no, it was the man who fixed the AC'); ok(await cardSays(/goes under Repairs & Maintenance/), 'a correction in the same breath');
  await type('skip'); ok(await cardSays(/#1042/) && (await line('c1')).cat === 'Uncategorized Expense', 'skip goes on and files nothing');
  await type('blah blah'); ok(/couldn’t tell where that goes/.test((await last()).join(' ')) && await cardSays(/#1042/), 'words it cannot place: it says so and keeps the question');
  await type('a sofa for the lobby'); ok(await cardSays(/Furniture & Equipment \(a new category\)/), 'a category the books do not have is named as new');
  await card().locator('button', { hasText: 'Yes' }).click(); await idle();
  ok((await books()).accounts.some(a => a.name === 'Furniture & Equipment' && a.type === 'asset'), 'and made on Yes');
  await type('undo'); let S = await books(); ok(!S.accounts.some(a => a.name === 'Furniture & Equipment') && await cardSays(/#1042/), 'undo takes back the check and the category it made, and asks again');
  await type('skip all'); ok(/for later/.test((await last()).join(' ')) && !/Check #/.test(await card().innerText().catch(() => '')), 'skip all ends the checks, and the next kind of question follows');
  let end = await books0(); ok(end.bal === start0.bal && end.n === start0.n, 'bank balances and the number of lines did not change');

  // ---------- questions still work while a check is open ----------
  await type('go through my checks'); await type('show me the checks'); await sleep(400); ok(await page.locator('#chat .cl-t').count() > 0 && (await line('c1')).cat === 'Uncategorized Expense', 'a question is still a question, not an answer');

  // ---------- the bank's PDF with check pictures ----------
  await reset(page, null); await add(); await openChat();
  CHECKS.next = [{ payee: 'Mike Johnson', amount: 480, checkNumber: '2001' }, { payee: 'Lena Sample', amount: 215, checkNumber: '2002', memo: 'towels' }];
  const file = pdf([{ n: 2001, d: '12/11/2026', a: '480.00', jpg: await jpeg('2001', 'Mike Johnson', '480.00') }, { n: 2002, d: '12/12/2026', a: '215.00', jpg: await jpeg('2002', 'Lena Sample', '215.00') }]);
  await page.locator('#bkIn').setInputFiles({ name: 'statement.pdf', mimeType: 'application/pdf', buffer: file }); await sleep(500); await idle();
  ok(/I found 2 checks you wrote/.test((await last()).join(' ')), 'the PDF: 2 checks found'); 
  ok(await cardSays(/#2001 for \$480\.00.*paid to Mike Johnson/s) && await card().locator('.bk-pic img').count() === 1, 'the picture of the first check comes up with the name');
  ok(await cardSays(/What was it for\? Just type it/), 'a weak guess of the AI is not shown, it just asks');
  await sleep(500); await shot('1-question');
  await type('he fixed the AC in room 12'); ok(await cardSays(/paid to Mike Johnson, goes under Repairs & Maintenance/), 'one sentence is enough'); await shot('2-answer');
  await type('yes'); ok((await line('c1')).cat === 'Repairs & Maintenance' && await cardSays(/#2002.*Lena Sample.*towels/s), 'filed, and the second one follows');
  await page.evaluate(() => window.ledgerDeskApp.viewState.ai.keepingChecks()); await saved();
  ok((await line('c1')).att && (await line('c2')).att, 'both pictures are kept with their lines');
  await page.reload(); await ready(); await openChat(); await type('go through the checks');
  ok(await cardSays(/#2002.*Lena Sample/s), 'after a reload the check with a picture is asked first, name and all');
  await page.waitForSelector('#bkCard .bk-pic img', { timeout: 10000 }).catch(() => {}); ok(await card().locator('.bk-pic img').count() === 1, 'and its picture opens again');
  await card().locator('.bk-pic img').click(); ok(await page.locator('#ckZ').count() === 1, 'pressing the picture makes it big'); await page.locator('#ckZ').click();

  // ---------- the same name again ----------
  await page.evaluate(() => { const L = window.ledgerDeskApp, t = L.S.txns.find(x => x.id === 'c3'); t.checkRead = { payee: 'Mike Johnson', memo: '' }; });
  await type('go through the checks');   // c3 has a name read from its check now: it is asked one by one
  await type('skip'); for (let i = 0; i < 5 && !/#2003/.test(await card().innerText()); i++) await type('skip');
  ok(await cardSays(/My guess is Repairs & Maintenance.*You put Mike Johnson there before/s), 'the next check to the same person is suggested from the last answer');

  // ---------- a photo of one check ----------
  CHECKS.next = [{ payee: 'Garcia Roofing', amount: 60, checkNumber: '2005' }];
  await page.locator('#bkIn').setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: await jpeg('2005', 'Garcia Roofing', '60.00') }); await sleep(300); await idle();
  ok(await cardSays(/#2005 for \$60\.00.*Garcia Roofing/s) && await card().locator('.bk-pic img').count() === 1, 'a photo of a check finds its line and is asked right away');
  CHECKS.next = [{ payee: 'Nobody', amount: 7777, checkNumber: '9999' }]; const had = await books();
  await page.locator('#bkIn').setInputFiles({ name: 'other.jpg', mimeType: 'image/jpeg', buffer: await jpeg('9999', 'Nobody', '7,777.00') }); await sleep(300); await idle();
  ok(/other\.jpg: this is check #9999 for \$7,777\.00, and I don’t see it in your books/.test((await last()).join(' ')) && (await books()).txns.length === had.txns.length, 'a check that is not in the books is said, not guessed');

  // ---------- AI off, and view only ----------
  await stopAI(); await page.evaluate(() => window.ledgerDeskApp.viewState.ai.h.status()); await sleep(300);
  await type('roof work on the north side'); ok(/type the name of a category/.test((await last()).join(' ')), 'AI off: said in plain words'); ok(await box().inputValue() === 'roof work on the north side', 'and the words stay in the box');
  await type('utilities'); ok(await cardSays(/goes under Utilities/), 'and a category name still works'); await startAI();

  // ---------- phone ----------
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(300);
  await type('no'); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'phone: nothing hangs over the edge'); await shot('3-phone');
  ok(await page.evaluate(() => Array.from(document.querySelectorAll('#bkCard button')).every(b => b.getBoundingClientRect().height >= 36)), 'phone: buttons are big enough to tap');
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
