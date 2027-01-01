// Hotel Desk: tells the master (support) at once when the owner of a private hotel lets support in (owner asked, Jan 1 2027).
//   - An alert on the phones / browsers where the master turned it on (the Hotels page, "Alert my phone"), and always an e-mail to the master's own login address.
//   - It says only the hotel's name, how long, and until when. Nothing from inside the hotel.
//   - It lives in the DIRECTORY object (hotel-dir.js), because the master is not inside a hotel. The phones are kept in the directory's own chatsub table (hotel-push.js).
//   - It opens nothing and allows nothing: the let-in rules are in hotel-dir.js and hotel-private.js. An alert that fails never stops the owner.
import { TABLES, saveSub, dropSub, deliver, prepare, okEndpoint, fcmCfg } from './hotel-push.js';
const MAX = 10;
const ready = dir => { if (!dir.saReady) { for (const q of TABLES) dir.sql.exec(q); dir.saReady = true; } };
const masters = dir => dir.rows("SELECT data FROM d_users WHERE hotel=''").map(r => JSON.parse(r.data)).filter(u => u.role === 'master' && !u.disabled);
const mine = (dir, email) => dir.rows('SELECT * FROM chatsub WHERE user=? ORDER BY at DESC LIMIT ' + MAX, email);
const count = l => ({ phones: l.filter(s => s.endpoint.startsWith('fcm:')).length, browsers: l.filter(s => !s.endpoint.startsWith('fcm:')).length });
// The sending key is the one every hotel uses; the directory keeps it, so it asks itself.
const key = async dir => { await prepare(dir, async (p, m, body) => dir.route({ path: p, method: m, body, internal: true, query: {}, cookie: '', origin: '' })); const r = dir.one("SELECT v FROM chatpush WHERE k='vapid'"); return r ? JSON.parse(r.v).pub : ''; };

// POST /master/phone (hotel-dir.js lets only the master come here). -> json, or { error, code }
export async function phone(dir, me, b) {
  ready(dir); const act = String(b.act || 'state'), now = Date.now();
  if (act === 'on') { if (!saveSub(dir, me.email, b.sub, now)) return { code: 400, error: 'This phone or browser could not be added.' }; for (const s of dir.rows('SELECT endpoint FROM chatsub WHERE user=? ORDER BY at DESC LIMIT 100 OFFSET ' + MAX, me.email)) dropSub(dir, s.endpoint); }
  else if (act === 'off') { const e = String(b.endpoint || ''); if (e.startsWith('fcm:') || okEndpoint(e)) dir.sql.exec('DELETE FROM chatsub WHERE endpoint=? AND user=?', e, me.email); }
  else if (act === 'test') return { ok: true, ...count(mine(dir, me.email)), to: me.email, alert: { test: true, only: me.email } };
  else if (act !== 'state') return { code: 400, error: 'Not found.' };
  return { ok: true, ...count(mine(dir, me.email)), to: me.email, pushKey: await key(dir) };
}
// What /account/supportOpen hands over (never part of the answer the owner gets).
export const letIn = (h, by) => ({ id: h.id, hotel: h.name, hours: h.support.hours, until: h.support.until, tz: h.tz || 'America/New_York', by });

const clockAt = (t, tz) => { try { return new Date(t).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }); } catch (e) { return new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }); } };
export function words(a) {
  if (a.test) return { title: 'Hotel Desk test', body: 'Alerts work here. You will be told when a hotel lets you in.' };
  return { title: String(a.hotel).slice(0, 60) + ' let you in', body: 'For ' + (a.hours === 1 ? '1 hour' : a.hours + ' hours') + ', until ' + clockAt(a.until, a.tz) + '.' };
}
export async function send(dir, a, { fcmKey = '', fetchFn, origin = '' } = {}) {
  const out = { devices: 0, mails: 0 };
  try {
    ready(dir); const w = words(a), to = masters(dir).filter(u => !a.only || u.email === a.only);
    const subs = to.flatMap(u => mine(dir, u.email));
    if (subs.length) {
      try { await key(dir); } catch (e) { /* the phone apps do not need it */ }
      dir.fcmKey = fcmKey; out.devices = subs.filter(s => !s.endpoint.startsWith('fcm:') || fcmCfg(fcmKey)).length;
      await deliver(dir, subs, { ...w, tag: a.test ? 'hd-support-test' : 'hd-support-' + a.id, url: '/hotel/', kind: 'support' }, Date.now(), fetchFn); dir.fcmKey = '';
    }
    if (!a.test) for (const u of to) if (await dir.mail(u.email, w.title + ' (Hotel Desk)', a.hotel + ' let support in.\n\n' + w.body + '\nLet in by: ' + a.by + '\n\nOpen your Hotels page and press Open beside this hotel:\n' + origin + '/hotel/\n\nIt turns off by itself. The owner can also stop it at any time.\n')) out.mails++;
  } catch (e) { /* an alert never stops the owner */ }
  return out;
}
