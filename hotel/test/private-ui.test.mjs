// Hotel Desk "private hotel" in a real browser: the local test site, the real rules, made-up data only.
//   node --no-warnings hotel/test/private-ui.test.mjs "$PWD" [port]        SHOTS=/some/folder saves screenshots (hdpriv-real-*.png)
// Needs Playwright (/opt/npm-tools) and Chromium (PLAYWRIGHT_BROWSERS_PATH).
import assert from 'node:assert/strict'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const repo = path.resolve(process.argv[2] || process.cwd()), port = +process.argv[3] || 8795, base = `http://localhost:${port}/hotel/`, shots = process.env.SHOTS || '';
const require = createRequire(process.env.PW_FROM || '/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const server = spawn(process.execPath, ['--no-warnings', path.join(repo, 'hotel/test/server.mjs'), repo, String(port)], { env: { ...process.env, OWNER: '1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => { server.stdout.on('data', d => /ready/.test(d) && ok()); server.on('exit', () => no(new Error('the test server did not start'))); });
const b = await chromium.launch({ args: ['--no-sandbox'] }), errors = [];
const BIG = { width: 1360, height: 860 }, PHONE = { width: 390, height: 844 };
async function person(viewport = BIG) {
  const c = await b.newContext({ viewport }), p = await c.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept(''));
  return p;
}
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = async (p, name, o) => { if (!shots) return; await p.evaluate(() => { const x = document.getElementById('toast'); if (x) x.style.display = 'none'; }); await sleep(250); await p.screenshot({ path: path.join(shots, 'hdpriv-real-' + name + '.png'), ...o }); };
const count = (p, sel) => p.locator(sel).count();
const text = async (p, sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ');
const noSideways = async (p, where) => { const o = await p.evaluate(() => { const w = document.documentElement.clientWidth, box = document.querySelector('#modal .mbox'); return { page: document.documentElement.scrollWidth - w, box: box ? box.scrollWidth - box.clientWidth : 0 }; }); assert.ok(o.page <= 1 && o.box <= 1, where + ' scrolls sideways: ' + JSON.stringify(o)); };
const tall = async (p, sel, where) => { await sleep(450);   // a window grows in: measure it when it has arrived
  for (const h of await p.locator(sel).evaluateAll(l => l.filter(x => x.getClientRects().length).map(x => x.getBoundingClientRect().height))) assert.ok(h >= 40, where + ': a button is only ' + h + 'px high'); };
// nothing (the Staff Chat bubble) lies on top of the button
const onTop = (p, sel) => p.locator(sel).first().evaluate(x => { const r = x.getBoundingClientRect(); return [[r.left + 3, r.top + r.height / 2], [r.right - 3, r.top + r.height / 2], [r.left + r.width / 2, r.top + r.height / 2]].every(([a, c]) => x.contains(document.elementFromPoint(a, c))); });
const signIn = async (p, email, pw) => { await p.goto(base); await p.fill('#lu', email); await p.fill('#lp', pw); await p.click('#lf button[type=submit]'); await p.waitForSelector('main'); };
const choosePassword = async (p, link, pw) => { await p.goto(link); await p.waitForSelector('#lp2'); await p.fill('#lp', pw); await p.fill('#lp2', pw); await p.click('#lf button[type=submit]'); await p.waitForSelector('main, #rcCode'); if (await p.$('#rcCode')) { await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('main'); } };

try {
  const seller = await person({ width: 1360, height: 860 });
  let friendLink = '', ownLink = '';
  await t('the seller adds his own hotel (box ticked) and a friend\'s hotel (box left off)', async () => {
    await seller.goto(base); await seller.fill('#ln', 'Arpit'); await seller.fill('#lu', 'seller@example.com'); await seller.fill('#lp', 'masterpassword1'); await seller.click('#lf button[type=submit]'); await seller.waitForSelector('[data-act=mHotelNew]');
    await seller.click('[data-act=mMail]'); await seller.fill('#mm_user', 's@example.com'); await seller.fill('#mm_pass', 'app pass word'); await seller.click('[data-act=mMailSave]'); await seller.waitForSelector('#toast:has-text("Saved")');
    const add = async (name, owner, email, own, pic) => {
      await seller.click('[data-act=mHotelNew]'); await seller.fill('#mh_name', name); if (await seller.$('#mh_owner')) await seller.selectOption('#mh_owner', ''); await seller.fill('#mh_ownerName', owner); await seller.fill('#mh_ownerEmail', email); await seller.selectOption('#mh_template', 'ky55');
      assert.equal(await seller.isChecked('#mh_own'), false, 'private unless ticked'); if (own) await seller.check('#mh_own'); if (pic) await shot(seller, 'add-hotel');
      await seller.click('[data-act=mHotelSave]'); await seller.waitForSelector('#linkTxt, #modal .mbox:has-text("link is not shown")');
      let link = (await seller.$('#linkTxt')) ? await seller.inputValue('#linkTxt') : '';
      if (!link) { const mails = await (await fetch(`http://localhost:${port}/_mails`)).json(), m = mails.filter(x => x.to === email).pop(); link = /https?:\/\/\S+\?t=[a-f0-9]{64}/.exec(m.text || m.html)[0]; }
      await seller.click('#modal [data-act=closeModal]'); return link;
    };
    ownLink = await add('My Own Hotel', 'Arpit', 'me@example.com', true);
    friendLink = await add("Friend's Hotel", 'Sam Friend', 'friend@example.com', false, true);
  });

  const friend = await person();
  await t('the friend opens his link and gets the pop-up; it must be answered', async () => {
    await choosePassword(friend, friendLink, 'ownerpassword1');
    await friend.waitForSelector('#pvAsk'); await sleep(3200);
    const words = await text(friend, '#pvAsk');
    for (const s of ['Your hotel is private', 'cannot open your hotel or see your numbers', 'He cannot see', 'He can see', 'How full your hotel is', 'servers the software company runs', 'Who can see my hotel']) assert.ok(words.includes(s), 'pop-up says: ' + s);
    assert.equal(await count(friend, '#wnPop'), 0, "What's new waits");
    assert.equal(await friend.locator('#chFab').isVisible().catch(() => false), false, 'no Staff Chat bubble over it');
    await friend.keyboard.press('Escape'); await friend.mouse.click(30, 400); assert.equal(await count(friend, '#pvAsk'), 1, 'Escape and a click beside it do not close it');
    for (let i = 0; i < 3; i++) { await friend.keyboard.press('Tab'); assert.equal(await friend.evaluate(() => !!document.activeElement.closest('#pvAsk')), true, 'the keyboard stays inside'); }
    await tall(friend, '#pvAsk button', 'pop-up'); assert.ok(await onTop(friend, '#pvOk'));
    await shot(friend, 'popup-computer');
    await friend.setViewportSize(PHONE); await sleep(400); await noSideways(friend, 'pop-up on a phone'); assert.ok(await onTop(friend, '#pvOk')); await shot(friend, 'popup-phone'); await friend.setViewportSize(BIG);
  });
  await t('OK is kept on the server: it does not come back', async () => {
    await friend.click('#pvOk'); await friend.waitForSelector('#pvAsk', { state: 'detached' });
    await friend.reload(); await friend.waitForSelector('main'); await sleep(1500); assert.equal(await count(friend, '#pvAsk'), 0);
    assert.equal(await count(friend, '.pvstrip'), 0, 'no strip while nobody is let in');
    assert.equal(await count(friend, '.pvsteps'), 0, 'the old five-tick card is gone');
    await friend.waitForSelector('.sgcard'); assert.equal(await count(friend, '.sgcard'), 1, 'since Dec 30 2026 every new hotel gets the set-up guide card, also one the seller added');
  });

  const row = () => seller.locator('.mtab tr', { hasText: "Friend's Hotel" });
  await t('the seller sees "Private" and Open is locked', async () => {
    await seller.reload(); await seller.waitForSelector('[data-act=mHotelNew]');
    assert.ok((await row().innerText()).includes('Private')); assert.ok((await row().innerText()).includes('Only the owner can let you in'));
    assert.equal(await row().locator('button.pvlock').isDisabled(), true);
    const own = seller.locator('.mtab tr', { hasText: 'My Own Hotel' }); assert.ok(!(await own.innerText()).includes('Private')); assert.equal(await own.locator('[data-act=mOpen]').isEnabled(), true);
    await shot(seller, 'hotels-table');
    await seller.setViewportSize(PHONE); await sleep(300); await noSideways(seller, 'Hotels page on a phone'); await shot(seller, 'hotels-phone', { fullPage: true }); await seller.setViewportSize(BIG);
    await row().locator('[data-act=mHotelEdit]').click(); assert.ok((await text(seller, '#modal .mbox')).includes('This hotel is private')); await seller.click('#modal [data-act=closeModal]');
  });

  const nav = async (p, name) => { const a = p.locator('header nav [data-nav=' + name + ']').first(); if (!(await a.isVisible())) await p.locator('header nav .menu', { has: p.locator('[data-nav=' + name + ']') }).locator('> button').hover(); await a.click(); };
  const openSee = async p => { await nav(p, 'setup'); await p.click('[data-pv=open]'); await p.waitForSelector('#pvWin'); };
  await t('the friend lets support in for 1 hour from Setup > Who can see my hotel', async () => {
    await nav(friend, 'setup');
    const links = await text(friend, 'main .setcols'); assert.ok(links.includes('Privacy and Data') && links.includes('Who can see my hotel'), 'both pages are there');
    await friend.click('[data-pv=open]'); await friend.waitForSelector('#pvWin');
    assert.ok(!(await text(friend, '#pvWin')).includes('You stopped it'), 'no visit yet');
    for (let i = 0; i < 16; i++) { await friend.keyboard.press('Tab'); assert.equal(await friend.evaluate(() => !!document.activeElement.closest('#pvWin')), true, 'the keyboard stays inside'); }
    await friend.click('[data-pv=let][data-h="1"]'); await friend.waitForSelector('#pvWin [data-pv=stop]');
    await friend.click('#pvWin .mfoot [data-act=closeModal]');
    assert.match(await text(friend, '.pvstrip'), /Support can open this hotel until .*\d{1,2}:\d\d [AP]M/); await tall(friend, '.pvstrip button', 'strip');
    await nav(friend, 'home'); if (await friend.$('#wnPop')) await friend.click('#wnPop [data-wn=got]'); await shot(friend, 'support-strip');
  });
  await t('the seller can now open it, sees the strip without Stop, and the visit is listed', async () => {
    await seller.reload(); await seller.waitForSelector('[data-act=mHotelNew]');
    assert.ok((await row().innerText()).includes('let you in until')); assert.ok(/min left/.test(await row().innerText()));
    await shot(seller, 'hotels-table-let-in');
    await row().locator('[data-act=mOpen]').click(); await seller.waitForSelector('.pvstrip');
    assert.equal(await count(seller, '.pvstrip button'), 0); await sleep(1200); assert.equal(await count(seller, '#pvAsk'), 0, 'the pop-up is only for the owner');
    await nav(seller, 'setup'); assert.equal(await count(seller, '[data-pv=open]'), 0, 'the page is only for the owner');
    await openSee(friend); assert.match(await text(friend, '#pvWin .pvtab'), /1 hour .*Opened/); await noSideways(friend, 'visits');
  });
  await t('the friend stops it and the seller is out on his next click', async () => {
    await friend.click('#pvWin [data-pv=stop]'); await friend.waitForSelector('#pvWin [data-pv=let]');
    await friend.click('#pvWin .mfoot [data-act=closeModal]'); assert.equal(await count(friend, '.pvstrip'), 0);
    // his next request is refused and the screen goes back to the Hotels page (the 20 second check may already have done it)
    await seller.evaluate(() => (typeof S !== 'undefined' && S ? op('roomCond', { rooms: [S.config.rooms[0].no], cond: 'C' }) : null)).catch(() => {});
    await seller.waitForSelector('[data-act=mHotelNew]', { timeout: 8000 });
    assert.equal(await row().locator('button.pvlock').isDisabled(), true);
  });
  await t('the AI, booking-site and own e-mail settings', async () => {
    await openSee(friend);
    const words = await text(friend, '#pvWin');
    assert.ok(words.includes('The AI runs on a computer that belongs to the software owner. What you ask it and the photos you give it are sent there.'));
    assert.ok(words.includes("These bookings go through the software owner's Channex account, where he could see them."));
    assert.ok(words.includes('Not set up.'));
    for (const id of ['#pv_ai', '#pv_chx']) { assert.equal(await friend.isChecked(id), false); await friend.click(id); await friend.waitForFunction(s => { const x = document.querySelector(s); return x && x.checked && !x.disabled; }, id); }
    await friend.click('[data-pv=mailSave]'); await friend.waitForFunction(() => document.querySelector('#pv_mailmsg').textContent.length > 5);   // nothing typed: a plain message
    await friend.fill('#pv_user', 'desk@example.com'); await friend.fill('#pv_pass', 'made up app pass'); await friend.click('[data-pv=mailSave]'); await friend.waitForSelector('#pvWin [data-pv=mailClear]');
    assert.equal(await friend.inputValue('#pv_pass'), '', 'the password never comes back');
    await friend.click('[data-pv=mailTest]'); await friend.waitForSelector('#toast:has-text("Test e-mail sent")');
    await tall(friend, '#pvWin button', 'Who can see my hotel'); await noSideways(friend, 'Who can see my hotel');
    await friend.setViewportSize({ width: 1360, height: 1700 }); await sleep(300); await shot(friend, 'who-can-see-computer');
    await friend.setViewportSize(PHONE); await sleep(300); await noSideways(friend, 'Who can see my hotel on a phone'); await tall(friend, '#pvWin button', 'on a phone'); assert.equal(await friend.locator('#chFab').isVisible().catch(() => false), false);
    await shot(friend, 'who-can-see-phone-top');
    if (shots) { await friend.setViewportSize({ width: 390, height: 2700 }); await sleep(300); await shot(friend, 'who-can-see-phone'); }
    await friend.setViewportSize(BIG); await friend.click('#pvWin .mfoot [data-act=closeModal]');
  });
  await t('a hotel that is not private shows nothing new', async () => {
    const own = await person(); await choosePassword(own, ownLink, 'myownpassword1'); await sleep(3000);
    assert.equal(await count(own, '#pvAsk'), 0); assert.equal(await count(own, '.pvstrip'), 0);
    if (await own.$('#wnPop')) await own.click('#wnPop [data-wn=got]');
    await nav(own, 'setup'); assert.equal(await count(own, '[data-pv]'), 0); assert.ok((await text(own, 'main .setcols')).includes('Privacy and Data'));
  });
  await t('a person with Hotel Desk switched on sets up his own one hotel', async () => {
    const p = await person({ width: 1180, height: 760 });
    await p.context().addCookies([{ name: 'test_sso', value: encodeURIComponent(JSON.stringify({ email: 'sam@example.com', name: 'Sam Patel', canAddHotel: true })), url: `http://localhost:${port}/` }]);
    await p.goto(base); await p.waitForSelector('#pvNew');
    const words = await text(p, '#pvNew');
    for (const s of ['Set up your hotel', 'Welcome, Sam', 'add one hotel', 'Create my hotel', 'sam@example.com', 'Sign out']) assert.ok(words.includes(s), 'the screen says: ' + s);
    await p.fill('#pvn_name', 'Sunrise Inn'); await p.fill('#pvn_rooms', '40'); await shot(p, 'create');
    await p.setViewportSize(PHONE); await sleep(300); await noSideways(p, 'Set up your hotel on a phone'); await tall(p, '#pvNew button', 'create'); await shot(p, 'create-phone'); await p.setViewportSize({ width: 1180, height: 760 });
    await p.click('#pvn_go'); await p.waitForSelector('#pvAsk'); assert.equal(await count(p, '#rcCode'), 0, 'no recovery code step');
    await p.click('#pvOk'); await p.waitForSelector('#pvAsk', { state: 'detached' }); await p.waitForSelector('.sgcard'); await sleep(2800);
    assert.equal(await count(p, '#wnPop'), 0);
    // the set-up guide card (Dec 30 2026, setupguide.js) took the place of the five ticks: seven steps and a percent
    assert.equal(await count(p, '.pvsteps'), 0); assert.equal(await count(p, '.sgcard .sgdot'), 7);
    assert.equal(await count(p, '.sgcard .sgdot.done'), 0, '40 made-up rooms were made, but they are not the real rooms yet: nothing is done');
    assert.match(await text(p, '.sgcard'), /Set up your hotel 0%/); assert.match(await text(p, '.sgcard .sgnext'), /Step 1 of 7 Hotel name, address and phone/);
    await shot(p, 'steps'); await tall(p, '.sgcard button', 'steps');
    await p.setViewportSize(PHONE); await sleep(400); await noSideways(p, 'steps on a phone'); await tall(p, '.sgcard button', 'steps on a phone'); await shot(p, 'steps-phone'); await p.setViewportSize({ width: 1180, height: 760 });
    // a step ticks itself when the setting is really made
    await p.click('.sgcard [data-sg=open]'); await p.waitForSelector('#sgBox .sgstep.on[data-step=hotel]'); await p.click('.sgstep.on .sgself[data-sg=self]');
    await p.fill('#s_address', '100 Test Street'); await p.fill('#s_phone', '555 0100'); await p.click('main [data-act=setupSave]'); await p.waitForSelector('#toast:has-text("Saved")');
    await nav(p, 'home'); await p.waitForSelector('.sgcard .sgdot.done'); assert.equal(await count(p, '.sgcard .sgdot.done'), 1); assert.match(await text(p, '.sgcard'), /14%/); assert.match(await text(p, '.sgcard .sgnext'), /Step 2 of 7/);
    await p.click('.sgcard [data-sg=hide]'); await p.waitForSelector('.sgcard', { state: 'detached' }); await p.reload(); await p.waitForSelector('main'); await sleep(1200); assert.equal(await count(p, '.sgcard'), 0, 'hidden until it is brought back from Help');
    assert.equal(await count(p, '#pvAsk'), 0);
  });
  await t('no errors on any page', async () => assert.deepEqual(errors, []));
  console.log('private-ui: ' + n + ' checks ALL PASSED');
} finally { await b.close(); server.kill(); }
