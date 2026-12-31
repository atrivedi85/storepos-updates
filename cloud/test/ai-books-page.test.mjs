// Run:  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --test cloud/test/ai-books-page.test.mjs      (TAI_BOOKS_SHOTS=<folder> also saves pictures)
// Ledger Desk in TrivediAI (Dec 30 2026) in a REAL browser: two tabs of ONE browser, so the BroadcastChannel between them is the real one.
//   tab 1  stands in for Ledger Desk: made-up books, answered by the real ledger/app rule files and the real ledger/app/taibooks.js
//   tab 2  the real /ai page (index.html, app.js, apps.js, books.js) with a pretend server
// Every request body is recorded: an answer made on the device must send NO figure anywhere; the approval card sends exactly its text, or nothing.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
// GitHub's safety check has no browser: then these are skipped (as the other browser checks are), never failed.
let chromium = null;
try { chromium = createRequire('/opt/npm-tools/node_modules/')('playwright').chromium; if (!fs.existsSync(chromium.executablePath())) chromium = null; } catch (e) { chromium = null; }
const skip = chromium ? false : 'no browser here';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), SHOTS = process.env.TAI_BOOKS_SHOTS || '';
const ORIGIN = 'https://tai.test', USER = 'sam@example.com';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

// the stand-in Ledger Desk tab: only what taibooks.js needs from the real app, and made-up books
const BOOKS_HTML = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ledger Desk (stand-in)</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'">
<link rel="stylesheet" href="style.css">
<style>dialog.aic{border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);padding:20px;width:min(520px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto}dialog.aic::backdrop{background:rgba(0,0,0,.5)}dialog.aic h2{margin:0 0 10px;font-size:19px}dialog.aic h3{margin:12px 0 4px;font-size:14px}dialog.aic p{margin:0;font-size:14px;line-height:1.45}dialog.aic .actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:18px}dialog.aic .actions .btn{min-height:40px}</style></head>
<body><main id="main" style="padding:24px;max-width:760px"><div class="panel"><h2>Company &amp; Backup</h2><p class="muted small">Sample Corner Shop (made-up books for this test)</p></div></main>
<script src="core.js"></script><script src="chatlist-rules.js"></script><script src="askbooks-rules.js"></script><script src="taibooks-rules.js"></script><script src="standin.js"></script><script src="taibooks.js"></script></body></html>`;
const STANDIN = `(() => {
  const acct = (id, name, type, detail, sys) => ({ id, name, type, detail: detail || 'other', sys: sys || '' });
  const accounts = [acct('chk', 'Business Checking', 'asset', 'bank'), acct('amex', 'Amex Rewards 1001', 'liability', 'credit'), acct('un', 'Uncategorized Expense', 'expense', 'other', 'uncatOut'),
    acct('obe', 'Opening Balance Equity', 'equity', 'other', 'obe'), acct('util', 'Utilities', 'expense'), acct('rent', 'Rent', 'expense'), acct('sales', 'Sales', 'income')];
  let n = 0; const t = (date, payee, amount, accountId, categoryId, more) => Object.assign({ id: 'txn-id-' + n++, date, payee, amount, accountId, categoryId, source: 'qbo', memo: '' }, more);
  const txns = [t('2026-01-01', 'Opening balance', 9000, 'chk', 'obe', { source: 'opening' })];
  for (let m = 1; m <= 11; m++) { const d = x => '2026-' + String(m).padStart(2, '0') + '-' + x; txns.push(t(d('05'), 'NORTH POWER CO', -(400 + m), 'chk', 'util'), t(d('02'), 'MAPLE PROPERTY', -1200, 'chk', 'rent'), t(d('25'), 'Counter sales', 3000 + m, 'chk', 'sales')); }
  const S = { company: 'Sample Corner Shop', accounts, txns, bookKey: 'KEY-made-up-0123456789abcdef' };
  const toasts = [];
  window.ledgerDeskApp = { get S() { return S; }, viewState: { ai: {} }, journals: () => [], isUncat: x => x.categoryId === 'un', acc: id => accounts.find(a => a.id === id), today: () => '2026-12-23', afterRender: {}, toast: m => { toasts.push(m); }, toasts, view: 'settings' };
  const api = async (url, opts) => { const r = await fetch(url, Object.assign({ credentials: 'same-origin' }, opts || {})); return r.json(); };
  window.ledgerServer = { me: { username: ${JSON.stringify(USER)}, web: true }, dek: { made: 'up' }, current: () => ({ file: 'c-aaaaaaaaaaaaaaaa.json', role: 'owner' }), api, post: (url, body) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) };
})();`;

let browser, ctx, ld, ai, W;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function world() {
  const w = { reqs: [], yes: null, tool: null, asked: 0, saved: [] };
  ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.route(ORIGIN + '/**', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, body = req.postData() || '';
    const json = o => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (p.startsWith('/api/')) {
      w.reqs.push({ method: req.method(), path: p + url.search, body });
      let b = {}; try { b = JSON.parse(body || '{}'); } catch (e) { /* none */ }
      if (p === '/api/me/ai-use') { if (req.method() === 'POST') w.yes = b.tai === true; return json({ use: null, lookup: null, tai: w.yes, role: 'owner' }); }
      if (p === '/api/tai/status') return json({ can: true, name: 'sam sample', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: null, mediaAllowed: false, ad: false, doc: false, build: { allowed: false } });
      if (p === '/api/tai/chats/save') { w.saved.push(b); return json({ ok: true, upd: Date.now(), added: 0 }); }
      if (p.startsWith('/api/tai/chats')) return json({ chats: [], projects: [] });
      if (p.startsWith('/api/tai/sched')) return json({ tasks: [] });
      if (p === '/api/tai/apps') return json({ apps: [], books: { on: true, user: USER } });
      if (p === '/api/tai/connect') return json({});
      if (p === '/api/tai/skills') return json({ skills: [] });
      if (p === '/api/tai/ask') { w.asked++; w.tool = null; w.wantsBooks = /^Explain/.test(b.messages.at(-1).content) && ((b.apps || []).includes('books') || w.force === true); return json({ id: 'ans' + w.asked, model: 'qwen:latest' }); }
      if (p === '/api/tai/tool') { w.tool = b; return json({ ok: true, sent: b.ok === true }); }
      if (p === '/api/tai/part') {   // the pretend AI: "Explain ..." asks the books once, then repeats what it was given
        if (w.wantsBooks && !w.tool) return json({ text: '', next: 0, done: false, status: 'Waiting for your OK in this chat...', ask: { n: 1, tool: 'books_ask', question: 'what is my profit this year' }, stats: {} });
        return json({ text: w.wantsBooks ? (w.tool.ok ? 'Here is what your books say. ' + w.tool.text.split('\n')[1] : 'I did not get the numbers from your books.') : 'Hello from the AI.', next: 1, done: true, stats: {} });
      }
      return json({ ok: true });
    }
    if (p === '/books/' || p === '/books/index.html') return route.fulfill({ status: 200, contentType: 'text/html', body: BOOKS_HTML });
    if (p === '/books/standin.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: STANDIN });
    const file = p.startsWith('/books/') ? path.join(root, 'ledger/app', p.slice(7)) : path.join(root, 'cloud/site', p.endsWith('/') ? p + 'index.html' : p);
    if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  return w;
}
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const figures = /4,466|4466|33,066|15,400|13,200|\$\d/;   // any figure of the made-up books
const sent = (w, from = 0) => w.reqs.slice(from).filter(r => r.method === 'POST');
async function say(text) { await ai.fill('#q', text); await ai.press('#q', 'Enter'); }
const toCard = sel => ai.evaluate(q => { const th = document.querySelector('#thread'), c = [...document.querySelectorAll(q)].at(-1); if (th && c) th.scrollTop += c.getBoundingClientRect().top - th.getBoundingClientRect().top - 90; }, sel).then(() => sleep(500));   // moves only the thread, then lets the menu finish sliding away after the window got narrow

before(async () => {
  if (skip) return;
  browser = await chromium.launch({ args: ['--no-sandbox'] });
  W = await world();
  ld = await ctx.newPage(); ai = await ctx.newPage();
  for (const p of [ld, ai]) p.on('pageerror', e => { W.errors = (W.errors || []).concat([e.message]); });
  await ld.goto(ORIGIN + '/books/'); await ld.waitForFunction(() => !!window.LedgerTaiBooksUI);
  await ai.goto(ORIGIN + '/ai/'); await ai.waitForSelector('#q'); await ai.waitForFunction(() => window.TaiBooks && window.TaiBooks.has());
});
after(async () => { if (browser) await browser.close(); });

test('Plugins: Ledger Desk is off until switched on, and says honestly whether a Ledger Desk tab is open', { skip }, async () => {
  assert.equal(await ai.evaluate(() => window.TaiBooks.isOn()), false, 'off at first');
  await ai.evaluate(() => document.querySelector('#appsBtn').click()); await ai.waitForSelector('#appsdlg [data-own="books"]');
  const row = ai.locator('#appsdlg [data-own="books"]');
  assert.match(await row.innerText(), /Ledger Desk/); assert.match(await row.innerText(), /Off\. Switch it on to ask about your own books here\./);
  await row.locator('input[data-books]').check();
  await ai.waitForFunction(() => /Open in this browser/.test(document.querySelector('#appsdlg [data-own="books"]').textContent));
  assert.match(await ai.locator('#appsdlg [data-own="books"]').innerText(), /Open in this browser · Sample Corner Shop · Ledger Desk will ask you once/);
  assert.match(await ai.locator('#appsdlg .pfacts').evaluate(e => e.textContent), /Ledger Desk: off until you switch it on here/);
  await shot(ai, '3-plugins-row-computer');
  await ai.setViewportSize({ width: 390, height: 844 }); await ai.locator('#appsdlg [data-own="books"]').scrollIntoViewIfNeeded(); await shot(ai, '3-plugins-row-phone'); await ai.setViewportSize({ width: 1280, height: 800 });
  await ai.evaluate(() => document.querySelector('#appsClose').click());
  assert.equal(await ai.evaluate(() => window.TaiBooks.wanted()), true);
});

test('the first time: Ledger Desk asks once, inside Ledger Desk; until then nothing is answered and nothing is sent', { skip }, async () => {
  const from = W.reqs.length;
  await say('how much did we pay north power this year');
  await ai.waitForFunction(() => /Ledger Desk needs your OK first/.test(document.querySelector('#col').textContent));
  assert.equal(W.asked, 0, 'the question did not go to the AI'); assert.ok(!sent(W, from).some(r => r.path === '/api/tai/ask'));
  await ld.waitForSelector('dialog#taiAsk[open]');
  assert.equal(await ld.locator('#taiAsk h2').innerText(), 'Let TrivediAI ask questions about Sample Corner Shop?');
  assert.deepEqual(await ld.locator('#taiAsk button').allInnerTexts(), ['Not now', 'Allow']);
  await ld.bringToFront(); await shot(ld, '4-yes-inside-ledger-desk-computer');
  await ld.setViewportSize({ width: 390, height: 844 }); await shot(ld, '4-yes-inside-ledger-desk-phone'); await ld.setViewportSize({ width: 1280, height: 800 });
  await ld.locator('#taiAsk [data-v=yes]').click();
  await ld.waitForFunction(() => window.LedgerTaiBooksUI.state() === true);
  assert.deepEqual(JSON.parse(W.reqs.filter(r => r.path === '/api/me/ai-use' && r.method === 'POST').at(-1).body), { file: 'c-aaaaaaaaaaaaaaaa.json', tai: true }, 'its own flag, per company');
  assert.match(await ld.evaluate(() => window.ledgerDeskApp.toasts.at(-1)), /TrivediAI can ask about Sample Corner Shop/);
  await ai.bringToFront();
});

test('a plain money question: the card is made on this device and NOTHING with a figure goes to the server or into the saved chat', { skip }, async () => {
  const from = W.reqs.length, saves = W.saved.length;
  await say('how much did we pay north power this year');
  await ai.waitForSelector('.tbk[data-tbk="local"]');
  const card = ai.locator('.tbk[data-tbk="local"]').last();
  assert.match(await card.innerText(), /From Ledger Desk, on this device/); assert.match(await card.innerText(), /You paid \$4,466\.00 to NORTH POWER CO/); assert.match(await card.innerText(), /Not sent to the AI and not saved in this chat/);
  await sleep(1200);   // the page saves the chat after 0.7 s
  assert.equal(W.asked, 0, 'the AI was never asked');
  const posts = sent(W, from); assert.ok(posts.length >= 1, 'the chat was saved');
  for (const r of W.reqs.slice(from)) assert.ok(!figures.test(r.body) && !figures.test(decodeURIComponent(r.path)), 'a figure left the browser: ' + r.path + ' ' + r.body.slice(0, 300));
  const last = W.saved.at(-1).msgs.slice(-2); assert.ok(W.saved.length > saves);
  assert.equal(last[0].content, 'how much did we pay north power this year');
  assert.equal(last[1].content, 'Answered from Ledger Desk on this device. The numbers are not saved in this chat.'); assert.equal(last[1].books, 1);
  assert.deepEqual(Object.keys(last[1]).sort(), ['at', 'books', 'content', 'role'], 'nothing else is kept for that turn');
  await shot(ai, '1-device-only-card-computer');
  // a profit question with its list, and "which one": still nothing leaves
  await say('what is my profit this year'); await ai.waitForFunction(() => document.querySelectorAll('.tbk[data-tbk="local"]').length === 2);
  assert.match(await ai.locator('.tbk[data-tbk="local"]').last().innerText(), /profit of \$15,400\.00/); assert.equal(await ai.locator('.tbk[data-tbk="local"]').last().locator('.tbk-list li').count(), 3);
  await ai.setViewportSize({ width: 390, height: 844 }); await toCard('.tbk[data-tbk="local"]'); await shot(ai, '1-device-only-card-phone');
  assert.ok(await ai.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone'); await ai.setViewportSize({ width: 1280, height: 800 });
  await sleep(1000);
  for (const r of W.reqs.slice(from)) assert.ok(!figures.test(r.body), 'a figure left the browser: ' + r.path);
  assert.equal(W.asked, 0);
  // after a reload (or on another device) the numbers are gone and the card says so
  assert.match(await ai.evaluate(() => { const c = window.TaiBooks._.cards, keep = [...c]; c.clear(); const h = window.TaiBooks.under({ role: 'assistant', books: 1, at: keep[0][0] }); keep.forEach(([k, v]) => c.set(k, v)); return h; }), /shown only on the device where you asked/);
});

test('words that are not a plain question about the person\'s own books go to the AI as always, unchanged', { skip }, async () => {
  const from = W.reqs.length;
  await say('what is profit'); await ai.waitForFunction(() => /Hello from the AI\./.test(document.querySelector('#col').textContent));
  const ask = JSON.parse(sent(W, from).find(r => r.path === '/api/tai/ask').body);
  assert.equal(ask.messages.at(-1).content, 'what is profit'); assert.ok(ask.apps.includes('books'), 'the AI may ask the books itself');
  assert.ok(!ask.messages.some(m => figures.test(m.content)), 'the earlier answers went along without their figures');
  assert.ok(ask.messages.some(m => m.content === 'Answered from Ledger Desk on this device. The numbers are not saved in this chat.'));
  assert.equal(await ai.evaluate(() => [['how much did we pay north power', true], ['what is my profit this year', true], ['what is profit', false], ['how much is a new roof', false], ['write a poem about our hotel', false], ['what did we\\nspend', false], ['x'.repeat(150) + ' my profit', false]].every(([q, want]) => window.TaiBooks._.mine(q) === want)), true);
});

test('the AI asks for numbers: the card shows the exact text; "Don\'t send" sends no figure', { skip }, async () => {
  const from = W.reqs.length;
  await say('Explain my profit this year in simple words');
  await ai.waitForSelector('.tbk[data-tbk="ask"]');
  const card = ai.locator('.tbk[data-tbk="ask"]').last(), text = await card.locator('.tbk-text').evaluate(e => e.textContent);
  assert.match(text, /^Ledger Desk · Sample Corner Shop\nYou have a profit of \$15,400\.00 this year \(01\/01\/2026 – 12\/31\/2026\): income \$33,066\.00 less expenses \$17,666\.00\.\n- Sales: \$33,066\.00 \(income\)\n- Rent: \$13,200\.00 \(expense\)\n- Utilities: \$4,466\.00 \(expense\)$/);
  assert.match(await card.innerText(), /The AI is asking for numbers from your books/); assert.match(await card.innerText(), /goes to the AI computer run by the person who runs this website and can be read there/); assert.match(await card.innerText(), /is saved in this chat/);
  assert.deepEqual(await card.locator('button').allInnerTexts(), ['Send to the AI', 'Don\u2019t send']);
  for (const r of W.reqs.slice(from)) assert.ok(!figures.test(r.body), 'a figure left before the person chose: ' + r.path);
  await shot(ai, '2-approval-card-computer');
  await ai.setViewportSize({ width: 390, height: 844 }); await toCard('.tbk[data-tbk="ask"]'); await shot(ai, '2-approval-card-phone'); assert.ok(await ai.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await ai.setViewportSize({ width: 1280, height: 800 });
  await card.locator('[data-tbno]').click();
  await ai.waitForFunction(() => /I did not get the numbers from your books\./.test(document.querySelector('#col').textContent));
  assert.deepEqual(W.tool, { id: 'ans' + W.asked, n: 1, ok: false, why: 'no' });
  assert.match(await ai.locator('.tbk[data-tbk="no"]').last().innerText(), /Not sent\. Nothing from your books went to the AI\./);
  await sleep(1000);
  for (const r of W.reqs.slice(from)) assert.ok(!figures.test(r.body), 'a figure left the browser after "Don\'t send": ' + r.path);
  assert.ok(!JSON.stringify(W.saved.at(-1)).includes('15,400'));
});

test('"Send to the AI" sends exactly the text on the card, once, and the answer carries a "From Ledger Desk" chip', { skip }, async () => {
  const from = W.reqs.length;
  await say('Explain my profit this year in simple words');
  await ai.waitForSelector('.tbk[data-tbk="ask"]');
  const card = ai.locator('.tbk[data-tbk="ask"]').last(), text = await card.locator('.tbk-text').evaluate(e => e.textContent);
  await card.locator('[data-tbsend]').click();
  await ai.waitForFunction(() => /Here is what your books say\. You have a profit of \$15,400\.00/.test(document.querySelector('#col').textContent));
  assert.deepEqual(W.tool, { id: 'ans' + W.asked, n: 1, ok: true, text });
  const withFigures = W.reqs.slice(from).filter(r => figures.test(r.body) && r.path !== '/api/tai/chats/save');
  assert.deepEqual(withFigures.map(r => r.path), ['/api/tai/tool'], 'the one request with figures is the one the person approved');
  assert.match(await ai.locator('.tbk[data-tbk="sent"]').last().innerText(), /Sent to the AI\./);
  assert.match(await ai.locator('.msg.ai').last().locator('.srcchip').innerText(), /From Ledger Desk/);
  await sleep(1000);
  const m = W.saved.at(-1).msgs.at(-1); assert.deepEqual(m.src, [{ app: 'books', name: 'Ledger Desk', what: 'you pressed Send' }]); assert.match(m.content, /profit of \$15,400\.00/, 'the AI\'s answer, which repeats the numbers, IS saved');
});

test('nothing from a reply can put HTML into a card', { skip }, async () => {
  const html = await ai.evaluate(() => { const B = window.TaiBooks._, at = 42; B.cards.set(at, { q: 'q', r: { company: '<img src=x onerror=window.__hit=1>', say: '<script>window.__hit=1<\/script><b>bold</b>', note: '"><img src=x onerror=window.__hit=1>', items: [['<i>a</i>', '<u>$1</u>', '<s>x</s>']], choices: [{ label: '<img src=x>', k: '"><img src=x onerror=window.__hit=1>' }] } });
    B.asks.set(at, [{ id: 'a', n: 1, state: 'confirm', text: '</pre><img src=x onerror=window.__hit=1>' }]);
    const h = window.TaiBooks.under({ role: 'assistant', books: 1, at }); const d = document.createElement('div'); d.innerHTML = h; document.body.appendChild(d); const n = d.querySelectorAll('img,script,i,u,s').length; d.remove(); B.cards.delete(at); B.asks.delete(at); return { n, hit: window.__hit || 0 }; });
  assert.deepEqual(html, { n: 0, hit: 0 });
});

test('no Ledger Desk tab: "not available" is clean. The device answer is not tried, and the AI is told what the person should do', { skip }, async () => {
  await ld.close(); await sleep(700);
  let from = W.reqs.length;
  await say('how much did we pay north power this year');
  await ai.waitForFunction(() => /Hello from the AI\.\s*$/.test([...document.querySelectorAll('.msg.ai .bub')].at(-1).textContent.trim()));
  const ask = JSON.parse(sent(W, from).find(r => r.path === '/api/tai/ask').body);
  assert.equal(ask.messages.at(-1).content, 'how much did we pay north power this year', 'sent to the AI as usual'); assert.ok(!ask.apps.includes('books'), 'the tool is not offered when no Ledger Desk tab is open');
  // the tab was closed after the question was sent: the AI asks, nobody answers
  from = W.reqs.length; W.force = true;
  await say('Explain my profit this year in simple words');
  await ai.waitForSelector('.tbk[data-tbk="closed"]', { timeout: 15000 });
  assert.match(await ai.locator('.tbk[data-tbk="closed"]').last().innerText(), /Ledger Desk did not answer, so nothing was sent\. Open Ledger Desk in this browser and unlock your books, then ask again\./);
  await ai.waitForFunction(() => /I did not get the numbers from your books\./.test([...document.querySelectorAll('.msg.ai .bub')].at(-1).textContent));
  assert.deepEqual(W.tool, { id: 'ans' + W.asked, n: 1, ok: false, why: 'closed' });
  for (const r of W.reqs.slice(from).filter(x => x.path === '/api/tai/tool')) assert.ok(!figures.test(r.body));   // (the chat itself now holds the answer the person approved earlier)
  await shot(ai, '5-not-available-computer');
  await ai.setViewportSize({ width: 390, height: 844 }); await toCard('.tbk[data-tbk="closed"]'); await shot(ai, '5-not-available-phone'); await ai.setViewportSize({ width: 1280, height: 800 });
  await ai.evaluate(() => document.querySelector('#appsBtn').click()); await ai.waitForFunction(() => /Open Ledger Desk and unlock your books in this browser to use it/.test((document.querySelector('#appsdlg [data-own="books"]') || {}).textContent || ''));
  assert.deepEqual(W.errors || [], []);
});
