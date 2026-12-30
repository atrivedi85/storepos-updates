// Ledger Desk browser test: checks without a picture are one card ("N checks need a picture"), in Do my books and in the AI chat
// (ledger/app/checkpics.js). The statements uploaded there are read for their check pictures only: nothing is imported. Starts the
// real website Worker in Node, a pretend AI computer "reads" the pictures. Every name and amount is made up. Run (from the repo folder):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/checkpics-e2e.mjs [screenshot-folder]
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
const SAID = [[/linen|sheets/, 'Office Supplies'], [/fixed the AC/, 'Repairs & Maintenance'], [/towels/, 'Office Supplies'], [/sofa/, 'Furniture & Equipment']];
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
const shot = async (name, p = page) => { if (!OUT) return; await p.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await p.waitForTimeout(350); await p.screenshot({ path: path.join(OUT, name + '.png') }); };


// ---------- made-up checks and statements ----------
const draw = (list, w, h, paper = '#e9f2ea') => page.evaluate(([list, w, h, paper]) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  list.forEach(([x, y, n, who, amt, memo]) => {
    g.save(); g.translate(x, y); g.fillStyle = paper; g.fillRect(0, 0, 900, 400); g.strokeStyle = '#3d5a48'; g.lineWidth = 3; g.strokeRect(8, 8, 884, 384); g.fillStyle = '#14222e';
    g.font = 'bold 28px sans-serif'; g.fillText('SAMPLE INN LLC  (made up)', 40, 62); g.font = '30px sans-serif'; g.fillText(n, 780, 62);
    g.font = '24px sans-serif'; g.fillText('PAY TO THE ORDER OF', 40, 150); g.fillText('MEMO', 40, 320); g.fillText('SAMPLE BANK - NOT A REAL CHECK', 40, 370);
    g.font = 'italic 46px serif'; g.fillStyle = '#10306a'; g.fillText(who, 340, 152); g.fillText('$ ' + amt, 640, 232); g.fillText(memo || '', 140, 322); g.fillText('Pat Sample', 640, 322);
    g.fillRect(320, 165, 480, 2); g.fillRect(130, 332, 380, 2); g.fillRect(610, 332, 250, 2); g.restore();
  });
  return c.toDataURL('image/jpeg', 0.9).split(',')[1];
}, [list, w, h, paper]).then(b => Buffer.from(b, 'base64'));
// a PDF of pages: each { text: [lines], pics: [{ jpg, w, h, x, y, dw, dh, cap }] }
function pdf(pages) {
  const out = []; let len = 0; const off = [];
  const put = b => { b = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); out.push(b); len += b.length; };
  const obj = (i, f) => { off[i] = len; put(i + ' 0 obj\n'); f(); put('\nendobj\n'); };
  const stream = (i, dict, data) => obj(i, () => { put(`<<${dict}/Length ${data.length}>>stream\n`); put(data); put('\nendstream'); });
  put('%PDF-1.4\n'); let next = 4; const kids = [];
  pages.forEach(p => {
    const page = next++, content = next++, imgs = (p.pics || []).map(() => next++); kids.push(page + ' 0 R');
    obj(page, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${content} 0 R/Resources<</Font<</F 3 0 R>>/XObject<<${imgs.map((n, i) => `/I${i} ${n} 0 R`).join('')}>>>>>>`));
    const c = (p.text || []).map((s, i) => `BT /F 10 Tf 40 ${750 - i * 16} Td (${s}) Tj ET`).concat((p.pics || []).map((x, i) => `q ${x.dw} 0 0 ${x.dh} ${x.x} ${x.y} cm /I${i} Do Q` + (x.cap ? ` BT /F 9 Tf ${x.x} ${x.y - 14} Td (${x.cap}) Tj ET` : ''))).join('\n');
    stream(content, '', Buffer.from(c, 'latin1'));
    (p.pics || []).forEach((x, i) => stream(imgs[i], `/Type/XObject/Subtype/Image/Width ${x.w}/Height ${x.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, x.jpg));
  });
  obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>')); obj(2, () => put(`<</Type/Pages/Kids[${kids.join(' ')}]/Count ${kids.length}>>`)); obj(3, () => put('<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'));
  const at = len; put(`xref\n0 ${off.length}\n0000000000 65535 f \n` + Array.from(off).slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer<</Size ${off.length}/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`);
  return Buffer.concat(out);
}
// check pictures with the bank's captions, as many banks print them
async function captioned(list) {
  const pics = [];
  for (let i = 0; i < list.length; i++) { const [n, who, amt, date, memo] = list[i]; pics.push({ jpg: await draw([[0, 0, String(n), who, amt, memo]], 900, 400), w: 900, h: 400, x: 40 + (i % 2) * 280, y: 590 - Math.floor(i / 2) * 170, dw: 250, dh: 111, cap: `Check ${n}  ${date}  $${amt}` }); }
  return pdf([{ text: ['SAMPLE BANK   Check images'], pics }]);
}
const file = (name, buffer, mimeType = 'application/pdf') => ({ name, mimeType, buffer });
const read = (n, payee, amount, memo = '') => ({ checkNumber: String(n), payee, amount, memo });

// ---------- the books ----------
const LINES = [['c1', 1101, -480, '2026-01-06'], ['c2', 1102, -215, '2026-01-14'], ['c3', 1103, -90, '2026-01-22'], ['c6', 1106, -100, '2026-01-28'],
  ['c4', 1104, -1300, '2026-02-05'], ['c5', 1105, -205, '2026-02-17'],
  ['c7', 1107, -60, '2026-03-04'], ['c8', 1108, -75, '2026-03-11'], ['c9', 1106, -100, '2026-03-20']];
const chat = () => page.locator('#chat'), card = () => page.locator('#bkCard'), box = () => page.locator('#askQ');
const idle = () => page.waitForFunction(() => { const S = window.ledgerDeskApp.viewState.ai, P = window.LedgerCheckPics.state; return !S.bk.busy && !S.asking && !(P && P.busy); }, null, { timeout: 90000 });
const type = async words => { await box().fill(words); await box().press('Enter'); await sleep(200); await idle(); };
const openChat = async () => { await page.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'chat'; L.go('ai'); }); await box().waitFor(); };
const line = id => page.evaluate(id => { const L = window.ledgerDeskApp, t = L.S.txns.find(x => x.id === id); return Object.assign({ cat: (L.S.accounts.find(a => a.id === t.categoryId) || {}).name }, JSON.parse(JSON.stringify(t))); }, id);
const sums = async () => { const S = await books(); return JSON.stringify([S.txns.length, bal(S), S.txns.map(t => [t.id, t.amount, t.date, t.accountId])]); };
const body = () => db().locator('.db-body').innerText();
const cardUp = () => page.waitForFunction(() => { const P = window.LedgerCheckPics.state; return P && !P.busy; }, null, { timeout: 90000 });
async function upload(files) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press('Upload PDF statements')]);
  await chooser.setFiles(files); await cardUp(); await sleep(300);
}
const pictureShown = () => page.waitForSelector('#db .db-b.pic img', { timeout: 15000 }).then(() => true, () => false);

try {
  context = await device(); page = watch(await context.newPage());
  await signIn(page);
  studioKey = await page.evaluate(async () => (await window.ledgerServer.post('/api/studio/key', {})).key);
  mac = await startPayeeMac(h, studioKey, { fallback: null, answers: {} });
  await page.evaluate(async () => { await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: true }); });
  SEED = await page.evaluate(async LINES => {
    const L = window.ledgerDeskApp, S = L.S, id = n => S.accounts.find(a => a.name === n).id, bank = id('Business Checking'), u = id('Uncategorized Expense');
    S.company = 'Sample Inn LLC';
    S.txns.push({ id: 'open', date: '2025-12-31', payee: 'Opening balance', amount: 20000, accountId: bank, categoryId: id('Opening Balance Equity'), source: 'opening' });
    // the past: this bank writes "On-Us Check" on every line, and some went under Bank & Card Fees
    for (let i = 0; i < 4; i++) S.txns.push({ id: 'old' + i, date: '2025-11-1' + i, payee: 'On-Us Check', origPayee: 'On-Us Check', amount: -35, accountId: bank, categoryId: id('Bank & Card Fees'), source: 'qbo' });
    LINES.forEach(([tid, n, amount, date]) => S.txns.push({ id: tid, date, payee: 'On-Us Check', origPayee: 'On-Us Check', memo: 'On-Us Check CK # ' + n, amount, accountId: bank, categoryId: u, source: 'qbo' }));
    S.aiLog = []; S.tax = { form: '', map: {}, state: 'IN' };
    S.auto = { by: { 'pat@example.com': true } };   // said "yes, sort by myself"
    L.save(); await window.ledgerServer.flushed();
    return JSON.stringify(S);
  }, LINES);
  await reset();
  const start0 = await sums();

  const jan = await captioned([[1101, 'Green Valley Linen', '480.00', '01/06/2026', 'sheets'], [1102, 'Green Valley Linen', '215.00', '01/14/2026'], [1103, 'Mike Sample', '90.00', '01/22/2026', 'pool'], [1106, 'Harbor Pest Control', '100.00', '01/28/2026']]);
  const feb = await captioned([[1104, 'Lakeside Roofing', '1,300.00', '02/05/2026', 'roof'], [1105, 'Dana Example', '250.00', '02/17/2026'], [1130, 'Nobody Sample', '12.00', '02/18/2026'], [1131, 'Nobody Sample', '13.00', '02/19/2026']]);
  const JAN = () => [read(1101, 'Green Valley Linen', 480, 'sheets'), read(1102, 'Green Valley Linen', 215), read(1103, 'Mike Sample', 90, 'pool'), read(1106, 'Harbor Pest Control', 100)];
  const FEB = () => [read(1104, 'Lakeside Roofing', 1300, 'roof'), read(1105, 'Dana Example', 250), read(1130, 'Nobody Sample', 12), read(1131, 'Nobody Sample', 13)];
  // March is the scanned kind: the whole page is one picture
  const march = pdf([{ pics: [{ jpg: await draw([[175, 120, '1107', 'Corner Hardware', '60.00', 'keys'], [175, 620, '1108', 'Sunny Window Cleaning', '75.00']], 1250, 1620, '#d5ded5'), w: 1250, h: 1620, x: 0, y: 0, dw: 612, dh: 792 }] }]);
  const plain = pdf([{ text: ['WELLS FARGO   Business Checking statement', 'Statement period 04/01/2026 - 04/30/2026', 'Beginning balance $1,000.00', '04/02 Card purchase 25.00', 'Ending balance $975.00'] }]);

  // ---------- Do my books: one card ----------
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  ok(/Do my books \(1\)/.test(await page.locator('.db-open').first().innerText()), 'the button counts all the checks as one question: ' + (await page.locator('.db-open').first().innerText()).replace(/\s+/g, ' '));
  await openFlow();
  ok(await title() === '9 checks need a picture.', 'one card for all of them: ' + await title());
  ok(/1 to go/.test(await db().locator('.db-top').innerText()), 'the header counts it as one');
  let t = await body();
  ok(/Upload the PDF bank statements and I’ll show you each check\./.test(t) && /January 2026\s+4 checks/.test(t) && /February 2026\s+2 checks/.test(t) && /March 2026\s+3 checks/.test(t) && /Business Checking/i.test(t), 'per account, the months and how many');
  ok(!/Bank & Card Fees/.test(t) && !/what was it for/i.test(t), 'nothing is asked or suggested');
  ok((await fits()).length === 0, 'the card fits: ' + (await fits()).join(', '));
  await shot('checkpdf-1-upload');

  // ---------- only nameless checks wait: no "Sort" or "Look up payees" for them, one button for the checks ----------
  await press('Stop');
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  await page.waitForFunction(() => /Ready/.test((document.querySelector('#aiCardState') || {}).textContent || ''), null, { timeout: 15000 });
  const chips = async sel => (await page.locator(sel).allInnerTexts()).map(x => x.trim());
  let c = await chips('.ac-card .ac-chip');
  ok(c.includes('Upload statements for the 9 checks') && !c.some(x => /^Sort|Look up/.test(x)), 'dashboard: one button for the checks, no Sort or Look up: ' + c.join(' | '));
  await openChat(); c = await chips('.ac-chips .ac-chip');
  ok(c.join('|') === 'Upload statements for the 9 checks', 'chat: the same: ' + c.join(' | '));
  await page.locator('.ac-more summary').click(); c = await chips('.ac-menu button');
  ok(c.includes('Upload statements for the 9 checks') && !c.some(x => /^Sort \(|^Sort what|Look up/.test(x)), 'More tools too: ' + c.join(' | '));
  await page.locator('.ac-more summary').click();
  await page.evaluate(() => window.ledgerDeskApp.go('register'));
  ok(await page.locator('.pl-start').count() === 0, 'Transactions: no "Look up payees" for checks with no name');
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard'));
  await page.locator('.ac-card .ac-chip', { hasText: 'Upload statements' }).click(); await idle();
  ok(/9 checks need a picture\./.test(await card().innerText()), 'the button opens the card');
  await reset(); await openFlow();

  // ---------- two PDFs in one upload, with progress ----------
  CHECKS.next = JAN().concat(FEB()); AI.hold = true;
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press('Upload PDF statements')]);
  await chooser.setFiles([file('january.pdf', jan), file('february.pdf', feb)]);
  for (let i = 0; i < 100 && !AI.held.length; i++) await sleep(100);
  const letGo = () => AI.held.splice(0).forEach(r => r());
  letGo(); for (let i = 0; i < 100 && !AI.held.length; i++) await sleep(100);
  ok(/File 1 of 2: reading check 2 of 4/.test(await body()) && await btn('Stop reading').count() === 1, 'progress in plain words, and a Stop button: ' + (await body()).split('\n')[2]);
  await shot('checkpdf-2-reading');
  AI.hold = false; letGo(); await cardUp(); await sleep(300);
  t = await body();
  ok(/January 2026: 4 of 4 checks found/.test(t) && /February 2026: 2 of 2 checks found/.test(t), 'what was found, by month: ' + t.replace(/\n+/g, ' / ').slice(0, 300));
  ok(/Checks 1130, 1131 are not in your books\./.test(t), 'checks that are not in the books are said');
  ok(/Check 1105: The picture looks like \$250\.00, but the bank paid \$205\.00/.test(t), 'a different amount is warned about');
  ok(/✓ January 2026/.test(t) && /✓ February 2026/.test(t) && /March 2026\s+3 checks/.test(t) && await title() === '3 checks need a picture.', 'the months tick off');
  ok(await sums() === start0, 'NOTHING was imported: the same lines, amounts and balances');
  let S = await books();
  ok(['c1', 'c2', 'c3', 'c6', 'c4', 'c5'].every(id => { const x = S.txns.find(y => y.id === id); return x.att && x.att.length === 1 && x.checkRead; }), 'each picture is kept with its line');
  ok(S.txns.find(x => x.id === 'c6').checkRead.payee === 'Harbor Pest Control' && !S.txns.find(x => x.id === 'c9').att, 'two checks with the same number and amount: the January picture went to January only');
  const ex = AI.sent.flatMap(b => (b.examples || []).map(e => e.payee));
  ok(AI.sent.length > 0 && !ex.some(p => /on-us/i.test(p)), 'the AI is never given "On-Us Check" as an example');
  ok(AI.sent.every(b => b.txns.every(x => !/^on-us/i.test(x.payee))), 'and is only asked about names read on checks');
  await shot('checkpdf-2b-found');

  // ---------- the checks with pictures, one at a time ----------
  await press('Show me the 6 checks');
  ok(/Check \d+: what was it for\?/.test(await title()) && await pictureShown(), 'a check comes with its picture: ' + await title());
  const top = await db().locator('.db-body').evaluate(el => el.querySelector('h2').nextElementSibling.classList.contains('pic'));
  ok(top, 'the picture is at the top');
  ok(/to go/.test(await db().locator('.db-top').innerText()) && /7 to go/.test(await db().locator('.db-top').innerText()), 'six checks and the card for the rest: ' + await db().locator('.db-top').innerText());
  ok(await title() === 'Check 1104: what was it for?' && /Paid to Lakeside Roofing, memo “roof”/.test(await body()), 'paid to, and the memo');
  ok(!/On Us Check transactions|past On/i.test(await body()), 'no talk of past "On-Us Check" lines');
  ok(!/Bank & Card Fees/.test(await db().locator('.db-grid .db-b').first().innerText()), 'nor is their category the first button');
  await db().locator('.db-b.pic').click(); ok(await db().locator('.db-zoom img').count() === 1, 'tap: the picture gets big'); await press('Back');
  await press('Skip');   // 1104
  for (let i = 0; i < 8 && !/110[12]/.test(await title()); i++) await press('Skip');
  const first = /1101/.test(await title()) ? 'c1' : 'c2', other = first === 'c1' ? 'c2' : 'c1';
  await pictureShown(); await shot('checkpdf-3-check-with-picture');
  await press('More…'); await press('Office Supplies');
  let a = await line(first), b = await line(other);
  ok(a.cat === 'Office Supplies' && a.payee === 'Green Valley Linen' && a.origPayee === 'On-Us Check' && a.checkNum && /Check #|CK #/.test(a.memo) && !a.checkRead, 'filed under the name on the check: ' + JSON.stringify([a.payee, a.memo]));
  ok(b.cat === 'Office Supplies' && b.payee === 'Green Valley Linen' && b.origPayee === 'On-Us Check', 'the other check read as paid to the same name follows');
  ok(/Green Valley Linen → Office Supplies, and 1 more/.test(await body()), 'with the usual message');
  await press('Undo'); a = await line(first); b = await line(other);
  ok(a.cat === 'Uncategorized Expense' && b.cat === 'Uncategorized Expense' && a.payee === 'On-Us Check' && b.payee === 'On-Us Check' && a.checkRead && b.checkRead, 'Undo puts both back exactly');
  ok(await sums() === start0, 'balances as before');

  // ---------- in the person's own words ----------
  for (let i = 0; i < 8 && !/1103/.test(await title()); i++) await press('Skip');
  await press('Answer in my own words'); await db().locator('#dbWords').fill('paid to Mike Sample Pools, he fixed the AC'); await press('Send');
  await page.waitForFunction(() => /Got it/.test(document.querySelector('#db .db-body').innerText), null, { timeout: 15000 });
  await press('Accept');
  a = await line('c3'); ok(a.cat === 'Repairs & Maintenance' && a.payee === 'Mike Sample Pools' && /he fixed the AC/.test(a.memo), 'typed words give the name and the category: ' + JSON.stringify([a.cat, a.payee, a.memo]));

  // ---------- the rest: a scanned statement, one with no pictures, a screenshot; then Stop ----------
  for (let i = 0; i < 12 && !/need/.test(await title()); i++) await press('Skip');
  ok(await title() === '3 checks need a picture.', 'the card is back for March: ' + await title());
  const before = await sums();
  CHECKS.next = [];
  await upload([file('april.pdf', plain)]);
  ok(/april\.pdf: no check pictures in this Wells Fargo statement\. Wells Fargo may show them only on its website: open each check there, take a screenshot/.test(await body()), 'a PDF without pictures: said plainly, with the bank and what to do');
  CHECKS.next = [read(1107, 'Corner Hardware', 60, 'keys'), read(1108, 'Sunny Window Cleaning', 75)]; AI.hold = true;
  const [c2] = await Promise.all([page.waitForEvent('filechooser'), press('Upload PDF statements')]);
  await c2.setFiles([file('march.pdf', march)]);
  for (let i = 0; i < 100 && !AI.held.length; i++) await sleep(100);
  await press('Stop reading'); AI.hold = false; letGo(); await cardUp(); await sleep(300);
  t = await body(); S = await books();
  ok(/Stopped\. What I had read is kept\./.test(t) && /March 2026: 1 of 3 checks found/.test(t) && S.txns.find(x => x.id === 'c7').att && !S.txns.find(x => x.id === 'c8').att, 'Stop: the one read is kept, the rest is not read: ' + t.replace(/\n+/g, ' / ').slice(0, 200));
  CHECKS.next = [read(1107, 'Corner Hardware', 60, 'keys'), read(1108, 'Sunny Window Cleaning', 75), Object.assign(read(1106, 'Harbor Pest Control', 100), { date: '2026-03-18' })];
  const shotJpg = await draw([[0, 0, '1106', 'Harbor Pest Control', '100.00']], 900, 400);
  await upload([file('march.pdf', march), file('check-1106.jpg', shotJpg, 'image/jpeg')]);
  S = await books();
  ok(S.txns.find(x => x.id === 'c8').att && S.txns.find(x => x.id === 'c9').att && /March 2026: 3 of 3 checks found/.test(await body()), 'the scanned statement and a screenshot together: ' + (await body()).replace(/\n+/g, ' / ').slice(0, 200));
  ok(S.txns.find(x => x.id === 'c6').att.length === 1 && S.txns.find(x => x.id === 'c7').att.length === 1, 'reading a statement again doubles nothing');
  ok(await sums() === before && await title() === 'Every check has its picture.', 'every month ticked, nothing imported: ' + await title());

  // ---------- AI off, leave for now, ask without pictures ----------
  await reset();
  await openFlow(); await stopAI(); await page.evaluate(() => window.ledgerDeskApp.viewState.ai.h.status());
  await upload([file('january.pdf', jan)]);
  ok(/The AI computer is off.*Your files are kept here: january\.pdf\./s.test(await body()) && await btn('Try again').count() === 1, 'AI off: said, the file name kept, Try again');
  await startAI(); CHECKS.next = JAN(); await press('Try again'); await cardUp(); await sleep(300);
  ok(/January 2026: 4 of 4 checks found/.test(await body()), 'Try again reads it');
  await reset(); await openFlow();
  await press('Leave the checks for now');
  ok(!/need/.test(await title()) && /9 checks left for later/.test(await body()), 'leave the checks for now: ' + await title());
  await press('Undo'); ok(await title() === '9 checks need a picture.', 'and Undo');
  await press('I know them: ask me without pictures');
  ok(/Check 110\d: what was it for\?/.test(await title()) && /9 to go/.test(await db().locator('.db-top').innerText()), 'asked one by one: ' + await title());
  ok(!/Put it under|Put them under/.test(await body()), 'and still nothing is suggested from "On-Us Check"');
  ok(await btn('Skip all 9 checks for now').count() === 1, 'with Skip all, as before');

  // ---------- phone ----------
  await page.setViewportSize({ width: 390, height: 844 }); await reset(); await openFlow();
  ok((await fits()).length === 0, 'phone: the card fits: ' + (await fits()).join(', '));
  CHECKS.next = JAN(); await upload([file('january.pdf', jan)]);
  ok((await fits()).length === 0, 'phone: what was found fits: ' + (await fits()).join(', '));
  await press('Show me the'); await pictureShown(); await sleep(300);
  ok((await fits()).length === 0, 'phone: the check with its picture fits: ' + (await fits()).join(', '));
  ok(await db().locator('.db-b.pic img').evaluate(el => el.getBoundingClientRect().width > 320), 'phone: the picture is wide enough to read');
  await shot('checkpdf-4-phone');
  await db().locator('.db-b.pic').click(); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && await db().locator('.db-zoom img').evaluate(el => el.getBoundingClientRect().width >= 800), 'phone: tap makes it big'); await press('Back');

  // ---------- drag and drop on the card ----------
  await page.setViewportSize({ width: 1280, height: 860 }); await reset(); await openFlow();
  CHECKS.next = JAN();
  await page.evaluate(b64 => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'dropped.pdf', { type: 'application/pdf' })); document.querySelector('#db .db-body').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); }, jan.toString('base64'));
  await cardUp(); await sleep(300);
  ok(/January 2026: 4 of 4 checks found/.test(await body()) && await sums() === start0, 'a PDF dropped on the card is read the same way');

  // ---------- the AI chat: the same card ----------
  await reset(); await openChat(); await type('go through the checks');
  t = await card().innerText();
  ok(/9 checks need a picture\./.test(t) && /January 2026\s+4 checks/.test(t) && !/Who was it paid to/.test(t), 'chat: the same card');
  CHECKS.next = JAN().concat(FEB());
  const [c3] = await Promise.all([page.waitForEvent('filechooser'), card().getByRole('button', { name: 'Upload PDF statements' }).click()]);
  await c3.setFiles([file('january.pdf', jan), file('february.pdf', feb)]); await cardUp(); await idle(); await sleep(400);
  t = await card().innerText();
  ok(/January 2026: 4 of 4 checks found/.test(t) && /3 checks need a picture/.test(t) && await sums() === start0, 'chat: found, and nothing imported');
  await sleep(300); await shot('checkpdf-5-chat');
  await card().getByRole('button', { name: /Show me the 6 checks/ }).click(); await idle();
  await page.waitForSelector('#bkCard .bk-pic img', { timeout: 15000 }).catch(() => {});
  ok(/paid to Lakeside Roofing/i.test(await card().innerText()) && await card().locator('.bk-pic img').count() === 1, 'chat: then one at a time with the picture');
  await type('skip all');
  ok((await page.evaluate(() => !!window.LedgerCheckPics.state)) === false, 'chat: nothing left over');

  // ---------- "+" with a PDF of months that are in the books: pictures only ----------
  await reset(); await openChat(); await type('go through the checks');
  const stmt = pdf([{ text: ['SAMPLE BANK   Business Checking statement', 'Statement period 01/01/2026 - 01/31/2026', 'Beginning balance $5,000.00', 'Checks paid', '01/06 1101 480.00', '01/14 1102 215.00', '01/22 1103 90.00', '01/28 1106 100.00', 'Ending balance $4,115.00'] },
    { text: ['Check images'], pics: [{ jpg: await draw([[0, 0, '1101', 'Green Valley Linen', '480.00']], 900, 400), w: 900, h: 400, x: 40, y: 560, dw: 250, dh: 111, cap: 'Check 1101  01/06/2026  $480.00' }] }]);
  CHECKS.next = [read(1101, 'Green Valley Linen', 480)];
  await page.locator('#bkIn').setInputFiles(file('statement.pdf', stmt)); await sleep(800); await idle(); await sleep(300);
  ok(!/Bring them in/.test(await chat().innerText()) && (await line('c1')).att && await sums() === start0, '"+": only the picture is taken, nothing is offered to import: ' + (await card().innerText().catch(() => '')).replace(/\n+/g, ' / ').slice(0, 200));

  // ---------- view only ----------
  await reset(); await page.evaluate(() => { const sv = window.ledgerServer, was = sv.current; sv.current = () => Object.assign({}, was(), { role: 'view' }); window.ledgerDeskApp.go('dashboard'); });
  ok(await page.locator('.db-open').count() === 0, 'view-only: no Do my books');
  await openChat(); await type('go through the checks');
  ok(/You can only view this company/.test(await chat().innerText()) && await page.getByRole('button', { name: 'Upload PDF statements' }).count() === 0, 'view-only: no card, nothing to upload');
  const n = AI.pics.length; await page.locator('#ckpIn').setInputFiles(file('january.pdf', jan)); await sleep(800);
  ok(AI.pics.length === n && !(await line('c1')).att, 'view-only: a file is not read');

  ok(typed.length === 0, 'Do my books still has nothing to fill in: ' + typed.join(' | '));
  ok(errors.length === 0, 'no errors on the page: ' + errors.join(' | '));
} catch (e) { console.log('FAIL ' + e.stack); fails++; if (OUT && page) await page.screenshot({ path: path.join(OUT, 'failed.png') }).catch(() => {}); }
await browser.close(); if (mac) mac.close(); AI.ws.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
