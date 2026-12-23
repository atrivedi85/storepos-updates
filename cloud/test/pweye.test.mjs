// The show / hide password button (cloud/site/pweye.js), the one shared by every Trivedi page. jsdom has no layout, so
// box sizes are pretended here; where the button sits is checked in a real browser by ledger/test/pweye-e2e.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { JSDOM } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const code = fs.readFileSync(path.join(root, 'cloud/site/pweye.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function page(html, before) {
  const dom = new JSDOM('<!doctype html><body>' + html, { url: 'https://trivedipos.com/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w.HTMLElement.prototype, 'offsetWidth', { get() { return 200; } });
  Object.defineProperty(w.HTMLElement.prototype, 'offsetHeight', { get() { return 44; } });
  if (before) before(w);
  w.eval(code);
  const $ = s => w.document.querySelector(s), eyes = () => [...w.document.querySelectorAll('.pw-eye')];
  return { w, $, eyes, close: () => { w.requestAnimationFrame = () => 0; w.setTimeout = () => 0; w.close(); } };
}
const ready = () => sleep(80);

test('eye button: every password box gets one, shows and hides, and is named for screen readers', async () => {
  const p = page('<form><input id="a" type="password" autocomplete="current-password" value="secret 1"><input id="b" type="password" value="secret 2"><input id="t" type="text"><input id="n" type="password" data-no-eye></form>');
  await ready();
  assert.equal(p.eyes().length, 2);
  const [eye] = p.eyes(), a = p.$('#a');
  assert.equal(a.nextElementSibling, eye, 'right after its box, so Tab goes there next');
  assert.equal(eye.type, 'button'); assert.equal(eye.tabIndex, 0);
  assert.equal(eye.getAttribute('aria-label'), 'Show password'); assert.equal(eye.getAttribute('aria-pressed'), 'false');
  eye.click();
  assert.equal(a.type, 'text'); assert.equal(a.value, 'secret 1'); assert.equal(eye.getAttribute('aria-label'), 'Hide password'); assert.equal(eye.getAttribute('aria-pressed'), 'true');
  assert.equal(p.$('#b').type, 'password', 'only its own box');
  eye.click();
  assert.equal(a.type, 'password'); assert.equal(a.getAttribute('autocomplete'), 'current-password'); assert.equal(eye.getAttribute('aria-label'), 'Show password');
  p.close();
});

test('eye button: back to dots when the form is sent, the tab is hidden, and after 30 seconds', async () => {
  let hidden = false; const timers = [];
  const p = page('<form id="f"><input id="a" type="password"></form>', w => {
    Object.defineProperty(w.document, 'hidden', { get: () => hidden });
    const real = w.setTimeout.bind(w); w.setTimeout = (fn, ms) => { if (ms === 30000) { timers.push(fn); return 0; } return real(fn, ms); };
  });
  await ready();
  const a = p.$('#a'), eye = p.eyes()[0];
  let seen = ''; p.$('#f').onsubmit = e => { e.preventDefault(); seen = a.type; };
  eye.click(); p.$('#f').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(seen, 'password', 'already dots when the page reads the form'); assert.equal(a.type, 'password');
  eye.click(); hidden = true; p.w.document.dispatchEvent(new p.w.Event('visibilitychange')); assert.equal(a.type, 'password'); hidden = false;
  eye.click(); assert.equal(a.type, 'text'); timers.at(-1)(); assert.equal(a.type, 'password');
  p.close();
});

test('eye button: a box that is not in a form goes back to dots on Enter or on another button', async () => {
  const p = page('<div><input id="a" type="password"><button id="save">Save</button></div>');
  await ready();
  const a = p.$('#a'), eye = p.eyes()[0]; let seen = '';
  p.$('#save').onclick = () => { seen = a.type; };
  eye.click(); p.$('#save').click(); assert.equal(seen, 'password');
  eye.click(); a.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); assert.equal(a.type, 'password');
  p.close();
});

test('eye button: boxes made later, boxes whose type is set from JavaScript, and boxes that go away', async () => {
  const p = page('<div id="m"></div>');
  await ready(); assert.equal(p.eyes().length, 0);
  p.$('#m').innerHTML = '<input id="a" type="password"><input id="b" type="text">';
  await ready(); assert.equal(p.eyes().length, 1);
  p.$('#b').type = 'password'; await ready(); assert.equal(p.eyes().length, 2);
  p.eyes()[0].click(); await ready(); assert.equal(p.eyes().length, 2, 'a shown box keeps its button'); assert.equal(p.$('#a').type, 'text');
  const html = p.$('#m').innerHTML; p.$('#m').innerHTML = ''; await ready(); assert.equal(p.eyes().length, 0);
  p.$('#m').innerHTML = html.replace('type="text"', 'type="password"'); await ready(); assert.equal(p.eyes().length, 2, 'copied HTML gets one button per box, not two');
  p.close();
});

test('eye button: inside a label the box keeps its own name; watchers see no new parts on a click', async () => {
  const p = page('<label>Password<input id="a" type="password"></label>');
  await ready();
  assert.equal(p.$('#a').getAttribute('aria-label'), 'Password');
  const seen = []; new p.w.MutationObserver(ms => seen.push(...ms)).observe(p.w.document.body, { childList: true, subtree: true });
  p.eyes()[0].click(); p.eyes()[0].click(); await ready(); assert.equal(seen.length, 0);
  p.close();
});

test('eye button: a page that changes autocomplete while the box is shown gets the old value back', async () => {
  const p = page('<input id="a" type="password" autocomplete="new-password">');
  await ready();
  p.eyes()[0].click(); p.$('#a').setAttribute('autocomplete', 'other'); p.eyes()[0].click();
  assert.equal(p.$('#a').getAttribute('autocomplete'), 'new-password');
  p.close();
});

test('eye button: follows a page that shows or hides the box itself, and Enter on the eye stays with the eye', async () => {
  const p = page('<div id="d"><input id="a" type="password"></div>');
  await ready();
  const a = p.$('#a'), eye = p.eyes()[0];
  a.type = 'text'; await ready(); assert.equal(eye.getAttribute('aria-label'), 'Hide password');
  eye.click(); assert.equal(a.type, 'password'); assert.equal(eye.getAttribute('aria-label'), 'Show password');
  eye.click(); a.type = 'password'; await ready(); assert.equal(eye.getAttribute('aria-pressed'), 'false');
  let main = 0; p.w.document.addEventListener('keydown', () => main++);
  eye.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); assert.equal(main, 0);
  p.close();
});

test('eye button: loaded once even if a page includes it twice', async () => {
  const p = page('<input type="password">'); p.w.eval(code); await ready(); assert.equal(p.eyes().length, 1); p.close();
});

test('eye button: every website page that can show a password box includes it', () => {
  for (const f of ['cloud/site/account.html', 'cloud/site/delete-account.html', 'cloud/site/ai/index.html', 'ledger/app/index.html', 'ledger/app/login.html', 'hotel/app/index.html'])
    assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /<script src="\/pweye\.js\?v=[0-9a-z]+" defer><\/script>/, f);
});
