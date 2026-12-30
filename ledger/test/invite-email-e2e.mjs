// Run with Chrome, playwright-core, and ws installed:
// node --import ./cloud/test/hooks.mjs ledger/test/invite-email-e2e.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from '../../cloud/test/harness.mjs';
import { sendMail } from '../../cloud/src/ledger.js';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ledger-invite-email-'));
const sender = 'ledger-fixture@gmail.com', recipient = 'ledger-invite@example.test';
const commands = [], mail = [];
let failInvite = false, offerTls = false, silence = false;
let browser, h;

function socket({ secure = false, greet = true } = {}) {
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  let controller;
  const reply = line => controller.enqueue(encoder.encode(line + '\r\n'));
  const readable = new ReadableStream({
    start(stream) { controller = stream; if (greet && !silence) reply('220 Test SMTP'); },
  });
  const writable = new WritableStream({ write(bytes) {
    const line = decoder.decode(bytes);
    commands.push(line);
    if (line.startsWith('EHLO')) {
      if (!secure && offerTls) reply('250-Test SMTP\r\n250 STARTTLS');
      else reply('250-Test SMTP\r\n250 AUTH PLAIN LOGIN');
    } else if (line === 'STARTTLS\r\n') reply('220 Go ahead');
    else if (line.startsWith('AUTH PLAIN')) { assert.ok(secure); reply('235 Authenticated'); }
    else if (line.startsWith('RCPT TO')) {
      if (failInvite && line.includes(recipient)) { failInvite = false; reply('451 Mock inbox temporarily unavailable'); }
      else reply('250 Recipient accepted');
    } else if (line === 'DATA\r\n') reply('354 Start mail');
    else if (line.startsWith('From:')) { mail.push(line); reply('250 Accepted'); }
    else if (line !== 'QUIT\r\n') reply('250 OK');
  } });
  return {
    readable, writable,
    async close() { controller.close(); },
    startTls() { controller.close(); return socket({ secure: true, greet: false }); },
  };
}
globalThis.testSmtpConnect = (address, opts) => socket({ secure: opts.secureTransport === 'on' });

try {
  const config = { user: sender, pass: randomUUID(), host: 'smtp.example.test', port: 587 };
  const fixture = { to: recipient, subject: 'TLS fixture', text: 'TLS fixture' };
  await assert.rejects(sendMail(config, fixture), /did not offer a secure connection/);
  assert.equal(commands.some(line => line.startsWith('AUTH')), false);
  offerTls = true;
  assert.equal(await sendMail(config, fixture), true);
  assert.ok(commands.includes('STARTTLS\r\n'));
  mail.length = 0;
  silence = true;
  const setTimer = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...args) => setTimer(fn, ms === 15000 ? 25 : ms, ...args);
  try { await assert.rejects(sendMail({ ...config, port: 465 }, fixture), /did not answer in time/); }
  finally { globalThis.setTimeout = setTimer; silence = false; }

  await fs.cp(path.join(root, 'ledger/app'), path.join(dir, 'books'), { recursive: true });
  await fs.copyFile(path.join(root, 'cloud/site/pweye.js'), path.join(dir, 'pweye.js'));   // the show-password eye, on every page since Dec 22
  h = await start({ publicDir: dir });
  await fetch(h.url + '/api/setup-needed');
  const ledger = h.inst('ledger|main');
  globalThis.window = globalThis;
  await import('../app/vault.js');
  const V = globalThis.LDVault, password = randomUUID();
  const { vault } = await V.newVault(password);
  const user = { username: 'mail-owner', name: 'Test Owner', admin: true, vault, noCopy: { at: new Date().toISOString() } };
  ledger.setPw(user, await V.authFor(user.username, password));
  ledger.saveUser(user);
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(h.url + '/books/login?next=/books/');
  await page.locator('#user').fill(user.username);
  await page.locator('#pw').fill(password);
  await page.locator('#go').click();
  await page.locator('#nav [data-view="users"]').click();
  await page.getByRole('button', { name: 'Invite someone', exact: true }).click();
  await page.locator('#iName').fill('Test recipient');
  await page.locator('#iEmail').fill(recipient);
  await page.locator('#iDays').selectOption('3');
  await page.getByRole('button', { name: 'Set up invite email' }).click();
  await page.locator('#mUser').fill(sender);
  await page.locator('#mPass').fill(randomUUID());
  await page.getByRole('button', { name: 'Save and send a test email' }).click();
  const send = page.getByRole('button', { name: 'Send invite', exact: true });
  await send.waitFor();
  assert.equal(await page.locator('#iName').inputValue(), 'Test recipient');
  assert.equal(await page.locator('#iEmail').inputValue(), recipient);
  assert.equal(await page.locator('#iDays').inputValue(), '3');
  assert.equal(mail.length, 1);
  assert.match(mail[0], /^To: <ledger-fixture@gmail\.com>$/m);
  failInvite = true;
  await send.click();
  await page.getByText('Mock inbox temporarily unavailable', { exact: false }).waitFor();
  const draft = await page.locator('#iMsg').inputValue();
  const link = draft.match(/https?:\/\/\S+\/books\/invite\?code=\S+/)?.[0];
  assert.ok(link);
  assert.equal(ledger.invites().length, 1);
  await page.getByRole('button', { name: 'Retry email' }).click();
  await page.getByRole('heading', { name: 'Invite sent', exact: false }).waitFor();
  assert.equal(await page.locator('#iMsg').inputValue(), draft);
  assert.equal(ledger.invites().length, 1);
  assert.equal(ledger.invites()[0].sentTo, recipient);
  assert.equal(mail.length, 2);
  assert.match(mail[1], /^To: <ledger-invite@example\.test>$/m);
  assert.ok(Buffer.from(mail[1].split('\r\n\r\n')[1].split('\r\n.')[0], 'base64').toString().includes(link));
  assert.deepEqual(errors, []);
  console.log('PASS Ledger Desk invite workflow: setup keeps the draft, retry emails the same link, and SMTP requires TLS and times out.');
} finally {
  delete globalThis.testSmtpConnect;
  if (browser) await browser.close();
  if (h) await h.close();
  await fs.rm(dir, { recursive: true, force: true });
}
