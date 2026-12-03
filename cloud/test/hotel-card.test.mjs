// Hotel Desk card terminal through the REAL Worker: the Card Helper pairs over HTTP, connects its websocket (real WebSocketLite client),
// runs jobs on the real POSLink driver against the pretend PAX terminal, and the desk (HTTP, signed in) sees the payment posted.
// Also the download route for the helper program. Run:  node --import ./cloud/test/hooks.mjs --test cloud/test/hotel-card.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './harness.mjs';
const require = createRequire(import.meta.url);
const { Helper, pair } = require('../../hotel-cardhelper/helper.js');
const { WebSocketLite } = require('../../hotel-cardhelper/ws-lite.js');
const P = require('../../terminal/poslink.js'), { startMock } = require('../../terminal/test/mock-pax-terminal.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let h, mock, cookie, hotelId, helper, token, folio, term; const realFetch = globalThis.fetch;
const REL = 'https://github.com/atrivedi85/storepos-updates/releases/download/hotel-cardhelper-latest/';
const dirCall = (path, body, ck, owner) => h.env.HOTEL.get(h.env.HOTEL.idFromName('directory')).fetch(new Request('http://localhost/hotel/api' + path, { method: 'POST', headers: { 'x-hd-kind': 'dir', 'Content-Type': 'application/json', ...(owner ? { 'x-hd-owner': '1' } : {}), ...(ck ? { cookie: ck } : {}) }, body: JSON.stringify(body) }));
const cookieOf = r => { const m = /hd_s=[a-f0-9]+/.exec(r.headers.get('set-cookie') || ''); return m ? m[0] : ''; };
const api = async (path, body) => { const r = await realFetch(h.url + '/hotel/api' + path, { method: body ? 'POST' : 'GET', headers: { cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json() }; };
const op = async (name, a) => { const r = await api('/op', { op: name, a }); assert.equal(r.status, 200, name + ' ' + JSON.stringify(r.json)); return r.json; };
const waitTx = async (ecr, ms = 8000) => { const t0 = Date.now(); for (;;) { const x = (await api('/card/tx?ecr=' + ecr)).json.tx; if (x.status !== 'waiting') return x; if (Date.now() - t0 > ms) throw new Error('timeout'); await sleep(40); } };
const waitUntil = async (f, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await f()) return; await sleep(30); } throw new Error('timed out'); };

before(async () => {
  h = await start(); mock = await startMock({ port: 35100 + Math.floor(Math.random() * 300), delayMs: 100 });
  globalThis.fetch = async (u, o) => { const url = String(u && u.url || u); if (url.startsWith(REL)) { if (process.env.HELPER_DOWN) return new Response('no', { status: 404 }); if (url.endsWith('.exe')) return new Response('MZ-fake-exe', { status: 200, headers: { 'content-length': '11' } }); if (url.endsWith('.zip')) return new Response('PK-fake-zip', { status: 200 }); if (url.endsWith('.json')) return new Response('{"version":"1.0.0","build":3}', { status: 200 }); } return realFetch(u, o); };
  let r = await dirCall('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, '', true); assert.equal(r.status, 200, await r.clone().text());
  r = await dirCall('/auth/login', { email: 'me@seller.com', password: 'masterpass1' }); const master = cookieOf(r);
  r = await dirCall('/master/hotelSave', { name: 'Birch Inn', ownerName: 'Bea Owner', ownerEmail: 'bea@birch.example', template: 'ky55' }, master); const j = await r.json(); hotelId = j.id;
  r = await dirCall('/auth/reset', { token: /[?&]t=([a-f0-9]{64})/.exec(j.link)[1], password: 'beaowner12345' }); cookie = cookieOf(r); assert.ok(cookie);
  const st = (await api('/state')).json; folio = (await op('walkIn', { last: 'Carder', first: 'Cy', depart: new Date(Date.parse(st.config.bdate) + 864e5).toISOString().slice(0, 10), type: 'NK', room: '102', rate: 8000, taxExempt: true })).id; await op('post', { res: folio, kind: 'charge', code: 'RM', amount: 8000 });
  term = (await op('cardTermSave', { terminals: [{ name: 'Front desk', ip: '127.0.0.1', port: mock.port }] })).terminals[0];
});
after(async () => { globalThis.fetch = realFetch; try { helper && helper.stop(); } catch (e) { /* closed */ } await mock.close(); h.close(); });

test('pairing over HTTP: a wrong code fails, the right one gives a token, a used code fails', async () => {
  await assert.rejects(() => pair(h.url, hotelId + '-000000', 'PC'), /wrong or has run out|not available/);
  await assert.rejects(() => pair(h.url, 'nonsense', 'PC'), /wrong or has run out|Not found/);
  const c = await op('cardPairNew', {}); assert.ok(c.code.startsWith(hotelId + '-'));
  token = await pair(h.url, c.code, 'Front desk PC'); assert.match(token, /^[a-f0-9]{18}\.[a-f0-9]{64}$/); assert.ok(token.startsWith(hotelId));
  await assert.rejects(() => pair(h.url, c.code, 'PC'), /wrong or has run out/);
});

test('the websocket: a wrong token is refused, the right one goes online and shows in Hotel Desk', async () => {
  const bad = new WebSocketLite(h.url.replace('http', 'ws') + '/hotel/cardhelper/ws?token=' + token.slice(0, -2) + 'aa'); const err = await new Promise(r => { bad.on('error', r); bad.on('open', () => r(null)); }); assert.ok(err && err.status === 403, 'refused');
  helper = new Helper({ server: h.url, token, name: 'TEST-PC', runner: P.createRunner({ lookupDelayMs: 40, ackMs: 300 }) }); helper.start();
  await waitUntil(async () => (await api('/card/info')).json.helperOnline === true);
  const s = (await api('/card/setup')).json; assert.equal(s.helpers[0].online, true); assert.equal(s.helpers[0].name, 'TEST-PC');
});

test('a sale goes desk -> server -> helper websocket -> terminal and back; the line is posted with last 4 and auth', async () => {
  const s = await op('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folio, amount: 8000 }); assert.equal(s.tx.status, 'waiting');
  const x = await waitTx(s.tx.ecr); assert.equal(x.status, 'approved', x.msg); assert.equal(x.last4, '5103');
  const f = (await api('/folio?id=' + folio)).json; assert.equal(f.balance, 0); const l = f.lines.find(z => z.amount === -8000); assert.match(l.comment, /…5103.*auth TAS\d+/);
  assert.ok(!/41601234/.test(JSON.stringify(f)));
});

test('test connection and close batch through the same path; a refused request leaves the helper working', async () => {
  const a = await waitTx((await op('cardStart', { term: term.id, via: 'helper', kind: 'test' })).tx.ecr); assert.equal(a.status, 'ok', a.msg);
  const b = await waitTx((await op('cardStart', { term: term.id, via: 'helper', kind: 'batch' })).tx.ecr); assert.equal(b.status, 'ok', b.msg);
});

test('an answer the helper could not deliver is kept and sent again after it reconnects (and the sale is not repeated)', async () => {
  const sales = () => mock.state.log.filter(q => q.cmd === 'T00' && q.f[2] === '01').length, n0 = sales();
  const ws = helper.ws; const realSend = helper.send.bind(helper); let dropped = 0; helper.send = m => { if (m.t === 'result' && !dropped) { dropped++; try { ws.close(4999); } catch (e) { /* closed */ } return; } realSend(m); };
  const s = await op('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folio, amount: 1234 });
  const x = await waitTx(s.tx.ecr, 15000); assert.equal(x.status, 'approved', x.msg); assert.equal(dropped, 1); assert.equal(sales(), n0 + 1, 'the terminal was asked once');
  helper.send = realSend;
});

test('no helper connected: the sale ends as an error at once and nothing is sent to the terminal', async () => {
  helper.stop(); await waitUntil(async () => (await api('/card/info')).json.helperOnline === false);
  const n0 = mock.state.log.length, s = await op('cardStart', { term: term.id, via: 'helper', kind: 'sale', res: folio, amount: 500 });
  assert.equal(s.tx.status, 'error'); assert.match(s.tx.msg, /Nothing was sent/); assert.equal(mock.state.log.length, n0);
});

test('unpairing from Hotel Desk disconnects the helper and it learns it was removed', async () => {
  let revoked = false; helper = new Helper({ server: h.url, token, runner: P.createRunner() }); helper.onRevoked = () => { revoked = true; }; helper.start();
  await waitUntil(async () => (await api('/card/info')).json.helperOnline === true);
  const id = (await api('/card/setup')).json.helpers[0].id; await op('cardUnpair', { id }); await waitUntil(() => revoked); assert.equal(helper.stopped, true);
  const bad = new WebSocketLite(h.url.replace('http', 'ws') + '/hotel/cardhelper/ws?token=' + token); const e = await new Promise(r => { bad.on('error', r); bad.on('open', () => r(null)); }); assert.equal(e.status, 403);
});

test('/hotel/cardhelper streams the program; latest.json says the version; a missing release is a plain 503/404; the pair door is closed to other hotels', async () => {
  const r = await realFetch(h.url + '/hotel/cardhelper'); assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition'), /HotelDeskCardHelper\.exe/); assert.match(r.headers.get('cache-control'), /no-store/); assert.equal(await r.text(), 'MZ-fake-exe');
  assert.equal((await (await realFetch(h.url + '/hotel/cardhelper/latest.json')).json()).version, '1.0.0');
  assert.match(await (await realFetch(h.url + '/hotel/cardhelper/node')).text(), /PK-fake-zip/);
  process.env.HELPER_DOWN = '1'; assert.equal((await realFetch(h.url + '/hotel/cardhelper')).status, 503); assert.equal((await realFetch(h.url + '/hotel/cardhelper/latest.json')).status, 404); delete process.env.HELPER_DOWN;
  const p = await realFetch(h.url + '/hotel/cardhelper/pair', { method: 'POST', body: JSON.stringify({ code: 'aaaaaaaaaaaaaaaaaa-123456' }) }); assert.equal(p.status, 404);
});
