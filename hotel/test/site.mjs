// A small stand-in for the website (cloud/src/index.js + hotel.js) that runs the real rules on node's SQLite:
// one directory (logins, hotels, master account) and one database per hotel.
import path from 'node:path'; import { DatabaseSync } from 'node:sqlite';
// `privateByDefault`: since Dec 22 2026 a new hotel is PRIVATE (the master cannot open it). The older tests are about hotels the
// seller can open, like every hotel made before that day, so for them the stand-in makes new hotels that way ("This is my own hotel",
// and a free trial marked not private). private.test.mjs passes { privateByDefault: true } and gets exactly what the website does.
export async function makeSite(repo, { privateByDefault = false } = {}) {
  const { HotelCore, addDays } = await import(path.join(repo, 'cloud/src/hotel-core.js')); const { DirectoryCore } = await import(path.join(repo, 'cloud/src/hotel-dir.js'));
  const { dnrPrepare, dnrFinish } = await import(path.join(repo, 'cloud/src/hotel-dnr.js')); const PUSH = await import(path.join(repo, 'cloud/src/hotel-push.js')); const AL = await import(path.join(repo, 'cloud/src/hotel-alerts.js'));
  const { publicHandle, renderBookPage, BOOK_HEADERS } = await import(path.join(repo, 'cloud/src/hotel-book.js')); const { runAny } = await import(path.join(repo, 'cloud/src/hotel-ai.js')); const { syncAllFeeds } = await import(path.join(repo, 'cloud/src/hotel-channels.js'));
  const HP = await import(path.join(repo, 'cloud/src/hotel-private.js')), SV = await import(path.join(repo, 'cloud/src/hotel-setupvisit.js')), SG = await import(path.join(repo, 'cloud/src/hotel-setupguide.js'));
  const CX = await import(path.join(repo, 'cloud/src/hotel-channex.js')), CXO = await import(path.join(repo, 'cloud/src/hotel-ota-channex.js')), HUB = await import(path.join(repo, 'cloud/src/hotel-channex-hub.js'));
  // like the website (Cloudflare Durable Object SQLite): at most 100 values in one question, so a report that asks about many guests at once fails here too
  const sqlOf = db => ({ exec(q, ...p) { if (p.length > 100) throw new Error('too many SQL variables (' + p.length + '; the website allows 100)'); const rows = db.prepare(q).all(...p); return { toArray: () => rows }; } });
  const mails = [], dirDb = new DatabaseSync(':memory:'), hotels = new Map();
  // a private hotel's own e-mail account (hotel.js): the same stand-in mail server, and the message says which account sent it (`own`)
  const sendOwnAccount = async (cfg, m) => { if (/bounce/.test(m.to) || /bounce/.test(cfg.user)) throw new Error('The email server refused RCPT'); mails.push({ ...m, own: cfg.user }); return true; };
  const dir = new DirectoryCore(sqlOf(dirDb), { sendMail: async (cfg, m) => { if (/bounce/.test(m.to)) throw new Error('The email server refused RCPT'); mails.push(m); return true; }, ownMail: async (id, m) => HP.sendOwn(coreOf(id), sendOwnAccount, m) });
  const site = { cardLive: new Map(), jobs: [], onJob: null, fetchFn: async () => { throw new Error('no network in tests'); }, ai: async () => { const e = new Error('The AI PC is off. Check in the usual way.'); e.off = true; throw e; }, aiCalls: [] };   // tests replace these: fetchFn gives calendar links, ai(kind, body) is the stand-in AI PC (default: switched off)
  const coreOf = id => { if (!hotels.has(id)) { const db = new DatabaseSync(':memory:'); hotels.set(id, { db, core: Object.assign(new HotelCore(sqlOf(db)), { auditClockCheck: false }) }); } return hotels.get(id).core; };
  const SA = await import(path.join(repo, 'cloud/src/hotel-supportalert.js')), dirSaid = async r => { if (r.alert && r.status === 200) site.lastAlert = await SA.send(dir, r.alert, { fcmKey: site.fcmKey || '', fetchFn: site.fetchFn, origin: 'http://localhost:' + (process.env.PORT || 8791) }); return r; };   // same as hotel.js
  const isPriv = id => (dir.hotel(id) || {}).private === true;
  const sendMails = async (id, list) => { let all = true; for (const m of list) { if (isPriv(id)) { if (!(await HP.sendOwn(coreOf(id), sendOwnAccount, m)).sent) all = false; continue; } if (coreOf(id).kv('ownmail', null) && (await HP.sendOwn(coreOf(id), sendOwnAccount, m)).sent) continue; const r = await dir.handle({ method: 'POST', path: '/internal/mail', query: {}, body: { hotel: id, ...m }, internal: true, origin: 'http://localhost:' + (process.env.PORT || 8791) }); if (r.status !== 200) all = false; } return all; };
  const dirOf = origin => async (p, method, body) => { const [pp, qs] = p.split('?'); const r = await dir.handle({ method, path: pp, query: Object.fromEntries(new URLSearchParams(qs || '')), body, internal: true, cookie: '', origin }); return { status: r.status, json: r.json }; };
  // Channex stand-in: tests put a key in site.chx.env and a mock Channex in site.chx.fetch (hotel/test/channex-mock.mjs). No key = Channex stays idle, like the real Worker.
  site.chx = { env: { CHANNEX_API_KEY: '', CHANNEX_WEBHOOK_SECRET: '', CHANNEX_BASE: '' }, fetch: async () => { throw new Error('no network in tests'); }, sleep: async () => {} };
  const chxFlags = (core, id) => { const e = CXO.envOf(site.chx.env); CXO.configure(site.chx.env); core.chxKey = !!e.key; core.chxHook = !!e.secret; core.chxStaging = CXO.isStaging(e.base); core.hotelId = id; };
  const chxDeps = (origin) => { const e = CXO.envOf(site.chx.env); CXO.configure(site.chx.env); return { client: e.key ? CXO.makeClient({ key: e.key, base: e.base, fetchFn: (a, b) => site.chx.fetch(a, b), sleep: site.chx.sleep }) : null, hasKey: !!e.key, secret: e.secret, base: e.base, origin, dir: dirOf(origin), sleep: site.chx.sleep }; };
  const chxIo = () => { const origin = 'http://localhost:' + (process.env.PORT || 8791), d = chxDeps(origin);
    const hotelDo = async (id, body) => { const core = coreOf(id); chxFlags(core, id); const meta = core.kv('chxhotel', {}); core.hotelTz = meta.tz || 'America/New_York'; core.origin = origin; return CX.hotelAct(core, d, body); };
    return { client: d.client, secret: d.secret, route: async pid => { const r = await dir.handle({ method: 'GET', path: '/internal/channex/route', query: { property: pid }, internal: true, cookie: '', origin }); return r.json; }, apply: (id, rev) => hotelDo(id, { act: 'apply', rev }), message: (id, payload) => hotelDo(id, { act: 'message', payload }) }; };
  site.chxPoll = () => HUB.pollFeed(chxIo());
  site.chxWebhook = (raw, headers, now) => HUB.handleWebhook(chxIo(), raw, headers, now);
  async function handle({ method, path: p, query, body, cookie, owner, ip, sso, ssoProved, ssoId, canAddHotel, ssoName }) {
    const origin = 'http://localhost:' + (process.env.PORT || 8791);
    if (!privateByDefault && p === '/master/hotelSave' && body && !body.id && !('own' in body)) body = { ...body, own: true };
    if (!privateByDefault && p === '/auth/trial') { const r = await dir.handle({ method, path: p, query: query || {}, body, cookie: cookie || '', origin, ip }); if (r.status === 200) { const h = dir.hotel(r.json.hotel); delete h.private; dir.saveHotel(h); } return r; }
    const sv = /^\/setupvisit\/([a-f0-9]{1,40})(\/.*)$/.exec(p);   // same as index.js + hotel.js kind 'setup'
    if (sv) {
      const d = await dir.handle({ method: 'GET', path: '/master/setupVisit', query: { hotel: sv[1] }, cookie: cookie || '', origin }); if (d.status !== 200) return d;
      const who = d.json, core = coreOf(who.hotel.id); chxFlags(core, who.hotel.id);
      return SV.handle(core, { method, path: sv[2], query: query || {}, body, me: who.user, hotel: who.hotel, origin }, { dirCall: dirOf(origin), ai: async (kind, b) => { site.aiCalls.push({ kind, hotel: who.hotel.id, body: b }); return site.ai(kind, b); }, fetchFn: site.fetchFn });
    }
    if (/^\/(auth|master|account)\//.test(p)) return dirSaid(await dir.handle({ method, path: p, query: query || {}, body, cookie: cookie || '', origin, ip, ledgerAdmin: !!owner, ssoEmail: sso || '', ssoProved: !!ssoProved, ssoId: ssoId || '', canAddHotel: !!canAddHotel, ssoName: ssoName || '' }));
    if (p === '/overview' && method === 'GET') {   // same as index.js: ask every hotel this login may open (hotel-overview.js)
      const lr = await dir.handle({ method: 'GET', path: '/auth/overview', query: {}, cookie: cookie || '', origin, internal: true }); if (lr.status !== 200) return lr;
      const OV = await import(path.join(repo, 'cloud/src/hotel-overview.js')), lite = (query || {}).lite === '1';
      try { return { status: 200, json: await OV.gather(lr.json.list, async who => { const core = coreOf(who.hotel.id); core.hotelId = who.hotel.id; return core.handle({ method: 'GET', path: '/overview/one', query: lite ? { lite: '1' } : {}, me: who.user, hotel: who.hotel, origin }); }, { ids: String((query || {}).hotels || '').split(',').map(x => x.trim()).filter(Boolean), lite }) }; }
      catch (e) { return { status: e.code || 500, json: { error: e.message } }; }
    }
    const w = await dir.handle({ method: 'GET', path: '/auth/whoami', query: {}, cookie: cookie || '', origin }); if (w.status !== 200) return w;
    if (!w.json.hotel) return { status: 400, json: { error: 'Open a hotel first.' } };
    if (w.json.hotel.trial && w.json.hotel.trial.ended && method === 'POST' && !w.json.user.master && p !== '/help/ask') return { status: 403, json: { error: 'Your free trial has ended, so Hotel Desk is read-only now.', trialEnded: true } };   // same as hotel.js
    const id = w.json.hotel.id; const core = coreOf(id); chxFlags(core, id);
    core.hotelId = id; core.cardLive = () => [...(site.cardLive.get(id) || [])]; core.cardSend = (hid, m) => { if (!(site.cardLive.get(id) || new Set()).has(hid)) return false; site.jobs.push({ hotel: id, hid, msg: m }); if (site.onJob) Promise.resolve().then(() => site.onJob(id, hid, m)); return true; };   // the Card Helper's websocket: hotel-card.js asks who is online and sends them jobs
    await dnrPrepare(core, dirOf(origin), w.json.hotel, { path: p, body });   // same as hotel.js: a recent copy of the owner group's Do Not Rent list
    core.fcmReady = !!site.fcmKey; let r = core.handle({ method, path: p, query: query || {}, body, me: w.json.user, hotel: w.json.hotel, origin });
    await AL.flush(core, { fcmKey: site.fcmKey || '', fetchFn: site.fetchFn });   // same as hotel.js: phone notifications queued by this request
    if (r.cardKick) for (const k of r.cardKick) (site.cardLive.get(id) || new Set()).delete(k);
    if (r.dnrWrite) r = await dnrFinish(core, dirOf(origin), w.json.hotel, w.json.user, r);
    await SV.noteLive(core, w.json.hotel, dirOf(origin));   // same as hotel.js
    if (r.task && r.task.kind === 'posTotals') { const em = r.task.email; delete r.task; if (r.status === 200) r.json = { ...r.json, pos: site.posTotals ? await site.posTotals(em) : [] }; }   // same as hotel.js (tests give a stand-in Ledger Desk)
    if (r.task && r.status === 200 && r.task.kind === 'push') await PUSH.prepare(core, dirOf(origin));   // same as hotel.js
    if (r.task && r.task.kind === 'push') core.fcmKey = site.fcmKey || '';
    if (r.tzWrite) { const w = r.tzWrite; delete r.tzWrite; if (r.status === 200) { const x = await dirOf(origin)('/internal/hotelTz', 'POST', { hotel: id, tz: w.tz, by: w.by }); if (x.status !== 200) return x; r.json = { ...r.json, ...SG.tzDone(core, w, w.by) }; } }   // same as hotel.js
    if (r.privWrite && r.status === 200) { const x = await dirOf(origin)('/internal/private/consent', 'POST', { hotel: id, ...r.privWrite }); delete r.privWrite; if (x.status !== 200) return x; }   // same as hotel.js
    if (r.task && r.task.kind === 'ownMailTest') { const to = r.task.to; delete r.task; const x = await HP.sendOwn(core, sendOwnAccount, { to, subject: 'Hotel Desk test e-mail', text: 'This is a test from Hotel Desk. Your hotel\'s own e-mail account is working.\n' }); if (!x.sent) return { status: 400, json: { error: x.error || 'The e-mail could not be sent.' } }; }
    const who = w.json, noAi = who.hotel.private && (who.user.master || !who.hotel.aiOk);
    if (r.task && r.status === 200) { try { r.json = { ...r.json, ...(await runAny(core, r.task, site.fetchFn, async (kind, b) => { if (noAi) { const x = new Error(HP.AI_OFF); x.code = 403; x.off = true; throw x; } site.aiCalls.push({ kind, hotel: id }); return site.ai(kind, b); }, chxDeps(origin))) }; } catch (e) { return { status: 502, json: { error: String(e && e.message || e).slice(0, 200) } }; } }
    if (r.mails && r.status === 200) { if (!(await sendMails(id, r.mails))) r.json = { ...r.json, mailSent: false, ...(who.hotel.private && !core.kv('ownmail', null) ? { mailOff: HP.NO_OWN_MAIL } : {}) }; }
    if (r.mail && r.status === 200 && who.hotel.private) { const x = await HP.sendOwn(core, sendOwnAccount, r.mail); if (!x.set) return { status: 400, json: { error: HP.NO_OWN_MAIL } }; if (!x.sent) return { status: 502, json: { error: 'The e-mail could not be sent: ' + x.error } }; }
    else if (r.mail && r.status === 200 && core.kv('ownmail', null) && (await HP.sendOwn(core, sendOwnAccount, r.mail)).sent) { /* same as hotel.js: the hotel's own e-mail account */ }
    else if (r.mail && r.status === 200) { const m = await dir.handle({ method: 'POST', path: '/internal/mail', query: {}, body: { hotel: id, ...r.mail }, internal: true, origin }); if (m.status !== 200) return m; }
    return r;
  }
  // The public side (what index.js does for /hotel/book/<slug>/... and /hotel/ical/<id>/<token>.ics). url: path + query. -> { status, json | html | raw }
  async function pub(url, { method = 'GET', body = null, ip = '1.2.3.4', origin = 'http://localhost:' + (process.env.PORT || 8791) } = {}) {
    const u = new URL(url, origin), p = u.pathname.split('/').filter(Boolean), lookup = async q => { const r = await dir.handle({ method: 'GET', path: '/internal/lookup', query: q, internal: true, cookie: '', origin }); return r.status === 200 && r.json.hotel.status === 'active' ? r.json.hotel : null; };   // `private` comes with it, as in index.js
    const ask = async (hotel, path, query, b) => { const core = coreOf(hotel.id); core.visitor = false; await dnrPrepare(core, dirOf(origin), hotel, { path: '/op', body: { op: 'resSave' } }); const r = publicHandle(core, { method, path, query, body: b, ip, origin, hotel }); if (r.task && r.status === 200 && r.task.kind === 'unifi') r.json = { ...r.json, ...(await runAny(core, r.task, site.fetchFn, null)) }; await AL.flush(core, { fcmKey: site.fcmKey || '', fetchFn: site.fetchFn }); await SV.noteLive(core, hotel, dirOf(origin)); const mailed = await sendMails(hotel.id, r.mails || []); if (r.json && mailed === false) r.json = { ...r.json, mailSent: false }; return r; };
    if (p[1] === 'ical') { const m = /^([a-f0-9]{36})\.ics$/.exec(p[3] || ''); const hotel = m && await lookup({ id: p[2] }); if (!hotel) return { status: 404, json: { error: 'Not found' } }; return ask(hotel, '/pub/ical', { token: m[1] }); }
    const hotel = await lookup({ slug: p[2] }); if (!hotel) return { status: 404, json: { error: 'That booking page is not available.' } };
    if (!p[3]) { const r = await ask(hotel, '/pub/info', Object.fromEntries(u.searchParams)); return r.status === 200 ? { status: 200, html: renderBookPage(r.json), headers: BOOK_HEADERS } : { status: 404, json: r.json }; }
    if (p[3] === 'img') return ask(hotel, '/pub/img', { id: p[4] });
    if (p[3] === 'api' && hotel.trialEnded && method === 'POST') return { status: 403, json: { error: 'Online booking is not available for this hotel right now. Please call the hotel.' } };   // same as hotel.js
    if (p[3] === 'api') return ask(hotel, '/pub/' + p[4], Object.fromEntries(u.searchParams), body);
    return { status: 404, json: { error: 'Not found' } };
  }
  // The 15-minute timer (hotel.js, cron): calendar links, then the hotel's own timed rules. `ms` pretends it is another time; mails go through the directory like the real thing.
  const cron = async (ms, tz) => { const done = []; for (const [id, h] of hotels) { if (!h.core.kv('config', null)) continue; if ((dir.hotel(id) || {}).status === 'deleted') continue;   /* same as the real timer: a hotel in Deleted hotels is not in the directory's list, so nothing runs for it */ h.core.origin = 'http://localhost:' + (process.env.PORT || 8791); await syncAllFeeds(h.core, h.core.cfg(), site.fetchFn); chxFlags(h.core, id); try { await CX.tick(h.core, chxDeps(h.core.origin), { id, name: h.core.cfg().name, tz: tz || 'America/New_York', private: isPriv(id) }); } catch (e) { /* tried again next time */ } const t = h.core.cronTick({ id, tz: tz || 'America/New_York', private: isPriv(id) }, ms); await AL.flush(h.core, { fcmKey: site.fcmKey || '', fetchFn: site.fetchFn, now: ms }); await sendMails(id, t.mails); await SV.noteLive(h.core, dir.hotel(id), dirOf(h.core.origin)); done.push(...t.done); } return done; };
  // The helper's own door (hotel.js kind 'card'): pair with a code, connect with a token, send a message.
  const CARD = await import(path.join(repo, 'cloud/src/hotel-card.js'));
  const helperCore = id => { const c = coreOf(id); c.hotelId = id; return c; };
  const helper = {
    pair: (code, name) => { const m = /^([a-f0-9]{18})-/.exec(String(code).toLowerCase()); if (!m) return { status: 404, json: { error: 'Not found.' } }; try { return { status: 200, json: { ok: true, ...CARD.pairClaim(helperCore(m[1]), code, name) } }; } catch (e) { return { status: e.code || 500, json: { error: e.message } }; } },
    connect: token => { const id = String(token).slice(0, 18); if (!hotels.has(id)) return null; const h = CARD.helperAuth(helperCore(id), token); if (!h) return null; if (!site.cardLive.has(id)) site.cardLive.set(id, new Set()); site.cardLive.get(id).add(h.id); return { hotel: id, id: h.id, name: h.name }; },
    drop: h => { (site.cardLive.get(h.hotel) || new Set()).delete(h.id); },
    send: (h, m) => { const core = helperCore(h.hotel); core.cardLive = () => [...(site.cardLive.get(h.hotel) || [])]; core.cardSend = (hid, x) => { if (!(site.cardLive.get(h.hotel) || new Set()).has(hid)) return false; site.jobs.push({ hotel: h.hotel, hid, msg: x }); if (site.onJob) Promise.resolve().then(() => site.onJob(h.hotel, hid, x)); return true; }; return CARD.onHelperMessage(core, { id: h.id, name: h.name }, m); }
  };
  // The timer's sweep of the Deleted hotels bin (index.js hotelCron, then hotel.js wipes each hotel's own data): -> the ids that were erased
  const sweep = async () => { const r = await dir.handle({ method: 'POST', path: '/internal/binSweep', query: {}, body: {}, internal: true, cookie: '', origin: 'http://localhost:' + (process.env.PORT || 8791) }); for (const id of r.json.wipes || []) hotels.delete(id); return r.json.wipes || []; };
  return Object.assign(site, { dir, sweep, chxDeps, chxIo, helper, handle, pub, cron, mails, dirDb, hotels, addDays, coreOf });
}
