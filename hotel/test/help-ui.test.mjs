// Hotel Desk "Help" in a real browser: the local test site, the real rules, a stand-in AI, made-up data only.
//   node --no-warnings hotel/test/help-ui.test.mjs "$PWD" [port]        SHOTS=/some/folder saves hdhelp-*.png
// Needs Playwright (/opt/npm-tools) and Chromium (PLAYWRIGHT_BROWSERS_PATH).
import assert from 'node:assert/strict'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const repo = path.resolve(process.argv[2] || process.cwd()), port = +process.argv[3] || 8797, base = `http://localhost:${port}/hotel/`, shots = process.env.SHOTS || '';
const require = createRequire(process.env.PW_FROM || '/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const server = spawn(process.execPath, ['--no-warnings', path.join(repo, 'hotel/test/server.mjs'), repo, String(port)], { env: { ...process.env, OWNER: '1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => { server.stdout.on('data', d => /ready/.test(d) && ok()); server.on('exit', () => no(new Error('the test server did not start'))); });
const b = await chromium.launch({ args: ['--no-sandbox'] }), errors = [];
const BIG = { width: 1280, height: 860 }, PHONE = { width: 390, height: 844 };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function person(viewport = BIG) {
  const c = await b.newContext({ viewport }), p = await c.newPage(); p.sent = [];
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept(''));
  p.on('request', r => { if (/\/hotel\/api\/(help|assist)\//.test(r.url())) p.sent.push({ path: r.url().split('/hotel/api')[1], body: r.postData() || '' }); });
  return p;
}
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const shot = async (p, name) => { if (!shots) return; await p.evaluate(() => { const x = document.getElementById('toast'); if (x) x.style.display = 'none'; }); await sleep(600); await p.screenshot({ path: path.join(shots, name + '.png') }); };
const text = async (p, sel) => (await p.locator(sel).last().innerText()).replace(/\s+/g, ' ');
const signIn = async (p, email, pw) => { await p.goto(base); await p.fill('#lu', email); await p.fill('#lp', pw); await p.click('#lf button[type=submit]'); await p.waitForSelector('main'); };
const choosePassword = async (p, link, pw) => { await p.goto(link); await p.waitForSelector('#lp2'); await p.fill('#lp', pw); await p.fill('#lp2', pw); await p.click('#lf button[type=submit]'); await p.waitForSelector('main, #rcCode'); if (await p.$('#rcCode')) { await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('main'); } };
const calm = async p => { await sleep(3300); if (await p.$('#pvOk')) await p.click('#pvOk'); await sleep(300); if (await p.$('#wnPop [data-wn=got]')) await p.click('#wnPop [data-wn=got]'); };
const close = async p => { if (await p.$('#asBox')) await p.click('#asBox [data-as=close]'); };
const askBox = async (p, q) => { const before = await p.locator('#asLog .asa').count(); await p.fill('#asQ', q); await p.click('#asGo'); await p.waitForFunction(n => document.querySelectorAll('#asLog .asa').length > n && !document.querySelector('#asLog .asa > i'), before); };
let PIC;
const pick = async p => { await p.locator('#hlpFile').setInputFiles({ name: 'stuck.png', mimeType: 'image/png', buffer: PIC }); };

try {
  const seller = await person(); let friendLink = '';
  await t('setup: a friend\'s private hotel (made up)', async () => {
    await seller.goto(base); await seller.fill('#ln', 'Seller'); await seller.fill('#lu', 'seller@example.com'); await seller.fill('#lp', 'masterpassword1'); await seller.click('#lf button[type=submit]'); await seller.waitForSelector('[data-act=mMail]');
    await seller.click('[data-act=mMail]'); await seller.fill('#mm_user', 's@example.com'); await seller.fill('#mm_pass', 'app pass word'); await seller.click('[data-act=mMailSave]'); await seller.waitForSelector('#toast');
    await seller.click('[data-act=mHotelNew]'); await seller.fill('#mh_name', 'Test Lodge'); if (await seller.$('#mh_owner')) await seller.selectOption('#mh_owner', ''); await seller.fill('#mh_ownerName', 'Sam Friend'); await seller.fill('#mh_ownerEmail', 'friend@example.com');
    await seller.click('[data-act=mHotelSave]'); await seller.waitForSelector('#modal .mbox:has-text("link is not shown"), #linkTxt');
    const mails = await (await fetch(`http://localhost:${port}/_mails`)).json(), m = mails.filter(x => x.to === 'friend@example.com').pop(); friendLink = /https?:\/\/\S+\?t=[a-f0-9]{64}/.exec(m.text || m.html)[0];
  });
  const o = await person();
  await t('Help is on Home, in the menu, on the "Set up your hotel" card and in each step of the set-up guide', async () => {
    await choosePassword(o, friendLink, 'ownerpassword1'); await calm(o);
    await o.waitForSelector('.sgcard');   // every new hotel gets the set-up guide card (setupguide.js)
    PIC = await o.screenshot();
    for (const sel of ['.hline [data-as=help]', 'header nav > [data-as=help]', '.sgcard .sghelp']) assert.ok(await o.locator(sel).first().isVisible(), sel);
    await o.click('.sgcard [data-sg=open]'); await o.waitForSelector('#sgBox .sgsteps'); await o.click('.sgstep[data-step=rooms] .sgsh'); await o.waitForSelector('.sgstep.on[data-step=rooms] .sghow');
    await o.locator('.sgstep.on .sghow[data-id=rooms-add]').click(); await o.waitForSelector('#asBox ol.ashelp li:has-text("Add Room")'); await close(o);
    await o.click('.sgend [data-sg=close]'); await o.waitForSelector('#sgBox', { state: 'detached' });
  });
  await t('"how i add room" is answered from the guide, nothing goes to Ask Hotel Desk, and Take me there opens Rooms', async () => {
    o.sent.length = 0; await o.click('header nav > [data-as=help]'); await o.waitForSelector('#asBox'); await o.evaluate(() => { ASK.items = []; ASK.start = false; asDraw(); }); await o.waitForSelector('#asBox .hlpbig'); await shot(o, 'hdhelp-0-start'); await askBox(o, 'how i add room');
    assert.match(await text(o, '#asLog .asa'), /Add one room.*Take me there.*Add Room/);
    assert.deepEqual(o.sent.filter(x => x.path.startsWith('/assist')), []);
    await shot(o, 'hdhelp-1-question');
    await o.locator('#asBox [data-as=go][data-go="setup/rooms"]').last().click(); await o.waitForSelector('main [data-act=setupSave]'); assert.equal(await o.locator('#asBox').count(), 0);
  });
  await t('the red message gets "Need help with this?"; the message itself is never sent', async () => {
    for (let i = 0; i < 2; i++) { await o.click('main [data-act=rmAdd]'); await o.fill('#rm_no', '909'); await o.click('[data-act=rmAddGo]'); }   // the same number twice
    await o.waitForSelector('#modal .err:not(:empty) + .hlpme'); await shot(o, 'hdhelp-3-error-button');
    o.sent.length = 0; const err = (await o.locator('#modal .err:not(:empty)').first().innerText()).trim();
    await o.click('#modal .hlpme'); await o.waitForSelector('#asBox ol.ashelp');
    assert.match(await text(o, '#asLog .asa'), /Add one room.*red message/); assert.ok(!o.sent.some(x => x.body.includes(err)));
    await close(o); await o.keyboard.press('Escape'); if (await o.$('#modal [data-act=closeModal]')) await o.locator('#modal [data-act=closeModal]').first().click();
  });
  await t('a picture with the AI off: a plain explanation and the button to the switch; nothing is sent', async () => {
    await o.click('.hline [data-as=help]'); await o.waitForSelector('#asBox'); o.sent.length = 0; await pick(o);
    await o.waitForSelector('#asLog [data-pv=open]'); assert.match(await text(o, '#asLog .asa'), /picture was not sent.*AI is off/);
    assert.deepEqual(o.sent.filter(x => x.path === '/help/photo'), []);
    await askBox(o, 'how many rooms did we sell last week'); assert.match(await text(o, '#asLog .asa'), /AI is off/); assert.deepEqual(o.sent.filter(x => x.path.startsWith('/assist')), []);
    await o.locator('#asLog [data-pv=open]').last().click(); await o.waitForSelector('#pvWin'); await o.check('#pv_ai'); await sleep(900); await o.locator('#pvWin .mfoot [data-act=closeModal]').click(); await close(o);
  });
  await t('first picture: one consent line; "No" sends nothing; "OK" sends it and the answer is the Rooms guide', async () => {
    await o.click('header nav > [data-as=help]'); await o.waitForSelector('#asBox'); await o.evaluate(() => { ASK.items = []; asDraw(); }); o.sent.length = 0;
    await pick(o); try { await o.waitForSelector('#asLog .hlpconsent', { timeout: 8000 }); } catch (e) { await o.screenshot({ path: '/tmp/hh/fail.png' }); console.log(o.sent, errors, await o.evaluate(() => JSON.stringify([ASK.busy, ASK.items, HLP.data.ai, HLP.data.ask, !!document.querySelector('#hlpFile'), $('#toast').textContent]).slice(0, 900))); throw e; } assert.match(await text(o, '#asLog .hlpconsent'), /not kept\. Do not photograph a guest's ID or card\./);
    await o.click('#asLog [data-as=no]'); await sleep(300); assert.deepEqual(o.sent.filter(x => x.path === '/help/photo'), []);
    await pick(o); await o.waitForSelector('#asLog [data-as=yes]'); await o.click('#asLog [data-as=yes]'); await o.waitForSelector('#asLog ol.ashelp');
    const s = o.sent.find(x => x.path === '/help/photo'); assert.ok(JSON.parse(s.body).image.startsWith('data:image/jpeg;base64,/9j/'), 'shrunk to JPEG here'); assert.ok(s.body.length < 1500000);
    assert.match(await text(o, '#asLog .asa'), /Add one room.*your picture/);
    await o.evaluate(() => { ASK.items = ASK.items.slice(-1); asDraw(); }); await shot(o, 'hdhelp-2-photo');
    const count = await o.locator('#asLog .hlpconsent').count(); await pick(o); await o.waitForFunction(() => document.querySelectorAll('#asLog ol.ashelp').length === 2); assert.equal(await o.locator('#asLog .hlpconsent').count(), count, 'asked only the first time');
  });
  await t('paste and drag a picture into the box', async () => {
    for (const kind of ['paste', 'drop']) {
      const before = o.sent.filter(x => x.path === '/help/photo').length;
      await o.evaluate(async ([kind, b64]) => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'a.png', { type: 'image/png' })); const el = document.querySelector('#asQ'); el.dispatchEvent(kind === 'paste' ? new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, [kind, PIC.toString('base64')]);
      for (let i = 0; i < 40 && o.sent.filter(x => x.path === '/help/photo').length === before; i++) await sleep(100);
      assert.equal(o.sent.filter(x => x.path === '/help/photo').length, before + 1, kind); await sleep(500);
    }
    await close(o);
  });
  await t('a red pop-up message gets the button too, and Setup pages have "Need help with this page?"', async () => {
    await o.evaluate(() => toast('Open your cashier shift first (the Shift button at the top).', true)); await o.click('#hlpChip');
    await o.waitForSelector('#asBox ol.ashelp'); assert.match(await text(o, '#asLog .asa'), /cashier shift/i); await close(o);
    await o.evaluate(() => { view.name = 'setup'; view.setup = 'taxes'; SD = null; render(); }); await o.waitForSelector('main .hlppage'); await o.click('main .hlppage'); await o.waitForSelector('#asBox'); assert.match(await text(o, '#asLog'), /Set up taxes/); await close(o);
  });
  await t('the owner lets support in from Help, and stops it there; the desk is told to ask the owner; support and a hotel that is not private have no button', async () => {
    const top = async p => { await p.evaluate(() => { ASK.items = []; }); await p.locator('[data-as=help]:visible').first().click(); await p.waitForSelector('#asBox [data-pv=helpin]'); };
    const now = () => o.evaluate(async () => (await api('/account/privacy')).support);
    await top(o); assert.equal(await o.locator('#asBox .pvhelpin').count(), 0); await shot(o, 'hdhelp-5-support-button');
    await o.click('#asBox [data-pv=helpin]'); assert.match(await text(o, '#asBox .pvhelpin'), /support can see everything.*turns off by itself.*Let support in for 1 hour.*For 24 hours/); assert.equal(await now(), null, 'opening the box lets nobody in'); await shot(o, 'hdhelp-6-support-ask');
    await o.click('#asBox [data-pv=let][data-h="1"]'); await o.waitForSelector('#asBox [data-pv=stop]'); assert.equal((await now()).hours, 1); assert.match(await text(o, '#asBox .pvhelpin'), /can open your hotel until .*Stop now/); assert.equal(await o.locator('.pvstrip').count(), 1); await shot(o, 'hdhelp-7-support-on');
    await o.click('#asBox [data-pv=stop]'); await o.waitForSelector('#asBox [data-pv=let]'); assert.equal(await now(), null); assert.equal(await o.locator('.pvstrip').count(), 0);
    await close(o); await top(o); assert.equal(await o.locator('#asBox .pvhelpin').count(), 0, 'folded again the next time'); await close(o);
    await o.evaluate(async () => { window._dl = (await api('/account/userSave', { email: 'dee@example.com', name: 'Dee Desk', role: 'desk' })).link; });
    const d = await person(); await choosePassword(d, await o.evaluate(() => window._dl), 'deskpassword12'); await calm(d); await top(d); await d.click('#asBox [data-pv=helpin]');
    assert.match(await text(d, '#asBox .pvhelpin'), /Only the owner can let support in/); assert.equal(await d.locator('#asBox [data-pv=let]').count(), 0);
    const other = await d.evaluate(() => { const h = PV.h, m = S.me; PV.h = { ...h, private: false }; const notPrivate = pvHelpBtn(); PV.h = h; S.me = { ...m, master: true }; const support = pvHelpBtn(); S.me = m; return [notPrivate, support]; }); assert.deepEqual(other, ['', '']);
    await d.context().close();
  });
  await t('on a phone (390 wide): a Help tile, big buttons, nothing sideways, and Take me there works', async () => {
    await o.setViewportSize(PHONE); await o.evaluate(() => { localStorage.setItem('hd_screen', 'phone'); view.name = 'home'; PH.screen = 'home'; ASK.items = []; render(); }); await o.waitForSelector('.phtile[data-as=help]');
    await o.click('.phtile[data-as=help]'); await o.waitForSelector('#asBox .hlpbig'); await o.click('#asBox [data-pv=helpin]'); await o.locator('#asBox .pvhelpin').scrollIntoViewIfNeeded(); await shot(o, 'hdhelp-8-support-phone'); await askBox(o, 'how do i check out');
    await shot(o, 'hdhelp-4-phone');
    const w = await o.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth, document.querySelector('#asBox .mbox').getBoundingClientRect().right]); assert.ok(w[0] <= w[1] && w[2] <= 391, 'sideways: ' + w);
    for (const h of await o.locator('#asBox .hlpgo, #asBox .hlpcam, #asBox #asGo').evaluateAll(l => l.map(x => x.getBoundingClientRect().height))) assert.ok(h >= 40, 'a button is ' + h + 'px');
    await o.locator('#asBox [data-go=departures]').last().click(); await o.waitForSelector('main.phmain h1:has-text("Check out")');
    await o.click('[data-ph=home]'); await o.click('.phtile[data-as=help]'); await askBox(o, 'how do i add taxes'); await o.locator('#asBox [data-go="setup/taxes"]').last().click(); await o.waitForSelector('main [data-act=setupSave]');
    await o.evaluate(() => { localStorage.removeItem('hd_screen'); render(); }); await o.setViewportSize(BIG);
  });
  await t('a housekeeping login has Help, without the picture button', async () => {
    await o.evaluate(async () => { const u = await api('/account/userSave', { email: 'hal@example.com', name: 'Hal Keeper', role: 'hk' }); window._link = u.link; });
    const h = await person(PHONE); await choosePassword(h, await o.evaluate(() => window._link), 'keeperpassword1'); await sleep(1200);
    if (await h.$('#wnPop [data-wn=got]')) await h.click('#wnPop [data-wn=got]');
    await h.locator('[data-as=help]:visible').first().click(); await h.waitForSelector('#asBox .hlpbig');
    assert.equal(await h.locator('#asBox [data-as=pick]').count(), 0); assert.equal(await h.locator('#asFab:visible').count(), 0);
    await askBox(h, 'how do i mark a room clean'); assert.match(await text(h, '#asLog .asa'), /Inspected/);
  });
  assert.deepEqual(errors, []);
  console.log('\nhelp ui: ' + n + ' passed');
} finally { await b.close(); server.kill(); }
