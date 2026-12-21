// Hotel Desk: the Owner view across all hotels, and the numbers for the Android home-screen widget (owner request, Dec 20 2026).
// Read-only. Nothing here changes a hotel.
//   hotelNumbers(core, c, me, lite)  runs INSIDE one hotel (route GET /overview/one in hotel-core.js) and uses the same functions the Hotel Desk
//                                     reports use: hotel-reports.js agg() (rooms sold, occupancy, ADR, RevPAR, room revenue for a period),
//                                     core.stats() (the Home screen's numbers), hotel-money.js moneyByDay() (cash and credit card taken, by business day)
//                                     and hotel-grocery.js groceryByDay() (the Grocery Cash Drawer's cash, kept apart from folios). No money maths is repeated here.
//   gather(list, askOne, opts)       runs in the Worker (index.js; hotel/test/site.mjs does the same in tests): asks every hotel this login may
//                                     open, each with the login's own role there, and puts the answers side by side.
// Who sees what: housekeeping logins get nothing. The front desk and night auditor get today's counts only; the owner, a manager and the master
// get the money numbers too. A hotel the login may not open is refused (403), never skipped quietly.
import * as RP from './hotel-reports.js';
import { moneyByDay } from './hotel-money.js';
import { groceryByDay } from './hotel-grocery.js';
import { addDays, isDate } from './hotel-repkit.js';

export const NO_HK = ['hk', 'hks'];
export const MONEY_ROLES = ['owner', 'manager'];
const MAX_HOTELS = 20;
const err = (code, message) => Object.assign(new Error(message), { code });
const pctChange = (now, was) => was > 0 ? Math.round((now - was) / was * 1000) / 10 : null;   // percent change, one decimal; none when there is nothing to compare with
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // days in month m (1-12)

// "Same days last month": the first of the month before, to the same day number (or the last day of that month if it is shorter).
export function lastMonthRange(from, to) {
  let y = +from.slice(0, 4), m = +from.slice(5, 7) - 1; if (m < 1) { m = 12; y--; }
  const day = Math.min(+to.slice(8, 10), dim(y, m)), p = n => String(n).padStart(2, '0');
  return { from: y + '-' + p(m) + '-01', to: y + '-' + p(m) + '-' + p(day) };
}

function period(core, c, from, to) {
  const a = RP.agg(core, c, from, to), cash = takenBy(core, from, to), grocery = groceryTotal(core, from, to);
  // total = cash + credit card + grocery. Grocery sales are never posted to a folio (hotel-grocery.js keeps its own table), so none of it is inside cash or card: nothing is counted twice.
  return { from, to, sold: a.sold, avail: a.avail, occ: a.occ, adr: a.adr, revpar: a.revpar, roomRev: a.roomRev, cash: cash.cash, card: cash.card, taken: cash.taken, grocery, total: cash.cash + cash.card + grocery };
}
function takenBy(core, from, to) {
  const r = moneyByDay(core, from, to); let cash = 0, card = 0, taken = 0;
  for (const d of (r.days || [])) { cash += d.cash; card += d.card; taken += d.cash + d.check + d.card + d.other; }
  return { cash, card, taken };
}
function groceryTotal(core, from, to) { const r = groceryByDay(core, from, to); return (r.days || []).reduce((s, d) => s + (d.cents || 0), 0); }

// The numbers of one hotel. `me` is the login's role in THIS hotel. lite = today's counts only (the widget).
export function hotelNumbers(core, c, me, lite) {
  if (!me || !me.role || NO_HK.includes(me.role)) throw err(403, 'Housekeeping logins can only use the housekeeping screen.');
  const s = core.stats(c), st = core.roomState(), inRoom = new Set(core.activeRes().filter(r => r.status === 'inhouse').map(r => r.room));
  const dirty = c.rooms.filter(rm => !inRoom.has(rm.no) && ((st[rm.no] || {}).cond || 'C') === 'D').length;
  const today = { bdate: c.bdate, inHouse: s.sold, total: s.total, ooo: s.ooo, sold: s.sold, vacant: s.vacant, occ: s.occ, arrivalsLeft: s.arrivalsLeft, arrivalsToday: s.checkedIn + s.arrivalsLeft, departuresLeft: s.dueOut, dirty, roomsLeft: Math.max(0, s.vacant - s.arrivalsLeft) };
  const out = { name: c.name || '', bdate: c.bdate, role: me.role, today, money: false };
  const seesMoney = MONEY_ROLES.includes(me.role) || me.master;   // the one rule for money: owner, manager and master (the widget follows it too)
  if (lite) {
    if (!seesMoney) return out;
    // Android widget (Dec 20 2026): today so far and yesterday's room revenue / ADR, from the same period() the owner view uses. Kept under `wm` so the owner view's own fields are untouched.
    const now = period(core, c, c.bdate, c.bdate), yd = addDays(c.bdate, -1), prev = period(core, c, yd, yd);
    return { ...out, money: true, wm: { roomRev: now.roomRev, cash: now.cash, card: now.card, grocery: now.grocery, total: now.total, yRoomRev: prev.roomRev, yAdr: prev.adr, ySold: prev.sold } };
  }
  if (!seesMoney) return out;
  const y = addDays(c.bdate, -1), m0 = y.slice(0, 7) + '-01', lm = lastMonthRange(m0, y);
  const yest = period(core, c, y, y), mtd = period(core, c, m0, y), last = period(core, c, lm.from, lm.to);
  return { ...out, money: true, yesterday: yest, mtd, lastMonth: last,
    vs: { roomRev: pctChange(mtd.roomRev, last.roomRev), occ: Math.round((mtd.occ - last.occ) * 100) / 100, adr: pctChange(mtd.adr, last.adr), revpar: pctChange(mtd.revpar, last.revpar), cash: pctChange(mtd.cash, last.cash), card: pctChange(mtd.card, last.card), grocery: pctChange(mtd.grocery, last.grocery), total: pctChange(mtd.total, last.total) } };
}

// The Worker side. list = what the directory says this login may open: [{ user, hotel }] (the same objects Hotel Desk's own screens get, one per hotel,
// with the login's role in that hotel). askOne(who) -> { status, json } asks that hotel. opts: { ids: [hotel ids asked for], lite, master }.
export async function gather(list, askOne, opts) {
  opts = opts || {}; let ids = Array.isArray(opts.ids) ? opts.ids.filter(Boolean) : [];
  const may = new Map(list.map(w => [w.hotel.id, w]));
  for (const id of ids) if (!may.has(id)) throw err(403, 'This login cannot open that hotel.');
  let who = ids.length ? ids.map(id => may.get(id)) : list.slice();
  if (!ids.length) who = who.filter(w => !(w.hotel.trial && w.user.master));   // the master's own list leaves out other people's free-trial hotels unless asked for by name
  const asked = who.filter(w => !NO_HK.includes(w.user.role)).slice(0, MAX_HOTELS);
  if (!asked.length) throw err(403, 'Housekeeping logins can only use the housekeeping screen.');
  const rows = await Promise.all(asked.map(async w => {
    const base = { id: w.hotel.id, name: w.hotel.name, tz: w.hotel.tz || '' };
    try { const r = await askOne(w); if (r.status !== 200) return { ...base, error: (r.json && r.json.error) || 'This hotel did not answer.' }; return { ...base, ...r.json.numbers }; }
    catch (e) { return { ...base, error: 'This hotel did not answer.' }; }
  }));
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, at: Date.now(), lite: !!opts.lite, money: rows.some(r => r.money), hotels: rows };
}

// What the hotel object answers for GET /overview/one.
export function oneRoute(core, c, me, query) { return { status: 200, json: { ok: true, numbers: hotelNumbers(core, c, me, query && query.lite === '1') } }; }
export { isDate };
