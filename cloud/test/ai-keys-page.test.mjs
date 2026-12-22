// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/ai-keys-page.test.mjs
// The "Restaurant Desk AI keys" box on My account (cloud/site/rdkeys.js), run in a pretend browser against the real server. Made-up people only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
const { JSDOM } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
globalThis.window = globalThis;
await import('../../ledger/app/vault.js');
const V = globalThis.LDVault, PW = 'correct horse battery';
let h, L;
async function makeUser(name, extra) { const nv = await V.newVault(PW), u = { username: name, name, created: new Date().toISOString(), vault: nv.vault, ...extra }; L.setPw(u, await V.authFor(name, PW)); L.setRec(u, await V.recAuthFor(name, nv.recovery)); L.saveUser(u); }
async function cookieOf(u) { const r = await fetch(h.url + '/api/login', { method: 'POST', headers: { 'x-ld': '1', 'content-type': 'application/json', 'cf-connecting-ip': '10.3.3.' + (u.length % 200) }, body: JSON.stringify({ username: u, auth: await V.authFor(u, PW) }) }); assert.equal(r.status, 200); return r.headers.getSetCookie()[0].split(';')[0]; }
const wait = (ms = 120) => new Promise(r => setTimeout(r, ms));
async function page(cookie) {   // the account page with only this box; its calls go to the real server as the signed-in person
  const dom = new JSDOM('<div id="rdKeys"></div>', { url: 'https://trivedipos.com/account', runScripts: 'outside-only' }), w = dom.window;
  w.calls = []; w.confirm = () => true; w.copied = '';
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: t => { w.copied = t; return Promise.resolve(); } } });
  w.fetch = (u, o) => { w.calls.push(o.method + ' ' + u); assert.equal(o.headers['x-ld'], '1'); return fetch(h.url + u, { method: o.method, headers: { ...o.headers, cookie }, body: o.body }); };
  w.eval(fs.readFileSync(new URL('../site/rdkeys.js', import.meta.url), 'utf8'));
  await wait();
  return w;
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  await makeUser('owner1', { admin: true }); await makeUser('chef@example.com', { apps: { ai: true } }); await makeUser('noai@example.com', { apps: { ai: false } });
});
after(() => h.close());

test('the page has the box and its script', () => {
  const html = fs.readFileSync(new URL('../site/account.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="rdKeys"><\/div>/); assert.match(html, /<script src="\/rdkeys\.js\?v=[0-9a-z]+"><\/script>/);
});

test('a login without TrivediAI sees no box; signed out: no box', async () => {
  assert.equal((await page(await cookieOf('noai@example.com'))).document.getElementById('rdKeys').innerHTML, '');
  assert.equal((await page('')).document.getElementById('rdKeys').innerHTML, '');
});

test('make a key (shown once, with Copy), see it in the list, switch it off and on, delete it', async () => {
  const cookie = await cookieOf('chef@example.com');
  let w = await page(cookie), d = w.document;
  assert.match(d.querySelector('h2').textContent, /Restaurant Desk AI keys/);
  assert.match(d.getElementById('rdKeys').textContent, /shown only once/);
  d.getElementById('rkNew').click(); await wait();
  assert.match(d.querySelector('.err').textContent, /Type a name/);                       // no name: plain words, no call
  assert.ok(!w.calls.some(c => /keys\/new/.test(c)));
  d.getElementById('rkName').value = 'Main Street <b>Grill</b>'; d.getElementById('rkNew').click(); await wait(300);
  const shown = d.getElementById('rkFresh').textContent;
  assert.match(shown, /^rdk_[A-Za-z0-9_-]{43}$/);
  assert.match(d.querySelector('.ok').textContent, /will not be shown again/);
  d.getElementById('rkCopy').click(); await wait(); assert.equal(w.copied, shown); assert.equal(d.getElementById('rkCopy').textContent, 'Copied');
  assert.equal(d.querySelectorAll('tbody tr').length, 1);
  assert.match(d.querySelector('tbody tr').textContent, /Main Street b Grill \/b.*never.*On/);
  assert.equal(d.querySelector('tbody b'), null, 'a name is shown as text, never as page code');
  // opening the page again: the key is listed but can never be read again
  w = await page(cookie); d = w.document;
  assert.equal(d.getElementById('rkFresh'), null); assert.ok(!d.getElementById('rdKeys').innerHTML.includes('rdk_'));
  assert.equal(d.querySelectorAll('tbody tr').length, 1);
  d.querySelector('[data-sw]').click(); await wait(300);
  assert.match(d.querySelector('tbody tr').textContent, /Off/); assert.equal(d.querySelector('[data-sw]').textContent, 'Switch on');
  assert.equal(L.rows('SELECT off FROM tai_rdkey')[0].off, 1);
  d.querySelector('[data-sw]').click(); await wait(300); assert.equal(L.rows('SELECT off FROM tai_rdkey')[0].off, 0);
  // the site owner sees it under "Keys made by other people" with the login, and can switch it off
  const ow = await page(await cookieOf('owner1')), od = ow.document;
  assert.match(od.getElementById('rdKeys').textContent, /Keys made by other people/);
  assert.match(od.querySelector('tbody tr').textContent, /chef@example\.com.*Main Street b Grill/);
  od.querySelector('[data-sw]').click(); await wait(300); assert.equal(L.rows('SELECT off FROM tai_rdkey')[0].off, 1);
  // delete
  w = await page(cookie); d = w.document;
  d.querySelector('[data-del]').click(); await wait(300);
  assert.equal(L.rows('SELECT COUNT(*) n FROM tai_rdkey')[0].n, 0); assert.equal(d.querySelectorAll('tbody tr').length, 0);
});

test('Restaurant POS is its own tab: shown only to people with something on it, and it hides the rest of My account', async () => {
  const html = fs.readFileSync(new URL('../site/account.html', import.meta.url), 'utf8'), src = fs.readFileSync(new URL('../site/rdkeys.js', import.meta.url), 'utf8');
  assert.match(html, /<div id="acctTabs"><\/div>/);
  const open = async (cookie, hash = '') => {
    const dom = new JSDOM('<div id="acctTabs"></div><div id="ownerLinks"></div><div id="people"></div><div id="posCodes"></div><div id="app">mine</div><div id="rdKeys"></div>', { url: 'https://trivedipos.com/account' + hash, runScripts: 'outside-only' }), w = dom.window;
    w.fetch = (u, o) => fetch(h.url + u, { method: o.method, headers: { ...o.headers, cookie }, body: o.body });
    w.eval(src); await wait(); return w.document;
  };
  let d = await open(await cookieOf('noai@example.com'));
  assert.equal(d.getElementById('acctTabs').innerHTML, ''); assert.equal(d.getElementById('app').hidden, false);
  d = await open(await cookieOf('chef@example.com'));
  const names = [...d.querySelectorAll('[role=tab]')].map(b => b.textContent);
  assert.deepEqual(names, ['My account', 'Restaurant POS']);
  assert.equal(d.getElementById('app').hidden, false); assert.equal(d.getElementById('rdKeys').hidden, true);
  d.querySelector('[data-tab=r]').click();
  assert.equal(d.getElementById('app').hidden, true); assert.equal(d.getElementById('rdKeys').hidden, false);
  assert.equal(d.querySelector('[data-tab=r]').getAttribute('aria-selected'), 'true');
  assert.match(d.getElementById('rdKeys').textContent, /different product from Store POS/);
  d.querySelector('[data-tab=a]').click();
  assert.equal(d.getElementById('app').hidden, false); assert.equal(d.getElementById('rdKeys').hidden, true);
  d = await open(await cookieOf('chef@example.com'), '#restaurant');
  assert.equal(d.getElementById('rdKeys').hidden, false); assert.equal(d.getElementById('people').hidden, true);
});
