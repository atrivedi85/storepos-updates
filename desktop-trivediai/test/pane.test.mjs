import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { Pane } = createRequire(import.meta.url)('../lib/pane.js');

// 0.6.1: the AI pressing Escape on a page must not look like the person pressing Esc to stop it
function fakeWc(log, state) {
  return { sendInputEvent: ev => { log.push({ type: ev.type, keyCode: ev.keyCode, inSynthetic: state.depth > 0 }); }, insertText: () => {}, executeJavaScript: async () => null };
}
test('the keys the AI presses are sent inside synthetic(), the guard main.js uses to ignore its own Esc', async () => {
  const log = [], state = { depth: 0 };
  const pane = new Pane(() => fakeWc(log, state), { synthetic: fn => { state.depth++; try { return fn(); } finally { state.depth--; } } });
  assert.equal(await pane.key('Escape'), 'Pressed Escape.');
  assert.deepEqual(log.map(l => [l.type, l.keyCode, l.inSynthetic]), [['keyDown', 'Escape', true], ['keyUp', 'Escape', true]]);
  log.length = 0; await pane.key('Enter');
  assert.deepEqual(log.map(l => l.type), ['keyDown', 'char', 'keyUp']);
  assert.ok(log.every(l => l.inSynthetic));
  assert.equal(state.depth, 0, 'the guard is always put back');
});
test('a key that is not allowed sends nothing; a Pane without the guard still works', async () => {
  const log = [], state = { depth: 0 };
  const pane = new Pane(fakeWc(log, state));
  assert.equal(await pane.key('F12'), 'That key is not allowed.');
  assert.equal(log.length, 0);
  assert.equal(await pane.key('Tab'), 'Pressed Tab.'); assert.equal(log.length, 2);
});
test('main.js wires the guard: inputKeys ignores keys pressed by the helper, the helper pane is made with it', async () => {
  const fs = await import('node:fs'), path = await import('node:path');
  const main = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'main.js'), 'utf8');
  assert.match(main, /function inputKeys\(e, input\) \{\s*if \(input\.type !== 'keyDown' \|\| synthKeys > 0\) return;/);
  assert.match(main, /Object\.assign\(new Pane\(\(\) => activeTab\(\)\.webContents\), \{ synthetic \}\)/);
});
