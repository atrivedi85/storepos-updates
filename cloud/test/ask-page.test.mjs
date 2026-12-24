// Run:  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs --test cloud/test/ask-page.test.mjs   (after bash cloud/build-public.sh)
// "✨ Ask" on the real Back Office page in a real browser, computer and phone width, with a pretend AI and made-up data.
// ASK_SHOTS=<folder> also saves the pictures.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { startWorld } from './ask-fake.mjs';
// GitHub's safety check has no browser: these are then skipped (as other browser checks are), never failed, so publishing is not blocked.
let chromium = null;
try { chromium = createRequire('/opt/npm-tools/node_modules/')('playwright').chromium; if (!fs.existsSync(chromium.executablePath())) chromium = null; } catch (e) { chromium = null; }
const skip = chromium ? false : 'no browser here';
const SHOTS = process.env.ASK_SHOTS || '';

const PAYOUT = 'Add a cash payout: 120 dollars to the plumber at North, today';
const S = {
  'Cash in this month, by hotel': { do: 'money', what: 'all', when: 'month', by: 'hotel' },
  'Compare payouts this month and last month': { do: 'money', what: 'payouts', when: 'month', compare: 'lastmonth' },
  [PAYOUT]: { do: 'payout', amount: '120', payee: 'plumber', hotel: 'H1', when: 'today', kind: 'people' },
};
let w, boss, browser, today;
before(async () => {
  if (skip) return;
  today = new Date().toISOString().slice(0, 10);
  w = await startWorld(S);
  boss = await w.person('boss', 'Demo Owner', { admin: true, apps: { ai: true } });
  await fetch(w.h.url + '/hotel/api/auth/setup-needed'); const D = w.h.inst('hotel|directory').dir;
  for (const [id, name] of [['h1', 'North Sample Inn'], ['h2', 'South Sample Inn']]) D.sql.exec('INSERT INTO d_hotels(id,data) VALUES(?,?)', id, JSON.stringify({ id, name, status: 'active', tz: 'America/Chicago' }));
  for (const [name, hotel] of [['North', 'h1'], ['South', 'h2']]) await boss.ok('POST', '/api/bo/place', { name, hotel, openDay: today.slice(0, 4) + '-01-01', openCash: '500' });
  const places = (await boss.ok('GET', '/api/bo/me')).places;
  for (const [i, id] of ['h1', 'h2'].entries()) {
    await boss.ok('GET', '/api/bo/book?place=' + places[i].id + '&from=' + today + '&to=' + today);
    const core = w.h.inst('hotel|h:' + id).core; core.setKv('config', { ...core.cfg(), name: id, bdate: today });
    for (const [code, amt] of [['CA', -84250 * (i + 1)], ['VI', -212000 * (i + 1)]]) core.sql.exec('INSERT INTO lines(res,bdate,at,code,descr,comment,amount,user) VALUES(1,?,?,?,?,?,?,?)', today, 1, code, code, '', amt, 'Desk');
  }
  await w.startAI(boss);
  browser = await chromium.launch({ args: ['--no-sandbox'] });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
});
after(async () => { if (browser) await browser.close(); if (w) await w.stop(); });

async function open(path, phone, errors) {
  const ctx = await browser.newContext({ timezoneId: 'UTC', ...(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 860 } }) });
  await ctx.addCookies(Object.entries(boss.jar).map(([name, value]) => ({ name, value, url: w.h.url })));
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(w.h.url + path); await page.waitForSelector('#askBtn', { timeout: 15000 });
  return page;
}
const ask = async (page, text) => { if (await page.locator('#askPanel').isHidden()) await page.click('#askBtn'); await page.fill('#askText', text); await page.click('#askGo'); };
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: SHOTS + '/' + name }); } };
const fits = page => page.evaluate(() => { const p = document.querySelector('#askPanel'), o = document.querySelector('#askOut'), t = o.querySelector('.ask-tbl'); return document.documentElement.scrollWidth <= innerWidth && (p.hidden || (p.getBoundingClientRect().right <= innerWidth + 0.5 && o.scrollWidth <= o.clientWidth && (!t || t.scrollWidth <= t.clientWidth + 1))); });
const bigEnough = page => page.evaluate(() => [...document.querySelectorAll('#askPanel button, #askBtn')].filter(b => b.offsetParent || b.id === 'askBtn').filter(b => b.getClientRects().length).every(b => b.getBoundingClientRect().height >= 44));

for (const phone of [false, true]) {
  const size = phone ? 'phone' : 'computer';
  test('Back Office on a ' + size + ': answers, payout card, Yes, Undo', { skip }, async () => {
    const errors = [], page = await open('/office/', phone, errors);
    await ask(page, 'Cash in this month, by hotel'); await page.waitForSelector('#askOut .ask-tbl');
    assert.match(await page.textContent('#askOut'), /\$2,527\.50/); assert.ok(await fits(page), 'no sideways scroll'); assert.ok(await bigEnough(page));
    await shot(page, phone ? 'officeask-phone.png' : 'officeask-1.png');
    await ask(page, 'Compare payouts this month and last month'); await page.waitForSelector('#askOut th:text("Difference")'); assert.ok(await fits(page), 'the compare table fits');
    const live = () => w.L.rows('SELECT COUNT(*) n FROM bo_entry WHERE void=0')[0].n, n = live();
    await ask(page, PAYOUT); await page.waitForSelector('.ask-yes'); assert.equal(live(), n); assert.ok(await fits(page)); assert.ok(await bigEnough(page));
    await shot(page, phone ? 'officeask-phone-payout.png' : 'officeask-2-payout.png');
    await page.evaluate(() => { const y = document.querySelector('.ask-yes'); y.click(); y.click(); });
    await page.waitForSelector('.ask-msg.ask-ok'); assert.equal(live(), n + 1);
    await page.click('.ask-acts button:has-text("Undo")'); await page.waitForSelector('.ask-msg:has-text("Undone")'); assert.equal(live(), n);
    await page.click('.ask-x'); assert.ok(await page.locator('#askPanel').isHidden()); assert.ok(await page.locator('#askBtn').isVisible());
    assert.deepEqual(errors, []); await page.context().close();
  });
}
test('the microphone button shows only when there is a microphone and the speech reader is on', { skip }, async () => {
  const b2 = await chromium.launch({ args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    const ctx = await b2.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] });
    await ctx.addCookies(Object.entries(boss.jar).map(([name, value]) => ({ name, value, url: w.h.url })));
    const page = await ctx.newPage(); let can = false;
    await page.route('**/api/bo/ask/voice', r => (r.request().method() === 'GET' ? r.fulfill({ json: { can } }) : r.fulfill({ json: { text: 'Cash in this month, by hotel' } })));
    await page.goto(w.h.url + '/office/'); await page.click('#askBtn'); await page.waitForTimeout(500); assert.ok(await page.locator('#askMic').isHidden(), 'speech reader off');
    can = true; await page.click('.ask-x'); await page.click('#askBtn'); await page.waitForSelector('#askMic:visible');
    await page.click('#askMic'); await page.waitForSelector('#askMic.on'); await page.waitForTimeout(1200); await page.click('#askMic');
    await page.waitForSelector('#askOut .ask-tbl', { timeout: 15000 }); assert.equal(await page.inputValue('#askText'), 'Cash in this month, by hotel', 'the words are shown');
  } finally { await b2.close(); }
});
