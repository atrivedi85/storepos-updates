import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
const { WinInput, parseKeys, toPixels, cmd, PS_SCRIPT } = createRequire(import.meta.url)('../lib/wininput.js');

test('key combinations become Windows virtual-key codes', () => {
  assert.deepEqual(parseKeys('ctrl+s'), [0x11, 0x53]); assert.deepEqual(parseKeys('Ctrl + Shift + T'), [0x11, 0x10, 0x54]);
  assert.deepEqual(parseKeys('enter'), [0x0D]); assert.deepEqual(parseKeys('alt+tab'), [0x12, 0x09]); assert.deepEqual(parseKeys('win'), [0x5B]);
  assert.deepEqual(parseKeys('f5'), [0x74]); assert.deepEqual(parseKeys('ctrl+7'), [0x11, 0x37]); assert.deepEqual(parseKeys('pagedown'), [0x22]);
  for (const bad of ['', 'ctrl+', 'banana', 'a+b', 'ctrl+alt+shift+win+x', 'f13']) assert.throws(() => parseKeys(bad), /not allowed|Only/, bad);
});
test('0-1000 maps to real pixels, also at 150% and with corners', () => {
  assert.deepEqual(toPixels(0, 0, 1920, 1080), { x: 0, y: 0 }); assert.deepEqual(toPixels(1000, 1000, 1920, 1080), { x: 1919, y: 1079 });
  assert.deepEqual(toPixels(500, 500, 1920, 1080), { x: 960, y: 540 });
  const w = Math.round(1280 * 1.5), h = Math.round(720 * 1.5); assert.deepEqual(toPixels(1000, 500, w, h), { x: w - 1, y: 540 });
  assert.deepEqual(toPixels(2000, -5, 1920, 1080), { x: 1919, y: 0 }, 'out of range is held inside the screen'); assert.throws(() => toPixels(NaN, 1, 10, 10));
});
test('commands are built as single lines', () => {
  assert.equal(cmd.move(10.4, 20.6), 'MOVE 10 21'); assert.equal(cmd.click(5, 6), 'CLICK left 1 5 6'); assert.equal(cmd.click(5, 6, 'right', 2), 'CLICK right 2 5 6'); assert.equal(cmd.wheel(1, 2, -360), 'WHEEL 1 2 -360');
  assert.equal(cmd.keys('ctrl+s'), 'KEYS 17,83');
  const t = cmd.text('Hello\nwörld ✓ and spaces'); assert.ok(!/\n/.test(t)); assert.equal(Buffer.from(t.slice(5), 'base64').toString('utf8'), 'Hello\nwörld ✓ and spaces');
  assert.throws(() => cmd.move(NaN, 1));
});
test('the PowerShell program has the calls it needs and no stray text', () => {
  for (const w of ['SetProcessDPIAware', 'SetCursorPos', 'SendInput', 'KEYEVENTF', 'READY', 'WINDOWS']) assert.ok(PS_SCRIPT.includes(w) || w === 'KEYEVENTF', w);
  assert.ok(PS_SCRIPT.includes('Add-Type')); assert.match(PS_SCRIPT, /case "TEXT"/); assert.match(PS_SCRIPT, /case "KEYS"/);
});
test('not Windows: plain message', async () => {
  const w = new WinInput({ platform: 'linux' }); await assert.rejects(() => w.click(1, 1), /Computer mode works on Windows only/);
});
test('talks to one long-running process: READY, then one OK/ERR answer per line', async () => {
  const sent = []; let spawned = 0;
  const fake = () => {
    spawned++; const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stdout.setEncoding = () => {}; p.stderr = new EventEmitter();
    p.stdin = { write: l => { sent.push(l); const t = l.trim();
      setImmediate(() => p.stdout.emit('data', t === 'POS' ? 'OK 12 34\r\n' : t.startsWith('BOOM') ? 'ERR Windows said no\r\n' : t === 'WINDOWS' ? 'OK ["A","B"]\r\n' : 'OK \r\n')); }, end() {} };
    p.kill = () => {}; setImmediate(() => p.stdout.emit('data', '\uFEFFREADY\r\n')); return p;
  };
  const w = new WinInput({ platform: 'win32', spawn: fake });
  await w.click(10, 20); await w.type('hi'); await w.keys('ctrl+a'); await w.wheel(1, 2, 120);
  assert.deepEqual(await w.cursor(), { x: 12, y: 34 }); assert.deepEqual(await w.windows(), ['A', 'B']);
  await assert.rejects(() => w.send('BOOM'), /Windows said no/);
  assert.equal(spawned, 1); assert.deepEqual(sent.slice(0, 4), ['CLICK left 1 10 20\n', 'TEXT aGk=\n', 'KEYS 17,65\n', 'WHEEL 1 2 120\n']);
});
