// A hotel that is NOT private may send from its own e-mail account (owner asked Dec 29 2026: guests were getting e-mails from the
// shared account, which was his personal address). Without an own account everything goes through the shared one, as before.
// Runs by itself:  node --no-warnings hotel/test/ownmail.test.mjs "$PWD"     and at the end of api.test.mjs.  Every name here is made up.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (cookie, method, p, body, extra) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie, ...(extra || {}) }); return { ...r, token: tokOf(r) }; };
const post = (c, p, body, extra) => call(c, 'POST', p, body || {}, extra), get = (c, p) => call(c, 'GET', p, null);
const ok = async (c, p, body, extra) => { const r = await post(c, p, body, extra); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const op = (c, name, a) => post(c, '/op', { op: name, a: a || {} });
const okOp = async (c, name, a) => { const r = await op(c, name, a); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const lastLink = to => linkToken([...site.mails].reverse().find(m => m.to === to && /[?&]t=/.test(m.text)).text);
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let M, O, DESK, H, D, resId;
const last = () => site.mails[site.mails.length - 1];

await t('setup: a hotel that is not private, with the shared account; its e-mails go through the shared account', async () => {
  await ok('', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true });
  M = (await ok('', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' })).token;
  await ok(M, '/master/mail', { user: 'shared@gmail.com', pass: 'abcd efgh ijkl mnop' });
  const r = await ok(M, '/master/hotelSave', { name: 'Sample Inn', ownerName: 'Olive Owner', ownerEmail: 'olive@sample.example', template: 'ky55' }); H = r.json.id;
  O = (await ok('', '/auth/reset', { token: lastLink('olive@sample.example'), password: 'oliveowner123' })).token;
  D = (await call(O, 'GET', '/state')).json.config.bdate;
  resId = (await okOp(O, 'resSave', { last: 'Sampleguest', first: 'Gail', email: 'gail@guest.example', arrive: D, depart: addDays(D, 1), type: 'NK', room: '102', rate: 8000 })).id;
  const u = await ok(O, '/account/userSave', { email: 'desk@sample.example', name: 'Dee Desk', role: 'desk' });
  DESK = (await ok('', '/auth/reset', { token: linkToken(u.json.link), password: 'deskpassword1' })).token;
  await okOp(O, 'emailConf', { id: resId }); assert.equal(last().to, 'gail@guest.example'); assert.equal(last().own, undefined, 'the shared account sent it');
});
await t('only the owner or the master may set the hotel\'s own e-mail; staff cannot see or change it', async () => {
  for (const [name, a] of [['mailOwnSave', { user: 'inn@gmail.com', pass: 'aaaa bbbb cccc dddd' }], ['mailOwnTest', {}], ['mailOwnClear', {}]]) assert.equal((await op(DESK, name, a)).status, 403, name);
  assert.equal((await get(DESK, '/privacy/info')).status, 403);
  const i = await get(O, '/privacy/info'); assert.equal(i.status, 200); assert.equal(i.json.own, true); assert.equal(i.json.mail.set, false); assert.equal(i.json.ai, undefined, 'only the e-mail part');
  for (const name of ['aiConsent', 'channexConsent']) assert.equal((await op(O, name, { on: true })).status, 400, name + ' stays for private hotels');
  assert.equal((await op(O, 'mailOwnSave', { user: 'not an address', pass: 'x' })).status, 400); assert.equal((await op(O, 'mailOwnSave', { user: 'inn@gmail.com' })).status, 400, 'needs the app password');
  assert.equal((await op(O, 'mailOwnTest', {})).status, 400, 'nothing saved yet');
});
await t('with its own account saved, guest e-mails come from it; the password is never handed back', async () => {
  await okOp(O, 'mailOwnSave', { user: 'Inn@Gmail.com', pass: 'aaaa bbbb cccc dddd', fromName: 'Sample Inn' });
  const i = (await get(O, '/privacy/info')).json; assert.equal(i.mail.user, 'inn@gmail.com'); assert.ok(!JSON.stringify(i).includes('aaaabbbb'));
  assert.ok(!JSON.stringify((await get(O, '/state')).json).includes('aaaabbbb'), 'not in the hotel state');
  await okOp(O, 'mailOwnTest', {}); assert.equal(last().own, 'inn@gmail.com'); assert.equal(last().to, 'olive@sample.example');
  await okOp(DESK, 'emailConf', { id: resId }); assert.equal(last().to, 'gail@guest.example'); assert.equal(last().own, 'inn@gmail.com', 'front desk e-mails use it too');
  await okOp(O, 'emailFolio', { id: resId, to: 'gail@guest.example' }); assert.equal(last().own, 'inn@gmail.com');
  await ok(M, '/master/open', { id: H }); const im = await get(M, '/privacy/info'); assert.equal(im.status, 200, 'the master can set it in a hotel that is not private'); assert.equal(im.json.mail.user, 'inn@gmail.com');
});
await t('if the hotel\'s own account stops working, the e-mail still goes out through the shared account', async () => {
  await okOp(O, 'mailOwnSave', { user: 'bounce@gmail.com', pass: 'aaaa bbbb cccc dddd' });
  await okOp(O, 'emailConf', { id: resId }); assert.equal(last().to, 'gail@guest.example'); assert.equal(last().own, undefined, 'the shared account sent it');
  assert.equal((await op(O, 'mailOwnTest', {})).status, 400, 'the test says it failed');
});
await t('Remove: back to the shared account', async () => {
  await okOp(O, 'mailOwnClear', {}); assert.equal((await get(O, '/privacy/info')).json.mail.set, false);
  await okOp(O, 'emailConf', { id: resId }); assert.equal(last().own, undefined);
});
export const count = n;
if (process.argv[1] && process.argv[1].endsWith('ownmail.test.mjs')) console.log('\nALL ' + n + ' PASSED');
