// The eye button (cloud/site/pweye.js) on every website page that can show a password box, in a real browser, phone and computer.
// Made-up people, hotels and passwords only. Run from the repo root:
//   bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/pweye-e2e.mjs [screenshot-folder]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js'); const V = globalThis.LDVault;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = process.argv[2] || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery', PW2 = 'brand new horse battery';
let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('PASS ' + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const seen = new Map();   // every password box found: "page: #id" -> widths it was checked at
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const SIZES = [{ width: 390, height: 844 }, { width: 1280, height: 860 }];

async function person(viewport, extra) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 600, deviceScaleFactor: viewport.width < 600 ? 2 : 1, ...extra });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(page.url() + ': ' + e.message));
  page.on('dialog', d => d.accept());
  return { context, page };
}
const shot = async (page, name) => { if (!OUT) return; await page.evaluate(() => { for (const id of ['toast']) { const t = document.getElementById(id); if (t) t.style.visibility = 'hidden'; } }); await sleep(450); await page.screenshot({ path: path.join(OUT, 'eye-web-' + name + '.png') }); await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.visibility = ''; }); };

// Every password box that can be seen right now: one button, inside the box's right end, on top, big enough, keyboard works,
// shows and hides without moving or restyling the box, and it has the right name for screen readers.
const state = box => box.evaluate(b => { const c = getComputedStyle(b), r = b.getBoundingClientRect(); return { rect: [r.x, r.y, r.width, r.height].map(Math.round).join(), look: [c.paddingTop, c.paddingLeft, c.borderTopWidth, c.borderTopColor, c.borderRadius, c.backgroundColor, c.color, c.fontSize, c.textAlign].join('|'), value: b.value, type: b.type, ac: b.getAttribute('autocomplete') }; });
async function checkBoxes(page, where, expect) {
  await page.waitForLoadState('networkidle'); await sleep(700);   // pages finish loading, dialogs grow in
  const boxes = page.locator('input[type=password]:visible');
  const ids = await boxes.evaluateAll(l => l.map(b => b.id || b.name || '?'));
  if (expect != null) assert.equal(ids.length, expect, where + ': password boxes found: ' + ids.join(', '));
  assert.ok(ids.length, where + ': no password box found');
  const w = page.viewportSize().width;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i], tag = where + ' #' + id + ' @' + w;
    const box = ids[i] === '?' ? page.locator('input[data-pw-eye]:visible').nth(i) : page.locator((/^[A-Za-z_][\w-]*$/.test(id) ? '#' + id + ', ' : '') + '[name="' + id + '"]').first();
    await box.evaluate(b => b.scrollIntoView({ block: 'center', behavior: 'instant' })); await sleep(150);   // clear of fixed bars and the chat bubble
    const eye = box.locator('xpath=following-sibling::*[1]');
    assert.equal(await eye.getAttribute('data-pw-eye-btn'), '1', tag + ': the button follows its box');
    const typed = await box.inputValue(); if (!typed) await box.fill(/pin/i.test(id) ? '4321' : 'Sample words 123');
    await box.focus();
    const g = await page.evaluate(b => { const e = b.nextElementSibling, x = b.getBoundingClientRect(), y = e.getBoundingClientRect(); const hit = document.elementFromPoint(y.x + y.width / 2, y.y + y.height / 2);
      return { b: [x.left, x.top, x.right, x.bottom], e: [y.left, y.top, y.right, y.bottom], h: b.offsetHeight, w: b.offsetWidth, pad: parseFloat(getComputedStyle(b).paddingRight), top: hit === e || e.contains(hit), over: hit && hit.outerHTML.slice(0, 150), sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth }; }, await box.elementHandle());
    assert.ok(g.e[0] >= g.b[0] - 1 && g.e[2] <= g.b[2] + 1, tag + ': inside the box left to right ' + JSON.stringify(g));
    assert.ok(g.e[0] > g.b[0] + g.w / 2 - 1, tag + ': at the right end ' + JSON.stringify(g));
    assert.ok(Math.abs((g.e[1] + g.e[3]) / 2 - (g.b[1] + g.b[3]) / 2) <= 2, tag + ': centred on the box ' + JSON.stringify(g));
    assert.ok(g.e[2] - g.e[0] >= Math.min(40, g.h) - 1, tag + ': big enough to tap ' + JSON.stringify(g));
    assert.ok(g.pad >= g.e[2] - g.e[0], tag + ': typed text does not run under it');
    assert.ok(g.top, tag + ': nothing lies on top of the button: ' + g.over);
    assert.deepEqual(await eye.evaluate(e => { const c = getComputedStyle(e), s = getComputedStyle(e.querySelector('svg')); return [c.backgroundColor, c.borderTopWidth, c.boxShadow, c.paddingLeft, c.marginTop, c.position, c.width === c.height, s.width]; }), ['rgba(0, 0, 0, 0)', '0px', 'none', '0px', '0px', 'absolute', true, '20px'], tag + ': the page\'s own button styles do not reach the eye');
    assert.ok(g.sideways <= 1, tag + ': no sideways scroll');
    const before = await state(box);
    assert.equal(before.type, 'password'); assert.equal(await eye.getAttribute('aria-label'), 'Show password');
    await eye.click();
    const open = await state(box);
    assert.equal(open.type, 'text', tag + ': shows'); assert.equal(await eye.getAttribute('aria-label'), 'Hide password');
    assert.deepEqual([open.value, open.rect, open.look], [before.value, before.rect, before.look], tag + ': same words, same place, same look');
    assert.equal(await box.evaluate(b => document.activeElement === b), true, tag + ': the cursor stays in the box');
    await eye.click();
    const shut = await state(box);
    assert.deepEqual(shut, before, tag + ': hidden again, exactly as before');
    await box.focus(); await page.keyboard.press('Tab');
    assert.equal(await eye.evaluate(e => document.activeElement === e), true, tag + ': Tab goes to the button');
    await page.keyboard.press('Enter'); assert.equal(await box.getAttribute('type'), 'text', tag + ': Enter on the button shows');
    await page.keyboard.press('Space'); assert.equal(await box.getAttribute('type'), 'password', tag + ': Space hides');
    const name = await box.evaluate(b => b.getAttribute('aria-label') || [...(b.labels || [])].map(l => l.textContent).join(' ') || b.placeholder);
    assert.ok(!/Show password|Hide password/.test(name) && (name || id === 'ki_pin'), tag + ': the box has its own name: ' + name);   // (the kiosk PIN box never had a label of its own)
    if (!typed) await box.fill('');
    seen.set(where + ' #' + id, [...(seen.get(where + ' #' + id) || []), w]);
  }
  ok(true, where + ' @' + w + ': eye works on ' + ids.join(', '));
}
// The owner's rule (Dec 22 2026): PIN boxes never get the eye.
async function noEye(page, sel, where) { await sleep(400); assert.equal(await page.locator(sel).getAttribute('type'), 'password'); assert.equal(await page.locator(sel + ' + [data-pw-eye-btn]').count(), 0, where + ': a PIN box has no eye'); ok(true, where + ': PIN stays dots, no eye'); }
const eyeOf = (page, sel) => page.locator(sel + ' + [data-pw-eye-btn]');

/* ---------------- the Trivedi pages: the real website code ---------------- */
const h = await start(); await fetch(h.url + '/api/setup-needed');
const ledger = h.inst('ledger|main');
h.env.MAIL_SECRET = 'stand-in sealing secret, tests only';
async function makeUser(username, more = {}) {
  const nv = await V.newVault(PW), user = { username, email: username.includes('@') ? username : '', name: 'Test Person', created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() }, ...more };
  ledger.setPw(user, await V.authFor(username, PW)); ledger.setRec(user, await V.recAuthFor(username, nv.recovery)); ledger.saveUser(user); return { user, nv };
}
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const linkToken = (user, kind) => { const t = crypto.randomBytes(32).toString('hex'); ledger.sql.exec('INSERT INTO acct_tokens(h,user,kind,exp) VALUES(?,?,?,?)', sha(t), user, kind, Date.now() + 6e5); return t; };
await makeUser('owner@example.com', { admin: true, apps: { ai: true, books: true } });

async function trivedi(viewport) {
  const w = viewport.width, small = w < 600, me = 'person' + w + '@example.com';
  await makeUser(me, { admin: true, apps: { ai: true, books: true } });
  const { context, page } = await person(viewport, { colorScheme: 'light' });

  // ---------- sign-in page ----------
  await page.goto(h.url + '/signin?next=%2Fbooks%2F');
  await page.locator('#pw').waitFor();
  await checkBoxes(page, 'sign-in', 1);
  await page.locator('#user').fill(me); await page.locator('#pw').fill(PW);
  await eyeOf(page, '#pw').click();
  await shot(page, (small ? 'phone' : 'computer') + '-1-trivedi-sign-in');
  await page.locator('#go').click();
  await page.waitForFunction(() => window.ledgerDeskApp && document.getElementById('wPw'));
  ok(new URL(page.url()).pathname === '/books/', 'sign-in really signs in with the eye used (' + w + ')');

  await page.evaluate(async () => { const L = window.ledgerDeskApp; L.S.company = 'Sample Bakery LLC'; L.save(); await window.ledgerServer.flushed(); });   // a made-up company, so My account has a name to unlock

  // ---------- Ledger Desk: unlock in a new tab ----------
  const tab = await context.newPage(); tab.on('pageerror', e => errors.push(e.message));
  await tab.goto(h.url + '/books/'); await tab.locator('#ulPw').waitFor();
  await checkBoxes(tab, 'Ledger unlock', 1);
  await tab.locator('#ulPw').fill('not the password'); await eyeOf(tab, '#ulPw').click(); await tab.locator('#ulPw').press('Enter');
  await tab.locator('#ulErr', { hasText: 'doesn\'t unlock' }).waitFor();
  ok(await tab.locator('#ulPw').getAttribute('type') === 'password', 'a wrong password: back to dots and the usual message (' + w + ')');
  await tab.locator('#ulPw').fill(PW); await eyeOf(tab, '#ulPw').click();
  if (small) await shot(tab, 'phone-2-ledger-unlock');
  await tab.locator('#ulGo').click(); await tab.waitForFunction(() => window.ledgerDeskApp && document.getElementById('wPw'));
  ok(true, 'unlocking the books works with the eye used (' + w + ')'); await tab.close();

  // ---------- Ledger Desk: dialogs ----------
  const who = id => page.evaluate(i => document.getElementById(i).click(), id);   // on a phone the link sits in the menu
  await who('wPw'); await page.locator('#pOld').waitFor();
  await checkBoxes(page, 'Ledger change password', 3);
  await page.locator('#pCancel').click();
  await who('wRec'); await page.locator('#ldkHere [data-k=wrote]').check(); await page.locator('#ldkHere [data-k=next]').click(); await page.locator('#ldkHere [data-k=pw]').waitFor();
  await checkBoxes(page, 'Ledger new recovery code', 1);
  await page.locator('#ldkHere [data-k=back]').click(); await page.locator('#ldkHere [data-k=cancel]').click();
  await page.evaluate(() => document.querySelector('#nav [data-view=users]').click());
  await page.locator('[data-act=mailSetup]').first().click(); await page.locator('#mPass').waitFor();
  await checkBoxes(page, 'Ledger e-mail setup', 1);
  await page.locator('#mCancel').click();

  // ---------- "confirm it is you" after a two-step reset ----------
  const u = ledger.findUser(me); u.booksHold = true; ledger.saveUser(u);
  await page.reload(); await page.locator('#cfPw').waitFor();
  await checkBoxes(page, 'Ledger confirm it is you', 1);
  await page.locator('#cfPw').fill(PW); await eyeOf(page, '#cfPw').click(); await page.locator('#cfGo').click();
  await page.waitForFunction(() => window.ledgerDeskApp && document.getElementById('wPw'));
  ok(true, 'confirming with the eye used opens the books (' + w + ')');

  // ---------- sign in with your e-mail (old user names) ----------
  {
    const old = 'oldname' + w; await makeUser(old, { admin: false, apps: { books: true } });
    const p = await person(viewport); await p.page.goto(h.url + '/signin?next=%2Fbooks%2F');
    await p.page.locator('#user').fill(old); await p.page.locator('#pw').fill(PW); await p.page.locator('#go').click();
    await p.page.locator('#mvOpen').click(); await p.page.locator('#mvPw').waitFor();
    await checkBoxes(p.page, 'Ledger use my e-mail', 1);
    await p.context.close();
  }

  // ---------- My account ----------
  await page.goto(h.url + '/account'); await page.locator('#pOld').waitFor(); await page.waitForLoadState('networkidle');
  await checkBoxes(page, 'My account');
  await page.locator('#pOld').fill(PW); await page.locator('#pNew').fill(PW2); await page.locator('#pNew2').fill(PW2);
  for (const s of ['#pOld', '#pNew', '#pNew2']) await eyeOf(page, s).click();
  if (small) { await page.locator('#pOld').evaluate(e => e.closest('.card').scrollIntoView()); await shot(page, 'phone-5-account-password'); }
  await page.locator('#pSave').click(); await page.locator('text=Password changed.').waitFor();
  ok(true, 'My account really changes the password with the eye used (' + w + ')');

  // ---------- company names on My account (a new tab has no key yet) ----------
  {
    const t2 = await context.newPage(); t2.on('pageerror', e => errors.push(e.message)); await t2.goto(h.url + '/account'); await t2.locator('#pOld').waitFor();
    await t2.locator('#coPw').waitFor();
    await checkBoxes(t2, 'My account company names'); await t2.locator('#coPw').fill(PW2); await eyeOf(t2, '#coPw').click(); await t2.locator('#coShow').click(); await t2.locator('#coPw').waitFor({ state: 'detached' });
    ok(true, 'company names unlock with the eye used (' + w + ')');
    await t2.close();
  }

  // ---------- TrivediAI: connect e-mail and calendar ----------
  {
    let sent = null;
    await page.route('**/api/tai/status*', r => r.fulfill({ json: { can: true, name: 'person', online: true, ready: true, models: [{ name: 'm' }] } }));
    await page.route('**/api/tai/apps*', r => r.fulfill({ json: { apps: [] } }));
    await page.route('**/api/tai/connect', r => { if (r.request().method() === 'POST') { sent = r.request().postDataJSON(); return r.fulfill({ status: 400, json: { error: 'That password was not accepted.' } }); } return r.fulfill({ json: { can: true, gmail: null, imap: null, cal: null } }); });
    await page.goto(h.url + '/ai/');
    await page.waitForFunction(() => { const b = document.getElementById('appsBtn'); return b && !b.hidden; });
    for (const [kind, box] of [['gmail', 'password'], ['cal', 'url'], ['imap', 'password']]) {
      await page.evaluate(() => document.getElementById('appsBtn').click());
      await page.locator('[data-cact=open][data-kind=' + kind + ']').click();
      await checkBoxes(page, 'TrivediAI connect ' + kind, 1);
      const input = page.locator('.cform [name=' + box + ']');
      if (kind === 'gmail') { await page.locator('.cform [name=user]').fill('me@example.com'); }
      if (kind === 'imap') { await page.locator('.cform [name=host]').fill('imap.example.com'); await page.locator('.cform [name=user]').fill('me@example.com'); }
      await input.fill('abcd efgh ijkl mnop'); await page.locator('.cform [name=' + box + '] + [data-pw-eye-btn]').click();
      sent = null; await input.press('Enter'); await page.locator('.pg-form[data-card=' + kind + '] .err').waitFor();
      assert.equal(sent[box], 'abcd efgh ijkl mnop', 'the page sends what was typed');
      assert.equal(await input.getAttribute('type'), 'password');
      await page.locator('[data-cact=cancel]').click(); await page.locator('#appsClose').click();
    }
    ok(true, 'TrivediAI connect forms send what was typed, with the eye used (' + w + ')');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }

  // ---------- delete my account ----------
  {
    const gone = 'gone' + w + '@example.com'; await makeUser(gone, { apps: { books: true } });
    const p = await person(viewport); await p.page.goto(h.url + '/signin?next=%2Fdelete-account');
    await p.page.locator('#user').fill(gone); await p.page.locator('#pw').fill(PW); await eyeOf(p.page, '#pw').click(); await p.page.locator('#pw').press('Enter');
    await p.page.locator('button', { hasText: 'Continue' }).click(); await p.page.locator('[name=password]').waitFor();
    await checkBoxes(p.page, 'Delete my account', 1);
    await p.page.locator('[name=password]').fill(PW); await p.page.locator('[name=password] + [data-pw-eye-btn]').click(); await p.page.locator('[name=confirm]').fill('DELETE');
    await p.page.locator('button[type=submit]').click(); await p.page.locator('text=Your account has been deleted.').waitFor();
    ok(true, 'deleting an account works with the eye used (' + w + ')');
    await p.context.close();
  }

  // ---------- the other screens of the sign-in page ----------
  const fresh = async (url, prep) => { const p = await person(viewport); if (prep) await prep(p.page); await p.page.goto(h.url + url); return p; };
  {   // create an account
    const p = await fresh('/signup'); await p.page.locator('#sPw').waitFor();
    await checkBoxes(p.page, 'sign-up', 2);
    await p.page.locator('#sName').fill('New Person'); await p.page.locator('#sEmail').fill('new' + w + '@example.com'); await p.page.locator('#sPw').fill(PW); await p.page.locator('#sPw2').fill(PW + 'x');
    await eyeOf(p.page, '#sPw').click(); await eyeOf(p.page, '#sPw2').click(); await p.page.locator('#go').click();
    await p.page.locator('#err', { hasText: 'not the same' }).waitFor();
    ok(await p.page.locator('#sPw').getAttribute('type') === 'password', 'sign-up: sending puts the boxes back to dots (' + w + ')');
    await p.page.locator('#sPw2').fill(PW); await p.page.locator('#sPw2').press('Enter');
    await p.page.locator('text=Your account is made').or(p.page.locator('text=Account made')).or(p.page.locator('text=Almost there')).first().waitFor();
    ok(!!ledger.findUser('new' + w + '@example.com'), 'sign-up really makes the account (' + w + ')');
    await p.context.close();
  }
  {   // the reset link from the e-mail
    const who2 = 'reset' + w + '@example.com'; await makeUser(who2, { apps: { books: true } });
    const p = await fresh('/signin?reset=' + linkToken(who2, 'reset')); await p.page.locator('#rPw').waitFor();
    await checkBoxes(p.page, 'reset link', 2);
    await p.page.locator('#rPw').fill(PW2); await p.page.locator('#rPw2').fill(PW2); await eyeOf(p.page, '#rPw').click(); await p.page.locator('#go').click();
    await p.page.waitForFunction(() => location.pathname === '/account' || /Your password was reset/.test(document.body.innerText));
    if (new URL(p.page.url()).pathname !== '/account') {   // this made-up login has no books yet, so the page asks for the password once more
      await p.page.locator('#rPw').fill(PW); await p.page.locator('#rPw2').fill(PW); await eyeOf(p.page, '#rPw2').click(); await p.page.locator('#go').click(); await p.page.waitForURL('**/account**');
    }
    ok(true, 'the reset link saves the new password with the eye used (' + w + ')');
    await p.context.close();
  }
  {   // an invite
    const owner = await person(viewport); await owner.page.goto(h.url + '/signin'); await owner.page.locator('#user').fill(me); await owner.page.locator('#pw').fill(PW2); await owner.page.locator('#go').click(); await owner.page.waitForURL('**/account**').catch(async e => { throw new Error('owner sign-in: ' + owner.page.url() + ' ' + await owner.page.locator('body').innerText()); });
    const inv = await owner.page.evaluate(() => fetch('/api/admin/invite', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ld': '1' }, body: JSON.stringify({ name: 'Invited Person' }) }).then(r => r.json()));
    await owner.context.close();
    assert.ok(inv.code, 'invite: ' + JSON.stringify(inv));
    const p = await fresh('/books/invite?code=' + inv.code); await p.page.locator('#pw2').waitFor();
    await checkBoxes(p.page, 'invite', 2);
    await p.page.locator('#user').fill('inv' + w); await p.page.locator('#pw').fill(PW); await p.page.locator('#pw2').fill(PW); await eyeOf(p.page, '#pw2').click(); await p.page.locator('#go').click();
    await p.page.waitForFunction(() => !/invite/.test(location.pathname) || /Account|Open Ledger/.test(document.body.innerText));
    ok(!!ledger.findUser('inv' + w), 'the invite makes the login with the eye used (' + w + ')');
    await p.context.close();
  }
  // Screens that need a special server answer (only their look and the button are checked here)
  const vault = (await V.newVault(PW)).vault;
  const fake = async (name, url, prep, go, wait, n) => { const p = await fresh(url, prep); if (go) await go(p.page); await p.page.locator(wait).waitFor(); await checkBoxes(p.page, name, n); await p.context.close(); };
  await fake('first-time setup', '/signin', pg => pg.route('**/api/setup-needed', r => r.fulfill({ json: { needed: true, keyCopy: true } })), null, '#pw2', 2);
  await fake('forgot, recovery code', '/signin?recover=1', pg => pg.route('**/api/setup-needed', r => r.fulfill({ json: { needed: false } })), null, '#rPw', 2);
  const temp = (name, reopen, wait) => fake(name, '/signin', async pg => { await pg.route('**/api/login', r => r.fulfill({ json: { vault, needRecovery: true } })); await pg.route('**/api/vault/reopen', r => r.fulfill({ json: reopen })); },
    async pg => { await pg.locator('#user').fill('x@example.com'); await pg.locator('#pw').fill(PW); await pg.locator('#go').click(); }, wait, 2);
  await temp('temporary password: choose a new one', { dek: Buffer.alloc(32).toString('base64') }, 'text=Choose a new password');
  await temp('temporary password: unlock with the recovery code', {}, '#rCode');
  await context.close();
}

/* ---------------- Hotel Desk: its local test site (the real rules, made-up hotel) ---------------- */
async function hotel(viewport, port) {
  const w = viewport.width, small = w < 600, base = 'http://localhost:' + port + '/hotel/';
  const server = spawn(process.execPath, ['--no-warnings', path.join(root, 'hotel/test/server.mjs'), root, String(port)], { env: { ...process.env, OWNER: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((yes, no) => { server.stdout.on('data', d => /ready/.test(d) && yes()); server.on('exit', () => no(new Error('the hotel test server did not start'))); });
  const serve = (pg, url, file) => pg.route(url, r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, file), 'utf8') }));
  const who = async () => { const p = await person(viewport, { serviceWorkers: 'block' }); await serve(p.page, '**/pweye.js*', 'cloud/site/pweye.js'); await serve(p.page, '**/books/vault.js', 'ledger/app/vault.js'); return p; };
  const mailLink = async to => { const mails = await (await fetch('http://localhost:' + port + '/_mails')).json(), m = mails.filter(x => x.to === to).pop(); return /https?:\/\/\S+\?t=[a-f0-9]{64}/.exec(m.text || m.html)[0]; };
  try {
    const { page: s, context: sc } = await who();
    const tap = async (scope, sel) => scope.locator(sel).locator('visible=true').first().click();
    await s.goto(base); await s.locator('#ln').waitFor();
    await checkBoxes(s, 'Hotel master setup', 1);
    await s.locator('#ln').fill('Seller'); await s.locator('#lu').fill('seller@example.com'); await s.locator('#lp').fill('masterpassword1'); await eyeOf(s, '#lp').click(); await s.locator('#lp').press('Enter');
    await s.locator('[data-act=mHotelNew]').waitFor();
    ok(true, 'Hotel Desk setup makes the master account with the eye used (' + w + ')');
    await s.evaluate(() => { const n = document.querySelector('.rcbanner [data-act=rcLater]'); if (n) n.click(); });

    await tap(s, '[data-act=mMail]'); await s.locator('#mm_pass').waitFor();
    await checkBoxes(s, 'Hotel e-mail settings', 1);
    await s.locator('#mm_user').fill('s@example.com'); await s.locator('#mm_pass').fill('app pass word'); await eyeOf(s, '#mm_pass').click(); await s.locator('[data-act=mMailSave]').click(); await s.locator('#toast:has-text("Saved")').waitFor();

    await tap(s, '[data-act=mKey]'); await s.locator('#mk_new').waitFor();
    await checkBoxes(s, 'Hotel make Master key', 2);
    await s.locator('#mk_new').fill('my master key 1'); await s.locator('#mk_new2').fill('my master key 1'); await eyeOf(s, '#mk_new').click(); await eyeOf(s, '#mk_new2').click();
    if (small) await shot(s, 'phone-4-hotel-master-key');
    await s.locator('[data-act=mKeySave]').click(); await s.locator('#toast:has-text("Master key saved")').waitFor();
    await tap(s, '[data-act=mKey]'); await s.locator('#mk_old').waitFor();
    await checkBoxes(s, 'Hotel change Master key', 3);
    await s.locator('#modal [data-act=closeModal]').click();

    await tap(s, '[data-act=mHotelNew]'); await s.locator('#mh_name').fill('Sample Inn'); await s.locator('#mh_ownerName').fill('Olive Owner'); await s.locator('#mh_ownerEmail').fill('olive@example.com'); await s.locator('#mh_template').selectOption('ky55');
    await s.locator('[data-act=mHotelSave]').click(); await s.locator('#linkTxt, #modal .mbox:has-text("link is not shown")').first().waitFor(); const link = (await s.locator('#linkTxt').count()) ? await s.locator('#linkTxt').inputValue() : await mailLink('olive@example.com');
    await s.locator('#modal [data-act=closeModal]').click();
    await tap(s, '[data-act=mHotelEdit]'); await s.locator('#mh_paydel').check(); await s.locator('[data-act=mHotelSave]').click(); await s.locator('#mk_ask').waitFor();   // a new hotel starts OFF: a change asks for the key
    await checkBoxes(s, 'Hotel ask for Master key', 1);
    await s.locator('#mk_ask').fill('my master key 1'); await eyeOf(s, '#mk_ask').click(); await s.locator('#ask [data-act=askYes]').click();
    await s.locator('#mh_paydel').waitFor({ state: 'detached' });
    ok(true, 'the Master key typed with the eye used is accepted (' + w + ')');

    // the owner: choose a password from the link, then sign in
    const o = await who(), page = o.page;
    await page.goto(link.replace(/localhost:\d+/, 'localhost:' + port)); await page.locator('#lp2').waitFor();
    await checkBoxes(page, 'Hotel choose a password', 2);
    await page.locator('#lp').fill('ownerpassword1'); await page.locator('#lp2').fill('ownerpassword1'); await eyeOf(page, '#lp').click(); await eyeOf(page, '#lp2').click(); await page.locator('#lf button[type=submit]').click();
    await page.locator('main, #rcCode').first().waitFor();
    if (await page.locator('#rcCode').count()) { await page.locator('#rcOk').check(); await page.locator('#rcGo').click(); await page.locator('main').waitFor(); }
    await page.locator('#pvOk').waitFor(); await page.locator('#pvOk').click(); await page.locator('#pvAsk').waitFor({ state: 'detached' });   // "Your hotel is private"
    const o2 = await who(); await o2.page.goto(base); await o2.page.locator('#lp').waitFor();
    await checkBoxes(o2.page, 'Hotel sign in', 1);
    await o2.page.locator('#lu').fill('olive@example.com'); await o2.page.locator('#lp').fill('ownerpassword1'); await eyeOf(o2.page, '#lp').click();
    if (small) await shot(o2.page, 'phone-3-hotel-sign-in');
    await o2.page.locator('#lf button[type=submit]').click(); await o2.page.locator('main').waitFor();
    ok(true, 'Hotel Desk really signs in with the eye used (' + w + ')');
    await o2.context.close();
    const x = await who(); await x.page.goto(base); await x.page.locator('[data-act=trialMode]').click(); await x.page.locator('#lp2').waitFor();
    await checkBoxes(x.page, 'Hotel free trial', 2);
    await x.page.goto(base); await x.page.locator('[data-act=forgot]').click(); await x.page.locator('[data-act=recoverMode]').click(); await x.page.locator('#lc').waitFor();
    await checkBoxes(x.page, 'Hotel recovery code sign-in', 2);
    await x.context.close();

    // the screens inside the hotel
    const gone = async () => { await page.evaluate(() => { document.getElementById('modal').innerHTML = ''; const n = document.querySelector('#wnPop, #pvAsk'); if (n) n.remove(); }); };
    await sleep(1500); await gone();
    const setup = async tab => { await gone(); await page.evaluate(t => { view.name = 'setup'; view.setup = t; render(); }, tab); };
    await page.evaluate(() => rcBox()); await checkBoxes(page, 'Hotel new recovery code', 1); await gone();
    await page.evaluate(() => pwBox()); await page.locator('#modal .mbox').waitFor();
    if (await page.locator('#pw_old').count()) { await checkBoxes(page, 'Hotel My password', 2);
      await page.locator('#pw_old').fill('ownerpassword1'); await page.locator('#pw_new').fill('ownerpassword2'); await eyeOf(page, '#pw_new').click(); await page.locator('[data-act=pwSave]').click(); await page.locator('#toast:has-text("Password changed")').waitFor(); ok(true, 'Hotel My password changes it with the eye used (' + w + ')'); }
    // the two "choose a new password" windows after a reset (opened by their own functions)
    const fn = await page.evaluate(() => { const src = [...Object.getOwnPropertyNames(window)].filter(k => { try { const f = window[k]; return typeof f === 'function' && /id="(np_new|cp_new)"/.test(String(f)); } catch (e) { return false; } }); return src; });
    for (const f of fn) { await gone(); await page.evaluate(n => { window[n]('person@example.com', 'x', {}); }, f).catch(() => {}); if (await page.locator('#np_new, #cp_new').count()) await checkBoxes(page, 'Hotel choose a new password (' + f + ')', 2); }
    await gone();
    await setup('wifi'); await page.locator('#uf_key').waitFor(); await checkBoxes(page, 'Hotel Setup UniFi Wi-Fi', 1);
    await page.locator('#uf_key').fill('made-up-key-1234567890'); await eyeOf(page, '#uf_key').click(); ok(await page.locator('#uf_key').inputValue() === 'made-up-key-1234567890', 'the Wi-Fi key box keeps what was typed (' + w + ')');
    await gone(); await page.evaluate(() => { CHN.tab = 'chan'; view.name = 'channels'; render(); });
    await page.locator('[data-ca=chOpen]').first().click(); await page.locator('input[id^=cf_][type=password]').first().waitFor();
    await checkBoxes(page, 'Hotel channel sign-in');
    await gone(); await page.evaluate(() => { view.name = 'setup'; view.setup = 'cashier'; render(); });   // "My PIN" is on the Cashier rules page
    await page.locator('#ruPin').waitFor();
    await noEye(page, '#ruPin', 'Hotel Setup My PIN');
    await page.locator('#ruPin').fill('4826'); await page.locator('[data-ru=pinSet]').click(); await page.locator('#toast:has-text("PIN is saved")').waitFor();
    ok(true, 'My PIN is saved (' + w + ')');
    await gone(); await page.evaluate(() => { view.name = 'home'; render(); }); await page.evaluate(() => { window.__ak = ruAsk({ own: true }, 'Type your PIN to go on.'); });
    await page.locator('#ak_pin').waitFor(); await noEye(page, '#ak_pin', 'Hotel approval: your PIN');
    await page.locator('#ak_pin').fill('4826'); await page.locator('#ak_yes').click();
    assert.equal((await page.evaluate(() => window.__ak)).pin, '4826'); ok(true, 'the approval window hands over the PIN (' + w + ')');
    await page.evaluate(() => { window.__ak = ruAsk({ pin: true }, 'A manager must approve.'); }); await page.locator('#ak_mpin').waitFor(); await noEye(page, '#ak_mpin', 'Hotel approval: manager PIN'); await page.locator('#ak_no').click();
    await gone(); await page.evaluate(() => pvOpen()); await page.locator('#pv_pass').waitFor();   // Setup > Who can see my hotel
    await checkBoxes(page, 'Hotel privacy: own e-mail', 1);
    // kiosk: the manager PIN that leaves the guest screen
    await gone(); await page.evaluate(async () => { await op('kioskSet', { settings: { on: true, scan: 'off', photo: 'off', pay: 'ask' } }); await kiStart(); });
    await page.locator('[data-ki=staff]').first().waitFor(); await sleep(1300);
    await page.locator('[data-ki=staff]').first().click();
    await page.locator('#ki_pin').waitFor(); await noEye(page, '#ki_pin', 'Hotel kiosk staff PIN'); await sleep(2500); assert.equal(await page.locator('#ki_pin').count(), 1, 'the kiosk clock leaves the staff PIN window alone');
    if (small) await shot(page, 'phone-6-kiosk-staff-pin');
    await page.locator('#ki_pin').fill('4826'); await page.locator('[data-ki=pinok]').click(); await page.locator('#ki_pin').waitFor({ state: 'detached' });
    ok(true, 'the kiosk is left with the PIN (' + w + ')');
    await o.context.close(); await sc.close();
  } finally { server.kill(); }
}

/* ---------------- a page that styles every button hard (as the Store POS does) cannot restyle the eye ---------------- */
async function hostile() {
  const { context, page } = await person(SIZES[0]);
  await page.setContent('<style>button,form button,.login button,#d button{background:green!important;border:4px solid red!important;padding:20px 40px!important;width:100%!important;height:80px!important;min-width:200px!important;margin:12px!important;box-shadow:0 0 9px #000!important;flex:1!important;display:block!important;position:static!important;text-transform:uppercase!important;font-size:30px!important;opacity:1!important}button svg{width:60px!important;height:60px!important}button::after{content:"GO"!important}input{width:260px;height:44px}</style><div id="d" class="login"><form><label>PIN<input id="a" type="password"></label><div style="display:flex"><input id="b" type="password" aria-label="Second"></div><table><tr><td><input id="c" type="password" aria-label="Third" style="height:30px"></td></tr></table></form></div>');
  await page.addScriptTag({ path: path.join(root, 'cloud/site/pweye.js') });
  await checkBoxes(page, 'page that styles every button', 3);
  await context.close();
}

/* ---------------- Hotel Desk still opens without internet, eye included ---------------- */
async function offline() {
  const { context, page } = await person(SIZES[0]);
  await page.goto(h.url + '/hotel/'); await page.locator('#lf').waitFor();
  await page.evaluate(() => navigator.serviceWorker.register('/hotel/sw.js', { scope: '/hotel/' }).then(() => navigator.serviceWorker.ready));
  await page.waitForFunction(async () => !!(await caches.match(new URL(document.querySelector('script[src^="/pweye.js"]').src).href)));
  await context.setOffline(true); await page.reload(); await page.locator('#lf').waitFor();
  await page.locator('[data-pw-eye-btn]').first().waitFor({ timeout: 8000 }).catch(() => {});
  ok(await page.evaluate(() => !!window.__pwEye), 'Hotel Desk opens offline with the eye file from the kept copy');
  await context.close();
}

try {
  for (const size of SIZES) await trivedi(size);
  let port = 8871; for (const size of SIZES) await hotel(size, port++);
  await hostile();
  await offline();
  ok(errors.length === 0, 'no errors on any page ' + errors.join(' | '));
  console.log('\nPassword boxes checked:'); for (const [k, v] of seen) console.log('  ' + k + '  @' + [...new Set(v)].join(','));
  console.log('\n' + passed + ' checks passed, ' + seen.size + ' boxes.');
} finally { await browser.close(); h.close(); }
