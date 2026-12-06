// Password-protected PDFs: open (wrong then right password), restricted-only files, saving with "Keep password" / "Remove password",
// adding a password and limits to a plain PDF, merging a protected file, on a desktop-size and a phone-size window.
// Run after `node build.mjs`:
//   flock /home/claude/locks/browser.lock env PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers NODE_PATH=/opt/npm-tools/node_modules node scripts/t-passwords.js
// Only made-up passwords and a made-up PDF. Screenshots go to SHOTS (default /home/claude/briefs/shots/passwords).
const assert = require('node:assert/strict');
const fsp = require('node:fs/promises');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
let pw; try { pw = require('playwright-core'); } catch { pw = require('playwright'); }
const { chromium } = pw;
const { PDFDocument, StandardFonts } = require('pdf-lib');
const createQpdf = require('@neslinesli93/qpdf-wasm');

const web = path.resolve(__dirname, '../dist-web/app');
const SHOTS = process.env.SHOTS || '/home/claude/briefs/shots/passwords';
fs.mkdirSync(SHOTS, { recursive: true });
const wasm = fs.readFileSync(path.resolve(__dirname, '../node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok -', m); };

// qpdf in node: the same library the editor uses
async function q(args, input) {
  let text = '';
  const keepL = console.log, keepE = console.error;   // qpdf prints through console.log/console.error as they are when it starts
  console.log = console.error = (...a) => { text += a.join(' ') + '\n'; };
  const starting = createQpdf({ wasmBinary: wasm, noInitialRun: true });
  console.log = keepL; console.error = keepE;
  const m = await starting;
  m.FS.writeFile('/in.pdf', input);
  let code; try { code = m.callMain(args); } catch (e) { code = e && e.status; }
  let out = null; try { out = Buffer.from(m.FS.readFile('/out.pdf')); } catch { /* none */ }
  return { code, text, out };
}
const encryptWith = async (plain, user, owner, extra = []) => (await q(['/in.pdf', '--encrypt', user, owner, '256', ...extra, '--', '/out.pdf'], plain)).out;
const opensWith = async (bytes, p) => { const r = await q([`--password=${p}`, '--decrypt', '/in.pdf', '/out.pdf'], bytes); return r.out && (r.code === 0 || r.code === 3) ? r.out : null; };
async function pageCount(bytes) { return (await PDFDocument.load(bytes)).getPageCount(); }   // throws on a protected file

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/pdfstudio/api/me') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ user: { username: 'pw-test' } })); return; }
  if (url.pathname === '/account-bar.js') { res.end(); return; }
  try { const f = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname); const data = await fsp.readFile(f); res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(data); }
  catch { res.writeHead(404).end(); }
});

async function run(browser, base, label, viewport, plain, files) {
  console.log(`\n== ${label} ==`);
  const mobile = viewport.width < 600;
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);
  const errors = [], logs = [];
  page.on('pageerror', (e) => { errors.push(e.message); if (process.env.DBG) console.log('pageerror', e.message); });
  page.on('console', (m) => { logs.push(m.text()); if (process.env.DBG) console.log('console:', m.text()); }); page.on('requestfailed', (r) => process.env.DBG && console.log('reqfail', r.url()));
  await page.route('**/pdfstudio/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().endsWith('/api/me') ? JSON.stringify({ user: { username: 'pw-test' } }) : '{}' }));
  await page.goto(base);
  await page.waitForFunction(() => window.app?.openBytes);
  // catch what the app would write to disk
  await page.evaluate(() => { window.__saved = []; window.api.saveDialog = async (n) => 'C:\\test\\' + n; window.api.writeFile = async (p, b) => { window.__saved.push(Array.from(b)); }; });
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${label}-${n}.png`) });
  const open = (b, name) => page.evaluate(([bb, nn]) => { window.__open = window.app.openBytes(Uint8Array.from(bb), nn); }, [[...b], name]);
  const dialog = () => page.locator('.modal');
  const typeAndOk = async (sel, text, btn) => { await page.locator(sel).fill(text); await page.locator('.modal .footer button', { hasText: btn }).click(); };
  const lastSaved = async () => Buffer.from(await page.evaluate(() => window.__saved[window.__saved.length - 1]));
  const tabs = () => page.evaluate(() => window.app.tabs.length);
  const waitTab = (n) => page.waitForFunction((k) => window.app.tabs.length === k && window.app.active?.pages.length > 0 && window.app.view?.pages[0]?.rendered, n);

  // 1. password file: wrong, then right
  await open(files.userPw, 'Locked.pdf');
  await page.locator('.modal .pw-in').waitFor();
  ok(/This PDF is protected/.test(await dialog().innerText()), 'a protected file asks for its password');
  ok((await page.locator('.modal .pw-in').getAttribute('type')) === 'password', 'password is hidden while typing');
  await page.locator('.modal .pw-show').check();
  ok((await page.locator('.modal .pw-in').getAttribute('type')) === 'text', '"Show password" shows it');
  await page.locator('.modal .pw-show').uncheck();
  await shot('1-ask');
  await typeAndOk('.modal .pw-in', 'not-the-one', 'Open');
  await page.locator('.modal .pw-err', { hasText: 'Wrong password' }).waitFor();
  ok(true, 'a wrong password says "Wrong password, try again."');
  ok((await tabs()) === 0, 'nothing opened yet');
  await shot('2-wrong');
  await typeAndOk('.modal .pw-in', 'open-sesame', 'Open');
  await waitTab(1);
  ok(await page.evaluate(() => window.app.active.prot.had === 'password'), 'the right password opens it');
  await shot('3-opened');

  // 2. edit it, save: asked once, keep password
  await page.evaluate(() => window.app.insertBlankAfter(0));
  await page.waitForFunction(() => window.app.active.pages.length === 2);
  await page.evaluate(() => { window.__p = window.app.save(false); });
  await page.locator('.modal h2', { hasText: 'Keep the password' }).waitFor();
  await shot('4-keep-question');
  await page.locator('.modal .footer button', { hasText: 'Keep password' }).click();
  await page.waitForFunction(() => window.__saved.length === 1);
  let out = await lastSaved();
  await assert.rejects(pageCount(out)); ok(true, '"Keep password": the saved file is still protected');
  ok(!(await opensWith(out, 'wrong')) && !!(await opensWith(out, '')) === false, 'it does not open without the password');
  const dec = await opensWith(out, 'open-sesame');
  ok(dec && (await pageCount(dec)) === 2, 'it opens with the same password and has the edit (2 pages)');
  ok(/AESv3/.test((await q(['--password=open-sesame', '--show-encryption', '/in.pdf'], out)).text), 'saved with AES 256-bit');
  await page.evaluate(() => { window.__p = window.app.save(false); });
  await page.waitForFunction(() => window.__saved.length === 2);
  ok(!(await dialog().count()), 'second save in the same tab does not ask again');
  // Share/cloud path uses the same step
  // 3. same file again: Remove password
  await page.evaluate(() => window.app.closeTab(window.app.active));
  await open(files.userPw, 'Locked2.pdf');
  await page.locator('.modal .pw-in').waitFor();
  await typeAndOk('.modal .pw-in', 'open-sesame', 'Open'); await waitTab(1);
  await page.evaluate(() => { window.__p = window.app.save(true); });
  await page.locator('.modal h2', { hasText: 'Keep the password' }).waitFor();
  await page.locator('.modal .footer button', { hasText: 'Remove password' }).click();
  await page.waitForFunction(() => window.__saved.length === 3);
  out = await lastSaved();
  ok((await pageCount(out)) === 1, '"Remove password": the saved file opens with no password');
  // 4. cancel
  await page.evaluate(() => window.app.closeTab(window.app.active));
  await open(files.userPw, 'Locked3.pdf');
  await page.locator('.modal .pw-in').waitFor();
  await page.locator('.modal .footer button', { hasText: 'Cancel' }).click();
  await page.waitForTimeout(500);
  ok((await tabs()) === 0 && !(await page.locator('.toast.err').count()), 'Cancel: file is not opened and no error is shown');
  // 5. restriction-only file opens by itself
  await open(files.ownerOnly, 'Limits.pdf');
  await waitTab(1);
  ok(!(await dialog().count()), 'a file with only limits opens without asking');
  ok(await page.evaluate(() => window.app.active.prot.had === 'limits' && window.app.active.prot.limits.noPrint && window.app.active.prot.limits.noCopy), 'its limits (no printing, no copying) were noticed');
  await page.evaluate(() => window.app.insertBlankAfter(0));
  await page.waitForFunction(() => window.app.active.pages.length === 2);
  await page.evaluate(() => { window.__p = window.app.save(false); });
  await page.locator('.modal h2', { hasText: 'Keep the limits' }).waitFor();
  await shot('5-keep-limits');
  await page.locator('.modal .footer button', { hasText: 'Remove limits' }).click();
  await page.waitForFunction(() => window.__saved.length === 4);
  out = await lastSaved();
  ok((await pageCount(out)) === 2, 'limits removed: edited file saves as an ordinary PDF');
  // 6. plain file: add a password and limits
  await page.evaluate(() => window.app.closeTab(window.app.active));
  await open(plain, 'Plain.pdf'); await waitTab(1);
  await page.evaluate(() => { window.__p = window.app.save(false); });
  await page.waitForFunction(() => window.__saved.length === 5);
  ok(!(await dialog().count()), 'an ordinary PDF saves with no questions');
  await page.evaluate(() => { window.__p = window.app.passwordScreen(); });
  await page.locator('.modal .pw1').waitFor();
  ok(!(await page.locator('.modal .footer button', { hasText: 'Remove password' }).count()), 'no "Remove password" button on a file with no password');
  await shot('6-password-screen');
  await page.locator('.modal .pw1').fill('first-pass'); await page.locator('.modal .pw2').fill('other-pass');
  await page.locator('.modal .footer button', { hasText: 'Use on save' }).click();
  await page.locator('.modal .pw-err', { hasText: 'not the same' }).waitFor();
  ok(true, 'two different passwords are refused');
  await shot('7-mismatch');
  await page.locator('.modal .pw2').fill('first-pass');
  await page.locator('.modal .l-print').check(); await page.locator('.modal .l-copy').check();
  await page.locator('.modal .footer button', { hasText: 'Use on save' }).click();
  await page.waitForFunction(() => window.app.active.prot.next?.action === 'set');
  ok((await page.locator('#stProt').innerText()) === 'Password on save', 'status bar says "Password on save"');
  await shot('8-status');
  await page.evaluate(() => { window.__p = window.app.save(false); });
  await page.waitForFunction(() => window.__saved.length === 6);
  out = await lastSaved();
  ok(!(await opensWith(out, 'bad')) && !!(await opensWith(out, 'first-pass')), 'the new password is needed to open the saved file');
  const info = (await q(['--password=first-pass', '--show-encryption', '/in.pdf'], out)).text;
  ok(/print low resolution: not allowed/.test(info) && /extract for any purpose: not allowed/.test(info) && /modify other: allowed/.test(info), 'printing and copying are not allowed, changing is');
  ok((await page.locator('#stProt').innerText()) === '', 'after saving the status note is gone');
  // saving again keeps the password without asking
  await page.evaluate(() => { window.__p = window.app.save(false); });
  await page.waitForFunction(() => window.__saved.length === 7);
  ok(!(await opensWith(await lastSaved(), '')) && !(await dialog().count()), 'later saves in the tab keep the new password');
  // 7. Password... > Remove password on a tab that has one
  await page.evaluate(() => { window.__p = window.app.passwordScreen(); });
  await page.locator('.modal .pw1').waitFor();
  await shot('9-change-screen');
  await page.locator('.modal .footer button', { hasText: 'Remove password' }).click();
  ok((await page.locator('#stProt').innerText()) === 'Password off on save', 'status bar says the password goes off on save');
  await page.evaluate(() => { window.__p = window.app.save(false); });
  await page.waitForFunction(() => window.__saved.length === 8);
  ok((await pageCount(await lastSaved())) === 1, '"Remove password" in the Password screen gives a file that opens freely');
  // 8. merge a protected file into this tab
  await page.evaluate((b) => { window.api.openDialog = async () => ['C:\\x\\More.pdf']; window.api.readFile = async () => Uint8Array.from(b); }, [...files.userPw]);
  await page.evaluate(() => { window.__merge = window.app.merge(); });
  await page.locator('.modal .pw-in').waitFor();
  await typeAndOk('.modal .pw-in', 'open-sesame', 'Open');
  await page.waitForFunction(() => window.app.active.pages.length === 2);
  ok(true, 'merging a protected file asks for its password and adds its pages');
  // 9. nothing leaked
  const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
  const secrets = ['open-sesame', 'first-pass', 'not-the-one', 'other-pass'];
  ok(!secrets.some((s) => stored.includes(s) || logs.join('\n').includes(s)), 'no password in browser storage or the console');
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join('; ') : ''));
  await ctx.close();
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const src = await PDFDocument.create(); const font = await src.embedFont(StandardFonts.Helvetica);
  src.addPage([612, 792]).drawText('Made-up test page', { x: 50, y: 700, size: 24, font });
  const plain = Buffer.from(await src.save());
  const files = {
    userPw: await encryptWith(plain, 'open-sesame', 'boss-key'),
    ownerOnly: await encryptWith(plain, '', 'boss-key', ['--print=none', '--extract=n']),
  };
  ok(!!files.userPw && !!files.ownerOnly, 'made protected test files with qpdf');
  const browser = await chromium.launch({ executablePath: process.env.CHROME || chromium.executablePath(), args: ['--no-sandbox'] });
  try {
    await run(browser, base, 'desktop', { width: 1400, height: 860 }, plain, files);
    await run(browser, base, 'phone', { width: 390, height: 800 }, plain, files);
    console.log(`\n${passed} checks passed. Screenshots: ${SHOTS}`);
    process.exitCode = 0;   // qpdf (used above to make the test files) leaves its own exit code behind in Node
  } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
