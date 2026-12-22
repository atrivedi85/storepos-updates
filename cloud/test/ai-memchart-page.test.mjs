// Smoke test for TrivediAI charts and the Memory panel (Dec 19 2026): runs the REAL cloud/site/ai page (index.html + charts.js + memory.js + app.js)
// in jsdom with a pretend server and uses it like a person. Needs jsdom (locally: npm install --prefix /opt/npm-tools jsdom@24).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { JSDOM, VirtualConsole } = createRequire('/opt/npm-tools/node_modules/')('jsdom');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const site = f => fs.readFileSync(path.join(root, 'cloud/site/ai', f), 'utf8');
const html = site('index.html'), SCRIPTS = ['charts.js', 'memory.js', 'app.js'].map(site);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(25); } return false; };
const BAR = { type: 'bar', title: 'Sales by month', labels: ['Jan', 'Feb', 'Mar'], series: [{ name: 'Sales', values: [1200, 1500, 900] }] };
const blk = o => '```chart\n' + (typeof o === 'string' ? o : JSON.stringify(o)) + '\n```';

async function openPage(answer, opts = {}) {
  const errors = [], calls = [], blobs = [];
  const onRej = e => errors.push('unhandledRejection: ' + (e && e.message || e)), onExc = e => errors.push('uncaughtException: ' + (e && e.message || e));
  process.on('unhandledRejection', onRej); process.on('uncaughtException', onExc);
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  const dom = new JSDOM(html.replace(/<script src="[^"]*"><\/script>/g, ''), { url: 'https://trivedipos.com/ai/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window; let facts = [{ id: 'f1', fact: 'Our hotel has 55 rooms', made: 1 }, { id: 'f2', fact: 'I like short answers', made: 2 }], on = true;
  const reply = (obj, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
  w.fetch = (url, o = {}) => {
    const u = String(url), method = o.method || 'GET', body = o.body ? JSON.parse(o.body) : null; calls.push({ method, url: u, body });
    if (u.startsWith('/api/tai/status')) return reply({ can: true, name: 'tester', online: true, ready: true, models: [{ name: 'qwen:latest' }], media: false, ad: false, doc: false });
    if (u.startsWith('/api/tai/chats/save')) return reply({ ok: true });
    if (u.startsWith('/api/tai/chats')) return reply({ chats: [], projects: [] });
    if (u.startsWith('/api/tai/ask')) return reply({ id: 'a1', model: 'qwen:latest' });
    if (u.startsWith('/api/tai/part')) return reply(answer);
    if (u.startsWith('/api/tai/sched')) { if (method === 'POST' && u === '/api/tai/sched') { calls.push({ sched: body }); return reply({ task: { id: 's1', title: 'weather', prompt: body.prompt, repeat: body.repeat, time: body.time, day: '', date: '', tz: body.tz, when: 'every weekday at 7:00 AM', chat: body.chat, proj: '', paused: false, next: Date.UTC(2026, 11, 21, 13), last: 0, note: '', running: false, finished: false, email: false } }); } return reply({ tasks: [], unread: [], max: 10 }); }   // scheduled tasks (Dec 19 2026)
    if (u === '/api/tai/memory') return reply({ on, max: 100, facts });
    if (u === '/api/tai/memory/switch') { on = body.on; return reply({ on }); }
    if (u === '/api/tai/memory/save') { if (/pin/i.test(body.fact)) return reply({ error: 'I do not keep a password or secret code in memory.' }, 400); if (body.id) { facts = facts.map(f => (f.id === body.id ? { ...f, fact: body.fact } : f)); return reply({ fact: { id: body.id, fact: body.fact } }); } facts.push({ id: 'n' + facts.length, fact: body.fact, made: 3 }); return reply({ fact: facts[facts.length - 1] }); }
    if (u === '/api/tai/memory/delete') { facts = facts.filter(f => f.id !== body.id); return reply({ ok: true }); }
    if (u === '/api/tai/memory/clear') { facts = []; return reply({ ok: true }); }
    return reply({ error: 'not pretended: ' + u }, 404);
  };
  w.addEventListener('error', e => errors.push('window error: ' + e.message));
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  w.URL.createObjectURL = b => { blobs.push(b); return 'blob:x'; }; w.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () { calls.push({ download: this.download }); };
  w.confirm = () => true; w.alert = m => errors.push('alert: ' + m);
  for (const s of SCRIPTS) w.eval(s);
  assert.ok(await until(() => w.document.querySelector('#q') && w.document.querySelector('#send')), 'the chat page did not appear');
  const ask = text => { w.document.querySelector('#q').value = text; w.document.querySelector('#send').click(); };
  const close = () => { process.off('unhandledRejection', onRej); process.off('uncaughtException', onExc); w.close(); };
  return { w, errors, calls, blobs, ask, close, doc: w.document, thread: () => w.document.querySelector('#thread').textContent, facts: () => facts };
}

test('chart: a bar chart is drawn as an SVG with one bar per value, a title, a tooltip on hover, and download buttons', async () => {
  const p = await openPage({ text: 'Here you go.\n\n' + blk(BAR) + '\n\nJanuary and February were best.', next: 1, done: true });
  try {
    p.ask('chart my sales');
    assert.ok(await until(() => p.doc.querySelector('.chart svg')), 'no chart appeared — thread: ' + p.thread().slice(0, 200));
    const svg = p.doc.querySelector('.chart svg');
    assert.equal(svg.querySelectorAll('rect.chm').length, 3); assert.match(svg.textContent, /Sales by month/); assert.match(svg.textContent, /Jan/);
    assert.equal(p.doc.querySelector('.chart [role="img"]') !== null, true, 'the picture has a text description');
    assert.match(p.doc.querySelector('.chsr').textContent, /1500/, 'screen readers get the numbers as a table');
    assert.ok(!/```chart|"labels"/.test(p.thread().replace(/\s+/g, ' ').split('Download')[0].replace(/Sales by month[\s\S]*/, '')), 'the raw JSON is not shown');
    const bar = svg.querySelectorAll('rect.chm')[1]; bar.dispatchEvent(new p.w.MouseEvent('mouseover', { bubbles: true }));
    const tip = p.doc.querySelector('.chtip'); assert.ok(tip && !tip.hidden); assert.equal(tip.textContent, 'Feb: 1,500');
    p.doc.body.dispatchEvent(new p.w.MouseEvent('mouseover', { bubbles: true })); assert.ok(p.doc.querySelector('.chtip').hidden, 'tooltip goes away');
    assert.deepEqual([...p.doc.querySelectorAll('[data-chact]')].map(b => b.textContent), ['Download PNG', 'Download CSV']);
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});

test('chart: line and pie charts draw; Download CSV gives the numbers; Download PNG makes a picture from the SVG', async () => {
  const line = { type: 'line', title: 'Rooms sold', labels: ['Mon', 'Tue', 'Wed'], series: [{ name: 'Evansville', values: [30, 42, 38] }, { name: 'North', values: [20, 25, 31] }] };
  const pie = { type: 'pie', title: 'Where guests book', labels: ['Direct', 'Booking.com', 'Expedia'], series: [{ name: 'Share', values: [50, 30, 20] }] };
  const p = await openPage({ text: blk(line) + '\n\n' + blk(pie), next: 1, done: true });
  try {
    p.ask('charts');
    assert.ok(await until(() => p.doc.querySelectorAll('.chart').length === 2));
    const [l, pi] = p.doc.querySelectorAll('.chart');
    assert.equal(l.querySelectorAll('polyline').length, 2); assert.equal(l.querySelectorAll('circle.chm').length, 6); assert.match(l.textContent, /Evansville/);
    assert.equal(pi.querySelectorAll('path.chm').length, 3); assert.match(pi.querySelector('path.chm').dataset.ctip, /Direct: 50 \(50\.0%\)/);
    l.querySelector('[data-chact="csv"]').click();
    assert.ok(p.calls.some(c => c.download === 'Rooms-sold.csv'), 'CSV was offered for download');
    const csv = await new Promise(r => { const fr = new p.w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(p.blobs[p.blobs.length - 1]); });
    assert.equal(csv.replace(/^\ufeff/, ''), 'Label,Evansville,North\r\nMon,30,20\r\nTue,42,25\r\nWed,38,31\r\n');
    // PNG: jsdom has no canvas, so stand in for the browser's image + canvas; the point is the SVG is what gets drawn
    let drawn = null; p.w.Image = class { set src(v) { setTimeout(() => this.onload && this.onload(), 0); } };
    p.w.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, drawImage(img) { drawn = img; } }); p.w.HTMLCanvasElement.prototype.toBlob = function (cb) { cb(new p.w.Blob(['png'], { type: 'image/png' })); };
    pi.querySelector('[data-chact="png"]').click();
    assert.ok(await until(() => p.calls.some(c => c.download === 'Where-guests-book.png')), 'PNG was offered for download'); assert.ok(drawn, 'the chart was drawn onto the canvas');
    const svgBlob = p.blobs.find(b => b.type.startsWith('image/svg')); assert.ok(svgBlob, 'the PNG is made from the chart SVG');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});

test('chart: bad JSON, an unknown type, uneven numbers or an unfinished block show the plain code block and never break the page', async () => {
  const bads = ['{"type":"bar","labels":["a","b"],"series":[{"name":"x","values":[1',   // cut off
    '{ not json at all', '{"type":"donut","labels":["a"],"series":[{"name":"x","values":[1]}]}', '{"type":"bar","labels":["a","b"],"series":[{"name":"x","values":[1]}]}',
    '{"type":"bar","labels":["a"],"series":[{"name":"x","values":["lots"]}]}', '[1,2,3]', '{"type":"pie","labels":["a","b"],"series":[{"name":"x","values":[0,0]}]}', '{"type":"bar","labels":[],"series":[]}'];
  for (const bad of bads) {
    const p = await openPage({ text: 'Before.\n\n' + blk(bad) + '\n\nAfter the chart.', next: 1, done: true });
    try {
      p.ask('chart it');
      assert.ok(await until(() => p.thread().includes('After the chart.')), 'the answer did not show for: ' + bad);
      assert.equal(p.doc.querySelectorAll('.chart').length, 0, 'no chart for: ' + bad); assert.ok(p.doc.querySelector('.code pre'), 'the raw block is shown for: ' + bad);
      assert.ok(p.doc.querySelector('.code pre').textContent.includes(bad.slice(0, 8)));
      assert.deepEqual(p.errors, [], p.errors.join(' | '));
    } finally { p.close(); }
  }
  const p = await openPage({ text: 'Streaming ' + '```chart\n{"type":"bar"', next: 1, done: true });   // a block still being written is not a chart yet
  try { p.ask('x'); assert.ok(await until(() => p.thread().includes('Streaming'))); assert.equal(p.doc.querySelectorAll('.chart').length, 0); assert.deepEqual(p.errors, []); } finally { p.close(); }
});

test('chart: text in titles and labels cannot add tags to the page', async () => {
  const evil = { type: 'bar', title: '<img src=x onerror=alert(1)>', labels: ['<b>x</b>', 'y'], series: [{ name: '"><script>1</script>', values: [1, 2] }] };
  const p = await openPage({ text: blk(evil), next: 1, done: true });
  try {
    p.ask('chart'); assert.ok(await until(() => p.doc.querySelector('.chart svg')));
    assert.equal(p.doc.querySelectorAll('.chart img, .chart script, .chart b').length, 0); assert.deepEqual(p.errors, []);
  } finally { p.close(); }
});

test('memory chips: when the AI saved, forgot or refused something, a small chip shows under its answer', async () => {
  const p = await openPage({ text: 'Okay, I will remember that.', next: 1, done: true, mem: [{ op: 'remember', fact: 'Their hotel has 55 rooms' }, { op: 'forget', fact: 'old thing' }, { op: 'refused', fact: 'x', why: 'I do not keep a password or secret code in memory.' }] });
  try {
    p.ask('remember my hotel has 55 rooms');
    assert.ok(await until(() => p.doc.querySelector('.memchip.ok')), 'no chip appeared');
    const chips = [...p.doc.querySelectorAll('.memchip')].map(c => c.textContent);
    assert.deepEqual(chips, ['Remembered: Their hotel has 55 rooms', 'Forgot: old thing', 'Not saved: I do not keep a password or secret code in memory.']);
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});

test('one answer with a chart, a memory chip AND a schedule card: all three show together', async () => {
  const text = 'Here is the chart.\n' + blk(BAR) + '\nAfter the chart.';
  const p = await openPage({ text, next: 1, done: true, mem: [{ op: 'remember', fact: 'They like weather at 7am' }], schedule: { prompt: 'Give me the weather for Evansville.', repeat: 'weekdays', time: '07:00' } });
  try {
    p.ask('chart my sales, remember I like weather at 7am, and every weekday at 7am give me the weather');
    assert.ok(await until(() => p.doc.querySelector('.chart svg')), 'no chart');
    assert.ok(await until(() => p.thread().includes('Scheduled: every weekday at 7:00 AM')), 'no schedule card: ' + p.thread().slice(0, 300));
    assert.ok(p.thread().includes('After the chart.'), 'the answer text is gone');
    assert.deepEqual([...p.doc.querySelectorAll('.memchip')].map(c => c.textContent), ['Remembered: They like weather at 7am']);
    assert.deepEqual([...p.doc.querySelectorAll('[data-sact]')].map(b => b.dataset.sact), ['edit', 'pause', 'delete']);
    assert.equal(p.calls.filter(c => c.sched).length, 1);
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});

test('Memory panel: opens from the sidebar, lists facts, adds, edits, deletes, refuses a bad one, Use memory switch, Forget everything', async () => {
  const p = await openPage({ text: 'hi', next: 1, done: true });
  try {
    const $ = s => p.doc.querySelector(s), tick = () => sleep(60);
    $('#memBtn').click(); assert.ok(await until(() => p.doc.querySelectorAll('.memrow').length === 2));
    assert.ok($('#memdlg').hasAttribute('open')); assert.match($('#memdlg').textContent, /No other account can see this/); assert.match($('#memdlg').textContent, /2 of 100/);
    assert.ok($('#memOn').checked);
    $('#memNew').value = 'We open at 7'; $('#memAdd').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); assert.ok(await until(() => p.doc.querySelectorAll('.memrow').length === 3)); assert.match($('.memlist').textContent, /We open at 7/);
    $('#memNew').value = 'my pin is 1234'; $('#memAdd').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); assert.ok(await until(() => $('#memdlg .err'))); assert.match($('#memdlg .err').textContent, /do not keep/); assert.equal(p.doc.querySelectorAll('.memrow').length, 3);
    $('[data-mact="edit"][data-mid="f2"]').click(); $('.memedit').value = 'I like very short answers'; $('[data-mact="save"]').click();
    assert.ok(await until(() => /very short/.test($('.memlist').textContent))); assert.equal(p.facts().find(f => f.id === 'f2').fact, 'I like very short answers');
    $('[data-mact="del"][data-mid="f1"]').click(); assert.ok(await until(() => p.doc.querySelectorAll('.memrow').length === 2)); assert.ok(!/55 rooms/.test($('.memlist').textContent));
    $('#memOn').checked = false; $('#memOn').dispatchEvent(new p.w.Event('change', { bubbles: true })); assert.ok(await until(() => p.calls.some(c => c.url === '/api/tai/memory/switch' && c.body.on === false))); await tick(); assert.match($('#memdlg').textContent, /Off: nothing below is used/);
    $('#memClear').click(); assert.ok(await until(() => !p.doc.querySelector('.memrow'))); assert.match($('#memdlg').textContent, /Nothing yet/); assert.deepEqual(p.facts(), []);
    $('#memClose').click(); assert.ok(!$('#memdlg').hasAttribute('open'));
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { p.close(); }
});
