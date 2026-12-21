// The browser helper cloud/site/speech.js: the WAV it makes must be exactly what the AI PC program expects (16 kHz, mono, 16-bit, RIFF/WAVE).
// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/speech-wav.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../site/speech.js');

test('encodeWav makes a 16 kHz mono 16-bit WAV with the right header and sizes', () => {
  const x = new Float32Array(16000).map((_, i) => Math.sin(i / 20) * 0.5), w = S.encodeWav(x);
  const dv = new DataView(w.buffer), tag = (o, n) => String.fromCharCode(...w.slice(o, o + n));
  assert.equal(w.length, 44 + 32000); assert.equal(tag(0, 4), 'RIFF'); assert.equal(tag(8, 4), 'WAVE'); assert.equal(tag(12, 4), 'fmt '); assert.equal(tag(36, 4), 'data');
  assert.equal(dv.getUint32(4, true), 36 + 32000); assert.equal(dv.getUint16(20, true), 1); assert.equal(dv.getUint16(22, true), 1); assert.equal(dv.getUint32(24, true), 16000); assert.equal(dv.getUint32(28, true), 32000); assert.equal(dv.getUint16(34, true), 16); assert.equal(dv.getUint32(40, true), 32000);
});

test('samples are scaled to 16-bit and clipped, not wrapped', () => {
  const w = S.encodeWav(new Float32Array([0, 1, -1, 2, -2, 0.5])), dv = new DataView(w.buffer);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(i => dv.getInt16(44 + i * 2, true)), [0, 32767, -32768, 32767, -32768, 16383]);
});

test('base64 round-trips and starts with "UklGR" (the website checks that to know it is a WAV); a 3-minute recording is under the website limit', () => {
  const w = S.encodeWav(new Float32Array(1600)), b = S.toBase64(w);
  assert.ok(b.startsWith('UklGR')); assert.deepEqual(Array.from(S.fromBase64(b)), Array.from(w));
  const big = S.toBase64(S.encodeWav(new Float32Array(16000 * 180)));   // no "call stack" error on a long recording
  assert.equal(S.fromBase64(big).length, 44 + 16000 * 180 * 2); assert.ok(big.length <= Math.ceil((16000 * 2 * 180 + 44) / 3) * 4);
});

test('clock shows minutes and seconds', () => { assert.equal(S.clock(0), '0:00'); assert.equal(S.clock(7.9), '0:07'); assert.equal(S.clock(125), '2:05'); });
