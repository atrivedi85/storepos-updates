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

// ---- icon-only buttons (0.6.2): names for items with no words ----
const readIcons = (html, opts) => {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://unifi.test/protect/dashboard' });
  return { dom, out: dom.window.eval('(' + extractPageState.toString() + ')(' + JSON.stringify(Object.assign({ noLayout: true, sensitive: SENSITIVE_SOURCE }, opts || {})) + ')') };
};
test('icon names: svg title, svg aria-label, data-testid, tooltip data, describedby, link address, id, class, use href, img file', () => {
  const { out } = readIcons(`<body>
  <button id="b1"><svg><title>Dashboard</title></svg></button>
  <button id="b2"><svg aria-label="Find anything"></svg></button>
  <button data-testid="nav-alarm-manager"><svg></svg></button>
  <button data-tooltip="Playback"><svg></svg></button>
  <button aria-describedby="tip1"><svg></svg></button><div id="tip1" style="display:none">Settings help</div>
  <a href="/protect/events-list"><button><svg></svg></button></a>
  <button id="nav-search"><svg></svg></button>
  <button class="css-1x2y3z sc-abcdef flex p-4 icon-bell"><svg></svg></button>
  <button><svg><use href="#icon-camera"></use></svg></button>
  <button><img src="/static/img/door-lock.png?v=3"></button>
  <button><svg></svg></button></body>`);
  const e = out.elements, at = i => e.find(x => x.startsWith('[' + i + '] '));
  assert.equal(at(1), '[1] button "Dashboard"', 'an svg title is read as the button name');
  assert.match(at(2), /\(icon: Find anything\)/);
  assert.match(at(3), /\(icon: nav-alarm-manager\)/);
  assert.match(at(4), /\(icon: Playback\)/);
  assert.match(at(5), /\(icon: Settings help\)/);
  assert.match(at(7), /^\[7\] button \(icon: events-list\)/, e.join('\n'));   // [6] is the link itself
  assert.match(at(8), /\(icon: nav-search\)/);
  assert.match(at(9), /\(icon: bell\)/, at(9));
  assert.ok(!/css-|sc-|flex|p-4/.test(at(9)), 'hashed and utility classes must not show: ' + at(9));
  assert.match(at(10), /\(icon: camera\)/);
  assert.match(at(11), /\(icon: door-lock\)/);
  assert.equal(at(12), '[12] button', 'nothing to say: no hint');
});
test('icon names: a named button keeps its name and gets no hint; links keep their address', () => {
  const { out } = readIcons('<body><button data-testid="x-save">Save</button><a href="/protect/alarm-manager"><svg></svg></a></body>');
  assert.equal(out.elements[0], '[1] button "Save"');
  assert.equal(out.elements[1], '[2] link href=/protect/alarm-manager');
});
test('icon names: never take a hint from a private-looking word', () => {
  const { out } = readIcons('<body><button data-testid="password-eye"><svg></svg></button></body>');
  assert.equal(out.elements[0], '[1] button');
});
test('current: aria-current, aria-selected and an active class mark the open menu item', () => {
  const { out } = readIcons(`<body><button aria-current="page" data-testid="a"><svg></svg></button>
  <div role="tab" aria-selected="true" aria-label="Two">x</div>
  <li class="nav-item is-active"><button data-testid="c"><svg></svg></button></li>
  <button data-testid="d" class="inactive-thing"><svg></svg></button></body>`);
  assert.match(out.elements[0], /current$/); assert.match(out.elements[1], /current$/); assert.match(out.elements[2], /current$/);
  assert.ok(!/current/.test(out.elements[3]), out.elements[3]);
});
test('no-word items are marked data-tai-un (their badge comes first); the mark goes at the next read', () => {
  const { dom, out } = readIcons('<body><button>Save</button><button data-testid="x-icon"><svg></svg></button></body>');
  const d = dom.window.document;
  assert.equal(d.querySelector('[data-tai="1"]').hasAttribute('data-tai-un'), false);
  assert.equal(d.querySelector('[data-tai="2"]').hasAttribute('data-tai-un'), true);
  d.querySelector('[data-tai="2"]').textContent = 'Now named';
  dom.window.eval('(' + extractPageState.toString() + ')({noLayout:true})');
  assert.equal(d.querySelectorAll('[data-tai-un]').length, 0);
});
test('tooltip: reads role=tooltip and a box that appeared after the baseline; nothing when none', () => {
  const dom = new JSDOM('<body><button data-testid="x-a"><svg></svg></button><div id="old" style="position:absolute">Old floating</div></body>', { runScripts: 'outside-only', url: 'https://u.test/' });
  const w = dom.window, run = o => w.eval('(' + extractPageState.toString() + ')(' + JSON.stringify(Object.assign({ noLayout: true }, o)) + ')');
  assert.equal(run({}).tooltip, '');
  run({ baseline: true });
  assert.equal(run({ tooltipOnly: true }).tooltip, '', 'a box that was already there is not a tooltip');
  const t = w.document.createElement('div'); t.style.position = 'fixed'; t.textContent = 'Alarm Manager'; w.document.body.appendChild(t);
  assert.equal(run({ tooltipOnly: true }).tooltip, 'Alarm Manager');
  assert.equal(run({}).tooltip, 'Alarm Manager');
  t.remove(); w.__taiFloat = null;
  const r = w.document.createElement('div'); r.setAttribute('role', 'tooltip'); r.textContent = 'Playback'; w.document.body.appendChild(r);
  assert.equal(run({}).tooltip, 'Playback');
});
