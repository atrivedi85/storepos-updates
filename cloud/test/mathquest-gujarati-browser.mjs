// Run:  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node cloud/test/mathquest-gujarati-browser.mjs [picture-folder]
// Plays every Gujarati game in Math Quest to the end in a real browser, checks stars are kept, and checks the voice choice.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright');
const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site'), SHOTS = process.argv[2] || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { let p = new URL(q.url, 'http://x').pathname; if (p.endsWith('/')) p += 'index.html'; const f = path.join(SITE, path.normalize(p)); if (!f.startsWith(SITE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port, problems = [];
const browser = await chromium.launch({ args: ['--no-sandbox'] });
async function open(init) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.on('pageerror', e => problems.push('page error: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('request', q => { const u = q.url(); if (!u.startsWith('data:') && (!u.startsWith(origin) || u.includes('/api/'))) problems.push('not allowed request: ' + u); });
  if (init) await page.addInitScript(init);
  await page.goto(origin + '/math/');
  await page.click('[data-act=start]'); await page.fill('#nm', 'Maya'); await page.click('[data-act=age][data-arg="7"]'); await page.click('button[type=submit]'); await page.click('[data-act=skipTut]');
  return page;
}
const over = page => page.locator('.res').count();
const go = async (page, step, game) => { await page.evaluate(([s, g]) => { MQ.act.gujStep(s); MQ.act.gujPlay(g); }, [step, game]); await page.waitForTimeout(500); };
const bots = {
  taps: async page => { await page.evaluate(() => { const e = document.querySelector('.groot [data-ok="1"]:not([disabled])'); if (e) e.click(); }); },
  memory: async page => { await page.evaluate(() => { const c = [...document.querySelectorAll('.groot button')].filter(b => !b.disabled); window.__k = (window.__k || 0) + 1; const e = document.querySelector('.groot [data-ok="1"]') || c[window.__k % c.length]; if (e) e.click(); }); },
  train: async page => { await page.evaluate(() => { const e = document.querySelector('.groot [data-ok="1"]:not([disabled])') || [...document.querySelectorAll('.groot button')].find(b => /Next|Go|Play|Ready|Start/i.test(b.textContent) && !b.disabled); if (e) e.click(); }); },
  basket: async page => {
    const to = await page.evaluate(() => { const r = document.querySelector('.groot'), want = r.dataset.want || (r.querySelector('[data-want]') || { dataset: {} }).dataset.want, all = [...r.querySelectorAll('[data-id]')].map(e => { const b = e.getBoundingClientRect(); return { ok: e.dataset.id === want, x: b.left + b.width / 2, y: b.top }; }).filter(o => o.y > 0).sort((a, b) => b.y - a.y); const f = r.getBoundingClientRect(); const good = all[0]; return { x: !good ? null : good.ok ? good.x : good.x < f.left + f.width / 2 ? f.right - 40 : f.left + 40, y: f.bottom - 90 }; });
    if (to.x !== null) { await page.mouse.move(to.x, to.y); await page.mouse.down(); await page.mouse.move(to.x + 1, to.y); await page.mouse.up(); }
  },
  battle: async page => { await page.evaluate(() => { const b = window.__q; const e = b && document.querySelector(`.choice[data-arg="${b.correct}"]`); if (e && !e.disabled) e.click(); }); },
  trace: async page => {
    const next = page.locator('.groot button:has-text("Next"):visible, .groot button:has-text("Finish"):visible');
    if (await next.count()) return void await next.first().click().catch(() => {});
    // color inside the letter only, line by line, the way a careful child would
    const runs = await page.evaluate(() => {
      const c = [...document.querySelectorAll('.groot canvas')].sort((a, b) => b.width - a.width)[0], g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data, r = c.getBoundingClientRect(), out = [], gap = c.height / 26;
      const ink = (x, y) => d[(Math.round(y) * c.width + Math.round(x)) * 4 + 3] > 20;
      for (let y = gap; y < c.height; y += gap) for (let x = 0, from = -1; x <= c.width; x += 2) { const on = x < c.width && ink(x, y); if (on && from < 0) from = x; if (!on && from >= 0) { if (x - from > 6) out.push([r.left + from / c.width * r.width, r.left + (x - 2) / c.width * r.width, r.top + y / c.height * r.height]); from = -1; } }
      return out;
    });
    for (const [a, b, y] of runs) { const pad = Math.min(12, (b - a) / 2); await page.mouse.move(a + pad, y); await page.mouse.down(); await page.mouse.move(b - pad + 0.5, y, { steps: 3 }); await page.mouse.up(); if (await next.count()) break; }
    if (SHOTS) await page.screenshot({ path: SHOTS + '/trace-drawn.png' });
  }
};
async function play(page, step, game, bot, wait) {
  await go(page, step, game);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${game}.png` });
  const t = Date.now();
  while (!(await over(page))) { if (Date.now() - t > 150000) throw new Error(step + ' ' + game + ' never ended'); await bots[bot](page); await page.waitForTimeout(wait || 250); }
  const k = await page.evaluate(([s, g]) => MQ.me().guj.stars[s + '|' + g], [step, game]);
  assert.ok(k >= 1 && k <= 3, game + ' stars ' + k); if (game === 'trace') assert.equal(k, 3, 'drawing inside the letter earns 3 stars'); console.log(step, game, k + ' stars', Math.round((Date.now() - t) / 1000) + 's');
}
try {
  const page = await open();
  await page.click('[data-act=guj]');
  for (const [s, g, b, w] of [['L1', 'hunt', 'taps'], ['L1', 'kites', 'taps'], ['C1', 'kites', 'taps'], ['L2', 'build', 'taps', 400], ['T:fruit', 'build', 'taps', 400], ['N1', 'memory', 'memory', 500], ['L3', 'train', 'train', 400], ['T:birds', 'basket', 'basket', 120], ['L1', 'trace', 'trace', 400], ['N2', 'trace', 'trace', 400]]) await play(page, s, g, b, w);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mathquest.v1')).players[0].guj.stars);
  assert.ok(Object.keys(saved).length >= 9, 'stars are kept on the device');
  await page.reload(); await page.click('[data-act=start]'); await page.click('[data-act=choose]'); await page.click('[data-act=guj]');
  assert.match(await page.locator('.gstep').first().innerText(), /[1-9]\d* \/ \d+/);
  // monster battle, won with right answers and lost with wrong ones
  await page.evaluate(() => { MQ.act.gujStep('L1'); const f = MQ.fight; MQ.fight = (r, s, t, g) => { const make = g.make; g.make = b => (window.__q = make(b)); f(r, s, t, g); }; });
  await play(page, 'L1', 'battle', 'battle', 300);
  await go(page, 'T:pets', 'battle');
  for (let i = 0; i < 3; i++) { await page.waitForTimeout(400); await page.evaluate(() => document.querySelector(`.choice[data-arg="${(window.__q.correct + 1) % 4}"]`).click()); await page.waitForTimeout(500); await page.click('[data-act=next]'); await page.waitForTimeout(300); }
  assert.match(await page.locator('.res').innerText(), /Good try/);
  await page.click('[data-act=gujBack]'); await page.click('[data-act=guj]'); await page.click('[data-act=home]');
  await page.click('[data-act=map]'); await page.click('.node[data-arg="1-1"]'); await page.click('[data-act=fight]');
  assert.equal(await page.locator('.choice').count(), 4, 'the math battle still works afterwards');
  await page.close();
  // voices: Gujarati first, then Hindi in Hindi letters, else quiet and no "tap what you hear"
  for (const [langs, want] of [[['en-US', 'hi-IN', 'gu-IN'], 'gu-IN|ક. કમળ'], [['en-US', 'hi-IN'], 'hi-IN|क. कमळ'], [['en-US'], null]]) {
    const p = await open(`window.__said=[];const L=${JSON.stringify(langs)};class U{constructor(t){this.text=t}};Object.defineProperty(window,'SpeechSynthesisUtterance',{value:U});Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>L.map(l=>({lang:l,name:l})),speak:u=>window.__said.push(u.lang+'|'+u.text),cancel(){},addEventListener(){}}});`);
    await p.evaluate(() => { MQ.act.gujStep('L1'); window.__said.length = 0; document.querySelector('.gcard').click(); });
    assert.equal((await p.evaluate(() => window.__said[0])) || null, want);
    await p.close();
  }
} catch (e) { problems.push(String(e.stack || e)); } finally { await browser.close(); server.close(); }
if (problems.length) { console.error('PROBLEMS:\n' + [...new Set(problems)].join('\n')); process.exit(1); }
console.log('Gujarati play-through: all good');
