// Hotel Desk rule tests: node --no-warnings hotel/test/api.test.mjs "$PWD"
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2]; const site = await makeSite(repo); const { addDays } = site;
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip, sso: opt.sso }); if (r.cookie) { r.token = tokOf(r); if (!opt.keep) cookie = r.token; } return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a) => { const r = await op(name, a); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let master, D, hotelA, hotelB, ownerA, ownerB;

await t('master account: only the website owner can make it, once', async () => { assert.equal((await call('GET', '/auth/setup-needed')).json.needed, true); assert.equal((await call('POST', '/master/setup', { email: 'me@seller.com', password: 'masterpass1' })).status, 403); assert.equal((await call('GET', '/state')).status, 401);
  assert.equal((await call('POST', '/master/setup', { email: 'me@seller.com', password: 'short' }, { owner: true })).status, 400); master = (await ok('/master/setup', { email: 'Me@Seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true })).token; assert.equal((await call('POST', '/master/setup', { email: 'x@y.com', password: 'masterpass1' }, { owner: true })).status, 400);
  assert.equal((await call('GET', '/auth/whoami')).json.user.role, 'master'); assert.equal((await call('GET', '/state')).status, 400); });
await t('master adds two hotels; owners get a link (e-mailed once e-mail is set up)', async () => { let r = await ok('/master/hotelSave', { name: 'Alpha Inn', ownerName: 'Ann Owner', ownerEmail: 'ann@alpha.com', template: 'ky55' }); hotelA = r.json.id; assert.equal(r.json.sent, false); const linkA = r.json.link;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }); assert.equal((await call('GET', '/master/hotels')).json.mail.hasPass, true); assert.equal(JSON.stringify((await call('GET', '/master/hotels')).json).includes('abcdefgh'), false);
  r = await ok('/master/hotelSave', { name: 'Beta Lodge', ownerName: 'Bob Owner', ownerEmail: 'bob@beta.com' }); hotelB = r.json.id; assert.equal(r.json.sent, true); assert.equal(site.mails.at(-1).to, 'bob@beta.com'); assert.ok(site.mails.at(-1).text.includes(r.json.link));
  assert.equal((await call('POST', '/master/hotelSave', { name: 'Dup', ownerEmail: 'ann@alpha.com' })).status, 409);
  assert.equal((await call('POST', '/auth/login', { email: 'ann@alpha.com', password: '' }, { keep: true })).status, 401);
  assert.equal((await call('POST', '/auth/token-check', { token: linkToken(linkA) })).json.kind, 'invite'); ownerA = (await ok('/auth/reset', { token: linkToken(linkA), password: 'annpassword1' }, { keep: true })).token; assert.equal((await call('POST', '/auth/reset', { token: linkToken(linkA), password: 'annpassword2' }, { keep: true })).status, 410);
  ownerB = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'bobpassword1' }, { keep: true })).token; });
await t('each hotel is separate; the blank one starts with no rooms', async () => { cookie = ownerA; const a = (await call('GET', '/state')).json; assert.equal(a.config.rooms.length, 55); assert.equal(a.config.name, 'Alpha Inn'); assert.equal(a.me.role, 'owner'); D = a.config.bdate; const b = (await call('GET', '/state', null, { cookie: ownerB })).json; assert.equal(b.config.rooms.length, 0); assert.equal(b.config.name, 'Beta Lodge'); assert.equal(b.config.taxes[0].pct, 0); assert.equal(a.stats.vacant, 55); });
await t('owner cannot reach the master screens or another hotel', async () => { assert.equal((await call('GET', '/master/hotels')).status, 403); assert.equal((await call('POST', '/master/status', { id: hotelB, status: 'off' })).status, 403); assert.equal((await call('POST', '/master/open', { id: hotelB })).status, 403); });
await t('wrong password refused, right one works', async () => { assert.equal((await call('POST', '/auth/login', { email: 'ann@alpha.com', password: 'nope' }, { keep: true })).status, 401); assert.equal((await call('POST', '/auth/login', { email: 'ANN@alpha.com', password: 'annpassword1' })).status, 200); ownerA = cookie; });
let id1, id2, wid, desk, hk, gm;
const st = async (c) => (await call('GET', '/state', null, c ? { cookie: c } : {})).json;
const folio = async id => (await call('GET', '/folio?id=' + id)).json;
await t('book a reservation; confirmation number', async () => { const r = await okOp('resSave', { last: 'Smith', first: 'Ann', arrive: D, depart: addDays(D, 2), type: 'NQQ', room: '103', rate: 8100 }); id1 = r.id; assert.equal(r.conf, '10001'); });
await t('same room, overlapping dates is refused; after departure is fine', async () => { assert.equal((await op('resSave', { last: 'Jones', arrive: addDays(D, 1), depart: addDays(D, 3), type: 'NQQ', room: '103' })).status, 409); id2 = (await okOp('resSave', { last: 'Jones', first: 'Bo', arrive: addDays(D, 2), depart: addDays(D, 3), type: 'NQQ', room: '103' })).id; });
await t('room type sells out (NQ has one room); bad dates refused', async () => { await okOp('resSave', { last: 'A', arrive: D, depart: addDays(D, 1), type: 'NQ' }); assert.equal((await op('resSave', { last: 'B', arrive: D, depart: addDays(D, 1), type: 'NQ' })).status, 409); assert.equal((await op('resSave', { last: 'C', arrive: D, depart: D, type: 'NK' })).status, 400); assert.equal((await op('resSave', { last: 'C', arrive: addDays(D, -1), depart: D, type: 'NK' })).status, 400); });
await t('check in; dirty room asks first', async () => { await okOp('roomCond', { rooms: ['103'], cond: 'D' }); assert.equal((await op('checkIn', { id: id1 })).status, 412); await okOp('checkIn', { id: id1, dirtyOk: true }); assert.equal((await op('checkIn', { id: id2 })).status, 400); });
await t('post charge adds 6.24% + 3% + 1% taxes exactly like the old folio', async () => { await okOp('post', { res: id1, kind: 'charge', code: 'RM', amount: 8100 }); const f = await folio(id1); assert.deepEqual(f.lines.map(l => [l.code, l.amount]), [['RM', 8100], ['T1', 505], ['T2', 243], ['T3', 81]]); assert.equal(f.balance, 8929); assert.equal(f.lines[0].user, 'Ann Owner'); });
await t('check out refused with a balance; payment then check out; room goes dirty', async () => { assert.equal((await op('checkOut', { id: id1 })).status, 412); await okOp('post', { res: id1, kind: 'payment', code: 'VI', amount: 8929, last4: '4242' }); assert.equal((await folio(id1)).balance, 0); await okOp('roomCond', { rooms: ['103'], cond: 'R' }); await okOp('checkOut', { id: id1 }); const s = await st(); assert.equal(s.roomstate['103'].cond, 'D'); assert.equal(s.res.find(r => r.id === id1).status, 'out'); assert.equal(s.res.find(r => r.id === id1).depart, addDays(D, 1)); });
await t('undo check out, adjustment needs a reason, refund', async () => { await okOp('undoCheckOut', { id: id1 }); assert.equal((await op('post', { res: id1, kind: 'adjust', code: 'RM', amount: 1000 })).status, 400); await okOp('post', { res: id1, kind: 'adjust', code: 'RM', amount: 1000, comment: 'noise' }); assert.equal((await folio(id1)).balance, -1102); await okOp('post', { res: id1, kind: 'payment', code: 'GR', amount: 1102 }); assert.equal((await folio(id1)).balance, 0); });
await t('walk-in checks in at once; tax-exempt guest gets no tax', async () => { wid = (await okOp('walkIn', { last: 'Walker', first: 'Will', depart: addDays(D, 1), type: 'NK', room: '102', rate: 8000, taxExempt: true })).id; const s = await st(); assert.equal(s.res.find(r => r.id === wid).status, 'inhouse'); assert.equal(s.stats.sold, 2); });
await t('out of order: refused over a guest, blocks booking, lowers availability', async () => { assert.equal((await op('blockAdd', { room: '102', start: D, end: D })).status, 409); await okOp('blockAdd', { room: '210', start: D, end: addDays(D, 5), reason: 'AC' }); assert.equal((await op('resSave', { last: 'Z', arrive: addDays(D, 1), depart: addDays(D, 2), type: 'NQ', room: '210' })).status, 409); assert.equal((await op('resSave', { last: 'Z', arrive: addDays(D, 1), depart: addDays(D, 2), type: 'NQ' })).status, 409); });
await t('cancel and reinstate', async () => { const x = await okOp('cancel', { id: id2, reason: 'changed plans' }); assert.equal(x.cxlNo, 'X10002'); assert.equal((await op('checkIn', { id: id2 })).status, 400); await okOp('reinstate', { id: id2 }); });
await t('owner makes GM, front desk and housekeeping logins; each chooses a password from the link', async () => { const mk = async (email, name, role, pw) => { const r = await ok('/account/userSave', { email, name, role }); assert.equal(r.json.sent, true); return (await ok('/auth/reset', { token: linkToken(r.json.link), password: pw }, { keep: true })).token; };
  gm = await mk('gm@alpha.com', 'Gina GM', 'manager', 'gmpassword1'); desk = await mk('desk@alpha.com', 'Dee Desk', 'desk', 'deskpassword1'); hk = await mk('maid@alpha.com', 'May Maid', 'hk', 'maidpassword1');
  assert.equal((await call('POST', '/account/userSave', { email: 'o2@alpha.com', role: 'owner' })).status, 403); assert.equal((await call('POST', '/account/userSave', { email: 'bob@beta.com', role: 'desk' })).status, 200); assert.equal((await call('POST', '/account/accessRemove', { email: 'bob@beta.com' })).status, 200);   // sharing with a login of another hotel (then undone) assert.equal((await call('POST', '/account/userSave', { email: 'ann@alpha.com', role: 'desk' })).status, 403);
  assert.equal((await call('GET', '/account/users')).json.users.length, 4); assert.equal((await call('GET', '/account/users', null, { cookie: ownerB })).json.users.length, 1); });
await t('GM can make front desk but not managers, and cannot touch the owner; desk cannot manage logins', async () => { assert.equal((await call('POST', '/account/userSave', { email: 'd2@alpha.com', name: 'D2', role: 'desk' }, { cookie: gm })).status, 200); assert.equal((await call('POST', '/account/userSave', { email: 'm2@alpha.com', role: 'manager' }, { cookie: gm })).status, 403); assert.equal((await call('POST', '/account/userSave', { email: 'ann@alpha.com', role: 'desk' }, { cookie: gm })).status, 403); assert.equal((await call('POST', '/account/userInvite', { email: 'ann@alpha.com' }, { cookie: gm })).status, 403); assert.equal((await call('GET', '/account/users', null, { cookie: desk })).status, 403); assert.equal((await call('POST', '/account/userSave', { email: 'x@alpha.com', role: 'hk' }, { cookie: desk })).status, 403); });
await t('roles inside the hotel: desk cannot run audit or setup; housekeeping can only set rooms', async () => { assert.equal((await op('nightAudit', { date: D }, { cookie: desk })).status, 403); assert.equal((await op('configSave', { config: { name: 'Hack' } }, { cookie: desk })).status, 403);
  assert.equal((await op('roomCond', { rooms: ['101'], cond: 'C' }, { cookie: hk })).status, 200); assert.equal((await op('resSave', { last: 'H', arrive: D, depart: addDays(D, 1), type: 'NK' }, { cookie: hk })).status, 403); assert.equal((await call('GET', '/folio?id=' + id1, null, { cookie: hk })).status, 403); assert.equal((await op('post', { res: id1, kind: 'adjust', code: 'RM', amount: 30000, comment: 'x' }, { cookie: desk })).status, 403); assert.equal((await op('configSave', { config: { phone: '555' } }, { cookie: gm })).status, 200); });
await t('forgot password: e-mail link works once, old password stops, no hint about unknown addresses', async () => { const before = site.mails.length; await ok('/auth/forgot', { email: 'nobody@nowhere.com' }, { cookie: '' }); assert.equal(site.mails.length, before); await ok('/auth/forgot', { email: 'Desk@Alpha.com' }, { cookie: '' }); const m = site.mails.at(-1); assert.equal(m.to, 'desk@alpha.com'); const tok = linkToken(m.text);
  assert.equal((await call('POST', '/auth/reset', { token: tok, password: 'short' }, { keep: true })).status, 400); const r = await ok('/auth/reset', { token: tok, password: 'newdeskpass1' }, { keep: true }); assert.equal((await call('GET', '/state', null, { cookie: desk })).status, 401); desk = r.token; assert.equal((await call('GET', '/state', null, { cookie: desk })).status, 200);
  assert.equal((await call('POST', '/auth/reset', { token: tok, password: 'another1pass' }, { keep: true })).status, 410); assert.equal((await call('POST', '/auth/login', { email: 'desk@alpha.com', password: 'deskpassword1' }, { keep: true })).status, 401); assert.equal((await call('POST', '/auth/login', { email: 'desk@alpha.com', password: 'newdeskpass1' }, { keep: true })).status, 200);
  for (let i = 0; i < 5; i++) await ok('/auth/forgot', { email: 'gm@alpha.com' }, { cookie: '' }); assert.equal(site.mails.filter(x => x.to === 'gm@alpha.com' && /Reset/.test(x.subject)).length, 3); });
await t('a login whose e-mail bounces still gets a link to copy', async () => { const r = await ok('/account/userSave', { email: 'bounce@alpha.com', name: 'B', role: 'hk' }); assert.equal(r.json.sent, false); assert.ok(r.json.link); });
await t('owner and GM can set a new password and change the e-mail of their people; the person is signed out; nobody can touch the owner', async () => {
  const d3 = await (async () => { const r = await ok('/account/userSave', { email: 'd3@alpha.com', name: 'Dot Three', role: 'desk' }); return (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'd3password1' }, { keep: true })).token; })();
  assert.equal((await call('GET', '/state', null, { cookie: d3 })).status, 200);
  assert.equal((await call('POST', '/account/userPassword', { email: 'd3@alpha.com', password: 'short' }, { cookie: gm })).status, 400);
  await ok('/account/userPassword', { email: 'd3@alpha.com', password: 'gmsetpass1' }, { cookie: gm });
  assert.equal((await call('GET', '/state', null, { cookie: d3 })).status, 401);
  assert.equal((await call('POST', '/auth/login', { email: 'd3@alpha.com', password: 'd3password1' }, { keep: true })).status, 401);
  assert.equal((await call('POST', '/auth/login', { email: 'd3@alpha.com', password: 'gmsetpass1' }, { keep: true })).status, 200);
  assert.equal((await call('POST', '/account/userPassword', { email: 'ann@alpha.com', password: 'gmsetpass1' }, { cookie: gm })).status, 403);   // GM cannot touch the owner
  assert.equal((await call('POST', '/account/userPassword', { email: 'gm@alpha.com', password: 'deskset123' }, { cookie: desk })).status, 403); // desk cannot manage logins
  assert.equal((await call('POST', '/account/userPassword', { email: 'bob@beta.com', password: 'whatever12' })).status, 404);               // another hotel's person
  // Dec 10 bug: a person who had once signed in with their Trivedi account could not use a password the manager set (the server still said "use your Trivedi password")
  { const r = await ok('/account/userSave', { email: 'd4@alpha.com', name: 'Dot Four', role: 'desk' }); await ok('/auth/reset', { token: linkToken(r.json.link), password: 'd4ownpass1' }, { keep: true }); }
  assert.equal((await call('POST', '/auth/sso', {}, { keep: true, sso: 'd4@alpha.com' })).status, 200);
  assert.equal((await call('POST', '/auth/login', { email: 'd4@alpha.com', password: 'd4ownpass1' }, { keep: true })).status, 401, 'after a Trivedi sign-in the old Hotel Desk password is gone (one password)');
  await ok('/account/userPassword', { email: 'd4@alpha.com', password: 'easypass1' }, { cookie: gm });
  assert.equal((await call('POST', '/auth/login', { email: 'd4@alpha.com', password: 'easypass1' }, { keep: true })).status, 200, 'the password the manager just set works at once');
  assert.equal((await call('POST', '/auth/sso', {}, { keep: true, sso: 'd4@alpha.com' })).status, 200);
  assert.equal((await call('POST', '/auth/login', { email: 'd4@alpha.com', password: 'easypass1' }, { keep: true })).status, 200, 'and keeps working after a Trivedi sign-in on another device');
  await ok('/account/userEmail', { email: 'd3@alpha.com', newEmail: 'Dot.New@Alpha.com' });
  assert.equal((await call('POST', '/auth/login', { email: 'd3@alpha.com', password: 'gmsetpass1' }, { keep: true })).status, 401);
  assert.equal((await call('POST', '/auth/login', { email: 'dot.new@alpha.com', password: 'gmsetpass1' }, { keep: true })).status, 200);
  assert.equal((await call('POST', '/account/userEmail', { email: 'dot.new@alpha.com', newEmail: 'desk@alpha.com' })).status, 409);      // already taken
  assert.equal((await call('POST', '/account/userEmail', { email: 'ann@alpha.com', newEmail: 'x@alpha.com' }, { cookie: gm })).status, 403);
  const list = (await call('GET', '/account/users')).json.users; assert.ok(list.some(u => u.email === 'dot.new@alpha.com') && !list.some(u => u.email === 'd3@alpha.com'));
});
await t('change my own password; turned-off login is signed out', async () => { assert.equal((await call('POST', '/account/password', { old: 'wrong', new: 'whatever12' }, { cookie: hk })).status, 400); await ok('/account/password', { old: 'maidpassword1', new: 'maidpassword2' }, { cookie: hk }); await ok('/account/userSave', { email: 'maid@alpha.com', name: 'May Maid', role: 'hk', disabled: true }); assert.equal((await call('GET', '/state', null, { cookie: hk })).status, 401); assert.equal((await call('POST', '/auth/login', { email: 'maid@alpha.com', password: 'maidpassword2' }, { keep: true })).status, 401); });
/* ---------- recovery codes ---------- */
let rc1, rc2, rcUser;
const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}$/, GENERIC = "That e-mail and recovery code don't match.";
const recover = (email, code, password, opt) => call('POST', '/auth/recover', { email, code, password, password2: password }, { keep: true, cookie: '', ...opt });
await t('recovery code: made when a login chooses its password (link), listed as Yes/No, only a hash is stored', async () => {
  const r = await ok('/account/userSave', { email: 'rc1@alpha.com', name: 'Rita Code', role: 'desk' }); assert.equal((await call('GET', '/account/users')).json.users.find(u => u.email === 'rc1@alpha.com').hasRecovery, false);
  const s = await ok('/auth/reset', { token: linkToken(r.json.link), password: 'rcpassword1' }, { keep: true }); rc1 = s.json.recoveryCode; rcUser = s.token; assert.match(rc1, CODE_RE);
  assert.equal((await call('GET', '/auth/whoami', null, { cookie: rcUser })).json.user.recovery, true);
  assert.equal((await call('GET', '/account/users')).json.users.find(u => u.email === 'rc1@alpha.com').hasRecovery, true);
  const dump = JSON.stringify(site.dirDb.prepare('SELECT * FROM d_users').all()); assert.equal(dump.includes(rc1), false); assert.equal(dump.includes(rc1.replace(/-/g, '')), false); const row = site.dirDb.prepare('SELECT data FROM d_users WHERE email=?').get('rc1@alpha.com'); assert.match(JSON.parse(row.data).rc.hash, /^[0-9a-f]{128}$/);
  const r2 = await ok('/account/userSave', { email: 'rc2@alpha.com', name: 'Ray Code', role: 'hk' }); rc2 = (await ok('/auth/reset', { token: linkToken(r2.json.link), password: 'rctwopass1' }, { keep: true })).json.recoveryCode; assert.notEqual(rc1, rc2); });
await t('recovery code: works once (any case, dashes and spaces ignored), signs in, signs out other sessions, gives a fresh code', async () => {
  assert.equal((await recover('rc1@alpha.com', rc1, 'short')).status, 400); assert.equal((await call('POST', '/auth/recover', { email: 'rc1@alpha.com', code: rc1, password: 'abcdefgh1', password2: 'different1' }, { keep: true, cookie: '' })).status, 400);   // a typo in the new password does not use up the code
  const typed = ' ' + rc1.toLowerCase().replace(/-/g, ' ') + ' '; const r = await recover('RC1@Alpha.com', typed, 'rcnewpass1'); assert.equal(r.status, 200); assert.match(r.json.recoveryCode, CODE_RE); assert.notEqual(r.json.recoveryCode, rc1);
  assert.equal((await call('GET', '/auth/whoami', null, { cookie: r.token })).status, 200); assert.equal((await call('GET', '/auth/whoami', null, { cookie: rcUser })).status, 401);
  assert.equal((await call('POST', '/auth/login', { email: 'rc1@alpha.com', password: 'rcpassword1' }, { keep: true })).status, 401); assert.equal((await call('POST', '/auth/login', { email: 'rc1@alpha.com', password: 'rcnewpass1' }, { keep: true })).status, 200);
  const again = await recover('rc1@alpha.com', rc1, 'rcsneaky11'); assert.equal(again.status, 401); assert.equal(again.json.error, GENERIC);
  const r3 = await recover('rc1@alpha.com', r.json.recoveryCode, 'rcnewpass2'); assert.equal(r3.status, 200); rc1 = r3.json.recoveryCode; assert.equal((await call('POST', '/auth/login', { email: 'rc1@alpha.com', password: 'rcnewpass2' }, { keep: true })).status, 200); });
await t('recovery code: wrong code and unknown e-mail give the same plain error; 5 wrong tries an hour per e-mail locks it', async () => {
  const a = await recover('rc2@alpha.com', 'AAAA-BBBB-CCCC', 'whatever123'), b = await recover('nobody@nowhere.com', rc2, 'whatever123'); assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.json.error, GENERIC); assert.equal(b.json.error, GENERIC);
  for (let i = 0; i < 3; i++) await recover('rc2@alpha.com', 'AAAA-BBBB-CCC' + i, 'whatever123'); assert.equal((await recover('rc2@alpha.com', 'AAAA-BBBB-CCCD', 'whatever123')).status, 401);   // that was the 5th wrong try
  const locked = await recover('rc2@alpha.com', rc2, 'rctwonew11'); assert.equal(locked.status, 429); assert.equal((await call('POST', '/auth/login', { email: 'rc2@alpha.com', password: 'rctwopass1' }, { keep: true })).status, 200); });
await t('recovery code: a limit per IP address when the server gives one', async () => {
  for (let i = 0; i < 5; i++) await recover('ip' + i + '@alpha.com', 'AAAA-BBBB-CCCC', 'whatever123', { ip: '9.9.9.9' }); const r = await call('POST', '/auth/recover', { email: 'rc1@alpha.com', code: rc1, password: 'whatever123', password2: 'whatever123' }, { keep: true, cookie: '', ip: '9.9.9.9' }); assert.equal(r.status, 429);
  assert.equal((await recover('rc1@alpha.com', 'AAAA-BBBB-CCCC', 'whatever123', { ip: '8.8.8.8' })).status, 401); });
await t('recovery code: a turned-off login is refused with the generic error', async () => {
  await ok('/account/userSave', { email: 'rc1@alpha.com', name: 'Rita Code', role: 'desk', disabled: true }); const r = await recover('rc1@alpha.com', rc1, 'rcoffpass11'); assert.equal(r.status, 401); assert.equal(r.json.error, GENERIC);
  await ok('/account/userSave', { email: 'rc1@alpha.com', name: 'Rita Code', role: 'desk', disabled: false }); });
await t('recovery code: "Make a new recovery code" needs the current password and replaces the old code', async () => {
  const me = (await call('POST', '/auth/login', { email: 'rc1@alpha.com', password: 'rcnewpass2' }, { keep: true })).token;
  assert.equal((await call('POST', '/account/recovery', { password: 'nope' }, { cookie: me })).status, 400); assert.equal((await call('POST', '/account/recovery', { password: 'rcnewpass2' }, { cookie: '' })).status, 401);
  const n = (await ok('/account/recovery', { password: 'rcnewpass2' }, { cookie: me })).json.recoveryCode; assert.match(n, CODE_RE); assert.notEqual(n, rc1);
  assert.equal((await recover('rc1@alpha.com', rc1, 'rcoldcode11')).status, 401); const r = await recover('rc1@alpha.com', n, 'rcfinalpw11'); assert.equal(r.status, 200); rc1 = r.json.recoveryCode; });
await t('recovery code: the master account has one too (none until made)', async () => {
  assert.equal((await call('GET', '/auth/whoami', null, { cookie: master })).json.user.recovery, false); assert.equal((await recover('me@seller.com', 'AAAA-BBBB-CCCC', 'masterpass2')).status, 401);
  const code = (await ok('/account/recovery', { password: 'masterpass1' }, { cookie: master })).json.recoveryCode; assert.match(code, CODE_RE); assert.equal((await call('GET', '/auth/whoami', null, { cookie: master })).json.user.recovery, true);
  const r = await recover('Me@Seller.com', code, 'masterpass2'); assert.equal(r.status, 200); assert.match(r.json.recoveryCode, CODE_RE); master = r.token; assert.equal((await call('GET', '/master/hotels', null, { cookie: master })).status, 200);
  assert.equal((await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).status, 401); });
await t('night audit: posts room + tax, no-shows, rolls the date, dirties occupied rooms', async () => { const pending = (await st()).res.filter(r => r.status === 'reserved' && r.arrive <= D).length; assert.equal((await op('nightAudit', { date: addDays(D, 3) })).status, 409); const a = (await okOp('nightAudit', { date: D })).audit; assert.equal(a.posted, 2); assert.equal(a.noShows.length, pending); assert.equal(a.revenue, 8100 + 8000); assert.equal(a.newDate, addDays(D, 1));
  const s = await st(); assert.equal(s.config.bdate, addDays(D, 1)); assert.equal(s.roomstate['102'].cond, 'D'); assert.deepEqual((await folio(wid)).lines.map(l => [l.code, l.amount]), [['RM', 8000]]); assert.equal((await folio(id1)).balance, 8929); assert.equal((await st(ownerB)).config.bdate, D); });
await t('second audit extends a guest who did not check out', async () => { const a = (await okOp('nightAudit', { date: addDays(D, 1) })).audit; assert.equal(a.extended.length, 2); assert.equal((await st()).res.find(r => r.id === wid).depart, addDays(D, 2)); });
await t('reports and find', async () => { const c = (await call('GET', `/report?name=closeout&from=${D}&to=${addDays(D, 2)}`)).json; assert.equal(c.rows.find(r => r.code === 'RM').total, 8100 - 1000 + 8100 + 8000 + 8100 + 8000); const s = (await call('GET', `/report?name=stats&from=${D}&to=${addDays(D, 2)}`)).json; assert.equal(s.rows.length, 3); assert.equal((await call('GET', `/report?name=history&from=${D}&to=${D}`)).json.noshow.length, 1); assert.equal((await call('GET', `/report?name=shift&from=${D}&to=${D}`)).json.rows.some(r => r.user === 'Ann Owner' && r.code === 'VI'), true); assert.equal((await call('GET', '/find?q=walk')).json.list.length, 1); assert.equal((await call('GET', '/find?q=10001')).json.list[0].last, 'Smith'); assert.equal((await call('GET', '/find?q=walk', null, { cookie: ownerB })).json.list.length, 0); });
await t('journal: pick the transactions (owner, Dec 11): all, all charges, all payments, a payment group, one code; total adds up', async () => {
  const q = c => call('GET', `/report?name=journal&from=${D}&to=${addDays(D, 2)}` + (c ? '&code=' + encodeURIComponent(c) : '')).then(r => r.json);
  const all = await q(''), codes = (await call('GET', '/state')).json.config.codes, pay = new Set(codes.filter(k => ['CASH', 'CRED', 'AREC', 'GFTCRD'].includes(k.type)).map(k => k.code));
  assert.ok(all.rows.length > 5); assert.equal(all.total, all.rows.reduce((t, l) => t + l.amount, 0));
  const ch = await q('kind:charge'), py = await q('kind:pay'); assert.ok(ch.rows.length && py.rows.length);
  assert.ok(ch.rows.every(l => !pay.has(l.code)) && py.rows.every(l => pay.has(l.code))); assert.equal(ch.rows.length + py.rows.length, all.rows.length, 'charges + payments = everything');
  const rm = await q('RM'); assert.ok(rm.rows.length && rm.rows.every(l => l.code === 'RM')); assert.equal(rm.total, all.rows.filter(l => l.code === 'RM').reduce((t, l) => t + l.amount, 0));
  const cash = await q('type:CASH'), cashCodes = new Set(codes.filter(k => k.type === 'CASH').map(k => k.code)); assert.ok(cash.rows.every(l => cashCodes.has(l.code)));
  assert.equal((await q('NOPE')).rows.length, 0);
  const cr = await q('type:CRED'), both = await q('type:CASH,type:CRED'); assert.equal(both.rows.length, cash.rows.length + cr.rows.length, 'cash and cards together'); assert.equal(both.total, cash.total + cr.total);
  const mix = await q('RM,kind:pay'); assert.equal(mix.rows.length, rm.rows.length + py.rows.length); assert.equal((await q('kind:charge,kind:pay')).rows.length, all.rows.length); });
await t('closeout2: opening, today, adjustments, PTD and YTD per code, grouped by type', async () => { const j = (await call('GET', `/report?name=journal&from=${D}&to=${addDays(D, 2)}`)).json.rows; const sum = (code, f) => j.filter(l => l.code === code && f(l)).reduce((s, l) => s + l.amount, 0);
  const x = (await call('GET', `/report?name=closeout2&date=${D}`)).json; assert.equal(x.date, D); assert.deepEqual(x.groups.map(g => g.type), ['CASH', 'CRED', 'ROOM', 'TAX']); assert.deepEqual(x.groups.map(g => g.label), ['CASH', 'CREDIT CARDS', 'ROOM REVENUE', 'TAX']);   // labels as on the Choice Advantage closeout (Dec 13 2026)
  const rm = x.groups.find(g => g.type === 'ROOM').rows.find(r => r.code === 'RM'); assert.deepEqual([rm.opening, rm.today, rm.adj, rm.net, rm.ptd, rm.ytd, rm.name], [0, 8100 + 8100 + 8000, -1000, 8100 - 1000 + 8100 + 8000, 8100 - 1000 + 8100 + 8000, 8100 - 1000 + 8100 + 8000, 'Room Charge']);   // like Choice: today's totals leave out adjustments; net = totals + adjustments
  assert.equal(x.groups.find(g => g.type === 'CRED').rows[0].today, -8929); assert.ok(x.groups.find(g => g.type === 'CASH').rows.some(r => r.code === 'GR')); { const nm = x.groups.flatMap(g => g.rows.map(r => r.name)); for (const g of x.groups) assert.deepEqual(g.rows.map(r => r.name), [...g.rows.map(r => r.name)].sort((a, b) => a.localeCompare(b)), 'A to Z by description'); } assert.equal(x.groups.find(g => g.type === 'CASH').total.today, 1102);
  assert.equal(x.grand.net, j.filter(l => l.bdate === D).reduce((s, l) => s + l.amount, 0)); assert.equal(x.grand.net, x.grand.today + x.grand.adj); assert.equal(x.groups.reduce((s, g) => s + g.total.today, 0), x.grand.today);
  // the day after: yesterday's lines are the opening balance; month and year to date follow the calendar
  const y = (await call('GET', `/report?name=closeout2&date=${addDays(D, 1)}`)).json, r2 = y.groups.find(g => g.type === 'ROOM').rows.find(r => r.code === 'RM'), d1 = addDays(D, 1);
  assert.equal(r2.opening, sum('RM', l => l.bdate === D && l.bdate.slice(0, 4) === d1.slice(0, 4)));   /* the opening balance is 'this year, before the date': on Jan 1 the year starts at 0 (this failed only when the test ran on Dec 31) */ assert.equal(r2.today, sum('RM', l => l.bdate === d1)); assert.equal(r2.today, 8100 + 8000); assert.equal(r2.adj, 0); assert.equal(r2.ytd, r2.opening + r2.today); assert.equal(r2.ptd, sum('RM', l => l.bdate.slice(0, 7) === d1.slice(0, 7) && l.bdate <= d1)); assert.ok(r2.ptd <= r2.ytd);
  assert.equal((await call('GET', `/report?name=closeout2&date=${addDays(D, 400)}`)).json.groups.length, 0); });
await t('owner posts a payment that was taken but not entered: earlier business date and for the clerk who took it', async () => {
  const st = (await call('GET', '/state')).json, bd = st.config.bdate, r = st.res.find(x => x.status === 'inhouse') || st.res[0], prev = new Date(Date.parse(bd) - 864e5).toISOString().slice(0, 10);
  const x = await op('post', { res: r.id, kind: 'payment', code: 'CA', amount: 1234, comment: 'late', bdate: prev, asUser: 'RHONDA' }); assert.equal(x.status, 200, JSON.stringify(x.json));
  const l = (await call('GET', '/folio?id=' + r.id)).json.lines.pop(); assert.equal(l.bdate, prev); assert.equal(l.user, 'RHONDA'); assert.match(l.comment, /entered by/);
  const far = await op('post', { res: r.id, kind: 'payment', code: 'CA', amount: 100, bdate: '2000-01-01' }); assert.equal(far.status, 400);
  const rep = (await call('GET', `/report?name=shift2&date=${prev}&user=RHONDA`)).json; assert.ok(rep.codes.find(g => g.code === 'CA').rows.some(x => x.amount === -1234)); });
await t('line edit on a tax line: type 0 to take that one tax off; the charge itself then cannot be edited (no double reversal)', async () => {
  const st = (await call('GET', '/state')).json, r = st.res.find(x => x.status === 'inhouse') || st.res[0];
  assert.equal((await op('post', { res: r.id, kind: 'charge', code: 'PET', amount: 1000, comment: '' })).status, 200);
  let L = (await call('GET', '/folio?id=' + r.id)).json.lines; const ch = L.filter(l => l.code === 'PET').pop(), tx = L.filter(l => l.id > ch.id && l.par === 'PET'); assert.ok(tx.length >= 1);
  const before = (await call('GET', '/folio?id=' + r.id)).json.balance;
  assert.equal((await op('lineEdit', { res: r.id, id: tx[0].id, amount: 0, reason: 'tax exempt' })).status, 200);
  assert.equal((await call('GET', '/folio?id=' + r.id)).json.balance, before - tx[0].amount);
  assert.equal((await op('lineEdit', { res: r.id, id: tx[0].id, amount: 0, reason: 'again' })).status, 400);
  assert.equal((await op('lineEdit', { res: r.id, id: ch.id, amount: 500, reason: 'x' })).status, 400); });
await t('night audit report e-mail: addresses saved, report has every section, sending again prepares one mail per address', async () => {
  assert.equal((await op('configSave', { config: { auditMail: 'gm@example.com, Mgr@Example.com' } })).status, 200);
  const st = (await call('GET', '/state')).json; assert.equal(st.config.auditMail, 'gm@example.com, mgr@example.com');
  assert.equal((await op('configSave', { config: { auditMail: 'not an address' } })).status, 400);
  const v = await op('auditMailPreview', { date: D }); assert.equal(v.status, 200, JSON.stringify(v.json)); for (const sec of ['Night Audit', 'Room Charges', 'Daily Sales', 'Receipts - Detail', 'Room Status', 'Guests (Pax)']) assert.ok(v.json.html.includes(sec), sec);
  const x = await op('auditMailSend', { date: D }); assert.equal(x.status, 200); assert.equal(x.json.sent, 2);
  assert.equal((await op('auditMailSend', { date: '1999-01-01' })).status, 404); });
await t('payment line edit (owner): move a payment posted today to yesterday for the clerk; today nets to 0, yesterday shows it', async () => {
  const st = (await call('GET', '/state')).json, bd = st.config.bdate, r = st.res.find(x => x.status === 'inhouse') || st.res[0], prev = new Date(Date.parse(bd) - 864e5).toISOString().slice(0, 10);
  assert.equal((await op('post', { res: r.id, kind: 'payment', code: 'CA', amount: 36000, comment: 'Cash received 360.00' })).status, 200);
  const L = (await call('GET', '/folio?id=' + r.id)).json.lines.pop(); const b0 = (await call('GET', '/folio?id=' + r.id)).json.balance;
  const today0 = (await call('GET', `/report?name=shift2&date=${bd}`)).json.codes.find(g => g.code === 'CA').total;
  const x = await op('lineEdit', { res: r.id, id: L.id, amount: 36000, bdate: prev, asUser: 'RHONDA', reason: 'Taken yesterday by Rhonda' }); assert.equal(x.status, 200, JSON.stringify(x.json));
  assert.equal((await call('GET', '/folio?id=' + r.id)).json.balance, b0);
  assert.equal((await call('GET', `/report?name=shift2&date=${bd}`)).json.codes.find(g => g.code === 'CA').total, today0 + 36000);
  assert.ok((await call('GET', `/report?name=shift2&date=${prev}&user=RHONDA`)).json.codes.find(g => g.code === 'CA').rows.some(z => z.amount === -36000));
  assert.equal((await op('lineEdit', { res: r.id, id: L.id, amount: 1, reason: 'again' })).status, 400); });
await t('payment line edit of an earlier day (Erin/Shay, Dec 10): both correction lines go on the day it was posted; today and that clerk\'s today report do not change', async () => {
  const st = (await call('GET', '/state')).json, bd = st.config.bdate, prev = new Date(Date.parse(bd) - 864e5).toISOString().slice(0, 10), card = st.config.codes.find(k => k.type === 'CRED');
  const r = st.res.find(x => x.status === 'inhouse') || st.res[0], F = async () => (await call('GET', '/folio?id=' + r.id)).json;
  const L = (await F()).lines.filter(l => l.bdate === prev && l.code === 'CA' && l.user === 'RHONDA' && l.amount === -36000).pop(); assert.ok(L, 'the payment Rhonda took yesterday (made by the test above)');
  const rep = async (d, u) => (await call('GET', `/report?name=shift2&date=${d}${u ? '&user=' + u : ''}`)).json;
  const todayAll = await rep(bd), b0 = (await F()).balance, y0 = await rep(prev, 'RHONDA'), tot = (R, c) => (R.codes.find(g => g.code === c) || { total: 0 }).total, rhT0 = (await rep(bd, 'RHONDA')).codes.reduce((n, g) => n + g.rows.length, 0);
  const x = await op('lineEdit', { res: r.id, id: L.id, amount: 36000, code: card.code, last4: '8881', reason: 'put in wrong by mistake' }); assert.equal(x.status, 200, JSON.stringify(x.json));
  const f = await F(), back = f.lines.find(l => String(l.comment).startsWith('EDIT #' + L.id + ':')), nl = f.lines.find(l => l.repl === L.id);
  assert.equal(back.bdate, prev, 'taken off on the day it was posted'); assert.equal(nl.bdate, prev, 'the card goes on that day too'); assert.equal(nl.code, card.code); assert.equal(back.user, 'RHONDA'); assert.equal(nl.user, 'RHONDA'); assert.equal(f.balance, b0);
  assert.deepEqual((await rep(bd)).codes.map(g => [g.code, g.total]), todayAll.codes.map(g => [g.code, g.total]), 'today\'s reports do not change');
  assert.equal((await rep(bd, 'RHONDA')).codes.reduce((n, g) => n + g.rows.length, 0), rhT0, 'nothing new on Rhonda today');
  const y = await rep(prev, 'RHONDA'); assert.equal(tot(y, 'CA'), tot(y0, 'CA') + 36000, 'yesterday: the cash is gone'); assert.equal(tot(y, card.code), tot(y0, card.code) - 36000, 'yesterday: the card shows instead'); });
await t('payment line edit: change Cash to a card (paid by) with the last 4; the old cash comes off, the card takes its place', async () => {
  const st = (await call('GET', '/state')).json, r = st.res.find(x => x.status === 'inhouse') || st.res[0], card = st.config.codes.find(k => k.type === 'CRED');
  assert.equal((await op('post', { res: r.id, kind: 'payment', code: 'CA', amount: 7000, comment: '...9416 Friday Night' })).status, 200);
  const L = (await call('GET', '/folio?id=' + r.id)).json.lines.pop(), b0 = (await call('GET', '/folio?id=' + r.id)).json.balance;
  assert.equal((await op('lineEdit', { res: r.id, id: L.id, amount: 7000, code: 'DB', reason: 'x' })).status, 400);
  const x = await op('lineEdit', { res: r.id, id: L.id, amount: 7000, code: card.code, last4: '9416', reason: 'Guest paid by card' }); assert.equal(x.status, 200, JSON.stringify(x.json));
  const F = (await call('GET', '/folio?id=' + r.id)).json, nl = F.lines.filter(l => l.code === card.code).pop(); assert.equal(F.balance, b0);
  assert.equal(nl.amount, -7000); assert.equal(nl.repl, L.id); assert.ok(nl.comment.startsWith('…9416 Friday Night'), nl.comment); assert.equal(F.lines.filter(l => l.code === 'CA' && String(l.comment).startsWith('EDIT #' + L.id)).length, 1); });
await t('adjustment line edit (Erin): change the size of an ADJ credit with its taxes, then take it off; a plain negative line cannot be edited', async () => {
  const st = (await call('GET', '/state')).json, r = st.res.find(x => x.status === 'inhouse') || st.res[0], F = async () => (await call('GET', '/folio?id=' + r.id)).json;
  const b0 = (await F()).balance; assert.equal((await op('post', { res: r.id, kind: 'adjust', code: 'RM', amount: 5000, comment: 'meant to refund' })).status, 200);
  const f1 = await F(), A = f1.lines.filter(l => l.code === 'RM' && l.amount === -5000).pop(), tax1 = b0 - f1.balance - 5000; assert.ok(/^ADJ:/.test(A.comment)); assert.ok(tax1 > 0, 'room tax came off too');
  const x = await op('lineEdit', { res: r.id, id: A.id, amount: 2000, reason: 'only 20 was owed back' }); assert.equal(x.status, 200, JSON.stringify(x.json));
  const f2 = await F(), N = f2.lines.find(l => l.repl === A.id); assert.equal(N.amount, -2000); assert.ok(/^ADJ:/.test(N.comment)); assert.equal(b0 - f2.balance, 2000 + Math.round(tax1 * 2000 / 5000));
  assert.equal((await op('lineEdit', { res: r.id, id: N.id, amount: 0, reason: 'not needed' })).status, 200); assert.equal((await F()).balance, b0);
  assert.equal((await op('lineEdit', { res: r.id, id: A.id, amount: 1000, reason: 'again' })).status, 400); });
await t('lines posted by the owner are marked own (the folio By column stays blank for them)', async () => {
  const st = (await call('GET', '/state')).json, r = st.res.find(x => x.status === 'inhouse') || st.res[0];
  assert.equal((await op('post', { res: r.id, kind: 'charge', code: 'PET', amount: 500, comment: '' })).status, 200);
  const L = (await call('GET', '/folio?id=' + r.id)).json.lines; const ch = L.filter(l => l.code === 'PET').pop(); assert.equal(ch.own, 1); });
await t('tapehist: past stays for the Tape Chart, at most 62 days at a time', async () => { const x = (await call('GET', `/tapehist?from=2000-01-01&to=2100-01-01`)).json; assert.ok(Array.isArray(x.res)); assert.ok((Date.parse(x.to) - Date.parse(x.from)) / 864e5 <= 62); for (const r of x.res) { assert.equal(r.status, 'out'); assert.ok(r.room); assert.equal(r.phone, undefined); } });
await t('shift2: payments by code with the lines behind them, user filter', async () => { const x = (await call('GET', `/report?name=shift2&date=${D}`)).json; assert.deepEqual(x.codes.map(g => g.code), ['CA', 'VI', 'GR']); assert.equal(x.codes[0].total, 0);   // Cash is always listed, 0.00 when none assert.equal(x.grand, -8929 + 1102); assert.deepEqual(x.users, ['Ann Owner']);
  const vi = x.codes.find(g => g.code === 'VI'); assert.equal(vi.total, -8929); assert.equal(vi.rows.length, 1); assert.deepEqual([vi.rows[0].accType, vi.rows[0].account, vi.rows[0].name, vi.rows[0].room, vi.rows[0].amount, vi.rows[0].adj, vi.rows[0].user], ['Guest', '10001', 'SMITH, ANN', '103', -8929, 0, 'Ann Owner']); assert.match(vi.rows[0].comment, /4242/);
  assert.equal(x.beginBank, 0); assert.equal(x.cashIn, -1102); assert.equal(x.drawer, 0); assert.equal(x.overShort, 1102); const z = (await call('GET', `/report?name=shift2&date=${D}&drawer=500`)).json; assert.equal(z.overShort, 500 + 1102);
  assert.equal((await call('GET', `/report?name=shift2&date=${D}&user=Nobody`)).json.grand, 0); assert.equal((await call('GET', `/report?name=shift2&date=${D}&user=Ann%20Owner`)).json.grand, x.grand); });
await t('stats2: room counts and revenue for a closed date; last year is zero; month and year to date', async () => { const x = (await call('GET', `/report?name=stats2&from=${D}`)).json, d = x.cols.day; assert.equal(x.to, D); assert.equal(x.includesToday, false);
  assert.deepEqual([d.total, d.ooo, d.avail, d.sold, d.revRooms, d.occupied], [55, 1, 54, 2, 2, 2]); assert.equal(d.roomRev, 8100 - 1000 + 8100 + 8000); assert.equal(d.adr, Math.round(d.roomRev / 2)); assert.equal(d.occAvail, Math.round(2 / 54 * 10000) / 100); assert.equal(d.occTotal, Math.round(2 / 55 * 10000) / 100); assert.equal(d.revpar, Math.round(d.roomRev / 54)); assert.equal(d.strRevpar, Math.round(d.roomRev / 55)); assert.equal(d.roomTaxed + d.roomExempt, d.roomRev); assert.equal(d.roomExempt, 8000, 'the tax-exempt walk-in (Walker) is Room Rev (Exempt From All Tax)'); assert.equal(d.walkIns, 1); assert.equal(d.stay, 2); assert.equal(d.adrOcc, d.adr);   // Choice: RevPar over rooms available, STR RevPar over all rooms
  const jd = (await call('GET', `/report?name=journal&from=${D}&to=${D}`)).json.rows; assert.equal(d.tax, jd.filter(l => ['T1', 'T2', 'T3'].includes(l.code)).reduce((s, l) => s + l.amount, 0)); assert.ok(d.tax > 0); assert.equal(d.totalRev, d.roomRev + d.otherRev, 'Total Revenue leaves tax out, like Choice'); assert.equal(d.payments, -8929 + 1102);
  for (const k of ['lyPtd', 'lyYtd']) assert.deepEqual([x.cols[k].total, x.cols[k].sold, x.cols[k].roomRev, x.cols[k].totalRev, x.cols[k].payments, x.cols[k].adr], [0, 0, 0, 0, 0, 0]);
  const r = (await call('GET', `/report?name=stats2&from=${D}&to=${addDays(D, 1)}`)).json; assert.equal(r.cols.day.total, 110); assert.equal(r.cols.day.sold, 4); assert.equal(r.cols.ytd.sold, addDays(D, 1).slice(0, 4) === D.slice(0, 4) ? 4 : 2);   /* year to date follows the calendar: run on Dec 31, the second day is the first day of a new year */ assert.ok(r.cols.ptd.sold >= 2 && r.cols.ptd.sold <= 4);
  const live = (await call('GET', `/report?name=stats2&from=${addDays(D, 2)}`)).json; assert.equal(live.includesToday, true); assert.equal(live.cols.day.total, 55); assert.equal(live.cols.day.sold, (await st()).stats.sold); });
await t('activity: reservations created in the dates, any status, with room nights', async () => { const all = (await st()).res, mine = all.filter(r => r.created); const x = (await call('GET', `/report?name=activity&from=${addDays(D, -1)}&to=${addDays(D, 1)}`)).json; assert.equal(x.count, mine.length); assert.equal(x.rows.length, mine.length); assert.equal(x.count, 4);
  const smith = x.rows.find(r => r.conf === '10001'); assert.deepEqual([smith.name, smith.status, smith.nights, smith.type, smith.room, smith.user], ['Smith, Ann', 'I', 2, 'NQQ', '103', 'Ann Owner']); assert.equal(smith.rate, 8100); assert.equal(x.rows.find(r => r.conf === '10002').status, 'R');
  assert.equal(x.roomNights, x.rows.filter(r => r.status !== 'C' && r.status !== 'N').reduce((s, r) => s + r.nights, 0)); assert.equal(x.roomNights, 5); assert.deepEqual(x.rows.map(r => r.status), ['I', 'N', 'I', 'R']);
  const nq = (await call('GET', `/report?name=activity&from=${addDays(D, -1)}&to=${addDays(D, 1)}&type=NQ`)).json; assert.equal(nq.count, mine.filter(r => r.type === 'NQ').length); assert.ok(nq.count >= 1); assert.equal((await call('GET', `/report?name=activity&from=${addDays(D, -30)}&to=${addDays(D, -20)}`)).json.count, 0);
  const byName = (await call('GET', `/report?name=activity&from=${addDays(D, -1)}&to=${addDays(D, 1)}&sort=name`)).json.rows.map(r => r.name); assert.deepEqual(byName, [...byName].sort((a, b) => a.localeCompare(b))); });
await t('setup: cannot remove a room with a guest or the RM code', async () => { const c = (await st()).config; assert.equal((await op('configSave', { config: { rooms: c.rooms.filter(r => r.no !== '102') } })).status, 409); assert.equal((await op('configSave', { config: { codes: c.codes.filter(k => k.code !== 'RM') } })).status, 400); await okOp('configSave', { config: { types: c.types.map(t => t.code === 'NK' ? { ...t, rate: 8900 } : t) } }); assert.equal((await st()).config.types.find(t => t.code === 'NK').rate, 8900); });
await t('setup forms: room flags, policies, property fields, posting code types, a room type that still has rooms', async () => {
  const c = (await st()).config, rooms = c.rooms.map(r => r.no === '103' ? { ...r, nosmoke: true, accessible: true, rentLast: true } : r);
  await okOp('configSave', { config: { rooms } }); let r103 = (await st()).config.rooms.find(r => r.no === '103'); assert.deepEqual([r103.nosmoke, r103.accessible, r103.rentLast], [true, true, true]);
  await okOp('configSave', { config: { rooms: (await st()).config.rooms.map(r => r.no === '103' ? { no: r.no, type: r.type, floor: r.floor } : r) } }); r103 = (await st()).config.rooms.find(r => r.no === '103'); assert.equal(r103.rentLast, true, 'flags kept when not sent');
  await okOp('configSave', { config: { rooms: (await st()).config.rooms.map(r => r.no === '103' ? { ...r, rentLast: false, accessible: false, nosmoke: false } : r) } });
  assert.equal((await op('configSave', { config: { types: c.types.filter(t => t.code !== 'NQQ') } })).status, 400);
  assert.equal((await op('configSave', { config: { codes: c.codes.map(k => k.code === 'CA' ? { ...k, type: 'BOGUS' } : k) } })).status, 400);
  await okOp('configSave', { config: { gm: 'Pat Manager', city: 'Louisville', state: 'KY', zip: '40202', resPhone: '502-555-0100', fax: '502-555-0101', taxId: '12-3456789' } }); const c2 = (await st()).config; assert.deepEqual([c2.gm, c2.city, c2.state, c2.zip, c2.resPhone, c2.fax, c2.taxId], ['Pat Manager', 'Louisville', 'KY', '40202', '502-555-0100', '502-555-0101', '12-3456789']);
  assert.equal((await op('configSave', { config: { policies: { cancelHours: 24, deposit: -5 } } })).status, 400); assert.equal((await op('configSave', { config: { policies: { cancelHours: 'x' } } })).status, 400);
  await okOp('configSave', { config: { policies: { cancelHours: 48, deposit: 2500, hold: 5000, pets: 'yes', petFee: 1500, smokingFee: 25000.4, other: 'Quiet hours 10 PM.', cancelText: 'x'.repeat(2000) } } });
  const p = (await st()).config.policies; assert.deepEqual([p.cancelHours, p.deposit, p.hold, p.pets, p.petFee, p.smokingFee, p.other, p.cancelText.length], [48, 2500, 5000, 'yes', 1500, 25000, 'Quiet hours 10 PM.', 1500]);
  await okOp('configSave', { config: { regText: 'Terms. '.repeat(700) } }); assert.equal((await st()).config.regText.length, 4000);
  await okOp('configSave', { config: { policies: { cancelText: '', pets: 'weird' } } }); assert.equal((await st()).config.policies.pets, 'no'); });
let co, grp;
await t('rates by date: a weekend line changes the quote night by night; a typed rate overrides', async () => { const F = addDays(D, 20), c = (await st()).config; await okOp('configSave', { config: { rateRules: [{ name: 'Event', from: addDays(F, 1), to: addDays(F, 1), type: 'NQQ', rate: 15000 }, { name: 'bad', from: F, to: F, type: 'ZZZ', rate: 1 }].slice(0, 1) } }); assert.equal((await op('configSave', { config: { rateRules: [{ name: 'bad', from: F, to: F, type: 'ZZZ', rate: 1 }] } })).status, 400);
  const id = (await okOp('resSave', { last: 'Rates', arrive: F, depart: addDays(F, 3), type: 'NQQ' })).id; let r = (await folio(id)).res; assert.deepEqual(Object.values(r.rates), [8500, 15000, 8500]); await okOp('resSave', { id, rate: 9900, rateManual: true }); r = (await folio(id)).res; assert.equal(r.rate, 9900); assert.equal(r.rates, null); await okOp('resSave', { id, rateManual: false }); assert.deepEqual(Object.values((await folio(id)).res.rates), [8500, 15000, 8500]); await okOp('cancel', { id }); });
await t('company with a negotiated rate and a direct-bill account', async () => { co = (await okOp('companySave', { name: 'Acme Drilling', contact: 'Pat', directBill: true, limit: 50000, rate: 7000 })).id; assert.equal((await op('companySave', { id: co, name: 'Acme Drilling', directBill: true, limit: 999999 }, { cookie: desk })).status, 403);
  const id = (await okOp('resSave', { last: 'Driller', first: 'Dan', arrive: addDays(D, 2), depart: addDays(D, 4), type: 'NK', room: '107', companyId: co })).id; const r = (await folio(id)).res; assert.equal(r.company, 'Acme Drilling'); assert.deepEqual(Object.values(r.rates), [7000, 7000]);
  const plain = (await okOp('resSave', { last: 'Nocomp', arrive: addDays(D, 2), depart: addDays(D, 3), type: 'NK', room: '128' })).id; await okOp('post', { res: plain, kind: 'charge', code: 'MS', amount: 1000 }); assert.equal((await op('post', { res: plain, kind: 'payment', code: 'DB', amount: 1062 })).status, 400);
  await okOp('post', { res: id, kind: 'charge', code: 'RM', amount: 7000 }); await okOp('post', { res: id, kind: 'payment', code: 'DB', amount: 7717 }); assert.equal((await folio(id)).balance, 0); let c = (await call('GET', '/company?id=' + co)).json; assert.equal(c.balance, 7717); assert.equal(c.ledger[0].kind, 'invoice');
  await okOp('post', { res: id, kind: 'charge', code: 'RM', amount: 60000 }); assert.equal((await op('post', { res: id, kind: 'payment', code: 'DB', amount: 60000 }, { cookie: desk })).status, 409);
  await okOp('arPay', { company: co, code: 'CK', amount: 5000, comment: 'check 1001' }); assert.equal((await call('GET', '/company?id=' + co)).json.balance, 2717); const ag = (await call('GET', '/report?name=araging')).json.rows.find(x => x.id === co); assert.equal(ag.cur, 2717); assert.equal(ag.balance, 2717); assert.equal((await st()).arBal[co], 2717); });
await t('group block holds rooms from everyone else, members pick up at the group rate, cut-off releases', async () => { const G = addDays(D, 40); assert.equal((await op('groupSave', { name: 'Too Big', arrive: G, depart: addDays(G, 2), blocks: { SNQQ: 9 } })).status, 409);
  grp = (await okOp('groupSave', { name: 'Smith Wedding', arrive: G, depart: addDays(G, 2), cutoff: addDays(D, 30), blocks: { SNQQ: 3 }, rates: { SNQQ: 9000 } })).id;
  assert.equal((await op('resSave', { last: 'Outsider', arrive: G, depart: addDays(G, 1), type: 'SNQQ' })).status, 409); const m1 = (await okOp('resSave', { last: 'Guest1', arrive: G, depart: addDays(G, 2), type: 'SNQQ', groupId: grp })).id; assert.deepEqual(Object.values((await folio(m1)).res.rates), [9000, 9000]); assert.equal((await op('resSave', { last: 'Early', arrive: addDays(G, -1), depart: addDays(G, 1), type: 'SNQQ', groupId: grp })).status, 400);
  const g = (await call('GET', '/group?id=' + grp)).json; assert.equal(g.members.length, 1); const pu = (await call('GET', '/report?name=grouppickup')).json.rows.find(x => x.id === grp); assert.deepEqual([pu.blocked, pu.picked, pu.left, pu.revenue], [3, 1, 2, 18000]);
  await okOp('groupSave', { id: grp, cutoff: addDays(D, -1) }); await okOp('resSave', { last: 'Outsider', arrive: G, depart: addDays(G, 1), type: 'SNQQ' }); });
await t('package posts every night with the room; cashier shift counts the cash; guest e-mails go out', async () => { await okOp('configSave', { config: { packages: [{ code: 'BKF', name: 'Breakfast', price: 1200, charge: 'MS' }], requireShift: true } }); const pid = (await okOp('walkIn', { last: 'Packer', first: 'Pia', email: 'pia@guest.com', depart: addDays((await st()).config.bdate, 1), type: 'NK', room: '131', pkg: 'BKF', rate: 8000 })).id;
  assert.equal((await op('post', { res: pid, kind: 'payment', code: 'CA', amount: 1000 }, { cookie: desk })).status, 400); assert.equal((await op('shiftOpen', { cash: 20000 }, { cookie: desk })).status, 200); assert.equal((await op('shiftOpen', { cash: 1 }, { cookie: desk })).status, 400); assert.equal((await st(desk)).shift.openCash, 20000);
  assert.equal((await op('post', { res: pid, kind: 'payment', code: 'CA', amount: 5000 }, { cookie: desk })).status, 200); assert.equal((await op('post', { res: pid, kind: 'payment', code: 'VI', amount: 2000 }, { cookie: desk })).status, 200); assert.equal((await op('arPay', { company: co, code: 'CA', amount: 717 }, { cookie: desk })).status, 200);
  const cl = (await op('shiftClose', { counted: 25700 }, { cookie: desk })).json.summary; assert.equal(cl.cashIn, 5717); assert.equal(cl.expected, 25717); assert.equal(cl.overShort, -17); assert.equal((await st(desk)).shift, null);
  { const bd0 = (await st()).config.bdate, z = (await call('GET', `/report?name=shift2&date=${bd0}&user=Dee%20Desk&drawer=25700`)).json; assert.equal(z.beginBank, 20000); assert.equal(z.cashIn, 5717); assert.equal(z.overShort, -17); assert.deepEqual(z.codes.map(g => [g.code, g.total]), [['CA', -5717], ['VI', -2000]]); assert.deepEqual(z.codes[0].rows.map(r => r.accType), ['Guest', 'Company']); assert.ok(z.codes[0].rows.every(r => r.shift > 0)); }
  const bd = (await st()).config.bdate; await okOp('nightAudit', { date: bd }); const f = await folio(pid); assert.ok(f.lines.some(l => l.descr === 'Miscellaneous' && l.comment === 'Package: Breakfast' && l.amount === 1200)); assert.ok(f.lines.some(l => l.code === 'RM' && l.amount === 8000));
  const n0 = site.mails.length; assert.equal((await okOp('emailConf', { id: pid })).to, 'pia@guest.com'); assert.match(site.mails.at(-1).text, /Account Number: \d+/); assert.match(site.mails.at(-1).text, /Hotel Policies:\nPlease cancel at least 24 hours/); assert.match(site.mails.at(-1).text, /Check in begins at 3:00 PM/); assert.equal(site.mails.at(-1).fromName, 'Alpha Inn'); await okOp('emailFolio', { id: pid }); assert.match(site.mails.at(-1).text, /Balance/); assert.equal(site.mails.length, n0 + 2); assert.equal((await op('emailConf', { id: id1 })).status, 400);
  assert.equal((await site.handle({ method: 'POST', path: '/internal/mail', body: { to: 'x@y.com', subject: 's', text: 't' }, cookie })).status, 404); });
await t('crib, rollaway and suppress rate are saved; e-mailed confirmation says "Rate: on file"', async () => { const bd = (await st()).config.bdate, e = { last: 'Cribb', first: 'Cara', email: 'cara@guest.com', arrive: bd, depart: addDays(bd, 2), type: 'NK', rate: 9900, crib: true, rollaway: true, suppressRate: true };
  const id = (await okOp('resSave', e)).id; let r = (await folio(id)).res; assert.deepEqual([r.crib, r.rollaway, r.suppressRate], [true, true, true]);
  await okOp('emailConf', { id }); assert.match(site.mails.at(-1).text, /Rate: on file/); assert.ok(!/99\.00/.test(site.mails.at(-1).text));
  await okOp('resSave', { id, crib: false, suppressRate: false }); r = (await folio(id)).res; assert.deepEqual([r.crib, r.rollaway, r.suppressRate], [false, true, false]);
  await okOp('emailConf', { id }); assert.match(site.mails.at(-1).text, /99\.00 plus tax per night/); assert.ok((await st()).res.find(x => x.id === id).rollaway); });
await t('Do Not Rent: add needs a reason and a name or ID; new reservation and walk-in get 428 until dnrOk; history line; match by ID', async () => {
  const bd = (await st()).config.bdate, n2 = addDays(bd, 1);
  { const r = await ok('/account/userSave', { email: 'maid2@alpha.com', name: 'Mae Maid', role: 'hk' }); hk = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'maid2password1' }, { keep: true })).token; }
  assert.equal((await op('dnrAdd', { last: 'Trouble', first: 'Tim' })).status, 400); assert.equal((await op('dnrAdd', { reason: 'Damage' })).status, 400); assert.equal((await op('dnrAdd', { last: 'Trouble', first: 'Tim', reason: 'Left a mess' }, { cookie: hk })).status, 403);
  const add = await okOp('dnrAdd', { last: 'Trouble', first: 'Tim', guestId: 'D-123 456', phone: '555-0100', reason: 'Left the room damaged' }); assert.ok(add.id > 0);
  let s = await st(); assert.equal(s.dnr.length, 1); assert.deepEqual([s.dnr[0].last, s.dnr[0].reason, s.dnr[0].by], ['Trouble', 'Left the room damaged', 'Ann Owner']);
  let r = await op('resSave', { last: ' trouble ', first: 'TIM', arrive: bd, depart: n2, type: 'NK' }); assert.equal(r.status, 428); assert.match(r.json.error, /^DO NOT RENT: TROUBLE, TIM\. Reason: Left the room damaged\. Added by Ann Owner at Alpha Inn on \d+\/\d+\/\d{4}\. Continue anyway\?$/);
  const before = (await st()).res.length; assert.equal((await op('resSave', { last: 'Trouble', first: 'Tim', arrive: bd, depart: n2, type: 'NK' })).status, 428); assert.equal((await st()).res.length, before);
  r = await op('resSave', { last: 'Trouble', first: 'Tim', arrive: bd, depart: n2, type: 'NK', dnrOk: true }); assert.equal(r.status, 200); assert.ok((await folio(r.json.id)).res.history.some(h => h.what === 'Do Not Rent warning accepted'));
  assert.equal((await op('resSave', { last: 'Trouble', first: 'Tom', arrive: bd, depart: n2, type: 'NK' })).status, 200);   // first name differs: no match
  assert.equal((await op('resSave', { last: 'Trouble', arrive: bd, depart: n2, type: 'NK' })).status, 200);                  // no first name: no match by name
  assert.equal((await op('resSave', { last: 'Other', first: 'Person', guestId: 'd123456', arrive: bd, depart: n2, type: 'NK' })).status, 428);   // ID, different punctuation and case
  assert.equal((await op('resSave', { last: 'Other', first: 'Person', guestId: '---', arrive: bd, depart: n2, type: 'NK' })).status, 200);
  const w = { last: 'Trouble', first: 'Tim', type: 'NQQ', room: '235', depart: n2 }; assert.equal((await op('walkIn', w)).status, 428); assert.equal((await op('walkIn', { ...w, room: '236', type: 'NK' })).status, 428);
  const wi = await op('walkIn', { last: 'Trouble', first: 'Tim', type: 'NK', room: '236', depart: n2, dnrOk: true }); assert.equal(wi.status, 200, JSON.stringify(wi.json)); const wr = (await folio(wi.json.id)).res; assert.equal(wr.status, 'inhouse'); assert.equal(wr.history.filter(h => h.what === 'Do Not Rent warning accepted').length, 1);
  // check-in of a reservation whose guest was listed afterwards
  const lid = (await okOp('resSave', { last: 'Later', first: 'Lee', arrive: bd, depart: n2, type: 'NK', room: '234' })).id; await okOp('dnrAdd', { last: 'Later', first: 'Lee', reason: 'Skipped a bill' });
  assert.equal((await op('checkIn', { id: lid })).status, 428); await okOp('checkIn', { id: lid, dnrOk: true }); assert.ok((await folio(lid)).res.history.some(h => h.what === 'Do Not Rent warning accepted'));
  // desk can add but not remove; owner can; hk sees no list
  assert.equal((await op('dnrAdd', { last: 'Deskadd', reason: 'Fighting' }, { cookie: desk })).status, 200); s = await st(); assert.equal(s.dnr.length, 3);
  assert.equal((await op('dnrRemove', { id: add.id }, { cookie: desk })).status, 403); assert.equal((await op('dnrRemove', { id: add.id }, { cookie: hk })).status, 403); assert.equal((await op('dnrRemove', { id: 99999 })).status, 404);
  assert.equal((await st(desk)).dnr.length, 3); const hs = await st(hk); assert.equal(hs.dnr, undefined); assert.ok(!JSON.stringify(hs).includes('Left the room damaged'));
  assert.equal((await op('dnrRemove', { id: add.id })).status, 200); assert.equal((await st()).dnr.length, 2); assert.equal((await op('resSave', { last: 'Trouble', first: 'Tim', arrive: bd, depart: n2, type: 'NK' })).status, 200);
  assert.equal((await op('dnrRemove', { id: (await st()).dnr[0].id }, { cookie: gm })).status, 200); });
// ---- Nov 16, 2026 additions: bulk out of order, optimizer, quick links, guest history, rolling cut-off, rooming list import, recurring charges.
// They use rooms and dates far from the earlier tests; the recurring-charge test runs two night audits, so it is last of this block.
const freeRooms = async (type, n) => { const s = await st(), used = new Set(s.res.filter(r => ['reserved', 'inhouse'].includes(r.status) && r.room).map(r => r.room)), blk = new Set(s.blocks.map(b => b.room)); return s.config.rooms.filter(r => r.type === type && !used.has(r.no) && !blk.has(r.no)).map(r => r.no).slice(0, n); };
const mdy = d => +d.slice(5, 7) + '/' + +d.slice(8, 10) + '/' + d.slice(0, 4);
await t('bulk out of order: several rooms at once; one busy room stops them all (409 lists it); bad rooms and dates refused', async () => {
  const bd = (await st()).config.bdate, A = addDays(bd, 300), E = addDays(bd, 303), rooms = await freeRooms('NK', 4), n0 = (await st()).blocks.length;
  const x = await okOp('blockAddMany', { rooms: rooms.slice(0, 3), start: A, end: E, reason: 'Carpet' }); assert.equal(x.added, 3); let b = (await st()).blocks; assert.equal(b.length, n0 + 3); assert.deepEqual(b.filter(z => z.reason === 'Carpet').map(z => z.room).sort(), rooms.slice(0, 3).sort());
  const busy = rooms[3], other = (await freeRooms('NQQ', 1))[0]; await okOp('resSave', { last: 'Blocker', first: 'Bo', arrive: addDays(bd, 301), depart: addDays(bd, 302), type: 'NK', room: busy });
  const r = await op('blockAddMany', { rooms: [other, busy], start: A, end: E, reason: 'Paint' }); assert.equal(r.status, 409); assert.deepEqual(r.json.rooms, [busy]); assert.ok(r.json.error.includes(busy)); assert.equal((await st()).blocks.length, n0 + 3);
  assert.equal((await op('blockAddMany', { rooms: [other, 'ZZZ'], start: A, end: E })).status, 400); assert.equal((await op('blockAddMany', { rooms: [other], start: E, end: A })).status, 400); assert.equal((await op('blockAddMany', { rooms: [], start: A, end: E })).status, 400);
  assert.equal((await op('blockAddMany', { rooms: [other], start: A, end: E }, { cookie: hk })).status, 403); assert.equal((await op('blockAddMany', { rooms: [other], start: A, end: E, reason: 'Paint' })).status, 200); });
await t('optimizer: Clean before Dirty, never an out-of-order room; the plan is only a proposal until apply; apply saves the rooms', async () => {
  const bd = (await st()).config.bdate, F = addDays(bd, 250), pool = await freeRooms('SNK1', 4); assert.equal(pool.length, 4); const [a, b, c2, d] = pool;
  await okOp('roomCond', { rooms: [a], cond: 'D' }); await okOp('roomCond', { rooms: [b, c2, d], cond: 'C' });   // clean rooms b and d (c2 is clean but out of order), a is dirty
  const ids = []; for (const nm of ['Opt1', 'Opt2', 'Opt3', 'Opt4']) ids.push((await okOp('resSave', { last: nm, first: 'Z', arrive: F, depart: addDays(F, 2), type: 'SNK1' })).id);
  const later = (await okOp('resSave', { last: 'OptLater', arrive: addDays(F, 1), depart: addDays(F, 2), type: 'NK' })).id;
  await okOp('blockAdd', { room: c2, start: F, end: addDays(F, 1), reason: 'Leak' });   // c2 is clean but out of order
  let r = await okOp('optimize', { date: F }); assert.deepEqual(r.plan.map(x => x.room), [b, d, a, null]); assert.deepEqual(r.plan.map(x => x.id), ids); assert.equal(r.assigned, 0); assert.ok(!r.plan.some(x => x.room === c2)); assert.match(r.plan[3].reason, /No SNK1 room is free/); assert.ok(!r.plan.some(x => x.id === later));
  assert.ok((await st()).res.filter(x => ids.includes(x.id)).every(x => !x.room));   // nothing saved yet
  r = await okOp('optimize', { date: F, apply: true }); assert.equal(r.assigned, 3); const s = await st(); assert.deepEqual(ids.map(i => s.res.find(x => x.id === i).room || ''), [b, d, a, '']); assert.ok((await folio(ids[0])).res.history.some(h => h.what === 'Room assigned by optimizer'));
  r = await okOp('optimize', { date: F }); assert.equal(r.plan.length, 1); assert.equal(r.plan[0].room, null);
  // rotation: of two Clean rooms the one with fewer past stays comes first
  const [h1, h2] = await freeRooms('HNK', 2); await okOp('roomCond', { rooms: [h1, h2], cond: 'C' }); const w = (await okOp('walkIn', { last: 'Rotate', first: 'Rob', type: 'HNK', room: h1, depart: addDays(bd, 1), dirtyOk: true })).id; await okOp('checkOut', { id: w }); await okOp('roomCond', { rooms: [h1, h2], cond: 'C' });
  const G = addDays(bd, 260), rid = (await okOp('resSave', { last: 'Spin', arrive: G, depart: addDays(G, 1), type: 'HNK' })).id; r = await okOp('optimize', { date: G }); assert.deepEqual(r.plan.map(x => [x.id, x.room]), [[rid, h2]]);
  assert.equal((await op('optimize', { date: G, apply: true }, { cookie: hk })).status, 403); });
await t('quick links on Home: the manager saves a list, it comes back with the setup; desk cannot; more than 14 refused; empty list resets', async () => {
  await okOp('configSave', { config: { quickLinks: ['arrivals', 'tape', 'nightaudit', 'tape', 'bad key!'] } }); assert.deepEqual((await st()).config.quickLinks, ['arrivals', 'tape', 'nightaudit']); assert.deepEqual((await st(desk)).config.quickLinks, ['arrivals', 'tape', 'nightaudit']);
  assert.equal((await op('configSave', { config: { quickLinks: ['arrivals'] } }, { cookie: desk })).status, 403); assert.equal((await op('configSave', { config: { quickLinks: Array.from({ length: 15 }, (_, i) => 'k' + i) } })).status, 400); assert.deepEqual((await st()).config.quickLinks, ['arrivals', 'tape', 'nightaudit']);
  await okOp('configSave', { config: { quickLinks: [] } }); assert.equal((await st()).config.quickLinks, undefined); });
await t('guest history: found by name, by phone digits (7 or more) and by guest ID; newest first; counts only real stays; desk only', async () => {
  const bd = (await st()).config.bdate, [room] = await freeRooms('NK', 1);
  const w = (await okOp('walkIn', { last: 'Hist', first: 'Hank', phone: '502-555-0147', guestId: 'H-9988', notes: 'Likes a quiet room', requests: 'High floor', type: 'NK', room, depart: addDays(bd, 1), dirtyOk: true })).id; await okOp('checkOut', { id: w });
  const byPhone = (await okOp('resSave', { last: 'Histon', first: 'H', phone: '(502) 555 0147', arrive: addDays(bd, 270), depart: addDays(bd, 271), type: 'NK' })).id, byId = (await okOp('resSave', { last: 'Different', first: 'Name', guestId: 'h9988', arrive: addDays(bd, 280), depart: addDays(bd, 282), type: 'NK' })).id;
  await okOp('resSave', { last: 'Stranger', first: 'Sam', phone: '502-555-0199', arrive: addDays(bd, 270), depart: addDays(bd, 271), type: 'NK' });
  const g = async q => (await call('GET', '/guest?' + q)).json;
  let x = await g('last=hist&first=HANK'); assert.deepEqual(x.stays.map(s => s.status), ['out']); assert.deepEqual([x.count, x.nights, x.total], [1, 1, 1]); assert.equal(x.lastNote, 'Likes a quiet room / High floor'); assert.deepEqual([x.last.room, x.last.arrive], [room, bd]);
  assert.deepEqual(Object.keys(x.stays[0]).filter(k => ['conf', 'arrive', 'depart', 'room', 'type', 'rate', 'status', 'notes', 'requests', 'balance'].includes(k)).length, 10);
  x = await g('phone=5025550147'); assert.equal(x.stays.length, 2); assert.deepEqual(x.stays.map(s => s.status), ['reserved', 'out']); assert.equal(x.count, 1);   // the future booking is listed, not counted
  x = await g('guestId=H-9988'); assert.equal(x.stays.length, 2); assert.deepEqual(x.stays.map(s => s.arrive), [addDays(bd, 280), bd]); assert.equal(x.stays[0].id, byId);   // 'h9988' is the same ID; the phone-only booking has no ID
  x = await g('phone=5025550147'); assert.equal(x.stays[0].id, byPhone);
  x = await g('last=Hist&first=Hank&phone=5025550147&guestId=H9988'); assert.equal(x.stays.length, 3);   // any one of the three matches, each stay once
  x = await g('phone=555-01'); assert.equal(x.stays.length, 0); x = await g('last=Hist'); assert.equal(x.stays.length, 0); x = await g('last=Nobody&first=Here'); assert.deepEqual([x.stays.length, x.count, x.lastNote], [0, 0, '']);
  assert.equal((await g('last=hist&first=hank&except=' + w)).stays.length, 0); assert.equal((await call('GET', '/guest?last=hist&first=hank', null, { cookie: hk })).status, 403); assert.equal((await call('GET', '/guest?last=hist&first=hank', null, { cookie: desk })).status, 200); });
await t('rolling cut-off: each night is released N days before it; only the near nights come back on sale; fixed date still works; bad values refused', async () => {
  const bd = (await st()).config.bdate, N = k => addDays(bd, k), one = k => op('resSave', { last: 'Walkup' + k, arrive: N(k), depart: N(k + 1), type: 'NQ' });   // NQ has a single room
  const gid = (await okOp('groupSave', { name: 'Rolling', arrive: N(10), depart: N(20), cutoffDays: 14, blocks: { NQ: 1 } })).id; let g = (await call('GET', '/group?id=' + gid)).json.group; assert.deepEqual([g.cutoffDays, g.cutoff], [14, '']);
  assert.equal((await one(16)).status, 409); assert.equal((await one(14)).status, 409);   // night bd+14 is released only after bd+... passes: 14 days before it is today, not yet past
  assert.equal((await one(13)).status, 200); assert.equal((await one(11)).status, 200);   // bd+13 and bd+11 are less than 14 days away: released
  assert.equal((await op('groupSave', { id: gid, cutoffDays: 400 })).status, 400); assert.equal((await op('groupSave', { id: gid, cutoffDays: -1 })).status, 400); assert.equal((await op('groupSave', { id: gid, cutoffDays: 2.5 })).status, 400); assert.equal((await op('groupSave', { id: gid, cutoff: N(5), cutoffDays: 3 })).status, 400);
  const g0 = (await okOp('groupSave', { name: 'Zero days', arrive: N(40), depart: N(43), cutoffDays: 0, blocks: { NQ: 1 } })).id; assert.equal((await one(41)).status, 409);   // 0 days: held until the night itself
  await okOp('groupSave', { id: g0, cutoff: N(-1) }); g = (await call('GET', '/group?id=' + g0)).json.group; assert.equal(g.cutoffDays, undefined); assert.equal(g.cutoff, N(-1)); assert.equal((await one(41)).status, 200);   // a fixed date that has passed: released
  const g1 = (await okOp('groupSave', { name: 'Fixed later', arrive: N(50), depart: N(52), cutoff: N(30), blocks: { NQ: 1 } })).id; assert.equal((await one(51)).status, 409); await okOp('groupSave', { id: g1, cutoffDays: 7 }); g = (await call('GET', '/group?id=' + g1)).json.group; assert.deepEqual([g.cutoffDays, g.cutoff], [7, '']); assert.equal((await one(51)).status, 409); await okOp('groupSave', { id: g1, cutoffDays: '' }); assert.equal((await call('GET', '/group?id=' + g1)).json.group.cutoffDays, undefined); });
await t('rooming list import: good lines are created at the group rate, bad lines come back with the reason (dates, type, last name, Do Not Rent)', async () => {
  const bd = (await st()).config.bdate, N = k => addDays(bd, k), gid = (await okOp('groupSave', { name: 'Import Group', arrive: N(60), depart: N(63), blocks: { NK: 3 }, rates: { NK: 7700 } })).id; await okOp('dnrAdd', { last: 'Banned', first: 'Bill', reason: 'Skipped a bill' });
  const rows = [{ line: 1, last: 'Alpha', first: 'Ann', phone: '555-0101', email: 'ann@x.com' }, { line: 2, last: 'Beta', first: 'Bob', arrive: mdy(N(61)), depart: mdy(N(62)), adults: 2, type: 'NK' }, { line: 3, last: 'Gamma', arrive: N(10), depart: N(11) }, { line: 4, last: 'Banned', first: 'Bill' }, { line: 5, last: '', first: 'Nobody' }, { line: 6, last: 'Delta', type: 'ZZZ' }];
  const r = await okOp('groupImport', { id: gid, rows }); assert.equal(r.created, 2); assert.deepEqual(r.problems.map(p => p.line), [3, 4, 5, 6]); assert.match(r.problems[0].error, /inside the group's dates/); assert.match(r.problems[1].error, /DO NOT RENT/); assert.match(r.problems[2].error, /last name/); assert.match(r.problems[3].error, /Unknown room type/); assert.equal(r.problems[1].name, 'Banned, Bill');
  const m = (await call('GET', '/group?id=' + gid)).json.members.sort((x, y) => x.last.localeCompare(y.last)); assert.deepEqual(m.map(x => [x.last, x.type, x.arrive, x.depart, x.rate, x.adults]), [['Alpha', 'NK', N(60), N(63), 7700, 1], ['Beta', 'NK', N(61), N(62), 7700, 2]]); assert.equal(m[0].email, 'ann@x.com'); assert.ok(!(await st()).res.some(x => x.last === 'Banned'));
  assert.equal((await op('groupImport', { id: gid, rows: Array.from({ length: 201 }, (_, i) => ({ last: 'X' + i })) })).status, 400); assert.equal((await op('groupImport', { id: gid, rows: [] })).status, 400); assert.equal((await op('groupImport', { id: 9999, rows: [{ last: 'A' }] })).status, 404); assert.equal((await op('groupImport', { id: gid, rows: [{ last: 'A' }] }, { cookie: hk })).status, 403); });
await t('recurring charges: the night audit posts a guest\'s own and the group\'s, taxes follow the code, from/to respected; add/remove rules', async () => {
  const bd = (await st()).config.bdate, [room] = await freeRooms('NK', 1), gid = (await okOp('groupSave', { name: 'Recur Group', arrive: bd, depart: addDays(bd, 3), recur: [{ code: 'MS', amount: 500, comment: 'Welcome drink', from: bd, to: bd }] })).id;
  assert.equal((await op('groupSave', { id: gid, recur: [{ code: 'VI', amount: 500 }] })).status, 400); assert.equal((await op('groupSave', { id: gid, recur: [{ code: 'MS', amount: 0 }] })).status, 400); assert.equal((await op('groupSave', { id: gid, recur: Array.from({ length: 11 }, () => ({ code: 'MS', amount: 100 })) })).status, 400);
  assert.deepEqual((await call('GET', '/group?id=' + gid)).json.group.recur, [{ code: 'MS', amount: 500, comment: 'Welcome drink', from: bd, to: bd }]);
  const id = (await okOp('walkIn', { last: 'Recurring', first: 'Rae', type: 'NK', room, depart: addDays(bd, 3), groupId: gid, rate: 8000, dirtyOk: true })).id;
  assert.equal((await op('recurAdd', { id, code: 'VI', amount: 100 })).status, 400); assert.equal((await op('recurAdd', { id, code: 'PET', amount: 0 })).status, 400); assert.equal((await op('recurAdd', { id, code: 'PET', amount: 100, from: addDays(bd, 2), to: bd })).status, 400);
  await okOp('recurAdd', { id, code: 'PET', amount: 1000, comment: 'Pet fee', from: addDays(bd, 1), to: addDays(bd, 1) }); const r2 = await okOp('recurAdd', { id, code: 'MS', amount: 300 });
  assert.deepEqual(r2.recur, [{ code: 'PET', amount: 1000, comment: 'Pet fee', from: addDays(bd, 1), to: addDays(bd, 1) }, { code: 'MS', amount: 300, comment: '', from: bd, to: addDays(bd, 3) }]);   // no dates = from the arrival to the departure date
  await okOp('recurAdd', { id, code: 'DAMG', amount: 100 }); assert.equal((await op('recurRemove', { id, index: 9 })).status, 404); assert.equal((await okOp('recurRemove', { id, index: 2 })).recur.length, 2);
  for (let i = 0; i < 8; i++) await okOp('recurAdd', { id, code: 'FX', amount: 100 }); assert.equal((await op('recurAdd', { id, code: 'FX', amount: 100 })).status, 400); for (let i = 0; i < 8; i++) await okOp('recurRemove', { id, index: 2 });
  assert.equal((await op('recurAdd', { id, code: 'MS', amount: 100 }, { cookie: hk })).status, 403);
  const lines = async () => (await folio(id)).lines.map(l => [l.code, l.amount, l.comment]);
  let a = (await okOp('nightAudit', { date: bd })).audit; assert.equal(a.recurring, 2);   // the group's welcome drink and the guest's own 3.00; the pet fee starts tomorrow
  assert.deepEqual(await lines(), [['RM', 8000, '#' + room + ' RECURRING, RAE'], ['T1', 499, ''], ['T2', 240, ''], ['T3', 80, ''], ['MS', 300, 'Recurring: Miscellaneous'], ['T1', 19, ''], ['T2', 9, ''], ['T3', 3, ''], ['MS', 500, 'Recurring: Welcome drink'], ['T1', 31, ''], ['T2', 15, ''], ['T3', 5, '']]);   // recurring charges get the room taxes too (owner, Dec 7)
  a = (await okOp('nightAudit', { date: addDays(bd, 1) })).audit; assert.equal(a.recurring, 2);   // the group's one-day charge is over; pet fee (all three taxes) and the 3.00 post
  assert.deepEqual((await lines()).slice(12), [['RM', 8000, '#' + room + ' RECURRING, RAE'], ['T1', 499, ''], ['T2', 240, ''], ['T3', 80, ''], ['PET', 1000, 'Recurring: Pet fee'], ['T1', 62, ''], ['T2', 30, ''], ['T3', 10, ''], ['MS', 300, 'Recurring: Miscellaneous'], ['T1', 19, ''], ['T2', 9, ''], ['T3', 3, '']]);
  a = (await okOp('nightAudit', { date: addDays(bd, 2) })).audit; assert.equal(a.recurring, 1); assert.equal((await lines()).filter(l => l[0] === 'MS').length, 4); });
let mem1, mem2;
const rwCfg = async (patch, cookieOpt) => (await op('configSave', { config: { rewards: patch } }, cookieOpt));
const rwWalk = async (last, memberId, nights = 1) => { const bd = (await st()).config.bdate, [room] = await freeRooms('NK', 1); return (await okOp('walkIn', { last, first: 'Rw', type: 'NK', room, depart: addDays(bd, nights), rate: 8000, dirtyOk: true, memberId })).id; };
const mState = async id => (await call('GET', '/member?id=' + id)).json;
await t('rewards settings: off by default, validated, owner/manager only; turning it on adds the RW posting code', async () => {
  let s = await st(); assert.equal(s.rewards.enabled, false); assert.equal(s.rewards.name, 'Guest Rewards'); assert.deepEqual(s.rewards.tiers.map(x => [x.name, x.min]), [['Member', 0], ['Silver', 2000], ['Gold', 6000], ['Platinum', 15000]]);
  assert.deepEqual([s.rewards.earn, s.rewards.perNight, s.rewards.perDollar, s.rewards.pointValue, s.rewards.minRedeem], ['nights', 100, 10, 1, 1000]); assert.equal(s.config.codes.some(k => k.code === 'RW'), false); assert.deepEqual(s.members, []);
  assert.equal((await rwCfg({ enabled: true }, { cookie: desk })).status, 403);
  for (const bad of [{ earn: 'stars' }, { perNight: -1 }, { perNight: 1.5 }, { perDollar: 'abc' }, { minRedeem: '' }, { pointValue: -2 },
    { tiers: [] }, { tiers: [{ name: 'A', min: 5 }] }, { tiers: [{ name: 'A', min: 0 }, { name: 'a', min: 10 }] }, { tiers: [{ name: '', min: 0 }] }, { tiers: [{ name: 'A', min: 0 }, { name: 'B', min: -3 }] }, { tiers: [{ name: 'A', min: 0 }, { name: 'B', min: 0 }] },
    { tiers: Array.from({ length: 7 }, (_, i) => ({ name: 'T' + i, min: i * 10 })) }]) assert.equal((await rwCfg(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await st()).rewards.enabled, false);
  assert.equal((await rwCfg({ enabled: true, tiers: [{ name: 'Gold', min: 6000, message: 'x'.repeat(300), amenity: 'y'.repeat(120) }, { name: 'Basic', min: 0 }] }, { cookie: gm })).status, 200);
  s = await st(); assert.deepEqual(s.rewards.tiers.map(x => x.name), ['Basic', 'Gold']); assert.equal(s.rewards.tiers[1].message.length, 200); assert.equal(s.rewards.tiers[1].amenity.length, 80); assert.equal(s.rewards.enabled, true);
  assert.deepEqual(s.config.codes.find(k => k.code === 'RW'), { code: 'RW', name: 'Rewards Redemption', type: 'GFTCRD', tax: [] });
  await okOp('configSave', { config: { rewards: { tiers: [{ name: 'Member', min: 0, message: 'Welcome back', amenity: '' }, { name: 'Silver', min: 2000, message: 'Silver guest', amenity: 'Water' }, { name: 'Gold', min: 6000, message: 'Gold guest', amenity: 'Snacks' }, { name: 'Platinum', min: 15000, message: 'Top guest', amenity: 'Fruit' }] } } });
  const c = (await st()).config; await okOp('configSave', { config: { codes: c.codes.filter(k => k.code !== 'RW') } }); assert.equal((await st()).config.codes.some(k => k.code === 'RW'), true); });   // saving the codes without RW puts it back while rewards is on
await t('rewards members: enroll gets R100001, R100002; duplicates and missing last name refused; edit; search; state list for the front desk only', async () => {
  const r1 = await okOp('memberSave', { last: 'Rewards', first: 'Rita', phone: '(502) 555-0300', email: 'rita@x.com', guestId: 'RR-100' }); mem1 = r1.id; assert.equal(r1.number, 'R100001'); mem2 = (await okOp('memberSave', { last: 'Second', first: 'Sam', phone: '502-555-0400' })).id; assert.equal((await mState(mem2)).member.number, 'R100002');
  assert.equal((await op('memberSave', { last: 'Other', guestId: 'rr100' })).status, 409); assert.equal((await op('memberSave', { last: 'REWARDS', first: 'rita', phone: '502.555.0300' })).status, 409); assert.equal((await op('memberSave', { last: 'Rewards', first: 'Rita', phone: '502-555-0399' })).status, 200);
  assert.equal((await op('memberSave', { first: 'NoLast' })).status, 400); assert.equal((await op('memberSave', { id: mem2, last: 'Rewards', first: 'Rita', phone: '5025550300' })).status, 409); await okOp('memberSave', { id: mem2, last: 'Second', first: 'Samuel', phone: '502-555-0400' });
  let m = await mState(mem1); assert.deepEqual([m.member.last, m.member.points, m.member.earned, m.member.stays, m.member.joined, m.tier, m.member.tier, m.tierInfo.message], ['Rewards', 0, 0, 0, (await st()).config.bdate, 'Member', 'Member', 'Welcome back']); assert.equal(m.log.length, 1); assert.equal(m.next.name, 'Silver');
  assert.equal((await call('GET', '/members?q=r100002')).json.list.length, 1); assert.equal((await call('GET', '/members?q=rita')).json.list.length, 2); assert.equal((await call('GET', '/members?q=5550400')).json.list[0].first, 'Samuel'); assert.equal((await call('GET', '/members?q=zzz')).json.list.length, 0); assert.equal((await call('GET', '/member?id=999')).status, 404);
  const s = await st(); assert.deepEqual(Object.keys(s.members[0]).filter(k => ['id', 'number', 'last', 'first', 'phone', 'guestId', 'points', 'earned', 'tier'].includes(k)).length, 9); assert.equal(s.members.length, 3); });
let hk2;
await t('rewards: a housekeeping login gets no members and no member screens; the other hotel sees none of this hotel\'s members', async () => {
  const r = await ok('/account/userSave', { email: 'hk2@alpha.com', name: 'Hk Two', role: 'hk' }); hk2 = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'hktwopass1' }, { keep: true })).token;
  assert.deepEqual((await st(hk2)).members, []); assert.equal((await call('GET', '/members?q=', null, { cookie: hk2 })).status, 403); assert.equal((await call('GET', '/member?id=' + mem1, null, { cookie: hk2 })).status, 403); assert.equal((await op('memberSave', { last: 'X' }, { cookie: hk2 })).status, 403);
  assert.equal((await st(desk)).members.length, 3);
  const b = await st(ownerB); assert.deepEqual(b.members, []); assert.equal(b.rewards.enabled, false); assert.equal((await call('GET', '/member?id=' + mem1, null, { cookie: ownerB })).status, 404); assert.equal((await op('memberSave', { last: 'Beta' }, { cookie: ownerB })).status, 400);
  assert.equal((await rwCfg({ enabled: true }, { cookie: ownerB })).status, 200); const e = await okMemberB(); assert.equal(e.number, 'R100001'); assert.equal((await st(ownerB)).members.length, 1); assert.equal((await st(ownerB)).members[0].last, 'Beta'); assert.deepEqual((await call('GET', '/members?q=rewards', null, { cookie: ownerB })).json.list, []); assert.equal((await st()).members.length, 3); });
async function okMemberB() { const r = await op('memberSave', { last: 'Beta', first: 'Bea' }, { cookie: ownerB }); assert.equal(r.status, 200); return r.json; }
await t('rewards: link a member to a reservation (memberLink, memberUnlink, memberId in resSave); history lines', async () => {
  const bd = (await st()).config.bdate, id = (await okOp('resSave', { last: 'Linky', first: 'Lee', arrive: addDays(bd, 200), depart: addDays(bd, 201), type: 'NQQ' })).id;
  assert.equal((await op('memberLink', { res: id, member: 9999 })).status, 404); const l = await okOp('memberLink', { res: id, member: mem1 }); assert.deepEqual([l.memberId, l.memberNo], [mem1, 'R100001']); let r = (await folio(id)).res; assert.equal(r.memberNo, 'R100001'); assert.ok(r.history.some(h => /Rewards member R100001 linked/.test(h.what)));
  await okOp('resSave', { id, memberId: mem2 }); assert.equal((await folio(id)).res.memberNo, 'R100002'); await okOp('memberUnlink', { res: id }); r = (await folio(id)).res; assert.equal(r.memberId, undefined); assert.equal(r.memberNo, undefined); assert.ok(r.history.some(h => /Removed from rewards/.test(h.what)));
  const id2 = (await okOp('resSave', { last: 'Linky', first: 'Two', arrive: addDays(bd, 202), depart: addDays(bd, 203), type: 'NQQ', memberId: mem1 })).id; assert.equal((await folio(id2)).res.memberNo, 'R100001'); assert.equal((await op('memberLink', { res: id2, member: mem2 }, { cookie: hk2 })).status, 403); await okOp('cancel', { id }); await okOp('cancel', { id: id2 }); });
await t('rewards earn by nights: two nights = 200 points; check-out undone takes exactly that back; checking out again earns once, never twice', async () => {
  const id = await rwWalk('Nighty', mem1, 2); let a = (await okOp('nightAudit', { date: (await st()).config.bdate })).audit; a = (await okOp('nightAudit', { date: (await st()).config.bdate })).audit; assert.equal((await folio(id)).lines.filter(l => l.code === 'RM').length, 2);
  await okOp('checkOut', { id, force: true }); const r = (await folio(id)).res; assert.deepEqual(r.rwEarned, { points: 200, nights: 2, revenue: 16000 }); let m = (await mState(mem1)).member; assert.deepEqual([m.points, m.earned, m.nights, m.revenue, m.stays], [200, 200, 2, 16000, 1]); assert.equal(m.log.at(-1).what, 'Stay ' + r.conf + ': +200 points'); assert.equal(m.log.at(-1).points, 200);
  assert.equal((await op('checkOut', { id, force: true })).status, 400); assert.equal((await mState(mem1)).member.points, 200);
  await okOp('undoCheckOut', { id }); m = (await mState(mem1)).member; assert.deepEqual([m.points, m.earned, m.nights, m.revenue, m.stays], [0, 0, 0, 0, 0]); assert.equal(m.log.at(-1).what, 'Check-out undone: −200 points'); assert.equal((await folio(id)).res.rwEarned, undefined);
  await okOp('checkOut', { id, force: true }); m = (await mState(mem1)).member; assert.deepEqual([m.points, m.stays], [200, 1]); });
await t('rewards earn by revenue: floor(net room revenue / $1) x 10; an adjustment lowers it; a night adjusted off earns nothing', async () => {
  await okOp('configSave', { config: { rewards: { earn: 'revenue', perDollar: 10 } } });
  const id = await rwWalk('Revy', mem1); await okOp('post', { res: id, kind: 'charge', code: 'RM', amount: 8100 }); await okOp('post', { res: id, kind: 'adjust', code: 'RM', amount: 1000, comment: 'noise' }); await okOp('checkOut', { id, force: true });
  assert.deepEqual((await folio(id)).res.rwEarned, { points: 710, nights: 1, revenue: 7100 }); let m = (await mState(mem1)).member; assert.deepEqual([m.points, m.earned, m.nights, m.revenue, m.stays], [910, 910, 3, 23100, 2]);
  const z = await rwWalk('Zero', mem2); await okOp('post', { res: z, kind: 'charge', code: 'RM', amount: 5000 }); await okOp('post', { res: z, kind: 'adjust', code: 'RM', amount: 5000, comment: 'comp' }); await okOp('checkOut', { id: z, force: true });
  assert.deepEqual((await folio(z)).res.rwEarned, { points: 0, nights: 0, revenue: 0 }); m = (await mState(mem2)).member; assert.deepEqual([m.points, m.nights, m.stays], [0, 0, 1]);
  const nm = await rwWalk('Nomember', 0); await okOp('post', { res: nm, kind: 'charge', code: 'RM', amount: 8000 }); await okOp('checkOut', { id: nm, force: true }); assert.equal((await folio(nm)).res.rwEarned, undefined); });
await t('rewards tier follows lifetime points: crossing 2000 makes Silver', async () => {
  await okOp('configSave', { config: { rewards: { earn: 'nights', perNight: 1100 } } }); assert.equal((await mState(mem1)).tier, 'Member'); assert.equal((await st()).members.find(x => x.id === mem1).tier, 'Member');
  const id = await rwWalk('Tiery', mem1); await okOp('post', { res: id, kind: 'charge', code: 'RM', amount: 8000 }); await okOp('checkOut', { id, force: true }); const m = await mState(mem1); assert.deepEqual([m.member.earned, m.member.points, m.tier, m.tierInfo.amenity, m.next.name, m.next.need], [2010, 2010, 'Silver', 'Water', 'Gold', 3990]); assert.equal((await st()).members.find(x => x.id === mem1).tier, 'Silver');
  await okOp('configSave', { config: { rewards: { perNight: 100 } } }); });
await t('rewards adjust: owner/manager only, reason needed, never below 0; the log keeps who and why', async () => {
  assert.equal((await op('memberAdjust', { id: mem1, points: 100, reason: 'x' }, { cookie: desk })).status, 403); assert.equal((await op('memberAdjust', { id: mem1, points: 100, reason: '  ' })).status, 400); assert.equal((await op('memberAdjust', { id: mem1, points: 0, reason: 'x' })).status, 400); assert.equal((await op('memberAdjust', { id: mem1, points: 1.5, reason: 'x' })).status, 400);
  assert.equal((await op('memberAdjust', { id: mem1, points: -999999, reason: 'too much' })).status, 400); assert.equal((await mState(mem1)).member.points, 2010); assert.equal((await op('memberAdjust', { id: 999, points: 5, reason: 'x' })).status, 404);
  assert.equal((await okOp('memberAdjust', { id: mem1, points: 10000, reason: 'Service recovery' })).points, 12010); const m = (await mState(mem1)).member; assert.equal(m.earned, 2010); assert.deepEqual([m.log.at(-1).what, m.log.at(-1).points, m.log.at(-1).by], ['Adjustment: Service recovery', 10000, 'Ann Owner']);
  assert.equal((await op('memberAdjust', { id: mem1, points: -12011, reason: 'one too many' })).status, 400); assert.equal((await okOp('memberAdjust', { id: mem1, points: -10, reason: 'fix' })).points, 12000); assert.equal((await op('memberAdjust', { id: mem1, points: 5, reason: 'gm ok' }, { cookie: gm })).status, 200); assert.equal((await mState(mem1)).member.points, 12005); });
await t('rewards redeem: needs a member and the minimum, not more than the points or the balance; posts points x value as a payment; subtracts the points; redeemed points do not earn', async () => {
  const id = await rwWalk('Redeemer', mem1); await okOp('post', { res: id, kind: 'charge', code: 'RM', amount: 8000 }); assert.equal((await folio(id)).balance, 8819); const R = (pts, extra) => op('post', { res: id, kind: 'payment', code: 'RW', points: pts, ...extra });
  assert.equal((await op('post', { res: id, kind: 'charge', code: 'RW', points: 1000 })).status, 400); assert.equal((await R(999)).status, 400); assert.equal((await R(0)).status, 400); assert.equal((await R(1500.5)).status, 400); assert.equal((await R(9000)).status, 400); assert.equal((await R(13000)).status, 400); assert.equal((await folio(id)).balance, 8819); assert.equal((await mState(mem1)).member.points, 12005);
  const x = await okOp('post', { res: id, kind: 'payment', code: 'RW', points: 3000 }); assert.equal(x.balance, 5819); let f = await folio(id), l = f.lines.at(-1); assert.deepEqual([l.code, l.amount, l.comment, l.descr], ['RW', -3000, '3000 points, member R100001', 'Rewards Redemption']); let m = (await mState(mem1)).member; assert.deepEqual([m.points, m.earned], [9005, 2010]); assert.deepEqual([m.log.at(-1).what, m.log.at(-1).points], ['Redeemed 3000 points on ' + f.res.conf, -3000]);
  await okOp('configSave', { config: { rewards: { pointValue: 2 } } }); await okOp('post', { res: id, kind: 'payment', code: 'RW', points: 1000 }); f = await folio(id); assert.equal(f.lines.at(-1).amount, -2000); assert.equal(f.balance, 3819); assert.equal((await mState(mem1)).member.points, 8005); assert.equal((await R(2000)).status, 400);   // 2000 points = 40.00, more than the 38.19 balance
  await okOp('configSave', { config: { rewards: { pointValue: 0 } } }); assert.equal((await R(1000)).status, 400); await okOp('configSave', { config: { rewards: { pointValue: 1, minRedeem: 3000 } } }); assert.equal((await R(2999)).status, 400); await okOp('configSave', { config: { rewards: { minRedeem: 1000 } } });
  const nm = await rwWalk('Nomem', 0); await okOp('post', { res: nm, kind: 'charge', code: 'RM', amount: 8000 }); assert.equal((await op('post', { res: nm, kind: 'payment', code: 'RW', points: 1000 })).status, 400);
  await okOp('post', { res: id, kind: 'payment', code: 'CA', amount: 3819 }); await okOp('checkOut', { id }); m = (await mState(mem1)).member; assert.equal(m.points, 8005 + 100); assert.equal(m.earned, 2110);   // the stay earned 100 (nights mode) on the room charge only, not on the payment by points
  await okOp('configSave', { config: { rewards: { enabled: false } } }); assert.equal((await op('memberSave', { last: 'Late' })).status, 400); assert.deepEqual((await st()).members, []); assert.equal((await op('post', { res: nm, kind: 'payment', code: 'RW', points: 1000 })).status, 400); await okOp('configSave', { config: { rewards: { enabled: true } } }); assert.equal((await st()).members.length, 3); });
await t('cleaning schedules: a Traditional schedule exists, rooms use it, the list is checked', async () => {
  let s = await st(); assert.deepEqual(s.config.cleanSchedules, [{ id: 'trad', name: 'Traditional', days: ['F', 'F', 'F', 'F', 'F', 'F', 'F'] }]); assert.ok(s.config.rooms.every(r => r.sched === 'trad'));
  const base = s.config.cleanSchedules[0];
  for (const bad of [[], [{ name: '', days: ['F'] }], [{ name: 'X', days: [] }], [{ name: 'X', days: Array(15).fill('F') }], [{ name: 'X', days: ['Q'] }], [base, { name: 'traditional', days: ['F'] }]]) assert.equal((await op('configSave', { config: { cleanSchedules: bad } })).status, 400);
  await okOp('configSave', { config: { cleanSchedules: [base, { name: 'Eco', days: ['F', 'N', 'L', 'N', 'F', 'N', 'N', 'L', 'N', 'N'] }] } }); s = await st(); assert.equal(s.config.cleanSchedules.length, 2); assert.equal(s.config.cleanSchedules[1].days.length, 10); const eco = s.config.cleanSchedules[1].id; assert.ok(eco && eco !== 'trad');
  assert.equal((await op('configSave', { config: { rooms: s.config.rooms.map(r => r.no === '101' ? { ...r, sched: 'nope' } : r) } })).status, 400);
  await okOp('configSave', { config: { rooms: s.config.rooms.map(r => r.no === '101' ? { ...r, sched: eco } : r) } }); s = await st(); assert.equal(s.config.rooms.find(r => r.no === '101').sched, eco); assert.equal(s.config.rooms.find(r => r.no === '102').sched, 'trad');
  const gone = await op('configSave', { config: { cleanSchedules: [base] } }); assert.equal(gone.status, 400); assert.match(gone.json.error, /"Eco" is still used by room 101/);
  await okOp('configSave', { config: { rooms: s.config.rooms, cleanSchedules: s.config.cleanSchedules } });   // the same list again is fine
  await okOp('configSave', { config: { rooms: s.config.rooms.map(r => ({ ...r, sched: 'trad' })), cleanSchedules: [base] } }); s = await st(); assert.equal(s.config.cleanSchedules.length, 1);
  assert.equal((await op('configSave', { config: { cleanSchedules: [{ name: 'Only', days: ['F'] }] } }, { cookie: desk })).status, 403); });
await t('work order reasons: the starter list, edit, and hide one', async () => {
  let s = await st(); assert.equal(s.config.woReasons.length, 11); assert.ok(s.config.woReasons.every(x => x.active)); assert.ok(s.config.woReasons.some(x => x.name === 'Heat/Air Conditioning'));
  await okOp('configSave', { config: { woReasons: [{ name: 'Plumbing', active: true }, { name: 'plumbing', active: true }, { name: 'Mini fridge', active: false }, { name: '  ', active: true }] } }); s = await st(); assert.deepEqual(s.config.woReasons, [{ name: 'Plumbing', active: true }, { name: 'Mini fridge', active: false }]);
  await okOp('configSave', { config: { woReasons: [{ name: 'Plumbing', active: true }, { name: 'Door Lock', active: true }, { name: 'Mini fridge', active: false }] } }); });
await t('work orders: housekeeping opens one, only the desk can take the room out of order, done puts it back', async () => {
  const mk = await ok('/account/userSave', { email: 'maid@alpha.com', name: 'May Maid', role: 'hk', disabled: false }); const lg = await call('POST', '/auth/login', { email: 'maid@alpha.com', password: 'maidpassword2' }, { keep: true }); assert.equal(lg.status, 200); const maid = lg.token;
  assert.equal((await op('woAdd', { room: '999', reason: 'Plumbing' }, { cookie: maid })).status, 400); assert.equal((await op('woAdd', { room: '105', reason: 'Mini fridge' }, { cookie: maid })).status, 400); assert.equal((await op('woAdd', { room: '105', reason: 'Drapes' }, { cookie: maid })).status, 400);
  assert.equal((await op('woAdd', { room: '105', reason: 'plumbing', notes: 'Sink drips', ooo: { start: D, end: addDays(D, 2) } }, { cookie: maid })).status, 403);
  const w1 = (await ok('/op', { op: 'woAdd', a: { room: '105', reason: 'plumbing', notes: 'Sink drips' } }, { cookie: maid })).json; assert.ok(w1.id); assert.equal(w1.blockId, null);
  let s = await st(maid); const w = s.workorders.find(x => x.id === w1.id); assert.deepEqual([w.room, w.reason, w.notes, w.status, w.createdBy, w.bdate], ['105', 'Plumbing', 'Sink drips', 'open', 'May Maid', s.config.bdate]);
  const blocksBefore = (await st()).blocks.length;
  const w2 = await okOp('woAdd', { room: '106', reason: 'Door Lock', notes: 'Key card fails', ooo: { start: D, end: addDays(D, 2) } }); assert.ok(w2.blockId); s = await st(); assert.equal(s.blocks.length, blocksBefore + 1); assert.equal(s.blocks.find(b => b.id === w2.blockId).room, '106');
  assert.equal((await op('woAdd', { room: '102', reason: 'Plumbing', ooo: { start: D, end: D } })).status, 409);   // a guest is in 102
  assert.equal((await op('woDone', { id: w2.id, putBack: true }, { cookie: maid })).status, 403); assert.equal((await op('woDone', { id: 99999 })).status, 404);
  assert.equal((await op('woDone', { id: w1.id }, { cookie: maid })).status, 200); assert.equal((await op('woDone', { id: w1.id })).status, 400);
  const d2 = await okOp('woDone', { id: w2.id, putBack: true }); assert.equal(d2.backInOrder, true); s = await st(); assert.equal(s.blocks.length, blocksBefore); const done = s.workorders.find(x => x.id === w2.id); assert.equal(done.status, 'done'); assert.ok(done.doneAt); assert.equal(done.doneBy.length > 0, true);
  const w3 = await okOp('woAdd', { room: '107', reason: 'Door Lock' }); assert.equal((await st()).workorders.filter(x => x.status === 'open').length, 1); assert.equal((await st(maid)).workorders.length, 3); });
await t('maintenance report: open ones, or all opened in a date range', async () => {
  const T0 = (await st()).config.bdate; let r = (await call('GET', `/report?name=maintenance&from=${T0}&to=${T0}&all=0`)).json; assert.deepEqual(r.rows.map(x => x.room), ['107']); r = (await call('GET', `/report?name=maintenance&from=${T0}&to=${T0}&all=1`)).json; assert.equal(r.rows.length, 3); assert.equal(r.rows.filter(x => x.status === 'done').length, 2);
  r = (await call('GET', `/report?name=maintenance&from=${addDays(T0, 5)}&to=${addDays(T0, 6)}&all=1`)).json; assert.equal(r.rows.length, 0); });
/* ====================================================================================================================
   Selling online and through channels (Nov 2026): rates and availability, calendar links, channel adapters, the public booking page, revenue rules
   ==================================================================================================================== */
cookie = ownerA;
const pathR = await import('node:path'); const SRC = p => pathR.join(repo, 'cloud/src', p);
const ICAL = await import(SRC('hotel-ical.js')), CH = await import(SRC('hotel-channels.js')), XML = await import(SRC('hotel-xml.js')), ARI = await import(SRC('hotel-ari.js'));
const B0 = (await st()).config.bdate, X = addDays(B0, 40);   // far enough ahead that the earlier tests' bookings do not matter
const slug = (await call('GET', '/auth/whoami')).json.hotel.slug, SB = '/hotel/book/' + slug, coreA = site.coreOf(hotelA);
const pubGet = (p, o) => site.pub(SB + p, o), pubPost = (p, body, o) => site.pub(SB + p, { method: 'POST', body, ...o });
const get = async p => (await call('GET', p)).json;
const gridOf = async (from, days, type) => (await get('/ari?from=' + from + '&days=' + days)).types.find(t => t.code === type).rows;
const sellSave = o => okOp('sellSave', o);
const search = async (arrive, depart, extra = '') => (await pubGet('/api/search?arrive=' + arrive + '&depart=' + depart + '&adults=2&rooms=1' + extra)).json;
const optOf = (res, type, plan = 'BAR') => res.results.find(r => r.type === type).options.find(o => o.plan === plan);
const taxOn = r => Math.round(r * 6.24 / 100) + Math.round(r * 3 / 100) + Math.round(r * 1 / 100);   // the starter hotel's three taxes

await t('slug: every hotel has a booking address; online booking is off until the owner turns it on', async () => {
  assert.match(slug, /^alpha-inn/); assert.equal((await pubGet('')).status, 404); assert.equal((await pubGet('/api/info')).status, 404); assert.equal((await site.pub('/hotel/book/nope-nothing')).status, 404);
  await sellSave({ online: { enabled: true, mode: 'instant', brand: { color: '#aa3300', about: 'A friendly hotel by the highway.', tagline: 'Clean rooms, fair prices', phone: '502-555-0100', email: 'front@alpha.com', mapUrl: 'https://maps.example.com/alpha' } } });
  const r = await pubGet(''); assert.equal(r.status, 200); assert.match(r.html, /<title>Alpha Inn - Book direct/); assert.match(r.html, /application\/ld\+json/); assert.match(r.html, /"@type":"Hotel"/); assert.match(r.html, /<meta name="description"/); assert.match(r.html, /--brand:#aa3300/);
  const info = (await pubGet('/api/info')).json; assert.equal(info.name, 'Alpha Inn'); assert.ok(info.types.length > 3); const leak = JSON.stringify(info); for (const bad of ['ann@alpha.com', 'passw', 'secret', 'chsecrets']) assert.equal(leak.includes(bad), false);
  assert.equal((await op('sellSave', { online: { enabled: false } }, { cookie: desk })).status, 403); assert.equal((await op('sellSave', { online: { brand: { color: '#aa3300', mapUrl: 'http://insecure' } } })).status, 400); });

await t('ARI: bulk edit by date range, weekdays and room types; the grid shows what was typed', async () => {
  const days = [0, 1, 2, 3, 4, 5, 6];
  await okOp('ariBulk', { from: X, to: addDays(X, 6), types: ['NQ', 'NK'], days, set: { rate: { mode: 'set', value: 9500 } } });
  let g = await gridOf(X, 7, 'NQ'); assert.ok(g.every(x => x.rate === 9500 && x.typed)); assert.equal((await gridOf(X, 7, 'NK'))[0].rate, 9500); assert.equal((await gridOf(X, 7, 'NQQ'))[0].typed, false);
  await okOp('ariBulk', { from: X, to: addDays(X, 6), types: ['NQ'], days: [6, 0], set: { rate: { mode: 'pct', value: 10 } } });   // weekends only
  g = await gridOf(X, 7, 'NQ'); const dow = d => new Date(d + 'T00:00:00Z').getUTCDay(); for (const x of g) assert.equal(x.rate, [0, 6].includes(dow(x.d)) ? 10450 : 9500);
  await okOp('ariBulk', { from: X, to: addDays(X, 6), types: ['NQ'], days, set: { rate: { mode: 'amt', value: -500 } } }); assert.equal((await gridOf(X, 1, 'NQ'))[0].rate, [0, 6].includes(dow(X)) ? 9950 : 9000);
  await okOp('ariBulk', { from: X, to: addDays(X, 6), types: ['NQ', 'NK'], days, set: { rate: { mode: 'clear' } } }); assert.ok((await gridOf(X, 7, 'NQ')).every(x => !x.typed && x.rate === 8000));
  assert.equal((await op('ariBulk', { from: X, to: X, types: [], days, set: { stop: true } })).status, 400); assert.equal((await op('ariBulk', { from: X, to: X, types: ['ZZ'], days, set: { stop: true } })).status, 400); assert.equal((await op('ariBulk', { from: X, to: addDays(X, 400), types: ['NQ'], days, set: { stop: true } })).status, 400);
  assert.equal((await op('ariBulk', { from: X, to: X, types: ['NQ'], days: [], set: {} })).status, 400); assert.equal((await op('ariBulk', { from: X, to: X, types: ['NQ'], days: [], set: { stop: true } }, { cookie: desk })).status, 403); assert.equal((await op('ariBulk', { from: X, to: X, types: ['NQ'], days, set: { minstay: 5, maxstay: 2 } })).status, 400); });

await t('ARI: availability comes from rooms minus bookings, blocks and group blocks; restrictions are stored per night', async () => {
  const Y = addDays(X, 10); let g = await gridOf(Y, 3, 'NQ'); assert.deepEqual(g.map(x => [x.avail, x.sold]), [[1, 0], [1, 0], [1, 0]]);
  const r = await okOp('resSave', { last: 'Arino', arrive: addDays(Y, 1), depart: addDays(Y, 3), type: 'NQ' }); g = await gridOf(Y, 4, 'NQ'); assert.deepEqual(g.map(x => x.avail), [1, 0, 0, 1]); assert.deepEqual(g.map(x => x.sold), [0, 1, 1, 0]);
  await okOp('cancel', { id: r.id }); g = await gridOf(Y, 4, 'NQ'); assert.deepEqual(g.map(x => x.avail), [1, 1, 1, 1]);
  await okOp('ariBulk', { from: Y, to: addDays(Y, 1), types: ['NQ'], days: [], set: { minstay: 2, maxstay: 7, cta: true, ctd: false, stop: false } }); g = await gridOf(Y, 3, 'NQ');
  assert.deepEqual(g.map(x => [x.minstay, x.maxstay, x.cta, x.ctd, x.stop]), [[2, 7, true, false, false], [2, 7, true, false, false], [0, 0, false, false, false]]);
  await okOp('ariBulk', { from: Y, to: addDays(Y, 1), types: ['NQ'], days: [], set: { minstay: 'clear', maxstay: 'clear', cta: 'clear', ctd: 'clear', stop: 'clear' } }); assert.ok((await gridOf(Y, 3, 'NQ')).every(x => !x.minstay && !x.cta));
  assert.equal(coreA.one('SELECT COUNT(*) n FROM ari').n, 0, 'cleared rows are removed'); });

await t('the booking page respects min stay, max stay, closed to arrival / departure and stop sell, and the allotment cap for the website', async () => {
  const Y = addDays(X, 20);
  await okOp('ariBulk', { from: Y, to: addDays(Y, 9), types: ['NQ'], days: [], set: { minstay: 2 } }); let s = await search(Y, addDays(Y, 1)); assert.equal(optOf(s, 'NQ').ok, false); assert.match(optOf(s, 'NQ').reasons[0], /minimum stay is 2 nights/); assert.equal(optOf(await search(Y, addDays(Y, 2)), 'NQ').ok, true);
  await okOp('ariBulk', { from: Y, to: addDays(Y, 9), types: ['NQ'], days: [], set: { minstay: 'clear', maxstay: 3 } }); assert.match(optOf(await search(Y, addDays(Y, 5)), 'NQ').reasons[0], /maximum stay is 3/);
  await okOp('ariBulk', { from: Y, to: addDays(Y, 9), types: ['NQ'], days: [], set: { maxstay: 'clear', cta: true } }); assert.match(optOf(await search(Y, addDays(Y, 2)), 'NQ').reasons[0], /Arrivals are not accepted/); assert.equal(optOf(await search(addDays(Y, 20), addDays(Y, 22)), 'NQ').ok, true);
  await okOp('ariBulk', { from: Y, to: addDays(Y, 9), types: ['NQ'], days: [], set: { cta: 'clear', ctd: true } }); assert.match(optOf(await search(Y, addDays(Y, 2)), 'NQ').reasons[0], /Departures are not accepted/);
  await okOp('ariBulk', { from: Y, to: addDays(Y, 9), types: ['NQ'], days: [], set: { ctd: 'clear', stop: true } }); assert.match(optOf(await search(addDays(Y, 1), addDays(Y, 3)), 'NQ').reasons.join(' '), /Not available on/); assert.equal((await search(addDays(Y, 1), addDays(Y, 3))).results.find(r => r.type === 'NQ').available, false);
  await okOp('resSave', { last: 'Deskbook', arrive: addDays(Y, 1), depart: addDays(Y, 2), type: 'NQ' }); const del = (await get('/state')).res.find(r => r.last === 'Deskbook'); assert.ok(del, 'the desk can still sell a stop-sold night');   // the desk may override stop sell
  await okOp('cancel', { id: del.id }); await okOp('ariBulk', { from: Y, to: addDays(Y, 9), types: ['NQ'], days: [], set: { stop: 'clear' } });
  await okOp('ariBulk', { from: Y, to: addDays(Y, 1), types: ['NQ'], days: [], allot: { channel: 'web', cap: 0 } }); assert.equal((await search(Y, addDays(Y, 1))).results.find(r => r.type === 'NQ').available, false); assert.equal((await gridOf(Y, 1, 'NQ'))[0].allot.web, 0);
  await okOp('ariBulk', { from: Y, to: addDays(Y, 1), types: ['NQ'], days: [], allot: { channel: 'web', cap: 'clear' } }); assert.equal((await search(Y, addDays(Y, 1))).results.find(r => r.type === 'NQ').available, true);
  assert.equal((await op('ariBulk', { from: Y, to: Y, types: ['NQ'], days: [], allot: { channel: 'nope', cap: 1 } })).status, 400);
  await okOp('ariBulk', { from: Y, to: addDays(Y, 9), types: ['NQ'], days: [], set: { minstay: 'clear' } }); });

await t('revenue rules: seasons, rate plans with price guardrails, length-of-stay discount and promo codes work out the price the guest sees', async () => {
  const S0 = addDays(X, 60), S1 = addDays(S0, 5);   // a season of 6 nights
  const base = (await get('/state')).config.types.find(t => t.code === 'NK').rate, sea = Math.round(base * 1.2), nrRaw = Math.round(base * 1.2 * 0.9), nrMin = nrRaw + 100, promo10 = Math.round(sea * 0.9), los3 = Math.round(sea * 0.95);   // what the formulas should give for the starter hotel's King room
  assert.equal((await op('sellSave', { seasons: [{ name: 'Bad', from: S1, to: S0, mode: 'pct', value: 10 }] })).status, 400);
  await sellSave({ seasons: [{ name: 'Derby week', from: S0, to: S1, mode: 'pct', value: 20, types: ['NK', 'NQQ'] }] });
  await sellSave({ plans: [{ id: 'BAR', name: 'Best Available Rate' }, { id: 'NR', name: 'Non-refundable', desc: 'Pay less, no changes', adj: -10, minPrice: nrMin, refundable: false }] });
  await sellSave({ los: [{ minNights: 3, pct: 5 }], promos: [{ code: 'save10', name: 'Ten off', kind: 'pct', value: 10 }, { code: 'TWENTYOFF', kind: 'amt', value: 2000, maxUses: 1 }, { code: 'EARLY', kind: 'pct', value: 15, bookTo: addDays(B0, -1) }, { code: 'NQONLY', kind: 'pct', value: 50, types: ['NQ'] }, { code: 'LONGER', kind: 'pct', value: 5, minNights: 5 }] });
  assert.deepEqual((await get('/state')).config.selling.promos.map(p => p.code), ['SAVE10', 'TWENTYOFF', 'EARLY', 'NQONLY', 'LONGER']);   // codes are made upper case
  let s = await search(S0, addDays(S0, 2)); let bar = optOf(s, 'NK'); assert.deepEqual(bar.nights.map(n => n.rate), [sea, sea]); assert.equal(bar.room, 2 * sea); assert.equal(bar.tax, 2 * taxOn(sea)); assert.equal(bar.total, 2 * (sea + taxOn(sea)));
  assert.equal(optOf(s, 'NQ').nights[0].rate, 8000, 'the season is only for NK and NQQ');
  const nr = optOf(s, 'NK', 'NR'); assert.equal(nr.nights[0].rate, nrMin, 'the plan\'s 10% off would be ' + nrRaw + ', held up to the plan\'s lowest price'); assert.equal(nr.total, 2 * (nrMin + taxOn(nrMin))); assert.equal(nr.refundable, false);
  s = await search(S0, addDays(S0, 2), '&promo=save10'); bar = optOf(s, 'NK'); assert.deepEqual(bar.nights.map(n => n.rate), [promo10, promo10]); assert.equal(bar.total, 2 * (promo10 + taxOn(promo10))); assert.equal(bar.promo, 'SAVE10');
  assert.equal(optOf(s, 'NK', 'NR').nights[0].rate, nrMin, 'a promo can never go below the plan\'s lowest price');
  s = await search(S0, addDays(S0, 3)); bar = optOf(s, 'NK'); assert.deepEqual(bar.nights.map(n => n.rate), [los3, los3, los3]); assert.equal(bar.total, 3 * (los3 + taxOn(los3)));   // 5% off for 3 nights
  s = await search(S0, addDays(S0, 2), '&promo=TWENTYOFF'); bar = optOf(s, 'NK'); assert.equal(bar.room, 2 * sea - 2000); assert.equal(bar.promoOff, 2000);
  for (const [code, msg] of [['NOPE', /not valid/], ['EARLY', /not valid today/], ['NQONLY', null], ['LONGER', null]]) { s = await search(S0, addDays(S0, 2), '&promo=' + code); if (msg) assert.match(s.promoError, msg); else assert.equal(optOf(s, 'NK').promo, ''); }
  assert.match((await search(S0, addDays(S0, 2), '&promo=LONGER')).promoError, /at least 5 nights/);
  s = await search(addDays(S0, 4), addDays(S0, 8)); assert.deepEqual(optOf(s, 'NK').nights.map(n => n.rate), [sea, sea, base, base].map(v => Math.round(v * 0.95)), 'only the nights inside the season cost more (and 4 nights earn the 5% length-of-stay discount)');
  assert.equal((await op('sellSave', { plans: [{ id: 'NR', name: 'X' }] })).status, 400); assert.equal((await op('sellSave', { plans: [{ id: 'BAR', name: 'B' }, { id: 'Z', name: 'Z', minPrice: 9000, maxPrice: 8000 }] })).status, 400);
  assert.equal((await op('ariBulk', { from: S0, to: S0, types: ['NK'], plan: 'NR', days: [], set: { rate: { mode: 'set', value: 5000 } } })).status, 400, 'a typed rate below the plan\'s lowest price is refused');
  await okOp('ariBulk', { from: S0, to: S0, types: ['NK'], plan: 'NR', days: [], set: { rate: { mode: 'set', value: nrMin + 500 } } }); assert.equal(optOf(await search(S0, addDays(S0, 1)), 'NK', 'NR').nights[0].rate, nrMin + 500);
  await okOp('ariBulk', { from: S0, to: S0, types: ['NK'], plan: 'NR', days: [], set: { rate: { mode: 'clear' } } }); });

await t('overbooking allowance: a room type can be sold above its rooms by the allowance, never beyond it', async () => {
  const overNQ = async () => (await get('/conflicts')).over.filter(o => o.type === 'NQ');   // other types may be overbooked by earlier tests
  const Z = addDays(X, 90), mk = last => op('resSave', { last, arrive: Z, depart: addDays(Z, 1), type: 'NQ' });   // NQ has one room
  assert.equal((await mk('One')).status, 200); assert.equal((await mk('Two')).status, 409);
  await sellSave({ typeInfo: { NQ: { overbook: 1 } } }); assert.equal((await get('/state')).config.typeInfo.NQ.overbook, 1); assert.equal((await mk('Two')).status, 200); assert.equal((await mk('Three')).status, 409);
  assert.equal((await gridOf(Z, 1, 'NQ'))[0].avail, 0); assert.equal((await overNQ()).length, 0, 'inside the allowance is not a conflict');
  await sellSave({ typeInfo: { NQ: { overbook: 0 } } }); assert.deepEqual((await overNQ()).map(o => [o.type, o.from, o.over]), [['NQ', Z, 1]], 'lowering the allowance shows the overbooked night');
  assert.equal((await op('sellSave', { typeInfo: { NQ: { overbook: 50 } } })).status, 400);
  const all = (await get('/state')).res.filter(r => r.arrive === Z && r.type === 'NQ'); for (const r of all) await okOp('cancel', { id: r.id }); assert.equal((await overNQ()).length, 0); });

await t('calendar links (iCal): reading dates, date-times and time zones, and writing a feed other sites can read', async () => {
  const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a-1@airbnb.com\r\nDTSTART;VALUE=DATE:20270105\r\nDTEND;VALUE=DATE:20270108\r\nSUMMARY:Reserved\\, Airbnb\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:u-2\r\nDTSTART:20270110T230000Z\r\nDTEND:20270112T150000Z\r\nSUMMARY:Guest\r\n with a folded line\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:t-3\r\nDTSTART;TZID=America/New_York:20270115T150000\r\nDTEND;TZID=America/New_York:20270117T110000\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:o-4\r\nDTSTART;VALUE=DATE:20270120\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:x-5\r\nDTSTART;VALUE=DATE:20270125\r\nDTEND;VALUE=DATE:20270127\r\nSTATUS:CANCELLED\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:d-6\r\nDTSTART;VALUE=DATE:20270201\r\nDURATION:P3D\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  const ev = ICAL.parseIcal(ics, { tz: 'America/New_York' }); const by = Object.fromEntries(ev.map(e => [e.uid, e]));
  assert.deepEqual([by['a-1@airbnb.com'].start, by['a-1@airbnb.com'].end, by['a-1@airbnb.com'].summary], ['2027-01-05', '2027-01-08', 'Reserved, Airbnb']);
  assert.deepEqual([by['u-2'].start, by['u-2'].end], ['2027-01-10', '2027-01-12'], '23:00 UTC is 6 PM in New York, the same day'); assert.equal(by['u-2'].summary, 'Guestwith a folded line');
  assert.deepEqual([by['t-3'].start, by['t-3'].end], ['2027-01-15', '2027-01-17']); assert.deepEqual([by['o-4'].start, by['o-4'].end], ['2027-01-20', '2027-01-21'], 'no end: one night'); assert.equal(by['x-5'].cancelled, true); assert.deepEqual([by['d-6'].start, by['d-6'].end], ['2027-02-01', '2027-02-04']);
  assert.equal(ICAL.parseIcal('hello', {}).length, 0); const out = ICAL.buildIcal('Test, hotel', [{ uid: 'e1', start: '2027-03-01', end: '2027-03-03', summary: 'Not available' }], { now: Date.UTC(2027, 0, 1) }); assert.match(out, /^BEGIN:VCALENDAR\r\n/); assert.match(out, /DTSTART;VALUE=DATE:20270301\r\nDTEND;VALUE=DATE:20270303/); assert.match(out, /X-WR-CALNAME:Test\\, hotel/);
  const back = ICAL.parseIcal(out, { tz: 'UTC' }); assert.deepEqual([back[0].uid, back[0].start, back[0].end], ['e1', '2027-03-01', '2027-03-03'], 'round trip');
  for (const [u, bad] of [['http://x.com/a.ics', true], ['https://localhost/a.ics', true], ['https://10.0.0.5/a.ics', true], ['https://nas.local/a.ics', true], ['https://user:pw@x.com/a.ics', true], ['nonsense', true], ['https://www.airbnb.com/calendar/ical/123.ics?s=abc', false]]) assert.equal(!!ICAL.feedUrlProblem(u), bad, u); });

await t('calendar link export: a secret address per room type and per room, listing bookings and blocks but never guest names', async () => {
  const Q = addDays(X, 120), r1 = await okOp('resSave', { last: 'Secretname', first: 'Sam', arrive: Q, depart: addDays(Q, 2), type: 'NQ', room: '210' });
  const f = await get('/feeds?rooms=1'); const typeLink = f.links.find(l => l.kind === 'type' && l.key === 'NQ'), roomLink = f.links.find(l => l.kind === 'room' && l.key === '210'); assert.match(typeLink.token, /^[a-f0-9]{36}$/); assert.equal(f.links.filter(l => l.kind === 'room').length, 55);
  const url = k => '/hotel/ical/' + f.hotelId + '/' + k.token + '.ics';
  const room = await site.pub(url(roomLink)); assert.equal(room.status, 200); assert.match(room.raw.type, /text\/calendar/); assert.match(room.raw.body, new RegExp('DTSTART;VALUE=DATE:' + Q.replace(/-/g, ''))); assert.match(room.raw.body, new RegExp('DTEND;VALUE=DATE:' + addDays(Q, 2).replace(/-/g, ''))); assert.equal(/Secretname|Sam/.test(room.raw.body), false);
  const type = await site.pub(url(typeLink)); assert.equal(type.status, 200); assert.match(type.raw.body, new RegExp('DTSTART;VALUE=DATE:' + Q.replace(/-/g, ''))); assert.equal((await site.pub(url({ token: 'a'.repeat(36) }))).status, 404); assert.equal((await site.pub('/hotel/ical/' + f.hotelId + '/nothex.ics')).status, 404);
  const nk = await site.pub(url(f.links.find(l => l.kind === 'type' && l.key === 'NK'))); assert.equal(/BEGIN:VEVENT/.test(nk.raw.body), false, 'a type with rooms left shows no sold-out nights');
  assert.equal((await op('icalNew', { kind: 'type', key: 'NQ' }, { cookie: desk })).status, 403); const nw = await okOp('icalNew', { kind: 'type', key: 'NQ' }); assert.notEqual(nw.links.find(l => l.key === 'NQ').token, typeLink.token); assert.equal((await site.pub(url(typeLink))).status, 404, 'the old address stops working');
  await okOp('cancel', { id: r1.id }); });

await t('calendar link import: holds block the nights, the same calendar twice changes nothing, a removed event releases them, a failed fetch keeps them', async () => {
  const W = addDays(X, 150), cal = list => 'BEGIN:VCALENDAR\r\n' + list.map(([uid, a, b]) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;VALUE=DATE:${a.replace(/-/g, '')}\r\nDTEND;VALUE=DATE:${b.replace(/-/g, '')}\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\n`).join('') + 'END:VCALENDAR\r\n';
  let body = cal([['air-1', W, addDays(W, 2)], ['air-2', addDays(W, 10), addDays(W, 11)]]), status = 200, fetched = [];
  site.fetchFn = async (url, o) => { fetched.push(url); return { ok: status < 300, status, text: async () => body }; };
  assert.equal((await op('feedSave', { name: 'Airbnb NQ', scope: 'type', type: 'NQ', url: 'http://insecure.com/x.ics' })).status, 400); assert.equal((await op('feedSave', { name: 'x', scope: 'type', type: 'ZZ', url: 'https://www.airbnb.com/x.ics' })).status, 400); assert.equal((await op('feedSave', { name: 'x', scope: 'type', type: 'NQ', url: 'https://x.com/x.ics' }, { cookie: desk })).status, 403);
  const fid = (await okOp('feedSave', { name: 'Airbnb NQ', scope: 'type', type: 'NQ', url: 'https://www.airbnb.com/calendar/ical/1.ics?s=abc' })).id;
  let r = await okOp('feedSync', { id: fid }); assert.deepEqual(r.results.map(x => [x.ok, x.added, x.changed, x.removed]), [[true, 2, 0, 0]]); assert.equal(fetched.length, 1);
  let g = await gridOf(W, 3, 'NQ'); assert.deepEqual(g.map(x => x.avail), [0, 0, 1]); assert.equal((await op('resSave', { last: 'Blocked', arrive: W, depart: addDays(W, 1), type: 'NQ' })).status, 409, 'the desk cannot sell a held night'); assert.equal((await search(W, addDays(W, 1))).results.find(x => x.type === 'NQ').available, false);
  r = await okOp('feedSync', { id: fid }); assert.deepEqual(r.results.map(x => [x.added, x.changed, x.removed]), [[0, 0, 0]], 'the same calendar again changes nothing'); assert.equal(coreA.one('SELECT COUNT(*) n FROM holds').n, 2);
  body = cal([['air-1', W, addDays(W, 3)]]); r = await okOp('feedSync', { id: fid }); assert.deepEqual(r.results.map(x => [x.added, x.changed, x.removed]), [[0, 1, 1]], 'one event longer, one removed'); assert.deepEqual((await gridOf(W, 4, 'NQ')).map(x => x.avail), [0, 0, 0, 1]); assert.equal((await gridOf(addDays(W, 10), 1, 'NQ'))[0].avail, 1, 'the removed event released its night');
  status = 500; r = await okOp('feedSync', { id: fid }); assert.equal(r.results[0].ok, false); assert.match(r.results[0].error, /answered 500/); assert.equal(coreA.one('SELECT COUNT(*) n FROM holds').n, 1, 'a failed fetch keeps what we had'); status = 200;
  body = '<html>not a calendar</html>'; r = await okOp('feedSync', { id: fid }); assert.equal(r.results[0].ok, false); assert.equal(coreA.one('SELECT COUNT(*) n FROM holds').n, 1);
  const list = (await get('/feeds')).feeds; assert.equal(list[0].lastError.length > 0, true); assert.equal(list[0].holds, 1);
  body = cal([]); await site.cron(); assert.equal(coreA.one('SELECT COUNT(*) n FROM holds').n, 0, 'the 15-minute timer reads every feed too'); assert.equal((await gridOf(W, 1, 'NQ'))[0].avail, 1);
  // a per-room calendar blocks that one room; an overlapping booking is shown as a conflict
  const rid = (await okOp('feedSave', { name: 'Vrbo room 210', scope: 'room', room: '210', url: 'https://www.vrbo.com/icalendar/x.ics' })).id; assert.equal((await op('feedSave', { name: 'x', scope: 'room', room: '999', url: 'https://x.com/a.ics' })).status, 400);
  const bk = await okOp('resSave', { last: 'Early', arrive: addDays(W, 20), depart: addDays(W, 22), type: 'NQ', room: '210' });
  body = cal([['vrbo-1', addDays(W, 21), addDays(W, 24)]]); await okOp('feedSync', { id: rid }); const cf = (await get('/conflicts')).holds; assert.equal(cf.length, 1); assert.deepEqual([cf[0].feed, cf[0].room, cf[0].nights], ['Vrbo room 210', '210', [addDays(W, 21)]]); assert.equal(cf[0].reservations[0].conf, bk.conf);
  assert.match(coreA.roomProblem(coreA.cfg(), '210', addDays(W, 22), addDays(W, 23)), /held by a booking site calendar/);
  await okOp('feedDelete', { id: rid }); assert.equal((await get('/conflicts')).holds.length, 0); assert.equal(coreA.one('SELECT COUNT(*) n FROM holds').n, 0); await okOp('cancel', { id: bk.id }); await okOp('feedDelete', { id: fid });
  assert.ok((await get('/chlog?channel=ical')).rows.length >= 5); site.fetchFn = async () => { throw new Error('no network in tests'); }; });

/* ---------- channels: Booking.com, Expedia and Agoda adapters (sample messages written from the channels' public documentation), the change queue, and the test channel ---------- */
const QD = addDays(X, 200), qrows = () => coreA.rows('SELECT channel, type, start, end FROM chq ORDER BY id').map(r => ({ ...r }));
const SAMPLE_BOOKING = (status, a = QD, b = addDays(QD, 2), id = '4705950059', room = '1296364403') => `<?xml version="1.0" encoding="UTF-8"?>
<OTA_HotelResNotifRQ xmlns="http://www.opentravel.org/OTA/2003/05" Target="Production" Version="2.001">
  <HotelReservations>
    <HotelReservation CreateDateTime="2026-11-20T10:33:37" ResStatus="${status}">
      <RoomStays>
        <RoomStay IndexNumber="460">
          <RoomTypes><RoomType RoomTypeCode="${room}"/></RoomTypes>
          <RatePlans><RatePlan RatePlanCode="49111777"><Commission><CommissionPayableAmount Amount="3000" DecimalPlaces="2" CurrencyCode="USD"/></Commission></RatePlan></RatePlans>
          <RoomRates>
            <RoomRate EffectiveDate="${a}" RatePlanCode="49111777"><Rates><Rate><Total AmountBeforeTax="10000" DecimalPlaces="2" CurrencyCode="USD"/></Rate></Rates></RoomRate>
            <RoomRate EffectiveDate="${addDays(a, 1)}" RatePlanCode="49111777"><Rates><Rate><Total AmountBeforeTax="10000" DecimalPlaces="2" CurrencyCode="USD"/></Rate></Rates></RoomRate>
          </RoomRates>
          <GuestCounts><GuestCount Count="2" AgeQualifyingCode="10"/><GuestCount Count="1" AgeQualifyingCode="8"/></GuestCounts>
          <TimeSpan Start="${a}" End="${b}"/>
          <Total AmountBeforeTax="20000" CurrencyCode="USD" DecimalPlaces="2"/>
          <ResGuestRPHs><ResGuestRPH RPH="1"/></ResGuestRPHs>
        </RoomStay>
      </RoomStays>
      <ResGuests><ResGuest ResGuestRPH="1"><Profiles><ProfileInfo><Profile><Customer>
        <PersonName><GivenName>Maria</GivenName><Surname>Lopez</Surname></PersonName><Telephone PhoneNumber="+1 502 555 0199"/><Email>maria@guest.example</Email>
      </Customer></Profile></ProfileInfo></Profiles></ResGuest></ResGuests>
      <ResGlobalInfo>
        <Guarantee><GuaranteesAccepted><GuaranteeAccepted><PaymentCard CardCode="MC" CardNumber="5555555555554444" ExpireDate="1228"><CardHolderName>Booking.com</CardHolderName></PaymentCard></GuaranteeAccepted></GuaranteesAccepted></Guarantee>
        <HotelReservationIDs><HotelReservationID ResID_Value="${id}" ResID_Date="2026-11-20T10:33:37"/></HotelReservationIDs>
        <Comments><Comment><Text>Late arrival, please keep the room.</Text></Comment></Comments>
      </ResGlobalInfo>
    </HotelReservation>
  </HotelReservations>
</OTA_HotelResNotifRQ>`;
const SAMPLE_EXPEDIA = (type, a = QD, b = addDays(QD, 2)) => `<?xml version="1.0" encoding="UTF-8"?>
<BookingRetrievalRS xmlns="http://www.expediaconnect.com/EQC/BR/2014/01">
  <Bookings>
    <Booking id="987654321" type="${type}" createDateTime="2026-11-20T10:00:00Z" source="Expedia" status="confirmed">
      <Hotel id="12345"/>
      <RoomStay roomTypeID="2001" ratePlanID="3001">
        <StayDate arrival="${a}" departure="${b}"/>
        <GuestCount adult="2" child="0"/>
        <PerDayRates currency="USD"><PerDayRate stayDate="${a}" baseRate="100.00"/><PerDayRate stayDate="${addDays(a, 1)}" baseRate="100.00"/></PerDayRates>
        <Total amountOfTaxes="26.00" amountAfterTaxes="226.00" currency="USD"/>
        <PaymentCard cardCode="VI" cardNumber="4111111111111111" expireDate="1228"/>
      </RoomStay>
      <PrimaryGuest><Name givenName="John" surname="Smith"/><Phone countryCode="1" cityAreaCode="502" number="5550123"/><Email emailAddress="john@guest.example"/></PrimaryGuest>
      <SpecialRequest code="1">Quiet room please</SpecialRequest>
    </Booking>
  </Bookings>
</BookingRetrievalRS>`;
const SAMPLE_AGODA_LIST = '<result timestamp="1780000000"><properties count="1"><property id="1234"><bookings><booking booking_id="777001" booking_date="2026-11-20T10:00:00" last_action="2026-11-20T10:00:00" arrival="2026-12-20" departure="2026-12-22" status="ConfirmBooking" acknowledge="0"/></bookings></property></properties></result>';
const SAMPLE_AGODA = (status, a = QD, b = addDays(QD, 2)) => `<result timestamp="1780000001"><bookings count="1" iataid="0"><booking property_id="1234" booking_id="777001" booking_date="2026-11-20T10:00:00" last_action="2026-11-20T10:00:00" arrival="${a}" departure="${b}" status="${status}" acknowledge="0" room_id="55" room_type="Deluxe" room_count="1" adults="2" children="0" extrabeds="0" rateplan_id="66" rateplan_name="Standard">
  <customer first_name="Aiko" last_name="Tanaka" email="aiko@guest.example" phone="+81 3 5550 0100" nationality="JP"/>
  <requests><request request_name="NonSmoke"/></requests>
  <payment card_type="Visa" card_number="4000056655665556" card_is_vcc="true"/>
  <prices currency="USD" sell_inclusive_amt="230.00" net_inclusive_amt="200.00" tax_amt="0" paymentmodel="1"><price date="${a}" sell_inclusive_amt="115.00" type="Room"/><price date="${addDays(a, 1)}" sell_inclusive_amt="115.00" type="Room"/></prices>
</booking></bookings></result>`;
const transport = (...replies) => ({ sent: [], async send(m) { this.sent.push(m); return replies.length ? replies.shift() : { status: 200, text: '' }; } });
const dumpAll = () => JSON.stringify(['res', 'lines', 'log', 'chlog', 'kv', 'breq', 'feeds'].map(tb => site.hotels.get(hotelA).db.prepare('SELECT * FROM ' + tb).all()));

await t('message builders: Booking.com, Expedia and Agoda turn our ARI into their own XML; sign-in details are masked and the XML is well formed', async () => {
  const ch = { ids: { hotelId: '8011855' }, map: { rooms: [], plans: [] }, currency: 'USD' }, ctx = { cfg: ch, now: Date.UTC(2026, 10, 28, 12, 0, 0) };
  const chg = [{ type: 'NK', chRoom: '1296364403', plan: 'BAR', chRate: '49111777', from: '2026-12-20', to: '2026-12-26', avail: 3, rate: 10000, minstay: 2, maxstay: 14, cta: true, ctd: false, stop: false, currency: 'USD' }, { type: 'NK', chRoom: '1296364403', plan: 'BAR', chRate: '49111777', from: '2026-12-27', to: '2027-01-03', avail: 0, rate: 9000, minstay: 0, maxstay: 0, cta: false, ctd: false, stop: true, currency: 'USD' }];
  const b = CH.ADAPTERS.booking.buildAri(ctx, chg); assert.deepEqual(b.map(m => m.kind), ['availability', 'rates']); for (const m of b) { XML.parseXml(m.body); assert.equal(m.method, 'POST'); assert.match(m.url, /^https:\/\/supply-xml\.booking\.com\/hotels\/ota\/OTA_Hotel/); }
  assert.match(b[0].body, /<OTA_HotelAvailNotifRQ/); assert.match(b[0].body, /BookingLimit="3"[\s\S]*?Start="2026-12-20" End="2026-12-26" InvTypeCode="1296364403"/); assert.match(b[0].body, /SetMinLOS/); assert.match(b[0].body, /Time="2" MinMaxMessageType="SetMinLOS"/); assert.match(b[0].body, /Status="Close" Restriction="Arrival"/); assert.match(b[0].body, /BookingLimit="0"[\s\S]*?Start="2026-12-27" End="2026-12-31"/, 'cut at the end of the month: one month per message'); assert.match(b[0].body, /Start="2027-01-01" End="2027-01-03"/);
  assert.match(b[1].body, /<OTA_HotelRateAmountNotifRQ/); assert.match(b[1].body, /RatePlanCode="49111777" InvTypeCode="1296364403"/); assert.match(b[1].body, /AmountBeforeTax="10000" DecimalPlaces="2"/); assert.match(b[1].body, /AmountBeforeTax="0"/, 'a closed night is sent as 0'); assert.match(b[1].headers.Authorization, /Basic/); assert.equal(CH.ADAPTERS.booking.mask(ctx, b[1]).headers.Authorization, 'Basic ***');
  const e = CH.ADAPTERS.expedia.buildAri({ ...ctx, cfg: { ...ch, ids: { hotelId: '12345' } } }, chg.map(x => ({ ...x, chRoom: '2001', chRate: '3001' }))); assert.equal(e.length, 1); XML.parseXml(e[0].body); assert.equal(e[0].url, 'https://services.expediapartnercentral.com/eqc/ar');
  assert.match(e[0].body, /<AvailRateUpdateRQ xmlns="http:\/\/www\.expediaconnect\.com\/EQC\/AR\/2011\/06">/); assert.match(e[0].body, /<Hotel id="12345"\/>/); assert.match(e[0].body, /<DateRange from="2026-12-20" to="2026-12-26"\/>/); assert.match(e[0].body, /<RoomType id="2001" closed="false">/); assert.match(e[0].body, /totalInventoryAvailable="3"/); assert.match(e[0].body, /<RatePlan id="3001" closed="false">/); assert.match(e[0].body, /<PerDay rate="100.00"\/>/); assert.match(e[0].body, /minLOS="2" maxLOS="14" closedToArrival="true" closedToDeparture="false"/); assert.match(e[0].body, /<RoomType id="2001" closed="true">/);
  assert.equal(CH.ADAPTERS.expedia.mask(ctx, e[0]).body.includes('password="{password}"'), false);
  const a = CH.ADAPTERS.agoda.buildAri({ ...ctx, cfg: { ...ch, ids: { hotelId: '1234' } } }, chg.map(x => ({ ...x, chRoom: '55', chRate: '66' }))); assert.equal(a.length, 1); XML.parseXml(a[0].body); assert.match(a[0].body, /<request timestamp="\d+" type="10">/); assert.match(a[0].body, /<criteria property_id="1234">/); assert.match(a[0].body, /<update room_id="55">\s*<date_range from="2026-12-20" to="2026-12-26"\/>\s*<allotment>3<\/allotment>/); assert.match(a[0].body, /<update room_id="55" rateplan_id="66">/); assert.match(a[0].body, /<normal default="100\.0"\/>/); assert.match(a[0].body, /<los>\s*<min>2<\/min>\s*<max>14<\/max>/); assert.match(a[0].body, /<cta>true<\/cta>/);
  assert.match(CH.ADAPTERS.agoda.mask(ctx, a[0]).url, /apiKey=\*\*\*/); assert.match(a[0].url, /supply\.agoda\.com\/api\?apiKey=/);
  assert.equal(CH.ADAPTERS.booking.buildAri(ctx, []).length, 0); });

await t('reservation parsers: Booking.com, Expedia and Agoda messages become our reservations (source, their number, commission, card type and last 4 only)', async () => {
  const ctx = { cfg: { ids: {}, commissionPct: 15 }, now: Date.now() };
  let [bk] = CH.ADAPTERS.booking.parseReservations(SAMPLE_BOOKING('Book'), ctx); assert.deepEqual([bk.channel, bk.otaId, bk.status, bk.arrive, bk.depart, bk.chRoom, bk.chRate, bk.adults, bk.children, bk.total, bk.currency], ['booking', '4705950059', 'new', QD, addDays(QD, 2), '1296364403', '49111777', 2, 1, 20000, 'USD']);
  assert.deepEqual([bk.guest.first, bk.guest.last, bk.guest.email, bk.guest.phone], ['Maria', 'Lopez', 'maria@guest.example', '+1 502 555 0199']); assert.deepEqual(bk.commission, { amount: 3000 }); assert.deepEqual(bk.vcc, { type: 'MC', last4: '4444' }); assert.equal(bk.payModel, 'ota'); assert.match(bk.remarks, /Late arrival/); assert.equal(JSON.stringify(bk).includes('5555555555554444'), false, 'the card number is never kept');
  assert.equal(CH.ADAPTERS.booking.parseReservations(SAMPLE_BOOKING('Cancel'), ctx)[0].status, 'cancel'); assert.equal(CH.ADAPTERS.booking.parseReservations(SAMPLE_BOOKING('Modify'), ctx)[0].status, 'modify');
  const ack = CH.ADAPTERS.booking.buildAck(ctx, [bk]); XML.parseXml(ack.body); assert.match(ack.body, /ResID_Value="4705950059"/); assert.equal(ack.method, 'POST');
  const [ex] = CH.ADAPTERS.expedia.parseReservations(SAMPLE_EXPEDIA('Book'), ctx); assert.deepEqual([ex.channel, ex.otaId, ex.status, ex.arrive, ex.depart, ex.chRoom, ex.chRate, ex.adults, ex.children, ex.total], ['expedia', '987654321', 'new', QD, addDays(QD, 2), '2001', '3001', 2, 0, 22600]);
  assert.deepEqual([ex.guest.first, ex.guest.last, ex.guest.email, ex.guest.phone], ['John', 'Smith', 'john@guest.example', '1 502 5550123']); assert.deepEqual(ex.commission, { pct: 15, amount: 3000 }, '15% of the 200.00 room rate'); assert.deepEqual(ex.vcc, { type: 'VI', last4: '1111' }); assert.equal(JSON.stringify(ex).includes('4111111111111111'), false); assert.match(ex.remarks, /Quiet room/);
  assert.equal(CH.ADAPTERS.expedia.parseReservations(SAMPLE_EXPEDIA('Cancel'), ctx)[0].status, 'cancel'); const eAck = CH.ADAPTERS.expedia.buildAck(ctx, [ex], { confs: { 987654321: '10555' } }); XML.parseXml(eAck.body); assert.match(eAck.body, /bookingID="987654321" bookingType="Book" confirmNumber="10555"/); assert.equal(eAck.url, 'https://services.expediapartnercentral.com/eqc/bc');
  const [ag] = CH.ADAPTERS.agoda.parseReservations(SAMPLE_AGODA('ConfirmBooking'), ctx); assert.deepEqual([ag.channel, ag.otaId, ag.status, ag.arrive, ag.depart, ag.chRoom, ag.chRate, ag.adults, ag.total, ag.payModel], ['agoda', '777001', 'new', QD, addDays(QD, 2), '55', '66', 2, 23000, 'ota']);
  assert.deepEqual(ag.commission, { amount: 3000 }, 'sell minus net'); assert.deepEqual([ag.guest.first, ag.guest.last, ag.guest.email], ['Aiko', 'Tanaka', 'aiko@guest.example']); assert.deepEqual(ag.vcc, { type: 'Visa', last4: '5556' }); assert.equal(JSON.stringify(ag).includes('4000056655665556'), false); assert.equal(CH.ADAPTERS.agoda.parseReservations(SAMPLE_AGODA('CancelBooking'), ctx)[0].status, 'cancel');
  assert.match(CH.ADAPTERS.agoda.buildPull(ctx).body, /type="3"/); assert.match(CH.ADAPTERS.agoda.buildDetail(ctx, ['1', '2']).body, /<booking id="1"\/>\s*<booking id="2"\/>/);
  assert.throws(() => CH.ADAPTERS.booking.parseReservations('<a><b></a>', ctx)); assert.throws(() => XML.parseXml('<!DOCTYPE x [<!ENTITY a "b">]><x/>'), /DOCTYPE/); assert.deepEqual(CH.ADAPTERS.booking.parseReservations('<OTA_HotelResNotifRQ/>', ctx), []); });

await t('channel settings: IDs and mapping are checked, passwords are kept on the server and never shown again', async () => {
  const good = { id: 'booking', ids: { hotelId: '8011855', username: 'hd-user' }, secrets: { password: 's3cr3t-Pw-123' }, map: { rooms: [{ type: 'NK', room: '1296364403' }], plans: [{ plan: 'BAR', rate: '49111777' }] }, markup: 5, commissionPct: 15, currency: 'usd' };
  for (const bad of [{ id: 'nope' }, { id: 'booking', map: { rooms: [{ type: 'ZZ', room: '1' }] } }, { id: 'booking', map: { rooms: [{ type: 'NK', room: '' }] } }, { id: 'booking', map: { rooms: [{ type: 'NK', room: '1' }, { type: 'NK', room: '2' }] } }, { id: 'booking', map: { plans: [{ plan: 'ZZZ', rate: '1' }] } }, { id: 'booking', markup: 500 }, { id: 'booking', commissionPct: 80 }, { id: 'booking', currency: 'dollars' }, { id: 'booking', enabled: true }]) assert.equal((await op('chSave', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await op('chSave', good, { cookie: desk })).status, 403); const r = await okOp('chSave', good); assert.equal(r.channel.currency, 'USD'); assert.equal(r.channel.status, 'not connected'); assert.equal(r.channel.approved, false); assert.equal(r.channel.fields.find(f => f.key === 'password').has, true);
  for (const dump of [JSON.stringify(await get('/state')), JSON.stringify(await get('/sell')), JSON.stringify(r)]) assert.equal(dump.includes('s3cr3t-Pw-123'), false, 'the password never comes back to a screen');
  const sel = (await get('/sell')).channels; assert.deepEqual(sel.map(c => c.id), ['booking', 'expedia', 'agoda']); assert.ok(sel.every(c => c.status === 'not connected')); assert.match(sel[0].partner, /Booking\.com connectivity partner approval/);
  await okOp('chSave', { id: 'booking', ids: { hotelId: '8011855', username: 'hd-user' } }); assert.equal(coreA.kv('chsecrets', {}).booking.password, 's3cr3t-Pw-123', 'leaving the password box empty keeps the old one');
  await okOp('chSave', { id: 'expedia', ids: { hotelId: '12345', username: 'eqc-user' }, secrets: { password: 'eqc-pass' }, map: { rooms: [{ type: 'NQQ', room: '2001' }], plans: [{ plan: 'BAR', rate: '3001' }] }, commissionPct: 15 });
  await okOp('chSave', { id: 'agoda', ids: { hotelId: '1234' }, secrets: { apiKey: 'agoda-key-xyz' }, map: { rooms: [{ type: 'SNQQ', room: '55' }], plans: [{ plan: 'BAR', rate: '66' }] } }); });

await t('the change queue: bookings, cancellations, blocks and rate changes queue the nights for each channel that is on; "Preview" shows the message without sending', async () => {
  await okOp('chSave', { id: 'booking', enabled: true }); assert.equal((await op('chSave', { id: 'agoda', enabled: true, map: { rooms: [] } })).status, 400, 'a channel with no mapped room cannot be turned on');
  assert.equal(CH.chStatus(coreA.cfg(), CH.chOf(coreA.cfg(), 'booking')), 'not connected'); assert.ok(qrows().some(r => r.channel === 'booking' && r.type === 'NK'), 'turning it on queues the next year');
  await okOp('chClear', { id: 'booking' }); assert.equal(qrows().length, 0);
  const bk = await okOp('resSave', { last: 'Queued', arrive: QD, depart: addDays(QD, 3), type: 'NK' }); assert.deepEqual(qrows(), [{ channel: 'booking', type: 'NK', start: QD, end: addDays(QD, 2) }]);
  await okOp('resSave', { last: 'Other type', arrive: QD, depart: addDays(QD, 1), type: 'NQQ' }); assert.equal(qrows().length, 1, 'NQQ is not mapped to Booking.com, so nothing is queued for it');
  await okOp('cancel', { id: bk.id }); assert.deepEqual(qrows(), [{ channel: 'booking', type: 'NK', start: QD, end: addDays(QD, 2) }], 'a cancel queues the same nights, merged');
  await okOp('ariBulk', { from: addDays(QD, 10), to: addDays(QD, 12), types: ['NK'], days: [], set: { rate: { mode: 'set', value: 12345 }, minstay: 2 } }); assert.deepEqual(qrows().map(r => [r.start, r.end]), [[QD, addDays(QD, 2)], [addDays(QD, 10), addDays(QD, 12)]]);
  await okOp('blockAdd', { room: '102', start: addDays(QD, 12), end: addDays(QD, 14), reason: 'AC' }); assert.deepEqual(qrows().map(r => [r.start, r.end]), [[QD, addDays(QD, 2)], [addDays(QD, 10), addDays(QD, 14)]], 'a block next to queued nights joins them'); const blk = (await get('/state')).blocks.find(b => b.room === '102' && b.reason === 'AC');
  await okOp('blockRemove', { id: blk.id }); await okOp('configSave', { config: { rateRules: [{ name: 'Fri', from: addDays(QD, 30), to: addDays(QD, 30), type: 'NK', rate: 11111 }] } }); assert.ok(qrows().some(r => r.start <= addDays(QD, 30) && r.end >= addDays(QD, 30)), 'a rate rule queues its nights'); await okOp('configSave', { config: { rateRules: [] } });
  const pv = (await okOp('chPreview', { id: 'booking', type: 'NK', from: addDays(QD, 10), to: addDays(QD, 12) })); assert.equal(pv.canSend, false); assert.match(pv.note, /Real sending is turned off\. Booking\.com must first give us Booking\.com connectivity partner approval/); assert.deepEqual(pv.messages.map(m => m.kind), ['availability', 'rates']);
  const rates = pv.messages[1].body; assert.match(rates, /AmountBeforeTax="12962"/, '123.45 plus the 5% channel markup'); assert.match(pv.messages[0].body, /Time="2" MinMaxMessageType="SetMinLOS"/); assert.equal(pv.messages[0].headers.Authorization, 'Basic ***'); assert.equal(JSON.stringify(pv).includes('s3cr3t-Pw-123'), false); XML.parseXml(pv.messages[0].body);
  const queued = await okOp('chPreview', { id: 'booking' }); assert.ok(queued.ranges >= 1 && queued.messages.length >= 1, 'with no dates it previews what is waiting'); assert.equal((await op('chPreview', { id: 'booking' }, { cookie: desk })).status, 403);
  const sync = await okOp('chSync', { id: 'booking' }); assert.equal(sync.push.sent, false); assert.match(sync.push.reason, /Real sending is turned off/); assert.equal(sync.pull.pulled, false); assert.ok(qrows().length >= 1, 'nothing was sent, so the queue is kept');
  assert.equal((await CH.pushAri(coreA, coreA.cfg(), 'booking', transport())).sent, false, 'even with a transport, an unapproved channel never sends'); assert.equal((await CH.pullReservations(coreA, coreA.cfg(), 'booking', transport())).pulled, false);
  assert.ok((await get('/chlog?channel=booking')).rows.some(r => !r.ok && /Real sending is turned off/.test(r.msg))); await okOp('chClear', { id: 'booking' }); });

await t('"test a message from the channel": a sample message is read and shown without touching the books', async () => {
  const before = (await get('/state')).res.length; const r = await okOp('chParse', { id: 'booking', text: SAMPLE_BOOKING('Book') }); assert.equal(r.reservations[0].mapped, true); assert.equal(r.reservations[0].vcc.last4, '4444'); assert.equal(JSON.stringify(r).includes('5555555555554444'), false); assert.equal((await get('/state')).res.length, before);
  assert.equal((await op('chParse', { id: 'booking', text: '<broken' })).status, 400); });

await t('pulling bookings (with a pretend connection): Booking.com, Expedia and Agoda bookings land as reservations, once, and are acknowledged; changes and cancels follow', async () => {
  for (const id of ['booking', 'expedia', 'agoda']) CH.ADAPTERS[id].approved = true;   // only inside this test, and only with a pretend transport: nothing real is called
  try {
    const cfgOf = () => coreA.cfg(), find = conf => coreA.rows('SELECT data FROM res').map(x => JSON.parse(x.data)).filter(r => r.otaRes === conf);
    const ME = { username: 'Booking.com' };
    let tr = transport({ status: 200, text: SAMPLE_BOOKING('Book') }), r = await CH.pullReservations(coreA, cfgOf(), 'booking', tr, ME); assert.deepEqual([r.pulled, r.imported, r.problems.length], [true, 1, 0]); assert.deepEqual(tr.sent.map(m => m.kind), ['pull', 'ack']); assert.match(tr.sent[1].body, /ResID_Value="4705950059"/);
    let [res] = find('4705950059'); assert.deepEqual([res.source, res.channel, res.type, res.arrive, res.depart, res.status, res.rate, res.adults, res.children, res.last, res.first], ['Booking.com', 'booking', 'NK', QD, addDays(QD, 2), 'reserved', 10000, 2, 1, 'Lopez', 'Maria']);
    assert.deepEqual([res.commission.amount, res.commission.who, res.vcc, res.payModel, res.otaTotal, res.cardLast4, res.cardType], [3000, 'Booking.com', { type: 'MC', last4: '4444' }, 'ota', 20000, '4444', 'MC']); assert.match(res.notes, /Late arrival/); assert.equal(res.guarantee, 'Prepaid by Booking.com');
    tr = transport({ status: 200, text: SAMPLE_BOOKING('Book') }); r = await CH.pullReservations(coreA, cfgOf(), 'booking', tr, ME); assert.equal(find('4705950059').length, 1, 'the same booking again is not booked twice');
    tr = transport({ status: 200, text: SAMPLE_BOOKING('Modify', addDays(QD, 1), addDays(QD, 4)) }); await CH.pullReservations(coreA, cfgOf(), 'booking', tr, ME); [res] = find('4705950059'); assert.deepEqual([res.arrive, res.depart], [addDays(QD, 1), addDays(QD, 4)]);
    tr = transport({ status: 200, text: SAMPLE_BOOKING('Cancel') }); await CH.pullReservations(coreA, cfgOf(), 'booking', tr, ME); [res] = find('4705950059'); assert.equal(res.status, 'cancelled'); assert.equal((await folio(res.id)).balance, 0, 'a channel cancel posts no fee here');
    tr = transport({ status: 200, text: SAMPLE_BOOKING('Book', QD, addDays(QD, 2), '555', '9999') }); r = await CH.pullReservations(coreA, cfgOf(), 'booking', tr, ME); assert.equal(r.imported, 0); assert.match(r.problems[0].error, /room ID 9999 is not mapped/); assert.equal(tr.sent.length, 1, 'a booking we could not read is not acknowledged'); assert.equal(find('555').length, 0);
    assert.ok((await get('/chlog?channel=booking')).rows.some(x => !x.ok && /555/.test(x.msg)));
    tr = transport({ status: 200, text: SAMPLE_EXPEDIA('Book') }); r = await CH.pullReservations(coreA, cfgOf(), 'expedia', tr, { username: 'Expedia' }); assert.equal(r.imported, 1); assert.match(tr.sent[1].body, /bookingID="987654321" bookingType="Book" confirmNumber="\d+"/);
    [res] = find('987654321'); assert.deepEqual([res.source, res.type, res.rate, res.commission.amount, res.commission.pct, res.vcc.last4], ['Expedia', 'NQQ', 11300, 3000, 15, '1111']);
    tr = transport({ status: 200, text: SAMPLE_AGODA_LIST }, { status: 200, text: SAMPLE_AGODA('ConfirmBooking') }); r = await CH.pullReservations(coreA, cfgOf(), 'agoda', tr, { username: 'Agoda' }); assert.equal(r.imported, 1); assert.deepEqual(tr.sent.map(m => m.kind), ['pull', 'detail', 'ack']); assert.match(tr.sent[1].body, /<booking id="777001"\/>/);
    [res] = find('777001'); assert.deepEqual([res.source, res.type, res.rate, res.commission.amount, res.vcc.last4, res.payModel], ['Agoda', 'SNQQ', 11500, 3000, '5556', 'ota']);
    const dump = dumpAll(); for (const card of ['5555555555554444', '4111111111111111', '4000056655665556']) assert.equal(dump.includes(card), false, 'no full card number anywhere in the hotel\'s data');
    const rep = await get('/chbookings?from=' + QD + '&to=' + addDays(QD, 5)); assert.ok(rep.rows.some(x => x.source === 'Expedia' && x.commission === 3000)); const eb = rep.by.find(x => x.source === 'Expedia'); assert.deepEqual([eb.count, eb.commission], [1, 3000]);
    for (const k of ['expedia', 'agoda']) for (const x of find(k === 'expedia' ? '987654321' : '777001')) await okOp('cancel', { id: x.id });
    const hl = (await get('/state')).res.find(x => x.id === res.id); assert.equal(hl.status, 'cancelled'); assert.ok((await get('/chlog')).rows.some(x => x.kind === 'ack' && x.ok));
  } finally { for (const id of ['booking', 'expedia', 'agoda']) CH.ADAPTERS[id].approved = false; } });

await t('the test channel: pushes the queued nights as JSON, pulls bookings, and an unmapped room is reported, not booked', async () => {
  CH.registerAdapter(CH.TEST_ADAPTER); await okOp('chSave', { id: 'test', ids: { hotelId: 'T1' }, map: { rooms: [{ type: 'NQQ', room: 'TQ' }], plans: [{ plan: 'BAR', rate: 'TR' }] }, enabled: true });
  assert.ok(qrows().some(r => r.channel === 'test')); await okOp('chClear', { id: 'test' }); await okOp('resSave', { last: 'Pushy', arrive: QD, depart: addDays(QD, 2), type: 'NQQ' });
  const tr = transport(); let r = await CH.pushAri(coreA, coreA.cfg(), 'test', tr); assert.deepEqual([r.sent, r.messages], [true, 1]); const msg = JSON.parse(tr.sent[0].body); assert.equal(msg.hotel, 'T1'); const c0 = msg.changes[0]; assert.deepEqual([c0.chRoom, c0.chRate, c0.from], ['TQ', 'TR', QD]); assert.ok(msg.changes.some(x => x.to === addDays(QD, 1)), 'covers both nights'); assert.equal(qrows().filter(x => x.channel === 'test').length, 0, 'a sent queue is emptied');
  assert.equal((await CH.pushAri(coreA, coreA.cfg(), 'test', tr)).messages, 0, 'nothing waiting, nothing sent'); const fail = { async send() { return { status: 500, text: '' }; } }; await okOp('resSave', { last: 'Again', arrive: QD, depart: addDays(QD, 1), type: 'NQQ' }); r = await CH.pushAri(coreA, coreA.cfg(), 'test', fail); assert.equal(r.sent, false); assert.equal(qrows().filter(x => x.channel === 'test').length, 1, 'a failed send keeps the queue');
  const pull = transport({ status: 200, text: JSON.stringify({ reservations: [{ otaId: 'T-1', status: 'new', arrive: QD, depart: addDays(QD, 2), chRoom: 'TQ', adults: 2, guest: { first: 'Tess', last: 'Tester', email: 't@x.com' }, total: 17000, commission: { amount: 1700 }, vcc: { type: 'VI', last4: '4242' }, payModel: 'ota' }, { otaId: 'T-2', status: 'new', arrive: QD, depart: addDays(QD, 2), chRoom: 'NOPE', guest: { last: 'Lost' }, total: 100 }] }) });
  r = await CH.pullReservations(coreA, coreA.cfg(), 'test', pull, { username: 'Test channel' }); assert.deepEqual([r.imported, r.problems.length], [1, 1]); assert.match(r.problems[0].error, /not mapped/); const row = coreA.rows('SELECT data FROM res').map(x => JSON.parse(x.data)).find(x => x.otaRes === 'T-1'); assert.deepEqual([row.source, row.channel, row.rate, row.commission.amount, row.vcc.last4], ['Test channel', 'test', 8500, 1700, '4242']); assert.equal(row.taxExempt, true, 'prepaid = tax exempt (owner, Dec 18 2026)');
  assert.match(pull.sent[1].body, /T-1/); assert.equal(pull.sent[1].body.includes('T-2'), false, 'only the booking we took is acknowledged'); await okOp('chSave', { id: 'test', enabled: false }); });

await t('channel allotment: a cap per channel limits what that channel is shown; the same booking counts against it', async () => {
  const A = addDays(QD, 40); await okOp('ariBulk', { from: A, to: A, types: ['NK'], days: [], allot: { channel: 'booking', cap: 1 } }); assert.equal((await gridOf(A, 1, 'NK'))[0].allot.booking, 1);
  const cx = ARI.ctxFor(coreA, coreA.cfg(), A, addDays(A, 1)), c = coreA.cfg(); assert.equal(ARI.availAt(coreA, c, cx, 'NK', A, 'booking'), 1); assert.ok(ARI.availAt(coreA, c, cx, 'NK', A, '') > 5, 'the hotel itself still has all its rooms');
  const ch = await okOp('resSave', { last: 'Cap', arrive: A, depart: addDays(A, 1), type: 'NK' }); const x = coreA.getRes(ch.id); x.channel = 'booking'; coreA.putRes(x);
  const cx2 = ARI.ctxFor(coreA, c, A, addDays(A, 1)); assert.equal(ARI.availAt(coreA, c, cx2, 'NK', A, 'booking'), 0); assert.equal(ARI.availAt(coreA, c, cx2, 'NK', A, 'expedia'), ARI.availAt(coreA, c, cx2, 'NK', A, ''), 'no cap for Expedia on that night');
  await okOp('cancel', { id: ch.id }); await okOp('ariBulk', { from: A, to: A, types: ['NK'], days: [], allot: { channel: 'booking', cap: 'clear' } }); await okOp('chSave', { id: 'booking', enabled: false }); await okOp('chClear', { id: 'booking' }); });

/* ---------- the booking engine: book, mail, bots, guest cancel and fees, requests, promo, agents, day use ---------- */
const GB = { first: 'Gina', last: 'Webb', email: 'gina@guest.example', phone: '502-555-0188', arrivalTime: '' };
const bookBody = (o = {}) => ({ type: 'NK', plan: 'BAR', arrive: addDays(X, 300), depart: addDays(X, 302), adults: 2, children: 0, rooms: 1, guest: { ...GB }, agree: true, ...o });
const resByConf = conf => coreA.rows('SELECT data FROM res').map(x => JSON.parse(x.data)).find(r => r.conf === conf);
const mailsTo = to => site.mails.filter(m => m.to === to);

await t('book online (instant): a normal reservation with source Website, a confirmation e-mail, the price kept, nothing charged', async () => {
  await sellSave({ online: { enabled: true, mode: 'instant' } }); const A = addDays(X, 300), B = addDays(X, 302); const q = await search(A, B); const o = optOf(q, 'NK');
  assert.equal(o.ok, true); assert.equal(o.nightCount, 2); assert.equal(o.total, o.room + o.tax); const n0 = site.mails.length;
  assert.equal((await pubPost('/api/book', bookBody({ agree: false }), { ip: '9.0.0.1' })).status, 400, 'the policy box is needed'); assert.equal((await pubPost('/api/book', bookBody({ guest: { ...GB, email: 'bad' } }), { ip: '9.0.0.1' })).status, 400); assert.equal((await pubPost('/api/book', bookBody({ guest: { ...GB, phone: '12' } }), { ip: '9.0.0.1' })).status, 400);
  const r = await pubPost('/api/book', bookBody(), { ip: '9.0.0.2' }); assert.equal(r.status, 200); assert.equal(r.json.pending, false); assert.equal(r.json.total, o.total); const conf = r.json.confs[0], res = resByConf(conf);
  assert.deepEqual([res.source, res.status, res.guarantee, res.last, res.type, res.arrive, res.depart, res.channel], ['Website', 'reserved', 'Pay at hotel', 'Webb', 'NK', A, B, 'web']); assert.equal(res.lock.total, o.total, 'the price shown is the price kept'); assert.ok(res.policyAccepted.at);
  assert.equal(JSON.stringify(res).includes('card'), false, 'no card details at all'); assert.equal(mailsTo('gina@guest.example').length, 1); const m = mailsTo('gina@guest.example')[0]; assert.match(m.text, new RegExp('Confirmation number: ' + conf)); assert.match(m.text, /Payment: at the hotel/); assert.match(m.text, /\?m=[a-f0-9]{24}/); assert.ok(mailsTo('front@alpha.com').length >= 1, 'the hotel is told too');
  await okOp('configSave', { config: { rateRules: [{ name: 'Surge', from: A, to: A, type: 'NK', rate: o.nights[0].rate + 5000 }] } }); assert.equal(coreA.nightRate(resByConf(conf), A), o.nights[0].rate, 'a later price change does not touch a booked guest'); await okOp('configSave', { config: { rateRules: [] } });
  assert.ok((await get('/state')).res.some(x => x.conf === conf && x.source === 'Website')); const mv = (await pubGet('/api/manage?token=' + r.json.token)).json; assert.equal(mv.rows[0].canCancel, true); assert.equal(mv.rows[0].fee, 0); assert.equal(mv.rows[0].total, o.total); assert.equal((await pubGet('/api/manage?token=' + 'a'.repeat(24))).status, 404); assert.equal((await pubGet('/api/manage?token=x')).status, 404);
  const c = await pubPost('/api/cancel', { token: r.json.token }, { ip: '9.0.0.3' }); assert.equal(c.status, 200); assert.equal(c.json.fee, 0); assert.equal(resByConf(conf).status, 'cancelled'); assert.match(mailsTo('gina@guest.example').at(-1).subject, /cancelled/); assert.equal((await pubPost('/api/cancel', { token: r.json.token }, { ip: '9.0.0.3' })).status, 409, 'nothing left to cancel'); });

await t('robots: a filled hidden box is ignored, a too-quick form is stopped, and the 9th booking from one connection is refused', async () => {
  const n0 = coreA.rows('SELECT id FROM res').length; const h = await pubPost('/api/book', bookBody({ website: 'http://spam.example' }), { ip: '9.1.0.1' }); assert.equal(h.status, 200); assert.equal(coreA.rows('SELECT id FROM res').length, n0, 'pretends to work, books nothing');
  assert.equal((await pubPost('/api/book', bookBody({ t0: Date.now() - 200 }), { ip: '9.1.0.2' })).status, 429); const slow = await pubPost('/api/book', bookBody({ t0: Date.now() - 5000, arrive: addDays(X, 310), depart: addDays(X, 311) }), { ip: '9.1.0.3' }); assert.equal(slow.status, 200);
  let last; for (let i = 0; i < 9; i++) last = await pubPost('/api/book', bookBody({ agree: false }), { ip: '9.1.0.9' }); assert.equal(last.status, 429, 'tries are counted per connection'); assert.equal((await pubPost('/api/book', bookBody({ agree: false }), { ip: '9.1.0.10' })).status, 400, 'another connection is not affected'); });

await t('grocery cash drawer: the grocery day runs 7 AM to 7 AM by the hotel clock (owner, Dec 16): 6:30 AM counts for yesterday, 7:30 AM for today', async () => {
  const tz = (await st()).tz || 'America/New_York', clock0 = coreA.clock, at = (day, h, m) => { for (let x = Date.parse(day + 'T00:00:00Z') - 864e5; ; x += 60e3) { const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(x)), g = k => f.find(q => q.type === k).value; if (`${g('year')}-${g('month')}-${g('day')}` === day && +g('hour') === h && +g('minute') === m) return x; } };
  try {
    coreA.clock = () => at('2026-12-16', 6, 30); let r = await okOp('grocAdd', { amount: '12.50', who: 'Night shift' }); assert.equal(r.today.day, '2026-12-15', '6:30 AM: yesterday');
    assert.ok(r.today.entries.some(e => e.cents === 1250));
    coreA.clock = () => at('2026-12-16', 7, 30); r = await okOp('grocAdd', { amount: '3', who: 'Day shift' }); assert.equal(r.today.day, '2026-12-16', '7:30 AM: today');
    assert.ok(r.recent.some(d => d.day === '2026-12-15' && d.total >= 1250), 'the 6:30 cash shows under yesterday');
    coreA.clock = () => at('2026-12-16', 23, 50); r = await okOp('grocList', {}); assert.equal(r.today.day, '2026-12-16', 'late evening: still the same day');
    // back-dating (owner, Dec 17): forgot to log it, pick the date and time it was collected
    coreA.clock = () => at('2026-12-17', 9, 40);
    r = await okOp('grocAdd', { amount: '20', who: 'Night shift', at: at('2026-12-16', 6, 15) }); assert.deepEqual(r.saved, { day: '2026-12-15', late: true }, '6:15 AM on the 16th counts for the 15th');
    assert.equal(r.today.day, '2026-12-17'); const e = coreA.one('SELECT * FROM grocery WHERE cents=2000 ORDER BY id DESC LIMIT 1'); assert.equal(e.bdate, '2026-12-15'); assert.equal(e.at, at('2026-12-16', 6, 15)); assert.equal(e.typed, at('2026-12-17', 9, 40), 'keeps when it was really typed');
    r = await okOp('grocAdd', { amount: '5', at: at('2026-12-17', 9, 35) }); assert.deepEqual(r.saved, { day: '2026-12-17', late: false }, 'a few minutes off is just "now"');
    assert.equal((await call('POST', '/op', { op: 'grocAdd', a: { amount: '5', at: at('2026-12-17', 11, 0) } })).status, 400, 'not in the future');
    assert.equal((await call('POST', '/op', { op: 'grocAdd', a: { amount: '5', at: at('2026-12-01', 9, 0) } })).status, 400, 'not more than 14 days back');
  } finally { coreA.clock = clock0; }
});

await t('cancelling inside the free window: the fee is shown first, posted to the folio, and a non-refundable rate keeps the whole stay', async () => {
  const today = (await st()).config.bdate, clock0 = coreA.clock; coreA.clock = () => Date.parse(today + 'T16:00:00Z'); try { await okOp('configSave', { config: { policies: { cancelHours: 24, cancelFeeType: 'night', noShowFeeType: 'pct', noShowFeeValue: 100 } } });
  const q = await search(today, addDays(today, 2)); const type = q.results.find(r => r.available).type, o = optOf(q, type); const r = await pubPost('/api/book', bookBody({ type, arrive: today, depart: addDays(today, 2), guest: { ...GB, email: 'fee@guest.example' } }), { ip: '9.2.0.1' }); assert.equal(r.status, 200, JSON.stringify(r.json));
  const res = resByConf(r.json.confs[0]); const mv = (await pubGet('/api/manage?token=' + r.json.token)).json; assert.equal(mv.rows[0].fee, o.nights[0].rate, 'the first night'); assert.match(mv.policies.join(' '), /cancellation inside that time is charged the first night/);
  const c = await pubPost('/api/cancel', { token: r.json.token }, { ip: '9.2.0.2' }); assert.equal(c.json.fee, o.nights[0].rate); assert.match(mailsTo('fee@guest.example').at(-1).text, /cancellation fee of/); const f = await folio(res.id); assert.ok(f.lines.some(l => l.code === 'CXL' && l.amount === o.nights[0].rate)); assert.equal(f.balance > 0, true, 'owed at the hotel, nothing was charged to a card');
  const w = await okOp('resSave', { last: 'Waive', arrive: today, depart: addDays(today, 1), type }); await okOp('cancel', { id: w.id, waiveFee: true }); assert.equal((await folio(w.id)).balance, 0, 'the manager can waive it');
  const ns = await okOp('resSave', { last: 'Nope', arrive: today, depart: addDays(today, 2), type }); const nsr = await okOp('noShow', { id: ns.id }); assert.ok(nsr.fee > 0, 'a no show is charged per the policy'); assert.ok((await folio(ns.id)).lines.some(l => l.code === 'NS'));
  await okOp('configSave', { config: { policies: { cancelFeeType: 'none', noShowFeeType: 'none' } } }); } finally { coreA.clock = clock0; } });

await t('request to book: the guest asks, the hotel accepts or declines from the Booking Requests inbox, and the guest is e-mailed', async () => {
  await sellSave({ online: { mode: 'request' } }); const A = addDays(X, 320), B = addDays(X, 322), n0 = coreA.rows('SELECT id FROM res').length;
  const r = await pubPost('/api/book', bookBody({ arrive: A, depart: B, guest: { ...GB, email: 'ask@guest.example' } }), { ip: '9.3.0.1' }); assert.equal(r.json.pending, true); assert.equal(coreA.rows('SELECT id FROM res').length, n0, 'nothing is booked yet'); assert.match(mailsTo('ask@guest.example').at(-1).text, /not confirmed until you hear from us/);
  let list = (await get('/breqs?status=pending')).rows; const mine = list.find(x => x.guest.email === 'ask@guest.example'); assert.ok(mine); assert.equal(mine.guest.email, 'ask@guest.example'); assert.equal(JSON.stringify(list).includes(r.json.token), false, 'the guest\'s private link is not shown on the desk list');
  const ok1 = await okOp('breqAccept', { id: mine.id }); assert.equal(ok1.confs.length, 1); assert.equal(resByConf(ok1.confs[0]).source, 'Website'); assert.match(mailsTo('ask@guest.example').at(-1).text, /reservation is confirmed/); assert.equal((await op('breqAccept', { id: mine.id })).status, 409, 'answered once');
  const r2 = await pubPost('/api/book', bookBody({ arrive: addDays(X, 330), depart: addDays(X, 331), guest: { ...GB, email: 'no@guest.example' } }), { ip: '9.3.0.2' }); const p2 = (await get('/breqs?status=pending')).rows.find(x => x.guest.email === 'no@guest.example'); await okOp('breqDecline', { id: p2.id, reason: 'We are closed for painting.' }); assert.match(mailsTo('no@guest.example').at(-1).text, /closed for painting/); assert.equal((await get('/breqs?status=declined')).rows.length >= 1, true);
  const A3 = addDays(X, 340); await okOp('ariBulk', { from: A3, to: A3, types: ['NK'], days: [], set: { stop: true } }); const wait = await pubPost('/api/book', bookBody({ arrive: A3, depart: addDays(A3, 1) }), { ip: '9.3.0.3' }); assert.equal(wait.status, 409, 'a stop-sold night cannot even be requested');
  const A4 = addDays(X, 350), early = await pubPost('/api/book', bookBody({ arrive: A4, depart: addDays(A4, 1), guest: { ...GB, email: 'late@guest.example' } }), { ip: '9.3.0.4' }); assert.equal(early.status, 200); await okOp('ariBulk', { from: A4, to: A4, types: ['NK'], days: [], set: { stop: true } }); const p4 = (await get('/breqs?status=pending')).rows.find(x => x.guest.email === 'late@guest.example'); assert.equal((await op('breqAccept', { id: p4.id })).status, 200, 'the desk may accept even when the web has closed the night'); await okOp('ariBulk', { from: A3, to: A3, types: ['NK'], days: [], set: { stop: false } }); await okOp('ariBulk', { from: A4, to: A4, types: ['NK'], days: [], set: { stop: false } });
  await sellSave({ online: { mode: 'instant' } }); });

await t('promo codes and travel agents on the website: the discount shows in the price, the agent\'s commission is saved on the booking', async () => {
  await sellSave({ promos: [{ code: 'WELCOME10', kind: 'pct', value: 10, name: 'Welcome' }], agents: [{ name: 'Sun Travel', pct: 12, code: 'SUNTRV' }] }); const A = addDays(X, 360), B = addDays(X, 362);
  const base = optOf(await search(A, B), 'NK'), pr = await search(A, B, '&promo=welcome10'); const o = optOf(pr, 'NK'); assert.ok(o.total < base.total); assert.equal(o.promo, 'WELCOME10'); assert.equal(pr.promoError, ''); assert.notEqual((await search(A, B, '&promo=NOPE123')).promoError, '');
  const ag = await search(A, B, '&agent=suntrv'); assert.equal(ag.agent, 'Sun Travel'); const r = await pubPost('/api/book', bookBody({ arrive: A, depart: B, promo: 'WELCOME10', agent: 'SUNTRV' }), { ip: '9.4.0.1' }); assert.equal(r.status, 200); assert.equal(r.json.total, o.total); const res = resByConf(r.json.confs[0]);
  assert.deepEqual([res.promoCode, res.commission.who, res.commission.pct], ['WELCOME10', 'Sun Travel', 12]); assert.equal(res.commission.amount, Math.round(res.commission.pct * (o.room) / 100)); const m = await okOp('resSave', { last: 'Deskagent', arrive: addDays(A, 5), depart: addDays(A, 7), type: 'NK' }); const ra = await okOp('resAgent', { id: m.id, agentId: (await st()).config.selling.agents[0].id }); assert.equal(ra.commission.pct, 12); assert.equal((await okOp('resAgent', { id: m.id, agentId: '' })).commission, null); assert.equal((await op('resAgent', { id: m.id, agentId: 'A99' })).status, 404);
  await sellSave({ promos: [], agents: [] }); assert.equal((await search(A, B, '&agent=suntrv')).agent, ''); });

await t('day use: a few hours in a room for a part of the nightly rate; no night is used up; check-in and check-out the same day', async () => {
  await sellSave({ dayUse: { enabled: true, pct: 40, from: '10:00', to: '16:00' } }); const today = (await st()).config.bdate; const q = (await pubGet('/api/search?arrive=' + today + '&dayuse=1&adults=2&rooms=1')).json; assert.equal(q.stay.dayUse, true); const o = q.results.find(r => r.available).options[0], type = q.results.find(r => r.available).type; assert.equal(o.plan, 'DAY'); assert.equal(o.nightCount, 0);
  const left0 = coreA.availOfType ? null : null; const r = await pubPost('/api/book', bookBody({ type, dayUse: true, arrive: today, depart: today, guest: { ...GB, email: 'day@guest.example' } }), { ip: '9.5.0.1' }); assert.equal(r.status, 200, JSON.stringify(r.json)); const res = resByConf(r.json.confs[0]); assert.deepEqual([res.dayUse, res.arrive, res.depart], [true, today, today]); assert.equal(res.rate, o.nights[0] ? o.room : 0);
  let pend; for (const rm of (await st()).config.rooms.filter(x => x.type === type)) { pend = await op('checkIn', { id: res.id, room: rm.no }); if (pend.status === 200) break; } assert.equal(pend.status, 200, JSON.stringify(pend.json)); assert.equal((await folio(res.id)).lines.filter(l => l.code === 'RM').length, 1, 'one room charge'); await okOp('post', { res: res.id, kind: 'payment', code: 'VI', amount: (await folio(res.id)).balance, last4: '4242' }); await okOp('checkOut', { id: res.id }); assert.equal((await get('/state')).res.find(x => x.id === res.id).status, 'out');
  await sellSave({ dayUse: { enabled: false, pct: 40, from: '10:00', to: '16:00' } }); assert.equal((await pubGet('/api/search?arrive=' + today + '&dayuse=1&adults=2&rooms=1')).status, 400, 'off means it needs a departure date like any stay'); });

await t('guest search: First/Last/Phone/E-mail boxes together (starts-with names, digits-only phone, e-mail contains, AND)', async () => {
  const oo = async (n, a) => assert.equal((await op(n, a, { cookie: ownerA })).status, 200);
  await oo('resSave', { last: 'Quillfeather', first: 'Marguerite', phone: '+1 (502) 555-4731', email: 'Marg.Q@Example.com', arrive: addDays(D, 40), depart: addDays(D, 41), type: 'NK' });
  await oo('resSave', { last: 'Quillman', first: 'Zed', phone: '502-555-9999', arrive: addDays(D, 42), depart: addDays(D, 43), type: 'NK' });
  const f = async q => (await call('GET', '/find?' + new URLSearchParams(q), null, { cookie: ownerA })).json, names = j => j.list.map(r => r.last).sort().join(',');
  assert.equal(names(await f({ last: 'quill' })), 'Quillfeather,Quillman');            // case-insensitive, starts with
  assert.equal(names(await f({ last: 'feather' })), '');                                 // not "contains" for names
  assert.equal(names(await f({ first: 'MARG' })), 'Quillfeather');
  assert.equal(names(await f({ phone: '5025554731' })), 'Quillfeather');                 // digits only, typed without the dashes
  assert.equal(names(await f({ phone: '(502) 555-4731' })), 'Quillfeather');
  assert.equal(names(await f({ phone: '4731' })), 'Quillfeather');                       // last 4 digits
  assert.equal(names(await f({ phone: '+1 502 555 9999' })), 'Quillman');
  assert.equal(names(await f({ email: 'example.COM' })), 'Quillfeather');                // contains
  assert.equal(names(await f({ last: 'quill', phone: '9999' })), 'Quillman');            // AND
  assert.equal(names(await f({ last: 'quill', first: 'zed', phone: '4731' })), '');      // one box fails, nobody matches
  assert.equal(names(await f({ last: 'quill', email: 'marg.q' })), 'Quillfeather');
  assert.equal(names(await f({ phone: '---' })), '');
  assert.equal((await f({ q: 'walk' })).list.length >= 1, true);                                 // the old form still works
});
await t('the public page goes dark when online booking is turned off', async () => {
  assert.equal((await pubGet('')).status, 200); await sellSave({ online: { enabled: false } }); assert.equal((await pubGet('')).status, 404); assert.equal((await pubGet('/api/search?arrive=' + X + '&depart=' + addDays(X, 1))).status, 404); assert.equal((await pubPost('/api/book', bookBody(), { ip: '9.6.0.1' })).status, 404); await sellSave({ online: { enabled: true } }); });

await t('KILL SWITCH: master turns Alpha off → everyone there is out and cannot sign in or reset; Beta keeps working', async () => { await ok('/master/status', { id: hotelA, status: 'off' }, { cookie: master });
  for (const c of [ownerA, gm, desk]) assert.equal((await call('GET', '/state', null, { cookie: c })).status, 401); const l = await call('POST', '/auth/login', { email: 'ann@alpha.com', password: 'annpassword1' }, { keep: true }); assert.equal(l.status, 403); assert.match(l.json.error, /turned off/);
  await ok('/auth/forgot', { email: 'ann@alpha.com' }, { cookie: '' }); assert.equal((await call('POST', '/auth/reset', { token: linkToken(site.mails.at(-1).text), password: 'sneakyback1' }, { keep: true })).status, 403);
  assert.equal((await call('GET', '/state', null, { cookie: ownerB })).status, 200); assert.equal((await call('GET', '/master/hotels', null, { cookie: master })).json.hotels.find(h => h.id === hotelA).status, 'off'); });
await t('recovery code: a hotel that is turned off refuses it (kill switch message)', async () => { const r = await recover('rc1@alpha.com', rc1, 'rckill1pass'); assert.equal(r.status, 403); assert.match(r.json.error, /turned off/); });
await t('master can open a hotel (even one that is off), the data is kept, then turn it back on', async () => { cookie = master; await ok('/master/open', { id: hotelA }); const s = await st(); assert.equal(s.me.master, true); assert.equal(s.me.role, 'owner'); assert.ok(s.res.some(r => r.id === id1)); await ok('/master/close', {}); assert.equal((await call('GET', '/state')).status, 400);
  await ok('/master/status', { id: hotelA, status: 'active' }); const l = await call('POST', '/auth/login', { email: 'ann@alpha.com', password: 'annpassword1' }, { keep: true }); assert.equal(l.status, 200); assert.equal((await call('GET', '/state', null, { cookie: l.token })).json.config.name, 'Alpha Inn'); });
await t('master: edit hotel, paid-through date, new owner link; unknown hotel refused', async () => { await ok('/master/hotelSave', { id: hotelB, name: 'Beta Lodge & Suites', paidThrough: '2026-12-31', note: 'paid by check' }); const h = (await call('GET', '/master/hotels')).json.hotels.find(x => x.id === hotelB); assert.equal(h.paidThrough, '2026-12-31'); assert.equal(h.users, 1); assert.equal(h.ownerSignedIn, true); assert.ok((await ok('/master/ownerInvite', { id: hotelB })).json.link); assert.equal((await call('POST', '/master/status', { id: 'nope', status: 'off' })).status, 404); });
await t('test hotel: no owner login, 55 rooms, the master opens it; an owner cannot make one', async () => { const r = await ok('/master/hotelSave', { test: true, name: 'Test Hotel' }); assert.equal(r.json.link, undefined); const h = (await call('GET', '/master/hotels')).json.hotels.find(x => x.id === r.json.id); assert.equal(h.test, true); assert.equal(h.users, 0); assert.equal((await call('POST', '/master/ownerInvite', { id: h.id })).status, 404); await ok('/master/open', { id: h.id }); const s = await st(); assert.equal(s.config.rooms.length, 55); assert.equal(s.config.name, 'Test Hotel'); assert.equal(s.res.length, 0); await okOp('walkIn', { last: 'Tester', depart: addDays(s.config.bdate, 1), type: 'NK', room: '102' }); await ok('/master/close', {}); assert.equal((await call('POST', '/master/hotelSave', { test: true, name: 'X' }, { cookie: ownerB })).status, 403); });
await t('delete a hotel: only the master, only with its name typed exactly; it moves to Deleted hotels, disappears from the list and nobody can open it', async () => {
  cookie = master; const r = await ok('/master/hotelSave', { test: true, name: 'Throwaway Inn' }), id = r.json.id;
  assert.equal((await call('POST', '/master/hotelDelete', { id, confirm: 'throwaway' })).status, 400, 'the name must match exactly');
  assert.equal((await call('POST', '/master/hotelDelete', { id, confirm: 'Throwaway Inn' }, { cookie: ownerB })).status, 403, 'an owner cannot');
  const d = await ok('/master/hotelDelete', { id, confirm: 'Throwaway Inn' }); assert.equal(d.json.name, 'Throwaway Inn');
  assert.ok(!(await call('GET', '/master/hotels')).json.hotels.some(h => h.id === id)); assert.equal((await call('POST', '/master/open', { id })).status, 409, 'it is in Deleted hotels now (Dec 20): nobody can open it until it is restored');
  assert.ok((await call('GET', '/master/hotels')).json.hotels.some(h => h.id === hotelB), 'other hotels stay'); assert.equal((await call('GET', '/state', null, { cookie: ownerB })).status, 200);
});
await t('too many wrong passwords locks the login for a while', async () => { for (let i = 0; i < 8; i++) await call('POST', '/auth/login', { email: 'gm@alpha.com', password: 'bad' }, { keep: true }); assert.equal((await call('POST', '/auth/login', { email: 'gm@alpha.com', password: 'gmpassword1' }, { keep: true })).status, 429); });
await t('sign out ends the session; no password or mail password is stored in plain text', async () => { const old = cookie; await ok('/auth/logout', {}); assert.equal((await call('GET', '/auth/whoami', null, { cookie: old })).status, 401); const dump = JSON.stringify(site.dirDb.prepare('SELECT * FROM d_users').all()) + JSON.stringify(site.dirDb.prepare('SELECT * FROM d_sessions').all()) + JSON.stringify(site.dirDb.prepare('SELECT * FROM d_tokens').all()); assert.equal(/masterpass1|annpassword1|gmpassword1/.test(dump), false); assert.equal(dump.includes(old.slice(5)), false); });
// ---- one owner, several hotels, per-person hotel access ----
{
  let mst, olga, carl, hA, hB, hC, hX;
  const C = c => ({ cookie: c });
  const login = async (email, password) => (await ok('/auth/login', { email, password }, { keep: true })).token;
  const newPw = async (link, password) => (await ok('/auth/reset', { token: linkToken(link), password }, { keep: true })).token;
  const mk = async (who, email, name, role, extra = {}) => { const r = await ok('/account/userSave', { email, name, role, ...extra }, C(who)); return newPw(r.json.link, 'pw-' + email.split('@')[0] + '1234'); };
  const hotelName = async c => (await call('GET', '/state', null, C(c))).json.config.name;
  const users = async c => (await call('GET', '/account/users', null, C(c))).json;
  const sw = (c, id) => call('POST', '/auth/switch', { hotel: id }, C(c));
  const hotelsOf = async c => (await call('GET', '/auth/whoami', null, C(c))).json.user.hotels;
  await t('master adds a second and third hotel for an EXISTING owner (no new login, no invite); a new owner still works', async () => {
    mst = await login('me@seller.com', 'masterpass2');
    let r = await ok('/master/hotelSave', { name: 'Omega One', ownerName: 'Olga Owner', ownerEmail: 'olga@own.com' }, C(mst)); hA = r.json.id; olga = await newPw(r.json.link, 'olgapassword1');
    const m0 = site.mails.length;
    assert.equal((await call('POST', '/master/hotelSave', { name: 'Omega Dup', ownerEmail: 'olga@own.com' }, C(mst))).status, 409);
    assert.equal((await call('POST', '/master/hotelSave', { name: 'X', ownerEmail: 'nobody@own.com', existingOwner: true }, C(mst))).status, 400);
    r = await ok('/master/hotelSave', { name: 'Omega Two', ownerEmail: 'OLGA@own.com', existingOwner: true }, C(mst)); hB = r.json.id; assert.equal(r.json.link, undefined); assert.equal(r.json.existingOwner, 'Olga Owner');
    r = await ok('/master/hotelSave', { name: 'Omega Three', ownerEmail: 'olga@own.com', existingOwner: true }, C(mst)); hC = r.json.id; assert.equal(site.mails.length, m0);
    const L = (await call('GET', '/master/hotels', null, C(mst))).json; for (const id of [hA, hB, hC]) assert.equal(L.hotels.find(h => h.id === id).ownerHotels, 3);
    assert.equal(L.owners.find(o => o.email === 'olga@own.com').hotels, 3); assert.equal(site.dirDb.prepare("SELECT COUNT(*) n FROM d_users WHERE email='olga@own.com'").get().n, 1);
    await ok('/master/open', { id: hA }, C(mst)); await ok('/account/userSave', { email: 'mgr0@own.com', name: 'M0', role: 'manager' }, C(mst)); await ok('/master/close', {}, C(mst));
    assert.equal((await call('POST', '/master/hotelSave', { name: 'Y', ownerEmail: 'mgr0@own.com', existingOwner: true }, C(mst))).status, 400);   // a manager is not an owner login
  });
  await t('the owner sees all three hotels by name and can switch; each switch shows that hotel\'s own data', async () => {
    const w = (await call('GET', '/auth/whoami', null, C(olga))).json; assert.deepEqual(w.user.hotels.map(h => h.name), ['Omega One', 'Omega Two', 'Omega Three']); assert.equal(w.user.hotels.filter(h => h.current).length, 1);
    assert.equal(await hotelName(olga), 'Omega One'); assert.equal((await sw(olga, hB)).status, 200); assert.equal(await hotelName(olga), 'Omega Two'); assert.equal((await sw(olga, hC)).status, 200); assert.equal(await hotelName(olga), 'Omega Three');
    assert.equal((await call('GET', '/state', null, C(olga))).json.me.role, 'owner'); assert.equal((await sw(olga, hA)).status, 200); assert.equal(await hotelName(olga), 'Omega One');
  });
  let mA, mB, mC, dA, dB, dC, kA, kB, kC;
  await t('one owner, three hotels: a manager per hotel with all three hotels, employees only their own; a new login gets NO extra hotels by default', async () => {
    mA = await mk(olga, 'mgr.a@own.com', 'Mia A', 'manager', { access: [hB, hC] });
    dA = await mk(olga, 'desk.a@own.com', 'Dan A', 'desk'); kA = await mk(olga, 'hk.a@own.com', 'Hal A', 'hk');
    await sw(olga, hB); mB = await mk(olga, 'mgr.b@own.com', 'Mo B', 'manager', { access: [hA, hC] }); dB = await mk(olga, 'desk.b@own.com', 'Dee B', 'desk'); kB = await mk(olga, 'hk.b@own.com', 'Hugh B', 'hk');
    await sw(olga, hC); mC = await mk(olga, 'mgr.c@own.com', 'Moe C', 'manager', { access: [hA, hB] }); dC = await mk(olga, 'desk.c@own.com', 'Dot C', 'desk', { access: [] }); kC = await mk(olga, 'hk.c@own.com', 'Hope C', 'hk');
    await sw(olga, hA);
    for (const c of [dA, kA, dB, kB, dC, kC]) assert.deepEqual(await hotelsOf(c), []);   // no "Switch hotel" choices
    for (const c of [mA, mB, mC]) assert.equal((await hotelsOf(c)).length, 3);
    for (const [c, bad] of [[dA, hB], [dA, hC], [kA, hB], [dB, hA], [dB, hC], [kB, hC], [dC, hA], [kC, hB]]) assert.equal((await sw(c, bad)).status, 403);
    { const u = await users(olga); assert.deepEqual(u.users.filter(x => !x.homeHotel).map(x => x.email).sort(), ['desk.a@own.com', 'hk.a@own.com', 'mgr.a@own.com', 'mgr0@own.com', 'olga@own.com']); assert.deepEqual(u.users.filter(x => x.homeHotel).map(x => x.email).sort(), ['mgr.b@own.com', 'mgr.c@own.com']); assert.ok(u.users.every(x => !x.homeHotel || /^Omega (Two|Three)$/.test(x.homeHotel.name))); }
    await sw(olga, hB); { const u = await users(olga); assert.deepEqual(u.users.map(x => x.email).sort(), ['desk.b@own.com', 'hk.b@own.com', 'mgr.a@own.com', 'mgr.b@own.com', 'mgr.c@own.com']); assert.equal(u.users.find(x => x.email === 'mgr.a@own.com').homeHotel.name, 'Omega One'); assert.deepEqual(u.hotels.map(h => h.name), ['Omega One', 'Omega Three', 'Omega Two']); assert.equal(u.hotels.find(h => h.current).name, 'Omega Two'); } await sw(olga, hA);
  });
  await t('a manager with all three hotels works in each one, but cannot change anybody\'s hotel access', async () => {
    assert.equal(await hotelName(mA), 'Omega One'); assert.equal((await sw(mA, hB)).status, 200); assert.equal(await hotelName(mA), 'Omega Two'); assert.equal((await call('GET', '/state', null, C(mA))).json.me.role, 'manager'); assert.equal((await sw(mA, hC)).status, 200); assert.equal(await hotelName(mA), 'Omega Three');
    assert.equal((await sw(mA, hB)).status, 200);
    const mu = await users(mA); assert.equal(mu.canAccess, false); assert.deepEqual(mu.hotels, []); assert.deepEqual(mu.users.map(x => x.email).sort(), ['desk.b@own.com', 'hk.b@own.com', 'mgr.b@own.com', 'mgr.c@own.com']);   // a manager also sees shared people (read-only)
    assert.equal((await call('POST', '/account/userSave', { email: 'desk.b@own.com', name: 'Dee B', role: 'desk', access: [hA] }, C(mA))).status, 403);
    assert.equal((await call('POST', '/account/userSave', { email: 'new.b@own.com', name: 'New', role: 'desk', access: [hA] }, C(mA))).status, 403);
    assert.equal((await call('POST', '/account/accessRemove', { email: 'mgr.c@own.com' }, C(mA))).status, 403);
    assert.equal((await call('POST', '/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk' }, C(mA))).status, 409);
    await ok('/account/userSave', { email: 'edit.b@own.com', name: 'Eddie', role: 'desk' }, C(mA)); assert.deepEqual((await call('GET', '/auth/whoami', null, C(mA))).json.user.hotels.length, 3);
    assert.equal(await hotelName(dA), 'Omega One');
  });
  await t('owner gives a front desk login of hotel A access to hotel B; it can switch; removing it takes effect at once', async () => {
    assert.equal((await call('POST', '/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk', access: [hB] }, C(olga))).status, 200);
    assert.equal((await sw(dA, hB)).status, 200); assert.equal(await hotelName(dA), 'Omega Two'); assert.equal((await call('GET', '/state', null, C(dA))).json.me.role, 'desk');
    assert.deepEqual((await hotelsOf(dA)).map(h => h.name), ['Omega One', 'Omega Two']);
    await sw(olga, hB); assert.equal((await users(olga)).users.find(u => u.email === 'desk.a@own.com').homeHotel.name, 'Omega One');
    assert.equal((await call('POST', '/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk' }, C(olga))).status, 200);   // sharing again just sets the role for this hotel
    assert.equal((await call('POST', '/account/accessRemove', { email: 'hk.a@own.com' }, C(olga))).status, 404);
    await ok('/account/accessRemove', { email: 'desk.a@own.com' }, C(olga)); assert.equal(await hotelName(dA), 'Omega One'); assert.equal((await sw(dA, hB)).status, 403);
    assert.equal((await users(olga)).users.some(u => u.email === 'desk.a@own.com'), false); await sw(olga, hA);
    await ok('/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk', access: [hB, hC] }, C(olga)); await sw(dA, hC); assert.equal(await hotelName(dA), 'Omega Three');
    await ok('/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk', access: [hB] }, C(olga)); assert.equal(await hotelName(dA), 'Omega One');
    assert.equal((await sw(dA, hC)).status, 403); assert.equal((await sw(dA, hB)).status, 200); await ok('/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk', access: [] }, C(olga)); assert.equal(await hotelName(dA), 'Omega One'); assert.equal((await sw(dA, hB)).status, 403);
  });
  await t('adding by e-mail someone who already has a login at another hotel of the SAME owner adds access instead of an error; a manager cannot', async () => {
    await sw(olga, hB); const m0 = site.mails.length;
    const r = await ok('/account/userSave', { email: 'Desk.A@own.com', name: 'Ignored', role: 'manager' }, C(olga)); assert.equal(r.json.shared, true); assert.equal(r.json.message, 'Dan A can now open this hotel as Manager.'); assert.equal(site.mails.length, m0);
    assert.equal((await sw(dA, hB)).status, 200); assert.equal((await call('GET', '/state', null, C(dA))).json.me.role, 'manager');   // the role given for THIS hotel
    assert.equal((await call('POST', '/account/userSave', { email: 'hk.a@own.com', name: 'Hal A', role: 'hk' }, C(mB))).status, 409);
    assert.equal((await call('POST', '/account/userSave', { email: 'mgr0@own.com', name: 'x', role: 'manager' }, C(olga))).status, 200);   // sanity: a new e-mail is simply made
    await sw(olga, hA);
  });
  await t('an owner of a different hotel cannot see or grant the other owner\'s hotels or people; different-owner e-mails still 409; master grants are kept', async () => {
    let r = await ok('/master/hotelSave', { name: 'Other Owner Inn', ownerName: 'Carl', ownerEmail: 'carl@other.com' }, C(mst)); hX = r.json.id; carl = await newPw(r.json.link, 'carlpassword1');
    assert.equal(await hotelName(carl), 'Other Owner Inn'); const cu = await users(carl); assert.deepEqual(cu.users.map(u => u.email), ['carl@other.com']); assert.deepEqual(cu.hotels.map(h => h.name), ['Other Owner Inn']);
    assert.equal((await call('POST', '/account/userSave', { email: 'c.desk@other.com', name: 'CD', role: 'desk', access: [hA] }, C(carl))).status, 403);
    assert.equal((await call('POST', '/account/userSave', { email: 'c.desk@other.com', name: 'CD', role: 'desk', access: [hB, hC] }, C(carl))).status, 403);
    assert.equal((await call('POST', '/account/userSave', { email: 'c.desk@other.com', name: 'CD', role: 'desk', access: ['nope'] }, C(carl))).status, 404);
    const cd = await mk(carl, 'c.desk@other.com', 'CD', 'desk'); assert.equal((await sw(cd, hA)).status, 403);
    for (const e of ['desk.a@own.com', 'mgr.b@own.com', 'olga@own.com']) { assert.equal((await call('POST', '/account/userSave', { email: e, name: 'x', role: 'desk' }, C(carl))).status, 200); assert.equal((await call('POST', '/account/accessRemove', { email: e }, C(carl))).status, 200); }   // an owner may now share with anyone who has a login
    assert.equal((await call('POST', '/account/userSave', { email: 'cd2@other.com', name: 'x', role: 'desk' }, C(carl))).status, 200);
    assert.equal((await call('POST', '/account/accessRemove', { email: 'mgr.b@own.com' }, C(carl))).status, 404);
    assert.equal((await call('POST', '/account/userSave', { email: 'c.desk@other.com', name: 'x', role: 'desk' }, C(mB))).status, 409);   // a manager still cannot share
    assert.equal((await call('POST', '/account/userSave', { email: 'new.a@own.com', name: 'x', role: 'desk', access: [hX] }, C(olga))).status, 403);
    await ok('/master/open', { id: hA }, C(mst)); await ok('/account/userSave', { email: 'hk.a@own.com', name: 'Hal A', role: 'hk', access: [hX] }, C(mst)); await ok('/master/close', {}, C(mst));
    assert.deepEqual((await users(olga)).users.find(u => u.email === 'hk.a@own.com').access, []);
    await ok('/account/userSave', { email: 'hk.a@own.com', name: 'Hal A', role: 'hk', access: [hB] }, C(olga)); assert.equal((await sw(kA, hX)).status, 200); assert.equal((await sw(kA, hB)).status, 200);
    await ok('/account/userSave', { email: 'hk.a@own.com', name: 'Hal A', role: 'hk', access: [] }, C(olga)); assert.equal((await sw(kA, hX)).status, 200); assert.equal((await sw(kA, hB)).status, 403);
    await ok('/master/open', { id: hA }, C(mst)); await ok('/account/userSave', { email: 'hk.a@own.com', name: 'Hal A', role: 'hk', access: [], accessAll: true }, C(mst)); await ok('/master/close', {}, C(mst)); assert.equal((await sw(kA, hX)).status, 403);
  });
  await t('sharing a hotel with a person from ANOTHER owner: a per-hotel role, desk powers only there, change role, remove, privacy, refusals', async () => {
    await sw(olga, hA); await sw(mA, hA);
    const cdx = await mk(carl, 'carl.desk@other.com', 'Carl Desk', 'desk'), cmx = await mk(carl, 'carl.mgr@other.com', 'Carl Mgr', 'manager');
    const share = (who, email, role, extra = {}) => call('POST', '/account/userSave', { email, name: 'x', role, share: true, ...extra }, C(who));
    assert.equal((await call('POST', '/account/userSave', { email: 'carl.desk@other.com', name: 'x', role: 'desk', share: true }, C(mA))).status, 403);   // a manager cannot share
    assert.equal((await call('POST', '/account/accessRole', { email: 'carl.desk@other.com', role: 'manager' }, C(mA))).status, 403);
    const m0 = site.mails.length, r = await ok('/account/userSave', { email: 'Carl.Desk@other.com', name: 'x', role: 'desk', share: true }, C(olga));
    assert.equal(r.json.shared, true); assert.equal(r.json.message, 'Carl Desk can now open this hotel as Front desk.'); assert.equal(site.mails.length, m0);
    assert.equal(await hotelName(cdx), 'Other Owner Inn'); assert.deepEqual((await hotelsOf(cdx)).map(h => h.name), ['Other Owner Inn', 'Omega One']);
    assert.equal((await sw(cdx, hA)).status, 200); assert.equal(await hotelName(cdx), 'Omega One'); assert.equal((await call('GET', '/state', null, C(cdx))).json.me.role, 'desk');
    // a manager at home who is only "desk" here has no manager powers here, and keeps them at home
    assert.equal((await share(olga, 'carl.mgr@other.com', 'desk')).status, 200); assert.equal((await sw(cmx, hA)).status, 200);
    assert.equal((await call('GET', '/state', null, C(cmx))).json.me.role, 'desk'); assert.equal((await call('GET', '/account/users', null, C(cmx))).status, 403);
    assert.equal((await call('POST', '/account/userSave', { email: 'sneak@other.com', name: 's', role: 'desk' }, C(cmx))).status, 403);
    assert.equal((await sw(cmx, hX)).status, 200); assert.equal((await call('GET', '/state', null, C(cmx))).json.me.role, 'manager'); assert.equal((await call('GET', '/account/users', null, C(cmx))).status, 200);
    // the owner's list: name, e-mail, role HERE, home hotel name only
    { const u = (await users(olga)).users.find(x => x.email === 'carl.desk@other.com'); assert.equal(u.role, 'desk'); assert.equal(u.homeHotel.name, 'Other Owner Inn'); assert.deepEqual(Object.keys(u.homeHotel), ['name']); assert.deepEqual(u.access, []); assert.equal(u.hasPassword, undefined); assert.equal(u.lastLogin, undefined); assert.equal(JSON.stringify(u).includes(hX), false); }
    { const u = (await users(mA)).users.find(x => x.email === 'carl.desk@other.com'); assert.equal(u.role, 'desk'); }   // a manager sees the shared person too (read only)
    // the owner of A can neither change nor turn off the shared person's own login
    assert.equal((await call('POST', '/account/userPassword', { email: 'carl.desk@other.com', password: 'hijack-pass1' }, C(olga))).status, 404);
    assert.equal((await call('POST', '/account/userEmail', { email: 'carl.desk@other.com', newEmail: 'x@y.com' }, C(olga))).status, 404);
    assert.equal((await call('POST', '/account/userInvite', { email: 'carl.desk@other.com' }, C(olga))).status, 404);
    await call('POST', '/account/userSave', { email: 'carl.desk@other.com', name: 'Hijack', role: 'manager', disabled: true }, C(olga));   // goes through the share path: only the role HERE can change
    assert.equal(site.dirDb.prepare("SELECT data FROM d_users WHERE email='carl.desk@other.com'").get().data.includes('Hijack'), false); assert.equal(site.dirDb.prepare("SELECT data FROM d_users WHERE email='carl.desk@other.com'").get().data.includes('"disabled":true'), false);
    assert.equal((await share(olga, 'carl.desk@other.com', 'desk')).status, 200);
    // change the role: manager powers in A, still desk at home; an open session in A is moved out so it comes back with the new role
    await sw(cdx, hA); assert.equal((await call('POST', '/account/accessRole', { email: 'carl.desk@other.com', role: 'owner' }, C(olga))).status, 403);
    await ok('/account/accessRole', { email: 'carl.desk@other.com', role: 'manager' }, C(olga)); assert.equal(await hotelName(cdx), 'Other Owner Inn');
    await sw(cdx, hA); assert.equal((await call('GET', '/state', null, C(cdx))).json.me.role, 'manager'); assert.equal((await call('GET', '/account/users', null, C(cdx))).status, 200);
    assert.equal((await call('POST', '/account/accessRemove', { email: 'carl.desk@other.com' }, C(cdx))).status, 403);   // a shared manager cannot unshare
    assert.equal((await users(olga)).users.find(x => x.email === 'carl.desk@other.com').role, 'manager');
    await sw(cdx, hX); assert.equal((await call('GET', '/state', null, C(cdx))).json.me.role, 'desk');
    // refusals
    assert.equal((await share(olga, 'me@seller.com', 'desk')).status, 403);   // the master account
    assert.equal((await share(olga, 'desk.a@own.com', 'desk')).status, 400);   // their home is this hotel
    assert.equal((await share(olga, 'olga@own.com', 'desk')).status, 400);   // yourself
    assert.equal((await share(olga, 'carl.desk@other.com', 'owner')).status, 403);
    assert.equal((await share(olga, 'carl@other.com', 'hk', { name: 'x' })).status, 200); await ok('/account/accessRemove', { email: 'carl@other.com' }, C(olga));
    // a brand-new e-mail still makes a login at this hotel with a link
    { const r2 = await ok('/account/userSave', { email: 'brand.new@own.com', name: 'Brand New', role: 'night', share: true }, C(olga)); assert.ok(r2.json.link); assert.equal(r2.json.shared, undefined); const bn = await newPw(r2.json.link, 'brandnewpass1'); assert.equal((await call('GET', '/state', null, C(bn))).json.me.role, 'night'); }
    // remove: switching fails, an open session in A is moved out, the role entry is gone
    await sw(cdx, hA); await ok('/account/accessRemove', { email: 'carl.desk@other.com' }, C(olga)); assert.equal(await hotelName(cdx), 'Other Owner Inn'); assert.equal((await sw(cdx, hA)).status, 403);
    assert.equal(site.dirDb.prepare("SELECT data FROM d_users WHERE email='carl.desk@other.com'").get().data.includes(hA), false);
    assert.equal((await users(olga)).users.some(x => x.email === 'carl.desk@other.com'), false);
    // the same-owner tick boxes still work: no role entry means the home role; unticking removes any role entry
    assert.equal((await sw(cmx, hX)).status, 200); await ok('/account/accessRemove', { email: 'carl.mgr@other.com' }, C(olga));
    await ok('/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk', access: [hB] }, C(olga)); await sw(olga, hB); await ok('/account/accessRole', { email: 'desk.a@own.com', role: 'manager' }, C(olga)); await sw(dA, hB); assert.equal((await call('GET', '/state', null, C(dA))).json.me.role, 'manager');
    await sw(olga, hA); await ok('/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk', access: [] }, C(olga)); assert.equal(site.dirDb.prepare("SELECT data FROM d_users WHERE email='desk.a@own.com'").get().data.includes('"roles":{"'), false);
    await ok('/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk', access: [hB] }, C(olga)); await sw(dA, hB); assert.equal((await call('GET', '/state', null, C(dA))).json.me.role, 'desk');   // re-ticked: home role again
    await ok('/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk', access: [] }, C(olga));
  });
  await t('nobody can be given access to a turned-off hotel; switching to it fails', async () => {
    await ok('/master/status', { id: hC, status: 'off' }, C(mst));
    assert.equal((await call('POST', '/account/userSave', { email: 'desk.a@own.com', name: 'Dan A', role: 'desk', access: [hC] }, C(olga))).status, 400);
    assert.equal((await sw(mA, hC)).status, 403); assert.equal((await users(olga)).hotels.find(h => h.id === hC).active, false);
    assert.deepEqual((await hotelsOf(mA)).map(h => h.name), ['Omega One', 'Omega Two']);
    await ok('/master/status', { id: hC, status: 'active' }, C(mst));
  });
}
{ const RT = await import('./rules.test.mjs'); n += RT.count; }   // the settings and rules tests (their own website stand-in and hotel)
{ const RT2 = await import('./reports.test.mjs'); n += RT2.count; }   // the reports tests (their own website stand-in and hotel)
{ const WT = await import('./weekly.test.mjs'); n += WT.count; }   // the weekly price tests (their own website stand-in and hotel)
{ const XT = await import('./extra.test.mjs'); n += XT.count; }   // pre-check-in, backup and restore, import from another system (their own website stand-in and hotels)
{ const WX = await import('./weather.test.mjs'); n += WX.count; }   // the Home weather (stand-in services, no network)
{ const DT = await import('./dnr.test.mjs'); n += DT.count; }   // the shared Do Not Rent list: owner groups, move of old entries, warnings across hotels, who may remove (their own website stand-in and hotels)
{ const RS = await import('./roomsetup.test.mjs'); n += RS.count; }   // setting up rooms and room types: numbers and codes typed over
{ const SL = await import('./roomsell.test.mjs'); n += SL.count; }   // who may rent a room: OTA only, Walk-in only, Both
{ const OT = await import('./otarooms.test.mjs'); n += OT.count; }   // the OTA page: counts for everything online, the desk's question, OTA price, stop for tonight, Channex

{ const OC = await import('./otachat.test.mjs'); n += OC.count; }   // said to Ask Hotel Desk: who may rent a room, online prices, stop/start, undo, roles, private hotel, the AI (stand-in)
{ const CB = await import('./chatboth.test.mjs'); n += CB.count; }   // desk work and online selling in one sentence, and an "OTA only" room
{ const CN = await import('./chatnames.test.mjs'); n += CN.count; }   // orders that name the guest, and plain price / repair / towel sentences
{ const SU = await import('./setupchat.test.mjs'); n += SU.count; }   // "Set up my hotel by chat": sentences, the card, undo, roles, private hotel, the AI
{ const AT = await import('./aicheckin.test.mjs'); n += AT.count; }   // AI Check-in: ID photo + sentence -> card, Check in now / Save for the desk, ID photo storage, who may look, backup, clean-up (stand-in AI PC)
{ const AS = await import('./assist.test.mjs'); n += AS.count; }   // Ask Hotel Desk: question -> one read-only lookup, roles, no card data, AI PC off (stand-in AI PC)
{ const CT = await import('./card.test.mjs'); n += CT.count; }   // card terminal (PAX A35): pairing, sale/void/refund, unknown, one at a time, no card data (fake Card Helper on the real POSLink driver + pretend terminal)
{ const KT = await import('./kiosk.test.mjs'); n += KT.count; }   // tablet check-in kiosk: find rules + rate limit, staff approval before check-in, signature / ID stored, payment amount from the server, the kiosk token reaches nothing else
{ const LT = await import('./ailearn.test.mjs'); n += LT.count; }   // AI learning loops: what staff asked (masked, thumbs), the new lookups, what the AI misread on IDs (counts only), yellow "check this" boxes
{ const AT = await import('./autoaudit.test.mjs'); n += AT.count; }   // the automatic night audit (on by default), its safety guard, the saved paperwork and Night Audit History
{ const NT = await import('./notify.test.mjs'); n += NT.count; }   // the notification bell and the Activity log book
{ const CU = await import('./catchup.test.mjs'); n += CU.count; }   // a hotel whose night audit was never run: move the business date to today, stays to the real check-in date, post missed nights
{ const PT = await import('./pricing.test.mjs'); n += PT.count; }   // the short-stay price (4-night price) and the card price
{ const CXT = await import('./channex.test.mjs'); n += CXT.count; }   // Channex (booking sites): per-hotel master switch, content sync, ARI deltas + 10/min limit, webhook + feed, bookings in, guest messages, recovery (fake Channex, no network)
{ const DLT = await import('./delete.test.mjs'); n += DLT.count; }   // DELETE on the Payments screen: a stay, its charges and its money go for good (its own hotel)
{ const BNT = await import('./bin.test.mjs'); n += BNT.count; }   // Deleted hotels bin: Delete only moves a hotel there for 180 days, blocked + hidden, Restore, Erase now (Master key + name), automatic erase at 181 days not 179
{ const ALT = await import('./alerts.test.mjs'); n += ALT.count; }   // phone notifications: events per role and setting, not-checked-in, 7 AM summary, no storms, tokens, no guest details
{ const HKT = await import('./hk.test.mjs'); n += HKT.count; }   // housekeeping screen (four words, damage photos, no money) + the offline waiting-list rules
{ const OUI = await import('./offline-ui.test.mjs'); n += OUI.count; }   // the offline bar and waiting list in a pretend browser (jsdom)
{ const WNT = await import('./whatsnew.test.mjs'); n += WNT.count; }   // the "What's new" box once per update, the bell entry and dot, no box on the kiosk (pretend browser)
{ const OVT = await import('./overview.test.mjs'); n += OVT.count; }   // Owner view across hotels + widget numbers: same figures as the reports, only hotels the login may open, housekeeping refused
{ const VT = await import('./voice.test.mjs'); n += VT.count; }   // voice to text on the AI PC: status flag, hint words, 3-minute limit, rate limit, off / old AI PC, nothing logged
{ const SAT = await import('./supportalert.test.mjs'); n += SAT.count; }   // the master is told when a private hotel lets support in
{ const PV = await import('./private.test.mjs'); n += PV.count; }   // private hotels: the seller cannot open or see them without the owner's OK; "add your own hotel" (its own website stand-in and hotels)
{ const OM = await import('./ownmail.test.mjs'); n += OM.count; }   // a hotel that is not private can send from its own e-mail account (Dec 29 2026)
{ const HL = await import('./help.test.mjs'); n += HL.count; }   // Help: the written how-to guide for every hotel and login, help from a picture (stand-in AI)
{ const SH = await import('./setuphelp.test.mjs'); n += SH.count; }   // setup help until a private hotel goes live: the master's set-up chat for a hotel he cannot open, and everything else refused
{ const SGT = await import('./setupguide.test.mjs'); n += SGT.count; }   // the set-up guide from 0 to 100%: one calculation for every kind of new hotel, marks, who may save, private hotels, the time-zone change rules, old hotels get no card
{ const CM = await import('./chatmore.test.mjs'); n += CM.count; }   // "do everything in the chat": sentences -> exact cards, things that must do nothing, talks, roles, private hotel, stand-in AI, Confirm changes the hotel
{ const WS = await import('./website.test.mjs'); n += WS.count; }   // the Hotel website tab: the link and button, who may change what, only the website changes
{ const SA = await import('./setupai.test.mjs'); n += SA.count; }   // set-up AI helpers: a photo of a price list or a tax notice, the hotel's website, help with an import (stand-in AI PC and website)
console.log('\nALL ' + n + ' PASSED');
