// Hotel Desk: tests for the shared Do Not Rent list (Dec 2026): one list for all hotels of one owner (cloud/src/hotel-dnr.js, hotel-dir.js d_dnr).
// Runs by itself:  node --no-warnings hotel/test/dnr.test.mjs "$PWD"      and also at the end of api.test.mjs.
import assert from 'node:assert/strict'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
const call = async (method, p, body, c) => { const [pp, qs] = p.split('?'); return site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: c || '', owner: pp === '/master/setup' }); };
const ck = r => { const m = /hd_s=([a-f0-9]+)/.exec(r.cookie || ''); return m ? m[0] : ''; };
const op = (c, name, a) => call('POST', '/op', { op: name, a }, c);
const okOp = async (c, name, a) => { const r = await op(c, name, a); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json)); return r.json; };
const ok = async (c, p, body) => { const r = await call('POST', p, body, c); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const st = async c => { const r = await call('GET', '/state', null, c); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json; };
const tok = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
const login = async (email, pw) => ck(await call('POST', '/auth/login', { email, password: pw }));
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let mst, ann, bob, hA, hA2, hB, hP, mgrA, mgrA2, deskA, hkA, bobMgr, D;
const dirRows = () => site.dirDb.prepare('SELECT id, owner, src, gone, data FROM d_dnr ORDER BY id').all();
const localDnr = id => site.coreOf(id).rows('SELECT id, data FROM dnr ORDER BY id');
const mk = async (owner, email, name, role, access) => { const r = await ok(owner, '/account/userSave', { email, name, role, ...(access ? { access } : {}) }); return ck(await call('POST', '/auth/reset', { token: tok(r.json.link), password: 'password-' + name.replace(/\W/g, '') + '1' })); };
const expire = id => { const g = site.coreOf(id).dnrGroup; if (g) g.at = 0; };   // pretend the 60-second copy is old

await t('setup: Ann owns Alpha Inn and Alpha Two, Bob owns Beta Lodge, one practice hotel has no owner; old per-hotel entries exist before the first visit', async () => {
  await ok('', '/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }); mst = await login('me@seller.com', 'masterpass1'); await ok(mst, '/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' });
  let r = await ok(mst, '/master/hotelSave', { name: 'Alpha Inn', ownerName: 'Ann Owner', ownerEmail: 'ann@alpha.com', template: 'ky55' }); hA = r.json.id; ann = ck(await call('POST', '/auth/reset', { token: tok(r.json.link), password: 'annpassword1' }));
  r = await ok(mst, '/master/hotelSave', { name: 'Alpha Two', ownerEmail: 'ann@alpha.com', existingOwner: true, template: 'ky55' }); hA2 = r.json.id;
  r = await ok(mst, '/master/hotelSave', { name: 'Beta Lodge', ownerName: 'Bob Owner', ownerEmail: 'bob@beta.com', template: 'ky55' }); hB = r.json.id; bob = ck(await call('POST', '/auth/reset', { token: tok(r.json.link), password: 'bobpassword1' }));
  r = await ok(mst, '/master/hotelSave', { name: 'Practice Hotel', test: true, template: 'ky55' }); hP = r.json.id;
  const old = (id, e) => site.coreOf(id).sql.exec('INSERT INTO dnr(data) VALUES(?)', JSON.stringify(e));   // what the hotels already had in their own lists
  old(hA, { last: 'Oldban', first: 'Al', guestId: 'OLD-111', phone: '555-0111', reason: 'Never paid', by: 'Ann Owner', at: Date.UTC(2026, 10, 3, 15), bdate: '2026-11-03' });
  old(hA, { last: 'Second', first: 'Sam', reason: 'Broke the TV', by: 'Dee Desk', at: Date.UTC(2026, 10, 9, 15), bdate: '2026-11-09' });
  old(hA2, { last: 'Twoban', first: 'Tia', reason: 'Smoked in room', by: 'Ann Owner', at: Date.UTC(2026, 10, 12, 15), bdate: '2026-11-12' });
  old(hB, { last: 'Bobsban', first: 'Bo', reason: 'Fighting', by: 'Bob Owner', at: Date.UTC(2026, 10, 5, 15), bdate: '2026-11-05' });
  mgrA = await mk(ann, 'mgr@alpha.com', 'Gina Alpha', 'manager'); deskA = await mk(ann, 'desk@alpha.com', 'Dee Desk', 'desk'); hkA = await mk(ann, 'maid@alpha.com', 'May Maid', 'hk');
  await ok(ann, '/auth/switch', { hotel: hA2 }); mgrA2 = await mk(ann, 'mgr@alphatwo.com', 'Mo Two', 'manager'); await ok(ann, '/auth/switch', { hotel: hA });
  bobMgr = await mk(bob, 'mgr@beta.com', 'Bea Beta', 'manager'); D = (await st(ann)).config.bdate;
});
await t('migration: each hotel\'s old entries are copied into the owner\'s shared list once, keeping who and when and which hotel; the old table stays', async () => {
  const s = await st(ann); assert.equal(s.dnrGroup.shared, true); assert.deepEqual(s.dnrGroup.hotels.map(h => h.name).sort(), ['Alpha Inn', 'Alpha Two']);
  assert.equal(s.dnr.length, 2, 'Alpha has 2; Alpha Two\'s entry comes over the first time that hotel is opened (or its 15-minute timer runs)'); assert.equal(localDnr(hA).length, 2);   // old table untouched
  await ok(ann, '/auth/switch', { hotel: hA2 }); const s2 = await st(ann); assert.equal(s2.dnr.length, 3); await ok(ann, '/auth/switch', { hotel: hA });
  const e = s2.dnr.find(x => x.last === 'Oldban'); assert.deepEqual([e.hotelName, e.hotelId, e.by, e.at, e.bdate, e.category, e.guestId], ['Alpha Inn', hA, 'Ann Owner', Date.UTC(2026, 10, 3, 15), '2026-11-03', 'Other', 'OLD-111']);
  assert.equal(s2.dnr.find(x => x.last === 'Twoban').hotelName, 'Alpha Two'); assert.ok(!s2.dnr.some(x => x.last === 'Bobsban'), 'Bob\'s entry is not in Ann\'s group');
  assert.match(e.history[0].what, /moved here/);
  // running the move again (e.g. after the marker is lost) adds nothing
  for (const id of [hA, hA2]) { site.coreOf(id).sql.exec("DELETE FROM kv WHERE k='dnrMigrated'"); expire(id); } await st(ann); await ok(ann, '/auth/switch', { hotel: hA2 }); await st(ann); await ok(ann, '/auth/switch', { hotel: hA });
  assert.equal(dirRows().filter(r => r.owner === 'ann@alpha.com').length, 3); assert.equal(dirRows().filter(r => r.owner === 'bob@beta.com').length, 0, 'Bob has not opened his hotel yet');
  const b = await st(bob); assert.equal(b.dnr.length, 1); assert.equal(b.dnr[0].last, 'Bobsban'); assert.equal(dirRows().length, 4);
});
await t('add: needs a reason, a name or ID and a known category; the entry carries hotel, who, when, category, note, dob and a history', async () => {
  assert.equal((await op(ann, 'dnrAdd', { last: 'Trouble', first: 'Tim' })).status, 400); assert.equal((await op(ann, 'dnrAdd', { reason: 'Damage' })).status, 400);
  assert.equal((await op(ann, 'dnrAdd', { last: 'Trouble', reason: 'x', category: 'Rudeness' })).status, 400); assert.equal((await op(ann, 'dnrAdd', { last: 'Trouble', reason: 'x', dob: '5/6/1980' })).status, 400); assert.equal((await op(hkA, 'dnrAdd', { last: 'Trouble', reason: 'x' })).status, 403);
  const r = await okOp(ann, 'dnrAdd', { last: 'Trouble', first: 'Tim', guestId: 'D-123 456', dob: '1980-05-06', phone: '555-0100', reason: 'Left the room damaged on 11/20', category: 'Damage', note: 'Photos in the office' }); assert.ok(r.id > 0);
  const e = (await st(ann)).dnr.find(x => x.id === r.id); assert.deepEqual([e.last, e.first, e.guestId, e.dob, e.phone, e.reason, e.category, e.note, e.hotelId, e.hotelName, e.by], ['Trouble', 'Tim', 'D-123 456', '1980-05-06', '555-0100', 'Left the room damaged on 11/20', 'Damage', 'Photos in the office', hA, 'Alpha Inn', 'Ann Owner']);
  assert.ok(e.at > 0 && /^\d{4}-\d{2}-\d{2}$/.test(e.bdate)); assert.deepEqual(e.history.map(h => [h.what, h.by, h.hotelName]), [['Added', 'Ann Owner', 'Alpha Inn']]);
  assert.ok(site.coreOf(hA).rows('SELECT line FROM log').some(l => /do not rent add Trouble \(Damage\)/.test(l.line)), 'logged in the adding hotel');
  assert.equal(localDnr(hA).length, 2, 'the old table is not written to any more');
});
await t('two hotels of the same owner see each other\'s entries; a hotel of another owner does not; housekeeping gets no list', async () => {
  await ok(ann, '/auth/switch', { hotel: hA2 }); expire(hA2); const s = await st(ann); assert.ok(s.dnr.some(x => x.last === 'Trouble' && x.hotelName === 'Alpha Inn')); assert.equal(s.dnrGroup.hotelName, 'Alpha Two'); assert.equal(s.dnr.length, 4);
  await okOp(ann, 'dnrAdd', { last: 'Fromtwo', first: 'Fay', reason: 'Too many guests in a room', category: 'Too many people' }); await ok(ann, '/auth/switch', { hotel: hA });
  expire(hA); const a = await st(ann); assert.ok(a.dnr.some(x => x.last === 'Fromtwo' && x.hotelName === 'Alpha Two')); assert.equal(a.dnr.length, 5);
  const b = await st(bob); assert.deepEqual(b.dnr.map(x => x.last), ['Bobsban']); assert.ok(!JSON.stringify(b).includes('Trouble'));
  expire(hA2); assert.equal((await st(mgrA2)).dnr.length, 5); assert.equal((await st(deskA)).dnr.length, 5); const hs = await st(hkA); assert.equal(hs.dnr, undefined); assert.ok(!JSON.stringify(hs).includes('Left the room damaged'));
  await okOp(bob, 'dnrAdd', { last: 'Bobtwo', reason: 'Stole towels', category: 'Theft' }); expire(hA); assert.ok(!(await st(ann)).dnr.some(x => x.last === 'Bobtwo'));
});
await t('the copy is kept for about a minute; a hotel that is about to rent asks again at once', async () => {
  const c = site.coreOf(hA2); await st(ann); await ok(ann, '/auth/switch', { hotel: hA2 }); await st(ann); const before = c.dnrGroup.at;
  await ok(ann, '/auth/switch', { hotel: hA }); await okOp(ann, 'dnrAdd', { last: 'Fresh', first: 'Fran', reason: 'Threatened staff', category: 'Violence or threats' });
  await ok(ann, '/auth/switch', { hotel: hA2 }); assert.ok(!(await st(ann)).dnr.some(x => x.last === 'Fresh'), 'the screen may be up to a minute old'); assert.equal(c.dnrGroup.at, before);
  const r = await op(ann, 'walkIn', { last: 'Fresh', first: 'Fran', type: 'NK', room: '236', depart: addDays(D, 1) }); assert.equal(r.status, 428, 'but a booking asks the directory first'); assert.match(r.json.error, /Added by Ann Owner at Alpha Inn/);
  assert.ok((await st(ann)).dnr.some(x => x.last === 'Fresh')); await ok(ann, '/auth/switch', { hotel: hA });
});
await t('warning: a walk-in, a new reservation and a check-in at hotel B for an entry added at hotel A say which hotel added it; dnrOk goes through', async () => {
  await ok(ann, '/auth/switch', { hotel: hA2 }); const n2 = addDays(D, 1);
  let r = await op(ann, 'walkIn', { last: 'Trouble', first: 'Tim', type: 'NK', room: '234', depart: n2 }); assert.equal(r.status, 428); assert.match(r.json.error, /^DO NOT RENT: TROUBLE, TIM\. Reason: Left the room damaged on 11\/20 \(Damage\)\. Added by Ann Owner at Alpha Inn on \d+\/\d+\/\d{4}\. Continue anyway\?$/);
  r = await op(ann, 'resSave', { last: 'Other', first: 'Person', guestId: 'd123456', arrive: D, depart: n2, type: 'NK' }); assert.equal(r.status, 428, 'by guest ID, any punctuation');
  r = await op(ann, 'walkIn', { last: 'Trouble', first: 'Tim', type: 'NK', room: '234', depart: n2, dnrOk: true }); assert.equal(r.status, 200, JSON.stringify(r.json));
  const f = (await call('GET', '/folio?id=' + r.json.id, null, ann)).json.res; assert.equal(f.status, 'inhouse'); assert.ok(f.history.some(h => h.what === 'Do Not Rent warning accepted'));
  const lid = (await okOp(ann, 'resSave', { last: 'Later', first: 'Lee', arrive: D, depart: n2, type: 'NK', room: '235' })).id; await ok(ann, '/auth/switch', { hotel: hA }); await okOp(ann, 'dnrAdd', { last: 'Later', first: 'Lee', reason: 'Skipped a bill', category: 'Non-payment' });
  await ok(ann, '/auth/switch', { hotel: hA2 }); assert.equal((await op(ann, 'checkIn', { id: lid })).status, 428); await okOp(ann, 'checkIn', { id: lid, dnrOk: true });
  assert.equal((await op(ann, 'walkIn', { last: 'Nobody', first: 'Nice', type: 'NK', room: '236', depart: n2 })).status, 200); await ok(ann, '/auth/switch', { hotel: hA });
  assert.equal((await op(bob, 'walkIn', { last: 'Trouble', first: 'Tim', type: 'NK', room: '234', depart: n2 })).status, 200, 'another owner\'s hotel is not warned');
});
await t('date of birth: two people with the same name and different birthdays are not a match; the same ID always is', async () => {
  const n2 = addDays(D, 1); assert.equal((await op(ann, 'resSave', { last: 'Trouble', first: 'Tim', dob: '1999-01-01', arrive: D, depart: n2, type: 'NK' })).status, 200);
  assert.equal((await op(ann, 'resSave', { last: 'Trouble', first: 'Tim', dob: '1980-05-06', arrive: D, depart: n2, type: 'NK' })).status, 428);
  assert.equal((await op(ann, 'resSave', { last: 'Trouble', first: 'Tim', arrive: D, depart: n2, type: 'NK' })).status, 428, 'no birthday typed: the name decides');
  assert.equal((await op(ann, 'resSave', { last: 'Trouble', first: 'Tim', guestId: 'D123456', dob: '1999-01-01', arrive: D, depart: n2, type: 'NK' })).status, 428);
});
await t('remove: owner any entry; manager only entries their own hotel added (and says why); desk and housekeeping never; unknown entry 404', async () => {
  const s = await st(ann), tim = s.dnr.find(x => x.last === 'Trouble'), two = s.dnr.find(x => x.last === 'Fromtwo');
  let r = await op(mgrA2, 'dnrRemove', { id: tim.id }); assert.equal(r.status, 403); assert.match(r.json.error, /added by Alpha Inn.*owner, or a manager of Alpha Inn/); assert.ok((await st(mgrA2)).dnr.some(x => x.id === tim.id));
  assert.equal((await op(deskA, 'dnrRemove', { id: tim.id })).status, 403); assert.equal((await op(hkA, 'dnrRemove', { id: tim.id })).status, 403); assert.equal((await op(ann, 'dnrRemove', { id: 99999 })).status, 404);
  assert.equal((await op(bobMgr, 'dnrRemove', { id: tim.id })).status, 404, 'another owner cannot even see it');
  await okOp(mgrA2, 'dnrRemove', { id: two.id });   // Alpha Two's own manager, Alpha Two's entry
  assert.equal((await op(mgrA, 'dnrRemove', { id: two.id })).status, 404, 'already gone');
  const old = (await st(mgrA)).dnr.find(x => x.last === 'Oldban'); await okOp(mgrA, 'dnrRemove', { id: old.id });   // Alpha's manager, Alpha's entry
  await okOp(ann, 'dnrRemove', { id: tim.id });   // the owner may remove an entry of any of the hotels
  const gone = dirRows().find(x => x.id === tim.id); assert.equal(gone.gone, 1); const g = JSON.parse(gone.data); assert.deepEqual(g.history.map(h => h.what), ['Added', 'Removed']); assert.equal(g.removed.by, 'Ann Owner');
  assert.ok(site.coreOf(hA).rows('SELECT line FROM log').some(l => /do not rent remove Trouble \(added by Alpha Inn\)/.test(l.line)));
  assert.equal((await op(ann, 'resSave', { last: 'Trouble', first: 'Tim', arrive: D, depart: addDays(D, 1), type: 'NK' })).status, 200);
  assert.equal((await op(mst, 'dnrRemove', { id: 1 })).status, 400, 'the master must open a hotel first');
});
await t('the master account (opened as a hotel) may remove any entry', async () => {
  await ok(ann, '/auth/switch', { hotel: hA2 }); const id = (await okOp(ann, 'dnrAdd', { last: 'Masterban', first: 'Max', reason: 'Fire alarm pulled', category: 'Other' })).id; await ok(ann, '/auth/switch', { hotel: hA });
  await ok(mst, '/master/open', { id: hA }); await okOp(mst, 'dnrRemove', { id }); await ok(mst, '/master/close', {}); assert.ok(!(await st(ann)).dnr.some(x => x.id === id));
});
await t('search data: every entry has what the screen filters on (name, license, phone, hotel, category)', async () => {
  const s = await st(ann); for (const e of s.dnr) { assert.ok(e.hotelId && e.hotelName && e.category && e.reason && e.by && e.at, JSON.stringify(e)); }
  assert.deepEqual(s.dnrCategories, ['Non-payment', 'Damage', 'Theft', 'Violence or threats', 'Smoking', 'Too many people', 'Other']); assert.ok(s.dnr.some(x => x.guestId === 'OLD-111' || x.last === 'Fresh'));
});
await t('a hotel with no owner group keeps its own list; modules.dnr off skips every warning and refuses changes', async () => {
  await ok(mst, '/master/open', { id: hP }); assert.equal((await st(mst)).dnrGroup.shared, false);
  const r = await okOp(mst, 'dnrAdd', { last: 'Solo', first: 'Sam', reason: 'Fighting', category: 'Violence or threats' }); assert.equal(localDnr(hP).length, 1); assert.equal(dirRows().filter(x => x.owner === '').length, 0);
  assert.equal((await op(mst, 'walkIn', { last: 'Solo', first: 'Sam', type: 'NK', room: '236', depart: addDays(D, 1) })).status, 428); await okOp(mst, 'dnrRemove', { id: r.id }); assert.equal(localDnr(hP).length, 0); await ok(mst, '/master/close', {});
  await okOp(ann, 'rulesSave', { page: 'modules', values: { dnr: false } }); const n2 = addDays(D, 1), tl = (await st(ann)).dnr.find(x => x.last === 'Later');
  assert.equal((await op(ann, 'resSave', { last: 'Later', first: 'Lee', arrive: D, depart: n2, type: 'NK' })).status, 200, 'no warning in a hotel that switched the list off'); assert.equal((await op(ann, 'dnrAdd', { last: 'X', reason: 'y' })).status, 403);
  await ok(ann, '/auth/switch', { hotel: hA2 }); assert.equal((await op(ann, 'resSave', { last: 'Later', first: 'Lee', arrive: D, depart: n2, type: 'NK' })).status, 428, 'the owner\'s other hotel still warns'); await ok(ann, '/auth/switch', { hotel: hA });
  await okOp(ann, 'rulesSave', { page: 'modules', values: { dnr: true } }); assert.equal((await op(ann, 'resSave', { last: 'Later', first: 'Lee', arrive: D, depart: n2, type: 'NK' })).status, 428);
});
await t('the directory cannot be reached: the last copy keeps warning, and a hotel that never heard from it adds nothing to its old list', async () => {
  const { dnrPrepare } = await import(repo + '/cloud/src/hotel-dnr.js'), { HotelCore } = await import(repo + '/cloud/src/hotel-core.js'), down = async () => { throw new Error('directory down'); };
  const c = site.coreOf(hA); assert.ok(c.dnrGroup); c.dnrGroup.at = 0; await dnrPrepare(c, down, { id: hA, name: 'Alpha Inn' }, { path: '/op', body: { op: 'walkIn' } });
  assert.equal(c.dnrMatch({ last: 'Later', first: 'Lee' }).last, 'Later', 'the old copy is still used');
  const lone = new HotelCore(site.coreOf(hP).sql); await dnrPrepare(lone, down, { id: hP, name: 'Practice Hotel' }, { path: '/state' });
  const r = lone.handle({ method: 'POST', path: '/op', body: { op: 'dnrAdd', a: { last: 'Lost', reason: 'x' } }, me: { role: 'owner', name: 'Ann', email: 'a@b.com' }, hotel: { id: hP, name: 'Practice Hotel' } });
  assert.equal(r.status, 503); assert.equal(localDnr(hP).length, 0);
});
export const count = n; console.log('\ndnr: ' + n + ' passed');
