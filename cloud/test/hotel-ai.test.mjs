// Hotel Desk AI Check-in, the website side: the internal path Hotel Desk uses to reach the owner's AI PC (cloud/src/pos.js /api/pos/internal/hotel-ai,
// cloud/src/hotel-ai.js viaLedger). A fake AI PC connects over the real /api/ai-pc WebSocket, like the real one.
// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/hotel-ai.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
const { WebSocket: WS } = createRequire('/opt/npm-tools/node_modules/')('ws');
const { viaLedger, OFF_TEXT } = await import('../src/hotel-ai.js');

let h, L, ai = null, asked = [];
const AIKEY = crypto.randomBytes(32).toString('hex'), JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 5)]).toString('base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function connect(status) {
  return new Promise(res => {
    const ws = ai = new WS(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status })); setTimeout(res, 100); });
    ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.t !== 'job') return; asked.push({ path: m.path, body: m.body });
      if (m.path === '/api/ai/pdfstudio/scan') ws.send(JSON.stringify({ t: 'done', id: m.id, result: { title: 'Sample', summary: '', review: '', fields: [{ label: 'Last Name', value: 'TESTER' }] } }));
      else if (m.path === '/api/ai/ask') ws.send(JSON.stringify({ t: 'done', id: m.id, result: { answer: '{"roomType":"NK","nights":3}' } }));
      else if (m.path === '/api/ai/reply') ws.send(JSON.stringify({ t: 'done', id: m.id, result: { reply: 'Checkout is at 11:00 AM.' } }));
      else ws.send(JSON.stringify({ t: 'done', id: m.id, error: 'unexpected ' + m.path })); });
  });
}
before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  const C = L.cfg(); C.aiKeyHash = crypto.createHash('sha256').update(AIKEY).digest('hex'); L.setCfg(C);
});
after(() => { try { ai && ai.close(); } catch (e) { /* closed */ } h.close(); });

test('the internet cannot reach the internal AI path', async () => {
  for (const m of ['GET', 'POST']) { const r = await fetch(h.url + '/api/pos/internal/hotel-ai', { method: m, headers: { 'x-ld': '1', 'content-type': 'application/json' }, body: m === 'POST' ? JSON.stringify({ hotel: 'x', kind: 'text', body: { question: 'hi' } }) : undefined }); assert.equal(r.status, 404, m); }
});

test('AI PC off: Hotel Desk gets the plain sentence and a flag', async () => {
  const call = viaLedger(h.env, 'hotelA');
  await assert.rejects(() => call('text', { question: 'hi', context: '' }), e => e.off === true && e.message === OFF_TEXT && e.code === 503);
});

test('an AI PC whose program is too old for picture reading: asks for an update (text still works)', async () => {
  await connect({ ok: true, hasText: true, hasVision: true });   // no pdfstudioScan flag
  const call = viaLedger(h.env, 'hotelA');
  await assert.rejects(() => call('vision', { image: JPEG }), e => e.update === true && /needs its program updated/.test(e.message));
  const r = await call('text', { question: 'pick a room', context: 'ROOM TYPES' }); assert.equal(JSON.parse(r.answer).roomType, 'NK');
  assert.equal(asked.at(-1).path, '/api/ai/ask'); assert.equal(asked.at(-1).body.question, 'pick a room');
  ai.close(); await sleep(150);
});

test('picture reading uses the AI PC\'s existing "extract fields" job; bad pictures are refused; nothing else can be asked', async () => {
  asked = []; await connect({ ok: true, hasText: true, hasVision: true, pdfstudioScan: true });
  const call = viaLedger(h.env, 'hotelA');
  const r = await call('vision', { image: JPEG }); assert.equal(r.fields[0].value, 'TESTER'); assert.deepEqual(asked.map(x => [x.path, x.body.task]), [['/api/ai/pdfstudio/scan', 'extract']]); assert.equal(asked[0].body.image, JPEG);
  await assert.rejects(() => call('vision', { image: 'not a jpeg' }), e => e.code === 400);
  await assert.rejects(() => call('vision', { image: '/9j/' + 'A'.repeat(1_600_000) }), e => e.code === 400);
  await assert.rejects(() => call('categorize', { question: 'x' }), e => e.code === 400);   // only 'vision' and 'text' exist on this path
  await assert.rejects(() => call('text', { question: '' }), e => e.code === 400);
  assert.ok(asked.every(x => ['/api/ai/pdfstudio/scan', '/api/ai/ask'].includes(x.path)));
});

test('30 requests a minute for one hotel; another hotel is not affected; the log has who/what but no picture', async () => {
  const call = viaLedger(h.env, 'hotelB'); let refused = 0, first = -1;
  for (let i = 0; i < 40; i++) { try { await call('text', { question: 'q' + i, context: '' }); } catch (e) { if (e.code === 429) { refused++; if (first < 0) first = i; } else throw e; } }
  assert.equal(first, 30); assert.equal(refused, 10);
  const other = viaLedger(h.env, 'hotelC'); assert.ok((await other('text', { question: 'hi' })).answer);
  const log = L.rows('SELECT line FROM log').map(x => x.line).join('\n'); assert.match(log, /hotel AI hotelB text/); assert.match(log, /hotel AI hotelA vision/); assert.ok(!log.includes(JPEG.slice(100, 180)));
});

test('Suggest reply (Guest Messages): an older AI PC program is asked to update; a new one gets the conversation and facts on its reply job', async () => {
  try { ai && ai.close(); } catch (e) { /* closed */ } await sleep(150);
  await connect({ ok: true, hasText: true, hasVision: true, pdfstudioScan: true });   // no reply flag: an older program
  const call = viaLedger(h.env, 'hotelR');
  await assert.rejects(() => call('reply', { convo: 'Guest: What time is checkout?', facts: 'Check-out by: 11:00 AM' }), e => e.update === true && /suggest replies/.test(e.message));
  ai.close(); await sleep(150); asked = [];
  await connect({ ok: true, hasText: true, hasVision: true, pdfstudioScan: true, reply: true });
  const r = await call('reply', { convo: 'Guest: What time is checkout?', facts: 'Check-out by: 11:00 AM' }); assert.equal(r.reply, 'Checkout is at 11:00 AM.');
  assert.deepEqual(asked.map(x => x.path), ['/api/ai/reply']); assert.equal(asked[0].body.facts, 'Check-out by: 11:00 AM'); assert.match(asked[0].body.convo, /^Guest: /);
  await assert.rejects(() => call('reply', { convo: '', facts: 'x' }), e => e.code === 400);
  const log = L.rows('SELECT line FROM log').map(x => x.line).join('\n'); assert.ok(!/What time is checkout/.test(log), 'the conversation is not logged');
});
