// Run:  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs --test cloud/test/askpos-front.test.mjs
// The big "AI" button on the Register screen and speaking to it, in a real Chromium: a pretend microphone (Chromium's fake audio device),
// a pretend AI PC and a pretend AI. Also the Windows app's microphone permission rule (main.js). Made-up data only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hasBrowser, launch, openRegister, root, sleep, ITEMS } from './askpos-browser.mjs';

let B; const open = [];
const inBrowser = (name, fn) => test(name, { skip: hasBrowser ? false : 'needs a browser (run it on a PC with playwright)' }, fn);
before(async () => { if (hasBrowser) B = await launch(); });
after(async () => { if (B) await B.close(); });
test.afterEach(async () => { for (const p of open.splice(0)) await p.close(); });
const reg = async o => { const p = await openRegister(B, o); open.push(p); return p; };
const says = actions => ({ status: 200, json: { reply: 'ok', actions } });
const COKE = '049000000443';
const dealAI = (kind) => kind === 'voice' ? { status: 200, json: { text: 'coke 12oz can 2 for 2.20' } } : says([{ kind: 'deal', ids: [COKE], buy: 2, total: 2.2, start: '', end: '', days: [], max: 0, name: '' }]);
const has = (p, sel) => p.page.locator(sel).count();
const cart = p => p.page.evaluate(() => JSON.stringify(S.cart));
const midSale = p => p.page.evaluate(sku => { addItem(findSku(sku)); addItem(findSku(sku)); addItem(findSku('611269991000')); S.cart.payments.push({ type: 'Cash', amount: 2 }); render(); }, COKE);

inBrowser('the Register has a big AI button and a mic beside the search box at every size; nothing is pushed off; the footer is not doubled', async () => {
  for (const [name, size, o] of [['pc', [1366, 768]], ['small pc', [1024, 768]], ['big pc', [1920, 1080]], ['iPad', [1180, 820], { touch: true }], ['iPad upright', [820, 1180], { touch: true }], ['Android tablet', [1280, 800], { touch: true, android: true }]]) {
    const p = await reg({ size, ...o });
    // several subcategories make the search row as full as it gets
    await p.page.evaluate(() => { S.products.filter(x => x.cat === 'Drinks').forEach((x, i) => x.sub = i % 2 ? 'Soda' : 'Energy drinks and other cold things'); render(); });
    const m = await p.page.evaluate(() => {
      const r = s => { const e = document.querySelector(s); return e ? e.getBoundingClientRect().toJSON() : null; };
      const parts = () => ['.reg>.order', '.reg>.cats', '.reg>.prods', '.reg>.side', '#grid', '.tenders3'].map(s => { const x = r(s); return [s, Math.round(x.width), Math.round(x.height)]; });
      const g = document.querySelector('.gbar'), now = parts(), ai = r('.gbar .aibtn'), mic = r('.gbar .aimic'), search = r('#gq');
      const off = [...document.querySelectorAll('.reg button, footer button, .gbar > *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && !e.closest('.grid,.cats,.quick,.lines') && (b.right > innerWidth + 1 || b.left < -1 || b.bottom > innerHeight + 1); }).map(e => e.textContent);
      const u = S.user; S.user = { id: 'c', name: 'Casey', role: 'cashier' }; render(); const without = parts(); S.user = u; render();
      return { now, without, ai, mic, search, off, over: g.scrollWidth - g.clientWidth, footer: document.querySelector('footer').textContent, text: document.querySelector('.gbar .aibtn').textContent, n: document.querySelectorAll('#apBtn').length };
    });
    assert.ok(m.ai.height >= 48 && m.mic.height >= 48 && m.mic.width >= 48, name + ' touch size'); assert.match(m.text, /AI/); assert.equal(m.n, 1);
    assert.ok(m.ai.x > m.search.x + m.search.width - 1, name + ': right of the search box'); assert.ok(m.search.width >= 110, name + ': search still usable ' + m.search.width);
    assert.deepEqual(m.off, [], name); assert.ok(m.over <= 1, name + ' search row overflows by ' + m.over); assert.ok(!/Ask/.test(m.footer), name);
    assert.deepEqual(m.now, m.without, name + ': nothing on the register changed size'); assert.deepEqual(p.errors, [], name);
    await p.close(); open.splice(0);
  }
});

inBrowser('Home has an AI tile; other screens keep the small button; a cashier sees none of it', async () => {
  const p = await reg();
  await p.page.evaluate(() => { S.screen = 'home'; render(); });
  assert.equal(await has(p, '.htile.aitile'), 1); assert.equal(await has(p, 'footer #apBtn'), 0);
  await p.page.click('.htile.aitile'); await p.page.waitForSelector('#askpos'); await p.page.click('#askpos [data-ap=close]');
  await p.page.evaluate(() => { S.screen = 'items'; render(); }); assert.equal(await has(p, 'footer #apBtn'), 1);
  const c = await reg({ user: { name: 'Casey Cashier', role: 'cashier' } });
  assert.equal(await has(c, '.aibtn, .aimic, #apBtn'), 0); await c.page.evaluate(() => { S.screen = 'home'; render(); }); assert.equal(await has(c, '.aitile'), 0);
  await c.page.evaluate(() => { A.askOpen(); A.askMic(); }); await sleep(200); assert.equal(await has(c, '#askpos'), 0); assert.deepEqual(c.asked, []);
});

inBrowser('in the middle of a sale: open, type, close: the cart and payments are exactly as before', async () => {
  const p = await reg({ ai: dealAI }); await midSale(p); const before = await cart(p);
  await p.page.click('.gbar .aibtn'); await p.page.waitForSelector('#askpos .ap-mic'); await p.page.fill('#ap_text', 'coke 2 for 2.20'); await p.page.click('#askpos [data-ap=send]');
  await p.page.waitForSelector('#askpos .ap-yes'); assert.equal(await cart(p), before);
  await p.page.click('#askpos [data-ap=close]'); assert.equal(await cart(p), before); assert.deepEqual(p.errors, []);
});

inBrowser('a barcode scanned while the box is open rings on the register; it is never typed into the box or sent', async () => {
  const p = await reg({ ai: dealAI });
  await p.page.click('.gbar .aibtn'); await p.page.waitForSelector('#ap_text'); await sleep(100);
  await p.page.fill('#ap_text', 'we got '); await p.page.focus('#ap_text');
  await p.page.keyboard.type('611269991000', { delay: 3 }); await p.page.keyboard.press('Enter');
  await p.page.waitForFunction(() => S.cart.lines.length === 1);
  assert.equal(await p.page.inputValue('#ap_text'), 'we got ');
  await sleep(300); await p.page.keyboard.type('012000001291', { delay: 3 });   // a scanner that sends no Enter
  await p.page.waitForFunction(() => S.cart.lines.length === 2); assert.equal(await p.page.inputValue('#ap_text'), 'we got ');
  // while a button has the focus the register's own scanner handling takes it, and Enter presses nothing
  await p.page.focus('#askpos .ap-chip'); await p.page.keyboard.type('611269991000', { delay: 3 }); await p.page.keyboard.press('Enter');
  await p.page.waitForFunction(() => S.cart.lines.reduce((t, l) => t + l.qty, 0) === 3);
  assert.equal(p.asked.filter(a => a.kind === 'ask').length, 0);
  // typing by hand is left alone, and Enter sends it
  await p.page.fill('#ap_text', ''); await p.page.type('#ap_text', 'coke 2 for 2.20', { delay: 90 }); await p.page.press('#ap_text', 'Enter');
  await p.page.waitForSelector('#askpos .ap-yes'); assert.equal(p.asked.find(a => a.kind === 'ask').body.text, 'coke 2 for 2.20');
  // an item that needs an age check: the box gets out of the way so the question can be seen
  await p.page.fill('#ap_text', ''); await p.page.focus('#ap_text'); await p.page.keyboard.type('028200000000', { delay: 3 }); await p.page.keyboard.press('Enter');
  await p.page.waitForFunction(() => !document.querySelector('#askpos') && /Age check/.test(document.querySelector('#modal').textContent)); assert.deepEqual(p.errors, []);
});

inBrowser('speak: listening, stops by itself after quiet, writes it down, sends it; the price is shown large; nothing saved without Yes', async () => {
  const p = await reg({ ai: async (k, b) => { if (k === 'voice') await sleep(700); return dealAI(k, b); } }); await midSale(p); const before = await cart(p);
  await p.page.click('.gbar .aimic');
  await p.page.waitForSelector('#askpos .ap-listen'); assert.match(await p.page.textContent('#askpos'), /Listening/); assert.equal(await has(p, '#askpos .ap-voice [data-ap=novoice]'), 1);
  await p.page.waitForFunction(() => parseFloat(document.querySelector('#askpos .ap-level i')?.style.width) > 5);
  const t0 = Date.now();
  await p.page.waitForFunction(() => /Writing it down/.test(document.querySelector('#askpos').textContent), null, { timeout: 12000 }); assert.ok(Date.now() - t0 < 8000);
  await p.page.waitForSelector('#askpos .ap-yes');
  const t = await p.page.textContent('#askpos'); assert.match(t, /I heard: “coke 12oz can 2 for 2\.20”/); assert.match(t, /check the price/);
  assert.equal(await p.page.inputValue('#ap_text'), 'coke 12oz can 2 for 2.20');
  assert.ok(parseFloat(await p.page.$eval('#askpos .ap-spoken .ap-big', e => getComputedStyle(e).fontSize)) >= 48);
  const v = p.asked.find(a => a.kind === 'voice').body; assert.ok(v.audio.startsWith('UklGR') && v.audio.length > 20000 && v.audio.length < 500000); assert.match(v.hint, /Coca-Cola/); assert.ok(v.hint.length <= 400);
  assert.deepEqual(Object.keys(v).sort(), ['audio', 'hint']); assert.equal(await cart(p), before);
  assert.equal(await p.page.evaluate(() => S.mixmatch.length), 0); await p.page.click('#askpos [data-ap=yes]'); await p.page.waitForFunction(() => S.mixmatch.length === 1);
  assert.deepEqual(p.errors, []);
});

inBrowser('speak: tap to stop; Cancel throws it away; a spoken price change shows the new price large', async () => {
  const p = await reg({ ai: k => k === 'voice' ? { status: 200, json: { text: 'coke can is 1.75' } } : says([{ kind: 'price', ids: [COKE], set: 1.75 }]) });
  await p.page.click('.gbar .aibtn'); await p.page.click('#askpos .ap-mic'); await p.page.waitForSelector('#askpos .ap-mic.on'); await sleep(900);
  await p.page.click('#askpos [data-ap=novoice]'); await sleep(400); assert.equal(p.asked.filter(a => a.kind !== 'status' && a.kind !== 'load').length, 0); assert.equal(await has(p, '#askpos .ap-mic.on'), 0);
  await p.page.click('#askpos .ap-mic'); await p.page.waitForSelector('#askpos .ap-mic.on'); await sleep(900); await p.page.click('#askpos .ap-mic');
  await p.page.waitForSelector('#askpos .ap-yes'); assert.equal((await p.page.textContent('#askpos .ap-spoken .ap-big')).trim(), '$1.75');
  assert.equal(await p.page.evaluate(sku => findSku(sku).price, COKE), 1.5);
  // typed afterwards: no big banner
  await p.page.fill('#ap_text', 'coke can is 1.75'); await p.page.click('#askpos [data-ap=send]'); await p.page.waitForSelector('#askpos .ap-yes'); assert.equal(await has(p, '#askpos .ap-spoken'), 0); assert.deepEqual(p.errors, []);
});

inBrowser('speak: refused permission, AI PC off, an older store PC, silence: a plain message, and typing still works', async () => {
  let voice = { status: 503, json: { error: 'Speaking is not available right now. You can type it.' } };
  const p = await reg({ ai: k => k === 'voice' ? voice : says([{ kind: 'price', ids: [COKE], set: 2 }]) });
  await p.page.click('.gbar .aibtn'); await p.page.waitForSelector('#askpos .ap-mic');
  await p.page.evaluate(() => { window.__gum = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')); });
  await p.page.click('#askpos .ap-mic'); await p.page.waitForSelector('#askpos .ap-reply.warn'); assert.match(await p.page.textContent('#askpos .ap-reply'), /Speaking is not available right now\. You can type it\. \(the microphone is not allowed\)/);
  await p.page.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__gum.bind(navigator.mediaDevices); });
  for (const v of [voice, { offline: 'Unknown request' }, { oldPc: true }]) {
    voice = v; await p.page.evaluate(() => { document.querySelector('#askpos .ap-body').innerHTML = ''; });
    await p.page.click('#askpos .ap-mic'); await p.page.waitForSelector('#askpos .ap-mic.on'); await sleep(800); await p.page.click('#askpos .ap-mic');
    await p.page.waitForSelector('#askpos .ap-reply.warn'); assert.equal((await p.page.textContent('#askpos .ap-reply')).trim(), 'Speaking is not available right now. You can type it.', JSON.stringify(v));
  }
  // nobody says anything
  await p.page.evaluate(() => { AskPOS._rec.maxMs = 1200; navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(); return c.createMediaStreamDestination().stream; }; });
  const n = p.asked.length; await p.page.click('#askpos .ap-mic'); await p.page.waitForFunction(() => /did not hear anything/.test(document.querySelector('#askpos').textContent)); assert.equal(p.asked.length, n);
  await p.page.fill('#ap_text', 'coke is 2 dollars'); await p.page.click('#askpos [data-ap=send]'); await p.page.waitForSelector('#askpos .ap-yes'); assert.deepEqual(p.errors, []);
});

inBrowser('no microphone: no mic button anywhere, one small line, no error; plugging one in (and out) works without a restart', async () => {
  const p = await reg({ mics: 0, ai: dealAI });
  await sleep(200); assert.equal(await has(p, '.gbar .aibtn'), 1); assert.equal(await has(p, '.aimic'), 0);
  await p.page.click('.gbar .aibtn'); await p.page.waitForSelector('#askpos .ap-nomic:not([hidden])');
  assert.equal((await p.page.textContent('#askpos .ap-nomic')).trim(), 'To speak, plug in a USB microphone.'); assert.equal(await has(p, '#askpos .ap-mic'), 0); assert.equal(await has(p, '#askpos .warn'), 0);
  await p.page.evaluate(() => plug(1)); await p.page.waitForSelector('#askpos .ap-mic'); assert.equal(await p.page.isVisible('#askpos .ap-nomic'), false); assert.equal(await has(p, '.gbar .aimic'), 1);
  await p.page.click('#askpos .ap-mic'); await p.page.waitForSelector('#askpos .ap-mic.on');
  await p.page.evaluate(() => plug(0)); await p.page.waitForSelector('#askpos .ap-nomic:not([hidden])'); assert.equal(await has(p, '#askpos .ap-mic, .aimic, #askpos .warn, #askpos .ap-listen'), 0);
  await p.page.fill('#ap_text', 'coke 2 for 2.20'); await p.page.click('#askpos [data-ap=send]'); await p.page.waitForSelector('#askpos .ap-yes'); assert.deepEqual(p.errors, []);
  // one that has a mic: the line is not there
  const q = await reg(); await q.page.click('.gbar .aibtn'); await q.page.waitForSelector('#askpos .ap-mic'); assert.equal(await q.page.isVisible('#askpos .ap-nomic'), false);
});

test('Windows app: the microphone is allowed for our own screen only, sound only', () => {
  const src = fs.readFileSync(path.join(root, 'source/app/main.js'), 'utf8');
  const block = src.slice(src.indexOf('  const own = require(\'url\')'), src.indexOf('  win.once', src.indexOf('  const own = require(\'url\')')) >>> 0);
  const code = block.slice(0, block.indexOf('return permission === \'fullscreen\';\n  });') + 'return permission === \'fullscreen\';\n  });'.length);
  let ask, check; const wc = { getURL: () => 'file:///app/index.html', session: { setPermissionRequestHandler: f => { ask = f; }, setPermissionCheckHandler: f => { check = f; } } };
  const win = { isDestroyed: () => false, webContents: wc };
  new Function('require', 'win', 'path', '__dirname', code)(m => ({ pathToFileURL: () => ({ href: 'file:///app/index.html' }) }), win, { join: (...a) => a.join('/') }, '/app');
  const said = (who, perm, d) => { let r; ask(who, perm, v => { r = v; }, d); return r; };
  const own = { requestingUrl: 'file:///app/index.html', mediaTypes: ['audio'] };
  assert.equal(said(wc, 'media', own), true);
  assert.equal(said(wc, 'media', { ...own, mediaTypes: ['audio', 'video'] }), false); assert.equal(said(wc, 'media', { ...own, mediaTypes: ['video'] }), false);
  assert.equal(said(wc, 'media', { ...own, requestingUrl: 'https://example.com/' }), false); assert.equal(said({}, 'media', own), false);
  for (const perm of ['geolocation', 'notifications', 'openExternal', 'clipboard-read']) assert.equal(said(wc, perm, own), false, perm);
  assert.equal(said(wc, 'fullscreen', own), true);
  assert.equal(check(wc, 'media', 'file://', { requestingUrl: 'file:///app/index.html', mediaType: 'audio' }), true); assert.equal(check(wc, 'media', 'file://', { requestingUrl: 'file:///app/index.html', mediaType: 'video' }), false);
  assert.equal(check({ getURL: () => 'x' }, 'media', '', {}), false); assert.equal(check(wc, 'geolocation', '', {}), false);
});
