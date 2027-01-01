// "Alert my phone" on the master's Hotels page, in a real browser with a pretend Android app. Made-up data only.
//   node --no-warnings hotel/test/supportalert-ui.test.mjs "$PWD" [port]     SHOTS=/some/folder saves hdsa-*.png
import assert from 'node:assert/strict'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const repo = path.resolve(process.argv[2] || process.cwd()), port = +process.argv[3] || 8798, base = `http://localhost:${port}/hotel/`, shots = process.env.SHOTS || '';
const require = createRequire(process.env.PW_FROM || '/opt/npm-tools/node_modules/'), { chromium } = require('playwright');
const server = spawn(process.execPath, ['--no-warnings', path.join(repo, 'hotel/test/server.mjs'), repo, String(port)], { env: { ...process.env, OWNER: '1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => { server.stdout.on('data', d => /ready/.test(d) && ok()); server.on('exit', () => no(new Error('the test server did not start'))); });
const b = await chromium.launch({ args: ['--no-sandbox'] }), errors = []; let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const shot = async (p, name) => { if (!shots) return; await p.evaluate(() => { const x = document.getElementById('toast'); if (x) x.style.display = 'none'; }); await p.waitForTimeout(400); await p.screenshot({ path: path.join(shots, name + '.png') }); };
const txt = async p => (await p.locator('#saBox').innerText()).replace(/\s+/g, ' ');
try {
  const pc = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); pc.on('pageerror', e => errors.push(e.message));
  await t('the button is on the Hotels page; before it is on, the window says so', async () => {
    await pc.goto(base); await pc.fill('#ln', 'Seller'); await pc.fill('#lu', 'seller@example.com'); await pc.fill('#lp', 'masterpassword1'); await pc.click('#lf button[type=submit]'); await pc.waitForSelector('[data-sa=open]');
    await pc.click('[data-act=mMail]'); await pc.fill('#mm_user', 's@example.com'); await pc.fill('#mm_pass', 'app pass word'); await pc.click('[data-act=mMailSave]'); await pc.waitForTimeout(600);
    await pc.click('[data-sa=open]'); await pc.waitForSelector('#saBox'); assert.match(await txt(pc), /OFF This device does not get the alerts yet\./); assert.match(await txt(pc), /also get an e-mail at seller@example\.com/); assert.equal(await pc.locator('[data-sa=test]').count(), 0); await shot(pc, 'hdsa-pc');
  });
  const c = await b.newContext({ viewport: { width: 390, height: 844 } }); await c.addInitScript(() => { window.HotelAndroid = { getPushToken: () => 'pretend-phone-token-abcdefghijk' }; }); await c.route(/\/(pweye|speech|vault)\.js/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));   // files of the whole website that this small test site does not have
  const ph = await c.newPage(); ph.on('pageerror', e => errors.push(e.message));
  await t('in the Android app: turn on, still on after opening again, test, turn off', async () => {
    await ph.goto(base); await ph.fill('#lu', 'seller@example.com'); await ph.fill('#lp', 'masterpassword1'); await ph.click('#lf button[type=submit]'); await ph.waitForSelector('[data-sa=open]');
    await ph.click('[data-sa=open]'); await ph.click('[data-sa=on]'); await ph.waitForSelector('#saBox [data-sa=off]'); assert.match(await txt(ph), /ON This device gets the alerts\. Turned on for 1 phone\./); await shot(ph, 'hdsa-phone');
    await ph.reload(); await ph.click('[data-sa=open]'); await ph.waitForSelector('#saBox [data-sa=off]'); await ph.click('[data-sa=test]'); await ph.waitForFunction(() => /Test sent/.test((document.getElementById('toast') || {}).textContent || ''));
    await ph.evaluate(() => { document.getElementById('toast').textContent = ''; document.getElementById('toast').style.display = 'none'; }); await ph.click('[data-sa=off]'); await ph.waitForSelector('#saBox [data-sa=on]'); assert.match(await txt(ph), /Not turned on for any phone/);
  });
  await t('signing out turns that phone off', async () => {
    await ph.click('[data-sa=on]'); await ph.waitForSelector('#saBox [data-sa=off]'); await ph.click('#saBox [data-act=closeModal]'); await ph.locator('[data-act=logout]').first().click(); await ph.waitForSelector('#lp');
    await pc.click('#saBox [data-act=closeModal]'); await pc.click('[data-sa=open]'); await pc.waitForTimeout(500); assert.match(await txt(pc), /Not turned on for any phone/);
  });
  assert.deepEqual(errors, []); console.log('\nsupportalert-ui: ' + n + ' passed');
} finally { await b.close(); server.kill(); }
