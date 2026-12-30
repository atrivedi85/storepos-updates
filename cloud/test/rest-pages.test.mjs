// Run:  node --test cloud/test/rest-pages.test.mjs
// Restaurant Desk accounts on the website: My account tab (restplaces.js), the owner's box (restadmin.js), /restaurant/link, /restaurant/download,
// /restaurant/terms, sign-up with ?app=restaurant, and the box in People and logins. In a pretend browser against rest-fake.mjs. Made-up people only.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { restFake } from './rest-fake.mjs';
const { JSDOM } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const wait = (ms = 40) => new Promise(r => setTimeout(r, ms));
const windows = []; afterEach(() => { for (const w of windows.splice(0)) w.close(); });   // stops their timers
const BODY = html => /<main[\s\S]*<\/main>/.exec(html)[0];
async function open(F, user, url, page, scripts, extra) {   // the real page text, its scripts run in order, its calls answered by the stand-in
  const dom = new JSDOM(BODY(read(page)), { url: 'https://trivedipos.com' + url, runScripts: 'outside-only' }), w = dom.window; windows.push(w);
  w.asked = []; w.confirm = m => { w.asked.push(m); return w.yes !== false; };
  w.fetch = async (u, o = {}) => { assert.equal(o.headers['x-ld'], '1'); const r = (extra && extra(o.method, u, o.body && JSON.parse(o.body))) || F.call(user, o.method, u, o.body && JSON.parse(o.body)); return { ok: r.status < 400, status: r.status, json: async () => JSON.parse(JSON.stringify(r.data)) }; };
  for (const s of scripts) w.eval(read('cloud/site/' + s));
  await wait(); return w;
}
const $ = (w, s) => w.document.querySelector(s), text = w => w.document.querySelector('main').textContent.replace(/\s+/g, ' ');
const press = async (w, s) => { const b = $(w, s); assert.ok(b, 'button ' + s); b.click(); await wait(); };
const submit = async (w, s) => { $(w, s).dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await wait(); };
const ACC = ['rdkeys.js', 'restcommon.js', 'restadmin.js', 'restplaces.js'], LINK = ['restcommon.js', 'restaurant/link.js'], DL = ['restcommon.js', 'restaurant/download.js'];
const account = (F, u, hash = '#restaurant') => open(F, u, '/account' + hash, 'cloud/site/account.html', ACC);
const link = (F, u, c = '') => open(F, u, '/restaurant/link' + c, 'cloud/site/restaurant/link.html', LINK);

test('the pages: only own scripts, no scripts written in the page, fresh file versions, no sideways-scroll traps', () => {
  for (const f of ['account.html', 'restaurant/link.html', 'restaurant/download.html', 'restaurant/terms.html']) {
    const h = read('cloud/site/' + f); assert.match(h, /script-src 'self';/); assert.ok(!/<script(?![^>]*\bsrc=)/.test(h), f); assert.ok(!/ on[a-z]+="/.test(h), f); assert.match(h, /<body class="acct">/);
  }
  const a = read('cloud/site/account.html'), at = s => a.indexOf(s);
  assert.ok(at('id="restAdmin"') < at('id="restPlaces"') && at('id="restPlaces"') < at('id="rdKeys"'), 'my restaurants stand above the AI keys');
  assert.ok(at('/rdkeys.js') < at('/restcommon.js') && at('/restcommon.js') < at('/restplaces.js'));
});

test('My account: nothing new for a login without Restaurant POS; #restaurant opened on purpose offers "Ask for access"', async () => {
  const F = restFake(); F.user('nora');
  let w = await account(F, 'nora', ''); assert.equal($(w, '#acctTabs').innerHTML, ''); assert.equal($(w, '#restPlaces').innerHTML, ''); assert.equal($(w, '#restAdmin').innerHTML, '');
  w = await account(F, 'nora'); assert.match(text(w), /not turned on for you yet/); await press(w, '#askGo'); assert.match(text(w), /Your request was sent/); assert.equal(F.asks.length, 1);
  assert.equal((await account(F, undefined)).document.getElementById('acctTabs').innerHTML, '', 'signed out: nothing');
});

test('My restaurants: the first is on at once, the next waits, both shown as text; three waiting closes the form', async () => {
  const F = restFake(); F.user('rita', { on: true });
  let w = await account(F, 'rita', ''); assert.equal($(w, '#restPlaces').hidden, true); assert.deepEqual([...w.document.querySelectorAll('[role=tab]')].map(b => b.textContent), ['My account', 'Restaurant POS']);
  await press(w, '[data-tab=r]'); assert.equal($(w, '#restPlaces').hidden, false); assert.equal($(w, '#app').hidden, true);
  await submit(w, '#rpAdd'); assert.match($(w, '.err').textContent, /Type the name/); assert.equal(F.places.length, 0);
  $(w, '#rpName').value = 'Rita <b>Grill</b>'; await submit(w, '#rpAdd');
  assert.equal(F.places[0].status, 'active'); assert.match(text(w), /Rita <b>Grill<\/b> On/); assert.equal($(w, '.rplace h3 b'), null); assert.match(text(w), /No PC connected yet/);
  assert.equal($(w, 'a[href="/restaurant/office/"]').textContent, 'Open the back office'); assert.ok($(w, 'a[href="/restaurant/download"]'));
  assert.equal(w.document.activeElement, $(w, '[data-note]'), 'the message gets the focus');
  assert.match(text(w), /Ask for another restaurant/); $(w, '#rpName').value = 'North'; $(w, '#rpNote').value = 'Opens in May'; await submit(w, '#rpAdd');
  assert.equal(F.places[1].status, 'pending'); assert.equal(F.places[1].note, 'Opens in May'); assert.match(text(w), /North Waiting for approval/);
  F.place('rita', 'x', { status: 'pending' }); F.place('rita', 'y', { status: 'pending' }); w = await account(F, 'rita'); assert.equal($(w, '#rpAdd'), null); assert.match(text(w), /3 restaurants waiting/);
});

test('My restaurants: rename, disconnect the PC (asks first), people: add, wrong e-mail, remove', async () => {
  const F = restFake(); F.user('rita', { on: true }); F.user('max', { name: 'Max M', email: 'max@example.com' }); const p = F.place('rita', 'Grill', { linked: true, devName: 'COUNTER', seen: Date.now() - 3e5, ver: '0.3.0' });
  let w = await account(F, 'rita'); assert.match(text(w), /PC connected: COUNTER · last seen 5 minutes ago · version 0\.3\.0/); assert.equal($(w, '[data-remove]'), null, 'a connected one has no Remove');
  await press(w, '[data-open=name]'); assert.equal(w.document.activeElement.id, 'rn_' + p.id); w.document.activeElement.value = 'Grill South'; await submit(w, '[data-rename]'); assert.equal(p.name, 'Grill South');
  await press(w, '[data-open=people]'); $(w, '#me_' + p.id).value = 'nobody@example.com'; await submit(w, '[data-addmem]'); assert.match($(w, '.err').textContent, /create a Trivedi account first/); assert.equal($(w, '#me_' + p.id).value, 'nobody@example.com', 'what was typed stays');
  $(w, '#me_' + p.id).value = 'max@example.com'; $(w, '#mr_' + p.id).value = 'reports'; await submit(w, '[data-addmem]'); assert.match(text(w), /Max Mmax@example\.comReports only/);
  const m = await account(F, 'max', ''); assert.equal(m.document.querySelectorAll('[role=tab]').length, 2, 'someone who was added sees the tab'); assert.equal($(m, '[data-open]'), null); assert.equal($(m, '#rpAdd'), null); assert.doesNotMatch(text(m), /No PC|PC connected/);
  await press(w, '[data-unmem]'); assert.ok(!F.members.some(x => x.user === 'max'));
  w.yes = false; await press(w, '[data-unlink]'); assert.equal(p.linked, true); assert.match(w.asked.at(-1), /after 3 days/); w.yes = true; await press(w, '[data-unlink]'); assert.equal(p.linked, false);
  await press(w, '[data-remove]'); assert.equal(F.places.length, 0);
});

test('Remove is hidden on an active restaurant that ever had a PC; without that word from the server it shows as before', async () => {
  const F = restFake(); F.user('rita', { on: true }); const p = F.place('rita', 'Grill', { everLinked: true });
  assert.equal($(await account(F, 'rita'), '[data-remove]'), null);
  p.everLinked = false; assert.ok($(await account(F, 'rita'), '[data-remove]')); delete p.everLinked; assert.ok($(await account(F, 'rita'), '[data-remove]'));
});

test('the owner\'s box: requests, approve and deny, turn off and on; a number on the tab; nobody else gets it', async () => {
  const F = restFake(); F.user('boss', { admin: true, on: true, name: 'Boss' }); F.user('rita', { on: true, name: 'Rita R' }); F.user('nora', { name: 'Nora N' });
  F.call('nora', 'POST', '/api/rest/ask'); const a = F.place('rita', 'Grill', { linked: true, seen: Date.now(), ver: '0.3.0' }), b = F.place('rita', 'North <i>', { status: 'pending', note: 'by the <river>' }), c = F.place('rita', 'East', { status: 'pending' });
  const w = await account(F, 'boss'), box = $(w, '#restAdmin'); assert.equal($(w, '[data-tab=r] .pill').textContent, '3');
  assert.match(box.textContent, /Nora N/); assert.match(box.textContent, /"by the <river>"/); assert.equal(box.querySelector('i'), null);
  await press(w, '[data-ask]'); assert.equal(F.users.nora.on, true); assert.match($(w, '#restAdmin .ok').textContent, /turned on for Nora N/);
  await press(w, `[data-id="${b.id}"][data-ok="1"]`); assert.equal(b.status, 'active');
  w.yes = false; await press(w, `[data-id="${c.id}"][data-ok=""]`); assert.equal(c.status, 'pending'); w.yes = true; await press(w, `[data-id="${c.id}"][data-ok=""]`); assert.equal(c.status, 'denied');
  assert.match($(w, '#restAdmin').textContent, /Nobody is waiting/); assert.equal($(w, '[data-tab=r] .pill'), null);
  await press(w, `[data-id="${a.id}"][data-st=off]`); assert.equal(a.status, 'off'); assert.match(w.asked.at(-1), /nothing is deleted/); await press(w, `[data-id="${a.id}"][data-st=active]`); assert.equal(a.status, 'active');
  const before = F.calls.length, r = await account(F, 'rita'); assert.equal($(r, '#restAdmin').innerHTML, ''); assert.ok(!F.calls.slice(before).includes('GET /api/rest/admin'), 'the list is not even asked for');
});

test('connect page: signed out, no access, code typed by hand, first restaurant named, connected', async () => {
  const F = restFake(); F.user('rita', { on: true, name: 'Rita R' }); F.user('nora'); F.code('ABCD-2345', 'COUNTER <1>');
  let w = await link(F, undefined, '?c=ABCD-2345'); assert.equal($(w, '#link a').getAttribute('href'), '/signin?next=' + encodeURIComponent('/restaurant/link?c=ABCD-2345')); assert.match($(w, '#link a.line').getAttribute('href'), /^\/signup\?app=restaurant&next=/);
  w = await link(F, 'nora', '?c=ABCD-2345'); assert.match(text(w), /not turned on for you yet/); assert.match(text(w), /press Connect in Restaurant Desk again/); await press(w, '#askGo'); assert.match(text(w), /request was sent/);
  w = await link(F, 'rita'); assert.equal(w.document.activeElement.id, 'cc'); $(w, '#cc').value = 'abc'; await submit(w, '#cf'); assert.match($(w, '.err').textContent, /8 letters/);
  $(w, '#cc').value = 'abcd 2345'; await submit(w, '#cf'); assert.equal(w.location.search, '?c=ABCD-2345');
  assert.match(text(w), /COUNTER <1>/); assert.match(text(w), /ABCD-2345/); assert.match(text(w), /Only continue if you started this on your own PC/); assert.match(text(w), /Signed in as Rita R/); assert.equal(F.places.length, 0, 'nothing is made before the press');
  await submit(w, '#lf'); assert.match($(w, '.err').textContent, /Type the name/); $(w, '#nm').value = 'Rita Grill'; await submit(w, '#lf'); await wait();
  assert.equal(F.places[0].name, 'Rita Grill'); assert.equal(F.places[0].linked, true); assert.match(text(w), /Rita Grill is connected to COUNTER <1>\. You can go back to Restaurant Desk/); assert.equal(w.location.search, '');
});

test('connect page: pick among several, replacing a PC asks clearly, run-out code, waiting restaurant', async () => {
  const F = restFake(); F.user('rita', { on: true }); F.user('sam', { on: true }); const a = F.place('rita', 'Grill', { linked: true, devName: 'OLD', seen: Date.now() }), b = F.place('rita', 'North'); F.place('rita', 'East', { status: 'pending' }); F.place('sam', 'Sam', { status: 'pending' }); const other = F.place('sam', 'Shared'); F.members.push({ place: other.id, user: 'rita', role: 'manager' });
  F.code('ABCD-2345', 'NEW'); let w = await link(F, 'rita', '?c=abcd2345');
  assert.deepEqual([...w.document.querySelectorAll('.rpick b')].map(x => x.textContent), ['Grill', 'North'], 'only my own active restaurants');
  await submit(w, '#lf'); assert.match($(w, '.err').textContent, /Choose the restaurant/);
  $(w, `input[value="${a.id}"]`).checked = true; await submit(w, '#lf'); assert.match(text(w), /Replace the PC of Grill\?/); assert.match(text(w), /OLD/); assert.equal(a.devName, 'OLD');
  await press(w, '#repNo'); assert.equal($(w, `input[value="${a.id}"]`).checked, true); await submit(w, '#lf'); await press(w, '#repGo'); assert.equal(a.devName, 'NEW'); assert.match(text(w), /Grill is connected/);
  w = await link(F, 'rita', '?c=ABCD-2345'); assert.match(text(w), /does not work any more/); assert.ok($(w, '#cc')); assert.equal(w.location.search, '');
  F.code('WXYZ-2345', 'PC', Date.now() + 60); w = await link(F, 'rita', '?c=WXYZ-2345'); await wait(120); assert.match(text(w), /ran out/);
  F.places.splice(F.places.indexOf(other), 1); F.code('WXYZ-2345', 'PC'); w = await link(F, 'sam', '?c=WXYZ-2345'); assert.match(text(w), /waiting for approval/); assert.equal($(w, '#lf'), null);
  assert.equal(b.linked, false);
});

test('download page: signed out, no access, files with version and size, "coming in a moment" instead of a dead button', async () => {
  const F = restFake(); F.user('rita', { on: true }); F.user('nora'); const go = u => open(F, u, '/restaurant/download', 'cloud/site/restaurant/download.html', DL);
  let w = await go(undefined); assert.match(text(w), /Create an account/); assert.equal($(w, '#steps').hidden, true);
  w = await go('nora'); assert.ok($(w, '#askGo')); assert.equal($(w, '#steps').hidden, true);
  w = await go('rita'); assert.ok($(w, 'a[href="/restaurant/dl/windows"]')); assert.ok($(w, 'a[href="/restaurant/dl/tablet"]')); assert.match(text(w), /Version 0\.3\.0 · 148 MB/); assert.match(text(w), /Version 1\.2 · 1\.2 MB/); assert.equal($(w, '#steps').hidden, false); assert.match(text(w), /Run anyway/);
  F.info = { windows: null, tablet: { version: '1.2' } }; w = await go('rita'); assert.equal($(w, 'a[href="/restaurant/dl/windows"]'), null); assert.ok($(w, 'a[href="/restaurant/dl/tablet"]')); assert.match(text(w), /Coming in a moment/);
  F.info = null; w = await go('rita'); assert.equal($(w, '#dl a.pri'), null);
  const back = async e => text(await open(F, 'rita', '/restaurant/download?err=' + encodeURIComponent(e), 'cloud/site/restaurant/download.html', DL));
  assert.match(await back('The download is being updated. Try again in a few minutes.'), /being updated/); const bad = await back('Call 555 now'); assert.doesNotMatch(bad, /555/); assert.match(bad, /did not start/);
});

test('terms: the plain facts, and the lawyer note only in a comment', () => {
  const h = read('cloud/site/restaurant/terms.html'), shown = h.replace(/<!--[\s\S]*?-->/g, '');
  assert.match(h, /<!-- Test version notes, not reviewed by a lawyer yet/); assert.doesNotMatch(shown, /lawyer/);
  for (const r of [/test version/, /free while we are testing/, /72 hours/, /45 days/, /never part of these totals/, /without any warranty/]) assert.match(shown, r);
});

test('sign-up: ?app=restaurant says Restaurant POS and sends wants; every other sign-up is as before', async () => {
  const run = async address => {
    const els = {}, el = () => ({ hidden: true, value: '', textContent: '', disabled: false, parentElement: { firstChild: {} }, querySelector: () => null, focus() {}, addEventListener() {} }), get = id => els[id] = els[id] || el(), sent = [];
    const u = new URL('https://trivedipos.com' + address), location = { pathname: u.pathname, search: u.search, hash: '' };
    const LDVault = { passwordProblem: () => '', newPasswordProblem: () => '', newVault: async () => ({ vault: {}, recovery: 'R', dek: await crypto.webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']) }), authFor: async () => 'a', recAuthFor: async () => 'r' };
    vm.runInNewContext(read('ledger/app/login.js'), { window: { LDVault, crypto: crypto.webcrypto, CompressionStream: 1 }, document: { getElementById: get, querySelectorAll: () => [] }, location, history: { replaceState() {} }, URLSearchParams, crypto: crypto.webcrypto, btoa, setTimeout, fetch: async (url, o) => { sent.push([url, o && o.body && JSON.parse(o.body)]); return { ok: true, json: async () => ({ sent: true, keyCopy: true }) }; } });
    await wait(10); const page = get('f').innerHTML || ''; get('sName').value = 'Ann Lee'; get('sEmail').value = 'ann@example.com'; get('sPw').value = get('sPw2').value = 'long enough pw';
    if (els.f.onsubmit) await els.f.onsubmit({ preventDefault() {} }); return { page, toApp: get('toApp').textContent, body: (sent.find(x => x[0] === '/api/signup') || [])[1], after: get('f').innerHTML };
  };
  const r = await run('/signup?app=restaurant'); assert.match(r.page, /Restaurant POS/); assert.match(r.page, /the owner approves your account/); assert.equal(r.body.wants, 'rest'); assert.match(r.after, /\/signin\?app=restaurant/);
  const l = await run('/signup?app=restaurant&next=' + encodeURIComponent('/restaurant/link?c=ABCD-2345')); assert.equal(l.body.wants, 'rest'); assert.match(l.after, /next=%2Frestaurant%2Flink%3Fc%3DABCD-2345/);
  const n = await run('/signup'); assert.doesNotMatch(n.page, /Restaurant/); assert.ok(!('wants' in n.body));
  assert.equal((await run('/signin?next=%2Frestaurant%2Fdownload')).toApp, 'to open Restaurant POS');
});

test('People and logins: the Restaurant POS box, and "Wants" without ticking anything', async () => {
  const F = restFake(); F.user('boss', { admin: true, on: true }); const sent = [];
  const users = [{ username: 'ann@example.com', name: 'Ann Lee', email: 'ann@example.com', pending: true, wants: 'rest', apps: {} }, { username: 'bo@example.com', name: 'Bo', pending: true, wants: null, apps: {} }, { username: 'cy', name: 'Cy', apps: { rest: true } }];
  const w = await open(F, 'boss', '/account', 'cloud/site/account.html', ['people.js'], (m, u, b) => { if (u === '/api/admin/users') return { status: 200, data: { users } }; if (u === '/api/bo/me') return { status: 200, data: { places: [] } }; if (u === '/api/bo/members') return { status: 200, data: { members: [] } }; if (m === 'POST') { sent.push([u, b]); return { status: 200, data: {} }; } });
  assert.equal(text(w).match(/Wants: Restaurant POS/g).length, 1);
  const tick = u => $(w, `input[data-app=rest][data-u="${u}"]`); assert.equal(tick('ann@example.com').checked, false); assert.equal(tick('cy').checked, true);
  tick('ann@example.com').click(); $(w, '[data-approve="ann@example.com"]').click(); await wait(); assert.equal(sent[0][0], '/api/admin/approve'); assert.equal(sent[0][1].apps.rest, true);
});
