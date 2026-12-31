// A page file that does not load must not leave Walk-In stuck on its first page (One Life front desk, Dec 28 2026). Real browser, made-up data only.
//   node --no-warnings hotel/test/loadfail.test.mjs "$PWD" [port]      SHOTS=/some/folder saves pictures.
import assert from 'node:assert/strict'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const repo = path.resolve(process.argv[2] || process.cwd()), port = +process.argv[3] || 8798, root = `http://localhost:${port}`, base = root + '/hotel/', shots = process.env.SHOTS || '';
const require = createRequire(process.env.PW_FROM || '/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const server = spawn(process.execPath, ['--no-warnings', path.join(repo, 'hotel/test/server.mjs'), repo, String(port)], { env: { ...process.env, OWNER: '1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => { server.stdout.on('data', d => /ready/.test(d) && ok()); server.on('exit', () => no(new Error('the test server did not start'))); });
const b = await chromium.launch({ args: ['--no-sandbox'] });
try {
  const m = await (await b.newContext()).newPage(); m.on('dialog', d => d.accept(''));
  await m.goto(base); await m.fill('#ln', 'Arpit'); await m.fill('#lu', 'seller@example.com'); await m.fill('#lp', 'masterpassword1'); await m.click('#lf button[type=submit]'); await m.waitForSelector('[data-act=mHotelNew]');
  await m.click('[data-act=mMail]'); await m.fill('#mm_user', 's@example.com'); await m.fill('#mm_pass', 'app pass word'); await m.click('[data-act=mMailSave]'); await m.waitForSelector('#toast:has-text("Saved")');
  await m.click('[data-act=mHotelNew]'); await m.fill('#mh_name', 'Demo Inn'); await m.fill('#mh_ownerName', 'Olive Owner'); await m.fill('#mh_ownerEmail', 'olive@example.com'); await m.selectOption('#mh_template', 'ky55'); await m.click('[data-act=mHotelSave]'); await m.waitForTimeout(1500);
  const mails = await (await fetch(root + '/_mails')).json(), x = mails.filter(y => y.to === 'olive@example.com').pop(), link = /https?:\/\/\S+\?t=[a-f0-9]{64}/.exec(x.text || x.html)[0].replace(/^https?:\/\/[^/]+/, root);
  const p = await (await b.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } })).newPage(); p.on('dialog', d => d.accept(''));
  await p.goto(link); await p.waitForSelector('#lp2'); await p.fill('#lp', 'ownerpassword1'); await p.fill('#lp2', 'ownerpassword1'); await p.click('#lf button[type=submit]'); await p.waitForSelector('main, #rcCode');
  if (await p.$('#rcOk')) { await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('main'); }
  // a new private hotel that is not live yet is asked first ("This makes your hotel live", setupguide.js, Dec 31 2026): its owner says yes
  const step2 = async () => { await p.evaluate(() => openNew('walkin')); if (await p.evaluate(() => typeof lvSoon === 'function' && lvSoon() && !ED)) { await p.waitForSelector('#lvBox'); await p.click('#lvYes'); } await p.click('[data-act=wizNext]'); };

  let asked = 0; await p.route('**/hotel/ota.js*', r => ++asked === 1 ? r.abort() : r.continue());
  await p.reload(); await p.waitForSelector('main'); await p.waitForFunction(() => typeof otaOnlyLeft === 'function');
  assert.equal(asked, 2); assert.equal(await p.$('#fileBad'), null); await step2(); await p.waitForSelector('.wzt'); console.log('ok  a file that failed once is fetched again by itself');

  await p.unroute('**/hotel/ota.js*'); await p.route('**/hotel/ota.js*', r => r.abort());
  await p.reload(); await p.waitForSelector('main'); await p.waitForSelector('#fileBad', { timeout: 15000 }); await step2(); await p.waitForSelector('.wzt');
  assert.equal(await p.innerText('.mtitle'), 'Room & Rate'); if (shots) await p.screenshot({ path: path.join(shots, 'load-1-bar.png') });
  await p.locator('.wzt [data-act=wizHi]').first().click(); await p.waitForFunction(() => document.querySelectorAll('#r_room option').length > 1);
  await p.selectOption('#r_room', { index: 1 }); await p.click('[data-act=wizNext]'); await p.waitForSelector('#r_last'); console.log('ok  without that file: a bar says so, and Walk-In still goes on to the guest page');

  await p.unroute('**/hotel/ota.js*'); await p.reload(); await p.waitForSelector('main'); await p.waitForTimeout(500); assert.equal(await p.$('#fileBad'), null);
  await p.evaluate(() => { window.__q = availOfType; availOfType = () => { throw new Error('made-up failure'); }; }); await step2(); await p.waitForSelector('.drawbad');
  if (shots) await p.screenshot({ path: path.join(shots, 'load-2-fail.png') });
  assert.equal(await p.$('#r_arrive'), null, 'the first page is not left on the screen'); assert.ok(await p.evaluate(() => [...UXQ.keys()].some(k => /Walk-In step 2/.test(k) && /made-up failure/.test(k))), 'the reason is kept for the owner');
  await p.click('[data-act=wizGo]'); await p.waitForSelector('#r_arrive'); await p.evaluate(() => { availOfType = window.__q; }); await p.click('[data-act=wizNext]'); await p.waitForSelector('.wzt'); console.log('ok  a page that cannot be drawn says so, BACK works, the reason is recorded');
  await p.evaluate(() => { window.__q = availOfType; availOfType = () => { throw new Error('x'); }; drawRes(); }); await Promise.all([p.waitForNavigation(), p.click('[data-act=pgReload]')]); await p.waitForSelector('main'); console.log('ok  Reload the page');
  console.log('ALL OK');
} finally { await b.close(); server.kill(); }
