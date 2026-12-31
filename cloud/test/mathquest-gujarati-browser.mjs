// Run:  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node cloud/test/mathquest-gujarati-browser.mjs [picture-folder]
// Plays every Gujarati game in Kid Quest to the end in a real browser, checks stars are kept, and checks the voice choice.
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
const server = http.createServer((q, r) => { let p = new URL(q.url, 'http://x').pathname.replace(/^\/math\/say\//, '/math/voice/'); /* as the live site does */ if (p.endsWith('/')) p += 'index.html'; const f = path.join(SITE, path.normalize(p)); if (!f.startsWith(SITE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port, problems = [];
const browser = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=document-user-activation-required'] });
async function open(init, clips) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  if (clips) await clips(page);
  page.on('pageerror', e => problems.push('page error: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !(clips && /\/say\/[0-9a-f-]+\.mp3$/.test(m.location().url))) problems.push('console: ' + m.text()); });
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
    const to = await page.evaluate(() => { const r = document.querySelector('.groot'); if (!r) return { x: null }; const want = r.dataset.want || (r.querySelector('[data-want]') || { dataset: {} }).dataset.want, all = [...r.querySelectorAll('[data-id]')].map(e => { const b = e.getBoundingClientRect(); return { ok: e.dataset.id === want, x: b.left + b.width / 2, y: b.top }; }).filter(o => o.y > 0).sort((a, b) => b.y - a.y); const f = r.getBoundingClientRect(); const good = all[0]; return { x: !good ? null : good.ok ? good.x : good.x < f.left + f.width / 2 ? f.right - 40 : f.left + 40, y: f.bottom - 90 }; });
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
// ---------- our own recorded clips, tried with made-up sounds (no sound files are kept in the project) ----------
const key = t => Array.from(t, c => c.codePointAt(0).toString(16)).join('-');
const listJs = texts => 'window.MQGujVoice = {' + texts.map(t => `'${key(t)}':1`).join(',') + '};';
const list = texts => p => p.route('**/guj-voice.js*', r => r.fulfill({ contentType: 'text/javascript', body: listJs(texts) }));
const noClips = list([]);
const wav = ms => { const n = 8 * ms, b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b; };
async function clipChecks() {
  const D = createRequire(import.meta.url)(path.join(SITE, 'math/guj-data.js')), letters = [...D.CONSONANTS, ...D.VOWELS];
  const every = [...new Set([...letters.flatMap(l => [l.g, l.word.g]), ...D.NUMBERS.map(n => n.word), ...D.COLORS.map(c => c.g), ...D.TOPICS.flatMap(t => t.words.map(w => w.g)), ...D.BARA.flatMap(b => D.SIGNS.map(s => b + s.m))])];
  const device = langs => `window.__said=[];const L=${JSON.stringify(langs)};class U{constructor(t){this.text=t}};Object.defineProperty(window,'SpeechSynthesisUtterance',{value:U});Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>L.map(l=>({lang:l,name:l})),speak:u=>window.__said.push(u.text),cancel(){},addEventListener(){}}});`;
  const watch = `window.__on=[];const P=HTMLMediaElement.prototype,pl=P.play;P.play=function(){window.__player=this;const s=this.src;if(!s.startsWith('data:'))window.__on.push(s.split('/').pop().slice(0,-4));return pl.call(this)};`;
  const start = async (langs, bad, texts, ms) => {
    const asked = [];
    const p = await open(device(langs) + watch, async page => {
      await list(texts || every)(page);
      await page.route('**/say/*.mp3', r => { const k = r.request().url().split('/').pop().slice(0, -4); asked.push(k); const how = bad && bad[k]; if (how === 'gone') return r.abort(); if (how === 'junk') return r.fulfill({ contentType: 'audio/mpeg', body: 'not a sound' }); if (how === 'json') return r.fulfill({ contentType: 'application/json', body: '{"app":"x"}' }); r.fulfill({ contentType: 'audio/mpeg', body: wav(ms || 120) }); });
    });
    return { p, asked, said: () => p.evaluate(() => window.__said) };
  };
  const [k1, k2] = [key('ક'), key('કમળ')], tapCard = p => p.evaluate(() => MQ.act.gujStep('L1')).then(() => p.tap('.gcard')), rest = p => p.waitForTimeout(900);
  { // right clips, in order, only when needed
    const { p, asked, said } = await start(['gu-IN']);
    await p.click('[data-act=guj]'); await p.evaluate(() => MQ.act.gujStep('L1')); await p.waitForTimeout(300);
    assert.deepEqual(asked, [], 'no clip is fetched before a child asks for one');
    await p.click('.gcard'); await rest(p);
    assert.deepEqual([...new Set(asked)], [k1, k2]); assert.deepEqual(await said(), [], 'clips win over the device voice');
    // every card of every lesson has its clip
    const texts = await p.evaluate(() => { const out = []; MQGujData.STEPS.forEach(s => { MQ.act.gujStep(s.id); document.querySelectorAll('.gcard').forEach(c => c.click()); out.push(s.id); }); return out.length; }); const got = new Set(await p.evaluate(() => window.__on)), need = D.STEPS.flatMap(s => s.items).flatMap(i => (i.kind === 'letter' ? [i.g] : [i.kind === 'number' ? i.word : i.g])).map(key); assert.deepEqual(need.filter(k => !got.has(k)), [], 'every card asks for its own clip');
    assert.equal(texts, D.STEPS.length); assert.deepEqual(await said(), [], 'no card falls back to the device voice');
    // mute: stops at once, says nothing more, and works again after
    await tapCard(p); await p.waitForFunction(() => window.__player && !window.__player.paused && window.__on.length); await p.click('#mute'); const n = await p.evaluate(() => window.__on.length);
    assert.ok(await p.evaluate(() => window.__player.paused), 'mute stops the clip that is playing');
    await p.click('.gcard'); await rest(p); assert.equal(await p.evaluate(() => window.__on.length), n, 'nothing is said while muted');
    await p.click('#mute'); await p.click('.gcard'); await rest(p); assert.equal(await p.evaluate(() => window.__on.length), n + 2);
    await p.close();
  }
  for (const how of ['gone', 'json', 'junk']) { // a clip that will not load or is not a sound
    let t = await start(['gu-IN'], { [k1]: how }); await tapCard(t.p); await rest(t.p); assert.deepEqual(await t.said(), ['ક. કમળ'], how + ': the device voice takes over, once'); await t.p.close();
    t = await start(['gu-IN'], { [k2]: how }); await tapCard(t.p); await rest(t.p); assert.deepEqual(await t.said(), ['કમળ'], how + ': only the part not heard yet'); await t.p.close();
    t = await start([], { [k1]: how }); await tapCard(t.p); await rest(t.p); assert.deepEqual(await t.p.evaluate(() => window.__on), [k1, k2], how + ': no device voice, so on to the next clip'); await t.p.close();
  }
  { // only some clips, no device voice: play what we have; never ask "Tap what you hear" about a sound we do not have
    const { p, asked } = await start([], null, ['કમળ', 'ખ']); await tapCard(p); await rest(p); assert.deepEqual([...new Set(asked)], [k2]);
    const heard = await p.evaluate(() => { const [ka, kha] = MQGujData.CONSONANTS, has = i => { for (let n = 0; n < 200; n++) if (MQGuj.question(i).auto) return true; return false; }; return [has(ka), has(kha)]; });
    assert.deepEqual(heard, [false, true]);
    // and if that sound then fails, the question can still be answered
    await p.evaluate(() => { const e = document.createElement('div'); e.innerHTML = '<p data-hear="kha">Tap what you hear</p>'; document.body.append(e); }); await p.unroute('**/say/*.mp3'); await p.route('**/say/*.mp3', r => r.abort());
    await p.evaluate(() => MQGuj.say('ખ')); await rest(p); assert.equal(await p.locator('[data-hear]').innerText(), 'Find: kha'); await p.close();
  }
  { // a browser with no speech of its own still plays clips in the monster battle
    const { p, asked } = await start([]); await p.evaluate(() => { MQ.act.gujStep('L1'); const f = MQ.fight; MQ.fight = (r, s, t, g) => { const make = g.make; g.make = b => { let x; do x = make(b); while (!x.auto); return x; }; f(r, s, t, g); }; });
    await p.evaluate(() => MQ.act.gujPlay('battle')); await rest(p); assert.ok(asked.length, 'the battle says its question'); const was = await p.evaluate(() => window.__on.length); await p.click('[data-act=say]'); await rest(p); assert.ok(await p.evaluate(() => window.__on.length) > was); await p.close();
  }
  console.log('clips: all good,', every.length, 'sayings');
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
  // with no clips, voices: Gujarati first, then Hindi in Hindi letters, else quiet and no "tap what you hear"
  for (const [langs, want] of [[['en-US', 'hi-IN', 'gu-IN'], 'gu-IN|ક. કમળ'], [['en-US', 'hi-IN'], 'hi-IN|क. कमळ'], [['en-US'], null]]) {
    const p = await open(`window.__said=[];const L=${JSON.stringify(langs)};class U{constructor(t){this.text=t}};Object.defineProperty(window,'SpeechSynthesisUtterance',{value:U});Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>L.map(l=>({lang:l,name:l})),speak:u=>window.__said.push(u.lang+'|'+u.text),cancel(){},addEventListener(){}}});`, noClips);
    await p.evaluate(() => { MQ.act.gujStep('L1'); window.__said.length = 0; document.querySelector('.gcard').click(); });
    assert.equal((await p.evaluate(() => window.__said[0])) || null, want);
    await p.close();
  }
  await clipChecks();
} catch (e) { problems.push(String(e.stack || e)); } finally { await browser.close(); server.close(); }
if (problems.length) { console.error('PROBLEMS:\n' + [...new Set(problems)].join('\n')); process.exit(1); }
console.log('Gujarati play-through: all good');
