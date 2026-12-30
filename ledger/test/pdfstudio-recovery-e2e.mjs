// Build the website (bash cloud/build-public.sh) and PdfStudio first. Run with Chrome, playwright-core and ws, and Electron for the last part:
//   node --import ./cloud/test/hooks.mjs ledger/test/pdfstudio-recovery-e2e.mjs [screenshot-folder] [--web-only]
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from '../../cloud/test/harness.mjs';

const require = createRequire(import.meta.url);
const { chromium, _electron } = require('playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const pdfstudio = path.join(root, 'pdfstudio');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'pdfstudio-recovery-'));
const recoveryPath = '/signin?recover=1&next=%2Fpdfstudio%2Fapp%2F';
const pdfLogin = '/pdfstudio/app/';
let browser, electron, h;

// a pretend mail server: keeps every e-mail that is sent
const mail = [];
globalThis.testSmtpConnect = () => {
  let push, body = null; const enc = new TextEncoder(), dec = new TextDecoder(), say = t => push.enqueue(enc.encode(t + '\r\n'));
  return { opened: Promise.resolve(), closed: Promise.resolve(), close: async () => {}, startTls() { return this; },
    readable: new ReadableStream({ start(c) { push = c; say('220 pretend'); } }),
    writable: new WritableStream({ write(chunk) {
      const t = dec.decode(chunk);
      if (body !== null) { body += t; if (body.includes('\r\n.\r\n')) { mail.push(body); body = null; say('250 kept'); } return; }
      for (const line of t.split('\r\n').filter(Boolean)) {
        if (/^EHLO/i.test(line)) say('250-pretend\r\n250 AUTH LOGIN PLAIN'); else if (/^AUTH LOGIN/i.test(line)) say('334 VXNlcm5hbWU6'); else if (/^AUTH/i.test(line)) say('235 ok');
        else if (/^DATA/i.test(line)) { body = ''; say('354 go on'); } else if (/^QUIT/i.test(line)) say('221 bye'); else if (/^(MAIL|RCPT|RSET|NOOP)/i.test(line)) say('250 ok'); else say(/==?$/.test(line) && !globalThis.gotUser ? (globalThis.gotUser = true, '334 UGFzc3dvcmQ6') : (globalThis.gotUser = false, '235 ok'));
      }
    } }) };
};
/* an e-mail as a person reads it: long lines and encoded text put back together */
const readable = raw => { const at = raw.indexOf('\r\n\r\n'), body = raw.slice(at + 4).replace(/\r\n\.\r\n[\s\S]*$/, ''); return /transfer-encoding: base64/i.test(raw) ? raw.split(/\r\n\r\n/).map(x => Buffer.from(x.replace(/\s/g, ''), 'base64').toString('utf8')).join('\n') : body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (m, x) => String.fromCharCode(parseInt(x, 16))); };

try {
  // the way people really do it since Dec 15 2026: "Forgot your password?", an e-mail with a link, a new password, and the same books
  h = await start();
  await fetch(h.url + '/api/setup-needed');
  const loginHtml = await fs.readFile(path.join(pdfstudio, 'worker/app-login.html'), 'utf8');
  const ledger = h.inst('ledger|main');
  { const c = ledger.cfg(); c.mail = { user: 'sender@example.test', pass: randomUUID(), host: 'smtp.example.test', port: 465 }; ledger.setCfg(c); }
  globalThis.window = globalThis;
  await import('../app/vault.js');
  const vault = globalThis.LDVault, raw = async k => Buffer.from(await crypto.subtle.exportKey('raw', k)).toString('base64');
  browser = await chromium.launch({ args: ['--no-sandbox'] });
  for (const android of [false, true]) {
    const oldPassword = 'old ' + randomUUID(), newPassword = 'new ' + randomUUID(), username = android ? 'phone@example.com' : 'computer@example.com';
    const keys = await vault.newVault(oldPassword), user = { username, email: username, name: 'Recovery fixture', admin: false, created: new Date().toISOString(), vault: keys.vault };
    ledger.setPw(user, await vault.authFor(username, oldPassword)); ledger.setRec(user, await vault.recAuthFor(username, keys.recovery)); ledger.saveUser(user);
    const books = JSON.stringify({ company: 'Fixture company', accounts: [], txns: [] }), locked = await vault.sealBooks(keys.dek, books);
    // the person has opened the site once with the old password (that is when the website gets the key copy it needs for a reset)
    const before = await fetch(h.url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ld': '1', origin: h.url }, body: JSON.stringify({ username, auth: await vault.authFor(username, oldPassword) }) });
    assert.equal(before.status, 200); const cookie = before.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    assert.equal((await fetch(h.url + '/api/me/escrow', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ld': '1', origin: h.url, cookie }, body: JSON.stringify({ dek: await raw(keys.dek) }) })).status, 200);
    const context = await browser.newContext(android ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 840 } });
    try {
      if (android) await context.addInitScript(() => { window.PdfAndroid = { getToken: () => '' }; });
      const page = await context.newPage();
      await page.route('**/pdfstudio/app/', route => route.fulfill({ contentType: 'text/html', body: loginHtml }));
      await page.route('**/pdfstudio/apps.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
      await page.goto(h.url + pdfLogin);
      const forgot = page.getByRole('link', { name: 'Forgot your password?' });
      assert.equal(await forgot.getAttribute('href'), recoveryPath);
      await forgot.click();
      await page.getByRole('heading', { name: 'Reset your password' }).waitFor();
      assert.equal(await page.locator('#fEmail').evaluate(input => input === document.activeElement), true);
      mail.length = 0;
      await page.locator('#fEmail').fill(username); await page.getByRole('button', { name: 'Email me a reset link' }).click();
      await page.getByRole('heading', { name: 'Check your email' }).waitFor();
      for (let i = 0; i < 50 && !mail.length; i++) await new Promise(r => setTimeout(r, 100));
      assert.equal(mail.length, 1, 'one e-mail was sent');
      const link = readable(mail[0]).match(/https:\/\/trivedipos\.com(\/signin\?reset=\S+)/); assert.ok(link, 'the e-mail has the link');
      assert.ok(decodeURIComponent(link[1]).endsWith('next=' + pdfLogin), 'the link leads back to PdfStudio');
      if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'reset-1-check-email-' + (android ? 'phone' : 'pc') + '.png') });
      await page.goto(h.url + link[1]);
      await page.getByRole('heading', { name: 'Choose a new password' }).waitFor();
      if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'reset-2-new-password-' + (android ? 'phone' : 'pc') + '.png') });
      const save = page.getByRole('button', { name: 'Save new password' });
      await page.locator('#rPw').fill(newPassword); await page.locator('#rPw2').fill(newPassword + 'x'); await save.click();
      await page.getByRole('alert').getByText('The two passwords are not the same.').waitFor();
      assert.equal(ledger.checkPw(ledger.findUser(username), await vault.authFor(username, oldPassword)), true, 'nothing changed yet');
      await page.locator('#rPw2').fill(newPassword); await save.click();
      await page.waitForURL(h.url + pdfLogin);
      const after = ledger.findUser(username);
      assert.equal(ledger.checkPw(after, await vault.authFor(username, newPassword)), true);
      assert.equal(ledger.checkPw(after, await vault.authFor(username, oldPassword)), false);
      assert.equal(await vault.openBooks(await vault.unlockWithPassword(after.vault, newPassword), locked), books);
      await page.goto(h.url + link[1]);
      await page.getByText(/expired or was already used/).waitFor();
      console.log('PASS ' + (android ? 'phone' : 'computer') + ': reset link by e-mail, new password works, old one does not, the same books open, the link works once');
    } finally {
      await context.close();
    }
  }
  if (process.argv.includes('--web-only')) { console.log('Windows program not checked (--web-only)'); await browser.close(); await h.close(); process.exit(0); }

  const desktopMain = path.join(temporary, 'main.cjs');
  const desktopPreload = path.join(temporary, 'preload.cjs');
  await fs.writeFile(desktopPreload, `
    const { contextBridge } = require('electron');
    const noop = () => {};
    contextBridge.exposeInMainWorld('api', {
      version: async () => 'test', authStatus: async () => ({ signedIn: false }),
      initFiles: async () => [], getRecent: async () => [], onAuthChanged: noop, onUpdate: noop,
      onOpenFiles: noop, onCloudEvent: noop, onCloseRequest: noop, setTitle: noop,
    });
  `);
  const index = path.join(pdfstudio, 'dist/renderer/index.html');
  await fs.writeFile(desktopMain, `
    const { app, BrowserWindow } = require('electron');
    app.setPath('userData', ${JSON.stringify(path.join(temporary, 'profile'))});
    app.whenReady().then(() => {
      const w = new BrowserWindow({ show: false, webPreferences: {
        preload: ${JSON.stringify(desktopPreload)}, contextIsolation: true, sandbox: true,
      } });
      w.webContents.setWindowOpenHandler(({ url }) => { globalThis.recoveryTarget = url; return { action: 'deny' }; });
      w.loadFile(${JSON.stringify(index)});
    });
  `);
  electron = await _electron.launch({ executablePath: require(path.join(pdfstudio, 'node_modules/electron')), args: [desktopMain] });
  const desktop = await electron.firstWindow();
  await desktop.getByRole('link', { name: 'Forgot your password?' }).click();
  assert.equal(await electron.evaluate(() => globalThis.recoveryTarget), 'https://trivedipos.com' + recoveryPath);
  assert.equal(await desktop.locator('#lock').isVisible(), true);
  console.log('PASS Windows login opens the recovery form in the default browser');
} finally {
  await electron?.close();
  await browser?.close();
  await h?.close();
  await fs.rm(temporary, { recursive: true, force: true });
}
