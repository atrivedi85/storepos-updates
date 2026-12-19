import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
const req = createRequire(import.meta.url);
const { extractPageState } = req('../lib/pagestate.js');
const { SENSITIVE_SOURCE } = req('../lib/safety.js');

const HTML = `<body><h1>Router</h1>
<a href="/config">Settings</a>
<button>Save</button>
<button style="display:none">Hidden button</button>
<div style="display:none"><a href="/x">Inside hidden</a></div>
<label for="u">User name</label><input id="u" name="user" value="admin">
<input type="password" name="pw" value="supersecret123">
<input type="text" name="card number" value="4111111111111111">
<input type="hidden" name="csrf" value="zzz">
<select name="mode"><option>Auto</option><option selected>Manual</option></select>
<div role="switch" aria-checked="true" aria-label="Wi-Fi"></div>
<a>no href, not interactive</a></body>`;
function run() {
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', url: 'https://router.test/' });
  const out = dom.window.eval('(' + extractPageState.toString() + ')(' + JSON.stringify({ noLayout: true, sensitive: SENSITIVE_SOURCE }) + ')');
  return { dom, out };
}
test('numbers visible things and sets data-tai', () => {
  const { dom, out } = run();
  assert.ok(out.elements.includes('[1] link "Settings" href=/config'));
  assert.ok(out.elements.some(e => /^\[2\] button "Save"/.test(e)));
  assert.equal(dom.window.document.querySelector('[data-tai="1"]').textContent, 'Settings');
  assert.equal(dom.window.document.querySelector('[data-tai="2"]').textContent, 'Save');
  assert.ok(out.elements.some(e => /select .*value="Manual"/.test(e)));
  assert.ok(out.elements.some(e => /Wi-Fi.* checked/.test(e)));
});
test('skips hidden things', () => {
  const { out } = run(); const all = out.elements.join('\n');
  assert.ok(!/Hidden button|Inside hidden|csrf|no href/.test(all));
});
test('never shows values of password or card fields', () => {
  const { dom, out } = run(); const all = JSON.stringify(out);
  assert.ok(!all.includes('supersecret123')); assert.ok(!all.includes('4111111111111111'));
  assert.ok(out.elements.some(e => /type=password name=pw/.test(e)));
  assert.equal(dom.window.document.querySelector('input[type=password]').hasAttribute('data-tai-secret'), true);
  assert.ok(out.elements.some(e => /value="admin"/.test(e)), 'normal values are shown');
});
test('caps the list at 300', () => {
  const dom = new JSDOM('<body>' + '<button>b</button>'.repeat(400) + '</body>', { runScripts: 'outside-only' });
  const out = dom.window.eval('(' + extractPageState.toString() + ')({noLayout:true})');
  assert.equal(out.elements.length, 300);
});

test('looks inside shadow roots (Home Assistant): buttons get the words of their custom element, and their text is read', () => {
  const dom = new JSDOM('<body><ha-card id="c"></ha-card><my-btn id="b" label="Create automation"></my-btn></body>', { runScripts: 'outside-only', url: 'https://ha.test/' });
  const w = dom.window, d = w.document;
  const c = d.getElementById('c').attachShadow({ mode: 'open' }); c.innerHTML = '<div>Pool lights are on</div><button aria-label="Turn off pool lights">x</button><input name="alias">';
  d.getElementById('b').attachShadow({ mode: 'open' }).innerHTML = '<button><slot></slot></button>';
  const out = w.eval('(' + extractPageState.toString() + ')({noLayout:true})');
  assert.ok(out.elements.some(e => /button "Turn off pool lights"/.test(e)), out.elements.join('\n'));
  assert.ok(out.elements.some(e => /button "Create automation"/.test(e)), out.elements.join('\n'));
  assert.ok(out.elements.some(e => /input type=text name=alias/.test(e)));
  assert.match(out.text, /Pool lights are on/);
});
