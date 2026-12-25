// The site sends Kid Quest's Gujarati clips in parts, which iPhones and iPads insist on.
import test from 'node:test'; import assert from 'node:assert/strict';
const site = (await import('../src/index.js')).default, bytes = Uint8Array.from({ length: 100 }, (_, i) => i);
const env = { ASSETS: { fetch: async r => new URL(r.url).pathname === '/math/voice/a95.mp3' ? new Response(bytes, { headers: { 'content-type': 'audio/mpeg' } }) : new Response('{}', { headers: { 'content-type': 'application/json' } }) } };
const get = (key, range, method = 'GET') => site.fetch(new Request(`https://trivedipos.com/math/say/${key}.mp3`, { method, headers: range ? { range } : {} }), env, { waitUntil() {} });
const body = async r => [...new Uint8Array(await r.arrayBuffer())];
test('a clip comes whole, or the part that was asked for', async () => {
  let r = await get('a95'); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'audio/mpeg'); assert.equal((await body(r)).length, 100);
  r = await get('a95', 'bytes=0-1'); assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), 'bytes 0-1/100'); assert.deepEqual(await body(r), [0, 1]);
  r = await get('a95', 'bytes=90-'); assert.equal(r.headers.get('content-range'), 'bytes 90-99/100'); assert.equal((await body(r)).length, 10);
  r = await get('a95', 'bytes=-3'); assert.deepEqual(await body(r), [97, 98, 99]);
  r = await get('a95', 'bytes=50-900'); assert.equal((await body(r)).length, 50);
  r = await get('a95', 'bytes=200-'); assert.equal(r.status, 416);
});
test('a clip that does not exist is a plain "not found"', async () => { assert.equal((await get('a96')).status, 404); });
