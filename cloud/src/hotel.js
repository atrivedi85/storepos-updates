// Hotel Desk on trivedipos.com/hotel. One Durable Object class, used two ways:
//   the object named "directory" keeps the hotels we sell to, every login and the master account (hotel-dir.js)
//   the object named "h:<hotel id>" keeps one hotel's rooms, reservations and folios (hotel-core.js)
// index.js decides which one a request goes to and says so in the x-hd-kind header (browsers cannot set x-hd-* headers:
// index.js removes them from every incoming request).
import { weatherGet } from './hotel-weather.js';
import { moneyByDay } from './hotel-money.js';
import { groceryByDay } from './hotel-grocery.js';
import { prepare as pushPrepare } from './hotel-push.js';
import * as SA from './hotel-supportalert.js';
import { DurableObject } from 'cloudflare:workers';
import { HotelCore } from './hotel-core.js';
import { DirectoryCore } from './hotel-dir.js';
import { _test as ledgerCrypto, sendMail } from './ledger.js';
import { publicHandle } from './hotel-book.js';
import * as UF from './hotel-unifi.js';
import { runAny, viaLedger } from './hotel-ai.js';
import { lookup as aiLookup } from './hotel-assist.js';
import { syncAllFeeds } from './hotel-channels.js';
import { dnrPrepare, dnrFinish } from './hotel-dnr.js';
import * as CARD from './hotel-card.js';
import { exportAsks } from './hotel-train.js';
import { exportReplies } from './hotel-reply.js';
import * as CX from './hotel-channex.js';
import * as CXO from './hotel-ota-channex.js';
import * as AL from './hotel-alerts.js';
import * as HP from './hotel-private.js';
import * as SV from './hotel-setupvisit.js';
import * as SG from './hotel-setupguide.js';

const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' };
const RAW_SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
const outRaw = (status, raw) => { const h = new Headers(RAW_SEC); h.set('Content-Type', raw.type); h.set('Cache-Control', raw.cache || 'no-store'); return new Response(raw.bytes || raw.body, { status, headers: h }); };
const out = (status, json, cookie) => { const h = new Headers(SEC); if (cookie) h.set('Set-Cookie', cookie); return new Response(JSON.stringify(json), { status, headers: h }); };

export class Hotel extends DurableObject {
  // Store POS daily totals for the Learning Center: only the stores this e-mail owns or manages (Ledger Desk decides). null = could not ask.
  async posTotals(email) {
    try { const r = await this.env.LEDGER.get(this.env.LEDGER.idFromName('main')).fetch(new Request('https://ledger/api/pos/internal/store-totals?email=' + encodeURIComponent(email), { headers: { 'x-ld': '1' } })); const j = await r.json(); return Array.isArray(j.stores) ? j.stores : []; }
    catch (e) { return null; }
  }
  // Every request, and the 15-minute timer: afterwards send what the phone notifications (hotel-alerts.js) queued, without making the person wait for it.
  async fetch(req) {
    try { return await this.fetchInner(req); } finally { this.sendAlerts(); }
  }
  sendAlerts() {
    try {
      const core = this.core; if (!core || !core.outbox || !core.outbox.length) return;
      const job = AL.flush(core, { fcmKey: (this.env && this.env.HOTEL_FCM_KEY) || '', fetchFn: (a, b) => fetch(a, b) }); try { this.ctx.waitUntil(job); } catch (e) { /* it still runs */ }
    } catch (e) { /* a notification never stops the hotel */ }
  }
  async fetchInner(req) {
    const u = new URL(req.url); let body = null; CXO.configure(this.env);
    if (req.method === 'POST') {
      // Browsers send an Origin on POST: only this website may post here.
      const o = req.headers.get('Origin'); if (o && new URL(o).host !== u.host) return out(403, { error: 'Not allowed.' });
      const t = await req.text(); if (t.length > (/\/op$/.test(u.pathname) && /^\{"op":"restore/.test(t) ? 40e6 : /\/voice\/transcribe$/.test(u.pathname) ? 8e6 : 2e6)) return out(413, { error: 'Too big.' });   // a backup to restore may be large
      try { body = t ? JSON.parse(t) : {}; } catch (e) { return out(400, { error: 'Bad request.' }); }
    } else if (req.method !== 'GET') return out(405, { error: 'Not allowed.' });
    const base = { method: req.method, path: u.pathname.replace(/^\/hotel\/api/, ''), query: Object.fromEntries(u.searchParams), body };
    const kind = req.headers.get('x-hd-kind');
    if (kind === 'setup') {   // setup help: the master's set-up chat for a private hotel he has not opened (index.js asked the directory just now)
      let who = null; try { who = JSON.parse(decodeURIComponent(req.headers.get('x-hd-who') || '')); } catch (e) { /* none */ }
      if (!who || !who.user || !who.user.master || !who.hotel || !who.hotel.private) return out(403, { error: 'Not allowed.' });
      this.core = this.core || new HotelCore(this.ctx.storage.sql); this.chxFlags(this.core);
      const r = await SV.handle(this.core, { ...base, me: who.user, hotel: who.hotel, origin: u.origin }, { dirCall: this.dirCall(u), ai: viaLedger(this.env, who.hotel.id), fetchFn: (a, b) => fetch(a, b) });
      this.chxAlarm(); return out(r.status, r.json);
    }
    if (kind === 'pub' || kind === 'cron') {   // the public booking page, calendar links and the 15-minute timer (index.js sets these headers; browsers cannot)
      let hotel = null; try { hotel = JSON.parse(decodeURIComponent(req.headers.get('x-hd-hotel') || '')); } catch (e) { /* none */ }
      if (!hotel || !hotel.id) return out(400, { error: 'Not found.' });
      this.core = this.core || new HotelCore(this.ctx.storage.sql); this.core.origin = u.origin; this.core.hotelSlug = hotel.slug || this.core.hotelSlug;
      if (kind === 'cron') {
        // Each step on its own: a calendar link or the shared Do Not Rent list that fails must never stop the hotel's timed rules (the automatic night audit above all).
        try { await dnrPrepare(this.core, this.dirCall(u), hotel, { path: '/cron' }); } catch (e) { /* the next run tries again */ }   // a hotel nobody opens still moves its old Do Not Rent entries into the shared list
        if (!this.core.kv('config', null)) return out(200, { skipped: true });
        this.core.hotelTz = hotel.tz || 'America/New_York'; let r = []; try { r = await syncAllFeeds(this.core, this.core.cfg(), (a, b) => fetch(a, b)); } catch (e) { /* calendar links are not allowed to stop the timer */ }
        this.chxFlags(this.core); try { await CX.tick(this.core, this.chxDeps(u), hotel); } catch (e) { /* Channex is tried again in 15 minutes */ }   // Channex: send what is waiting, a full send after the night audit, read guest messages
        const t = this.core.cronTick(hotel); if (t.mails.length) { try { await this.sendMails(u, hotel.id, t.mails, hotel.private); } catch (e) { /* mail trouble is not an audit problem */ } }   // the hotel's own timed rules (release at 6 pm, automatic night audit, reminders, data clean-up)
        if (t.pushes && t.pushes.length) { try { await pushPrepare(this.core, this.dirCall(u)); this.core.fcmKey = (this.env && this.env.HOTEL_FCM_KEY) || ''; this.core.hotelName = hotel.name || this.core.hotelName; for (const p of t.pushes) { try { await runAny(this.core, { kind: 'push', ...p }, (a, b) => fetch(a, b)); } catch (e) { /* one push failing is fine */ } } } catch (e) { /* no notifications this run */ } }   // the every-3-hour "room owes money" phone reminder (hotel-rulesrun.js owesJob)
        try { await UF.renewDue(this.core, (a, b) => fetch(a, b)); } catch (e) { /* UniFi is tried again in 15 minutes */ }   // extended stays get a new Wi-Fi code
        await SV.noteLive(this.core, hotel, this.dirCall(u));
        this.chxAlarm(); return out(200, { feeds: r.length, jobs: t.done });
      }
      if (hotel.trialEnded && req.method === 'POST') return out(403, { error: 'Online booking is not available for this hotel right now. Please call the hotel.' });   // a free trial that ended: no new bookings from the public page
      this.core.visitor = false; await dnrPrepare(this.core, this.dirCall(u), hotel, { path: '/op', body: { op: 'resSave' } });   // the booking page must not book a guest who is on the shared Do Not Rent list
      const r = publicHandle(this.core, { ...base, ip: req.headers.get('x-hd-ip') || '', origin: u.origin, hotel });
      // UniFi's own sign-in page (External Authorization) waits only a few seconds for our yes: answer it at once and let the device on right after
      // (owner, Dec 16: the guest was let on but the page said "could not be verified" because the answer came too late).
      if (r.task && r.status === 200 && r.task.kind === 'unifi' && r.task.ext) { const job = UF.run(this.core, r.task, (x, y) => fetch(x, y)).catch(() => null); try { this.ctx.waitUntil(job); } catch (e) { /* the job still runs */ } }
      else if (r.task && r.status === 200 && r.task.kind === 'unifi') { try { r.json = { ...r.json, ...(await UF.run(this.core, r.task, (x, y) => fetch(x, y))) }; } catch (e) { r.json = { ok: false, error: 'The Wi-Fi did not answer. Ask the front desk.' }; } }   // the Wi-Fi sign-in page (hotel-unifi.js)
      await SV.noteLive(this.core, hotel, this.dirCall(u));
      const mailed = await this.sendMails(u, hotel.id, r.mails || (r.mail ? [r.mail] : []), hotel.private);
      if (r.raw) return outRaw(r.status, r.raw);
      return out(r.status, mailed === false ? { ...r.json, mailSent: false } : r.json);
    }
    if (kind === 'card') {   // the Hotel Desk Card Helper on the front-desk PC: it has no sign-in, only a one-time pairing code and then its own device token (index.js checked the hotel exists)
      let hotel = null; try { hotel = JSON.parse(decodeURIComponent(req.headers.get('x-hd-hotel') || '')); } catch (e) { /* none */ }
      if (!hotel || !hotel.id) return out(400, { error: 'Not found.' });
      this.core = this.core || new HotelCore(this.ctx.storage.sql); this.core.hotelId = hotel.id;
      try {
        if (u.pathname === '/hotel/cardhelper/pair' && req.method === 'POST') return out(200, { ok: true, ...CARD.pairClaim(this.core, body.code, body.name) });
        if (u.pathname === '/hotel/cardhelper/ws') {
          if (req.headers.get('Upgrade') !== 'websocket') return out(426, { error: 'WebSocket expected.' });
          const h = CARD.helperAuth(this.core, u.searchParams.get('token') || ''); if (!h) return out(403, { error: 'This helper is not paired (or was removed). Pair it again in Hotel Desk, Setup, Card Terminal.' });
          for (const w of this.ctx.getWebSockets('hid:' + h.id)) { try { w.close(4000, 'Another copy of this helper connected'); } catch (e) { /* gone */ } }
          const [client, server] = Object.values(new WebSocketPair()); this.ctx.acceptWebSocket(server, ['card', 'hid:' + h.id]); server.serializeAttachment({ hid: h.id, hotel: hotel.id });
          CARD.helperSeen(this.core, h.id);
          return new Response(null, { status: 101, webSocket: client });
        }
      } catch (e) { return out(typeof e.code === 'number' ? e.code : 500, { error: typeof e.code === 'number' ? e.message : 'Something went wrong on the server.' }); }
      return out(404, { error: 'Not found.' });
    }
    if (kind === 'money') {   // Back Office (cloud/src/office.js, inside Ledger): money in per business day, numbers only (hotel-money.js). index.js removes every x-hd-* header a browser sends.
      if (u.pathname !== '/hotel/api/money' || req.method !== 'GET') return out(404, { error: 'Not found.' });
      this.core = this.core || new HotelCore(this.ctx.storage.sql);
      const r = moneyByDay(this.core, u.searchParams.get('from'), u.searchParams.get('to')); return out(r.ok ? 200 : 400, r);
    }
    if (kind === 'grocery') {   // Back Office Grocery tab (cloud/src/office.js, inside Ledger): grocery cash collected per business day, numbers only (hotel-grocery.js). Kept apart from the hotel cash feed above. index.js removes every x-hd-* header a browser sends.
      if (u.pathname !== '/hotel/api/grocery' || req.method !== 'GET') return out(404, { error: 'Not found.' });
      this.core = this.core || new HotelCore(this.ctx.storage.sql);
      const r = groceryByDay(this.core, u.searchParams.get('from'), u.searchParams.get('to')); return out(r.ok ? 200 : 400, r);
    }
    if (kind === 'train') {   // the masked "what staff asked" list for the owner's AI PC (hotel-train.js). Only ledger.js asks; index.js removes every x-hd-* header a browser sends.
      if (u.pathname !== '/hotel/api/train' || req.method !== 'GET') return out(404, { error: 'Not found.' });
      this.core = this.core || new HotelCore(this.ctx.storage.sql);
      return out(200, u.searchParams.get('kind') === 'replies' ? { rows: exportReplies(this.core) } : { rows: exportAsks(this.core) });   // replies: masked guest message -> desk reply pairs (hotel-reply.js)
    }
    if (kind === 'aiq') {   // TrivediAI app connections (cloud/src/ai-apps.js, inside Ledger): ONE read-only lookup as the person who asked, short plain text back (hotel-assist.js lookup). Nothing is written or logged. index.js removes every x-hd-* header a browser sends.
      if (req.headers.get('x-hd-internal') !== '1' || u.pathname !== '/hotel/api/aiq' || req.method !== 'POST') return out(404, { error: 'Not found.' });
      this.core = this.core || new HotelCore(this.ctx.storage.sql);
      try { const x = body || {}, user = x.user && typeof x.user === 'object' ? x.user : {}; return out(200, { ok: true, ...aiLookup(this.core, { username: String(user.username || '').slice(0, 120), role: String(user.role || ''), master: user.role === 'master', name: String(user.name || '').slice(0, 80) }, String(x.tool || ''), x.params) }); }
      catch (e) { return out(typeof e.code === 'number' ? e.code : 500, { error: typeof e.code === 'number' ? e.message : 'Hotel Desk could not answer that.' }); }
    }
    if (kind === 'chx') {   // Channex hands us a booking or a guest message (hotel-channex-hub.js). Only our own Worker sends this (index.js removes every x-hd-* header a browser sends).
      if (req.headers.get('x-hd-internal') !== '1' || u.pathname !== '/hotel/api/channex' || req.method !== 'POST') return out(404, { error: 'Not found.' });
      let hotel = null; try { hotel = JSON.parse(decodeURIComponent(req.headers.get('x-hd-hotel') || '')); } catch (e) { /* none */ }
      if (!hotel || !hotel.id) return out(400, { error: 'Not found.' });
      this.core = this.core || new HotelCore(this.ctx.storage.sql); if (!this.core.kv('config', null)) return out(200, { ok: true, skipped: 'no hotel' });
      const meta = this.core.kv('chxhotel', {}); this.core.hotelId = hotel.id; this.core.hotelTz = meta.tz || this.core.hotelTz || 'America/New_York'; this.core.origin = u.origin; this.chxFlags(this.core);
      const r = await CX.hotelAct(this.core, this.chxDeps(u), body || {}); this.chxAlarm(); return out(200, r);
    }
    if (kind === 'ownmail') {   // only the directory: send a sign-in e-mail with this private hotel's own account (the account never leaves this object)
      if (req.headers.get('x-hd-internal') !== '1' || u.pathname !== '/hotel/api/ownmail' || req.method !== 'POST') return out(404, { error: 'Not found.' });
      this.core = this.core || new HotelCore(this.ctx.storage.sql); return out(200, await HP.sendOwn(this.core, sendMail, body || {}));
    }
    if (kind === 'wipe') {   // only the directory sends this, after the master deleted the hotel (index.js removes every x-hd-* header a browser sends)
      if (req.headers.get('x-hd-internal') !== '1' || u.pathname !== '/hotel/api/wipe') return out(404, { error: 'Not found.' });
      await this.ctx.storage.deleteAll(); this.core = null; return out(200, { ok: true });
    }
    if (kind === 'dir') {
      this.dir = this.dir || new DirectoryCore(this.ctx.storage.sql, { scrypt: ledgerCrypto.scrypt64, sendMail,
        ownMail: async (id, m) => (await this.env.HOTEL.get(this.env.HOTEL.idFromName('h:' + id)).fetch(new Request(u.origin + '/hotel/api/ownmail', { method: 'POST', headers: { 'x-hd-kind': 'ownmail', 'x-hd-internal': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(m) }))).json() });
      const r = await this.dir.handle({ ...base, cookie: req.headers.get('cookie') || '', origin: u.origin, ledgerAdmin: req.headers.get('x-hd-owner') === '1', ssoEmail: req.headers.get('x-hd-sso') || '', ssoProved: req.headers.get('x-hd-sso-proved') === '1', ssoId: req.headers.get('x-hd-sso-id') || '', canAddHotel: req.headers.get('x-hd-own') === '1', ssoName: req.headers.get('x-hd-sso-name') || '', internal: req.headers.get('x-hd-internal') === '1', ip: req.headers.get('cf-connecting-ip') || '' });
      if (r.json && Array.isArray(r.json.wipes)) {   // the timer's sweep of the Deleted hotels bin: hotels kept 180 days are wiped now (see /internal/binSweep)
        const ids = r.json.wipes; delete r.json.wipes; r.json.wiped = 0;
        for (const id of ids) { try { await this.env.HOTEL.get(this.env.HOTEL.idFromName('h:' + id)).fetch(new Request(u.origin + '/hotel/api/wipe', { method: 'POST', headers: { 'x-hd-kind': 'wipe', 'x-hd-internal': '1' } })); r.json.wiped++; } catch (e) { /* tried again? no: the record is gone, so the next sweep cannot; the data stays unreachable */ } }
      }
      if (r.json && r.json.wipe) {   // erased for good (Erase now, /master/binErase): its own stored data is wiped too
        const id = r.json.wipe; delete r.json.wipe; try { await this.env.HOTEL.get(this.env.HOTEL.idFromName('h:' + id)).fetch(new Request(u.origin + '/hotel/api/wipe', { method: 'POST', headers: { 'x-hd-kind': 'wipe', 'x-hd-internal': '1' } })); r.json.wiped = true; } catch (e) { r.json.wiped = false; }
      }
      if (r.alert && r.status === 200) { const job = SA.send(this.dir, r.alert, { fcmKey: (this.env && this.env.HOTEL_FCM_KEY) || '', fetchFn: (a, b) => fetch(a, b), origin: u.origin }); try { this.ctx.waitUntil(job); } catch (e) { /* it still runs */ } }   // a private hotel let support in: tell the master (hotel-supportalert.js)
      return out(r.status, r.json, r.cookie);
    }
    let who = null; try { who = JSON.parse(decodeURIComponent(req.headers.get('x-hd-who') || '')); } catch (e) { /* not signed in */ }
    if (!who || !who.user || !who.hotel) return out(401, { error: 'Please sign in.' });
    // A free trial that ended (hotel-dir.js trialOf): the hotel can still be looked at, but nothing can be changed until the master turns it on for good.
    if (who.hotel.trial && who.hotel.trial.ended && req.method === 'POST' && !who.user.master && !u.pathname.endsWith('/help/ask')) return out(403, { error: 'Your free trial has ended, so Hotel Desk is read-only now. You can still look at everything. To keep using it, contact us' + (who.hotel.contact ? ' at ' + who.hotel.contact : '') + '.', trialEnded: true });
    this.core = this.core || new HotelCore(this.ctx.storage.sql); this.chxFlags(this.core); this.core.fcmReady = !!(this.env && this.env.HOTEL_FCM_KEY);
    this.cardWire();
    await dnrPrepare(this.core, this.dirCall(u), who.hotel, base);   // a recent copy of the owner group's Do Not Rent list (hotel-dnr.js)
    let r = this.core.handle({ ...base, me: who.user, hotel: who.hotel, origin: u.origin });
    if (r.cardKick) for (const id of r.cardKick) for (const w of this.ctx.getWebSockets('hid:' + id)) { try { w.close(4001, 'This helper was removed in Hotel Desk'); } catch (e) { /* gone */ } }
    if (r.dnrWrite) r = await dnrFinish(this.core, this.dirCall(u), who.hotel, who.user, r);
    await SV.noteLive(this.core, who.hotel, this.dirCall(u));   // the first reservation or check-in: the hotel is live, setup help closes
    if (r.task && r.task.kind === 'weather') { delete r.task; if (r.status === 200) { try { r.json = await weatherGet(this.core, (x, y) => fetch(x, y)); } catch (e) { r.json = { ok: false, why: 'down' }; } } }   // Home weather (hotel-weather.js)
    if (r.task && r.task.kind === 'posTotals') { const em = r.task.email; delete r.task; if (r.status === 200) r.json = { ...r.json, pos: await this.posTotals(em) }; }   // Learning Center: Store POS daily totals (pos.js store-totals)
    if (r.task && r.status === 200 && r.task.kind === 'push') { try { await pushPrepare(this.core, this.dirCall(u)); } catch (e) { /* no notifications this time */ } }
    if (r.task && r.task.kind === 'push') this.core.fcmKey = (this.env && this.env.HOTEL_FCM_KEY) || '';   // phone/tablet apps (Firebase); read for this request only   // Staff Chat notifications: the shared sending key (hotel-push.js)
    if (r.tzWrite) { const w = r.tzWrite; delete r.tzWrite; if (r.status === 200) { const x = await this.dirCall(u)('/internal/hotelTz', 'POST', { hotel: who.hotel.id, tz: w.tz, by: w.by }); if (x.status !== 200) return out(x.status, x.json); r.json = { ...r.json, ...SG.tzDone(this.core, w, w.by) }; } }   // set-up guide: a new time zone, checked by the hotel first (hotel-setupguide.js)
    if (r.privWrite && r.status === 200) { const x = await this.dirCall(u)('/internal/private/consent', 'POST', { hotel: who.hotel.id, ...r.privWrite }); delete r.privWrite; if (x.status !== 200) return out(x.status, x.json); }
    if (r.task && r.task.kind === 'ownMailTest') { const to = r.task.to; delete r.task; const x = await HP.sendOwn(this.core, sendMail, { to, subject: 'Hotel Desk test e-mail', text: 'This is a test from Hotel Desk. Your hotel\'s own e-mail account is working.\n' }); if (!x.sent) return out(400, { error: x.error || 'The e-mail could not be sent.' }); }
    // a private hotel without the owner's OK never reaches the AI PC, whatever route asked (hotel-private.js refuses the known ones first)
    const ai = who.hotel.private && (who.user.master || !who.hotel.aiOk) ? async () => { const x = new Error(HP.AI_OFF); x.code = 403; x.off = true; throw x; } : viaLedger(this.env, who.hotel.id);
    if (r.task && r.status === 200) { try { r.json = { ...r.json, ...(await runAny(this.core, r.task, (a, b) => fetch(a, b), ai, this.chxDeps(u))) }; } catch (e) { return out(502, { error: String(e && e.message || e).slice(0, 200) }); } }   // fetching calendars and the like
    try { if (!this.core.kv('chxhotel', null) && CX.cxGet(this.core).on) this.core.setKv('chxhotel', { id: who.hotel.id, name: who.hotel.name, tz: who.hotel.tz, slug: who.hotel.slug, origin: u.origin }); } catch (e) { /* the 15-minute timer sets it */ }   // a hotel just switched on: quick sends work before its first 15-minute run
    this.chxAlarm();   // a change that Channex must hear about: send it a few seconds from now (and the 15-minute timer is the backstop)
    if (r.mails && r.status === 200) { const sent = await this.sendMails(u, who.hotel.id, r.mails, who.hotel.private); if (sent === false) r.json = { ...r.json, mailSent: false, ...(who.hotel.private && !this.core.kv('ownmail', null) ? { mailOff: HP.NO_OWN_MAIL } : {}) }; }
    if (r.mail && r.status === 200 && who.hotel.private) {   // a private hotel: only its own e-mail account
      const x = await HP.sendOwn(this.core, sendMail, r.mail); if (!x.set) return out(400, { error: HP.NO_OWN_MAIL }); if (!x.sent) return out(502, { error: 'The e-mail could not be sent: ' + x.error });
    } else if (r.mail && r.status === 200 && this.core.kv('ownmail', null) && (await HP.sendOwn(this.core, sendMail, r.mail)).sent) { /* sent from this hotel's own e-mail account */
    } else if (r.mail && r.status === 200) {   // guest e-mails (confirmation, folio) go out through the directory's e-mail account
      try { const m = await this.env.HOTEL.get(this.env.HOTEL.idFromName('directory')).fetch(new Request(u.origin + '/hotel/api/internal/mail', { method: 'POST', headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ hotel: who.hotel.id, ...r.mail }) })); const j = await m.json(); if (!m.ok) return out(m.status, j); }
      catch (e) { return out(502, { error: 'The e-mail could not be sent. Try again.' }); }
    }
    return out(r.status, r.json);
  }
  // Channex (hotel-channex.js): what the screens need to know (no secret), the helpers the module works with, and the short-delay send after a change.
  chxFlags(core) { const e = CXO.envOf(this.env); core.chxKey = !!e.key; core.chxHook = !!e.secret; core.chxStaging = CXO.isStaging(e.base); }
  chxDeps(u) { const e = CXO.envOf(this.env); return { client: e.key ? CXO.makeClient({ key: e.key, base: e.base, fetchFn: (a, b) => fetch(a, b) }) : null, hasKey: !!e.key, secret: e.secret, base: e.base, origin: u.origin, dir: this.dirCall(u) }; }
  chxAlarm() { try { if (this.core && this.env.CHANNEX_API_KEY && CX.wantSend(this.core)) this.ctx.storage.getAlarm().then(a => { if (!a) return this.ctx.storage.setAlarm(Date.now() + 15000); }).catch(() => {}); } catch (e) { /* the 15-minute timer sends it */ } }
  async alarm() { try { await this.alarmInner(); } finally { this.sendAlerts(); } }
  async alarmInner() {
    CXO.configure(this.env); this.core = this.core || new HotelCore(this.ctx.storage.sql); const meta = this.core.kv('chxhotel', null); if (!meta || !this.core.kv('config', null)) return;
    this.core.hotelId = meta.id; this.core.hotelTz = meta.tz || 'America/New_York'; this.core.origin = meta.origin || 'https://trivedipos.com'; this.chxFlags(this.core);
    // A hotel in Deleted hotels (or erased) sends nothing to Channex: ask the directory before sending, and stop the timer if it is not switched on.
    try { const d = await this.dirCall(new URL(this.core.origin))('/internal/lookup?id=' + encodeURIComponent(meta.id), 'GET'); if (d.status === 404 || (d.json && d.json.hotel && d.json.hotel.status === 'deleted')) return; } catch (e) { /* the directory did not answer: carry on as before */ }
    let r = null; try { r = await CX.sendNow(this.core, this.chxDeps(new URL(this.core.origin))); } catch (e) { r = null; }
    const att = (this.core.kv('chxalarm', { n: 0 }).n || 0) + 1; if (CX.wantSend(this.core) && att < 6) { this.core.setKv('chxalarm', { n: att }); await this.ctx.storage.setAlarm(Date.now() + 65000); } else this.core.setKv('chxalarm', { n: 0 });   // waiting for Channex's 10-a-minute limit, or a failed send: a few more tries, then the 15-minute timer
  }
  // Card Helper websockets (hibernating): what the card rules need to know about them and to say to them
  cardWire() {
    this.core.cardLive = () => this.ctx.getWebSockets('card').map(w => { try { return (w.deserializeAttachment() || {}).hid; } catch (e) { return null; } }).filter(Boolean);
    this.core.cardSend = (hid, m) => { const w = this.ctx.getWebSockets('hid:' + hid)[0]; if (!w) return false; try { w.send(JSON.stringify(m)); return true; } catch (e) { return false; } };
  }
  async webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch (e) { return; }
    const att = ws.deserializeAttachment() || {}; if (!att.hid) return;
    this.core = this.core || new HotelCore(this.ctx.storage.sql); this.core.hotelId = att.hotel || this.core.hotelId; this.cardWire();
    const h = ((this.core.kv('cardsecrets', null) || {}).helpers || []).find(x => x.id === att.hid);
    if (!h) { try { ws.close(4001, 'This helper was removed in Hotel Desk'); } catch (e) { /* gone */ } return; }
    let outMsgs = []; try { outMsgs = CARD.onHelperMessage(this.core, { id: h.id, name: h.name }, m); } catch (e) { outMsgs = []; }
    for (const x of outMsgs) { try { ws.send(JSON.stringify(x)); } catch (e) { /* gone */ } }
  }
  async webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch (e) { /* closed */ } }
  // Asks the directory object (hotel-dir.js) something, for our own hotel logic: (path, method, body) -> { status, json }
  dirCall(u) {
    return async (path, method, body) => {
      const x = await this.env.HOTEL.get(this.env.HOTEL.idFromName('directory')).fetch(new Request(u.origin + '/hotel/api' + path, { method, headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1', 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body || {}) } : {}) }));
      return { status: x.status, json: await x.json() };
    };
  }
  // Guest e-mails from the booking page and the request inbox. Best effort: a booking is not undone because an e-mail failed (the answer says mailSent:false).
  async sendMails(u, hotelId, list, priv) {
    let all = true;
    for (const m of list) {
      if (priv) { if (!(await HP.sendOwn(this.core, sendMail, m)).sent) all = false; continue; }   // a private hotel never uses the shared account
      if (this.core.kv('ownmail', null) && (await HP.sendOwn(this.core, sendMail, m)).sent) continue;   // a hotel with its own e-mail account sends from it; the shared account only if that fails
      try { const x = await this.env.HOTEL.get(this.env.HOTEL.idFromName('directory')).fetch(new Request(u.origin + '/hotel/api/internal/mail', { method: 'POST', headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ hotel: hotelId, ...m }) })); if (!x.ok) all = false; }
      catch (e) { all = false; }
    }
    return all;
  }
}
