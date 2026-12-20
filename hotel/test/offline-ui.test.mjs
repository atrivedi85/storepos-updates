// Hotel Desk: the offline bar and the waiting list in a pretend browser (jsdom). hotel/app/offcore.js + offline.js. Made-up data.
// Runs by itself:  NODE_PATH=/opt/npm-tools/node_modules node --no-warnings hotel/test/offline-ui.test.mjs "$PWD"
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const repo = process.argv[2] || process.cwd(); const require = createRequire('/opt/npm-tools/node_modules/'); const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><body><div id="app"></div><div id="modal"></div></body>', { runScripts: 'dangerously', url: 'https://trivedipos.com/hotel/' }); const w = dom.window;
const sent = []; w.__sent = sent; w.__fail = false; w.__log = [];
w.eval(`const S0 = { me: { email: 'maid@example.com', role: 'hk', name: 'Mia' }, config: { bdate: '2026-12-20', name: 'Demo Inn', rooms: [{ no: '101', type: 'NK' }] }, roomstate: { '101': { cond: 'D', dirtyAt: 50 } } };
  var S = S0, view = {}; var esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); var dshort = d => d; var toast = m => __log.push(m); var render = () => __log.push('render'); var refresh = async () => {};
  var api = async (p, b) => { if (__fail) { const e = new Error('No internet connection.'); e.offline = true; throw e; } __sent.push(b); return b && b.op === 'hkMark' && b.a.room === '101' ? { ok: true, applied: false, status: 'clean', by: 'Dee Desk', at: new Date(2026, 11, 20, 10, 42).getTime() } : { ok: true, applied: true }; };`);
for (const f of ['offcore.js', 'offline.js']) { const s = w.document.createElement('script'); s.textContent = fs.readFileSync(path.join(repo, 'hotel/app', f), 'utf8'); w.document.body.appendChild(s); }
const bar = () => w.document.getElementById('offbar'); let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const run = code => w.eval(code); const wait = ms => new Promise(r => setTimeout(r, ms));

await t('online: no bar', () => assert.equal(bar(), null));
await t('connection lost: the bar says offline and when the saved copy is from', async () => {
  run('OFFS.savedAt = new Date(2026, 11, 20, 10, 42).getTime(); offDown();'); assert.ok(bar()); assert.equal(bar().querySelector('.offl').textContent.trim(), 'Offline — showing the last saved copy from 10:42 AM'); assert.ok(w.document.body.classList.contains('offline'));
});
await t('a room change while offline waits, the bar counts it, and the screen shows the new word at once', async () => {
  const r = await run("offQueue('hkMark', { room: '101', status: 'cleaning' })"); assert.equal(r.queued, true);
  assert.equal(bar().querySelector('.offl').textContent.trim(), 'Offline — showing the last saved copy from 10:42 AM · 1 change waiting to send');
  assert.deepEqual([run('S.roomstate["101"].cond'), run('S.roomstate["101"].stage'), run('S.roomstate["101"].queued')], ['D', 'cleaning', true]);
  await run("offQueue('hkMark', { room: '101', status: 'clean' })"); assert.match(bar().textContent, /1 change waiting to send/, 'the newest change for a room replaces the older one');
  await run("offQueue('hkDamageAdd', { room: '101', note: 'Lamp broken' })"); assert.match(bar().textContent, /2 changes waiting to send/);
});
await t('things that need the internet say so in plain words; room status and damage reports are allowed', () => {
  assert.equal(run("offQueueable('roomCond') && offQueueable('hkMark') && offQueueable('hkDamageAdd')"), true); assert.equal(run("offQueueable('checkIn') || offQueueable('postPayment') || offQueueable('resSave')"), false);
  assert.match(run("offNeedsNet('checkIn').message"), /^You are offline\. This needs the internet\./);
});
await t('connection back: the waiting changes are sent in order, the one the server already had newer is reported, the bar goes', async () => {
  run('__fail = false; offUp();'); await wait(150);
  assert.deepEqual(sent.map(x => x.op + ':' + x.a.room), ['hkMark:101', 'hkDamageAdd:101']); assert.equal(sent[0].a.seen, 50); assert.equal(sent[0].a.queued, true); assert.equal(sent[0].a.status, 'clean');
  assert.equal(run('OFFS.q.length'), 0); const note = bar().querySelector('.offn'); assert.ok(note, 'the person is told'); assert.match(note.textContent, /Room 101: Dee Desk already changed it to Clean at 10:42 AM, so that was kept\. Your change to Clean was not saved\./);
  assert.equal(bar().querySelector('.offl'), null); bar().querySelector('.offn button').click(); await wait(10); assert.equal(bar(), null);
});
await t('if the connection drops again while sending, the rest stays in the list', async () => {
  run("OFFS.down = true; OFFS.q = []; __sent.length = 0;"); await run("offQueue('hkMark', { room: '101', status: 'dirty' })"); run('__fail = true; offUp();'); await wait(150);
  assert.equal(run('OFFS.q.length'), 1, 'nothing was lost'); assert.equal(sent.length, 0);
});
console.log('offline-ui tests: ' + n + ' groups ALL PASSED'); export const count = n;
