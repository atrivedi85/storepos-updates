// Retro Duo (trivedipos.com/nes): the rooms, and the packing of picture and sound. No game file is used or needed here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
const require = createRequire(import.meta.url), C = require('../site/nes/codec.js');
const WS = createRequire('/opt/npm-tools/node_modules/')('ws');
const K = c => c.repeat(32), wait = ms => new Promise(r => setTimeout(r, ms));
function phone(h, code, role, key) { const w = new WS(h.url.replace('http', 'ws') + `/nes/room?code=${code}&role=${role}&key=${key}`); w.in = []; w.end = 0; w.on('message', (d, b) => w.in.push(b ? Buffer.from(d) : d.toString())); w.on('close', c => { w.end = c; }); w.on('error', () => { w.end = w.end || -1; }); return w; }

test('two phones meet in a room and everything passes both ways', async () => {
  const h = await start(); try {
    const a = phone(h, 'K7MPA', 'host', K('a')); await wait(80); const b = phone(h, 'K7MPA', 'guest', K('b')); await wait(120);
    assert.deepEqual(a.in, ['{"t":"peer","on":true}']); assert.deepEqual(b.in, ['{"t":"peer","on":true}']);
    a.send(Buffer.from([1, 2, 3])); b.send('{"t":"ask"}'); b.send('ping'); await wait(80);
    assert.deepEqual([...b.in[1]], [1, 2, 3]); assert.equal(b.in[2], 'pong'); assert.equal(a.in[1], '{"t":"ask"}');
    const c = phone(h, 'K7MPA', 'guest', K('c')); await wait(100); assert.match(c.in[0], /"full"/); assert.equal(c.end, 4001);
    const d = phone(h, 'K7MPA', 'host', K('d')); await wait(100); assert.match(d.in[0], /"taken"/);
    const b2 = phone(h, 'K7MPA', 'guest', K('b')); await wait(120); assert.equal(b.end, 4000); assert.equal(b2.in[0], '{"t":"peer","on":true}'); assert.ok(!a.in.includes('{"t":"peer","on":false}'), 'coming back is not leaving');
    b2.close(); await wait(100); assert.equal(a.in.at(-1), '{"t":"peer","on":false}');
  } finally { h.close(); }
});
test('no room without a host, and bad requests are refused', async () => {
  const h = await start(); try {
    const g = phone(h, 'ZZZZZ', 'guest', K('b')); await wait(100); assert.match(g.in[0], /"empty"/);
    assert.equal((await fetch(h.url + '/nes/room?code=K7MPA&role=host&key=' + K('a'))).status, 426);
    for (const q of ['code=k7mpa&role=host&key=' + K('a'), 'code=K7MPA&role=boss&key=' + K('a'), 'code=K7MPA&role=host&key=x']) { const w = new WS(h.url.replace('http', 'ws') + '/nes/room?' + q); const e = await new Promise(r => { w.on('error', r); w.on('open', () => r(null)); }); assert.ok(e, q); }
    const big = phone(h, 'BBBBB', 'host', K('a')); await wait(80); big.send(Buffer.alloc(140000)); await wait(150); assert.equal(big.end, 4002);
  } finally { h.close(); }
});
test('the picture arrives exactly, whole or as changes only', () => {
  const w = 256, h = 240, a = new Uint16Array(w * h).map((_, i) => (i >> 4 & 3) * 0x3111 + (i >> 11)), b = a.slice(); for (let i = 5000; i < 5600; i++) b[i] = i * 31 & 65535;
  assert.deepEqual(C.decode(C.encode(a, null, w, h), null, w, h), a);
  const d = C.encode(b, a, w, h); assert.deepEqual(C.decode(d, a, w, h), b); assert.ok(C.encode(a, a, w, h).length < 40);
});
test('sound and packets survive the trip', () => {
  const pcm = new Int16Array(400).map((_, i) => 9000 * Math.sin(i / 8)), s = { p: 0, i: 0 }, first = C.packSound(pcm, s), out = C.openSound(first); assert.equal(out.length, 400); let e = 0; for (let i = 60; i < 400; i++) e += Math.abs(out[i] * 32768 - pcm[i]); assert.ok(e / 340 < 400, 'close to the original');
  const f = C.openFrame(C.packFrame({ seq: 70000, ref: 69999, w: 256, h: 240, sound: first, before: null, video: new Uint8Array([9, 8]) })); assert.equal(f.seq, 70000); assert.equal(f.ref, 69999); assert.equal(f.sound.length, first.length); assert.equal(f.before.length, 0); assert.deepEqual([...f.video], [9, 8]);
  const p = C.openPad(C.packPad(12, 900, [3, 1])); assert.deepEqual([p.ack, p.seq, ...p.last.slice(0, 3)], [12, 900, 3, 1, 0]);
});
