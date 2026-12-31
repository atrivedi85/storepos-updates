// The set-up guide in a real browser: a new hotel at 0%, every step done on the screen, 100%. Computer (1280x800) and phone (390x844,
// the simple phone Home). The local test site, the real rules, made-up data only.
//   node --no-warnings hotel/test/setupguide-ui.test.mjs "$PWD" [port]        SHOTS=/some/folder saves screenshots (guide-*.png)
// Needs Playwright (/opt/npm-tools) and Chromium (PLAYWRIGHT_BROWSERS_PATH).
import assert from 'node:assert/strict'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const repo = path.resolve(process.argv[2] || process.cwd()), port = +process.argv[3] || 8797, base = `http://localhost:${port}/hotel/`, shots = process.env.SHOTS || '';
const require = createRequire(process.env.PW_FROM || '/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const server = spawn(process.execPath, ['--no-warnings', path.join(repo, 'hotel/test/server.mjs'), repo, String(port)], { env: { ...process.env, OWNER: '1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => { server.stdout.on('data', d => /ready/.test(d) && ok()); server.on('exit', () => no(new Error('the test server did not start'))); });
const b = await chromium.launch({ args: ['--no-sandbox'] }), errors = [];
const BIG = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 };
async function person(viewport, phone) {
  const c = await b.newContext({ viewport, ...(phone ? { isMobile: true, hasTouch: true } : {}) }), p = await c.newPage();
  if (phone) await p.addInitScript(() => { try { localStorage.setItem('hd_screen', 'phone'); } catch (e) { /* none */ } });   // the simple phone screens
  // the local test stand does not serve /pweye.js and /speech.js (they belong to the website, not to hotel/app): an empty file stands in, or the
  // "Part of Hotel Desk did not load" bar covers the bottom of a phone screen
  await p.route(/\/(pweye|speech)\.js/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' })); await p.route('**/books/vault.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept(''));
  return p;
}
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = async (p, name, o) => { if (!shots) return; await p.evaluate(() => { for (const id of ['toast', 'wnPop']) { const x = document.getElementById(id); if (x) x.style.display = 'none'; } }); await sleep(300); await p.screenshot({ path: path.join(shots, 'guide-' + name + '.png'), ...o }); };
const text = async (p, sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ');
const noSideways = async (p, where) => { const o = await p.evaluate(() => { const w = document.documentElement.clientWidth, box = document.querySelector('#modal .mbox'); return { page: document.documentElement.scrollWidth - w, box: box ? box.scrollWidth - box.clientWidth : 0 }; }); assert.ok(o.page <= 1 && o.box <= 1, where + ' scrolls sideways: ' + JSON.stringify(o)); };
const tall = async (p, sel, where, min = 40) => { await sleep(300);
  for (const h of await p.locator(sel).evaluateAll(l => l.filter(x => x.getClientRects().length).map(x => x.getBoundingClientRect().height))) assert.ok(h >= min, where + ': a button is only ' + h + 'px high'); };
const choosePassword = async (p, link, pw) => { await p.goto(link); await p.waitForSelector('#lp2'); await p.fill('#lp', pw); await p.fill('#lp2', pw); await p.click('#lf button[type=submit]'); await p.waitForSelector('main, #rcCode'); if (await p.$('#rcCode')) { await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('main'); } };
const pct = p => p.evaluate(() => SG.g && SG.g.pct);
const waitPct = (p, v) => p.waitForFunction(x => SG.g && SG.g.pct === x && !SG.busy, v);
// (the guide may open the next step by itself at the same moment: a click that landed on an already open step folds it, so look again)
const openStep = async (p, id) => { for (let i = 0; i < 3; i++) { if (await p.$(`.sgstep.on[data-step=${id}]`)) break; await p.click(`.sgstep[data-step=${id}] .sgsh`); await sleep(200); } await p.waitForSelector(`.sgstep.on[data-step=${id}] .sgbody`); };
// say one thing in the set-up chat, press "Yes, do it", close: the guide comes back by itself
async function inChat(p, sentence) {
  await p.waitForSelector('#scBox #scQ'); await p.waitForFunction(() => !SC.busy);
  await p.fill('#scQ', sentence); await p.click('#scGo');
  for (let i = 0; i < 6; i++) { await p.waitForFunction(() => !SC.busy && (SC.card || SC.q)); if (await p.$('[data-sc=yes]')) break; await p.click('[data-sc=ans]'); }   // a question first: take its first answer
  await p.click('[data-sc=yes]'); await p.waitForFunction(() => !SC.busy && !SC.card);
  await p.click('[data-sc=close]'); await p.waitForSelector('#sgBox .sgsteps');
}

try {
  const seller = await person(BIG); const links = {};
  await t('the seller adds three new hotels: two for other owners (private) and one of his own', async () => {
    await seller.goto(base); await seller.fill('#ln', 'Arpit'); await seller.fill('#lu', 'seller@example.com'); await seller.fill('#lp', 'masterpassword1'); await seller.click('#lf button[type=submit]'); await seller.waitForSelector('[data-act=mHotelNew]');
    await seller.click('[data-act=mMail]'); await seller.fill('#mm_user', 's@example.com'); await seller.fill('#mm_pass', 'app pass word'); await seller.click('[data-act=mMailSave]'); await seller.waitForSelector('#toast:has-text("Saved")');
    const add = async (name, owner, email, own, template) => {
      await seller.click('[data-act=mHotelNew]'); await seller.fill('#mh_name', name); if (await seller.$('#mh_owner')) await seller.selectOption('#mh_owner', ''); await seller.fill('#mh_ownerName', owner); await seller.fill('#mh_ownerEmail', email); await seller.selectOption('#mh_template', template || 'blank');
      if (own) await seller.check('#mh_own');
      await seller.click('[data-act=mHotelSave]'); await seller.waitForSelector('#linkTxt, #modal .mbox:has-text("link is not shown")');
      let link = (await seller.$('#linkTxt')) ? await seller.inputValue('#linkTxt') : '';
      if (!link) { const mails = await (await fetch(`http://localhost:${port}/_mails`)).json(), m = mails.filter(x => x.to === email).pop(); link = /https?:\/\/\S+\?t=[a-f0-9]{64}/.exec(m.text || m.html)[0]; }
      await seller.click('#modal [data-act=closeModal]'); return link;
    };
    links.big = await add('Maple Inn', 'Olive Owner', 'olive@maple.example', false);
    links.phone = await add('Pine Motel', 'Pat Owner', 'pat@pine.example', false);
    links.own = await add('Cedar Lodge', 'Arpit', 'me@cedar.example', true);
    links.tpl = await add('Birch Inn', 'Bea Owner', 'bea@birch.example', false, 'ky55');   // from the ready-made template, for another owner (private)
  });

  // the whole walk, once on a computer and once on a phone
  const walk = async (kind, viewport, link, hotel) => {
    const phone = kind === 'phone', p = await person(viewport, phone), S = n => shot(p, kind + '-' + n);
    await t(kind + ': a new private hotel opens on Home with the guide at 0% and a Start button', async () => {
      await choosePassword(p, link, 'ownerpassword1');
      await p.waitForSelector('#pvAsk [data-pv=ack]'); await p.click('#pvAsk [data-pv=ack]');
      await p.waitForSelector('.sgcard'); if (phone) await p.waitForSelector('.phgrid');
      assert.match(await text(p, '.sgcard'), /Set up your hotel 0%/); assert.match(await text(p, '.sgcard .sgnext'), /Step 1 of 7 Hotel name, address and phone .* Start/);
      assert.equal(await p.locator('.sgcard .sgdot').count(), 7); assert.equal(await p.locator('.sgcard .sgdot.done').count(), 0);
      assert.equal(await p.locator('.pvsteps').count(), 0, 'the old card is gone');
      await noSideways(p, kind + ' Home'); await tall(p, '.sgcard button', kind + ' card'); await S('01-home-0');
    });
    await t(kind + ': the guide page: a clear bar, "Step 1 of 7", the next step open and the others folded', async () => {
      await p.click('.sgcard [data-sg=open]'); await p.waitForSelector('#sgBox .sgsteps');
      assert.match(await text(p, '.sgprog'), /0% Step 1 of 7/); assert.equal(await p.locator('.sgstep').count(), 7); assert.equal(await p.locator('.sgstep.on').count(), 1);
      assert.match(await text(p, '.sgstep.on'), /Hotel name, address and phone .*printed on receipts.*No address or phone yet.*Tell the chat my address and phone.*Type it myself on the Property page/);
      // the AI helpers (setupai.js) are part of the app now: step 1 offers the website copy; without window.SetupAI there is none, and the guide still works
      assert.match(await text(p, '.sgstep.on'), /Copy from your hotel.s website/, 'step 1 offers the website copy');
      const noAi = await p.evaluate(() => { const keep = window.SetupAI; window.SetupAI = undefined; sgDraw(); const n = document.querySelectorAll('[data-sg=ai]').length, steps = document.querySelectorAll('.sgstep').length; window.SetupAI = keep; sgDraw(); return { n, steps }; });
      assert.deepEqual(noAi, { n: 0, steps: 7 }, 'no AI extras without window.SetupAI');
      assert.equal(await p.locator('.sgmore .sgm').count(), phone ? 0 : 12, 'the extra list is folded on a phone');
      await noSideways(p, kind + ' guide'); await tall(p, '#sgBox button, #sgBox a.sgself', kind + ' guide', phone ? 44 : 40); await S('02-guide-step-open');
    });
    await t(kind + ': step 1 by chat, and the guide comes back at 14%', async () => {
      await p.click('.sgstep.on [data-sg=chat]'); await inChat(p, '100 Main Street, Exampleville, KY 40000, phone 555-0100');
      await waitPct(p, 14); assert.match(await text(p, '.sgprog'), /14% Step 2 of 7/); assert.match(await text(p, '.sgstep.on'), /Time zone and check-in/);
    });
    await t(kind + ': step 2: the owner changes the time zone, then says it looks right', async () => {
      await openStep(p, 'times'); assert.match(await text(p, '.sgstep.on .sgnow'), /Eastern time \(it is \d+:\d\d [AP]M at your hotel now\) · check-in 3:00 PM · check-out 11:00 AM/);
      await p.click('[data-sg=tzopen]'); await p.waitForSelector('#sgTz'); await p.selectOption('#sgTz', 'America/Chicago');
      await noSideways(p, kind + ' time zone'); await tall(p, '.sgtz button, .sgtz select', kind + ' time zone', phone ? 44 : 40); await S('03-time-zone');
      await p.click('[data-sg=tz]'); await p.waitForSelector('#toast:has-text("Central time now")');
      await p.waitForFunction(() => SG.g && SG.g.tz === 'America/Chicago' && S.tz === 'America/Chicago'); assert.match(await text(p, '.sgstep.on .sgnow'), /Central time/);
      await p.click('.sgstep.on [data-sg=mark][data-key=times]'); await waitPct(p, 29);
    });
    await t(kind + ': Home shows the card partway (29%, Continue)', async () => {
      await p.click('.sgend [data-sg=close]'); await p.waitForSelector('.sgcard');
      assert.match(await text(p, '.sgcard'), /29%/); assert.match(await text(p, '.sgcard .sgnext'), /Step 3 of 7 Room types and rooms .* Continue/); assert.equal(await p.locator('.sgcard .sgdot.done').count(), 2);
      await S('04-home-partway'); await p.click('.sgcard [data-sg=open]'); await p.waitForSelector('#sgBox .sgsteps');
    });
    await t(kind + ': step 3 rooms by chat; step 4 the sample prices only count after "Yes, these prices are right"', async () => {
      await openStep(p, 'rooms'); await p.click('.sgstep.on [data-sg=chat]'); await inChat(p, '101 to 106 king, 107 to 110 two queens');
      await waitPct(p, 43); await openStep(p, 'prices'); assert.match(await text(p, '.sgstep.on .sgnow'), /King \$90\.00 · Two Queens \$95\.00 \(sample prices/);
      await p.click('.sgstep.on [data-sg=mark][data-key=prices]'); await waitPct(p, 57);
    });
    await t(kind + ': step 5 "We charge no tax"; step 6 ways to pay "Yes, this looks right"', async () => {
      await openStep(p, 'taxes'); assert.match(await text(p, '.sgstep.on .sgnow'), /All taxes are at 0% now/);
      await p.click('.sgstep.on [data-sg=mark][data-key=noTax]'); await waitPct(p, 71);
      await openStep(p, 'pay'); assert.match(await text(p, '.sgstep.on .sgnow'), /Cash, Check, Visa, Master Card, American Express, Discover, Direct Bill, Gift Card/);
      await p.click('.sgstep.on [data-sg=mark][data-key=pay]'); await waitPct(p, 86);
    });
    await t(kind + ': "More you can set up" does not move the percent', async () => {
      if (!(await p.$('.sgmore.on'))) await p.click('.sgmh'); await p.waitForSelector('.sgmore .sgm');
      assert.equal(await p.locator('.sgmore .sgm').count(), 12); assert.match(await text(p, '.sgmh'), /More you can set up 0 of 12 done · does not count toward the percent/);
      assert.match(await text(p, '.sgm[data-more=mail]'), /Guest e-mails are not sent until this is set up\. You type its app password yourself, on its own screen/);
      assert.match(await text(p, '.sgm[data-more=ota]'), /Set up by support/);
      await p.click('.sgm[data-more=logins] [data-key=alone]'); await p.waitForSelector('.sgm.done[data-more=logins]'); assert.equal(await pct(p), 86);
      await p.locator('.sgmore').scrollIntoViewIfNeeded(); await noSideways(p, kind + ' more'); await tall(p, '.sgmore button', kind + ' more', phone ? 44 : 40); await S('05-more');
    });
    await t(kind + ': WARN FIRST: Walk-In and Create Reservation ask "This makes your hotel live" before the first one; "Not yet" opens nothing', async () => {
      await p.click('.sgend [data-sg=close]'); await p.waitForSelector('.sgcard'); await p.evaluate(() => window.scrollTo(0, 0));
      const live = () => p.evaluate(async () => (await api('/account/privacy')).setup.live), wiz = () => p.evaluate(() => !!ED), noWiz = () => p.evaluate(() => { document.getElementById('modal').innerHTML = ''; ED = null; });
      const walkBtn = phone ? '.phgrid [data-ph=walk]' : 'main [data-act=walkIn]';
      // 1. Walk-In on Home
      await p.click(walkBtn); await p.waitForSelector('#lvBox');
      assert.equal(await text(p, '#lvBox .lvbox'), 'This makes your hotel live Going live ends set-up help: support can no longer set up your rooms and prices for you. Your first reservation or check-in makes the hotel live for good. Continue? Not yet Yes, go live and continue ◀ Back to the set-up guide');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'lvNo', 'the safe button has the focus'); assert.equal(await wiz(), false, 'nothing opened behind it');
      const look = await p.evaluate(() => { const b = document.querySelector('#lvBox .lvbox'), r = b.getBoundingClientRect(); return { bg: getComputedStyle(b).backgroundColor, in: r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1 }; });
      assert.deepEqual(look, { bg: 'rgb(255, 255, 255)', in: true }, 'a white pop-up that fits the screen'); await tall(p, '#lvBox button', kind + ' warning', phone ? 44 : 40); await S('09-warn-before-first-walk-in');
      await p.click('#lvNo'); await sleep(200); assert.equal(await p.locator('#lvBox').count(), 0); assert.equal(await wiz(), false, '"Not yet": no Walk-In form'); assert.equal(await live(), false);
      // 2. Create Reservation (computer: the Home button and the Create menu; phone: the full screens' own button, pressed for the person). Escape = "Not yet".
      if (!phone) {
        await p.click('main [data-act=newRes]'); await p.waitForSelector('#lvBox'); await p.keyboard.press('Escape'); await sleep(200); assert.equal(await p.locator('#lvBox').count(), 0); assert.equal(await wiz(), false);
        assert.ok(await p.locator('.menu .drop [data-act=walkIn]').count() >= 1 && await p.locator('.menu .drop [data-act=newRes]').count() >= 1, 'the Create menu has both');
        for (const a of ['walkIn', 'newRes']) { await p.evaluate(a => document.querySelector('.menu .drop [data-act=' + a + ']').click(), a); await p.waitForSelector('#lvBox'); await p.click('#lvNo'); await sleep(150); assert.equal(await wiz(), false, 'Create menu, ' + a); }
      }
      // 3. the link back to the set-up guide
      await p.evaluate(() => sgPress('act:newRes')); await p.waitForSelector('#lvBox'); await p.click('#lvGuide'); await p.waitForSelector('#sgBox .sgsteps'); assert.equal(await p.locator('#lvBox').count(), 0); assert.equal(await wiz(), false);
      await p.waitForSelector('.sgstep.on[data-step=final]'); await p.click('.sgend [data-sg=close]'); await p.waitForSelector('.sgcard');
      // 4. every other way in passes the same two places: a room on the Tape Chart, the scan-ID walk-in, the guide's practice reservation, and a request that would save one
      for (const [name, press] of [['openNew (Tape Chart cell, room list)', () => openNew('new', '101', B())], ['phone scan-ID walk-in', () => phScanNew()], ['group "+ reservation" / copy', () => startWiz('new', { id: 0, status: 'reserved', arrive: B(), depart: addDays(B(), 1), type: S.config.types[0].code, room: '' }, true)], ['AI Check-in', () => lvGate(() => { window.__went = 1; })]]) {
        await p.evaluate('(' + press + ')()'); await p.waitForSelector('#lvBox'); await p.click('#lvNo'); await sleep(150); assert.equal(await wiz(), false, name); assert.equal(await p.locator('#scan').count(), 0, name);
      }
      assert.equal(await p.evaluate(() => window.__went), undefined);
      const saved = await p.evaluate(() => { const r = S.config.rooms[0]; const q = op('resSave', { otaOk: true, last: 'Sample', first: 'Sam', arrive: B(), depart: addDays(B(), 1), type: r.type, room: r.no, source: 'Phone' }).then(() => 'saved', e => (e.cancelled ? 'cancelled: ' : 'error: ') + e.message); window.__q = q; return 1; });
      await p.waitForSelector('#lvBox'); await p.click('#lvNo'); assert.equal(await p.evaluate(() => window.__q), 'cancelled: Not saved. Your hotel is not live yet.', 'the last net: the request itself is not sent');
      assert.equal(await p.evaluate(async () => { await refresh(); return S.res.length; }), 0, 'no reservation was saved'); assert.equal(await live(), false, 'still not live');
      // 5. "Yes, go live and continue" goes on to what was pressed; the server alone decides when the hotel is live (only when one is saved)
      await p.click(walkBtn); await p.waitForSelector('#lvBox'); await p.click('#lvYes'); await p.waitForSelector('#modal .pgback'); assert.match(await text(p, '#modal .pgback'), /Stay Information/, 'the Walk-In form opened'); assert.equal(await p.evaluate(() => ED.mode + '/' + ED.lvYes), 'walkin/true');
      assert.equal(await live(), false, 'opening the form saves nothing'); await noWiz();
      await p.evaluate(() => sgPress('act:newRes')); await p.waitForSelector('#modal .pgback'); assert.equal(await p.locator('#lvBox').count(), 0, 'not asked twice within a few minutes'); await noWiz();
      await p.evaluate(() => { LV.at = 0; sgPress('act:newRes'); }); await p.waitForSelector('#lvBox'); await p.click('#lvNo'); await sleep(150);   // later, still not live: asked again
      await p.click('.sgcard [data-sg=open]'); await p.waitForSelector('#sgBox .sgsteps');
    });
    await t(kind + ': the final check warns that going live (and the first reservation) ends set-up help; then 100%', async () => {
      await openStep(p, 'final'); const f = await text(p, '.sgstep.on');
      assert.match(f, /Going live ends set-up help/); assert.match(f, /My hotel is ready, go live/); assert.match(f, /Careful: the first reservation or check-in makes your hotel live and ends set-up help, even a practice one/);
      await p.locator('.sgstep.on').scrollIntoViewIfNeeded(); await noSideways(p, kind + ' final'); await S('06-final-check');
      await p.click('[data-sg=live]'); await waitPct(p, 100); await p.waitForSelector('.sgready');
      assert.match(await text(p, '.sgready'), /Your hotel is ready Well done\. You can take your first guest now\. Make the first reservation Add your staff/);
      await p.evaluate(() => { document.getElementById('sgBox').scrollTop = 0; }); await noSideways(p, kind + ' ready'); await S('07-ready-100');
      await p.click('.sgend [data-sg=close]'); await p.waitForSelector(phone ? '.phgrid' : '.hline'); await sleep(600); assert.equal(await p.locator('.sgcard').count(), 0, 'the Home card is gone at 100%');
      assert.equal((await p.evaluate(() => api('/account/privacy'))).setup.live, true, hotel + ' is live');
      // a hotel that is live: no warning any more, Walk-In opens at once
      await p.evaluate(() => { LV.at = 0; }); await p.click(phone ? '.phgrid [data-ph=walk]' : 'main [data-act=walkIn]'); await p.waitForSelector('#modal .pgback'); assert.equal(await p.locator('#lvBox').count(), 0, 'live: no warning');
      assert.equal(await p.evaluate(() => lvSoon()), false); await p.evaluate(() => { document.getElementById('modal').innerHTML = ''; ED = null; });
    });
    return p;
  };
  const big = await walk('computer', BIG, links.big, 'Maple Inn');
  await walk('phone', PHONE, links.phone, 'Pine Motel');

  await t('the guide can be opened again from Help and from Hotel Configuration; "do it myself" opens the Setup page with a way back', async () => {
    await big.click('.hlpline'); await big.waitForSelector('#asBox [data-sg=open]'); await big.click('#asBox [data-sg=open]'); await big.waitForSelector('#sgBox .sgready'); assert.equal(await big.locator('#asBox').count(), 0);
    await openStep(big, 'taxes'); await big.click('.sgstep.on .sgself'); await big.waitForSelector('h1:has-text("Taxes"), .setup h1, main h1'); assert.equal(await big.evaluate(() => view.name + '/' + view.setup), 'setup/taxes');
    await big.waitForSelector('#sgBack'); await big.click('#sgBack'); await big.waitForSelector('#sgBox .sgsteps'); await big.click('.sgend [data-sg=close]');
    await big.evaluate(() => { view.name = 'setup'; view.setup = ''; render(); }); await big.waitForSelector('.setcol a[data-sg=open]'); await big.click('.setcol a[data-sg=open]'); await big.waitForSelector('#sgBox .sgsteps');
    await big.click('.sgend [data-sg=close]');
  });

  await t('a hotel the master added for himself (not private): its owner gets the same card; the final step has no go-live', async () => {
    const p = await person(BIG); await choosePassword(p, links.own, 'ownerpassword1'); await p.waitForSelector('.sgcard');
    assert.match(await text(p, '.sgcard'), /Set up your hotel 0%/); await shot(p, 'computer-08-master-added-hotel');
    await p.evaluate(async () => { await op('configSave', { config: { address: '9 Cedar Road', phone: '555-0177' } }); for (const k of ['times', 'pay', 'noTax']) await op('setupGuide', { act: 'mark', key: k }); });
    await p.click('.sgcard [data-sg=open]'); await p.waitForSelector('#sgBox .sgsteps'); await waitPct(p, 57);
    await openStep(p, 'final'); assert.match(await text(p, '.sgstep.on'), /Room types and rooms Prices/); assert.equal(await p.locator('[data-sg=live]').count(), 0); assert.equal(await p.locator('[data-sg=practice]').count(), 0, 'no practice reservation while steps are missing');
    // window.SetupAI (another helper's work): its buttons show only when it says it can, and call it
    await p.evaluate(() => { window.__ai = []; window.SetupAI = { can: { rates: true, taxes: false, site: true, importHelp: true }, photo: k => window.__ai.push('photo:' + k), site: () => window.__ai.push('site'), importHelp: () => window.__ai.push('import') }; sgDraw(); });
    await openStep(p, 'prices'); assert.match(await text(p, '.sgstep.on'), /Take a photo of your price list/);
    await openStep(p, 'taxes'); assert.ok(!/Take a photo of a tax notice/.test(await text(p, '.sgstep.on')), 'taxes: it said it cannot');
    await openStep(p, 'hotel'); assert.match(await text(p, '.sgstep.on'), /Copy from your hotel’s website/);
    await p.click('.sgstep.on [data-sg=ai][data-k=site]'); await p.waitForFunction(() => window.__ai.join() === 'site'); await p.waitForSelector('#sgBox .sgsteps');
    assert.match(await text(p, '.sgm[data-more=import]'), /Bring over guests and bookings from your old system/);
    await p.click('.sgend [data-sg=close]'); await p.waitForSelector('.sgcard');
    // no internet: the guide says so plainly and changes nothing
    await p.context().setOffline(true); await p.click('.sgcard [data-sg=open]'); await p.waitForSelector('#sgBox .sgwarn');
    assert.match(await text(p, '#sgBox .sgwarn'), /No internet connection\. The set-up guide needs the internet\. Nothing was changed\./);
    await p.context().setOffline(false);
    // WARN FIRST never shows in a hotel that is not private
    await p.reload(); await p.waitForSelector('.sgcard'); assert.equal(await p.evaluate(() => lvSoon() || lvNeed()), false);
    await p.evaluate(async () => { const c = JSON.parse(JSON.stringify(S.config)); c.rooms = [{ no: '101', type: c.types[0].code, floor: '1' }]; await op('configSave', { config: { rooms: c.rooms } }); await refresh(); });
    await p.click('main [data-act=walkIn]'); await p.waitForSelector('#modal .pgback'); assert.equal(await p.locator('#lvBox').count(), 0, 'not private: no warning');
  });

  // ---- a hotel made from the ready-made template (private, another owner): 0% until each of rooms, prices and taxes got its "Yes" ----
  let tplBig, tplId;
  const signIn = async (viewport, phone, email, pw) => { const p = await person(viewport, phone); await p.goto(base); await p.fill('#lu', email); await p.fill('#lp', pw); await p.click('#lf button[type=submit]'); await p.waitForSelector(phone ? '.phgrid' : 'main .hline, main .sgcard'); return p; };
  await t('TEMPLATE: a hotel from the ready-made template starts at 0%, shows what is filled in, and each step counts after its "Yes, these ... are right"', async () => {
    const p = tplBig = await person(BIG); await choosePassword(p, links.tpl, 'ownerpassword1'); await p.waitForSelector('#pvAsk [data-pv=ack]'); await p.click('#pvAsk [data-pv=ack]'); await p.waitForSelector('.sgcard');
    tplId = await p.evaluate(() => PV.h.id);
    assert.match(await text(p, '.sgcard'), /Set up your hotel 0%/); assert.equal(await p.locator('.sgcard .sgdot.done').count(), 0); await shot(p, 'computer-10-template-home-0');
    const ph = await signIn(PHONE, true, 'bea@birch.example', 'ownerpassword1'); await ph.waitForSelector('.sgcard'); assert.match(await text(ph, '.sgcard'), /Set up your hotel 0%/); await noSideways(ph, 'phone template Home'); await shot(ph, 'phone-10-template-home-0');
    // the phone: the rooms step lists every room number and has the Yes button
    await ph.click('.sgcard [data-sg=open]'); await ph.waitForSelector('#sgBox .sgsteps'); await openStep(ph, 'rooms');
    assert.match(await text(ph, '.sgstep.on'), /55 rooms: 19 King.*\(ready-made rooms: say they are right, or change them\).*Yes, these rooms are right.*These rooms came ready-made with your hotel\. Are they your real rooms\?.*King \(19\): 102, 107, /);
    await ph.locator('.sgstep.on').scrollIntoViewIfNeeded(); await noSideways(ph, 'phone template rooms'); await tall(ph, '.sgstep.on button', 'phone template rooms', 44); await shot(ph, 'phone-11-template-confirm-rooms');
    // the computer: say the address, then the three confirms one after the other
    await p.evaluate(() => op('configSave', { config: { address: '7 Birch Road', phone: '555-0166' } })); await p.click('.sgcard [data-sg=open]'); await p.waitForSelector('#sgBox .sgsteps'); await waitPct(p, 14);
    await openStep(p, 'prices'); assert.match(await text(p, '.sgstep.on .sgnow'), /Check your rooms first \(step 3\)\./); assert.equal(await p.locator('.sgstep.on [data-key=prices]').count(), 0, 'prices wait for the rooms');
    await openStep(p, 'rooms'); assert.equal(await p.locator('.sgrooms li').count(), 9); assert.match(await text(p, '.sgrooms'), /King \(19\): 102, 107, .*Two Queens Suite \(3\): 104, 106, 206/);
    await noSideways(p, 'template rooms'); await shot(p, 'computer-11-template-confirm-rooms');
    await p.click('.sgstep.on [data-sg=mark][data-key=rooms]'); await waitPct(p, 29); assert.equal(await p.locator('.sgstep.done[data-step=rooms]').count(), 1);
    await openStep(p, 'prices'); assert.match(await text(p, '.sgstep.on .sgnow'), /King \$80\.00 · .*\(ready-made prices: say they are right, or change them\)/); await shot(p, 'computer-12-template-confirm-prices');
    await p.click('.sgstep.on [data-sg=mark][data-key=prices]'); await waitPct(p, 43);
    await openStep(p, 'taxes'); const tx = await text(p, '.sgstep.on');
    assert.match(tx, /State Tax 6\.24% · City \/ County Tax 3% · Occupancy Tax 1% \(ready-made taxes: say they are right, or change them\)/); assert.match(tx, /Yes, these taxes are right/); assert.match(tx, /These taxes came ready-made with your hotel\. Check each percent against your tax notice\. You are responsible for the right tax\./);
    assert.ok(!/We charge no tax/.test(tx), 'no "no tax" button while a tax above 0 is filled in'); await shot(p, 'computer-13-template-confirm-taxes');
    await p.click('.sgstep.on [data-sg=mark][data-key=taxes]'); await waitPct(p, 57); assert.equal(await p.locator('.sgstep.on [data-key=taxes]').count(), 0);
    // the phone sees the same percent (one calculation on the server)
    await ph.click('.sgend [data-sg=close]'); await ph.waitForSelector('.sgcard'); await ph.evaluate(() => sgLoad(true)); await ph.waitForFunction(() => SG.g && SG.g.pct === 57); await ph.close();
  });

  // ---- TIME ZONE: a manager may change it now; a front desk login with the Setup switch may not ----
  await t('TIME ZONE: a manager changes the time zone (computer and phone); a login that only has the Setup switch is told who can', async () => {
    const o = tplBig; await o.click('.sgend [data-sg=close]'); await o.waitForSelector('.sgcard');
    const mk = async (email, name, role) => { const r = await o.evaluate(([email, name, role]) => api('/account/userSave', { email, name, role }), [email, name, role]); return r.link; };
    const mlink = await mk('max@birch.example', 'Max Manager', 'manager'), dlink = await mk('dee@birch.example', 'Dee Desk', 'desk');
    await o.evaluate(() => op('permsSave', { email: 'dee@birch.example', role: 'desk', can: { setup: true } }));
    const m = await person(BIG); await choosePassword(m, mlink, 'managerpassword1'); await m.waitForSelector('.sgcard'); assert.equal(await m.evaluate(() => S.me.role), 'manager');
    await m.click('.sgcard [data-sg=open]'); await m.waitForSelector('#sgBox .sgsteps'); await openStep(m, 'times'); assert.match(await text(m, '.sgstep.on .sgnow'), /Eastern time/);
    await m.click('[data-sg=tzopen]'); await m.waitForSelector('#sgTz'); assert.equal(await m.locator('.sgtz .sgwarn').count(), 0, 'no refusal for a manager'); await m.selectOption('#sgTz', 'America/Chicago');
    await noSideways(m, 'manager time zone'); await shot(m, 'computer-14-manager-time-zone');
    await m.click('[data-sg=tz]'); await m.waitForSelector('#toast:has-text("Central time now")'); await m.waitForFunction(() => SG.g && SG.g.tz === 'America/Chicago' && S.tz === 'America/Chicago');
    assert.match(await text(m, '.sgstep.on .sgnow'), /Central time/); await shot(m, 'computer-15-manager-time-zone-changed');
    assert.equal(await o.evaluate(async () => (await api('/auth/whoami')).hotel.tz), 'America/Chicago', 'saved for the whole hotel');
    assert.ok((await o.evaluate(() => api('/account/privacy'))).visits.some(v => /time zone was changed to America\/Chicago by Max Manager/.test(v.text)), 'the owner sees that the manager did it');
    // the same manager on a phone
    const mp = await signIn(PHONE, true, 'max@birch.example', 'managerpassword1'); await mp.waitForSelector('.sgcard'); await mp.click('.sgcard [data-sg=open]'); await mp.waitForSelector('#sgBox .sgsteps'); await openStep(mp, 'times');
    await mp.click('[data-sg=tzopen]'); await mp.waitForSelector('#sgTz'); await mp.selectOption('#sgTz', 'America/Denver'); await mp.locator('.sgtz').scrollIntoViewIfNeeded(); await noSideways(mp, 'phone manager time zone'); await tall(mp, '.sgtz button, .sgtz select', 'phone manager time zone', 44); await shot(mp, 'phone-14-manager-time-zone');
    await mp.click('[data-sg=tz]'); await mp.waitForSelector('#toast:has-text("Mountain time now")'); await mp.waitForFunction(() => SG.g && SG.g.tz === 'America/Denver'); await mp.close();
    // front desk with the Setup switch: sees the guide, and a plain sentence instead of the list
    const d = await person(BIG); await choosePassword(d, dlink, 'deskpassword12'); await d.waitForSelector('main'); await d.evaluate(() => sgOpen('times')); await d.waitForSelector('#sgBox .sgsteps'); await openStep(d, 'times');
    await d.click('[data-sg=tzopen]'); await d.waitForSelector('.sgtz .sgwarn'); assert.equal(await text(d, '.sgtz .sgwarn'), 'Only the owner or a manager can change the time zone.'); assert.equal(await d.locator('#sgTz').count(), 0);
    assert.match(await d.evaluate(() => op('setupGuide', { act: 'tz', tz: 'America/Chicago' }).then(() => 'changed', e => e.status + ' ' + e.message)), /^403 Only the owner or a manager can change the time zone\.$/);
    await shot(d, 'computer-16-desk-cannot-change-time-zone'); await d.close(); await m.close();
  });

  await t('WARN FIRST: after "Yes, go live and continue" the first reservation is saved, the hotel is live, and nobody is asked again', async () => {
    const o = tplBig; assert.equal(await o.evaluate(() => lvSoon()), true); assert.equal(await o.evaluate(async () => (await api('/account/privacy')).setup.live), false);
    await o.evaluate(() => { const r = S.config.rooms[0]; window.__q = op('resSave', { otaOk: true, last: 'Sample', first: 'Sam', arrive: B(), depart: addDays(B(), 1), type: r.type, room: r.no, source: 'Phone' }).then(x => 'saved ' + (x.conf ? 'with a confirmation number' : ''), e => 'error: ' + e.message); });
    await o.waitForSelector('#lvBox'); await o.click('#lvYes'); assert.equal(await o.evaluate(() => window.__q), 'saved with a confirmation number');
    assert.equal(await o.evaluate(() => PV.h.setup.live), true, 'the page knows at once'); assert.equal(await o.evaluate(async () => (await api('/account/privacy')).setup.live), true, 'the server made it live, as before');
    await o.evaluate(async () => { LV.at = 0; await refresh(); }); assert.equal(await o.evaluate(() => S.res.length), 1);
    await o.click('main [data-act=walkIn]'); await o.waitForSelector('#modal .pgback'); assert.equal(await o.locator('#lvBox').count(), 0);
  });

  await t('WARN FIRST: the seller inside a private hotel that is not live (support visit) is never asked', async () => {
    const o = await signIn(BIG, false, 'pat@pine.example', 'ownerpassword1'); await o.close();   // Pine Motel is live by now; a fresh private hotel is needed: Birch Inn is live too, so the rule itself is checked on the page
    assert.equal(await seller.evaluate(() => typeof lvSoon === 'function' && lvSoon()), false, 'the master: never');
    const r = await seller.evaluate(() => { const keepS = S, keepH = PV.h; try { S = { me: { master: true, role: 'owner' }, config: {} }; PV.h = { id: 'x', private: true, setup: { live: false, on: true } }; return [lvSoon(), lvNeed()]; } finally { S = keepS; PV.h = keepH; } });
    assert.deepEqual(r, [false, false], 'the master in a private hotel that is not live: no warning');
  });

  await t('the seller in a private hotel during a support visit gets no card and no guide', async () => {
    const o = await person(BIG); await o.goto(base); await o.fill('#lu', 'pat@pine.example'); await o.fill('#lp', 'ownerpassword1'); await o.click('#lf button[type=submit]'); await o.waitForSelector('main');
    const id = await o.evaluate(async () => { await op('setupGuide', { act: 'show' }); await api('/account/supportOpen', { hours: 1 }); return PV.h.id; });
    await seller.reload(); await seller.waitForSelector('[data-act=mHotelNew]');
    await seller.evaluate(async id => { await api('/master/open', { id }); location.reload(); }, id); await seller.waitForSelector('.pvstrip');
    await sleep(800); assert.equal(await seller.locator('.sgcard').count(), 0); assert.equal(await seller.evaluate(() => sgMay()), false);
    const r = await seller.evaluate(() => op('setupGuide', { act: 'get' }).then(() => 'answered', e => e.status + ' ' + e.message)); assert.match(r, /^403 .*private/);
  });

  assert.deepEqual(errors, [], 'no script errors on any page');
  console.log('\nsetup guide in a real browser: ALL ' + n + ' PASSED');
} finally { await b.close(); server.kill(); }
