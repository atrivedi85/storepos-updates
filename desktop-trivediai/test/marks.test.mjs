import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
const req = createRequire(import.meta.url);
const { extractPageState } = req('../lib/pagestate.js');
const { drawMarks, clearMarks } = req('../lib/marks.js');
const { Pane } = req('../lib/pane.js');

// jsdom has no layout: give every button a box in a row so the badges have somewhere to go
function page(n, named) {
  const dom = new JSDOM('<body>' + Array.from({ length: n }, (_, i) => i < named ? '<button>Named' + i + '</button>' : '<button data-testid="x-icon' + String.fromCharCode(97 + (i % 26)) + '"><svg></svg></button>').join('') + '</body>', { runScripts: 'outside-only', url: 'https://u.test/', pretendToBeVisual: true });
  const w = dom.window; let i = 0;
  w.Element.prototype.getBoundingClientRect = function () { const k = Number(this.getAttribute && this.getAttribute('data-tai')) || 0; return { left: k * 20, top: 10, right: k * 20 + 18, bottom: 28, width: 18, height: 18 }; };
  Object.defineProperty(w, 'innerWidth', { value: 5000 }); Object.defineProperty(w, 'innerHeight', { value: 800 });
  w.eval('(' + extractPageState.toString() + ')({noLayout:true})');
  return { dom, w, d: w.document };
}
const marks = d => d.getElementById('tai-marks-overlay');

test('badges carry the same numbers as ELEMENTS, take no mouse events and do not move the layout', async () => {
  const { w, d } = page(5, 2);
  const before = d.body.innerHTML;
  const n = await w.eval('(' + drawMarks.toString() + ')({max:60})');
  assert.equal(n, 5);
  const box = marks(d); assert.ok(box);
  assert.deepEqual([...box.children].map(b => b.textContent).sort(), ['1', '2', '3', '4', '5']);
  assert.match(box.getAttribute('style'), /pointer-events:none/); assert.match(box.getAttribute('style'), /position:fixed/);
  assert.ok([...box.children].every(b => /pointer-events:none/.test(b.getAttribute('style'))));
  assert.equal(box.parentNode, d.body);
  assert.equal(d.body.innerHTML.replace(box.outerHTML, ''), before, 'the page itself was changed');
  w.eval('(' + clearMarks.toString() + ')()');
  assert.equal(marks(d), null);
  assert.equal(d.body.innerHTML, before);
});
test('at most 60 badges, and the items with no name come first', async () => {
  const { w, d } = page(100, 90);   // 90 named, 10 icon-only (numbers 91..100)
  await w.eval('(' + drawMarks.toString() + ')({max:60})');
  const nums = [...marks(d).children].map(b => Number(b.textContent));
  assert.equal(nums.length, 60);
  for (let k = 91; k <= 100; k++) assert.ok(nums.includes(k), 'icon-only item ' + k + ' has no badge');
});
test('a private field gets no badge', async () => {
  const dom = new JSDOM('<body><input type="password" name="pw"><button data-testid="x-y"><svg></svg></button></body>', { runScripts: 'outside-only', url: 'https://u.test/' });
  const w = dom.window; w.Element.prototype.getBoundingClientRect = () => ({ left: 5, top: 5, right: 25, bottom: 25, width: 20, height: 20 });
  w.eval('(' + extractPageState.toString() + ')({noLayout:true,sensitive:"password"})');
  await w.eval('(' + drawMarks.toString() + ')({})');
  assert.deepEqual([...marks(w.document).children].map(b => b.textContent), ['2']);
});
test('Pane.screenshot removes the badges after the picture, and also when the capture fails', async () => {
  const { w, d } = page(4, 0);
  const seen = [];
  const mk = capture => new Pane({ executeJavaScript: async code => w.eval(code), capturePage: async () => { seen.push(!!marks(d)); return capture(); } });
  const img = { getSize: () => ({ width: 800, height: 600 }), resize() { return this; }, toJPEG: () => Buffer.from('jpg') };
  const out = await mk(() => img).screenshot();
  assert.equal(Buffer.from(out, 'base64').toString(), 'jpg');
  assert.deepEqual(seen, [true], 'the picture must be taken while the badges are up');
  assert.equal(marks(d), null, 'badges left on the page after a good picture');
  await assert.rejects(mk(() => { throw new Error('capture failed'); }).screenshot(), /capture failed/);
  assert.equal(marks(d), null, 'badges left on the page after an error');
});
test('Pane.screenshot still works when the badges cannot be drawn', async () => {
  const img = { getSize: () => ({ width: 100, height: 100 }), toJPEG: () => Buffer.from('ok') };
  const p = new Pane({ executeJavaScript: async () => { throw new Error('page gone'); }, capturePage: async () => img });
  assert.equal(Buffer.from(await p.screenshot(), 'base64').toString(), 'ok');
});
test('badges take themselves off when the page goes away (pagehide)', async () => {
  const { w, d } = page(3, 0);
  await w.eval('(' + drawMarks.toString() + ')({})');
  assert.ok(marks(d));
  w.dispatchEvent(new w.Event('pagehide'));
  assert.equal(marks(d), null);
});
