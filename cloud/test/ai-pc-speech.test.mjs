// The AI PC's speech job (ledger/ai-pc/ledger-desk-ai.js /api/ai/transcribe + whisper_worker.py protocol).
// No real model: a tiny fake worker (a Node script) speaks the same one-JSON-line-per-request protocol. Run:
//   node --import ./cloud/test/hooks.mjs --test cloud/test/ai-pc-speech.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ldai-sp-')), TRAIN = path.join(HOME, 'train'), FAKE = path.join(HOME, 'fake_worker.js'), SEEN = path.join(HOME, 'seen.jsonl');
let AI;
// The fake worker: says ready, then answers each line. "hint" is echoed so the test can see it arrived; the WAV must exist when asked.
fs.writeFileSync(FAKE, `
const fs = require('fs'), rl = require('readline').createInterface({ input: process.stdin });
process.stdout.write(JSON.stringify({ ready: true, cuda: false }) + '\\n');
rl.on('line', l => {
  const r = JSON.parse(l); const exists = fs.existsSync(r.path);
  fs.appendFileSync(${JSON.stringify(SEEN)}, JSON.stringify({ path: r.path, exists, hint: r.hint, lang: r.lang }) + '\\n');
  if (r.hint === 'DIE') process.exit(3);
  if (r.hint === 'HANG') return;
  if (r.hint === 'BAD') return process.stdout.write(JSON.stringify({ id: r.id, ok: false, error: 'bad recording' }) + '\\n');
  process.stdout.write(JSON.stringify({ id: r.id, ok: true, text: '  room 214 needs towels  ' }) + '\\n');
});`);
// a 1-second 16 kHz mono 16-bit WAV of silence
function wav(sec = 1) {
  const n = 16000 * sec, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b.toString('base64');
}
const seen = () => (fs.existsSync(SEEN) ? fs.readFileSync(SEEN, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);

before(() => {
  fs.mkdirSync(TRAIN, { recursive: true });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ key: 'a'.repeat(64), trainDir: TRAIN, whisperPython: process.execPath, whisperWorker: FAKE }));
  process.env.LDAI_HOME = HOME;
  AI = require('../../ledger/ai-pc/ledger-desk-ai.js');
});
after(() => { AI.whisperStop(); fs.rmSync(HOME, { recursive: true, force: true }); });

test('the job is registered and the AI PC reports it can transcribe only when the speech program is there', async () => {
  assert.equal(typeof AI.JOBS['/api/ai/transcribe'], 'function');
  assert.equal(AI.whisperAvailable(), true);
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ key: 'a'.repeat(64), trainDir: TRAIN }));   // no python override, no .venv in the train folder
  AI.reloadConfig(); assert.equal(AI.whisperAvailable(), false);
  await assert.rejects(() => AI.aiTranscribe({ audio: wav() }), e => e.code === 503 && /Get speech AI/.test(e.message));
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ key: 'a'.repeat(64), trainDir: TRAIN, whisperPython: process.execPath, whisperWorker: FAKE }));
  AI.reloadConfig(); assert.equal(AI.whisperAvailable(), true);
});

test('a recording becomes text; the temp file existed for the worker and is deleted afterwards; hint and language reach the worker', async () => {
  const r = await AI.aiTranscribe({ audio: wav(), hint: 'Room 214, King', lang: 'es' });
  assert.deepEqual(r, { text: 'room 214 needs towels' });
  const s = seen().at(-1); assert.equal(s.exists, true); assert.equal(s.hint, 'Room 214, King'); assert.equal(s.lang, 'es');
  assert.equal(fs.existsSync(s.path), false, 'the audio file is deleted');
  const r2 = await AI.aiTranscribe({ audio: wav() }); assert.equal(r2.text, 'room 214 needs towels'); assert.equal(seen().at(-1).lang, 'en');
});

test('bad input is refused before the worker is asked; a worker error comes back as a plain error', async () => {
  const n = seen().length;
  await assert.rejects(() => AI.aiTranscribe({}), e => e.code === 400);
  await assert.rejects(() => AI.aiTranscribe({ audio: 'not base64!!' }), e => e.code === 400);
  await assert.rejects(() => AI.aiTranscribe({ audio: Buffer.from('hello world, this is not a wav file at all, no no no').toString('base64') }), e => e.code === 400 && /format/.test(e.message));
  await assert.rejects(() => AI.aiTranscribe({ audio: wav(181) }), e => e.code === 400 && /3 minutes/.test(e.message));
  assert.equal(seen().length, n);
  await assert.rejects(() => AI.aiTranscribe({ audio: wav(), hint: 'BAD' }), e => e.code === 502 && /bad recording/.test(e.message));
});

test('if the worker dies mid-job the job fails, and the next job starts a new worker', async () => {
  await assert.rejects(() => AI.aiTranscribe({ audio: wav(), hint: 'DIE' }), e => e.code === 503);
  const r = await AI.aiTranscribe({ audio: wav() }); assert.equal(r.text, 'room 214 needs towels');
});

test('training stops the worker (frees the graphics card); the next job after training starts it again', async () => {
  await AI.aiTranscribe({ audio: wav() });
  fs.mkdirSync(path.join(TRAIN, 'data'), { recursive: true }); fs.writeFileSync(path.join(TRAIN, 'data', 'training.lock'), JSON.stringify({ at: Date.now() }));
  AI.whisperTick();
  const sent = []; AI.setSocket({ ready: true, write: () => {} });
  assert.match(fs.readFileSync(path.join(HOME, 'ledger-desk-ai.log'), 'utf8'), /speech program stopped: training is running/);
  fs.rmSync(path.join(TRAIN, 'data', 'training.lock'));
  const r = await AI.aiTranscribe({ audio: wav() }); assert.equal(r.text, 'room 214 needs towels');
});

test('the log says only how long a transcribe took: never the words, the hint or the audio', async () => {
  await AI.aiTranscribe({ audio: wav(), hint: 'SECRETWORD' });
  const log = fs.readFileSync(path.join(HOME, 'ledger-desk-ai.log'), 'utf8').replace(/\r/g, '');
  assert.ok(!/towels|SECRETWORD|UklGR/.test(log));
});

test('a worker that never answers is stopped after the time limit and the job fails with a plain message', { timeout: 20000 }, async () => {
  // the 120 s limit is shortened for the test by faking the clock of setTimeout for this one call
  const real = global.setTimeout; global.setTimeout = (f, ms, ...a) => real(f, ms >= 120e3 ? 300 : ms, ...a);
  try { await assert.rejects(() => AI.aiTranscribe({ audio: wav(), hint: 'HANG' }), e => e.code === 504 && /too long/.test(e.message)); }
  finally { global.setTimeout = real; }
  const r = await AI.aiTranscribe({ audio: wav() }); assert.equal(r.text, 'room 214 needs towels');
});
