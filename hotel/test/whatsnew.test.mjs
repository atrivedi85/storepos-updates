// Hotel Desk: the "What's new" box and the bell entry in a pretend browser (jsdom). hotel/app/whatsnew.js + the bell in notify.js. Made-up data.
// Runs by itself:  NODE_PATH=/opt/npm-tools/node_modules node --no-warnings hotel/test/whatsnew.test.mjs "$PWD"
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const repo = process.argv[2] || process.cwd(); const require = createRequire('/opt/npm-tools/node_modules/'); const { JSDOM } = require('jsdom');
const mk = (url = 'https://trivedipos.com/hotel/') => {
  const dom = new JSDOM('<!doctype html><body><div id="app"><header><span id="hr"></span></header></div><div id="modal"></div></body>', { runScripts: 'dangerously', url }); const w = dom.window; w.__noWnTimer = true;
  w.eval(`var S = { me: { email: 'desk@example.com', name: 'Dee Desk', role: 'desk' }, notify: { bookings: 1, changes: 0, alerts: 0 }, config: { name: 'Demo Inn' } }, M = null, view = {};
    var esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); var $ = q => document.querySelector(q); var run = async f => f(); var boss = () => false; var B = () => '2026-12-20';
    var api = async () => ({ items: [], counts: {} }); var kiOn = () => false;`);
  for (const f of ['notify.js', 'whatsnew.js']) { const s = w.document.createElement('script'); s.textContent = fs.readFileSync(path.join(repo, 'hotel/app', f), 'utf8'); w.document.body.appendChild(s); }
  w.document.getElementById('hr').innerHTML = w.eval('nfBell()'); return w;
};
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const pop = w => w.document.getElementById('wnPop'); const wait = ms => new Promise(r => setTimeout(r, ms));

await t('the list is newest first, every entry has a date, a tag, a title and 2 to 5 plain lines', () => {
  const w = mk(); const L = w.eval('WN_LIST'); assert.ok(L.length >= 5);
  for (let i = 0; i < L.length; i++) { const e = L[i]; assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(e.id.startsWith(e.date.replace(/-/g, '')), 'id starts with the date'); assert.ok(e.tag && e.title); assert.ok(e.lines.length >= 2 && e.lines.length <= 5, e.id + ' has ' + e.lines.length + ' lines'); if (i) assert.ok(L[i - 1].id > e.id, 'newest first'); }
});
await t('a refresh with an unseen entry shows the box once, then never again for that entry', () => {
  const w = mk(); assert.equal(pop(w), null); assert.equal(w.eval('wnCheck()'), true); assert.ok(pop(w)); assert.match(pop(w).textContent, /What's new in Hotel Desk/); assert.ok(pop(w).querySelector('[data-wn=got]'));
  w.eval('wnCheck()'); assert.equal(w.document.querySelectorAll('#wnPop').length, 1, 'not drawn twice');
  pop(w).querySelector('[data-wn=got]').click(); assert.equal(pop(w), null, 'Got it closes it');
  assert.equal(w.eval('wnCheck()'), false); assert.equal(pop(w), null);
  // "refresh": a new page that keeps the same browser storage
  const saved = w.localStorage.getItem('hd_wn_pop_desk@example.com'); assert.equal(saved, w.eval('wnNewest()'));
  const w2 = mk(); w2.localStorage.setItem('hd_wn_pop_desk@example.com', saved); w2.localStorage.setItem('hd_wn_seen_desk@example.com', saved); assert.equal(w2.eval('wnCheck()'), false); assert.equal(pop(w2), null, 'not shown again after a refresh');
  // a newer entry brings it back
  w2.eval("WN_LIST.unshift({ id: '29991231a', date: '2999-12-31', tag: 'Test', title: 'Newer thing', lines: ['One.', 'Two.'] })"); assert.equal(w2.eval('wnCheck()'), true); assert.match(pop(w2).textContent, /Newer thing/);
});
await t('the box does not block the work: closing with X or Escape works, and a person with a window open is not interrupted', () => {
  let w = mk(); w.eval('wnCheck()'); pop(w).querySelector('[data-wn=close]').click(); assert.equal(pop(w), null);
  w = mk(); w.eval('wnCheck()'); w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' })); assert.equal(pop(w), null);
  w = mk(); w.document.getElementById('modal').innerHTML = '<div class="mback">Reservation</div>'; assert.equal(w.eval('wnCheck()'), false); assert.equal(pop(w), null); w.document.getElementById('modal').innerHTML = ''; assert.equal(w.eval('wnCheck()'), true);
  assert.equal(getComputedStyle0(w), 'fixed');
});
await t('the box never comes up over Ask / Help, while someone types or away from Home; one already up steps aside and comes back', () => {
  let w = mk(); const add = h => w.document.body.insertAdjacentHTML('beforeend', h), gone = id => w.document.getElementById(id).remove();
  add('<div id="asBox"></div>'); assert.equal(w.eval('wnCheck()'), false); gone('asBox');
  add('<input id="typing">'); w.document.getElementById('typing').focus(); assert.equal(w.eval('wnCheck()'), false); gone('typing');
  w.eval("view.name = 'reports'"); assert.equal(w.eval('wnCheck()'), false); assert.equal(w.localStorage.getItem('hd_wn_pop_desk@example.com'), null, 'not used up');
  w.eval("view.name = 'home'"); assert.equal(w.eval('wnCheck()'), true);
  w.document.getElementById('modal').innerHTML = '<div id="asBox">Ask</div>'; w.eval('wnCheck()'); assert.equal(pop(w).hidden, true, 'out of the way');
  w.document.getElementById('modal').innerHTML = ''; w.eval('wnCheck()'); assert.equal(pop(w).hidden, false, 'back on Home');
});
function getComputedStyle0(w) { return w.getComputedStyle(pop(w)).position; }
await t('the bell has a dot while there is something unseen, and the bell menu lists the updates', async () => {
  const w = mk(); assert.ok(w.document.querySelector('.nfbell .wndot'), 'dot on the bell');
  w.eval("NF.tabs = ['bookings']; NF.tab = 'bookings'; NF.cache = { bookings: { items: [] } }; $('#modal').innerHTML = nfPanelHtml();");
  const b = w.document.querySelector('#nfwin [data-wn=open]'); assert.ok(b, 'a What\'s new button in the bell menu'); b.click();
  const all = w.document.getElementById('wnAll'); assert.ok(all); const items = all.querySelectorAll('.wnitem'); assert.equal(items.length, w.eval('WN_LIST.length')); assert.match(all.textContent, /Phone messages/); assert.match(all.textContent, /early check-in fee/);
  assert.equal(w.document.querySelector('.nfbell .wndot'), null, 'dot gone after looking'); assert.equal(w.eval('wnUnseen()'), false);
  w.document.querySelector('[data-wn=all]'); w.eval('wnCheck()'); assert.equal(pop(w), null, 'having read the list, no box is needed');
});
await t('the "See all updates" button in the box opens the same full list', () => {
  const w = mk(); w.eval('wnCheck()'); pop(w).querySelector('[data-wn=all]').click(); assert.equal(pop(w), null); assert.ok(w.document.getElementById('wnAll'));
});
await t('no box on the kiosk (the page is in kiosk mode, or the kiosk is running)', () => {
  let w = mk(); w.document.body.classList.add('kiosk'); assert.equal(w.eval('wnCheck()'), false); assert.equal(pop(w), null); assert.equal(w.localStorage.getItem('hd_wn_pop_desk@example.com'), null, 'nothing is marked as shown');
  w = mk(); w.eval('kiOn = () => true'); assert.equal(w.eval('wnCheck()'), false); assert.equal(pop(w), null);
  w = mk(); w.eval('wnCheck()'); assert.ok(pop(w)); w.document.body.classList.add('kiosk'); w.eval('WN.shown = ""; wnCheck()'); // an open box is taken away when the kiosk starts
  assert.equal(pop(w), null);
});
await t('housekeeping only gets a one-line strip, no box; the kiosk and the master list get nothing', () => {
  let w = mk(); w.eval("S.me.role = 'hk'"); assert.equal(w.eval('wnCheck()'), true); assert.equal(pop(w), null, 'no box'); const bar = w.document.getElementById('wnBar'); assert.ok(bar); assert.ok(bar.textContent.length < 120); assert.equal(w.document.querySelectorAll('#wnBar li').length, 0);
  w = mk(); w.eval("S.me.role = 'hk'; wnCheck()"); w.document.querySelector('#wnBar [data-wn=close]').click(); assert.equal(w.document.getElementById('wnBar'), null); assert.equal(w.eval('wnCheck()'), false);
  w = mk(); w.eval("M = []"); assert.equal(w.eval('wnCheck()'), false);
});
await t('each person has their own memory, and a browser that cannot keep anything does not break the page', () => {
  const w = mk(); w.eval('wnCheck()'); pop(w).querySelector('[data-wn=got]').click(); w.eval("S.me = { email: 'other@example.com', name: 'Otto', role: 'desk' }; WN.shown = ''"); assert.equal(w.eval('wnCheck()'), true, 'another person still gets it');
  const w3 = mk(); w3.eval("Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } })"); assert.doesNotThrow(() => w3.eval('wnCheck()')); assert.equal(w3.eval('wnUnseen()'), true);
});
console.log('whatsnew tests: ' + n + ' groups ALL PASSED'); export const count = n;
