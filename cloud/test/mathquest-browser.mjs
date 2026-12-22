// Run:  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers flock /home/claude/locks/browser.lock node cloud/test/mathquest-browser.mjs [picture-folder]
// Plays Math Quest (cloud/site/math) in a real browser: new player, practice fight, win, lose, treasure box, shop, boss,
// typed answers, two-player duel; at phone, tablet and desktop sizes. Fails on any console error, any server call,
// any request to another site, or anything wider than the screen.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright');

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site');
const SHOTS = process.argv[2] || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(SITE, path.normalize(p));
  if (!f.startsWith(SITE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port, URL0 = origin + '/math/';
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const problems = [];

async function open(w, h, extra = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, ...extra });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${w}x${h} console ${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`${w}x${h} page error: ${e.message}`));
  page.on('request', q => { const u = q.url(); if (u.startsWith('data:')) return; if (!u.startsWith(origin) || u.includes('/api/')) problems.push('not allowed request: ' + u); });
  page.on('response', s => { if (s.status() >= 400) problems.push('missing file: ' + s.url()); });
  await page.goto(URL0);
  await spy(page);
  return { ctx, page };
}
/* remembers each question the game makes, so the test can answer it (the questions themselves have their own tests) */
const spy = page => page.evaluate(() => { const make = window.MQQuestions.make; window.__qs = []; window.MQQuestions.make = (...a) => { const q = make(...a); window.__qs.push(q); return q; }; });
const count = page => page.evaluate(() => window.__qs.length);
const lastQ = page => page.evaluate(() => window.__qs[window.__qs.length - 1]);
const tap = (page, sel) => page.locator(sel).first().click();
const pause = (page, ms) => page.waitForTimeout(ms);

async function shot(page, name, size) {
  const wide = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('#app *, #over *')) {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      if (el.closest('.arena, .node')) continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > innerWidth + 1 || r.left < -1)) out.push(el.tagName + '.' + el.getAttribute('class') + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    }
    return out.slice(0, 5);
  });
  if (wide.length) problems.push(`${size} ${name}: wider than the screen: ${wide.join(' | ')}`);
  if (SHOTS) { await pause(page, 450); await page.screenshot({ path: path.join(SHOTS, `${size}-${name}.png`) }); }
}
/* every answer button must be on screen without scrolling */
async function fits(page, what) {
  const low = await page.evaluate(() => Array.from(document.querySelectorAll('#app .choice, #app .key, #app .power')).filter(e => e.getBoundingClientRect().bottom > innerHeight + 1).length);
  if (low) problems.push(what + ': ' + low + ' buttons are below the bottom of the screen');
}
async function answer(page, right) {
  await pause(page, 300);
  const q = await lastQ(page), n = await count(page);
  if (q.type === 'type') {
    const text = right ? String(q.answer).replace(/,/g, '') : (String(q.answer) === '1' ? '2' : '1');
    for (const ch of text) await tap(page, `[data-act=key][data-arg="${ch === '-' ? '−' : ch}"]`);
    await tap(page, '[data-act=key][data-arg=ok]');
  } else await tap(page, `.choice[data-arg="${right ? q.correct : (q.correct + 1) % 4}"]`);
  return n;
}
/* plays the battle on screen to the end, all right or all wrong */
async function finish(page, right) {
  for (let i = 0; i < 40; i++) {
    if (await page.locator('.res, .pop.win').count()) return;
    const n = await answer(page, right);
    if (!right) { await tap(page, '[data-act=next]'); }
    await page.waitForFunction(k => window.__qs.length > k || document.querySelector('.res, .pop.win'), n, { timeout: 8000 });
  }
  throw new Error('the battle never ended');
}
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('mathquest.v1')));
async function seed(page, fn) {
  const d = await stored(page); fn(d.players[0], d);
  await page.evaluate(x => localStorage.setItem('mathquest.v1', JSON.stringify(x)), d);
  await page.reload(); await spy(page); await tap(page, '[data-act=start]'); await tap(page, '[data-act=choose]');
}

async function playthrough(w, h) {
  const size = w + 'x' + h;
  const { ctx, page } = await open(w, h);
  await shot(page, '01-title', size);
  await tap(page, '[data-act=start]');
  await page.fill('#nm', 'Maya <b>');
  await tap(page, '[data-act=age][data-arg="6"]');
  await shot(page, '02-new-player', size);
  await tap(page, 'button[type=submit]');
  await shot(page, '03-welcome', size);
  await tap(page, '[data-act=tutorial]');
  await fits(page, size + ' tutorial');
  await shot(page, '04-tutorial', size);
  await finish(page, true);
  await tap(page, '.pop.win [data-act=map]');
  await shot(page, '05-map', size);

  await tap(page, '.node[data-arg="1-1"]');
  await shot(page, '06-stage', size);
  await tap(page, '[data-act=fight]');
  await fits(page, size + ' battle');
  await shot(page, '07-battle', size);
  await answer(page, false);
  await pause(page, 600);
  await shot(page, '08-wrong-answer', size);
  await tap(page, '[data-act=next]');
  await answer(page, true);
  await pause(page, 1300);
  await finish(page, true);
  await page.locator('[data-act=openChest]').waitFor();
  await shot(page, '09-victory', size);
  await tap(page, '[data-act=openChest]');
  await pause(page, 900);
  await shot(page, '10-chest', size);
  let p = (await stored(page)).players[0];
  assert.equal(p.name, 'Maya b', 'markup is stripped from names');
  assert.equal(p.stars['1-1'], 2, 'one heart lost gives two stars');
  assert.ok(p.stats.chests === 1 && p.coins > 50);

  await tap(page, '.res [data-act=map]');
  await tap(page, '.node[data-arg="1-2"]');
  await tap(page, '[data-act=fight]');
  await finish(page, false);
  await shot(page, '11-defeat', size);
  p = (await stored(page)).players[0];
  assert.ok(!p.stars['1-2'] && p.stats.losses === 1);
  assert.ok(await page.locator('[data-act=fight]').count(), 'try again button');

  await seed(page, x => { x.coins = 2000; x.gems = 30; for (let s = 1; s <= 7; s++) x.stars['1-' + s] = 3; });
  await shot(page, '12-home', size);
  await tap(page, '[data-act=shop]');
  await shot(page, '13-shop', size);
  await tap(page, '[data-act=buy][data-arg="power|freeze"]');
  await tap(page, '[data-act=shopTab][data-arg=heroes]');
  await shot(page, '14-shop-heroes', size);
  await tap(page, '[data-act=shopTab][data-arg=themes]');
  await tap(page, '[data-act=buy][data-arg="theme|ocean"]');
  await shot(page, '15-shop-themes', size);
  await tap(page, '[data-act=shopTab][data-arg=badges]');
  await shot(page, '16-badges', size);
  p = (await stored(page)).players[0];
  assert.ok(p.inv.freeze >= 2 && p.theme === 'ocean' && p.coins <= 1500);
  await tap(page, '[data-act=home]');
  await tap(page, '[data-act=quests]');
  await tap(page, '[data-act=streak]');
  await shot(page, '17-quests', size);
  await tap(page, '[data-act=home]');
  await tap(page, '[data-act=settings]');
  await shot(page, '18-settings', size);
  await tap(page, '[data-act=home]');

  await tap(page, '[data-act=map]');
  await tap(page, '.node[data-arg="1-8"]');
  await tap(page, '[data-act=fight]');
  await shot(page, '19-boss', size);
  for (const id of ['hint', 'double', 'life']) await tap(page, `[data-act=power][data-arg=${id}]`);
  await finish(page, true);
  await page.locator('[data-act=openChest]').waitFor();
  p = (await stored(page)).players[0];
  assert.equal(p.stars['1-8'], 3, 'boss beaten');
  await tap(page, '.res [data-act=map]');
  await shot(page, '20-map-realm2', size);

  await tap(page, '[data-act=home]');
  await seed(page, x => { x.age = 10; for (let s = 1; s <= 3; s++) x.stars['2-' + s] = 1; });
  await tap(page, '[data-act=map]');
  await tap(page, '.node[data-arg="2-4"]');
  await tap(page, '[data-act=fight]');
  await pause(page, 300);
  await fits(page, size + ' number pad');
  await shot(page, '21-number-pad', size);
  await answer(page, true);
  await tap(page, '[data-act=pause]');
  await tap(page, '.pop [data-act=map]');

  await tap(page, '[data-act=home]');
  await tap(page, '[data-act=duelSetup]');
  await tap(page, '[data-act=newPlayer][data-arg=duel]');
  await page.fill('#nm', 'Leo');
  await tap(page, '[data-act=age][data-arg="10"]');
  await tap(page, 'button[type=submit]');
  await shot(page, '22-duel-setup', size);
  await tap(page, '[data-duel=go]');
  await pause(page, 400);
  await fits(page, size + ' duel');
  await shot(page, '23-duel', size);
  let mine = (await page.evaluate(() => window.__qs.length)) - 2;   // player 1's question
  for (let i = 0; i < 20 && !(await page.locator('.res').count()); i++) {
    await pause(page, 300);
    const q = await page.evaluate(k => window.__qs[k], mine);
    const n = await count(page);
    await tap(page, `[data-duel=answer][data-arg="0|${q.correct}"]`);
    await page.waitForFunction(k => window.__qs.length > k || document.querySelector('.res'), n, { timeout: 8000 });
    mine = n;
  }
  await page.locator('.res').waitFor();
  await shot(page, '24-duel-won', size);
  await tap(page, '[data-act=home]');
  await tap(page, '[data-act=leaders]');
  await shot(page, '25-top-heroes', size);

  // everything is remembered after closing the page
  await page.reload(); await spy(page);
  await tap(page, '[data-act=start]');
  assert.equal(await page.locator('[data-act=choose]').count(), 2);
  await ctx.close();
  console.log('played through at', size);
}

try {
  for (const [w, h] of [[390, 844], [820, 1180], [1366, 768]]) await playthrough(w, h);
  { // smallest phone width, keyboard play, a damaged save, and storage turned off
    const { ctx, page } = await open(360, 640, { reducedMotion: 'reduce' });
    await page.evaluate(() => localStorage.setItem('mathquest.v1', '{oops'));
    await page.reload(); await spy(page);
    await shot(page, '01-title', '360x640');
    await page.keyboard.press('Enter');
    await page.fill('#nm', 'Bartholomew-Jo');
    await tap(page, '[data-act=age][data-arg="11"]');
    await shot(page, '02-new-player', '360x640');
    await tap(page, 'button[type=submit]');
    await tap(page, '[data-act=skipTut]');
    await shot(page, '12-home', '360x640');
    await tap(page, '[data-act=map]');
    await shot(page, '05-map', '360x640');
    await tap(page, '.node[data-arg="1-1"]');
    await tap(page, '[data-act=fight]');
    await fits(page, '360x640 battle');
    await shot(page, '07-battle', '360x640');
    await pause(page, 300);
    const q = await lastQ(page);
    await page.keyboard.press(String(q.correct + 1));
    assert.equal(await page.locator('.choice.yes').count(), 1, 'keyboard answer');
    // every kind of question, many times over, must fit the narrow screen
    await pause(page, 1500);
    const tight = await page.evaluate(() => {
      const bad = [], box = document.querySelector('#answers'), qbox = document.querySelector('#qbox'), say = s => bad.includes(s) || bad.push(s);
      for (let g = 1; g <= 6; g++) for (const sk of window.MQQuestions.skillsFor(g)) for (let i = 0; i < 60; i++) {
        const q = window.MQQuestions.make(g, 1 + i % 3, { skill: sk.id });
        const size = q.text.length > 46 ? 'long' : q.text.length > 16 ? 'mid' : '';
        qbox.innerHTML = '<p class="qtext ' + size + '"></p>'; qbox.firstChild.textContent = q.text;
        box.className = 'choices' + (q.options.some(o => o.length > 6) ? ' wordy' : '');
        box.innerHTML = q.options.map(o => '<button class="btn choice"></button>').join('');
        box.querySelectorAll('button').forEach((b, k) => { b.textContent = q.options[k]; if (b.scrollWidth > b.clientWidth + 1) say(g + ' ' + sk.id + ' answer: ' + q.options[k]); });
        if (qbox.scrollWidth > qbox.clientWidth + 1 || document.querySelector('#app').scrollWidth > innerWidth) say(g + ' ' + sk.id + ' question: ' + q.text);
      }
      return bad.slice(0, 8);
    });
    assert.deepEqual(tight, [], 'text too wide at 360 px');
    await ctx.close();
    const slow = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p3 = await slow.newPage();
    p3.on('pageerror', e => problems.push('timer: ' + e.message));
    await p3.clock.install();
    await p3.goto(URL0);
    await p3.click('[data-act=start]'); await p3.fill('#nm', 'Ava'); await p3.click('[data-act=age][data-arg="9"]'); await p3.click('button[type=submit]');
    await p3.click('[data-act=skipTut]'); await p3.click('[data-act=map]'); await p3.click('.node[data-arg="1-1"]'); await p3.click('[data-act=fight]');
    await p3.click('[data-act=pause]'); await p3.clock.runFor(60000);
    assert.equal(await p3.locator('.teach').count(), 0, 'the clock stops while paused');
    await p3.click('[data-act=resume]'); await p3.clock.runFor(40000);
    assert.match(await p3.locator('.teach').innerText(), /Time is up/);
    assert.equal(await p3.locator('#hearts').getAttribute('aria-label'), '2 hearts');
    await slow.close();
    const blocked = await browser.newContext();
    await blocked.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }));
    const p2 = await blocked.newPage();
    p2.on('pageerror', e => problems.push('storage off: ' + e.message));
    await p2.goto(URL0);
    await p2.click('[data-act=start]'); await p2.fill('#nm', 'Sam'); await p2.click('[data-act=age][data-arg="8"]'); await p2.click('button[type=submit]');
    await p2.click('[data-act=skipTut]'); await p2.click('[data-act=map]');
    await blocked.close();
    console.log('played through at 360x640 (keyboard, damaged save, storage off)');
  }
} catch (e) {
  problems.push(String(e.stack || e));
} finally {
  await browser.close(); server.close();
}
if (problems.length) { console.error('PROBLEMS:\n' + [...new Set(problems)].join('\n')); process.exit(1); }
console.log('Math Quest play-through: all good');
