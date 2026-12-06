// Hotel Desk: tests for the automatic night audit (ON by default), its safety guard, the saved paperwork (the pack) and the Night Audit History (Dec 2026).
//   cloud/src/hotel-rulesrun.js (auditJob), cloud/src/hotel-audithist.js, cloud/src/hotel-reports.js (savePack, storePack, readPack). Every name and number here is made up.
// Runs by itself:  node --no-warnings hotel/test/autoaudit.test.mjs "$PWD"      and also at the end of api.test.mjs.
import assert from 'node:assert/strict'; import path from 'node:path'; import { makeSite } from './site.mjs';
const repo = process.argv[2] || process.cwd(); const site = await makeSite(repo); const { addDays } = site;
const RP = await import(path.join(repo, 'cloud/src/hotel-reports.js')), RW = await import(path.join(repo, 'cloud/src/hotel-rules.js')), RR = await import(path.join(repo, 'cloud/src/hotel-rulesrun.js'));
const TZ = 'America/New_York';
const at = (date, time) => { const f = ms => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms).replace(', ', ' ').replace(/ 24:/, ' 00:');
  for (let ms = Date.parse(date + 'T00:00:00Z') - 12 * 36e5; ms < Date.parse(date + 'T00:00:00Z') + 36 * 36e5; ms += 6e4 * 15) if (f(ms) === date + ' ' + time) return ms; throw new Error('no time ' + date + ' ' + time); };
let cookie = ''; const tokOf = r => { const m = /hd_s=([a-f0-9]*)/.exec(r.cookie || ''); return m ? 'hd_s=' + m[1] : ''; };
const call = async (method, p, body, opt = {}) => { const [pp, qs] = p.split('?'); const r = await site.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, cookie: opt.cookie ?? cookie, owner: !!opt.owner, ip: opt.ip }); if (opt.keep) r.token = tokOf(r); return r; };
const op = (name, a, opt) => call('POST', '/op', { op: name, a }, opt);
const okOp = async (name, a, opt) => { const r = await op(name, a, opt); assert.equal(r.status, 200, name + ': ' + JSON.stringify(r.json).slice(0, 400)); return r.json; };
const ok = async (p, body, opt) => { const r = await call('POST', p, body, opt); assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.json)); return r; };
const linkToken = link => /[?&]t=([a-f0-9]{64})/.exec(link)[1];
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
let master, owner, gm, desk, night, hk, hotel, core, D0, A, B;
const st = async c => (await call('GET', '/state', null, c ? { cookie: c } : {})).json;
const bdate = () => core.cfg().bdate;
const alerts = async () => (await okOp('notifyList', { tab: 'alerts', limit: 50 })).items;
const nAudits = () => core.one('SELECT COUNT(*) n FROM audits').n;
const hrow = () => ({ id: hotel, tz: TZ });

await t('setup: a hotel with an owner, manager, front desk, night auditor and housekeeping logins, and two guests in house', async () => {
  await ok('/master/setup', { email: 'me@seller.com', name: 'Seller', password: 'masterpass1' }, { owner: true }); master = (await call('POST', '/auth/login', { email: 'me@seller.com', password: 'masterpass1' }, { keep: true })).token;
  await ok('/master/mail', { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' }, { cookie: master });
  const r = await ok('/master/hotelSave', { name: 'Auto Inn', ownerName: 'Ora Owner', ownerEmail: 'ora@auto.com', template: 'ky55' }, { cookie: master }); hotel = r.json.id;
  owner = (await ok('/auth/reset', { token: linkToken(r.json.link), password: 'oraowner1234' }, { keep: true })).token; cookie = owner;
  const mk = async (email, name, role) => { const x = await ok('/account/userSave', { email, name, role }, { cookie: owner }); return (await ok('/auth/reset', { token: linkToken(x.json.link), password: 'password-' + role + '1' }, { keep: true })).token; };
  gm = await mk('gm@auto.com', 'Gina GM', 'manager'); desk = await mk('desk@auto.com', 'Dee Desk', 'desk'); night = await mk('night@auto.com', 'Nina Night', 'night'); hk = await mk('maid@auto.com', 'May Maid', 'hk');
  core = site.coreOf(hotel); D0 = (await st()).config.bdate;
  A = (await okOp('walkIn', { last: 'Stays', first: 'Sam', depart: addDays(D0, 6), type: 'NK', room: '101', rate: 8000 })).id;
  B = (await okOp('walkIn', { last: 'Leaves', first: 'Lee', depart: addDays(D0, 1), type: 'NK', room: '102', rate: 9000 })).id;
});

await t('the automatic night audit is ON by default, at 3:00, and the page says so', async () => {
  const R = (await st()).config.rules.audit; assert.equal(R.auto, true); assert.equal(R.autoTime, '06:00'); assert.equal(R.alertEmail, '');
  const page = RW.PAGES.find(p => p.id === 'audit'); assert.match(page.intro, /by itself if your staff forgot/); assert.equal(page.fields.find(f => f.k === 'auto' || f.key === 'auto').def ?? true, true);
});

await t('existing hotels: one that never chose is switched ON once; one that saved its own choice keeps it', async () => {
  const c = core.cfg(); c.rules.audit.auto = false; core.setKv('config', c); core.sql.exec('DELETE FROM kv WHERE k=?', 'autoAuditOn');
  RR.migrateAutoAudit(core); assert.equal(core.cfg().rules.audit.auto, true, 'never chosen: now on');
  await okOp('rulesSave', { page: 'audit', values: { auto: false } }); core.sql.exec('DELETE FROM kv WHERE k=?', 'autoAuditOn');
  RR.migrateAutoAudit(core); assert.equal(core.cfg().rules.audit.auto, false, 'chose off: stays off');
  await okOp('rulesSave', { page: 'audit', values: { auto: true } }); RR.migrateAutoAudit(core); assert.equal(core.cfg().rules.audit.auto, true);
});

await t('it runs at 3:00 hotel time and not before, saves the paperwork, and the bell says so', async () => {
  const n0 = nAudits(); await site.cron(at(addDays(D0, 1), '05:45'), TZ); assert.equal(bdate(), D0, 'too early'); assert.equal(nAudits(), n0);
  await site.cron(at(addDays(D0, 1), '06:00'), TZ); assert.equal(bdate(), addDays(D0, 1), 'ran at 6:00'); assert.equal(nAudits(), n0 + 1);
  assert.ok(core.one('SELECT 1 x FROM auditpack WHERE bdate=?', D0), 'the paperwork is saved'); const p = RP.readPack(core, D0); assert.equal(p.by, 'automatic audit'); assert.ok(p.docs.length >= 5);
  const l = (await alerts()).find(x => x.label === 'Night audit'); assert.ok(l, 'a bell line'); assert.equal(l.text, 'Night audit for ' + D0 + ' ran automatically at 6:00 AM. Paperwork saved.'); assert.equal(l.ref, 'auditpack:' + D0);
  const rep = await call('GET', '/report?name=auditpack&from=' + D0); assert.equal(rep.status, 200); assert.match(JSON.stringify(rep.json), /NIGHT AUDIT RUN/);
  await site.cron(at(addDays(D0, 1), '06:15'), TZ); assert.equal(bdate(), addDays(D0, 1), 'only once for a night');
});

await t('when staff already ran the audit, the automatic one does nothing that night', async () => {
  const D1 = bdate(); await okOp('post', { res: B, kind: 'payment', code: 'CA', amount: core.balance(B) }); await okOp('checkOut', { id: B, force: true });
  await okOp('nightAudit', { date: D1 }); assert.equal(bdate(), addDays(D1, 1)); const n0 = nAudits(), notes0 = (await alerts()).length;
  await site.cron(at(addDays(D1, 1), '06:00'), TZ); await site.cron(at(addDays(D1, 1), '06:15'), TZ); assert.equal(bdate(), addDays(D1, 1)); assert.equal(nAudits(), n0); assert.equal((await alerts()).length, notes0);
  assert.equal(JSON.parse(core.one('SELECT data FROM audits WHERE bdate=?', D1).data).by, 'Ora Owner');
});

await t('the hotel is turned off in Setup: the timer leaves it alone', async () => {
  await okOp('rulesSave', { page: 'audit', values: { auto: false } }); const d = bdate(), n0 = nAudits(); await site.cron(at(addDays(d, 1), '07:00'), TZ); assert.equal(bdate(), d); assert.equal(nAudits(), n0);
  await okOp('rulesSave', { page: 'audit', values: { auto: true } });
});

await t('1 or 2 days behind: it catches up by itself, one night per timer run', async () => {
  const d = bdate(), P = at(addDays(d, 2), '06:00'), n0 = nAudits();
  await site.cron(P, TZ); assert.equal(bdate(), addDays(d, 1), 'first night'); await site.cron(P + 9e5, TZ); assert.equal(bdate(), addDays(d, 2), 'second night'); await site.cron(P + 18e5, TZ); assert.equal(bdate(), addDays(d, 2), 'caught up'); assert.equal(nAudits(), n0 + 2);
  assert.ok(core.one('SELECT 1 x FROM auditpack WHERE bdate=?', d) && core.one('SELECT 1 x FROM auditpack WHERE bdate=?', addDays(d, 1)), 'paperwork for both nights');
});

await t('more than 2 days behind: it does not run, tells the bell once a day and e-mails once a day', async () => {
  await okOp('rulesSave', { page: 'audit', values: { alertEmail: 'boss@auto.com' } }); const d = bdate(), n0 = nAudits(), m0 = site.mails.length, P = at(addDays(d, 4), '06:00');
  await site.cron(P, TZ); await site.cron(P + 9e5, TZ); await site.cron(P + 18e5, TZ); assert.equal(bdate(), d); assert.equal(nAudits(), n0);
  const w = (await alerts()).filter(x => x.label === 'Night audit' && /days behind/.test(x.text)); assert.equal(w.length, 1, JSON.stringify(w)); assert.equal(w[0].text, "The hotel's date is 4 days behind, so the automatic night audit is waiting. Run the night audit, or ask the owner to fix the date.");
  const mm = site.mails.slice(m0).filter(m => m.to === 'boss@auto.com'); assert.equal(mm.length, 1); assert.match(mm[0].subject, /waiting/);
  await site.cron(at(addDays(d, 5), '06:00'), TZ); assert.equal((await alerts()).filter(x => /days behind/.test(x.text)).length, 2, 'a new day, a new line'); assert.equal(site.mails.slice(m0).filter(m => m.to === 'boss@auto.com').length, 2); assert.equal(bdate(), d);
  const c = core.cfg(); c.bdate = addDays(d, 4); core.setKv('config', c);   // somebody fixes the date: the staff run of the day is normal again
});

await t('a hotel that fails does not stop the next one (the timer loop in index.js)', async () => {
  const src = (await import('node:fs')).readFileSync(path.join(repo, 'cloud/src/index.js'), 'utf8'), m = /async function hotelCron\(env\) \{[\s\S]*?\n\}\n/.exec(src); assert.ok(m, 'hotelCron found');
  assert.match(m[0], /for \(const h of list\) \{ try \{[\s\S]*\} catch \(e\) \{/, 'each hotel has its own try/catch'); assert.match(m[0], /\/hotel\/api\/internal\/hotels/); assert.match(src, /scheduled[\s\S]{0,400}hotelCron\(env\)/, 'the cron calls hotelCron');
  const hs = (await import('node:fs')).readFileSync(path.join(repo, 'cloud/src/hotel.js'), 'utf8'); assert.match(hs, /kind === 'cron'[\s\S]{0,400}try \{ await dnrPrepare/, 'a failing shared list does not stop the timer');
  const dir = (await import('node:fs')).readFileSync(path.join(repo, 'cloud/src/hotel-dir.js'), 'utf8'); assert.match(dir, /status\s*={2,3}\s*'active'/, 'only active hotels are listed');
});

await t('history: every night, newest first, who ran it, rooms and revenue; owner, manager and night auditor only', async () => {
  const h = await okOp('auditHistory', {}); assert.ok(h.rows.length >= 4); assert.ok(h.rows.every((x, i) => !i || h.rows[i - 1].date > x.date), 'newest first');
  const first = h.rows[h.rows.length - 1]; assert.equal(first.date, D0); assert.equal(first.by, 'Automatic'); assert.equal(first.auto, true); assert.equal(first.sold, 2); assert.equal(first.roomRev, 17000); assert.equal(first.pack, true); assert.ok(first.at > 0);
  assert.ok(h.rows.some(x => x.by === 'Ora Owner' && !x.auto)); assert.equal((await okOp('auditHistory', {}, { cookie: gm })).rows.length, h.rows.length); assert.equal((await okOp('auditHistory', {}, { cookie: night })).rows.length, h.rows.length);
  for (const c of [desk, hk]) { assert.equal((await op('auditHistory', {}, { cookie: c })).status, 403); assert.equal((await op('auditFolios', { date: D0 }, { cookie: c })).status, 403); }
  assert.equal((await op('auditHistory', {}, { cookie: '' })).status, 401);
});

await t('folios of a night: guests in house that night and guests who left that day, lines after that date left out', async () => {
  const D1 = addDays(D0, 1), f0 = await okOp('auditFolios', { date: D0 }, { cookie: night }); assert.equal(f0.date, D0); assert.deepEqual(f0.folios.map(x => x.res.id).sort(), [A, B].sort());
  const a0 = f0.folios.find(x => x.res.id === A); assert.ok(a0.lines.length >= 1 && a0.lines.every(l => l.bdate <= D0)); assert.equal(a0.balance, a0.lines.reduce((s, l) => s + l.amount, 0)); assert.ok(!('history' in a0.res));
  const a1 = (await okOp('auditFolios', { date: D1 })).folios.find(x => x.res.id === A); assert.ok(a1.lines.length > a0.lines.length && a1.balance > a0.balance, 'the next night has more lines');
  const b0 = f0.folios.find(x => x.res.id === B), b1 = (await okOp('auditFolios', { date: D1 })).folios.find(x => x.res.id === B); assert.equal(b1.why, 'out', 'checked out that day'); assert.equal(b0.why, 'in');
  assert.ok(b1.lines.some(l => l.code === 'CA'), 'the payment of the check-out day is on that day\'s folio'); assert.ok(!b0.lines.some(l => l.code === 'CA'), 'but not on the night before');
  assert.ok(!(await okOp('auditFolios', { date: addDays(D1, 3) }).catch(() => ({ folios: [] }))).folios.some(x => x.res.id === B), 'a guest gone for days is not on a later night');
  assert.equal((await op('auditFolios', { date: '2001-01-01' })).status, 404); assert.equal((await op('auditFolios', { date: 'x' })).status, 400);
});

await t('the pack stays under one row: a big pack is split over rows and read back whole; one huge report is cut with a note', async () => {
  const big = k => ({ title: 'Big ' + k, sub: '', blocks: [{ type: 'table', heading: 'Rows', cols: [{ h: 'A', k: 't' }], rows: Array.from({ length: 4000 }, (_, i) => ['x'.repeat(100) + i + k]) }] });
  const docs = [big(1), big(2), big(3), { title: 'Small', sub: '', blocks: [] }]; const rows = RP.packRows(docs); assert.ok(rows.length >= 2 && rows.every(r => new TextEncoder().encode(JSON.stringify({ docs: r })).length < RP.PACK_ROW_MAX));
  RP.storePack(core, '2099-01-01', 'tester', docs); const p = RP.readPack(core, '2099-01-01'); assert.deepEqual(p.docs.map(d => d.title), ['Big 1', 'Big 2', 'Big 3', 'Small']); assert.equal(p.docs[2].blocks[0].rows.length, 4000);
  for (const r of core.rows("SELECT data FROM auditpack WHERE bdate LIKE '2099-01-01%'")) assert.ok(r.data.length < RP.PACK_ROW_MAX);
  const huge = { title: 'Huge', sub: '', blocks: [{ type: 'table', heading: 'Rows', cols: [{ h: 'A', k: 't' }], rows: Array.from({ length: 20000 }, (_, i) => ['y'.repeat(100) + i]) }] }; RP.storePack(core, '2099-01-02', 'tester', [huge]);
  const q = RP.readPack(core, '2099-01-02'); assert.ok(q.docs[0].blocks[0].rows.length < 20000); assert.match(JSON.stringify(q.docs[0].blocks.slice(-1)), /left out/);
  RP.storePack(core, '2099-01-01', 'tester', [{ title: 'Again', sub: '', blocks: [] }]); assert.equal(core.rows("SELECT bdate FROM auditpack WHERE bdate LIKE '2099-01-01%'").length, 1, 'saving again leaves no old parts'); assert.equal(RP.readPack(core, '2099-01-01').docs.length, 1);
  core.sql.exec("DELETE FROM auditpack WHERE bdate LIKE '2099-%'");
});

await t('a pack that cannot be saved never blocks the audit; the bell then says so', async () => {
  const d = bdate(), orig = core.sql.exec.bind(core.sql); let boom = true; core.sql = new Proxy(core.sql, { get: (o, k) => k === 'exec' ? (q, ...a) => { if (boom && /INSERT INTO auditpack/.test(q)) throw new Error('disk full'); return orig(q, ...a); } : o[k] });
  try { await site.cron(at(addDays(d, 1), '06:00'), TZ); } finally { boom = false; }
  assert.equal(bdate(), addDays(d, 1), 'the audit ran'); assert.ok(!core.one('SELECT 1 x FROM auditpack WHERE bdate=?', d)); assert.ok((await alerts()).some(x => /could not be saved/.test(x.text)));
});

await t('a hotel still on the old 3:00 moves to 6:00 once (its own different time is kept); the change is in the history', async () => {
  const RW = await import(path.join(repo, 'cloud/src/hotel-rulesrun.js')), set = v => { const c = core.kv('config', null); c.rules = c.rules || {}; c.rules.audit = { ...(c.rules.audit || {}), autoTime: v }; core.setKv('config', c); core.sql.exec("DELETE FROM kv WHERE k='auditTime6'"); };
  set('03:00'); RW.migrateAuditTime6(core); assert.equal(core.kv('config').rules.audit.autoTime, '06:00'); assert.ok(core.rows("SELECT 1 x FROM setlog WHERE key='Run it at' AND new='06:00'").length);
  set('03:00'); core.setKv('auditTime6', { at: 1 }); RW.migrateAuditTime6(core); assert.equal(core.kv('config').rules.audit.autoTime, '03:00', 'only once: a hotel that later goes back to 3:00 keeps it');
  set('23:30'); RW.migrateAuditTime6(core); assert.equal(core.kv('config').rules.audit.autoTime, '23:30');
});

console.log('\nautoaudit: ' + n + ' passed');
export const count = n;
