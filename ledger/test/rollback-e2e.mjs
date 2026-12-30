// What happens if the website is ever put back to how it was before the recovery-code step (made-up people).
// "Before" is pinned to commit ab0bddd3. See docs/privacy-keys-go-live.md.
// Run (from the repo root, full git history):
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/rollback-e2e.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
const ROOT = fileURLToPath(new URL('../..', import.meta.url)), BEFORE = 'ab0bddd3', PW = 'correct horse battery', NEW = 'a brand new password';
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('PASS ' + m); };

// two copies of the old website: as it was, and with docs/privacy-keys-rollback.patch
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-rollback-'));
function oldSite(name, patch) {
  const dir = path.join(tmp, name); fs.mkdirSync(dir);
  execFileSync('bash', ['-c', 'git -C "$0" archive "$1" | tar x -C "$2"', ROOT, BEFORE, dir]);
  if (patch) execFileSync('git', ['apply', path.join(ROOT, 'docs/privacy-keys-rollback.patch')], { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: tmp } });
  execFileSync('bash', ['cloud/build-public.sh'], { cwd: dir, stdio: 'ignore' });
  return dir;
}
const plain = oldSite('plain', false), patched = oldSite('patched', true);

// ---------- people who have already saved a code on the new website ----------
const now = await start(); await fetch(now.url + '/api/setup-needed'); const L = now.inst('ledger|main');
const J = { 'x-ld': '1', 'content-type': 'application/json' };
const post = async (base, p, body, cookie, more) => { const r = await fetch(base + p, { method: 'POST', headers: { ...J, ...(cookie ? { cookie } : {}), ...more }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => ({})), cookie: r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ') }; };
async function migrated(username) {
  const nv = await V.newVault(PW), u = { username, email: username, name: username.split('@')[0], apps: { books: true }, created: new Date().toISOString(), vault: nv.vault };
  L.setPw(u, await V.authFor(username, PW)); L.setRec(u, await V.recAuthFor(username, nv.recovery)); L.saveUser(u);
  const cookie = (await post(now.url, '/api/login', { username, auth: await V.authFor(username, PW) })).cookie;
  await post(now.url, '/api/me/keys', await V.newPersonKeys(nv.dek), cookie);
  const ck = await V.newCompanyKey(), file = V.newCompanyFile(), json = JSON.stringify({ ver: 1, company: username + ' Sample Co', accounts: [{ id: 'bank1', name: 'Checking', type: 'asset', detail: 'bank', sys: '' }], txns: [], rules: [], deleted: [] });
  const made = await post(now.url, '/api/companies/create?file=' + file, await V.sealBooks(ck, json), cookie, { 'X-LD-Key': await V.lockCompanyKeyFor(L.findUser(username).pub, ck) }); assert.equal(made.status, 200, made.data.error);
  const rec = await V.newRecovery(nv.dek);
  const saved = await post(now.url, '/api/me/own-key', { auth: await V.authFor(username, PW), recAuth: await V.recAuthFor(username, rec.recovery), vaultRec: rec.rec, name: username, seen: null }, cookie);
  assert.equal(saved.status, 200, saved.data.error);
  return { username, code: rec.recovery, file, dek: nv.dek };
}
const amy = await migrated('amy@example.com'), ben = await migrated('ben@example.com');

// the same database under another copy of the website
async function sameData(dir, publicDir) {
  const mod = await import(pathToFileURL(path.join(dir, 'cloud/test/harness.mjs')).href);
  const s = await mod.start(publicDir ? { publicDir } : undefined); await fetch(s.url + '/api/setup-needed'); const M = s.inst('ledger|main');
  for (const t of L.rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")) {
    if (!M.rows("SELECT name FROM sqlite_master WHERE type='table' AND name=?", t.name).length) continue;
    M.sql.exec('DELETE FROM ' + t.name);
    for (const r of L.rows('SELECT * FROM ' + t.name)) M.sql.exec('INSERT INTO ' + t.name + '(' + Object.keys(r).join(',') + ') VALUES(' + Object.keys(r).map(() => '?').join(',') + ')', ...Object.values(r));
  }
  return { s, M };
}
const browser = await chromium.launch({ args: ['--no-sandbox'] });
async function signIn(base, u, pw) {
  const ctx = await browser.newContext(), page = await ctx.newPage(), asked = [];
  page.on('dialog', d => d.accept()); page.on('response', r => { if (r.url().endsWith('/api/me/escrow')) asked.push(r.status()); });
  await page.goto(base + '/signin?next=%2Fbooks%2F'); await page.locator('#user').fill(u); await page.locator('#pw').fill(pw); await page.locator('#go').click();
  await page.waitForFunction(() => window.ledgerDeskApp && document.getElementById('coSwitch'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  return { ctx, page, asked };
}
const opened = page => page.evaluate(() => JSON.stringify(window.ledgerServer.companies()) + String(window.ledgerFile.load()));
try {
  ok(!L.findUser(amy.username).escrow && L.findUser(amy.username).noCopy, 'on the new website: saved a code, no copy');

  // A) a mistake: only the PAGES are put back (the server stays new)
  { const site = await start({ publicDir: path.join(plain, 'cloud/public') }); await fetch(site.url + '/api/setup-needed'); const M = site.inst('ledger|main');
    for (const t of L.rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")) { M.sql.exec('DELETE FROM ' + t.name); for (const r of L.rows('SELECT * FROM ' + t.name)) M.sql.exec('INSERT INTO ' + t.name + '(' + Object.keys(r).join(',') + ') VALUES(' + Object.keys(r).map(() => '?').join(',') + ')', ...Object.values(r)); }
    const a = await signIn(site.url, amy.username, PW);
    ok((await opened(a.page)).includes('Sample Co'), 'old pages, new server: the books still open');
    ok(a.asked.length > 0 && a.asked.every(s => s === 410) && !M.findUser(amy.username).escrow, 'old pages, new server: the key upload is refused (410), no copy is made');
    await a.ctx.close(); site.close(); }

  // B) the whole website put back WITH the patch
  { const { s, M } = await sameData(patched);
    const a = await signIn(s.url, amy.username, PW);
    ok((await opened(a.page)).includes('Sample Co'), 'patched old website: the books still open');
    ok(a.asked.every(x => x === 410) && !M.findUser(amy.username).escrow && !M.findUser(ben.username).escrow, 'patched old website: no key copy is taken back'); await a.ctx.close();
    // forgot the password, and "lost" the code: the set-aside books keep their old locks
    const t = crypto.randomBytes(32).toString('hex'); M.sql.exec('INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)', crypto.createHash('sha256').update(t).digest('hex'), ben.username, 'reset', Date.now() + 6e5);
    const before = M.findUser(ben.username).vault.rec;
    const ctx = await browser.newContext(), page = await ctx.newPage(); page.on('dialog', d => d.accept());
    await page.goto(s.url + '/signin?reset=' + t + '&next=%2Fbooks%2F'); await page.locator('#rPw').fill(NEW); await page.locator('#rPw2').fill(NEW); await page.locator('#go').click();
    await page.locator('#rCode').waitFor(); await page.locator('#rPw').fill(NEW); await page.locator('#rPw2').fill(NEW); await page.locator('#lost').click();
    await page.locator('#rc').waitFor();
    ok(true, 'patched old website: a new key comes with its recovery code on screen');
    const kept = M.findUser(ben.username);
    ok(kept.setAside && kept.setAside[0].rec.ct === before.ct && !kept.escrow && !kept.noCopy, 'patched old website: "I lost my code" keeps the old locks');
    await V.unlockWithRecovery({ rec: kept.setAside[0].rec }, ben.code);
    ok(M.one('SELECT owner FROM companies WHERE file=?', ben.file).owner === '#locked:' + ben.username + ':' + kept.setAside[0].stamp, 'patched old website: and the old company is filed under them, so the new website can bring it back');
    await ctx.close(); s.close(); }

  // C) why not to revert without the patch
  { const { s, M } = await sameData(plain);
    const a = await signIn(s.url, amy.username, PW);
    ok(!!M.findUser(amy.username).escrow, 'control: an UNPATCHED revert silently takes a copy of the key again');
    await a.ctx.close(); s.close(); }
  console.log('\nALL ' + passed + ' CHECKS PASSED');
} catch (e) {
  console.log('FAIL ' + (e.stack || e.message)); process.exitCode = 1;
} finally {
  await browser.close(); now.close(); fs.rmSync(tmp, { recursive: true, force: true }); setTimeout(() => process.exit(), 100);
}
