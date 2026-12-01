// Build PdfStudio first. Run with Chrome, Electron, playwright-core, and ws available.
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
const recoveryPath = '/books/login?recover=1&next=%2Fpdfstudio%2Fapp%2F';
const pdfLogin = '/pdfstudio/app/';
let browser, electron, h;

try {
  const publicDir = path.join(temporary, 'public');
  await fs.cp(path.join(root, 'ledger/app'), path.join(publicDir, 'books'), { recursive: true });
  const loginHtml = await fs.readFile(path.join(pdfstudio, 'worker/app-login.html'), 'utf8');
  h = await start({ publicDir });
  await fetch(h.url + '/api/setup-needed');
  const ledger = h.inst('ledger|main');
  globalThis.window = globalThis;
  await import('../app/vault.js');
  const vault = globalThis.LDVault;
  const oldPassword = randomUUID(), newPassword = randomUUID();
  const keys = await vault.newVault(oldPassword);
  const username = 'recovery-fixture';
  const user = { username, name: 'Recovery fixture', admin: false, vault: keys.vault };
  ledger.setPw(user, await vault.authFor(username, oldPassword));
  ledger.setRec(user, await vault.recAuthFor(username, keys.recovery));
  ledger.saveUser(user);
  const books = JSON.stringify({ company: 'Fixture company', accounts: [], txns: [] });
  const locked = await vault.sealBooks(keys.dek, books);

  browser = await chromium.launch({ channel: 'chrome' });
  for (const android of [false, true]) {
    const context = await browser.newContext(android
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1280, height: 840 } });
    try {
      if (android) await context.addInitScript(() => { window.PdfAndroid = { getToken: () => '' }; });
      const page = await context.newPage();
      await page.route('**/pdfstudio/app/', route => route.fulfill({ contentType: 'text/html', body: loginHtml }));
      await page.route('**/pdfstudio/apps.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
      await page.goto(h.url + pdfLogin);
      const forgot = page.getByRole('link', { name: 'Forgot your password?' });
      assert.equal(await forgot.getAttribute('href'), recoveryPath);
      await forgot.click();
      await page.getByRole('heading', { name: 'Reset with your recovery code' }).waitFor();
      assert.equal(await page.locator('#fUser').evaluate(input => input === document.activeElement), true);
      await page.getByRole('link', { name: 'Back to PdfStudio sign-in' }).click();
      await page.waitForURL(h.url + pdfLogin);

      if (android) {
        await forgot.click();
        await page.locator('#fUser').fill(username);
        await page.locator('#rCode').fill('XXXXX-XXXXX-XXXXX-XXXXX-XXXXX');
        await page.locator('#rPw').fill(newPassword);
        await page.locator('#rPw2').fill(newPassword);
        const save = page.getByRole('button', { name: 'Save new password' });
        await save.click();
        await page.getByRole('alert').getByText(/recovery code don't match/).waitFor();
        assert.equal(ledger.checkPw(ledger.findUser(username), await vault.authFor(username, oldPassword)), true);
        await page.locator('#rCode').fill(keys.recovery);
        await save.click();
        await page.waitForURL(h.url + pdfLogin);
        const after = ledger.findUser(username);
        assert.equal(ledger.checkPw(after, await vault.authFor(username, newPassword)), true);
        assert.equal(ledger.checkPw(after, await vault.authFor(username, oldPassword)), false);
        const unlocked = await vault.unlockWithPassword(after.vault, newPassword);
        assert.equal(await vault.openBooks(unlocked, locked), books);
      }
      console.log('PASS ' + (android ? 'Android-shell recovery, wrong-code rejection, and preserved books' : 'web recovery link and return to sign-in'));
    } finally {
      await context.close();
    }
  }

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
