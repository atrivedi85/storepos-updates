// Makes the "What's new" pictures (computer and phone size, plus the bell menu) from the local test server. Made-up hotel only.
//   PORT=8803 OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8803 &     (wait for "ready")
//   PORT=8803 node hotel/test/whatsnew-shots.mjs [outDir]       (default /mnt/user-data/outputs)
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const base = 'http://localhost:' + (process.env.PORT || 8803) + '/hotel/', out = process.argv[2] || '/mnt/user-data/outputs'; fs.mkdirSync(out, { recursive: true });
const errs = [];
const b = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }));
const mctx = await b.newContext({ viewport: { width: 1400, height: 900 } }), m = await mctx.newPage(); m.on('dialog', d => d.accept(''));
await m.goto(base); await m.fill('#ln', 'Arpit'); await m.fill('#lu', 'seller@example.com'); await m.fill('#lp', 'masterpassword1'); await m.click('button[type=submit]'); await m.waitForSelector('[data-act=mHotelNew]');
await m.click('[data-act=mMail]'); await m.fill('#mm_user', 'sender@example.com'); await m.fill('#mm_pass', 'app pass word'); await m.click('[data-act=mMailSave]'); await m.waitForSelector('#toast:has-text("Saved")');
await m.click('[data-act=mHotelNew]'); await m.fill('#mh_name', 'Demo Inn'); await m.fill('#mh_ownerName', 'Olive Owner'); await m.fill('#mh_ownerEmail', 'olive@demo.com'); await m.selectOption('#mh_template', 'ky55'); await m.click('[data-act=mHotelSave]'); await m.waitForSelector('#linkTxt');
const link = await m.inputValue('#linkTxt'); await mctx.close();
// the owner signs in once, then each picture is a fresh "refresh" of the page in a new window of the same browser
const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push('PAGE ' + e.message));
await p.goto(link); await p.waitForSelector('#lp2'); await p.fill('#lp', 'ownerpassword1'); await p.fill('#lp2', 'ownerpassword1'); await p.click('button[type=submit]');
await p.waitForSelector('main, #rcCode'); if (await p.$('#rcCode')) { await p.check('#rcOk'); await p.click('#rcGo'); await p.waitForSelector('main'); }
await p.waitForTimeout(3500);   // the page looks every 2.5 seconds whether the box is due
await p.screenshot({ path: path.join(out, 'whatsnew-1-computer-popup.png') }); console.log('shot 1');
const popShown = await p.$('#wnPop'); if (!popShown) errs.push('the box did not show');
await p.reload(); await p.waitForSelector('main'); await p.waitForTimeout(3500); if (await p.$('#wnPop')) errs.push('the box showed AGAIN after a refresh'); else console.log('after the refresh the box does not come back: ok');
// a person who has not seen it (clear the memory) on a phone-size screen
await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('hd_wn_')).forEach(k => localStorage.removeItem(k)));
await p.setViewportSize({ width: 390, height: 844 }); await p.reload(); await p.waitForSelector('main, .phhead'); await p.waitForTimeout(3500);
await p.screenshot({ path: path.join(out, 'whatsnew-2-phone-popup.png') }); console.log('shot 2'); if (!(await p.$('#wnPop'))) errs.push('no box on the phone-size screen');
// bell menu with "What's new" (computer size): clear the memory so the dot shows, but keep the box away by marking it as shown
await p.evaluate(() => { Object.keys(localStorage).filter(k => k.startsWith('hd_wn_seen_')).forEach(k => localStorage.removeItem(k)); });
await p.setViewportSize({ width: 1400, height: 900 }); await p.reload(); await p.waitForSelector('main'); await p.waitForTimeout(800);
await p.click('.nfbell'); await p.waitForSelector('#nfwin [data-wn=open]'); await p.waitForTimeout(500);
await p.screenshot({ path: path.join(out, 'whatsnew-3-bell-menu.png') }); console.log('shot 3');
await p.click('#nfwin [data-wn=open]'); await p.waitForSelector('#wnAll'); await p.waitForTimeout(400);
await p.screenshot({ path: path.join(out, 'whatsnew-4-full-list.png') }); console.log('shot 4');
console.log(errs.length ? 'ERRORS ' + errs.join('\n') : 'no page errors'); await b.close();
