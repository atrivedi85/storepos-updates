'use strict';
// Card Helper tests with a FAKE websocket and a fake terminal runner (no network). Run: node --test hotel-cardhelper/test/
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { createRequire } = require('module');
const { Helper, saveConfig, loadConfig } = require('../helper.js'), { WebSocketLite } = require('../ws-lite.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));

class FakeWs { constructor(url) { this.url = url; this.readyState = 0; this.sent = []; this.h = {}; FakeWs.all.push(this); }
  on(e, f) { this.h[e] = f; return this; } send(t) { this.sent.push(JSON.parse(t)); } close(c) { this.readyState = 3; this.h.close && this.h.close(c || 1000); }
  open() { this.readyState = 1; this.h.open(); } msg(o) { this.h.message(JSON.stringify(o)); } }
FakeWs.all = [];
const fakeTimers = () => { const q = []; return { q, setTimeout: (f, ms) => { const t = { f, ms }; q.push(t); return t; }, clearTimeout: t => { const i = q.indexOf(t); if (i >= 0) q.splice(i, 1); }, setInterval: () => ({}), clearInterval: () => {} }; };
const mkHelper = (runner, extra) => { FakeWs.all = []; const timers = fakeTimers(), logs = []; const h = new Helper(Object.assign({ server: 'https://trivedipos.com', token: 'abc', name: 'PC', runner, wsFactory: u => new FakeWs(u), timers, log: s => logs.push(s) }, extra)); return { h, timers, logs }; };

test('connects outbound to wss://.../hotel/cardhelper/ws with its token, says hello, runs a job and sends ONLY the runner\'s answer', async () => {
  const calls = []; const runner = { run: async q => { calls.push(q); return { status: 'approved', approvedCents: 1500, last4: '5103', brand: 'VISA', authCode: 'A1', tranNo: '9', ecr: q.ref, op: q.op, message: 'Approved' }; } };
  const { h, logs } = mkHelper(runner); h.start(); const ws = FakeWs.all[0];
  assert.equal(ws.url, 'wss://trivedipos.com/hotel/cardhelper/ws?token=abc'); ws.open(); assert.equal(ws.sent[0].t, 'hello'); assert.equal(h.state, 'online');
  ws.msg({ t: 'job', ecr: 'H1abc', op: 'sale', ip: '192.168.1.50', port: 10009, version: '1.28', timeoutSec: 300, cents: 1500, tranNo: '' }); await sleep(10);
  assert.deepEqual(calls[0], { op: 'sale', ip: '192.168.1.50', port: 10009, version: '1.28', timeoutSec: 300, cents: 1500, ref: 'H1abc', tranNo: '' });
  const res = ws.sent.find(m => m.t === 'result'); assert.equal(res.ecr, 'H1abc'); assert.equal(res.result.status, 'approved'); assert.equal(h.outbox.size, 1);
  ws.msg({ t: 'ack', ecr: 'H1abc', op: 'sale' }); assert.equal(h.outbox.size, 0);
  assert.ok(logs.some(l => /Card payment of 15\.00/.test(l))); assert.ok(!logs.join('\n').includes('abc'), 'the token is never logged');
});

test('unsent answers are sent again after a reconnect; the job is not run again; bad jobs are ignored', async () => {
  let runs = 0; const runner = { run: async q => { runs++; return { status: 'unknown', message: 'x', ecr: q.ref, op: q.op, approvedCents: 0 }; } };
  const { h, timers } = mkHelper(runner); h.start(); let ws = FakeWs.all[0]; ws.open();
  ws.msg({ t: 'job', ecr: 'H2', op: 'sale', ip: '10.0.0.5', port: 10009, cents: 100 }); await sleep(10); ws.msg({ t: 'job', ecr: 'H3', op: 'rm -rf', ip: '10.0.0.5' }); ws.msg({ t: 'job', op: 'sale' }); await sleep(10); assert.equal(runs, 1);
  ws.close(1006); assert.equal(h.state, 'offline'); assert.equal(timers.q.length, 1, 'a retry is scheduled'); timers.q[0].f();
  ws = FakeWs.all[1]; ws.open(); assert.ok(ws.sent.some(m => m.t === 'result' && m.ecr === 'H2'), 'answer sent again after reconnecting'); assert.equal(runs, 1);
});

test('retry waits longer each time (2 s up to 30 s); removed helper (close 4001) stops and does not retry', async () => {
  const { h, timers } = mkHelper({ run: async () => ({}) }); h.start(); const waits = [];
  for (let i = 0; i < 6; i++) { FakeWs.all[i].close(1006); waits.push(timers.q[0].ms); timers.q[0].f(); }
  assert.deepEqual(waits, [2000, 4000, 8000, 16000, 30000, 30000]);
  timers.q.length = 0; let revoked = false; h.onRevoked = () => { revoked = true; }; FakeWs.all[6].open(); FakeWs.all[6].close(4001); assert.ok(revoked); assert.equal(h.stopped, true); assert.equal(timers.q.length, 0);
});

test('a cancel is answered without being kept; test and batch jobs are passed on', async () => {
  const seen = []; const { h } = mkHelper({ run: async q => { seen.push(q.op); return { status: q.op === 'cancel' ? 'ok' : 'ok', message: 'm', op: q.op, ecr: q.ref, approvedCents: 0 }; } }); h.start(); const ws = FakeWs.all[0]; ws.open();
  for (const op of ['cancel', 'test', 'batch', 'lookup']) ws.msg({ t: 'job', ecr: 'T' + op, op, ip: '192.168.0.9', port: 10009 }); await sleep(20);
  assert.deepEqual(seen, ['cancel', 'test', 'batch', 'lookup']); assert.equal(h.outbox.has('Tcancel:cancel'), false); assert.equal(h.outbox.has('Ttest:test'), true);
});

test('config is stored in the local folder with the token; --unpair style removal works', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdch-')); saveConfig({ server: 'http://x', token: 't' }, dir); assert.equal(loadConfig(dir).token, 't'); const c = loadConfig(dir); delete c.token; saveConfig(c, dir); assert.equal(loadConfig(dir).token, undefined);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'config.json')).mode & 0o077, 0, 'only this user can read it');
});

test('WebSocketLite talks to a real websocket server (text, a 200 KB message, ping, close code)', async () => {
  const { WebSocketServer } = createRequire('/opt/npm-tools/node_modules/')('ws'); const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' }); await new Promise(r => wss.on('listening', r));
  wss.on('connection', s => { s.on('message', d => { const t = d.toString(); s.send(t.length > 1000 ? 'big:' + t.length : 'echo:' + t); if (t === 'bye') s.close(4001, 'removed'); }); s.ping(); });
  const ws = new WebSocketLite('ws://127.0.0.1:' + wss.address().port + '/x?y=1'); const got = [], closed = new Promise(r => ws.on('close', r)); ws.on('message', m => got.push(m)); await new Promise(r => ws.on('open', r));
  ws.send('hello é'); ws.send('x'.repeat(200000)); ws.send('bye'); const code = await closed; assert.deepEqual(got, ['echo:hello é', 'big:200000', 'echo:bye']); assert.equal(code, 4001); wss.close();
});

test('start with Windows: one small file in the Startup folder, off deletes it, awkward folder names are safe', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), A = require('../helper.js'), dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hdstart-')), 'Startup');
  assert.equal(A.startsWithWindows(dir), false); assert.equal(A.autostart(true, { dir, exe: 'C:\\Hotel & Co 100%\\HotelDeskCardHelper.exe', packed: true }), true); assert.equal(A.startsWithWindows(dir), true);
  const f = path.join(dir, fs.readdirSync(dir)[0]), txt = fs.readFileSync(f, 'utf8'); assert.equal(fs.readdirSync(dir).length, 1);
  assert.equal(txt, '@echo off\r\nstart "Hotel Desk Card Helper" /min "C:\\Hotel & Co 100%%\\HotelDeskCardHelper.exe"\r\n'); assert.ok(!/token|pair/i.test(txt), 'no secret in it');
  A.autostart(true, { dir, exe: 'C:\\node.exe', packed: false, script: 'C:\\h\\helper.js' }); assert.match(fs.readFileSync(f, 'utf8'), /"C:\\node\.exe" "C:\\h\\helper\.js"/);
  assert.equal(A.autostart(false, { dir }), false); assert.equal(A.startsWithWindows(dir), false); A.autostart(false, { dir });
  assert.match(A.startupDir({ APPDATA: 'X' }), /Startup$/); assert.equal(A.startupDir({}), '');
});
