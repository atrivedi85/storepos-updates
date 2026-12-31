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
const openStep = async (p, id) => { if (!(await p.$(`.sgstep.on[data-step=${id}]`))) await p.click(`.sgstep[data-step=${id}] .sgsh`); await p.waitForSelector(`.sgstep.on[data-step=${id}] .sgbody`); };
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
    const add = async (name, owner, email, own) => {
      await seller.click('[data-act=mHotelNew]'); await seller.fill('#mh_name', name); if (await seller.$('#mh_owner')) await seller.selectOption('#mh_owner', ''); await seller.fill('#mh_ownerName', owner); await seller.fill('#mh_ownerEmail', email); await seller.selectOption('#mh_template', 'blank');
      if (own) await seller.check('#mh_own');
      await seller.click('[data-act=mHotelSave]'); await seller.waitForSelector('#linkTxt, #modal .mbox:has-text("link is not shown")');
      let link = (await seller.$('#linkTxt')) ? await seller.inputValue('#linkTxt') : '';
      if (!link) { const mails = await (await fetch(`http://localhost:${port}/_mails`)).json(), m = mails.filter(x => x.to === email).pop(); link = /https?:\/\/\S+\?t=[a-f0-9]{64}/.exec(m.text || m.html)[0]; }
      await seller.click('#modal [data-act=closeModal]'); return link;
    };
    links.big = await add('Maple Inn', 'Olive Owner', 'olive@maple.example', false);
    links.phone = await add('Pine Motel', 'Pat Owner', 'pat@pine.example', false);
    links.own = await add('Cedar Lodge', 'Arpit', 'me@cedar.example', true);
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
    await t(kind + ': the final check warns that going live (and the first reservation) ends set-up help; then 100%', async () => {
      await openStep(p, 'final'); const f = await text(p, '.sgstep.on');
      assert.match(f, /Going live ends set-up help/); assert.match(f, /My hotel is ready, go live/); assert.match(f, /Careful: the first reservation or check-in makes your hotel live and ends set-up help, even a practice one/);
      await p.locator('.sgstep.on').scrollIntoViewIfNeeded(); await noSideways(p, kind + ' final'); await S('06-final-check');
      await p.click('[data-sg=live]'); await waitPct(p, 100); await p.waitForSelector('.sgready');
      assert.match(await text(p, '.sgready'), /Your hotel is ready Well done\. You can take your first guest now\. Make the first reservation Add your staff/);
      await p.evaluate(() => { document.getElementById('sgBox').scrollTop = 0; }); await noSideways(p, kind + ' ready'); await S('07-ready-100');
      await p.click('.sgend [data-sg=close]'); await p.waitForSelector(phone ? '.phgrid' : '.hline'); await sleep(600); assert.equal(await p.locator('.sgcard').count(), 0, 'the Home card is gone at 100%');
      assert.equal((await p.evaluate(() => api('/account/privacy'))).setup.live, true, hotel + ' is live');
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
