// Browser check: nothing about a company is sent to the AI computer without a yes; the switch in Company & Backup; the message when off.
// Run:  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/ai-consent-e2e.mjs   (made-up data; SHOTS=folder to keep pictures)
import { start } from '../../cloud/test/harness.mjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = createRequire(import.meta.url)('playwright');
const WebSocket = require('ws');
globalThis.window = globalThis;
await import('../app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery', OUT = process.env.SHOTS || '';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const h = await start(); await fetch(h.url + '/api/setup-needed');
const L = h.inst('ledger|main');
{ const nv = await V.newVault(PW), u = { username: 'pat@example.com', email: 'pat@example.com', name: 'Pat Sample', admin: true, created: new Date().toISOString(), noCopy: { at: 'fixture' }, vault: nv.vault };
  L.setPw(u, await V.authFor(u.username, PW)); L.setRec(u, await V.recAuthFor(u.username, nv.recovery)); L.saveUser(u); }
const AIKEY = crypto.randomBytes(32).toString('hex');
{ const C = L.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); L.setCfg(C); }
const jobs = [];
const ai = new WebSocket(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
await new Promise(r => ai.on('open', () => { ai.send(JSON.stringify({ t: 'status', status: { ok: true, hasText: true, hasVision: true, transcribe: true } })); setTimeout(r, 200); }));
ai.on('message', raw => { const m = JSON.parse(raw); if (m.t !== 'job') return; jobs.push(m.path); ai.send(JSON.stringify({ t: 'done', id: m.id, result: { answer: 'A made-up answer.', results: [] } })); });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1200, height: 860 }, colorScheme: 'light' })).newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const sentAi = []; page.on('request', r => { const u = new URL(r.url()); if (r.method() === 'POST' && /^\/api\/ai\//.test(u.pathname)) sentAi.push(u.pathname); });
const shot = async name => { if (OUT) await page.screenshot({ path: path.join(OUT, name + '.png') }); };
const go = v => page.evaluate(v => window.ledgerDeskApp.go(v), v);
const toastGone = () => page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; });

try {
  await page.goto(h.url + '/books/login?next=/books/');
  await page.fill('#user', 'pat@example.com'); await page.fill('#pw', PW); await page.click('#go');
  await page.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI, null, { timeout: 30000 });
  await page.evaluate(async () => { const L = window.ledgerDeskApp, id = n => L.S.accounts.find(a => a.name === n).id; L.S.company = 'Sample Bakery LLC';
    L.S.txns.push({ id: 't1', date: L.today(), payee: 'SAMPLE FLOUR CO', amount: -96, accountId: id('Business Checking'), categoryId: id('Uncategorized Expense'), source: 'qbo' }); L.save(); await window.ledgerServer.flushed(); });

  // ---------- not asked yet ----------
  await go('ai'); await page.evaluate(() => { window.ledgerDeskApp.viewState.ai.tab = 'ask'; window.ledgerDeskApp.render(); });
  await page.fill('#askQ', 'How much did I spend on flour?'); await page.click('[data-act="aiAsk"]');
  await page.locator('dialog.aic').waitFor();
  ok(/What is sent/.test(await page.locator('dialog.aic').innerText()) && /run by the person who runs this website/.test(await page.locator('dialog.aic').innerText()), 'the sheet says what is sent and whose computer reads it');
  ok(sentAi.length === 0 && jobs.length === 0, 'nothing is sent while it is asking');
  await shot('privfix-consent-sheet');
  await page.click('dialog.aic [data-v="no"]');
  await page.waitForTimeout(200);
  ok(sentAi.length === 0 && await page.inputValue('#askQ') === 'How much did I spend on flour?', 'Not now: nothing sent, the question is still there');

  // ---------- off: every way in ----------
  await page.click('[data-act="aiAsk"]'); await page.locator('dialog.aic').waitFor();
  ok(/AI is turned off for this company/.test(await page.locator('dialog.aic').innerText()), 'off: a plain message with a link to turn it on');
  await shot('privfix-ai-off');
  await page.click('dialog.aic [data-v="close"]');
  const tried = await page.evaluate(async () => {
    const L = window.ledgerDeskApp, out = [];
    for (const p of ['categorize', 'ask', 'check', 'explain', 'review', 'document', 'statement-page', 'transcribe', 'train-books']) {
      try { await window.ledgerServer.post('/api/ai/' + p, {}); out.push(p + ' WENT'); } catch (e) { if (!e.aiOff) out.push(p + ' ' + e.message); }
    }
    const checks = await window.LedgerAfterPdfImport(new File(['%PDF-1.4'], 'made-up.pdf', { type: 'application/pdf' }));
    return { out, checks };
  });
  ok(tried.out.length === 0 && sentAi.length === 0 && jobs.length === 0, 'with AI off no AI request leaves the browser, including the automatic check reading ' + tried.out.join('; '));
  await toastGone(); await page.evaluate(() => window.ledgerDeskApp.render());
  ok(/AI is turned off for this company/.test(await page.locator('#main').innerText()), 'the AI page says it is off');
  await shot('privfix-ai-off-page');

  // ---------- Company & Backup switch ----------
  await go('settings'); await page.locator('#aicUse').waitFor();
  ok(!(await page.isChecked('#aicUse')), 'the switch shows off');
  await page.locator('#aicBox').scrollIntoViewIfNeeded(); await shot('privfix-settings-off');
  await page.check('#aicUse'); await page.locator('dialog.aic').waitFor(); await page.click('dialog.aic [data-v="yes"]');
  await page.waitForFunction(() => { const c = document.getElementById('aicUse'); return c && c.checked && /On for/.test(document.getElementById('aicBox').textContent); });
  await page.locator('#aicBox').scrollIntoViewIfNeeded(); await shot('privfix-settings-on');
  await page.reload(); await page.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI, null, { timeout: 30000 });
  await go('ai'); await page.evaluate(() => { window.ledgerDeskApp.viewState.ai.tab = 'ask'; window.ledgerDeskApp.render(); });
  await page.fill('#askQ', 'How much did I spend on flour?'); await page.click('[data-act="aiAsk"]');
  await page.getByText('A made-up answer.').waitFor();
  ok(sentAi.join() === '/api/ai/ask' && !(await page.locator('dialog.aic').count()), 'allowed: remembered after a reload, not asked again');
  await go('settings'); await page.locator('#aicUse').waitFor(); await page.uncheck('#aicUse');
  await page.waitForFunction(() => /Off for/.test(document.getElementById('aicBox').textContent));
  ok(true, 'turned off again from Company & Backup');

  // ---------- phone, dark ----------
  await page.emulateMedia({ colorScheme: 'dark' }); await page.setViewportSize({ width: 390, height: 844 }); await page.reload();
  await page.waitForFunction(() => window.ledgerDeskApp && window.LedgerAI, null, { timeout: 30000 });
  await page.evaluate(() => { window.LedgerAI.ready(); }); await page.locator('dialog.aic').waitFor(); await shot('privfix-phone-ai-off');
  await page.click('dialog.aic [data-v="on"]'); await page.getByRole('heading', { name: 'What is sent' }).waitFor(); await shot('privfix-phone-consent-sheet');
  await page.click('dialog.aic [data-v="no"]');
  await go('settings'); await page.locator('#aicUse').waitFor(); await page.locator('#aicBox').scrollIntoViewIfNeeded(); await shot('privfix-phone-settings');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: no sideways scroll');
  ok(errors.length === 0, 'no errors on the page: ' + errors.join(' | '));
} catch (e) { console.log('FAIL ' + e.message); fails++; }
await browser.close(); ai.close(); h.close();
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
