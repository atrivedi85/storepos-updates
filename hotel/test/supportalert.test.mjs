// Hotel Desk: "a hotel let you in" alert for the master. Pretend Firebase and push service, made-up hotels.  node --no-warnings hotel/test/supportalert.test.mjs "$PWD"
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs';
const repo = path.resolve(process.argv[2] || process.cwd()), site = await makeSite(repo, { privateByDefault: true });
const SA = await import(path.join(repo, 'cloud/src/hotel-supportalert.js'));
const call = (c, m, p, body, x = {}) => site.handle({ method: m, path: p, query: {}, body: body || {}, cookie: c, ...x });
const sess = r => String(r.cookie || (r.headers && r.headers['set-cookie']) || '').split(';')[0];
const ok = async (c, p, body, x) => { const r = await call(c, 'POST', p, body, x); assert.equal(r.status, 200, p + ' ' + JSON.stringify(r.json)); return r; };
const b64u = b => Buffer.from(b).toString('base64url'), clean = () => { sent.length = 0; site.mails.length = 0; };
const sent = []; let n = 0, M, O, H; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const TOK = 'master-phone-token-abcdefghijklmnop';

await t('setup: a private hotel, its owner, and the master', async () => {
  await ok('', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true });
  M = sess(await ok('', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' })); await ok(M, '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' });
  H = (await ok(M, '/master/hotelSave', { name: 'Quiet Inn', ownerName: 'Olive Owner', ownerEmail: 'olive@quiet.com', template: 'ky55', tz: 'America/Chicago' })).json.id;
  const link = /[?&]t=([a-f0-9]{64})/.exec(site.mails.filter(m => m.to === 'olive@quiet.com').pop().text)[1]; O = sess(await ok('', '/auth/reset', { token: link, password: 'oliveowner12' }));
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pem = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64') + '\n-----END PRIVATE KEY-----\n';
  site.fcmKey = JSON.stringify({ project_id: 'p', client_email: 'support@test.iam', private_key: pem });
  site.fetchFn = async (url, o) => { if (/oauth2/.test(url)) return { status: 200, json: async () => ({ access_token: 'tok', expires_in: 3600 }) }; if (/messages:send/.test(url)) { const m = JSON.parse(o.body).message; sent.push({ to: m.token, ...m.data }); return { status: 200, text: async () => '' }; } sent.push({ web: url, auth: o.headers.Authorization, len: o.body.length }); return { status: site.gone ? 410 : 201, text: async () => '' }; };
});
await t('no phone yet: the e-mail still goes, to the master only, and the owner\'s answer does not change', async () => {
  clean(); const r = await ok(O, '/account/supportOpen', { hours: 1 }); assert.deepEqual(Object.keys(r.json).sort(), ['ok', 'support']);
  assert.equal(sent.length, 0); assert.deepEqual(site.mails.map(m => m.to), ['me@seller.com']); assert.match(site.mails[0].subject, /Quiet Inn let you in/); assert.match(site.mails[0].text, /For 1 hour, until .*C[SD]T/);
});
await t('only the master can turn it on, test it or look', async () => {
  for (const act of ['state', 'on', 'test', 'off']) for (const c of [O, '']) assert.ok([401, 403].includes((await call(c, 'POST', '/master/phone', { act, sub: { fcm: TOK } })).status), act);
  assert.equal((await call(M, 'POST', '/master/phone', { act: 'on', sub: { fcm: 'short' } })).status, 400); assert.equal((await call(M, 'POST', '/master/phone', { act: 'on', sub: { endpoint: 'https://evil.example/x', keys: {} } })).status, 400);
  const r = (await ok(M, '/master/phone', { act: 'on', sub: { fcm: TOK } })).json; assert.equal(r.phones, 1); assert.ok(r.pushKey.length > 80); assert.ok(!JSON.stringify(r).includes('jwk') && !JSON.stringify(r).includes(TOK));
});
await t('1 hour and 24 hours: the phone gets the hotel\'s name, how long and until when, nothing else; stopping says nothing', async () => {
  clean(); await ok(O, '/account/supportOpen', { hours: 1 }); assert.equal(sent.length, 1); assert.equal(sent[0].to, TOK); assert.equal(sent[0].title, 'Quiet Inn let you in'); assert.match(sent[0].body, /^For 1 hour, until [A-Z][a-z]{2} \d+, \d+:\d\d\s[AP]M C[SD]T\.$/); assert.equal(sent[0].url, '/hotel/'); assert.equal(sent[0].kind, 'support');
  clean(); await ok(O, '/account/supportOpen', { hours: 24 }); assert.match(sent[0].body, /^For 24 hours, until /); clean(); await ok(O, '/account/supportClose'); assert.equal(sent.length + site.mails.length, 0);
});
await t('a browser gets it too, with the key every hotel uses; one that went away is forgotten', async () => {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) } };
  const r = (await ok(M, '/master/phone', { act: 'on', sub })).json; assert.deepEqual([r.phones, r.browsers], [1, 1]); assert.equal(r.pushKey, site.dir.kv('pushkey', null).pub);
  clean(); site.gone = true; await ok(O, '/account/supportOpen', { hours: 1 }); site.gone = false; assert.equal(sent.filter(s => s.web).length, 1); assert.ok(sent.find(s => s.web).auth.includes(r.pushKey)); assert.equal((await ok(M, '/master/phone', { act: 'state' })).json.browsers, 0);
});
await t('the test message reaches the phone and sends no e-mail', async () => { clean(); await ok(M, '/master/phone', { act: 'test' }); assert.equal(sent.length, 1); assert.equal(sent[0].title, 'Hotel Desk test'); assert.equal(site.mails.length, 0); });
await t('a broken key, no network or no e-mail never stops the owner from letting support in', async () => {
  const f = site.fetchFn, k = site.fcmKey; site.fetchFn = async () => { throw new Error('down'); }; await ok(O, '/account/supportOpen', { hours: 1 }); site.fetchFn = f;
  site.fcmKey = ''; clean(); await ok(O, '/account/supportOpen', { hours: 1 }); assert.equal(sent.length, 0); assert.equal(site.mails.length, 1); site.fcmKey = '{"client_email":"x","private_key":"bad","project_id":"p"}'; await ok(O, '/account/supportOpen', { hours: 1 }); site.fcmKey = k;
  site.dir.setKv('mail', {}); await ok(O, '/account/supportOpen', { hours: 1 }); assert.equal((await ok(M, '/master/open', { id: H })).status, 200); await ok(M, '/master/close');
});
await t('turning it off stops it; an odd time zone still gives a time', async () => {
  await ok(M, '/master/phone', { act: 'off', endpoint: 'fcm:' + TOK }); clean(); await ok(O, '/account/supportOpen', { hours: 1 }); assert.equal(sent.length, 0);
  assert.match(SA.words({ hotel: 'X', hours: 1, until: Date.now(), tz: 'Nowhere/Bad' }).body, /E[SD]T/);
});
console.log('\nsupportalert: ' + n + ' passed'); export const count = n;
