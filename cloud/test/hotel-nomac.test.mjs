// Hotel Desk never uses the Mac: everything goes to the AI PC (the RTX 5080). The real Worker, a stand-in AI PC (program version 3 and version 4)
// on the real /api/ai-pc WebSocket, and a stand-in Mac that is connected and waiting the whole time and must never be given anything.
// Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/hotel-nomac.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
import { studioRpc, studioOnline } from '../src/studio.js';
const { WebSocket: WS } = createRequire('/opt/npm-tools/node_modules/')('ws');
const { viaLedger } = await import('../src/hotel-ai.js');
const SC = await import('../src/hotel-setupchat.js');
const { jobsFor } = await import('../src/ledger-load.js');

let h, L, D, owner, H, pc = null, mac = true, asked = [], macGot = [];
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const AIKEY = crypto.randomBytes(32).toString('hex'), MACKEY = crypto.randomBytes(32).toString('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jpeg = n => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, n)]).toString('base64');
const which = img => Buffer.from(img, 'base64')[10];
const ROOMS = []; for (const f of [1, 2]) for (let i = 1; i <= 13; i++) ROOMS.push(f * 100 + i + ' ' + ['KING NS', 'QUEEN NS', '2 QUEEN SM'][i % 3]);
const PIECES = [[0, 8], [4, 12], [8, 16], [12, 20], [16, 26], [0, 4], [0, 12], [20, 26]];

function connectPc(version) {
  return new Promise(res => {
    const ws = pc = new WS(h.url.replace('http', 'ws') + '/api/ai-pc?key=' + AIKEY);
    const status = { ok: true, version, hasText: true, hasVision: true, pdfstudioScan: true, reply: true, ...(version === 4 ? { copyList: true } : {}) };
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'status', status })); setTimeout(res, 100); });
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString()); if (m.t !== 'job') return; asked.push(m);
      const done = result => ws.send(JSON.stringify({ t: 'done', id: m.id, result }));
      if (m.path === '/api/ai/copy-list' && version === 4) done({ text: ROOMS.slice(...PIECES[which(m.body.image)]).join('\n'), cut: false });
      else if (m.path === '/api/ai/pdfstudio/scan') done({ title: '', summary: '', review: '', fields: ROOMS.slice(...PIECES[which(m.body.image)]).map(r => ({ label: r.split(' ')[0], value: r.split(' ').slice(1).join(' ') })) });
      else if (m.path === '/api/ai/ask') done({ answer: '{"changes":[]}' });
      else if (m.path === '/api/ai/reply') done({ reply: 'Yes.' });
      else ws.send(JSON.stringify({ t: 'done', id: m.id, error: 'This AI PC does not know ' + m.path + '.' }));
    });
  });
}
const closePc = async () => { if (pc) pc.close(); pc = null; await sleep(150); };
// the stand-in Mac: waits for work the way the real Mac program does, and writes down anything it is given
async function macLoop() {
  while (mac) {
    try {
      const r = await fetch(h.url + '/api/studio-agent/poll', { method: 'POST', headers: { 'x-studio-key': MACKEY, 'x-ld': '1' }, body: JSON.stringify({ version: '1', ai: { models: [{ name: 'sample-vl:30b', size: 1 }] } }), signal: AbortSignal.timeout(1500) });
      if (r.status === 200) macGot.push(r.headers.get('x-studio-req'));
    } catch (e) { /* the wait ran out: ask again */ }
  }
}
class B {
  constructor() { this.jar = {}; }
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(h.url + path, { method, headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const m = /^([a-z_]+)=([^;]*)/.exec(c); if (m && m[2]) this.jar[m[1]] = m[2]; }
    let data = {}; try { data = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, data };
  }
  async ok(method, path, body) { const r = await this.call(method, path, body); assert.equal(r.status, 200, path + ' ' + JSON.stringify(r.data)); return r.data; }
}
const chat = a => owner.ok('POST', '/hotel/api/op', { op: 'setupChat', a });

before(async () => {
  h = await start(); await fetch(h.url + '/api/setup-needed'); L = h.inst('ledger|main');
  const C = L.cfg(); C.aiKeyHash = sha(AIKEY); C.studioKeyHash = sha(MACKEY); L.setCfg(C);
  await fetch(h.url + '/hotel/api/auth/setup-needed'); D = h.inst('hotel|directory').dir;
  const u = { email: 'boss@seller.com', name: 'Seller', role: 'master', hotel: '', created: Date.now() }; D.setPw(u, 'masterpass1'); D.saveUser(u);
  const master = new B(); await master.ok('POST', '/hotel/api/auth/login', { email: 'boss@seller.com', password: 'masterpass1' });
  H = (await master.ok('POST', '/hotel/api/master/hotelSave', { name: 'Sample Inn', ownerName: 'Olive', ownerEmail: 'olive@sample.com' })).id;
  const o = D.user('olive@sample.com'); D.setPw(o, 'ownerpassword1'); D.saveUser(o);
  owner = new B(); await owner.ok('POST', '/hotel/api/auth/login', { email: 'olive@sample.com', password: 'ownerpassword1' });
  await owner.ok('POST', '/hotel/api/account/privacyAck', {}); await owner.ok('GET', '/hotel/api/state'); await owner.ok('POST', '/hotel/api/op', { op: 'aiConsent', a: { on: true } });
  macLoop(); for (let i = 0; i < 60 && !studioOnline(L, 'mac'); i++) await sleep(50);
});
after(async () => { mac = false; try { pc && pc.close(); } catch (e) { /* closed */ } await sleep(1600); h.close(); });

test('the stand-in Mac is really connected and would be seen if anything reached it', async () => {
  assert.ok(studioOnline(L, 'mac')); const n = macGot.length;
  studioRpc(L, 'ai_models', {}, null, 'mac').catch(() => {});
  for (let i = 0; i < 60 && macGot.length === n; i++) await sleep(50);
  assert.equal(macGot.length, n + 1); macGot.length = 0;
});

for (const version of [3, 4]) test('AI PC version ' + version + ': a photo of 26 rooms, through the real website, end to end', async () => {
  await closePc(); asked = []; await connectPc(version);
  const way = (await chat({ act: 'photo', way: 'check', consent: true })).way; assert.equal(way, version === 4 ? 'copy' : 'strips');
  const got = [], n = version === 4 ? 2 : PIECES.length;
  for (let i = 0; i < n; i++) { const r = await chat({ act: 'photo', image: jpeg(version === 4 ? 4 : i), consent: true, ...(version === 3 ? { way: 'strips' } : {}) }); assert.ok(!r.failed, r.failed); got.push(r.lines); }
  if (version === 4) got.length = 0, got.push(ROOMS.join('\n'), ROOMS.join('\n'));
  const j = await chat({ act: 'read', list: got.join('\n---\n'), twice: version === 3 ? 'strips' : 'copy', changes: [], answers: {} });
  assert.match(j.notes.join(' '), /I read 26 rooms/); assert.equal(new Set(j.changes.flatMap(c => c.nos || [])).size, 26);
  assert.deepEqual([...new Set(asked.map(m => m.path))], [version === 4 ? '/api/ai/copy-list' : '/api/ai/pdfstudio/scan']);
  assert.ok(asked.every(m => m.urgent === true), 'a hotel job says it is urgent');
  if (version === 3) assert.ok(asked.every(m => m.body.task === 'extract' && !('hint' in m.body)));
  assert.equal(macGot.length, 0, 'nothing reached the Mac');
});

test('every other kind Hotel Desk can ask for goes to the AI PC or nowhere, also with the AI PC off', async () => {
  const call = viaLedger(h.env, 'hotelK'), all = [['listStatus', {}], ['list', { image: jpeg(0), prompt: 'Copy the list.' }], ['vision', { image: jpeg(0) }], ['text', { question: 'hi' }], ['reply', { convo: 'Guest: hi', facts: '' }], ['transcribeStatus', {}], ['transcribe', { audio: 'AAAA' }]];
  for (const version of [4, 3, 0]) {
    await closePc(); if (version) await connectPc(version);
    for (const [kind, body] of all) { try { await call(kind, body); } catch (e) { assert.ok(e.code >= 400 && e.code < 600, kind + ' ' + e.message); } }
  }
  assert.equal((await call('listStatus', {})).way, 'off');
  await assert.rejects(() => call('list', { image: jpeg(0), prompt: 'Copy' }), e => e.off === true);
  assert.equal((await chat({ act: 'photo', way: 'check', consent: true })).way, 'off');
  assert.equal((await chat({ act: 'photo', image: jpeg(0), consent: true })).failed, SC.PC_OFF + ' (I could not read the photo.)');
  assert.equal(macGot.length, 0, 'nothing reached the Mac');
  const log = L.rows('SELECT line FROM log').map(x => x.line).join('\n'); assert.match(log, /hotel AI .* list/); assert.ok(!log.includes('KING NS') && !log.includes(jpeg(0).slice(40, 120)), 'neither the picture nor what was read is logged');
});

// Set-up AI helpers (Dec 30 2026, hotel-setupread.js): a photo of a price list or a tax notice, and "which column is which" for an import
for (const version of [4, 3]) test('AI PC version ' + version + ': the set-up helpers (price list, tax notice, import columns) use the AI PC only', async () => {
  await closePc(); asked = []; macGot.length = 0; await connectPc(version);
  assert.equal((await chat({ act: 'helpState' })).pc, version === 4 ? 'copy' : 'strips');
  for (const kind of ['rates', 'taxes']) { const r = await chat({ act: 'sheet', kind, image: jpeg(0), consent: true }); assert.ok(!r.failed, r.failed); assert.equal(typeof r.lines, 'string'); }
  const imp = await chat({ act: 'importHelp', kind: 'guests', headers: ['Guest Group', 'Tier Level'], shapes: ['word', 'word'], map: {}, ask: true }); assert.equal(imp.asked, true);
  assert.deepEqual([...new Set(asked.map(m => m.path))], [version === 4 ? '/api/ai/copy-list' : '/api/ai/pdfstudio/scan', '/api/ai/ask']);
  if (version === 4) assert.ok(asked.filter(m => m.path === '/api/ai/copy-list').every(m => m.body.prompt.length <= 1500 && /Copy only what is printed/.test(m.body.prompt)), 'the request fits the job the PC already has');
  if (version === 3) assert.ok(asked.filter(m => m.path === '/api/ai/pdfstudio/scan').every(m => m.body.task === 'extract' && m.body.hint.length <= 900));
  const ask = asked.find(m => m.path === '/api/ai/ask'); assert.ok(ask.body.question.length <= 1000, 'the whole question reaches the model (the PC keeps 1,000 characters)'); assert.match(ask.body.context, /"Guest Group" \(word\)/);
  assert.ok(asked.every(m => m.urgent === true)); assert.equal(macGot.length, 0, 'nothing reached the Mac');
  await closePc(); assert.equal((await chat({ act: 'helpState' })).pc, 'off'); assert.match((await chat({ act: 'sheet', kind: 'rates', image: jpeg(0), consent: true })).failed, /^The AI PC is off/); assert.equal(macGot.length, 0);
});

test('a PC that still has version 3 is told apart: copying a whole list asks for the update', async () => {
  await closePc(); await connectPc(3);
  await assert.rejects(() => viaLedger(h.env, 'hotelV')('list', { image: jpeg(0), prompt: 'Copy' }), e => e.update === true);
});

test('the busy gauge shows the job the PC says it took, then the front desk ahead of other waiting work', () => {
  const at = (path, app, extra) => ({ path, app, user: 'u', conn: 0, ...extra }), ai = { conn: 0, pending: new Map([['a', at('/api/ai/statement-page', '')], ['b', at('/api/ai/categorize', '')], ['c', at('/api/ai/ask', 'hotel')]]) };
  assert.deepEqual(jobsFor(ai, 'u').jobs.map(j => j.kind), ['statement', 'sort', 'ask'], 'version 3 says nothing: in the order sent');
  ai.pending.get('a').started = true;
  assert.deepEqual(jobsFor(ai, 'u').jobs.map(j => j.kind), ['statement', 'ask', 'sort']);
});
