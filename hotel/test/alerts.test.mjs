// Hotel Desk: tests for the phone notifications (Dec 20 2026). cloud/src/hotel-alerts.js. Every name and number here is made up.
// Firebase is pretend: site.fetchFn answers for Google. Runs by itself:  node --no-warnings hotel/test/alerts.test.mjs "$PWD"      and also at the end of api.test.mjs.
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
const AL = await import(path.join(repo, 'cloud/src/hotel-alerts.js')), RU = await import(path.join(repo, 'cloud/src/hotel-rules.js'));
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const r = await site.handle({ method, path: p, query: {}, body, cookie: opt.cookie ?? cookie, owner: !!opt.owner }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, c) => call('POST', '/op', { op: name, a }, c ? { cookie: c } : {});
const okOp = async (name, a, c) => { const r = await op(name, a, c); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 300)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const st = async c => (await call('GET', '/state', null, { cookie: c })).json;
let master, owner, gm, desk, night, hks, hk, hotel, core, other, D;
const TOK = {}; const sent = [];   // sent = what Google was asked to deliver: { who, data }
const whoOf = tok => Object.keys(TOK).find(k => TOK[k] === tok);
let T0 = Date.UTC(2026, 11, 20, 15, 0, 0);   // the pretend clock of the hotel's database
const clock = ms => { core.clock = () => ms; };
// the moment when it is `time` on `date` at the hotel (in time zone tz)
const at = (date, time, tz = 'America/New_York') => { for (let h = 0; h < 20; h++) { const ms = Date.parse(date + 'T' + time + ':00Z') + h * 36e5, p = RU.localParts(tz, ms); if (p.date === date && p.time === time) return ms; } throw new Error('no such time'); };
const to = who => sent.filter(s => s.who === who);
const reset = () => { sent.length = 0; };
const book = (last, a, d, cookieOf = desk, extra = {}) => okOp('resSave', { last, first: 'Test', arrive: a, depart: d, type: 'NK', rate: 8000, email: 'secret.guest@example.com', phone: '555-0100', ...extra }, cookieOf);

await t('setup: a hotel with every role, phones registered, Firebase pretended', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Alert Inn', ownerName: 'Olga Owner', ownerEmail: 'olga@alert.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'olgaowner123' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@alert.com', 'Gina GM', 'manager'); desk = await mk('desk@alert.com', 'Dee Desk', 'desk'); night = await mk('night@alert.com', 'Nina Night', 'night'); hks = await mk('sup@alert.com', 'Sue Super', 'hks'); hk = await mk('maid@alert.com', 'May Maid', 'hk');
  const r2 = await ok('/master/hotelSave', { name: 'Other Inn', ownerName: 'Otto Other', ownerEmail: 'otto@other.com', template: 'ky55' }, { cookie: master });
  other = (await ok('/auth/reset', { token: linkToken(r2.json.link), password: 'ottoother123' }, { keep: true })).token;
  for (const c of [owner, gm, desk, night, hks, hk, other]) await st(c); core = site.coreOf(hotel); D = (await st(owner)).config.bdate; clock(T0);
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pem = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64').replace(/(.{64})/g, '$1\n') + '\n-----END PRIVATE KEY-----\n';
  site.fcmKey = JSON.stringify({ type: 'service_account', project_id: 'hotel-alerts-test', client_email: 'fcm@alerts-test.iam.gserviceaccount.com', private_key: pem });
  site.fetchFn = async (url, o) => {
    if (/oauth2/.test(url)) return { status: 200, json: async () => ({ access_token: 'ya29.alerts', expires_in: 3600 }) };
    const m = JSON.parse(o.body).message; sent.push({ who: whoOf(m.token), data: m.data, url }); return { status: 200, text: async () => '' };
  };
  const mkTok = (w, c) => { TOK[w] = 'phone-token-' + w + '-abcdefghijklmnop'; return okOp('chatPushSub', { sub: { fcm: TOK[w] } }, c); };
  await mkTok('owner', owner); await mkTok('gm', gm); await mkTok('desk', desk); await mkTok('night', night); await mkTok('hks', hks); await mkTok('hk', hk);
});

await t('which events each role can pick, and what is on to begin with; housekeeping has none', async () => {
  const keys = async c => { const r = await okOp('alertsGet', {}, c); return { on: r.events.filter(e => e.on).map(e => e.k), all: r.events.map(e => e.k), r }; };
  const o = await keys(owner), g = await keys(gm), d = await keys(desk), nn = await keys(night), s = await keys(hks);
  assert.deepEqual(o.all, ['booked', 'cancelled', 'guestMsg', 'roomClean', 'notIn', 'audit', 'morning']); assert.deepEqual(o.on, ['booked', 'cancelled', 'guestMsg', 'notIn', 'audit', 'morning']);
  assert.deepEqual(g.on, ['booked', 'cancelled', 'guestMsg', 'notIn', 'audit']); assert.ok(g.all.includes('morning'));
  assert.deepEqual(d.on, ['booked', 'cancelled', 'guestMsg', 'roomClean', 'notIn']); assert.ok(!d.all.includes('morning') && !d.all.includes('audit') === false);
  assert.deepEqual(nn.on, ['guestMsg', 'notIn', 'audit']); assert.deepEqual(s.all, ['roomClean']); assert.deepEqual(s.on, []);
  assert.equal((await op('alertsGet', {}, hk)).status, 403, 'housekeeping gets no notifications screen');
  assert.equal(o.r.mail.on, true, 'the owner gets the 7 AM e-mail unless he turns it off'); assert.equal(g.r.mail.on, false); assert.equal(d.r.mail, null); assert.equal(o.r.notIn, '20:00'); assert.equal(o.r.canTime, true); assert.equal(d.r.canTime, false);
  assert.deepEqual(d.r.devices, { phones: 1, browsers: 0 }); assert.equal(o.r.serverReady, true);
});

let b1;
await t('a new booking: the owner and the manager are told (not the desk person who made it; the night auditor has it off); only a last name, dates and room type', async () => {
  reset(); b1 = await book('Smith', addDays(D, 3), addDays(D, 5));
  assert.deepEqual(sent.map(s => s.who).sort(), ['gm', 'owner']); const m = to('owner')[0].data;
  assert.equal(m.title, 'New booking · Alert Inn'); assert.match(m.body, /^Smith · .* to .* \(2 nights\)/); assert.equal(m.url, '/hotel/#go=' + hotel + '/res/' + b1.id); assert.equal(m.kind, 'booked');
  const all = JSON.stringify(sent); for (const bad of ['secret.guest', '555-0100', '80.00', 'Test']) assert.ok(!all.includes(bad), 'not in a message: ' + bad);
  assert.match(to('gm')[0].data.tag, /^hotel-desk-booked-res:/);
});

await t('a cancellation tells the same people; the same cancellation again says nothing', async () => {
  clock(T0 += 5 * 6e4); reset(); await okOp('cancel', { id: b1.id, reason: 'plans changed' }, desk);
  assert.deepEqual(sent.map(s => s.who).sort(), ['gm', 'owner']); assert.equal(to('owner')[0].data.title, 'Cancelled · Alert Inn'); assert.match(to('owner')[0].data.body, /^Smith · arrival .* · #\d+/);
});

await t('cancel and rebook of the same guest and dates within a minute = one message; a minute later = a new one', async () => {
  clock(T0 += 20 * 6e4); reset(); const a = await book('Jones', addDays(D, 6), addDays(D, 8)); assert.equal(to('owner').length, 1); reset();
  clock(T0 += 30e3); await okOp('cancel', { id: a.id, reason: 'moving it' }, desk); assert.equal(to('owner').length, 1, 'the cancel is sent'); reset();
  clock(T0 += 20e3); await book('Jones', addDays(D, 6), addDays(D, 8)); assert.equal(sent.length, 0, 'the rebook right after a cancel is the same news');
  clock(T0 += 5 * 6e4); reset(); const c = await book('Jones', addDays(D, 6), addDays(D, 8)); assert.equal(to('owner').length, 1, 'much later it is news again'); void c;
});

await t('no storms: the same news is not sent twice, and many at once give one "lots of them" message and then quiet', async () => {
  clock(T0 += 30 * 6e4); reset();
  for (let i = 0; i < 10; i++) await book('Storm' + i, addDays(D, 10 + i), addDays(D, 11 + i));
  const m = to('owner'); assert.equal(m.length, 7, '6 single messages and one summary'); assert.match(m[6].data.body, /^Lots of bookings in the last few minutes/); assert.equal(m[6].data.url, '/hotel/#go=' + hotel);
  clock(T0 += 11 * 6e4); reset(); await book('Calm', addDays(D, 30), addDays(D, 31)); assert.equal(to('owner').length, 1, 'after ten quiet minutes it works again');
});

await t('each person chooses: switching an event off stops it for that person only; a role cannot pick what it may not have', async () => {
  clock(T0 += 30 * 6e4); await okOp('alertsSave', { events: { booked: false, morning: false } }, owner); reset(); await book('Choice', addDays(D, 40), addDays(D, 41)); assert.deepEqual(sent.map(s => s.who), ['gm']);
  const g = await okOp('alertsSave', { events: { roomClean: true } }, gm); assert.ok(g.events.find(e => e.k === 'roomClean').on);
  const d = await okOp('alertsSave', { events: { morning: true, audit: true } }, desk); assert.ok(!d.events.some(e => e.k === 'morning'), 'the desk cannot get the owner message'); assert.equal(d.events.find(e => e.k === 'audit').on, true);
  assert.equal((await op('alertsSave', { notIn: '21:00' }, desk)).status, 403, 'only the owner or a manager sets the time'); assert.equal((await op('alertsSave', { notIn: '9 pm' }, gm)).status, 400);
  await okOp('alertsSave', { events: { booked: true } }, owner); assert.equal((await okOp('alertsGet', {}, other)).events.find(e => e.k === 'booked').on, true, 'another hotel keeps its own settings (nothing of ours)');
  assert.equal((await okOp('alertsGet', {}, desk)).events.find(e => e.k === 'morning'), undefined);
});

await t('a guest message: the people who answer guests hear that someone wrote, never the words', async () => {
  clock(T0 += 30 * 6e4); reset(); AL.onGuestMsg(core, { id: 7, guest: 'Pat Guest', provider: 'Booking.com' }, T0 - 1000); await AL.flush(core, { fcmKey: site.fcmKey, fetchFn: site.fetchFn });
  assert.deepEqual(sent.map(s => s.who).sort(), ['desk', 'gm', 'night', 'owner']); assert.equal(to('desk')[0].data.body, 'Pat Guest wrote on Booking.com. Open Hotel Desk to read and answer.'); assert.equal(to('desk')[0].data.url, '/hotel/#go=' + hotel + '/gmsg');
  reset(); AL.onGuestMsg(core, { id: 7, guest: 'Pat Guest', provider: 'Booking.com' }, T0 - 1000); await AL.flush(core, { fcmKey: site.fcmKey, fetchFn: site.fetchFn }); assert.equal(sent.length, 0, 'the same thread again within 10 minutes');
  reset(); AL.onGuestMsg(core, { id: 8, guest: 'Old', provider: 'Expedia' }, T0 - 3 * 36e5); await AL.flush(core, { fcmKey: site.fcmKey, fetchFn: site.fetchFn }); assert.equal(sent.length, 0, 'an old message that is only read in later');
});

await t('a room marked clean: the front desk is told (and the manager who asked for it); a room that was already clean says nothing', async () => {
  clock(T0 += 30 * 6e4); await okOp('roomCond', { rooms: ['101'], cond: 'D' }, gm); reset();
  await okOp('roomCond', { rooms: ['101'], cond: 'C' }, hks); assert.deepEqual(sent.map(s => s.who).sort(), ['desk', 'gm']); assert.equal(to('desk')[0].data.title, 'Room 101 is clean · Alert Inn'); assert.equal(to('desk')[0].data.url, '/hotel/#go=' + hotel + '/room/101');
  clock(T0 += 30 * 6e4); reset(); await okOp('roomCond', { rooms: ['101'], cond: 'C' }, hks); assert.equal(sent.length, 0);
  await okOp('roomCond', { rooms: ['102', '103', '104'], cond: 'D' }, gm); reset(); await okOp('roomCond', { rooms: ['102', '103', '104'], cond: 'C' }, hks); assert.equal(to('desk').length, 1, 'three rooms at once = one message'); assert.match(to('desk')[0].data.body, /^102, 103, 104\./);
});

await t('the housekeeping screen (hkMark): Clean or Inspected tells the front desk like the desk\'s own button; Dirty / Cleaning / a second mark say nothing', async () => {
  clock(T0 += 30 * 6e4); reset();
  await okOp('hkMark', { room: '105', status: 'dirty' }, hk); await okOp('hkMark', { room: '105', status: 'cleaning' }, hk); assert.equal(sent.length, 0, 'dirty and cleaning are not news');
  clock(T0 += 30 * 6e4); await okOp('hkMark', { room: '105', status: 'clean' }, hk);
  assert.deepEqual(sent.map(s => s.who).sort(), ['desk', 'gm']); assert.equal(to('desk')[0].data.title, 'Room 105 is clean \u00b7 Alert Inn'); assert.equal(to('desk')[0].data.url, '/hotel/#go=' + hotel + '/room/105');
  clock(T0 += 30 * 6e4); reset(); await okOp('hkMark', { room: '105', status: 'inspected' }, hks); assert.equal(sent.length, 0, 'clean -> inspected: the room was already ready');
  clock(T0 += 30 * 6e4); await okOp('hkMark', { room: '106', status: 'dirty' }, hk); reset(); await okOp('hkMark', { room: '106', status: 'inspected' }, hks);
  assert.equal(to('desk').length, 1, 'dirty -> inspected counts as clean'); assert.equal(to('desk')[0].data.title, 'Room 106 is clean \u00b7 Alert Inn');
  assert.ok(!JSON.stringify(sent).match(/Sue|Mia|hk\.|hks/), 'no staff names in the message');
});

await t('a guest due today who is still not checked in: told once at the hotel\'s time (default 8 PM), listing last names only; the time is a hotel setting', async () => {
  core.setKv('alDone', {}); const ar = await book('Late', D, addDays(D, 1), desk, { room: '105' }); reset();
  await site.cron(at(D, '19:50')); assert.equal(sent.length, 0, 'not yet'); clock(at(D, '20:07')); await site.cron(at(D, '20:07'));
  assert.deepEqual(sent.map(s => s.who).sort(), ['desk', 'gm', 'night', 'owner']); const m = to('desk')[0].data; assert.match(m.title, /^\d+ guests? not checked in · Alert Inn$/); assert.match(m.body, /Due today and still not here at 8:00 PM: .*105 Late/); assert.equal(m.url, '/hotel/#go=' + hotel + '/arrivals');
  assert.ok(!JSON.stringify(sent).includes('secret.guest'), 'no e-mail address'); reset(); await site.cron(at(D, '20:22')); assert.equal(sent.length, 0, 'only once a day');
  core.setKv('alDone', {}); await okOp('alertsSave', { notIn: '21:00' }, gm); await site.cron(at(D, '20:30')); assert.equal(sent.length, 0, 'the hotel moved it to 9 PM'); clock(at(D, '21:05')); await site.cron(at(D, '21:05')); assert.ok(sent.length >= 4); assert.match(to('desk')[0].data.body, /9:00 PM/);
  core.setKv('alDone', {}); await okOp('alertsSave', { notIn: '' }, gm); reset(); await site.cron(at(D, '23:00')); assert.equal(sent.length, 0, 'Off'); await okOp('alertsSave', { notIn: '20:00' }, gm);
  await okOp('checkIn', { id: ar.id }, desk); core.setKv('alDone', {}); reset(); clock(at(D, '20:40')); await site.cron(at(D, '20:40')); assert.ok(!to('desk').some(s => /Late/.test(s.data.body)), 'a guest who came is not listed');
});

await t('the night audit: finished with its problems; and when it could not run', async () => {
  clock(T0 = at(D, '22:00')); core.setKv('alDone', {}); reset(); const g = await book('Inhouse', D, addDays(D, 2), desk, { room: '106', rate: 9000 }); await okOp('checkIn', { id: g.id }, desk);
  await okOp('post', { res: g.id, kind: 'payment', code: 'CA', amount: 5000 }, desk); await book('Noshow', D, addDays(D, 1), desk, { room: '107' }); reset();
  await okOp('nightAudit', { date: D }, gm); assert.deepEqual(sent.map(s => s.who).sort(), ['desk', 'night', 'owner'], 'the manager ran it; the others who want it are told (the desk turned it on earlier)'); const m = to('owner')[0].data;
  assert.equal(m.title, 'Night audit done · Alert Inn'); assert.match(m.body, /closed; the business date is/); assert.match(m.body, /To look at: .*no-show/); assert.equal(m.url, '/hotel/#go=' + hotel + '/audit/' + D);
  reset(); AL.onAuditHeld(core, 'The automatic night audit for ' + addDays(D, 1) + ' did not run: 2 problems to fix first.'); await AL.flush(core, { fcmKey: site.fcmKey, fetchFn: site.fetchFn }); assert.equal(to('owner')[0].data.title, 'Night audit did not run · Alert Inn');
});

await t('7 AM at the hotel: yesterday\'s rooms sold, occupancy, ADR, room revenue and cash, by phone and by e-mail; once a day; only in the hotel\'s own time zone', async () => {
  const day = D, today = addDays(D, 1), tz = 'America/Chicago'; core.hotelTz = tz; core.setKv('alDone', {}); await okOp('alertsSave', { events: { morning: true } }, owner); reset(); site.mails.length = 0;
  clock(at(today, '06:40', tz)); await site.cron(at(today, '06:40', tz), tz); assert.equal(sent.filter(s => s.data.kind === 'morning').length, 0, '6:40 is too early');
  await site.cron(at(today, '07:40', 'America/New_York'), tz); const early = sent.filter(s => s.data.kind === 'morning'); assert.equal(early.length, 0, '7:40 in New York is 6:40 here: the hotel\'s time counts');
  clock(at(today, '07:05', tz)); await site.cron(at(today, '07:05', tz), tz); const ms = sent.filter(s => s.data.kind === 'morning'); assert.deepEqual(ms.map(s => s.who), ['owner'], 'the owner only, by default');
  const a = JSON.parse(core.one('SELECT data FROM audits WHERE bdate=?', day).data), sellable = a.total - a.ooo, d = ms[0].data;
  assert.ok(/^Alert Inn · [A-Z][a-z]{2} \d+$/.test(d.title));
  assert.ok(d.body.startsWith('Rooms sold ' + a.sold + ' of ' + sellable + ' (' + Math.round(a.sold / sellable * 100) + '%) · ADR ' + RU.usd(a.adr) + ' · Room revenue ' + RU.usd(a.roomRev) + ' · Cash taken $50.00'), d.body); assert.ok(a.sold >= 1);
  const mail = site.mails.filter(x => /olga@alert\.com/.test(x.to)); assert.equal(mail.length, 1, 'the same message by e-mail'); assert.match(mail[0].text, /Rooms sold: \d+ of \d+/); assert.match(mail[0].text, /Cash taken: \$50\.00/); assert.ok(!site.mails.some(x => /gm@alert\.com/.test(x.to)), 'the manager did not ask for it');
  reset(); site.mails.length = 0; clock(at(today, '07:20', tz)); await site.cron(at(today, '07:20', tz), tz); assert.equal(sent.length, 0); assert.equal(site.mails.filter(x => /olga@alert/.test(x.to)).length, 0, 'once a day');
});

await t('the owner can turn the e-mail off, and the manager can turn it on; with no audit yet it says so after 9 AM instead of making numbers up', async () => {
  const tz = 'America/Chicago', today = addDays(D, 2); core.hotelTz = tz; await okOp('alertsSave', { mail: false }, owner); await okOp('alertsSave', { mail: true }, gm);
  clock(at(today, '06:30', tz)); await site.cron(at(today, '06:30', tz), tz); core.sql.exec('DELETE FROM audits WHERE bdate=?', addDays(D, 1));   // the automatic audit ran at 6; pretend it did not
  core.setKv('alDone', {}); reset(); site.mails.length = 0; clock(at(today, '08:00', tz)); await site.cron(at(today, '08:00', tz), tz); assert.equal(sent.filter(s => s.data.kind === 'morning').length, 0, 'waits for the 6 AM audit until 9');
  clock(at(today, '09:05', tz)); await site.cron(at(today, '09:05', tz), tz); const m = sent.find(s => s.data.kind === 'morning'); assert.match(m.data.body, /night audit is not done yet/);
  assert.ok(!site.mails.some(x => /olga@alert/.test(x.to)) && site.mails.some(x => /gm@alert/.test(x.to)));
});

await t('signing out removes the phone: nothing more arrives; the other hotel never sees our events; a test message reaches only my own phone', async () => {
  clock(T0 += 60 * 6e4); await okOp('chatPushOff', { endpoint: 'fcm:' + TOK.owner }, owner); reset(); await book('AfterOut', addDays(D, 50), addDays(D, 51)); assert.ok(!to('owner').length && to('gm').length === 1);
  await okOp('chatPushSub', { sub: { fcm: TOK.owner } }, owner); clock(T0 += 60e3); reset(); const r = await okOp('alertsTest', {}, owner); assert.equal(r.sent, 1); assert.deepEqual(sent.map(s => s.who), ['owner']); assert.match(sent[0].data.body, /^Test:/);
  assert.equal((await op('alertsTest', {}, owner)).status, 429, 'not again at once'); assert.equal((await okOp('alertsTest', {}, hks)).sent, 1);
  const oc = site.coreOf([...site.hotels.keys()].find(k => k !== hotel)); assert.equal(oc.one('SELECT COUNT(*) n FROM alsent').n, 0, 'nothing leaked to the other hotel');
});

await t('no phones registered, or no Firebase key: nothing breaks and nothing is sent; no guest card number or ID ever appears in any message', async () => {
  reset(); site.fcmKey = ''; clock(T0 += 60 * 6e4); await book('NoKey', addDays(D, 60), addDays(D, 61)); assert.equal(sent.length, 0); assert.equal((await okOp('alertsGet', {}, owner)).serverReady, false);
  site.fcmKey = JSON.stringify({ client_email: 'x', private_key: 'bad', project_id: 'p' }); await book('BadKey', addDays(D, 62), addDays(D, 63)); assert.equal(sent.length, 0, 'a broken key does not stop a booking');
  const src = (await import('node:fs')).readFileSync(path.join(repo, 'cloud/src/hotel-alerts.js'), 'utf8'); for (const w of ['r.email', 'r.phone', 'idNo', 'license', 'cardNo']) assert.ok(!src.includes(w), 'the module never reads ' + w);
});

console.log('\nalerts: ' + n + ' passed'); export const count = n;
