// Hotel Desk: the set-up guide "from 0 to 100 percent" (owner, Dec 30 2026). ONE calculation of the steps and the percent, used by
// the Home card, the guide page (hotel/app/setupguide.js) and the tests, so the card and the set-up chat can no longer disagree.
//   - op `setupGuide` (POST /op). Only people who may change Setup (owner, manager, a login with the "setup" switch): the same rule as the Setup pages.
//   - It is NOT in any allow list of hotel-private.js or hotel-setupvisit.js, so in a private hotel neither a support visit nor setup help
//     can read the percent, the steps or the marks. Do not add it there without the owner's OK.
//   - What is done comes from the hotel's real settings through the set-up chat's own `status()` (rooms, prices, address, taxes: the starter
//     rooms and the sample prices do not count). The few things only a person can say are kept in the hotel's own data, kv `setupguide`:
//       born (made after the guide existed) · on (brought back by hand) · hidden · times / pay / ready ("looks right") · prices (room type codes) ·
//       noTax · alone ("I work alone") · more { id: true } ("I have done this" for the extra list)
//       tpl (made from the master's ready-made template, Dec 31 2026) · rooms / taxes ("Yes, these are right", only asked in a tpl hotel)
//   - A hotel made from the ready-made template (kv tpl): its rooms, prices and taxes were filled in by the template, not by its people,
//     so each of the three counts only after a person said "Yes, these are right" in that step (rooms / prices / taxes marks). A template
//     hotel made BEFORE Dec 31 2026 has no tpl mark and keeps the old rule (they count at once): its percent never drops by itself.
//   - 100% = ready for the first guest. Seven required steps, each worth the same. "More you can set up" never counts.
//   - Changing the time zone: checked here (act 'tz'), saved in the directory by hotel.js / test/site.mjs, then `tzDone` here. Refused whenever a
//     night audit could run at the wrong moment. Nothing here posts money or runs an audit.
import { status as chatStatus } from './hotel-setupchat.js';
import { localParts, addMin } from './hotel-rules.js';
import { cxGet } from './hotel-channex.js';
import { settings as kioskSettings } from './hotel-kiosk.js';

function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const t12 = t => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); if (!m) return String(t || ''); const h = +m[1]; return ((h + 11) % 12 + 1) + ':' + m[2] + (h < 12 ? ' AM' : ' PM'); };
const dayWords = d => { try { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); } catch (e) { return d; } };

export const ZONES = [['America/New_York', 'Eastern'], ['America/Chicago', 'Central'], ['America/Denver', 'Mountain'], ['America/Phoenix', 'Arizona'], ['America/Los_Angeles', 'Pacific'], ['America/Anchorage', 'Alaska'], ['Pacific/Honolulu', 'Hawaii']];
export const zoneName = tz => { const z = ZONES.find(x => x[0] === tz); return z ? z[1] + ' time' : String(tz || '').replace(/_/g, ' '); };
const zoneOk = tz => { if (!/^[A-Za-z]+(\/[A-Za-z0-9_+-]+){1,2}$/.test(tz) && tz !== 'UTC') return false; try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; } };

export const STEP_IDS = ['hotel', 'times', 'rooms', 'prices', 'taxes', 'pay', 'final'];
export const MORE_IDS = ['logins', 'mail', 'rules', 'audit', 'guestinfo', 'hks', 'import', 'web', 'ota', 'card', 'kiosk', 'notifs'];
const REG_DEFAULT = 'I agree to pay all charges for this stay. The hotel is not responsible for valuables left in the room.';
const OLD_YOUNG_DAYS = 30;   // a hotel made before the guide existed: the card only while it is this young (or still has no real rooms) and has never had a guest
const PAY_TYPES = ['CASH', 'CRED', 'AREC', 'GFTCRD'], NOT_A_WAY = ['GR', 'PO'];   // Guest Refund and Cash Paid Out are money going out, not a way to pay

export const marksOf = core => { const m = core.kv('setupguide', null); return m && typeof m === 'object' ? m : {}; };
// hotel-core.js firstConfig: a hotel made from now on is marked, so its guide shows from its first minute.
export function born(core, template) { if (!core.kv('setupguide', null)) core.setKv('setupguide', { born: now(), ...(template === 'ky55' ? { tpl: true } : {}) }); }

const hasBusiness = core => !!core.one('SELECT 1 AS x FROM res LIMIT 1') || !!core.one('SELECT 1 AS x FROM lines LIMIT 1');

// Should the Home card be offered at all for this hotel? (Hidden and 100% are looked at by the caller.)
//   - made after the guide existed (kv born), or brought back by hand (on): yes
//   - an older hotel: only when it has never had a reservation or a folio line, AND (it is younger than 30 days OR it still has no real rooms)
function wanted(core, m, st, req) {
  if (m.on === true || m.born) return true;
  if (hasBusiness(core)) return false;
  const made = Number(req.hotel && req.hotel.made) || 0, young = made > 0 && now() - made < OLD_YOUNG_DAYS * 864e5;
  return young || !st.done.rooms;
}

// The one calculation. -> { pct, done, total, next, stepNo, steps[], more[], card, hidden, ... }
export function view(core, c, req) {
  const m = marksOf(core), st = chatStatus(core, c, req), h = req.hotel || {}, me = req.me || {};
  const priv = !!h.private, live = !!(h.setup && h.setup.live), tz = core.hotelTz || h.tz || 'America/New_York';
  const used = st.types, okd = new Set(Array.isArray(m.prices) ? m.prices : []);
  const needCodes = new Set(st.needPrices.map(t => t.code));
  const tpl = m.tpl === true;   // made from the ready-made template: rooms, prices and taxes wait for "Yes, these are right"
  const noPrice = used.filter(t => !(t.rate > 0)), unconfirmed = used.filter(t => t.rate > 0 && (tpl || needCodes.has(t.code)) && !okd.has(t.code));
  const taxes = (c.taxes || []).filter(t => t.pct > 0), ways = (c.codes || []).filter(k => PAY_TYPES.includes(k.type) && !NOT_A_WAY.includes(k.code)).map(k => k.name);
  const lp = localParts(tz, core.clock());
  const D = {
    hotel: !!(c.name && c.address && c.phone),
    times: !!m.times,
    rooms: !!st.done.rooms && (!tpl || !!m.rooms),
    taxes: tpl && taxes.length ? !!m.taxes : taxes.length > 0 || !!m.noTax || !!st.done.taxes,
    pay: !!m.pay && ways.length > 0,
  };
  D.prices = D.rooms && !noPrice.length && !unconfirmed.length;   // a template hotel: the rooms are looked at first, then their prices
  const TITLES = { hotel: 'Hotel name, address and phone', times: 'Time zone and check-in / check-out times', rooms: 'Room types and rooms', prices: 'Prices', taxes: 'Taxes', pay: 'Ways to pay', final: 'Final check' };
  const missing = STEP_IDS.slice(0, 6).filter(k => !D[k]).map(k => TITLES[k]);
  D.final = !missing.length && (priv ? live || !!m.ready : !!m.ready);
  const kinds = used.map(t => t.n + ' ' + t.name).join(', ');
  const detail = {
    hotel: D.hotel ? [c.name, [c.address, c.city, c.state, c.zip].filter(Boolean).join(', '), c.phone].filter(Boolean).join(' · ') : !c.address && !c.phone ? 'No address or phone yet.' : !c.address ? 'The address is missing.' : 'The phone number is missing.',
    times: zoneName(tz) + ' (it is ' + t12(lp.time) + ' at your hotel now) · check-in ' + t12(c.checkinTime || '15:00') + ' · check-out ' + t12(c.checkoutTime || '11:00'),
    rooms: st.fresh ? (st.rooms ? plural(st.rooms, 'sample room') + ' made for you. They are not your real rooms yet.' : 'No rooms yet.') : st.rooms ? plural(st.rooms, 'room') + (kinds ? ': ' + kinds : '') + (tpl && !m.rooms ? ' (ready-made rooms: say they are right, or change them)' : '') : 'No rooms yet.',
    prices: !st.done.rooms ? 'Do your rooms first.' : !D.rooms ? 'Check your rooms first (step 3).' : noPrice.length ? 'No price yet: ' + noPrice.map(t => t.name).join(', ') : used.map(t => t.name + ' $' + (t.rate / 100).toFixed(2)).join(' · ') + (unconfirmed.length ? (tpl ? ' (ready-made prices: say they are right, or change them)' : ' (sample prices: say they are right, or change them)') : ''),
    taxes: taxes.length ? taxes.map(t => t.name + ' ' + t.pct + '%').join(' · ') + (tpl && !m.taxes ? ' (ready-made taxes: say they are right, or change them)' : '') : D.taxes ? 'No tax (you said so).' : 'All taxes are at 0% now.',
    pay: ways.join(', '),
    final: missing.length ? 'Still to do: ' + missing.join(', ') + '.' : D.final ? 'Your hotel is ready for its first guest.' : priv && !live ? 'Everything is filled in. Go live when you are ready.' : 'Everything is filled in. Press the button to finish.',
  };
  const WHY = {
    hotel: 'They are printed on receipts and confirmations.',
    times: 'The day changes and the night audit runs by your hotel\u2019s clock.',
    rooms: 'The room numbers you rent, and what kind each one is.',
    prices: 'What one night costs for each kind of room.',
    taxes: 'Added to every room charge by itself.',
    pay: 'How guests can pay you.',
    final: 'A last look before your first guest.',
  };
  const steps = STEP_IDS.map((id, i) => ({ id, n: i + 1, title: TITLES[id], why: WHY[id], done: !!D[id], detail: detail[id] }));
  const done = steps.filter(s => s.done).length, total = steps.length, pct = Math.round(done / total * 100), next = (steps.find(s => !s.done) || {}).id || '';

  // ---- More you can set up (never counts toward the percent) ----
  const mm = m.more && typeof m.more === 'object' ? m.more : {}, R = c.rules || {}, staff = Number(h.staff) || 0;
  const cx = (() => { try { return cxGet(core); } catch (e) { return {}; } })(), kio = (() => { try { return kioskSettings(core); } catch (e) { return {}; } })();
  const cardK = core.kv('card', null) || {}, al = core.kv('alUsers', null) || {}, gi = R.guestinfo || {}, A = R.audit || {}, P = c.policies || {};
  const imports = (() => { try { return !!core.one('SELECT 1 AS x FROM imports LIMIT 1'); } catch (e) { return false; } })();
  const auditTo = String(Array.isArray(c.auditMail) ? c.auditMail.join(', ') : c.auditMail || '');
  const M = {
    logins: [staff > 1 || !!m.alone, 'Logins for your staff', m.alone && staff <= 1 ? 'You said you work alone.' : staff > 1 ? plural(staff, 'login') + ' so far.' : 'Each person signs in with their own name.'],
    mail: [!!core.kv('ownmail', null), 'Your hotel\u2019s own e-mail address', priv ? 'Guest e-mails are not sent until this is set up. You type its app password yourself, on its own screen.' : 'Without it, guest e-mails come from the shared Hotel Desk address. You type its app password yourself, on its own screen.'],
    rules: [(!!c.regText && c.regText !== REG_DEFAULT) || !!(P.cancelText || P.other), 'House rules and the registration card', 'Cancellation, pets, smoking, and the words the guest signs.'],
    audit: [!!auditTo, 'Night audit time and report e-mail', (A.auto === false ? 'The night audit does not run by itself.' : 'Runs by itself at ' + t12(A.autoTime || '06:00') + '.') + ' Report goes to: ' + (auditTo || 'nobody yet') + '.'],
    guestinfo: [!!(gi.wifiName || gi.breakfast || gi.emergency || gi.otherInfo), 'Wi-Fi, breakfast and guest information', 'What guests ask for. It goes on the registration card.'],
    hks: [(c.housekeepers || []).length > 0, 'Housekeepers', 'The names you give rooms to for cleaning.'],
    import: [imports, 'Guests and bookings from your old system', 'Bring them over from a file.'],
    web: [!!(c.selling && c.selling.enabled), 'Hotel website and online booking', 'A page where guests book with you directly.'],
    ota: [!!(cx.on && cx.propertyId), 'Booking.com / Expedia', priv && !h.chxOk ? 'Set up by support. First you allow it in Who can see my hotel.' : 'Set up by support. Ask Hotel Desk support to connect them.'],
    card: [Array.isArray(cardK.terminals) && cardK.terminals.length > 0, 'Card machine', 'Send the amount to the card machine from the payment window.'],
    kiosk: [kio.on === true, 'Check-in kiosk', 'A tablet at the desk where guests check themselves in.'],
    notifs: [Object.values(al).some(u => u && Array.isArray(u.tokens) && u.tokens.length > 0), 'Phone notifications', 'New bookings and the night audit result on your phone.'],
  };
  const more = MORE_IDS.map(id => ({ id, title: M[id][1], why: M[id][2], done: !!M[id][0] || !!mm[id], ticked: !!mm[id] && !M[id][0] }));

  const hidden = m.hidden === true || (m.hidden === undefined && !!h.oldHide), want = wanted(core, m, st, req);
  const mayLive = priv && !live && me.role === 'owner' && !me.master && !!h.mine;
  return { ok: true, pct, done, total, next, stepNo: next ? STEP_IDS.indexOf(next) + 1 : total, steps, more, moreDone: more.filter(x => x.done).length,
    card: want && !hidden && pct < 100, hidden, wanted: want, ready: pct === 100,
    private: priv, live, mayLive, helpOn: !!(h.setup && h.setup.open), owner: me.role === 'owner', alone: !!m.alone, noTax: !!m.noTax && !taxes.length,
    tz, tzName: zoneName(tz), clock: t12(lp.time), checkin: c.checkinTime || '15:00', checkout: c.checkoutTime || '11:00', zones: ZONES.map(z => ({ id: z[0], name: z[1] })),
    tzBlock: TZ_WHO.includes(me.role) ? tzBlock(core, c) : TZ_ONLY,
    priceTypes: used.map(t => ({ code: t.code, name: t.name, rate: t.rate || 0, sample: (tpl || needCodes.has(t.code)) && t.rate > 0 && !okd.has(t.code) })),
    // a template hotel: what to look at before "Yes, these are right" (the room numbers of each kind), and which of the two are still asked
    tpl, ...(tpl ? { askRooms: !!st.done.rooms && !m.rooms, askTaxes: taxes.length > 0 && !m.taxes, roomList: used.map(t => ({ name: t.name, n: t.n, nos: (c.rooms || []).filter(r => r.type === t.code).map(r => r.no).join(', ') })) } : {}),
    ways, missing, fresh: !!st.fresh };
}

/* ---------- changing the time zone ---------- */
// Who may change it (owner, Dec 31 2026): the owner and managers. Not a login that only has the Setup switch. The master inside a private
// hotel never gets this far (the whole op is refused him). Every refusal rule below is the same for both.
const TZ_WHO = ['owner', 'manager'], TZ_ONLY = 'Only the owner or a manager can change the time zone.';
// Why the time zone cannot be changed right now, whatever the new zone is ('' = it may be tried).
// A new zone moves the hotel's clock, and the night audit (which charges rooms and marks no-shows) goes by that clock.
function tzBlock(core, c) {
  const cx = (() => { try { return cxGet(core); } catch (e) { return {}; } })();
  if (cx.on || cx.propertyId || core.kv('chxhotel', null)) return 'Booking.com / Expedia is connected to this hotel. Ask Hotel Desk support to change the time zone.';
  const act = core.activeRes(), inh = act.filter(r => r.status === 'inhouse').length, due = act.filter(r => r.status === 'reserved' && r.arrive <= c.bdate).length;
  if (inh) return plural(inh, 'guest is', 'guests are') + ' checked in. A new time zone moves the night audit, and the night audit charges rooms. Change it when no guest is checked in.';
  if (due) return plural(due, 'reservation is', 'reservations are') + ' due to arrive today. A new time zone moves the night audit, which could mark them as no-shows. Check them in or change them first.';
  if (core.kv('auditHeld', null)) return 'The night audit is waiting for problems to be fixed. Run the night audit first.';
  return '';
}
// The whole check for one new zone. -> { tz, bdate } (bdate only when the business day is set back for a hotel that never did business)
function tzPlan(core, c, tzNew) {
  const old = core.hotelTz || 'America/New_York';
  if (!zoneOk(tzNew)) throw err(400, 'Pick a time zone from the list.');
  if (tzNew === old) throw err(400, 'That is already your hotel\u2019s time zone.');
  const why = tzBlock(core, c); if (why) throw err(409, why);
  const ms = core.clock(), o = localParts(old, ms), n = localParts(tzNew, ms), A = (c.rules || {}).audit || {}, when = addMin(A.autoTime || '06:00', Number(A.autoWait) || 0);
  const empty = !hasBusiness(core);
  if (n.date < c.bdate) {   // the hotel's business day is ahead of the calendar there
    const audited = !!core.one('SELECT 1 AS x FROM audits WHERE bdate>=? LIMIT 1', n.date);
    if (empty && !audited) return { tz: tzNew, bdate: n.date };   // never did business: start on that zone's own day, as if it had been made there
    throw err(409, 'In that time zone it is still ' + dayWords(n.date) + ', but your hotel\u2019s business day is already ' + dayWords(c.bdate) + '. Try again in a few hours.');
  }
  if (empty) return { tz: tzNew };   // no reservations and no money yet: an audit has nothing to charge, so the day simply follows the new clock
  if (o.date > c.bdate) throw err(409, 'The night audit for ' + dayWords(c.bdate) + ' has not run yet. Change the time zone after the night audit.');
  if (n.date > addDays(c.bdate, 1) || (n.date > c.bdate && A.auto !== false && n.time >= when)) throw err(409, 'It is already ' + t12(n.time) + ' on ' + dayWords(n.date) + ' in that time zone, so the night audit would run at once. Try at a time of day when both places are on the same date.');
  return { tz: tzNew };
}
// After the directory saved the new zone (hotel.js / test/site.mjs call this): the hotel's own side, and Change History.
export function tzDone(core, plan, by) {
  const old = core.hotelTz || '', c = core.cfg(); core.hotelTz = plan.tz;
  let moved = '';
  if (plan.bdate && plan.bdate < c.bdate && !hasBusiness(core)) { moved = ' The business day was set to ' + plan.bdate + ' (it was ' + c.bdate + '; the hotel has had no guests yet).'; c.bdate = plan.bdate; core.setKv('config', c); }
  const m = marksOf(core); if (m.times) { delete m.times; core.setKv('setupguide', m); }   // the "looks right" is asked again for the new clock
  const text = 'Time zone changed from ' + (zoneName(old) || 'none') + ' to ' + zoneName(plan.tz) + ' by ' + clip(by, 30) + '.' + moved;
  core.log(clip(by, 60), text); try { core.note('changes', 'Time zone', 'setlog', text); } catch (e) { /* the log has it */ }
  return { tz: plan.tz, bdate: core.cfg().bdate };
}

/* ---------- the op ---------- */
const MARKS = ['times', 'pay', 'noTax', 'alone', 'ready', 'prices', 'rooms', 'taxes'];
export function op(core, a, req, c, { stp }) {
  stp();
  const act = a.act, me = req.me, ok = x => ({ status: 200, json: { ok: true, ...x } }), put = m => core.setKv('setupguide', m);
  if (act === 'get') return ok({ guide: view(core, c, req) });
  if (act === 'hide' || act === 'show') {
    const m = marksOf(core); m.hidden = act === 'hide'; if (act === 'show') m.on = true; put(m);
    return ok({ guide: view(core, c, req) });
  }
  if (act === 'mark') {
    const key = String(a.key || ''), on = a.on !== false, m = marksOf(core), v = view(core, c, req);
    if (key.startsWith('more:')) {
      const id = key.slice(5); if (!MORE_IDS.includes(id)) throw err(400, 'Unknown step.');
      m.more = m.more && typeof m.more === 'object' ? m.more : {}; if (on) m.more[id] = true; else delete m.more[id];
    } else {
      if (!MARKS.includes(key)) throw err(400, 'Unknown step.');
      if (key === 'prices' && on) {
        if (!v.steps[2].done) throw err(400, v.askRooms ? 'Check your rooms first (step 3). Then check the prices.' : 'Do your rooms first. Then check the prices.');
        const none = v.priceTypes.filter(t => !(t.rate > 0)); if (none.length) throw err(400, 'There is no price yet for ' + none.map(t => t.name).join(', ') + '. Type it first.');
        m.prices = [...new Set([...(Array.isArray(m.prices) ? m.prices : []), ...v.priceTypes.map(t => t.code)])].slice(0, 200);
      } else if (key === 'prices') delete m.prices;
      else if (key === 'rooms' || key === 'taxes') {   // "Yes, these are right": only a hotel made from the ready-made template is asked
        if (!v.tpl) throw err(400, 'Unknown step.');
        if (!on) delete m[key];
        else {
          if (key === 'rooms' && !v.roomList.some(t => t.n > 0)) throw err(400, 'There are no rooms yet. Add your rooms first.');
          if (key === 'taxes' && !(c.taxes || []).some(t => t.pct > 0)) throw err(400, 'All taxes are at 0% now. Type your taxes, or press "We charge no tax".');
          m[key] = { at: now(), by: clip(me.username, 60) };
        }
      }
      else if (key === 'ready' && on) {
        if (v.missing.length) throw err(400, 'Not ready yet. Still to do: ' + v.missing.join(', ') + '.');
        m.ready = { at: now(), by: clip(me.username, 60) };
      } else if (key === 'noTax' && on) {
        if ((c.taxes || []).some(t => t.pct > 0)) throw err(400, 'Your hotel has a tax above 0 now. Set the taxes to 0 first if you really charge no tax.');
        m.noTax = true;
      } else if (on) m[key] = key === 'times' ? { at: now(), by: clip(me.username, 60), tz: core.hotelTz || '', in: c.checkinTime || '', out: c.checkoutTime || '' } : key === 'pay' ? { at: now(), by: clip(me.username, 60) } : true;
      else delete m[key];
    }
    put(m);   // not written in the hotel's log: a support visit may read the log, and the guide is the hotel's own business
    return ok({ guide: view(core, c, req) });
  }
  if (act === 'tz') {
    if (!TZ_WHO.includes(me.role)) throw err(403, TZ_ONLY);
    const plan = tzPlan(core, c, clip(a.tz, 40));
    if (a.dry) return ok({ can: true, tz: plan.tz, tzName: zoneName(plan.tz), clock: t12(localParts(plan.tz, core.clock()).time) });
    return { ...ok({ tz: plan.tz, tzName: zoneName(plan.tz) }), tzWrite: { ...plan, by: me.username } };
  }
  throw err(400, 'Unknown action.');
}
