import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
const require = createRequire(import.meta.url);
const { MacInput, macKeys } = require('../lib/macinput.js');

test('Windows-style keys become the Mac ones', () => {
  assert.equal(macKeys('Ctrl + C'), 'cmd+c'); assert.equal(macKeys('ctrl+shift+s'), 'cmd+shift+s'); assert.equal(macKeys('win'), 'cmd+space');
  assert.equal(macKeys('alt+f4'), 'cmd+q'); assert.equal(macKeys('ctrl+y'), 'cmd+shift+z'); assert.equal(macKeys('cmd+l'), 'cmd+l');
  assert.equal(macKeys('ctrl+tab'), 'ctrl+tab'); assert.equal(macKeys('Return'), 'enter'); assert.equal(macKeys('esc'), 'escape');
  assert.throws(() => macKeys('ctrl+!'), /not allowed/); assert.throws(() => macKeys('a+b'), /can come before/);
});
test('the helper gets the same lines as on Windows, and Mac key names', async () => {
  const got = [];
  const m = new MacInput({ spawn: () => {
    const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stdout.setEncoding = () => {}; p.kill = () => {};
    p.stdin = { end() {}, write(s) { got.push(s.trim()); if (s.startsWith('QUIT')) return; setImmediate(() => p.stdout.emit('data', s.startsWith('POS') ? 'OK 10 20\n' : s.startsWith('TRUSTED') ? 'OK yes\n' : 'OK\n')); } };
    setImmediate(() => p.stdout.emit('data', 'READY\n')); return p;
  } });
  await m.click(5, 6, 'left', 2); await m.keys('ctrl+v'); assert.deepEqual(await m.cursor(), { x: 10, y: 20 }); assert.equal(await m.trusted(), true); m.close();
  assert.deepEqual(got.slice(0, 4), ['CLICK left 2 5 6', 'KEYS cmd+v', 'POS', 'TRUSTED']);
});
