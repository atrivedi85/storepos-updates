// Rollback probe: customers migrate on the new website, then the website is put back to origin/main with the SAME database.
//   git worktree add ../work-keyrev-main origin/main && (cd ../work-keyrev-main && bash cloud/build-public.sh)
//   MAIN=../work-keyrev-main PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs review-keys/rollback.mjs
import path from 'node:path';
import { createRequire } from 'node:module';
import { h, L, V, PW, NEW, say, post, get, login, person, company, oldCopy, saveCode, fake, resetToken } from './lib.mjs';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const MAIN = path.resolve(process.env.MAIN);
const moved = await person('moved@example.com'); await company(moved, 'Moved Co'); await oldCopy(moved.username, moved.dek);
const saved = await saveCode(moved, (await login(moved.username)).cookie);
const lost = await person('lost@example.com'); await company(lost, 'Lost Co'); await oldCopy(lost.username, lost.dek);
const savedLost = await saveCode(lost, (await login(lost.username)).cookie);
say('R', 'migrated on new code: copy present ' + !!L.findUser(moved.username).escrow);

const { start } = await import(MAIN + '/cloud/test/harness.mjs');
const old = await start({ publicDir: MAIN + '/cloud/public' }); await fetch(old.url + '/api/setup-needed'); const M = old.inst('ledger|main');
for (const t of L.rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")) {
  if (!M.rows("SELECT name FROM sqlite_master WHERE type='table' AND name=?", t.name).length) continue;
  M.sql.exec('DELETE FROM ' + t.name);
  for (const r of L.rows('SELECT * FROM ' + t.name)) M.sql.exec('INSERT INTO ' + t.name + '(' + Object.keys(r).join(',') + ') VALUES(' + Object.keys(r).map(() => '?').join(',') + ')', ...Object.values(r));
}
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const signIn = async (u, pw) => { const page = await (await browser.newContext()).newPage(); await page.goto(old.url + '/signin?next=%2Fbooks%2F'); await page.locator('#user').fill(u); await page.locator('#pw').fill(pw); await page.locator('#go').click(); await page.waitForTimeout(9000); return page; };
const p = await signIn(moved.username, PW);
await p.waitForFunction(() => window.ledgerDeskApp && document.getElementById('coSwitch'), null, { timeout: 30000 });
const open = await p.evaluate(() => ({ companies: window.ledgerServer.companies().map(c => c.name), current: window.ledgerFile.load() }));
say('R', 'OLD code, migrated person signs in with password: companies ' + JSON.stringify(open.companies) + ', books decrypt to the made-up content: ' + String(open.current).includes('MADE UP PAYEE Moved Co') + '; OLD code took a new key copy silently: ' + !!M.findUser(moved.username).escrow);
// forgot password on the old code, before that person has signed in again (no copy)
fake.useFakeMail(M); const call = async (u, body, cookie) => { const r = await fetch(old.url + u, { method: 'POST', headers: { 'x-ld': '1', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => ({})), cookie: r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ') }; };
await call('/api/forgot', { email: lost.username });
const q = await (await browser.newContext()).newPage(); q.on('dialog', d => d.accept());
await q.goto(old.url + '/signin?reset=' + resetToken()); await q.locator('#rPw').fill(NEW); await q.locator('#rPw2').fill(NEW); await q.locator('#go').click(); await q.locator('#rCode').waitFor();
say('R', 'OLD code, forgot password with no copy: asks for the recovery code: yes');
await q.locator('#rPw').fill(NEW); await q.locator('#rPw2').fill(NEW); await q.locator('#rCode').fill(savedLost.code); await q.locator('#go').click(); await q.waitForTimeout(8000);
say('R', 'OLD code, the code saved on the new website unlocks after a reset: ' + !M.findUser(lost.username).needRecovery + ' (went on to ' + q.url().replace(old.url, '') + ')');
// "I lost my code" while rolled back
const before = M.findUser(lost.username);
await call('/api/forgot', { email: lost.username }); const t = resetToken(); await call('/api/reset', { token: t, auth: await V.authFor(lost.username, PW) });
const lg = await call('/api/login', { username: lost.username, auth: await V.authFor(lost.username, PW) }), nv = await V.newVault(PW);
await call('/api/vault/restart', { old: await V.authFor(lost.username, PW), auth: await V.authFor(lost.username, PW), recAuth: await V.recAuthFor(lost.username, nv.recovery), vault: nv.vault }, lg.cookie);
const after = M.findUser(lost.username);
say('R', 'OLD code start-over (only if the old copy is gone): setAside kept ' + !!after.setAside + '; old recovery wrap still anywhere: ' + JSON.stringify(after).includes(before.vault.rec.ct));
say('R', 'row after rollback keeps flag noCopy=' + !!M.findUser(moved.username).noCopy + ' together with escrow=' + !!M.findUser(moved.username).escrow + ' -> on re-deploy that person is asked for a new code and the written one dies');
await browser.close(); h.close(); old.close(); process.exit(0);
