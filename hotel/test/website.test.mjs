// Hotel Desk: the "Hotel website" tab (owner, Dec 24 2026): the link and button guests get, who may change what, and that only the website changes.
// Runs by itself: node --no-warnings hotel/test/website.test.mjs "$PWD"   and at the end of api.test.mjs. Made-up data only.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd();
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  website: ' + name); };

const box = vm.createContext({ document: { addEventListener() {} }, window: { addEventListener() {} } });
vm.runInContext(fs.readFileSync(path.join(repo, 'hotel/app/website.js'), 'utf8') + '\nthis.W = { webBookLink, webButtonCode, webTab, webTabStart };', box);
const W = box.W;

await t('the page exports webTab and webTabStart', async () => { assert.equal(typeof W.webTab, 'function'); assert.equal(typeof W.webTabStart, 'function'); });
await t('the link takes only a plain hotel address; anything else gives no link and no button', async () => {
  assert.equal(W.webBookLink('https://x.test', 'o-brien-sons-b'), 'https://x.test/hotel/book/o-brien-sons-b');
  for (const bad of ['', null, '"><script>', 'a/b', 'a?m=1', "o'brien", 'a b']) assert.equal(W.webBookLink('https://x.test', bad), '');
  assert.equal(W.webButtonCode('', '#157a3f'), '');
});
await t('the button is one plain link: no script, no tracking, a bad colour is replaced', async () => {
  const code = W.webButtonCode('https://x.test/hotel/book/sample', 'red" onclick="x()');
  assert.match(code, /^<a href="https:\/\/x\.test\/hotel\/book\/sample" target="_blank" rel="noopener" style="[^"<>]*">Book now<\/a>$/);
  assert.ok(code.includes('background:#1d4f91') && !/script|onclick|<img|<iframe|\?/i.test(code));
  assert.ok(W.webButtonCode('https://x.test/hotel/book/sample', '#ffffcc').includes('color:#000000'));
});

for (const privateByDefault of [false, true]) {
  const kind = privateByDefault ? 'private hotel' : 'hotel';
  const site = await makeSite(repo, { privateByDefault });
  const call = async (method, p, body, c) => { const [pp, qs] = p.split('?'); return site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: c || '', owner: p === '/master/setup' }); };
  const ck = r => { const m = /hd_s=([a-f0-9]+)/.exec(r.cookie || ''); assert.ok(m, JSON.stringify(r.json)); return m[0]; };
  const tok = l => /[?&]t=([a-f0-9]{64})/.exec(l)[1];
  await call('POST', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }); const m = ck(await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }));
  await call('POST', '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, m);
  const h = await call('POST', '/master/hotelSave', { name: 'O\'Brien & "Sons" <b>', ownerName: 'Sam Owner', ownerEmail: 'sam@example.com' }, m), o = ck(await call('POST', '/auth/reset', { token: tok(h.json.link || [...site.mails].reverse().find(x => x.to === 'sam@example.com' && /[?&]t=/.test(x.text)).text), password: 'sampassword1' }));
  await call('POST', '/master/hotelSave', { name: 'Other Inn', ownerName: 'Ann Owner', ownerEmail: 'ann@example.com' }, m);
  const op = async (name, a, c = o) => call('POST', '/op', { op: name, a }, c), ok = async (name, a, c) => { const r = await op(name, a, c); assert.equal(r.status, 200, name + ' ' + JSON.stringify(r.json)); return r.json; };
  const get = async (p, c = o) => (await call('GET', p, null, c)).json;
  await ok('configSave', { config: { types: [{ code: 'K', name: 'King', rate: 8000 }], rooms: ['101', '102'].map(no => ({ no, type: 'K', floor: '1' })) } });
  await ok('sellSave', { online: { enabled: true } });
  const sell = await get('/sell'), link = W.webBookLink('https://x.test', sell.slug), code = W.webButtonCode(link, '#157a3f');
  await t(kind + ': the link and the code hold only this hotel\'s own address, also with quotes and < in its name', async () => {
    assert.ok(link.endsWith('/hotel/book/' + sell.slug), sell.slug);
    assert.ok(!code.includes('other') && !code.includes('<b>') && !code.includes('O\'Brien') && !code.includes('"Sons"'));
    assert.equal(code.match(/href="/g).length, 1);
    const page = await site.pub(new URL(link).pathname); assert.equal(page.status, 200); assert.ok(!page.html.includes('<b>"') && !page.html.includes('"Sons" <b>'), 'name is escaped on the booking page');
  });
  await t(kind + ': website price, a typed day and "stop today" change the website only', async () => {
    const d = (await get('/ota')).bdate, price = async list => (await get('/ari?from=' + d + '&days=7&list=' + list)).types[0].rows;
    await ok('otaPrice', { list: 'web', kind: 'pct', value: -10 });
    assert.equal((await price('web'))[0].otaRate, 7200); assert.equal((await price('channex'))[0].otaRate, 8000); assert.equal((await price('web'))[0].walk, 8000);
    await ok('ariBulk', { from: d, to: d, types: ['K'], days: [], plan: '@web', set: { rate: { mode: 'set', value: 6500 } } });
    let w = await price('web'); assert.equal(w[0].otaRate, 6500); assert.ok(w[0].otaTyped); assert.equal(w[1].otaRate, 7200); assert.equal((await price('channex'))[0].otaRate, 8000);
    await ok('ariBulk', { from: d, to: d, types: ['K'], days: [], plan: '@web', set: { rate: { mode: 'clear' } } });
    assert.equal((await price('web'))[0].otaRate, 7200);
    await ok('otaStop', { on: true, where: 'web' }); let O = await get('/ota'); assert.ok(O.stop.web && !O.stop.ota); assert.equal(O.types[0].web, 0); assert.equal(O.types[0].ota, 2); assert.equal(O.types[0].walkin, 2);
    await ok('otaStop', { on: false, where: 'web' }); O = await get('/ota'); assert.ok(!O.stop.web); assert.equal(O.types[0].web, 2);
  });
  await t(kind + ': front desk and housekeeping cannot change the website, its price or stop it', async () => {
    for (const role of ['desk', 'hk']) {
      const x = await call('POST', '/account/userSave', { email: role + '@example.com', name: role, role }, o); assert.equal(x.status, 200, JSON.stringify(x.json));
      const c = ck(await call('POST', '/auth/reset', { token: tok(x.json.link), password: 'password-' + role + '1' }));
      for (const [name, a] of [['sellSave', { online: { enabled: false } }], ['otaPrice', { list: 'web', kind: 'pct', value: 50 }], ['otaStop', { on: true, where: 'web' }], ['ariBulk', { from: '2031-01-01', to: '2031-01-01', types: ['K'], plan: '@web', set: { rate: { mode: 'set', value: 100 } } }]]) assert.equal((await op(name, a, c)).status, 403, role + ' ' + name);
      assert.equal((await call('GET', '/ota', null, c)).status, 403, role);
    }
    assert.equal((await get('/state')).config.selling.enabled, true);
  });
}
export const count = n;
