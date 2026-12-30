// Ledger Desk browser test: "How busy is the AI computer?" (ledger/app/gauge.js). Starts the real website Worker in Node, signs in, a pretend
// AI computer holds its jobs when asked to. Everything is made up. Run (from the repo folder):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/gauge-e2e.mjs [screenshot-folder]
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

// the pretend AI computer: the new program (load: true), with jobs held until let go
const AI = { held: [], ws: null };
const startAI = async (status = { load: true }) => {
  const ws = AI.ws = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
  await new Promise(r => ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true, ...status } })); setTimeout(r, 200); }));
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.t === 'load') return ws.send(JSON.stringify({ t: 'load', id: m.id, data: { gpu: AI.held.length ? 96 : 3, vramUsedGB: 9.4, vramTotalGB: 15.9, cpu: AI.held.length ? 34 : 4, ramUsedGB: 14.2, ramTotalGB: 31.8, models: ['qwen2.5:7b'] } }));
    if (m.t === 'job') AI.held.push(() => ws.send(JSON.stringify({ t: 'done', id: m.id, result: { answer: 'ok', results: [] } })));
  });
};
const stopAI = async () => { AI.ws.close(); AI.held = []; await sleep(300); };
const letGo = async () => { AI.held.splice(0).forEach(f => f()); await sleep(200); };
await startAI();

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
let page, asked = 0;
const ready = p => p.waitForFunction(() => window.ledgerDeskApp && window.LedgerGauge && window.LedgerAI && window.ledgerDesk && window.ledgerDesk.ready, null, { timeout: 30000 });
async function device(opts) {
  const context = await browser.newContext(Object.assign({ colorScheme: 'dark', viewport: { width: 1280, height: 860 } }, opts));
  const p = await context.newPage(); p.on('pageerror', e => errors.push(e.message)); p.on('request', r => { if (r.url().includes('/api/ai/load')) asked++; });
  await p.goto(h.url + '/books/login?next=/books/');
  await p.locator('#user').fill('pat@example.com'); await p.locator('#pw').fill(PW); await p.locator('#go').click();
  await ready(p); return p;
}
const openChat = (p = page) => p.evaluate(() => { const L = window.ledgerDeskApp; L.viewState.ai.tab = 'ask'; L.go('ai'); });
const now = () => { if (ledger.ai.load) ledger.ai.load.at -= 10000; return page.evaluate(() => window.LedgerGauge.refresh()); };
const chip = () => page.locator('.lg-chip');
const panel = () => page.locator('#lgPanel');
const chipText = async () => (await chip().innerText()).replace(/\s+/g, ' ').trim();
const waitChip = re => page.waitForFunction(s => new RegExp(s).test((document.querySelector('.lg-chip') || {}).innerText || ''), re.source, { timeout: 25000 }).then(() => true, () => false);
const shot = async name => { if (!OUT) return; await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; }); await page.waitForTimeout(500); await page.screenshot({ path: path.join(OUT, name + '.png') }); };
// lowest contrast of the words in the chip and the open panel against what is behind them
const contrast = () => page.evaluate(() => {
  const rgb = c => { const m = c.match(/[\d.]+/g).map(Number); return m; };
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const behind = el => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length < 4 || c[3] > .9) return c; } return [255, 255, 255]; };
  let low = 99, where = '';
  for (const root of document.querySelectorAll('.lg-chip, #lgPanel:not([hidden])')) for (const el of [root, ...root.querySelectorAll('*')]) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const a = lum(rgb(getComputedStyle(el).color)), b = lum(behind(el)), r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    if (r < low) { low = r; where = el.textContent.slice(0, 40); }
  }
  return { low: Math.round(low * 100) / 100, where };
});
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
// jobs from this browser and from somewhere else
const mine = q => page.evaluate(q => { window.__jobs = window.__jobs || []; window.__jobs.push(window.ledgerServer.post('/api/ai/ask', { question: q }).catch(e => e.message)); }, q);
const hotel = () => ledger.aiCall('/api/ai/ask', { question: 'SECRET GUEST' }, undefined, { app: 'hotel' }).catch(() => {});
const other = () => ledger.aiCall('/api/ai/check', { image: 'x' }, undefined, { user: 'someone@example.com' }).catch(() => {});

try {
  page = await device();
  await page.evaluate(async () => { const L = window.ledgerDeskApp; L.S.company = 'Sample Inn LLC'; L.save(); await window.ledgerServer.flushed(); });
  await openChat();
  ok(await waitChip(/AI: Off/), 'AI not turned on for the company: the chip says Off');
  await chip().click();
  ok(/turned off for this company/.test(await panel().innerText()) && !(await panel().locator('.lg-row, .lg-job').count()), 'its panel only says so: no numbers, no jobs');
  await page.keyboard.press('Escape');
  await page.evaluate(async () => { await window.ledgerServer.post('/api/me/ai-use', { file: window.ledgerServer.current().file, on: true }); });
  await page.reload(); await ready(page); await openChat();

  ok(await waitChip(/AI: Free/), 'free: "AI: Free"');
  ok(await page.evaluate(() => { const c = document.querySelector('.lg-chip'), m = document.querySelector('.ac-head .ac-more'); const a = c.getBoundingClientRect(), b = m.getBoundingClientRect(); return !!c.closest('.ac-head') && a.right <= b.left && Math.abs((a.top + a.bottom) - (b.top + b.bottom)) < 4 && a.height >= 44; }), 'at the top of the chat, next to More tools, big enough to tap');
  const status = await page.locator('.ac-status').innerText();
  ok(/run by the person who runs this website/.test(status) && /only what each AI request needs is sent to it/.test(status) && !/Ready|busy with/.test(status), 'the line under the title keeps the privacy words and no longer says ready/busy');
  ok(await chip().getAttribute('aria-label') === 'How busy is the AI computer: Free' && await chip().getAttribute('aria-expanded') === 'false', 'the chip has words for a screen reader');
  let c = await contrast(); ok(c.low >= 4.5, 'dark: chip contrast ' + c.low);
  await shot('gauge-1-free');

  // ---------- keyboard ----------
  await chip().focus(); await page.keyboard.press('Enter');
  ok(await panel().isVisible() && await chip().getAttribute('aria-expanded') === 'true' && await page.evaluate(() => document.activeElement.id === 'lgPanel'), 'Enter opens the panel and the focus goes to it');
  ok(await panel().getAttribute('role') === 'dialog' && await panel().getAttribute('aria-labelledby') === 'lgTitle' && /Nothing is running/.test(await panel().innerText()), 'a named dialog that says nothing is running');
  await page.keyboard.press('Escape');
  ok(!(await panel().isVisible()) && await page.evaluate(() => document.activeElement.classList.contains('lg-chip')), 'Escape closes it and the focus is back on the chip');
  await page.evaluate(() => window.ledgerDeskApp.render());
  ok(await page.evaluate(() => document.activeElement.classList.contains('lg-chip')), 'drawing the chat again keeps the focus on the chip');

  // ---------- busy, then waiting ----------
  await mine('one'); await sleep(200); await now();
  ok(await waitChip(/AI: Busy$/) && await chipText() === 'AI: Busy', 'one job: "AI: Busy"');
  await chip().click();
  let text = await panel().innerText();
  ok(/Answering a question \(yours\)/.test(text) && /working on one job/.test(text) && /Waiting in line\s*nobody/.test(text), 'the panel says it is yours, nobody waits');
  await chip().click(); ok(!(await panel().isVisible()), 'pressing the chip again closes it');
  other(); await sleep(100); hotel(); await sleep(100); await now();
  ok(await waitChip(/AI: Busy · 2 waiting/), 'two more: "AI: Busy · 2 waiting"');
  await chip().click(); await sleep(300); text = await panel().innerText();
  ok(/Reading a check \(another person\)/.test(text) && /Hotel Desk question/.test(text) && !/Hotel Desk question \(/.test(text), 'others only as a kind of job');
  ok(!/someone@|SECRET|Sample Inn/.test(text), 'no names, words or companies');
  ok(/Graphics use\s*96%/.test(text) && /Graphics memory\s*9 of 16 GB/.test(text) && /Processor\s*34%/.test(text) && /Memory\s*14 of 32 GB/.test(text) && /Model loaded now: qwen2\.5:7b/.test(text) && /Look up payees: off/.test(text), 'bars, model and the Mac line');
  ok(await panel().locator('[role="progressbar"]').count() === 4, 'four progress bars for a screen reader');
  c = await contrast(); ok(c.low >= 4.5, 'dark: busy panel contrast ' + c.low + ' ' + c.where);

  // redrawing the chat keeps the panel, the typed words and the scroll
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.ledgerDeskApp.viewState.ai.chat = Array.from({ length: 30 }, (_, i) => ({ role: 'assistant', text: 'Line ' + i, n: i + 1 })); window.ledgerDeskApp.render(); });
  await page.locator('#askQ').fill('half typed words');
  await page.evaluate(() => { document.querySelector('#chat').scrollTop = 40; });
  await chip().click();
  await page.evaluate(() => window.ledgerDeskApp.render()); await now();
  ok(await panel().isVisible() && await page.locator('#askQ').inputValue() === 'half typed words' && await page.evaluate(() => document.querySelector('#chat').scrollTop) === 40, 'redrawing the chat: panel open, words kept, scroll not moved');
  await shot('gauge-2-busy-panel');
  await page.locator('.ac-note').click();
  ok(!(await panel().isVisible()), 'a click elsewhere closes it');

  // ---------- how often it asks ----------
  asked = 0; await sleep(11000); const closed = asked;
  await chip().click(); asked = 0; await sleep(11000); const opened = asked; await page.keyboard.press('Escape');
  ok(closed <= 1 && opened >= 2 && opened <= 4, 'asks about every 15 s closed (' + closed + ' in 11 s) and every 5 s open (' + opened + ')');
  await page.evaluate(() => window.ledgerDeskApp.go('dashboard')); await sleep(400); asked = 0; await sleep(16000);
  ok(asked === 0 && !(await chip().count()), 'not on the chat: no asking at all');
  await openChat();

  // ---------- off, and the old program ----------
  await letGo(); await letGo(); await letGo(); await now();
  ok(await waitChip(/AI: Free/), 'all done: Free again');
  await stopAI(); await now();
  ok(await waitChip(/AI: Off/), 'AI computer off: "AI: Off"');
  await chip().click();
  ok(/off or cannot be reached/.test(await panel().innerText()) && !(await panel().locator('.lg-row').count()), 'it says so, without numbers');
  c = await contrast(); ok(c.low >= 4.5, 'dark: off contrast ' + c.low + ' ' + c.where);
  await page.keyboard.press('Escape');
  await startAI({}); await now(); await waitChip(/AI: Free/); await chip().click(); await sleep(300); text = await panel().innerText();
  ok(!(await panel().locator('.lg-row').count()) && !/Model loaded|No model/.test(text) && /Graphics numbers come after the AI PC program is updated/.test(text), 'old program: no bars, nothing about a model, one quiet line for the site owner');
  await page.keyboard.press('Escape');
  await stopAI(); await startAI();

  // ---------- phone, light theme ----------
  await page.context().close();
  page = await device({ viewport: { width: 390, height: 780 }, colorScheme: 'light', hasTouch: true, isMobile: true });
  await openChat(); await now();
  ok(await waitChip(/Free/) && await chipText() === 'Free', 'phone: the ring and one word');
  const row = () => page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), a = r('.ac-head h1'), c = r('.lg-chip'), m = r('.ac-head .ac-more'), mid = x => x.top + x.height / 2; return { fits: a.right <= c.left + 1 && c.right <= m.left + 1 && m.right <= innerWidth, row: Math.abs(mid(c) - mid(m)) < 4 && Math.abs(mid(a) - mid(m)) < 8, title: a.height < 34 }; });
  let f = await row(); ok(f.fits && f.row && f.title && !(await sideways()), 'phone: title, gauge and More tools on one row ' + JSON.stringify(f));
  c = await contrast(); ok(c.low >= 4.5, 'light: chip contrast ' + c.low);
  await mine('two'); await sleep(200); other(); await sleep(100); await now(); await waitChip(/Busy/);
  f = await row(); ok(f.fits && f.row && await chipText() === 'Busy', 'phone, waiting: still one word, still fits');
  c = await contrast(); ok(c.low >= 4.5, 'light: waiting chip contrast ' + c.low);
  await shot('gauge-3-phone');
  await chip().tap(); await sleep(300);
  const box = await panel().boundingBox();
  ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 780 && !(await sideways()), 'phone: the panel is inside the screen');
  c = await contrast(); ok(c.low >= 4.5, 'light: panel contrast ' + c.low + ' ' + c.where);
  await shot('gauge-phone-panel');
  await page.keyboard.press('Escape'); ok(!(await panel().isVisible()), 'Escape closes it on the phone too');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  c = await contrast(); ok(c.low >= 4.5, 'dark chosen on a light phone: contrast ' + c.low);
  await letGo(); await letGo(); await now(); await waitChip(/Free/);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  c = await contrast(); ok(c.low >= 4.5, 'light: free contrast ' + c.low);
  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
} catch (e) { console.log('FAIL ' + (e.stack || e.message)); fails++; }
await browser.close(); AI.ws.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
