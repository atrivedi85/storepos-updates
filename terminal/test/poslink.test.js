'use strict';
// Tests for terminal/poslink.js against the pretend PAX terminal (terminal/test/mock-pax-terminal.js).
// Run:  node --test terminal/test/poslink.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const P = require('../poslink.js');
const { startMock } = require('./mock-pax-terminal.js');

const US = '\x1f';
const base = 33000 + Math.floor(Math.random() * 1500) * 4;
const sent = (m, cmd, ref) => m.state.log.filter(x => x.cmd === cmd && !x.naked && (!ref || (x.f[5] || '').split(US)[0] === ref));
const mk = (m, over) => { const r = P.createRunner(Object.assign({ lookupDelayMs: 60, ackMs: 400 }, over)); return (op, q) => r.run(Object.assign({ op, ip: '127.0.0.1', port: m.port, version: '1.28', timeoutSec: 30 }, q)); };
const FORBIDDEN = ['41601234', 'track', 'pin', 'raw', 'pan'];
const clean = r => { const j = JSON.stringify(r).toLowerCase(); for (const w of FORBIDDEN) assert.ok(!j.includes(w), 'result must not contain ' + w + ': ' + j); };

test('frames: LRC is the XOR of everything after STX up to ETX; the reader splits ACK, frames and a bad LRC', () => {
  const f = P.paxFrame(['A00', '1.28']);
  assert.equal(f[0], 2); assert.equal(f[f.length - 2], 3);
  let x = 0; for (const b of f.subarray(1, f.length - 1)) x ^= b; assert.equal(x, f[f.length - 1]); assert.equal(P.paxLrc(f.subarray(1, f.length - 1)), f[f.length - 1]);
  const fr = P.paxFrame(['0', 'A01', '1.28', '000000', 'OK']);
  const r = new P.PaxReader(); let ev = r.push(Buffer.concat([Buffer.from([6]), fr.subarray(0, 4)]));
  ev = ev.concat(r.push(Buffer.concat([fr.subarray(4), Buffer.from([4, 0x15])])));
  assert.deepEqual(ev.map(e => e.t), ['ack', 'frame', 'eot', 'nak']); assert.ok(ev[1].ok);
  const bad = Buffer.from(fr); bad[bad.length - 1] ^= 1; assert.equal(new P.PaxReader().push(bad)[0].ok, false);
  assert.equal(P.paxRef('ab c#12345678901234567890'), 'abc1234567890123');
});

test('response codes', () => {
  assert.equal(P.paxCodeInfo('000002').partial, true); assert.equal(P.paxCodeInfo('100002').cancelled, true); assert.equal(P.paxCodeInfo('000100').declined, true);
  assert.equal(P.paxCodeInfo('100009').unknown, true); assert.equal(P.paxCodeInfo('100511').busy, true);
});

test('hotel results keep only the allowed fields and never a card number', () => {
  const o = P.toHotelResult({ ok: true, approvedCents: 1500, brand: 'VISA', last4: '4160123412345103', entry: 'TAP', authCode: 'AB12-34', tranNo: '17', raw: { MASKED_PAN: '4160123412345103' }, track2: '4160=2512', pin: '1234', aid: 'A000' }, { ref: 'F7-ab12', op: 'sale' });
  assert.deepEqual(Object.keys(o).sort(), ['approvedCents', 'authCode', 'brand', 'ecr', 'entry', 'last4', 'message', 'op', 'status', 'tranNo']);
  assert.equal(o.last4, '5103'); assert.equal(o.authCode, 'AB1234'); assert.equal(o.status, 'approved');
});

test('PAX driver against the pretend terminal', async () => {
  const m = await startMock({ port: base, delayMs: 100 }), run = mk(m);
  try {
    let r = await run('test'); assert.equal(r.status, 'ok', r.message); assert.equal(r.model, 'A35'); assert.equal(r.serial, 'MOCKPAX0001'); assert.equal(sent(m, 'A00')[0].f[1], '1.28'); clean(r);

    r = await run('sale', { cents: 1500, ref: 'R1' });
    assert.equal(r.status, 'approved', r.message); assert.equal(r.approvedCents, 1500); assert.equal(r.last4, '5103'); assert.equal(r.brand, 'VISA'); assert.equal(r.entry, 'TAP'); assert.ok(r.authCode.startsWith('TAS')); assert.ok(r.tranNo); assert.equal(r.ecr, 'R1'); clean(r);
    const q = sent(m, 'T00', 'R1')[0]; assert.equal(q.f[2], '01'); assert.equal(q.f[3], '1500'); assert.equal(q.f[5], 'R1' + US + 'R1');
    for (const x of m.state.log.filter(x => x.cmd === 'T00')) assert.equal((x.f[3] || '').indexOf(US), -1, 'amount info is only the amount');

    r = await run('sale', { cents: 1013, ref: 'N1' }); assert.equal(r.status, 'declined'); assert.equal(r.approvedCents, 0); assert.equal(r.authCode, undefined);
    r = await run('sale', { cents: 1051, ref: 'P1' }); assert.equal(r.status, 'partial'); assert.equal(r.approvedCents, 525); clean(r);
    r = await run('sale', { cents: 1066, ref: 'U1' }); assert.equal(r.status, 'cancelled');
    r = await run('sale', { cents: 1045, ref: 'U2' }); assert.equal(r.status, 'error'); assert.match(r.message, /did not finish/);
    r = await run('sale', { cents: 1055, ref: 'U3' }); assert.equal(r.status, 'unknown'); assert.match(r.message, /terminal/i);

    const s = await run('sale', { cents: 900, ref: 'V1' }); assert.equal(s.status, 'approved');
    r = await run('void', { tranNo: s.tranNo, ref: 'V1v' }); assert.equal(r.status, 'approved', r.message);
    const vq = sent(m, 'T00', 'V1v')[0]; assert.equal(vq.f[2], '16'); assert.equal(vq.f[3], ''); assert.equal(vq.f[5].split(US)[3], s.tranNo);
    r = await run('void', { tranNo: s.tranNo, ref: 'V1w' }); assert.notEqual(r.status, 'approved'); assert.match(r.message, /already voided/i);
    r = await run('void', { ref: 'V9' }); assert.equal(r.status, 'error');

    r = await run('refund', { cents: 1000, ref: 'F1' }); assert.equal(r.status, 'approved', r.message); assert.equal(sent(m, 'T00', 'F1')[0].f[2], '02');

    r = await run('lookup', { ref: 'R1' }); assert.equal(r.status, 'approved'); assert.equal(r.approvedCents, 1500); clean(r);
    const q2 = m.state.log.filter(x => x.cmd === 'R02').pop(); assert.equal(q2.f[8], 'R1');
    r = await run('lookup', { ref: 'N1' }); assert.equal(r.status, 'declined');
    r = await run('lookup', { ref: 'NOPE' }); assert.equal(r.notFound, true); assert.notEqual(r.status, 'approved');

    r = await run('batch'); assert.equal(r.status, 'ok', r.message); assert.equal(r.batchNo, '78'); assert.ok(r.batchCount >= 2 && r.batchTotalCents > 0);
    const old = await run('void', { tranNo: '1', ref: 'V7' }); assert.notEqual(old.status, 'approved', 'a payment in a closed batch cannot be voided');
  } finally { await m.close(); }
});

test('the same ECR reference is sent to the terminal only once (a second ask gets the same answer)', async () => {
  const m = await startMock({ port: base + 4, delayMs: 300 }), run = mk(m);
  try {
    const a = run('sale', { cents: 2000, ref: 'IDEM1' }), b = run('sale', { cents: 2000, ref: 'IDEM1' });
    const [ra, rb] = await Promise.all([a, b]); assert.equal(ra.status, 'approved'); assert.deepEqual(ra, rb);
    const rc = await run('sale', { cents: 2000, ref: 'IDEM1' }); assert.deepEqual(rc, ra);
    assert.equal(sent(m, 'T00', 'IDEM1').length, 1);
    const nr = await run('sale', { cents: 2000 }); assert.equal(nr.status, 'error', 'a money request without an ECR reference is refused');
  } finally { await m.close(); }
});

test('one request at a time per terminal; cancel is allowed while busy', async () => {
  const m = await startMock({ port: base + 8, delayMs: 5000 }), run = mk(m);
  try {
    const p = run('sale', { cents: 2000, ref: 'C1' }); await new Promise(r => setTimeout(r, 300));
    const second = await run('sale', { cents: 100, ref: 'C2' }); assert.equal(second.busy, true); assert.equal(second.status, 'error'); assert.equal(sent(m, 'T00', 'C2').length, 0);
    const t0 = Date.now(); const c = await run('cancel', { ref: 'C1' }); assert.equal(c.status, 'ok', c.message);
    const r = await p; assert.equal(r.status, 'cancelled'); assert.ok(Date.now() - t0 < 2500);
    assert.ok(m.state.log.some(x => x.cmd === 'A14')); assert.equal(sent(m, 'T00', 'C1').length, 1);
  } finally { await m.close(); }
});

test('never send a card payment twice: dropped link, no answer, no answer but approved', async () => {
  const m = await startMock({ port: base + 12, delayMs: 100 });
  try {
    let r = await mk(m)('sale', { cents: 1077, ref: 'DR1' }); assert.equal(r.status, 'approved', r.message); assert.equal(r.recovered, true); assert.equal(r.approvedCents, 1077); assert.ok(r.tranNo);
    assert.equal(sent(m, 'T00', 'DR1').length, 1); assert.ok(m.state.log.some(x => x.cmd === 'R02' && x.f[8] === 'DR1'));
    r = await mk(m)('sale', { cents: 1078, ref: 'DR2' }); assert.equal(r.status, 'unknown'); assert.match(r.message, /terminal screen/i);
    assert.equal(sent(m, 'T00', 'DR2').length, 1); assert.ok(m.state.log.some(x => x.cmd === 'A14')); assert.equal(m.state.log.filter(x => x.cmd === 'R02' && x.f[8] === 'DR2').length, 3, 'three lookups');
    const t0 = Date.now(); r = await mk(m)('sale', { cents: 1088, ref: 'HG1', timeoutSec: 1 }); assert.equal(r.status, 'unknown'); assert.ok(Date.now() - t0 < 12000); assert.equal(sent(m, 'T00', 'HG1').length, 1);
    r = await mk(m)('sale', { cents: 1089, ref: 'HG2', timeoutSec: 1 }); assert.equal(r.status, 'approved', r.message); assert.equal(r.recovered, true); assert.equal(sent(m, 'T00', 'HG2').length, 1);
  } finally { await m.close(); }
});

test('a damaged request (NAK) is sent again and charged once; a damaged answer (bad LRC) is asked for again', async () => {
  const m = await startMock({ port: base + 16, delayMs: 80 }), run = mk(m);
  try {
    let r = await run('sale', { cents: 1098, ref: 'NK1' }); assert.equal(r.status, 'approved', r.message); assert.equal(sent(m, 'T00', 'NK1').length, 1); assert.ok(m.state.log.filter(x => x.naked).length >= 1);
    r = await run('sale', { cents: 1097, ref: 'BL1' }); assert.equal(r.status, 'approved', r.message); assert.equal(sent(m, 'T00', 'BL1').length, 1); assert.ok(m.state.registerNaks >= 1);
  } finally { await m.close(); }
});

test('a terminal that never acknowledges: unknown, the payment is not repeated', async () => {
  const seen = []; const srv = net.createServer(s => { s.on('data', d => seen.push(d.toString('latin1'))); s.on('error', () => {}); });
  await new Promise(r => srv.listen(base + 20, '127.0.0.1', r));
  try {
    const m = { port: base + 20 }; const r = await mk(m)('sale', { cents: 1000, ref: 'NA1' });
    assert.equal(r.status, 'unknown', r.message); const sales = seen.filter(t => t.includes('T00')); assert.equal(sales.length, 1, 'the sale went out once');
    assert.ok(seen.some(t => t.includes('A14')), 'cancel sent on a new connection'); assert.ok(seen.filter(t => t.includes('R02')).length >= 3);
  } finally { srv.close(); }
});

test('split answers are joined; unreachable terminal is an error, not unknown; no IP', async () => {
  const m = await startMock({ port: base + 24, delayMs: 50, split: 37 });
  try { const r = await mk(m)('sale', { cents: 2500, ref: 'MP1' }); assert.equal(r.status, 'approved', r.message); assert.equal(r.last4, '5103'); } finally { await m.close(); }
  const run = mk({ port: base + 90 }); let r = await run('sale', { cents: 100, ref: 'UN1' }); assert.equal(r.status, 'error'); assert.equal(r.unreachable, true); assert.match(r.message, /Could not connect/);
  r = await P.createRunner().run({ op: 'test', ip: '', port: 10009 }); assert.equal(r.status, 'error'); assert.match(r.message, /IP/);
  r = await mk({ port: base + 90 })('sale', { cents: 0, ref: 'Z1' }); assert.equal(r.status, 'error');
});
