// Browser check of "Reconcile & lock" and "History & backups", 1280 and 390 wide. Every company, name and amount is invented.
// Run: bash cloud/build-public.sh && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node --import ./cloud/test/hooks.mjs ledger/test/reconcile-e2e.mjs [picture-folder]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start } from '../../cloud/test/harness.mjs';
const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
globalThis.window = globalThis; await import('../app/vault.js'); const V = globalThis.LDVault;
const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const PW = 'correct horse battery'; let fails = 0, passes = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (c) passes++; else fails++; };
const h = await start(); await fetch(h.url + '/api/setup-needed'); const ledger = h.inst('ledger|main');
const people = { pat: ['pat@example.com', 'Pat Owner'], sam: ['sam@example.com', 'Sam Bookkeeper'] };
for (const [k, [mail, name]] of Object.entries(people)) { const nv = await V.newVault(PW), u = { username: mail, email: mail, name, admin: k === 'pat', apps: { books: true }, created: new Date().toISOString(), vault: nv.vault, noCopy: { at: new Date().toISOString() } }; ledger.setPw(u, await V.authFor(mail, PW)); ledger.setRec(u, await V.recAuthFor(mail, nv.recovery)); ledger.saveUser(u); }
const browser = await chromium.launch({ args: ['--no-sandbox'] }), errors = [];
const ready = p => p.waitForFunction(() => window.ledgerDesk && window.ledgerDesk.ready && window.LedgerReconcileRules && document.querySelector('#main').children.length);
async function open(k, vp) { const c = await browser.newContext({ viewport: vp || { width: 1280, height: 960 }, colorScheme: 'dark' }), p = await c.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto(h.url + '/books/login?next=/books/'); await p.locator('#user').fill(people[k][0]); await p.locator('#pw').fill(PW); await p.locator('#go').click(); await ready(p); return p; }
const page = await open('pat'); const shot = async (n, p = page) => { if (OUT) await p.screenshot({ path: path.join(OUT, n + '.png') }); };
const go = (v, p = page) => p.evaluate(x => window.ledgerDeskApp.go(x), v), text = async (s = '#main', p = page) => (await p.locator(s).innerText()).replace(/\s+/g, ' ');
const flushed = (p = page) => p.evaluate(() => window.ledgerServer.flushed()), row = (n, p = page) => p.locator('tr', { hasText: n }).first();
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const now = new Date(), end = iso(new Date(now.getFullYear(), now.getMonth(), 0)), mk = (off, d) => iso(new Date(now.getFullYear(), now.getMonth() + off, d)), us = s => s.slice(5, 7) + '/' + s.slice(8) + '/' + s.slice(0, 4);
try {
  await page.evaluate(({ end, m2, m1, m0 }) => {
    const L = window.ledgerDeskApp, S = L.S; S.company = 'Sample Motor Inn LLC'; S.txns = []; S.rules = []; S.auto = { by: { 'pat@example.com': false } };
    const id = n => S.accounts.find(a => a.name === n).id, chk = id('Business Checking'), obe = S.accounts.find(a => a.sys === 'obe').id; S.accounts.push({ id: 'visa', name: 'Sample Visa 4417', type: 'liability', detail: 'credit', sys: '' });
    let n = 0; const t = (date, payee, amount, cat, more) => S.txns.push(Object.assign({ id: 't' + (n++), date, payee, amount, accountId: chk, categoryId: cat, source: 'qbo', memo: '' }, more || {})), dep = S.accounts.find(a => a.sys === 'deposits').id;
    t(m2 + '01', 'Opening balance', 8200, obe, { source: 'opening' }); t(m2 + '06', 'SAMPLE POWER CO', -412.18, id('Utilities')); t(m2 + '12', 'CARD DEPOSIT', 5210.4, dep); t(m2 + '20', 'PAPER BARN', -96.35, id('Office Supplies'));
    t(m1 + '03', 'CARD DEPOSIT', 4875.25, dep); t(m1 + '05', 'SAMPLE POWER CO', -398.77, id('Utilities')); t(m1 + '09', 'LINEN HOUSE', -640, id('Office Supplies')); t(m1 + '14', 'CARD DEPOSIT', 6120.9, dep); t(m1 + '18', 'RIVER INSURANCE GROUP', -1150, id('Insurance'));
    t(m1 + '21', 'Check 2041 Handyman Joe', -275, id('Repairs & Maintenance'), { source: 'manual', checkNum: '2041' }); t(m1 + '24', 'CARD DEPOSIT', 3990.1, dep); t(m1 + '26', 'Check 2042 Lawn Crew', -180, id('Repairs & Maintenance'), { source: 'manual', checkNum: '2042' }); t(m0 + '01', 'WATER DISTRICT', -88.4, id('Utilities'));
    t(m1 + '11', 'TOWEL DEPOT', -210.5, id('Office Supplies'), { accountId: 'visa', source: 'csv' });
    L.save(); return window.ledgerServer.flushed();
  }, { end, m2: mk(-2, 1).slice(0, 8), m1: mk(-1, 1).slice(0, 8), m0: mk(0, 1).slice(0, 8) });

  // ---- reconcile
  await page.locator('#nav [data-view="reconcile"]').click(); ok(/No month is locked/.test(await text()) && /Business Checking Not yet/.test(await text()), 'the page lists the accounts and no lock'); await shot('1-page');
  await row('Business Checking').locator('[data-act=recStart]').click(); ok(await page.locator('#rsEnd').inputValue() === end, 'last month\'s end is offered'); await page.locator('#rsBal').fill('25,424.35'); await page.locator('#rsBeg').fill('12901.87'); await page.locator('#rsF .primary').click();
  let t = await text(); ok(/4 older lines/.test(t) && /Books say \$25,699\.35/.test(t) && /Difference \$275\.00/.test(t), 'bank lines are ticked, typed checks are not, the difference shows'); ok(/Handyman Joe.*exactly the difference and is not ticked/.test(t), 'it says which line to look at'); ok(await page.locator('[data-act=recFinish]').isDisabled(), 'Finish waits for $0.00'); await shot('2-difference');
  await page.locator('[data-act=recLater]').click(); await flushed(); await page.reload(); await ready(page); await go('reconcile'); await row('Business Checking').locator('text=Continue').click(); ok(/Difference \$275\.00/.test(await text()), 'saved for later and continued after a reload');
  await row('Handyman Joe').locator('[data-tick]').check(); t = await text(); ok(/Difference ✓ \$0\.00/.test(t) && !/What to look at/.test(t), 'ticking it brings the difference to $0.00'); await shot('3-zero');
  await page.locator('[data-act=recFinish]').click(); t = await text('#modalCard'); ok(/matches the statement/.test(t) && /Sample Visa 4417/.test(t), 'done, and it names the card that is still open'); await page.locator('#rdOk').click(); ok(new RegExp('through ' + us(end)).test(await text()), 'the account says through when');
  await row('Sample Visa').locator('[data-act=recStart]').click(); await page.locator('#rsBal').fill('210.50'); await page.locator('#rsF .primary').click(); t = await text(); ok(/Statement says \$210\.50/.test(t) && /✓ \$0\.00/.test(t), 'a card is shown as what is owed'); await page.locator('[data-act=recFinish]').click(); ok(/You can lock the month now/.test(await text('#modalCard')), 'all accounts done'); await page.locator('#rdOk').click();

  // ---- lock
  await page.locator('[data-act=lockGo]').click(); await shot('4-lock'); t = await text('#modalCard'); ok(/Business Checking is reconciled/.test(t) && /Everything has a category/.test(t) && /Lock$/.test(t.trim()), 'the lock checks the accounts first'); await page.locator('#lgGo').click(); await flushed(); ok((await text()).includes('Locked through ' + us(end)), 'locked');
  await shot('5-locked'); await go('register'); ok(await page.locator('.ln-mark.ok').count() > 5 && await page.locator('.ln-mark:text("🔒")').count() > 5, 'reconciled and locked lines are marked'); await shot('6-transactions');
  const cat = p => p.evaluate(() => { const S = window.ledgerDeskApp.S, x = S.txns.find(y => y.payee === 'LINEN HOUSE'); return S.accounts.find(a => a.id === x.categoryId).name; });
  await row('LINEN HOUSE').locator('select.cat').selectOption({ label: 'Travel' }); await page.locator('#lkNo').waitFor(); t = await text('#modalCard'); ok(/nothing was saved/.test(t) && /LINEN HOUSE/.test(t), 'a category change in the locked month is stopped'); await shot('7-stopped'); ok(await page.locator('#toast').isHidden(), 'and nothing claims it was saved');
  await page.locator('#lkNo').click(); ok(await cat(page) === 'Office Supplies', 'the line is as it was'); await row('LINEN HOUSE').locator('[data-act=delOne]').click(); await page.locator('#lkNo').click(); ok(await row('LINEN HOUSE').count() === 1, 'deleting is stopped too');
  await row('WATER DISTRICT').locator('select.cat').selectOption({ label: 'Travel' }); await flushed(); ok(await page.locator('#modal').isHidden(), 'this month can still be changed');
  await page.evaluate(d => { const L = window.ledgerDeskApp; L.S.txns.push({ id: 'late', date: d, payee: 'STAPLES STORE', amount: -9, accountId: L.S.txns[1].accountId, categoryId: L.defaultCat({ amount: -9, accountId: L.S.txns[1].accountId }), source: 'qbo', memo: '' }); L.save(); }, end); await page.locator('#lkGo').click(); await flushed();
  ok(await page.evaluate(() => { const L = window.ledgerDeskApp; L.smartCategorizeExisting(); const x = L.S.txns.find(y => y.id === 'late'); return !!x && L.isUncat(x); }), 'the owner can save anyway; automatic sorting leaves locked lines alone');
  await page.reload(); await ready(page); ok(await page.locator('#modal').isHidden(), 'opening the books shows no lock message');

  // ---- a second person: may lock, not unlock
  await page.evaluate(async () => { await window.ledgerServer.flushed(); }); const sam = await open('sam'); await sam.evaluate(() => 0);
  await page.evaluate(async () => { const SV = window.ledgerServer; await SV.share.add(SV.current().file, 'sam@example.com', 'edit'); }); await sam.reload(); await sam.waitForFunction(() => window.ledgerDeskApp && window.ledgerDeskApp.S.company === 'Sample Motor Inn LLC'); await ready(sam);
  await go('reconcile', sam); ok(await sam.locator('[data-act=lockOff]').count() === 0 && /Only the owner/.test(await text('#main', sam)), 'a bookkeeper cannot unlock');
  await go('register', sam); await row('LINEN HOUSE', sam).locator('select.cat').selectOption({ label: 'Travel' }); await sam.locator('#lkNo').waitFor(); ok(await sam.locator('#lkGo').count() === 0, 'or save in a locked month'); await sam.locator('#lkNo').click();
  await row('WATER DISTRICT', sam).locator('select.cat').selectOption({ label: 'Utilities' }); await flushed(sam);
  await page.waitForFunction(() => { const S = window.ledgerDeskApp.S; return S.accounts.find(a => a.id === S.txns.find(y => y.payee === 'WATER DISTRICT').categoryId).name === 'Utilities'; }, null, { timeout: 20000 });

  // ---- history
  await go('history'); await page.locator('.hi-row').first().waitFor(); t = await text(); ok(/Sam Bookkeeper Changed the category on 1 transaction/.test(t), 'who changed what'); ok(/Locked the books through/.test(t) && /Reconciled Business Checking through/.test(t) && /Changed in a locked month/.test(t), 'lock, reconcile and the change in the locked month are there');
  await page.locator('.hi-row').first().locator('[data-act=hiOpen]').click(); ok(/WATER DISTRICT Category: Travel → Utilities/.test(await text('.hi-items')), 'old and new side by side'); await shot('8-history');
  await page.locator('#hiQ').fill('staples'); ok(await page.locator('.hi-row').count() === 1, 'search'); await page.locator('#hiQ').fill(''); await page.locator('#hiWho').selectOption({ label: 'Sam Bookkeeper' }); ok(await page.locator('.hi-row').count() === 1, 'one person only');

  // ---- backups: look inside, put back, change your mind
  await page.locator('[data-t=copies]').click(); await page.locator('[data-act=bkNow]').click(); await page.locator('.hi-row', { hasText: 'Made with the button' }).waitFor(); const id = await page.locator('.hi-row').first().getAttribute('data-id');
  await page.evaluate(() => { const L = window.ledgerDeskApp; L.S.txns = L.S.txns.slice(0, 3); L.S.lock = undefined; delete L.S.lock; L.save(); }); await page.locator('#lkGo').click(); await flushed();
  await go('history'); await page.locator(`.hi-row[data-id="${id}"] [data-act=bkSee]`).click(); await page.locator('#bcGo').waitFor(); t = await text('#modalCard'); ok(/15 transactions/.test(t) && /Deleted 12 transactions/.test(t), 'a copy shows what changed since'); await shot('9-copy');
  await page.locator('#bcGo').click(); await page.locator('#cYes').click(); await page.waitForFunction(() => window.ledgerDeskApp.S.txns.length === 15); await flushed(); ok(await page.evaluate(() => !!window.ledgerDeskApp.S.lock), 'the copy is back, with its lock'); await page.locator('.hi-row', { hasText: 'Before a copy was put back' }).waitFor(); ok(true, 'and the state before was kept'); await shot('10-backups');
  await page.locator('[data-t=changes]').click(); await page.locator('.hi-row').first().waitFor(); t = await text(); ok(/Put back the copy from/.test(t), 'the history says it was put back ' + (/Put back the copy/.test(t) ? '' : t.slice(0, 700)));

  // ---- taking Sam off changes the key: the earlier history still opens
  await page.evaluate(async () => { const SV = window.ledgerServer; await SV.share.remove(SV.current().file, 'sam@example.com'); }); await page.reload(); await ready(page); await go('history'); await page.locator('.hi-row').first().waitFor(); t = await text(); ok(!/can't be opened/.test(t) && /Sam Bookkeeper/.test(t), 'the history from before still opens');
  await page.locator('[data-t=copies]').click(); await page.locator(`.hi-row[data-id="${id}"] [data-act=bkSee]`).click(); await page.locator('#bcNo').waitFor(); ok(/15 transactions/.test(await text('#modalCard')), 'and so do the older copies'); await page.locator('#bcNo').click();
  // a reconciled line that changed is pointed out; undo
  await page.evaluate(() => { const L = window.ledgerDeskApp; L.S.txns.find(x => x.payee === 'LINEN HOUSE').amount = -650; L.save(); }); await page.locator('#lkGo').click(); await go('reconcile'); ok(/reconciled lines are now \$10\.00 different/.test(await text()), 'a change after reconciling is pointed out'); await page.locator('[data-act=recWhy]').click(); ok(/was −\$640\.00, now −\$650\.00/.test(await text('#modalCard')), 'with the line'); await page.locator('#rwNo').click();
  await row('Business Checking').locator('[data-act=recPast]').click(); await page.locator('[data-undo]').click(); await page.locator('#cYes').click(); ok(/Business Checking Not yet/.test(await text()), 'undo'); await page.locator('[data-act=lockOff]').click(); await page.locator('#cYes').click(); ok(/No month is locked/.test(await text()), 'unlocked by the owner');

  // ---- phone
  await flushed(); const ph = await open('pat', { width: 390, height: 844 }); await go('reconcile', ph); const wide = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  ok(await wide(ph), 'phone: the page fits'); await row('Business Checking', ph).locator('[data-act=recStart]').click(); await ph.locator('#rsBal').fill('25424.35'); await ph.locator('#rsF .primary').click(); ok(await wide(ph) && await ph.evaluate(() => { const t = document.querySelector('.rec-lines'); return t.scrollWidth <= t.parentElement.clientWidth + 1; }), 'phone: the work list fits, amounts too'); await shot('11-phone-reconcile', ph); await go('history', ph); await ph.locator('.hi-row').first().waitFor(); ok(await wide(ph), 'phone: the history fits'); await shot('12-phone-history', ph);
  ok(!errors.length, 'no page errors ' + errors.join(' | '));
} catch (e) { console.log('FAIL stopped: ' + e.stack.slice(0, 900)); fails++; await shot('stopped'); console.log((await text('body').catch(() => '')).slice(0, 900)); }
await browser.close(); h.close(); console.log(passes + ' passed, ' + fails + ' failed'); process.exit(fails ? 1 : 0);
