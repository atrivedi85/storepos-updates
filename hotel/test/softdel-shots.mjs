// Makes the Deleted hotels pictures (Delete window, Deleted hotels list) from the local test server. Made-up hotels only.
//   PORT=8805 OWNER=1 node --no-warnings hotel/test/server.mjs "$PWD" 8805 &     (wait for "ready")
//   PORT=8805 node hotel/test/softdel-shots.mjs [outDir]       (default /mnt/user-data/outputs)
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const base = 'http://localhost:' + (process.env.PORT || 8805) + '/hotel/', out = process.argv[2] || '/mnt/user-data/outputs'; fs.mkdirSync(out, { recursive: true });
const errs = [];
const b = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }));
const m = await (await b.newContext({ viewport: { width: 1200, height: 800 } })).newPage(); m.on('pageerror', e => errs.push('PAGE ' + e.message)); m.on('dialog', d => d.accept());
await m.goto(base); await m.fill('#ln', 'Arpit'); await m.fill('#lu', 'seller@example.com'); await m.fill('#lp', 'masterpassword1'); await m.click('button[type=submit]'); await m.waitForSelector('[data-act=mHotelNew]');
await m.click('[data-act=mMail]'); await m.fill('#mm_user', 'sender@example.com'); await m.fill('#mm_pass', 'app pass word'); await m.click('[data-act=mMailSave]'); await m.waitForSelector('#toast:has-text("Saved")');
for (const [n, e] of [['Sample Inn', 'a@sample.com'], ['Harbor Lodge', 'h@harbor.com'], ['Pine Motel', 'p@pine.com']]) {
  await m.click('[data-act=mHotelNew]'); await m.fill('#mh_name', n); await m.fill('#mh_ownerName', 'Owner ' + n.split(' ')[0]); await m.fill('#mh_ownerEmail', e); await m.click('[data-act=mHotelSave]'); await m.waitForSelector('#linkTxt'); await m.click('[data-act=closeModal]');
}
const del = async name => { await m.locator('tr', { hasText: name }).locator('[data-act=mHotelEdit]').first().click(); await m.click('[data-act=mHotelDel]'); await m.waitForSelector('#binname'); await m.fill('#bn_name', name); };
await del('Sample Inn'); await m.screenshot({ path: path.join(out, 'softdel-1-delete-confirm.png') }); console.log('shot 1');
await m.click('[data-act=binNameGo]'); await m.waitForSelector('#toast:has-text("Deleted hotels")');
await del('Harbor Lodge'); await m.click('[data-act=binNameGo]'); await m.waitForSelector('#toast:has-text("Deleted hotels")'); await m.waitForTimeout(2500);
await m.click('[data-act=binOpen]'); await m.waitForSelector('#binlist [data-act=binRestore]'); await m.waitForTimeout(300);
await m.screenshot({ path: path.join(out, 'softdel-2-deleted-hotels.png') }); console.log('shot 2');
console.log(errs.length ? 'ERRORS ' + errs.join('\n') : 'no page errors'); await b.close();
