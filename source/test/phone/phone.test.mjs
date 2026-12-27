// Store POS Back Office, phone layout: checks in a pretend browser (jsdom) that the phone screens appear ONLY in the web back office on a narrow screen
// and never on the register / tablet / a wide browser, that the roles are respected, and that the phone maths and item changes are right. Made-up data.
//   NODE_PATH=/opt/npm-tools/node_modules node --no-warnings source/test/phone/phone.test.mjs "$PWD"
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { phoneHtml } from './page.mjs';
const repo = process.argv[2] || process.cwd(), require = createRequire('/opt/npm-tools/node_modules/'), { JSDOM } = require('jsdom');
const wait = ms => new Promise(r => setTimeout(r, ms)); let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const askJs = () => '<script>' + fs.readFileSync(path.join(repo, 'source/app/askpos.js'), 'utf8').replace(/<\/script>/g, '<\\/script>') + '</script>';
// the real page adds askpos.js with a script tag after boot; jsdom loads no files, so it is put in here
async function open(fake, narrow = true, pre, url = 'https://trivedipos.com/pos/') {
  let html = phoneHtml(repo, fake); const end = html.lastIndexOf('</body>'); html = html.slice(0, end) + askJs() + html.slice(end);
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url, beforeParse(w) {
    w.matchMedia = q => ({ matches: narrow && /max-width:\s*599px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    w.HTMLElement.prototype.scrollIntoView = function () {}; w.scrollTo = () => {}; if (pre) pre(w);
  } });
  await wait(700); return dom.window;
}
const ev = (w, c) => w.eval(c), cls = w => w.document.body.className, tabs = w => [...w.document.querySelectorAll('footer.phnav button:not(.phask)')].map(b => b.textContent.replace(/[^A-Za-z]/g, ''));

await t('the web back office on a phone: the phone layout is on, Today shows and the five tabs are there', async () => {
  const w = await open({ role: 'owner' }); assert.match(cls(w), /bo-phone/); assert.equal(ev(w, 'S.screen'), 'today'); assert.deepEqual(tabs(w), ['Today', 'Sales', 'Items', 'Reports', 'More']);
  const txt = w.document.querySelector('.ph').textContent; assert.match(txt, /Sample Smoke Shop/); assert.match(txt, /Sales so far/); assert.match(txt, /Average sale/); assert.match(txt, /Cash and card/); assert.match(txt, /Refunds/); assert.match(txt, /vs .* so far|No sales this time last week/);
});
await t('the register program (not the web back office) never gets the phone layout, even in a narrow window', async () => {
  const w = await open({ role: 'owner', web: false }, true); assert.ok(!/bo-phone/.test(cls(w)), cls(w)); assert.equal(w.document.querySelector('footer.phnav'), null); assert.equal(ev(w, 'PH()'), false); assert.equal(ev(w, 'WEB'), false);
  assert.equal(ev(w, 'S.screen'), 'register', 'it still starts on the register'); ev(w, "S.screen='home';render()"); assert.equal(w.document.querySelector('.ph'), null);
});
await t('a wide browser on trivedipos.com/pos is Store POS in a browser: it starts on the register and keeps the normal wide screens', async () => {
  const w = await open({ role: 'owner' }, false); assert.ok(!/bo-phone/.test(cls(w))); assert.equal(ev(w, 'S.screen'), 'register'); assert.equal(w.document.querySelector('footer.phnav'), null); assert.ok(w.document.querySelector('footer .nav'));
  assert.equal(ev(w, 'BO'), false); assert.ok([...w.document.querySelectorAll('footer .nav button')].some(b => /Register/.test(b.textContent)));
});
await t('trivedipos.com/backoffice on a computer is the same back office as on the phone (Today, Sales, Items, Reports, More), with the menu down the side; no selling screen and no way into one (owner, Dec 26 2026)', async () => {
  const w = await open({ role: 'owner' }, false, null, 'https://trivedipos.com/backoffice/'); assert.equal(ev(w, 'BO'), true); assert.equal(ev(w, 'PH()'), true);
  assert.ok(/bo-phone/.test(cls(w)) && /bo-wide/.test(cls(w)), cls(w)); assert.equal(ev(w, 'S.screen'), 'today', 'it opens on Today, with the numbers');
  assert.ok(w.document.querySelector('footer.phnav')); assert.ok(w.document.querySelector('.ph'));
  assert.deepEqual(tabs(w), ['Today', 'Sales', 'Items', 'Reports', 'More']); assert.equal(w.document.querySelector('.rmbtn'), null); assert.equal(w.document.title, 'Store POS Back Office');
  ev(w, "S.screen='reports';render()"); await wait(600); assert.ok(/Net sales/.test(w.document.querySelector('.ph').textContent), 'Reports with the number tiles: ' + w.document.querySelector('.ph').textContent.slice(0, 200));
  for (const scr of ['register', 'pay']) { ev(w, `S.screen='${scr}';render()`); assert.equal(ev(w, 'S.screen'), 'home', scr + ' cannot be reached'); await wait(30); assert.match(w.document.getElementById('toast').textContent, /open Store POS from the main website/); }
  const more = w.document.querySelector('.ph').textContent; assert.ok(/Inventory tools/.test(more) && /Promos/.test(more) && /Accounting/.test(more) && /Settings/.test(more)); assert.ok(!/Use the full layout/.test(more), 'no way out to the POS screens');
  ev(w, "onScan(S.products[0].sku)"); assert.equal(ev(w, 'S.cart.lines.length'), 0, 'a scanned barcode never starts a sale');
  // a narrow screen at /backoffice is the phone layout too, without the side menu
  const n = await open({ role: 'owner' }, true, null, 'https://trivedipos.com/backoffice/'); assert.ok(/bo-phone/.test(cls(n)) && !/bo-wide/.test(cls(n)));
});


await t('"Use the full layout" turns the phone layout off and it stays off after a reload', async () => {
  const w = await open({ role: 'owner' }); ev(w, "A.phMore({v:'full'})"); assert.ok(!/bo-phone/.test(cls(w))); assert.equal(w.localStorage.getItem('bo_layout'), 'full'); assert.equal(ev(w, 'PH()'), false);
});
await t('every phone style rule starts with body.bo-phone (so nothing can reach the register)', () => {
  const html = fs.readFileSync(path.join(repo, 'source/app/index.html'), 'utf8'), i = html.indexOf('/* ---- Phone back office (web only)'), j = html.indexOf('</style>', i); assert.ok(i > 0 && j > i);
  const css = html.slice(i, j).replace(/\/\*[\s\S]*?\*\//g, ''); let depth = 0, sel = '', bad = [];
  for (const ch of css) { if (ch === '{') { if (depth === 0 && !sel.trim().split(',').every(s => s.trim().startsWith('body.bo-phone'))) bad.push(sel.trim().slice(0, 80)); depth++; sel = ''; } else if (ch === '}') { depth--; sel = ''; } else if (depth === 0) sel += ch; }
  assert.deepEqual(bad, [], 'rules not scoped: ' + bad.join(' | '));
});
{
  const w = await open({ role: 'owner' });
  await t('Today maths: totals, average, cash and card, other tenders, refunds, vs last week', () => {
    const k = ev(w, `JSON.stringify(phKpis({total:1200,n:40,tend:{Cash:300,Credit:500,Debit:100,EBT:50},refN:2,refunds:-30},{total:1000,n:35}))`), x = JSON.parse(k);
    assert.deepEqual([x.total, x.n, x.avg, x.cash, x.card, x.other, x.refN, x.refAmt, x.delta, x.pct], [1200, 40, 30, 300, 600, 50, 2, 30, 200, 20]);
    const e = JSON.parse(ev(w, 'JSON.stringify(phKpis({total:0,n:0,tend:{}},{total:0,n:0}))')); assert.deepEqual([e.avg, e.pct, e.weekTotal], [0, null, 0]);
  });
  await t('the Today numbers on screen match the pretend store', async () => {
    const R = JSON.parse(ev(w, 'JSON.stringify(S.ph.T.R)')); const txt = w.document.querySelector('.ph').textContent;
    assert.ok(txt.includes('$' + R.total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), 'sales so far shown'); assert.ok(R.n > 10);
  });
  await t('Sales: the list, a period, the search, and a sale opens to its items', async () => {
    ev(w, "A.go({v:'phsales'})"); await wait(300); assert.ok(w.document.querySelectorAll('.phsale').length > 5); ev(w, "A.phSR({v:'yesterday'})"); await wait(300); assert.match(w.document.querySelector('.phsum').textContent, /transactions/);
    ev(w, "document.querySelector('.phsale').click()"); assert.ok(w.document.querySelector('.phdet'));
  });
  await t('Items: search, low-stock list, and a price and stock change is saved and logged', async () => {
    ev(w, "A.go({v:'items'})"); const low = ev(w, 'phLow().length'); assert.ok(low >= 3); ev(w, "A.phIF({v:'low'})"); assert.equal(w.document.querySelectorAll('.phsale').length, low);
    const sku = ev(w, 'phLow()[0].sku'); ev(w, `A.phItem({v:'${sku}'})`); w.document.querySelector('#phPrice').value = '13.49'; w.document.querySelector('#phStock').value = '24'; ev(w, `A.phItemSave({v:'${sku}'})`);
    const p = ev(w, `JSON.stringify(findSku('${sku}'))`), q = JSON.parse(p); assert.equal(q.price, 13.49); assert.equal(q.stock, 24); const lg = JSON.parse(ev(w, 'JSON.stringify(S.invlog.at(-1))')); assert.equal(lg.change, 24); assert.equal(lg.after, 24); assert.match(lg.reason, /phone/);
    assert.ok(ev(w, 'phLow().length') === low - 1, 'no longer low'); assert.equal(JSON.parse(ev(w, 'JSON.stringify(__FAKE_STATE.puts.at(-1)[1])')).price, 13.49, 'saved to the store data like the wide screen does');
  });
  await t('Reports: summary, best sellers, categories, cashiers and payments each show something', async () => {
    ev(w, "A.go({v:'reports'})"); await wait(300);
    for (const k of ['summary', 'best', 'cats', 'cash', 'pay']) { ev(w, `A.phRT({v:'${k}'})`); await wait(250); assert.ok(w.document.querySelector('.ph').textContent.length > 120, k); }
    ev(w, "A.phRT({v:'cash'})"); await wait(300); assert.match(w.document.querySelector('.ph').textContent, /Sam|Dana|Priya/);
  });
  await t('Members: the owner reaches it from More; it opens the members list', async () => {
    ev(w, "A.go({v:'home'})"); assert.match(w.document.querySelector('.ph').textContent, /Members/); ev(w, "A.phMore({v:'members'})"); await wait(300); assert.match(w.document.body.textContent, /who can open Sample Smoke Shop/);
  });
  await t('Notifications: choices load, and a change is sent to the server', async () => {
    const calls = []; const f = w.fetch; w.fetch = (u, i) => { calls.push([String(u), i && i.body]); return f(u, i); };
    ev(w, "A.go({v:'phnotif'})"); await wait(300); assert.match(w.document.querySelector('.ph').textContent, /End-of-day summary/);
    const box = w.document.querySelector('[data-pf="low"]'); box.checked = false; box.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(100);
    const c = calls.find(x => x[0].includes('/api/pos/push/prefs') && x[1]); assert.ok(c); assert.equal(JSON.parse(c[1]).prefs.low, false);
  });
}
await t('roles: a cashier sees Today (counts only), Sales and More; no Items, no Reports, no money', async () => {
  const w = await open({ role: 'cashier' }); assert.deepEqual(tabs(w), ['Today', 'Sales', 'More']); const txt = w.document.querySelector('.ph').textContent; assert.match(txt, /Sales so far/); assert.ok(!/\$\d/.test(txt), 'no money for a cashier: ' + txt);
  ev(w, "A.go({v:'reports'})"); assert.notEqual(ev(w, 'S.screen'), 'reports'); ev(w, "A.go({v:'home'})"); assert.ok(!/Members/.test(w.document.querySelector('.ph').textContent));
});
await t('roles: "Reports only" sees Today, Sales, Items (look only) and Reports; it cannot change an item', async () => {
  const w = await open({ role: 'reports' }); assert.deepEqual(tabs(w), ['Today', 'Sales', 'Items', 'Reports', 'More']);
  const sku = ev(w, 'S.products[0].sku'), price = ev(w, 'S.products[0].price'); ev(w, `A.go({v:'items'});A.phItem({v:'${sku}'})`); assert.equal(w.document.querySelector('#phPrice').disabled, true); assert.equal(w.document.querySelector('[data-a="phItemSave"]'), null);
  w.document.querySelector('#phPrice').disabled = false; w.document.querySelector('#phPrice').value = '1'; ev(w, `A.phItemSave({v:'${sku}'})`); assert.equal(ev(w, 'S.products[0].price'), price, 'the server-side rule is also checked in the code, not only by the disabled box');
});
await t('roles: a manager changes items and sees reports but has no Members or Settings', async () => {
  const w = await open({ role: 'manager' }); ev(w, "A.go({v:'home'})"); const txt = w.document.querySelector('.ph').textContent; assert.ok(!/Members/.test(txt) && !/Settings/.test(txt)); assert.match(txt, /Transactions/);
  assert.equal(ev(w, "can('items_edit')"), true);
});
await t('Ask Store POS on the phone: in the bottom bar and under More, and it opens the panel; Back closes it', async () => {
  for (const role of ['owner', 'manager', 'reports', 'cashier']) {
    const w = await open({ role }), btn = w.document.querySelector('footer.phnav [data-askpos-open]');
    assert.ok(btn, role + ': the Ask button shows'); assert.match(btn.textContent, /Ask/); assert.equal(w.document.querySelector('#askpos'), null);
    btn.click(); assert.ok(w.document.querySelector('#askpos'), role + ': the panel opens'); assert.match(w.document.querySelector('#askpos').textContent, /Ask Store POS/);
    assert.equal(ev(w, 'window.posAndroidBack()'), true); assert.equal(w.document.querySelector('#askpos'), null, 'Back closes it');
    ev(w, "A.go({v:'home'})"); const tile = w.document.querySelector('.ph [data-v="ask"]'); assert.ok(tile, role + ': entry under More'); tile.click(); assert.ok(w.document.querySelector('#askpos'));
  }
});
await t('Ask Store POS: nobody signed in or no permission means no button; the wide screen has no phone button', async () => {
  const w = await open({ role: 'cashier' }); ev(w, "S.user={...S.user,role:'none',acctRole:null,perms:{}};render()"); assert.equal(w.document.querySelector('[data-askpos-open]'), null);
  const wide = await open({ role: 'owner' }, false); assert.equal(wide.document.querySelector('.phask'), null); assert.equal(wide.document.querySelectorAll('[data-askpos-open]').length <= 1, true);
});
await t('More has "Delete my account" and "Privacy policy"', async () => {
  const w = await open({ role: 'cashier' }); ev(w, "A.go({v:'home'})"); assert.match(w.document.querySelector('.ph [data-v="privacy"]').textContent, /Privacy policy/); assert.match(w.document.querySelector('.ph [data-v="delacct"]').textContent, /Delete my account/);
  assert.match(fs.readFileSync(path.join(repo, 'source/app/index.html'), 'utf8'), /d\.v==='delacct'\)\{location\.href='\/delete-account'/);
});
console.log('phone layout tests: ' + n + ' groups ALL PASSED'); process.exit(0);
